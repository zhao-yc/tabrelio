import type { CrossEngineStructureDefault, CrossEngineStructureOperation } from '../shared/crossEngineStructureCompare';
import type { TableEncodingPair } from '../shared/tableDefaultEncoding';
import type { ColumnDefaultPatch, ColumnTypePatch, TableColumnDefinition, TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import { requireInnoDbStrictMode } from './schemaCompareRowFormat';
import { stringLiteral } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { sameTableColumnAutoIncrementMode } from './tableColumnAutoIncrementSql';
import { modifiedColumnDefinitionSql } from './tableColumnPatchSql';

/** 只替换所选目标属性。TEXT 编码和未选的默认值、备注等沿用原生列定义。 */
export function mysqlStructureModifiedColumn(document: TableColumnDefinitionDocument, column: TableColumnDefinition,
  changes: { nullable?: boolean; currentNullable?: boolean; defaultChange?: { value?: CrossEngineStructureDefault };
    retainedDefault?: CrossEngineStructureDefault; type?: ColumnTypePatch; comment?: string },
  encoding?: TableEncodingPair): string {
  const { nullable, defaultChange, retainedDefault, type, comment } = changes;
  const value = defaultChange?.value;
  const controlledDefault = value?.kind === 'timestamp' || value?.kind === 'json' ? value :
    !defaultChange && retainedDefault?.kind === 'json' ? retainedDefault : undefined;
  let nextDefault: ColumnDefaultPatch | undefined;
  if (defaultChange && !controlledDefault) {
    if (value && value.kind !== 'text' && value.kind !== 'number' && value.kind !== 'temporal')
      throw Error('无法同步目标字段的默认值');
    nextDefault = value ? { kind: 'literal', valueType: value.kind === 'number' ? 'number' : 'text', value: value.value } :
      { kind: (nullable ?? changes.currentNullable) ? 'null' : 'none' };
  } else if (type?.kind === 'enumeration' && retainedDefault?.kind === 'text') {
    // ENUM 的默认值需要按标签解析。结构显示可能把完整标签缩成问号。
    nextDefault = { kind: 'literal', valueType: 'text', value: retainedDefault.value };
  } else if (document.context.dialect === 'mariadb' && retainedDefault?.kind === 'text' && column.default.kind === 'literal' &&
      column.default.valueType === 'text' && column.default.value !== retainedDefault.value) {
    // MariaDB 的结构显示可能损失字符。用已从 DEFAULT 核实的字节重述该文字量。
    nextDefault = { kind: 'literal', valueType: 'binary', value: Buffer.from(retainedDefault.value, 'utf8').toString('hex') };
  } else if (nullable !== undefined && (nullable && column.default.kind === 'none' || !nullable && column.default.kind === 'null')) {
    // 转换可空性时，默认 NULL 与省略默认值需要按目标可空性重新表达。
    nextDefault = { kind: nullable ? 'null' : 'none' };
  }
  return 'MODIFY COLUMN ' + modifiedColumnDefinitionSql(column, { nullable, default: nextDefault, type, comment },
    document, true, encoding, controlledDefault).trimStart();
}

/** 目标锁内只读寻找第一条不满足非空约束的记录，结果仅用于指出冲突字段。 */
export async function assertNoNullForStructure(changes: CrossEngineStructureOperation[], table: string, quote: (name: string) => string,
  read: (sql: string) => Promise<readonly Record<string, unknown>[]>): Promise<void> {
  const tightened = [...new Set(changes.flatMap(change => change.kind === 'nullability' && !change.nullable ? [change.target] :
    change.kind === 'key' ? change.checkNotNull : []))];
  if (!tightened.length) return;
  const tests = tightened.map(name => quote(name) + ' IS NULL');
  const columns = tests.map((test, index) => 'CASE WHEN ' + test + ' THEN 1 ELSE 0 END AS c' + index);
  const rows = await read('SELECT ' + columns.join(', ') + ' FROM ' + table + ' WHERE ' + tests.join(' OR ') + ' LIMIT 1');
  if (!rows.length) return;
  const failed = tightened.find((_, index) => String(rows[0]['c' + index]) === '1');
  if (!failed) throw Error('无法确认目标存量记录的可空性');
  throw Error('目标字段「' + failed + '」仍含 NULL，请处理已有记录后重新同步');
}

/** 重建 InnoDB 时保持严格模式与约束检查，并保留原有自增零值。 */
export async function prepareMysqlStructureRebuild(context: StructureTaskContext, document: TableColumnDefinitionDocument, mode: string): Promise<void> {
  if (!sameTableColumnAutoIncrementMode(mode, mode)) throw Error('无法确认目标 SQL 模式');
  const execution = [...new Set([...mode.split(',').filter(Boolean), 'STRICT_ALL_TABLES', 'NO_AUTO_VALUE_ON_ZERO'])].join(',');
  await structureTaskQuery(context, 'SET SESSION sql_mode = ' + stringLiteral(execution));
  await structureTaskQuery(context, 'SET SESSION foreign_key_checks = 1, unique_checks = 1');
  const maria = document.context.dialect === 'mariadb';
  if (maria) await structureTaskQuery(context, 'SET SESSION check_constraint_checks = 1');
  const { rows } = await structureTaskQuery<{ mode: string; fk: unknown; uk: unknown; checks: unknown }[]>(context,
    'SELECT @@SESSION.sql_mode AS mode, @@SESSION.foreign_key_checks AS fk, @@SESSION.unique_checks AS uk, ' +
    (maria ? '@@SESSION.check_constraint_checks' : '1') + ' AS checks');
  const row = rows[0];
  if (rows.length !== 1 || typeof row.mode !== 'string' || !sameTableColumnAutoIncrementMode(row.mode, execution) ||
      ![row.fk, row.uk, row.checks].every(flag => ['1', 'ON'].includes(String(flag))))
    throw Error('无法确认目标的严格 SQL 模式和约束检查');
  await requireInnoDbStrictMode(context);
}
