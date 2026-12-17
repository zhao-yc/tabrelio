import { isExactSchemaNumericType, schemaColumnCapacityChange } from '../shared/schemaCompare';
import { isCrossEngineStructureTypeChange, needsCrossEngineStructureValueCheck,
  type CrossEngineStructureColumn, type CrossEngineStructureOperation } from '../shared/crossEngineStructureCompare';
import type { ColumnTypePatch, TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import { crossEngineTimestampType } from './crossEngineStructureDefaults';
import { assertInnoDbIndexCapacity, readInnoDbIndexCharsetWidths } from './innodbIndexCapacity';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { editableColumnType } from './tableColumnDefinition';
import { mysqlEnumOrdinalPredicate, numericCapacityPredicate } from './schemaCompareCapacity';
import { postgresIdentifier } from '../shared/postgresSql';
import { identifier } from './sql';

/** 两端统一到已有容量模型，只接受可原样保留业务值和符号属性的普通类型。 */
export function crossEngineCapacityType(type: string) {
  const name = type.toUpperCase().replace(/^CHARACTER VARYING\b/, 'VARCHAR').replace(/^INTEGER\b/, 'INT').replace(/\s+/g, '');
  const integer = /^(TINYINT|SMALLINT|MEDIUMINT|INT|BIGINT)(?:\(\d+\))?$/.exec(name)?.[1];
  if (integer) return { kind: 'integer', type: integer as 'TINYINT' | 'SMALLINT' | 'MEDIUMINT' | 'INT' | 'BIGINT', unsigned: false } as const;
  const text = /^VARCHAR\(([1-9]\d{0,4})\)$/.exec(name);
  if (text && Number(text[1]) <= 65535) return { kind: 'string', type: 'VARCHAR', length: Number(text[1]) } as const;
  const fixed = /^(?:DECIMAL|NUMERIC)\(([1-9]\d?),([0-9]{1,2})\)$/.exec(name);
  const precision = Number(fixed?.[1]), scale = Number(fixed?.[2]);
  if (precision <= 65 && scale <= 38 && scale <= precision) return { kind: 'decimal', precision, scale, unsigned: false } as const;
  return crossEngineTimestampType(type);
}

export function crossEngineMysqlCapacityType(type: string): ColumnTypePatch | undefined {
  const parsed = crossEngineCapacityType(type);
  if (parsed?.kind !== 'timestamp') return parsed;
  if (parsed.engine === 'mysql') return { kind: 'temporal', type: parsed.zone === 'instant' ? 'TIMESTAMP' : 'DATETIME', precision: parsed.precision };
}

export function crossEngineCapacityIncrease(before: string, after: string) {
  const plan = crossEngineCapacityPlan(before, after);
  return plan?.kind === 'widen' ? plan.type : undefined;
}

export function crossEngineCapacityPlan(before: string, after: string) {
  const original = crossEngineCapacityType(before), type = crossEngineCapacityType(after);
  if (original?.kind === 'timestamp' || type?.kind === 'timestamp') {
    if (original?.kind === 'timestamp' && type?.kind === 'timestamp' &&
        original.engine === type.engine && original.zone === type.zone && original.precision !== type.precision)
      return { kind: type.precision > original.precision ? 'widen' as const : 'narrow' as const, type };
    return;
  }
  const direction = schemaColumnCapacityChange(original, type);
  if (direction === 'convert' && isExactSchemaNumericType(type)) return { kind: 'convert' as const, type };
  if (type && (direction === 'increase' || direction === 'reduce'))
    return { kind: direction === 'increase' ? 'widen' as const : 'narrow' as const, type };
}

/** 在原目标表锁内扫描存量值，仅回传第一项超界字段的序号。 */
export async function assertCrossEngineCapacityValues(changes: readonly CrossEngineStructureOperation[],
  columns: readonly CrossEngineStructureColumn[], table: string, pg: boolean,
  read: (sql: string) => Promise<readonly Record<string, unknown>[]>): Promise<void> {
  const edits = changes.filter(field => needsCrossEngineStructureValueCheck(field) || field.kind === 'enum-members' && (!pg || !field.members.append));
  if (!edits.length) return;
  const types = new Map(columns.map(column => [column.name, column.type]));
  const predicates = edits.map(field => {
    const oldType = types.get(field.target);
    const column = (pg ? postgresIdentifier : identifier)(field.target);
    if (field.kind === 'enum-members') {
      const { before, labels } = field.members;
      if (!pg) return mysqlEnumOrdinalPredicate(column, before, labels);
      // 以 UTF-8 字节核对将移除的标签，避免数据库排序规则把不同标签视作相同。
      const retained = new Set(labels);
      const removed = before.filter(label => !retained.has(label)).map(label =>
        `pg_catalog.decode('${Buffer.from(label, 'utf8').toString('hex')}', 'hex')`);
      return removed.length ? `pg_catalog.convert_to(${column}::pg_catalog.text, 'UTF8') IN (${removed.join(', ')})` : 'FALSE';
    }
    if (!needsCrossEngineStructureValueCheck(field)) throw Error('无法核对目标字段的值域');
    const plan = oldType ? crossEngineCapacityPlan(oldType, field.type) : undefined;
    if (plan?.kind !== field.kind) throw Error('目标字段容量已变化，请重新比较');
    const after = plan.type;
    if (after.kind === 'timestamp') {
      const divisor = 10 ** (6 - after.precision);
      // 缩减的小数位必须全为零。PostgreSQL 的无穷时间按原值保留，旧版本的 EXTRACT 结果先转成整微秒。
      return pg ? `CASE WHEN pg_catalog.isfinite(${column}) THEN pg_catalog.mod(CAST(EXTRACT(MICROSECONDS FROM ${column}) AS bigint), ${divisor}) <> 0 ELSE FALSE END` :
        `${column} IS NOT NULL AND COALESCE(MOD(MICROSECOND(${column}), ${divisor}), 1) <> 0`;
    }
    if (after.kind === 'string') return 'CHAR_LENGTH(' + column + ') > ' + after.length;
    const before = oldType ? crossEngineCapacityType(oldType) : undefined;
    if (before?.kind !== 'timestamp' && isExactSchemaNumericType(before) && isExactSchemaNumericType(after)) {
      const outside = numericCapacityPredicate(column, before, after, false, pg ? 'pg_catalog.trunc' : 'TRUNCATE');
      // PostgreSQL 的定点数缩容可保留 NaN。转换为整数时，NaN 大于有限上界，必须拒绝。
      return pg && before.kind === 'decimal' && after.kind === 'decimal' ?
        '(' + outside + ') AND ' + column + " <> 'NaN'::pg_catalog.numeric" : outside;
    }
    throw Error('无法核对目标字段的值域');
  });
  const cases = predicates.map((predicate, index) => `WHEN (${predicate}) THEN ${index + 1}`);
  const rows = await read('SELECT CASE ' + cases.join(' ') + ' END AS c0 FROM ' + table +
    ' WHERE ' + predicates.map(predicate => '(' + predicate + ')').join(' OR ') + ' LIMIT 1');
  if (!rows.length) return;
  const raw = rows[0].c0;
  const matched = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
  if (rows.length !== 1 || !Number.isInteger(matched) || matched < 1 || matched > edits.length) throw Error('无法核对字段值域预检结果');
  const field = edits[matched - 1];
  if (field.kind === 'enum-members' && !field.members.append)
    throw Error('目标字段「' + field.target + '」仍含将移除的枚举成员或历史无效值，未提交结构变更');
  throw Error('目标字段「' + field.target + '」存在无法无损存入新类型的值，未提交结构变更');
}

/** 检查类型变更影响的旧键和本批新增的键，字节预算按目标最终列定义计算。 */
export async function assertCrossEngineCapacityIndexes(context: StructureTaskContext, document: TableColumnDefinitionDocument,
  database: string, table: string, changes: readonly CrossEngineStructureOperation[], charsets: ReadonlyMap<string, string | null | undefined>): Promise<void> {
  const types = new Map(changes.filter(isCrossEngineStructureTypeChange).map(field => [field.target, field.type]));
  const enums = new Map(changes.flatMap(field => field.kind === 'enum-members' ? [[field.target, field.members.labels] as const] : []));
  const added = new Map(changes.filter(field => field.kind === 'add').map(field => [field.target, field]));
  const newKeys = changes.filter(field => field.kind === 'key').map(key => ({ name: key.target, parts: key.columns.map(columnName => ({ columnName })) }));
  const supports = new Map(changes.flatMap(change => change.kind === 'foreign' && change.support ? [[change.support.name, change.support]] : []));
  newKeys.push(...[...supports.values()].map(key => ({ name: key.name, parts: key.columns.map(columnName => ({ columnName })) })));
  const removed = new Set(changes.filter(field => field.kind === 'drop-index' || field.kind === 'key' && field.replace)
    .map(key => key.target.toLowerCase()));
  const affected = readSchemaCompareIndexes(document).indexes.filter(index => index.method === 'BTREE' && !removed.has(index.name.toLowerCase()) &&
    index.parts.some(part => part.columnName && types.has(part.columnName)));
  const indexes = [...affected, ...newKeys];
  if (!indexes.length) return;
  const { rows } = await structureTaskQuery<{ rowFormat: string; pageSize: unknown }[]>(context,
    'SELECT ROW_FORMAT AS rowFormat, @@innodb_page_size AS pageSize FROM information_schema.TABLES ' +
    'WHERE BINARY TABLE_SCHEMA=BINARY ? AND BINARY TABLE_NAME=BINARY ? LIMIT 2', undefined, [database, table]);
  const format = rows[0]?.rowFormat?.toUpperCase(), pageSize = Number(rows[0]?.pageSize);
  if (rows.length !== 1 || !['DYNAMIC', 'COMPRESSED', 'COMPACT', 'REDUNDANT'].includes(format) || ![4096, 8192, 16384, 32768, 65536].includes(pageSize))
    throw Error('无法确认目标行格式及索引键长度上限，未发送 ALTER');
  const widths = await readInnoDbIndexCharsetWidths(context);
  assertInnoDbIndexCapacity(indexes, name => {
    const column = document.columnsByName.get(name), addition = added.get(name), next = types.get(name) ?? addition?.type;
    const charset = addition?.charset ?? charsets.get(name) ?? null;
    const labels = enums.get(name);
    if (next) return { rawType: next, charset, parsed: labels ? { kind: 'enumeration', type: 'ENUM', values: labels } : crossEngineMysqlCapacityType(next) };
    return column && { rawType: column.type.raw, charset, parsed: editableColumnType(column, document.context) };
  }, pageSize, format, widths, '目标键长度上限');
}
