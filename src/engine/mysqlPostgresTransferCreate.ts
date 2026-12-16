import { createHash } from 'node:crypto';
import { postgresDdlLiteral, postgresDdlText, postgresNewIdentifier } from '../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../shared/postgresSql';
import type { ReadColumnDefault } from '../shared/tableColumnPatches';
import type { MysqlPostgresTransferPreviewInput } from '../shared/postgresMysqlTransfer';
import { nativeMysqlJsonDefaults, readMysqlJsonDefault, readPostgresJsonDefault } from './crossEngineJsonDefaults';
import { mysqlCheckText, projectCrossEngineCheck } from './crossEngineStructureChecks';
import { readMysqlStructureDefault, readPostgresCastText, readPostgresStructureDefault, sameStructureDefault, structureDefaultSql,
  timestampStructureDefaultSql } from './crossEngineStructureDefaults';
import { canonicalTransferUuid } from './crossEngineTransferUuid';
import { mysqlTimePrecision } from './crossEngineTime';
import type { TransferTable } from './mysqlDataTransfer';
import type { MysqlPostgresEnumTarget } from './mysqlPostgresTransferRows';
import type { PostgresConnection } from './postgres/connection';
import { preflightPostgresNewRelation } from './postgres/relationPreflight';
import { readPostgresStructureFacts } from './postgres/relationStructure';
import { readPostgresTransferRelation } from './postgres/tableTransfer';
import { postgresEnumMatchesPlan, postgresTransferEnumSql, preparePostgresEnumDefinitions, readPostgresScalarTransferEnums,
  type PostgresEnumDefinition, type TransferEnumPlan } from './postgres/tableTransferEnums';
import { readRelation } from './postgres/tableWorkspace';
import type { StructureTaskContext } from './structureDefinition';

type Column = TransferTable['columns'][number];
type Entry = MysqlPostgresTransferPreviewInput['tables'][number];
type ProjectedType = { sql: string; display: string; oid: string; range?: [string, string]; identityMax?: string; character?: true;
  enumPlan?: ImportedEnumPlan };
type ImportedEnumPlan = TransferEnumPlan<PostgresEnumDefinition>;
const intBits = new Map([['TINYINT', 8n], ['SMALLINT', 16n], ['MEDIUMINT', 24n], ['INT', 32n], ['INTEGER', 32n], ['BIGINT', 64n]]);
const plain = (sql: string, oid: string, display = sql): ProjectedType => ({ sql, display, oid });
const safeInteger = /^\d{1,20}$/;
const defaultNumber = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const objectName = (table: string, name: string) => 'tabrelio_' + createHash('sha256').update(JSON.stringify([table, name])).digest('hex').slice(0, 24);
const actionCode = { 'NO ACTION': 'a', RESTRICT: 'r', CASCADE: 'c', 'SET NULL': 'n' } as const;

/** 只从原生已解析类型推导目标 SQL；拓宽的整数仍用 CHECK 保留原始取值范围。 */
export function mysqlPostgresCreateType(column: Pick<Column, 'type' | 'typeName' | 'binary' | 'name'>): ProjectedType {
  const { typeName: kind, type } = column, unsigned = /\b(?:UNSIGNED|ZEROFILL)\b/i.test(type);
  const bits = intBits.get(kind);
  if (bits !== undefined) {
    const needed = unsigned ? bits + 1n : bits;
    const lower = unsigned ? 0n : -(1n << (bits - 1n)), upper = (1n << (unsigned ? bits : bits - 1n)) - 1n;
    const range: [string, string] = [String(lower), String(upper)];
    if (needed > 64n) return { ...plain('numeric(20,0)', '1700'), range };
    const native = needed <= 16n ? plain('smallint', '21') : needed <= 32n ? plain('integer', '23') : plain('bigint', '20');
    return { ...native, ...(unsigned || ![16n, 32n, 64n].includes(bits) ? { range } : {}), identityMax: String(upper) };
  }
  const length = Number(/\(\s*(\d+)\s*\)/.exec(type)?.[1]);
  if (kind === 'CHAR' || kind === 'VARCHAR') {
    if (Number.isInteger(length) && length > 0 && length <= 65535)
      return { ...plain('varchar(' + length + ')', '1043', 'character varying(' + length + ')'), character: true };
  }
  if (/^(TINY|MEDIUM|LONG)?TEXT$/.test(kind)) return { ...plain('text', '25'), character: true };
  if (kind === 'UUID') return plain('uuid', '2950');
  if (column.binary) return plain('bytea', '17');
  if (kind === 'DECIMAL' || kind === 'NUMERIC') {
    const match = /^(?:decimal|numeric)\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)/i.exec(type);
    const precision = Number(match?.[1]), scale = Number(match?.[2] ?? 0);
    if (Number.isInteger(precision) && precision >= 1 && precision <= 65 && scale <= precision) {
      const sql = 'numeric(' + precision + ',' + scale + ')';
      if (!unsigned) return plain(sql, '1700');
      const maximum = (precision === scale ? '0' : '9'.repeat(precision - scale)) + (scale ? '.' + '9'.repeat(scale) : '');
      return { ...plain(sql, '1700'), range: ['0', maximum] };
    }
  }
  if (kind === 'DATE') return plain('date', '1082');
  if (kind === 'TIME') {
    const precision = mysqlTimePrecision(type);
    if (precision !== undefined) return plain('interval(' + precision + ')', '1186');
  }
  if (kind === 'DATETIME' || kind === 'TIMESTAMP') {
    const precision = Number.isInteger(length) ? length : 0;
    if (precision <= 6) return plain((kind === 'DATETIME' ? 'timestamp' : 'timestamptz') + '(' + precision + ')',
      kind === 'DATETIME' ? '1114' : '1184', 'timestamp(' + precision + ') ' + (kind === 'DATETIME' ? 'without' : 'with') + ' time zone');
  }
  if (kind === 'BIT') {
    const width = Number.isInteger(length) ? length : 1;
    if (width >= 1 && width <= 64) return plain('bit(' + width + ')', '1560');
  }
  if (kind === 'FLOAT') return plain('real', '700');
  if (kind === 'DOUBLE') return plain('double precision', '701');
  if (kind === 'JSON') return plain('json', '114');
  throw Error('来源字段「' + column.name + '」的类型暂时无法转换为 PostgreSQL 新表；可取消映射该字段或选用已有目标表');
}

function literalDefault(value: ReadColumnDefault, column: Column, target: ProjectedType): string | undefined {
  if (value.kind !== 'literal' || target.oid === '114') return;
  if (target.oid === '2950') {
    const uuid = value.valueType === 'text' ? canonicalTransferUuid(value.value) : undefined;
    return uuid === undefined ? undefined : postgresDdlLiteral(uuid) + '::uuid';
  }
  if (value.valueType === 'binary' && column.binary && value.encoding === 'hex' && /^(?:[\da-f]{2})*$/i.test(value.value))
    return postgresDdlLiteral('\\x' + value.value) + '::bytea';
  if (target.oid === '1560' && value.valueType === 'binary' && value.encoding === 'bits' && /^[01]+$/.test(value.value))
    return postgresDdlLiteral(value.value.padStart(Number(target.sql.slice(4, -1)), '0')) + '::' + target.sql;
  if (['1082', '1114', '1184', '1186'].includes(target.oid)) return;
  if (value.valueType === 'number' && defaultNumber.test(value.value)) return postgresDdlLiteral(value.value) + '::' + target.sql;
  if (value.valueType !== 'text' || column.binary || !postgresDdlText.safeParse(value.value).success) return;
  return postgresDdlLiteral(value.value) + '::' + target.sql;
}

export function mysqlPostgresEnumDefinition(column: Pick<Column, 'name' | 'typeName' | 'enumLabels'>, schema: string): PostgresEnumDefinition | undefined {
  if (column.typeName !== 'ENUM') return;
  const labels = column.enumLabels;
  if (!labels?.length || labels.some(label => !postgresDdlText.safeParse(label).success))
    throw Error('无法核对来源 ENUM「' + column.name + '」的完整成员，或目标枚举无法表示该成员');
  // 同 schema 内相同有序成员共享一个类型，使配对表的枚举外键保持原生类型相容。
  const name = objectName('enum', JSON.stringify(labels));
  return { schema, name, labels: [...labels], comment: null, managed: false };
}

export interface MysqlPostgresCreation {
  schemaOid: string; sql: string; statements: string[]; foreign: string[]; notes: string[];
  enumPlans: ImportedEnumPlan[];
  reserved: string[]; parents: string[]; verify(): Promise<void>;
  mapped: { column: { name: string; type: string }; oid: string; enumeration?: MysqlPostgresEnumTarget }[];
  targetColumns: { name: string; type: string; nullable: boolean }[];
  parentKeys: { kind: 'primary' | 'unique'; name: string; columns: string[]; portable: true }[];
}

export function mysqlPostgresCreationTypes(creations: readonly MysqlPostgresCreation[]) {
  return postgresTransferEnumSql(creations.flatMap(creation => creation.enumPlans), creations.flatMap(creation => creation.reserved));
}

/** 在只读预览或执行事务中构造同一份建表计划，外键只重绑到本批明确配对的父表。 */
export async function prepareMysqlPostgresCreate(context: StructureTaskContext, connection: PostgresConnection,
  input: Pick<MysqlPostgresTransferPreviewInput, 'source' | 'target' | 'tables'>,
  entry: Entry, table: TransferTable): Promise<MysqlPostgresCreation> {
  const origin = table.creationSource;
  if (!origin) throw Error('新表的来源字段目录不完整');
  const { schema, name } = postgresRelationName(entry.target), sql = quote(schema) + '.' + quote(name);
  postgresNewIdentifier.parse(schema);
  postgresNewIdentifier.parse(name);
  const sources = new Map(table.columns.map(column => [column.name, column]));
  const native = new Map(origin.columns.map(column => [column.name, column]));
  const names = new Map(entry.fields.map(field => [field.source, field.target]));
  const jsonConstants = entry.fields.flatMap(({ source }) => {
    const definition = native.get(source);
    if (!definition || sources.get(source)?.typeName !== 'JSON') return [];
    const value = readMysqlJsonDefault(definition.default, table.context);
    return value === undefined ? [] : [{ name: source, value }];
  });
  const normalizedJson = await nativeMysqlJsonDefaults(context, table.dialect, jsonConstants);
  const jsonDefaults = new Map(jsonConstants.flatMap(({ name }, index) => postgresDdlText.safeParse(normalizedJson[index]).success ?
    [[name, normalizedJson[index]] as const] : []));
  const enumDefinitions = new Map(entry.fields.flatMap(({ source }) => {
    const column = sources.get(source);
    const definition = column && mysqlPostgresEnumDefinition(column, schema);
    return definition ? [[source, definition] as const] : [];
  }));
  if (enumDefinitions.size || jsonDefaults.size) await connection.query('SET LOCAL standard_conforming_strings = on', undefined, { rows: 0, bytes: 0 });
  const enumPlans = await preparePostgresEnumDefinitions(connection,
    [...new Map([...enumDefinitions.values()].map(type => [type.name, type])).values()]);
  const enums = new Map(enumPlans.map(plan => [plan.source.name, plan]));
  const notes: string[] = [];
  const children: string[] = [];
  const comments: string[] = [];
  const fields = entry.fields.map(mapping => {
    const source = sources.get(mapping.source), definition = native.get(mapping.source);
    if (!source || !definition) throw Error('来源字段「' + mapping.source + '」已不存在');
    const known = enumDefinitions.get(source.name), enumPlan = known && enums.get(known.name);
    const type: ProjectedType = enumPlan ? { ...plain(quote(schema) + '.' + quote(enumPlan.source.name), enumPlan.existing?.oid ?? '0'), enumPlan } :
      mysqlPostgresCreateType(source);
    const name = postgresNewIdentifier.parse(mapping.target), field = quote(name);
    if (source.generated) notes.push('生成字段「' + source.name + '」按普通字段保存，已存在的计算结果随数据复制');
    if (source.onUpdate) notes.push('字段「' + source.name + '」的自动更新时间需要在目标重新配置');
    if (source.typeName === 'CHAR') notes.push('定长字段「' + source.name + '」转换为 PostgreSQL varchar');
    const parts = [field, type.sql];
    let identity: { start: string; max: string; sequence: string } | undefined;
    if (definition.autoIncrement) {
      const start = origin.autoIncrement, max = type.identityMax;
      if (max && start && safeInteger.test(start) && BigInt(start) >= 1n && BigInt(start) <= BigInt(max) && origin.step === '1' && origin.offset === '1') {
        const sequence = objectName(sql, 'identity:' + name);
        children.push(sequence);
        identity = { start, max, sequence };
        parts.push('GENERATED BY DEFAULT AS IDENTITY (SEQUENCE NAME ' + quote(schema) + '.' + quote(sequence) + ' START WITH ' + start + ' MAXVALUE ' + max + ')');
      } else notes.push('自增字段「' + source.name + '」保留数值，自增序列需要在目标重新配置');
    }
    if (!definition.nullable) parts.push('NOT NULL');
    let hasDefault = !!identity;
    const jsonDefault = jsonDefaults.get(source.name);
    const sourceDefault = !identity ? readMysqlStructureDefault(definition.default, source.type) : undefined;
    const enumDefault = enumPlan && definition.default.kind === 'literal' && definition.default.valueType === 'text' &&
      enumPlan.source.labels.includes(definition.default.value) ? definition.default.value : undefined;
    if (!identity) {
      const value = jsonDefault !== undefined ? postgresDdlLiteral(jsonDefault) + '::pg_catalog.json' :
        enumPlan ? enumDefault !== undefined ? postgresDdlLiteral(enumDefault) + '::' + type.sql : undefined :
        sourceDefault?.kind === 'timestamp' ? timestampStructureDefaultSql(sourceDefault, type.display, true) :
          sourceDefault?.kind === 'temporal' ? structureDefaultSql(sourceDefault, type.display, true) : literalDefault(definition.default, source, type);
      if (value) { parts.push('DEFAULT ' + value); hasDefault = true; }
      else if (definition.default.kind !== 'none' && definition.default.kind !== 'null') notes.push('字段「' + source.name + '」的默认值需要在目标重新配置');
    }
    if (type.range) parts.push('CHECK (' + field + ' BETWEEN ' + type.range[0] + ' AND ' + type.range[1] + ')');
    if (definition.comment && postgresDdlText.safeParse(definition.comment).success)
      comments.push('COMMENT ON COLUMN ' + sql + '.' + field + ' IS ' + postgresDdlLiteral(definition.comment));
    return { name, type, nullable: definition.nullable, identity, hasDefault, enumDefault, jsonDefault, definition: parts.join(' '),
      timeDefault: hasDefault && (sourceDefault?.kind === 'timestamp' || sourceDefault?.kind === 'temporal') ? sourceDefault : undefined };
  });
  if (jsonDefaults.size) {
    const validated = await connection.query('SELECT pg_catalog.count(input.value::pg_catalog.json) ' +
      'FROM pg_catalog.json_array_elements_text($1::pg_catalog.json) AS input(value)',
      [JSON.stringify([...jsonDefaults.values()])], { rows: 1, bytes: 256 });
    if (validated.truncated || validated.rows[0]?.c0 !== String(jsonDefaults.size)) throw Error('无法核对目标 PostgreSQL 的 JSON 默认值');
  }
  if (fields.some(field => field.type.character)) notes.push('字符字段使用目标数据库的排序规则，大小写及空格比较规则可能变化');
  if (fields.some(field => field.type.oid === '1186')) notes.push('TIME 转换为 PostgreSQL interval，保留有符号时长和小数秒');
  if (enumPlans.length) notes.push('PostgreSQL 枚举按原成员顺序建立，写入时按大小写精确匹配标签');
  const checkFields = new Map(entry.fields.map(({ source }, index) =>
    [source.toLowerCase(), { source: sources.get(source)!, target: fields[index] }]));
  const checkDialect = { ...table.context, oracleText: table.mode.split(',').includes('ORACLE') };
  const checkText = connection.serverEncoding === 'UTF8' ? 'unknown' as const : undefined;
  const checks = table.checks.flatMap(check => {
    const expression = check.enforced && projectCrossEngineCheck(check.sql, checkDialect, 'postgresql', reference => {
      const field = checkFields.get(reference.toLowerCase());
      if (!field || field.source.generated || field.source.autoIncrement || field.target.identity) return;
      const { charset, collation } = field.source.characterEncoding ?? {};
      return { name: field.target.name, type: field.target.type.sql, sourceType: field.source.type, checkText,
        sourceCheckText: mysqlCheckText(table.dialect, field.source.type, charset, collation) ?? null };
    });
    if (expression) return [{ name: objectName(sql, 'check:' + check.name), expression }];
    notes.push('来源 CHECK「' + check.name + '」需要在目标重新配置');
    return [];
  });
  if (origin.comment && postgresDdlText.safeParse(origin.comment).success) comments.unshift('COMMENT ON TABLE ' + sql + ' IS ' + postgresDdlLiteral(origin.comment));
  const indexes: string[] = [], primary: string[] = [];
  const parentKeys: MysqlPostgresCreation['parentKeys'] = [];
  for (const index of table.indexes) {
    const columns = index.parts.map(part => part.columnName && names.get(part.columnName));
    if (index.method !== 'BTREE' || index.parts.some(part => part.prefixLength !== undefined || part.expressionSql) || columns.some(column => !column)) {
      notes.push('来源索引「' + index.name + '」的索引方式或字段映射需要在目标重新配置');
      continue;
    }
    const allocated = objectName(sql, 'index:' + index.name);
    children.push(allocated);
    const parts = columns.map((column, i) => quote(column!) + (index.parts[i].direction === 'desc' ? ' DESC' : ''));
    if (index.kind === 'primary' || index.kind === 'unique')
      parentKeys.push({ kind: index.kind, name: allocated, columns: columns as string[], portable: true });
    if (index.kind === 'primary') {
      primary.push(...columns as string[]);
      continue;
    }
    indexes.push('CREATE ' + (index.kind === 'unique' ? 'UNIQUE ' : '') + 'INDEX ' + quote(allocated) + ' ON ' + sql + ' (' + parts.join(', ') + ')');
  }
  const primaryName = objectName(sql, 'index:' + table.indexes.find(index => index.kind === 'primary')?.name);
  const definitions = fields.map(field => field.definition);
  if (primary.length) definitions.push('CONSTRAINT ' + quote(primaryName) + ' PRIMARY KEY (' + primary.map(quote).join(', ') + ')');
  definitions.push(...checks.map(({ name, expression }) => 'CONSTRAINT ' + quote(name) + ' CHECK (' + expression + ')'));
  const foreign: string[] = [];
  const expectedKeys: { name: string; target: Entry; local: string[]; remote: string[]; update: string; remove: string }[] = [];
  for (const key of table.foreignKeys) {
    const candidates = input.tables.filter(table => table.source === key.parent.table);
    const target = key.parent.database !== input.source.database ? undefined : key.parent.table === entry.source ? entry : candidates.length === 1 ? candidates[0] : undefined;
    const remoteNames = new Map(target?.fields.map(field => [field.source, field.target]));
    const local = key.childColumns.map(column => names.get(column));
    const remote = key.parentColumns.map(column => remoteNames.get(column));
    if (!target || local.some(column => !column) || remote.some(column => !column)) {
      notes.push('外键「' + key.name + '」需要为父表及全部引用字段设置唯一配对');
      continue;
    }
    const name = objectName(sql, 'foreign:' + key.name);
    const parent = postgresRelationName(target.target);
    foreign.push('ALTER TABLE ' + sql + ' ADD CONSTRAINT ' + quote(name) + ' FOREIGN KEY (' + local.map(column => quote(column!)).join(', ') +
      ') REFERENCES ' + quote(parent.schema) + '.' + quote(parent.name) + ' (' + remote.map(column => quote(column!)).join(', ') +
      ') ON UPDATE ' + key.onUpdate + ' ON DELETE ' + key.onDelete + ' DEFERRABLE INITIALLY IMMEDIATE');
    expectedKeys.push({ name, target, local: local as string[], remote: remote as string[], update: actionCode[key.onUpdate], remove: actionCode[key.onDelete] });
  }
  const schemaOid = await preflightPostgresNewRelation(connection, { database: input.target.database, schema }, name,
    [...fields.map(field => field.name), ...checks.map(check => check.name), ...expectedKeys.map(key => key.name)], '表', children);
  const types = await connection.query('SELECT 1 FROM pg_catalog.pg_type WHERE typnamespace=$1::oid AND typname::text=$2 LIMIT 1',
    [schemaOid, name], { rows: 1, bytes: 256 });
  if (types.rows.length) throw Error('目标 schema 已存在同名类型 ' + quote(name));
  const statements = ['CREATE TABLE ' + sql + ' (\n  ' + definitions.join(',\n  ') + '\n)', ...indexes, ...comments];
  return { schemaOid, sql, statements, foreign, notes, parentKeys, enumPlans,
    targetColumns: fields.map(field => ({ name: field.name, type: field.type.display, nullable: field.nullable })),
    mapped: fields.map(field => ({ column: { name: field.name, type: field.type.display }, oid: field.type.oid, enumeration: field.type.enumPlan?.source })),
    reserved: [name, ...children].map(relation => quote(schema) + '.' + quote(relation)),
    parents: expectedKeys.map(key => key.target.target), async verify() {
      const relation = await readPostgresTransferRelation(connection, entry.target, { insert: true, update: false, delete: false });
      const enumColumns = enumPlans.length ? await readPostgresScalarTransferEnums(connection, relation.oid) : undefined;
      if (relation.kind !== 'r' || relation.columns.length !== fields.length || relation.columns.some((field, i) => {
        const expected = fields[i], actual = enumColumns?.get(field.name);
        const sameType = expected.type.enumPlan ? actual && postgresEnumMatchesPlan(expected.type.enumPlan, actual) :
          field.type === expected.type.display && relation.typeOids[i] === expected.type.oid;
        return field.name !== expected.name || !sameType || field.nullable !== expected.nullable || field.defaultValue !== expected.hasDefault;
      }) ||
        JSON.stringify(relation.keys) !== JSON.stringify(primary)) throw Error('新表「' + entry.target + '」的字段、类型或主键与预览不同');
      const catalogue = await connection.query(`
        SELECT c.relnamespace::text,
          ARRAY(SELECT i.relname::text FROM pg_catalog.pg_index ix JOIN pg_catalog.pg_class i ON i.oid=ix.indexrelid
                WHERE ix.indrelid=c.oid AND ix.indisvalid ORDER BY i.relname)::text,
          (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(a.attname, s.seqstart::text, s.seqmax::text, seq.relname) ORDER BY a.attnum)::text
           FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_depend d ON d.refobjid=a.attrelid AND d.refobjsubid=a.attnum AND d.deptype='i'
           JOIN pg_catalog.pg_sequence s ON s.seqrelid=d.objid JOIN pg_catalog.pg_class seq ON seq.oid=s.seqrelid
           WHERE a.attrelid=c.oid AND a.attidentity='d')
        FROM pg_catalog.pg_class c WHERE c.oid=$1::oid`, [relation.oid], { rows: 1, bytes: 64 * 1024 });
      const actual = catalogue.rows[0];
      const expectedIndexes = children.filter(name => !fields.some(field => field.identity?.sequence === name)).sort();
      const expectedIdentities = fields.flatMap(field => field.identity ? [[field.name, field.identity.start, field.identity.max, field.identity.sequence]] : []);
      if (catalogue.truncated || actual?.c0 !== schemaOid || actual.c1 !== '{' + expectedIndexes.join(',') + '}' ||
        JSON.stringify(actual.c2 === null ? [] : JSON.parse(String(actual.c2))) !== JSON.stringify(expectedIdentities))
        throw Error('新表「' + entry.target + '」的索引、schema 或自增序列与预览不同');
      if (checks.length || fields.some(field => field.timeDefault || field.enumDefault !== undefined || field.jsonDefault !== undefined)) {
        const { oid, output } = await readPostgresStructureFacts(connection, entry.target);
        const byName = new Map(output.constraints.map(constraint => [constraint.name, constraint]));
        const columns = new Map(relation.columns.map((column, index) => [column.name, {
          ...column, checkText: ['25', '1043'].includes(relation.typeOids[index]) ? checkText : undefined,
        }]));
        if (oid !== relation.oid || checks.some(expected => {
          const item = byName.get(expected.name);
          return !item?.validated || item.inherited || !item.check?.enforced || item.check.noInherit ||
            projectCrossEngineCheck(item.check.expression, 'postgresql', 'postgresql', name => columns.get(name)) !== expected.expression;
        })) throw Error('新表「' + entry.target + '」的 CHECK 与建表预览不一致');
        if (fields.some((field, index) => field.timeDefault && !sameStructureDefault(field.timeDefault,
          readPostgresStructureDefault(output.columns[index]?.defaultExpression, field.type.display))))
          throw Error('新表「' + entry.target + '」的时间默认值与建表预览不一致');
        if (fields.some((field, index) => field.enumDefault !== undefined &&
          readPostgresCastText(output.columns[index]?.defaultExpression, output.columns[index]?.type ?? '') !== field.enumDefault))
          throw Error('新表「' + entry.target + '」的枚举默认值与建表预览不一致');
        if (fields.some((field, index) => field.jsonDefault !== undefined &&
          readPostgresJsonDefault(output.columns[index]?.defaultExpression, field.type.display) !== field.jsonDefault))
          throw Error('新表「' + entry.target + '」的 JSON 默认值与建表预览不一致');
      }
      const keys = await connection.query(`SELECT f.conname, f.confrelid::text, f.confupdtype, f.confdeltype, f.convalidated,
        (SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.ordinality)::text FROM pg_catalog.unnest(f.conkey) WITH ORDINALITY k(attnum, ordinality)
         JOIN pg_catalog.pg_attribute a ON a.attrelid=f.conrelid AND a.attnum=k.attnum),
        (SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.ordinality)::text FROM pg_catalog.unnest(f.confkey) WITH ORDINALITY k(attnum, ordinality)
         JOIN pg_catalog.pg_attribute a ON a.attrelid=f.confrelid AND a.attnum=k.attnum)
        FROM pg_catalog.pg_constraint f WHERE f.conrelid=$1::oid AND f.contype='f'`, [relation.oid], { rows: 257, bytes: 512 * 1024 });
      if (keys.truncated || keys.rows.length !== expectedKeys.length) throw Error('新表外键数量与预览不同');
      const byName = new Map(keys.rows.map(row => [row.c0, row]));
      const parents = new Map<string, string>([[entry.target, relation.oid]]);
      for (const key of expectedKeys) {
        const row = byName.get(key.name);
        let parent = parents.get(key.target.target);
        if (!parent) { parent = (await readRelation(connection, key.target.target)).oid; parents.set(key.target.target, parent); }
        if (!row || row.c1 !== parent || row.c2 !== key.update || row.c3 !== key.remove || row.c4 !== 't' ||
          JSON.stringify(JSON.parse(String(row.c5))) !== JSON.stringify(key.local) ||
          JSON.stringify(JSON.parse(String(row.c6))) !== JSON.stringify(key.remote)) throw Error('新表外键绑定与预览不同');
      }
    } };
}
