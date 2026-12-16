import { z } from 'zod';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';

const oid = z.string().regex(/^\d+$/);
const enumeration = z.object({
  oid, arrayOid: oid, namespace: oid, schema: z.string(), name: z.string(), labels: z.array(z.string()),
  comment: z.string().nullable(), managed: z.boolean(), usable: z.boolean(),
}).strict();
const enumColumns = z.array(z.object({ name: z.string(), typeOid: oid }).strict());
type Enumeration = z.infer<typeof enumeration>;
export type TransferEnumColumn = { type: Enumeration; typeOid: string };
export type PostgresEnumDefinition = Pick<Enumeration, 'schema' | 'name' | 'labels' | 'comment' | 'managed'>;
export type TransferEnumPlan<Source extends PostgresEnumDefinition = Enumeration> = {
  source: Source; namespace: string; existing?: Enumeration; sql: string[];
};
const budget = () => ({ rows: 2001, bytes: 4 * 1024 * 1024 });

const enumJson = `pg_catalog.jsonb_build_object('oid', e.oid::text, 'arrayOid', e.typarray::text,
  'namespace', n.oid::text, 'schema', n.nspname::text, 'name', e.typname::text,
  'labels', COALESCE((SELECT pg_catalog.jsonb_agg(l.enumlabel::text ORDER BY l.enumsortorder)
    FROM pg_catalog.pg_enum l WHERE l.enumtypid=e.oid), '[]'::jsonb),
  'comment', pg_catalog.obj_description(e.oid, 'pg_type'), 'managed', EXISTS (
    SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_type'::regclass AND d.objid=e.oid AND d.deptype IN ('e','x')
  ), 'usable', pg_catalog.has_schema_privilege(n.oid, 'USAGE') AND pg_catalog.has_type_privilege(e.oid, 'USAGE'))::text`;
const qualified = (type: PostgresEnumDefinition) => quote(type.schema) + '.' + quote(type.name);
const sameEnum = (left: PostgresEnumDefinition, right: PostgresEnumDefinition) =>
  left.schema === right.schema && left.name === right.name && JSON.stringify(left.labels) === JSON.stringify(right.labels);
const isArray = (field: TransferEnumColumn) => field.typeOid === field.type.arrayOid;

/** 只接受原生枚举及其真正的数组类型。域、用户自定义数组和复合类型不参与此计划。 */
export async function readPostgresTransferEnumColumns(connection: PostgresConnection, tableOid: string) {
  const result = await connection.query(`
    WITH fields AS (
      SELECT a.attname::text AS name, a.atttypid AS type_oid,
        CASE WHEN t.typtype='e' THEN t.oid ELSE element.oid END AS enum_oid
      FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid=a.atttypid
      LEFT JOIN pg_catalog.pg_type element ON element.oid=t.typelem AND element.typarray=t.oid AND element.typtype='e'
      WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped AND (t.typtype='e' OR element.oid IS NOT NULL)
    )
    SELECT ${enumJson}, (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name', f.name, 'typeOid', f.type_oid::text)
      ORDER BY f.name COLLATE pg_catalog."C") FROM fields f WHERE f.enum_oid=e.oid)::text
    FROM (SELECT DISTINCT enum_oid FROM fields) referenced
    JOIN pg_catalog.pg_type e ON e.oid=referenced.enum_oid
    JOIN pg_catalog.pg_namespace n ON n.oid=e.typnamespace
    ORDER BY n.nspname COLLATE pg_catalog."C", e.typname COLLATE pg_catalog."C"`, [tableOid], budget());
  if (result.truncated) throw Error('枚举列目录超出核对预算');
  const fields = new Map<string, TransferEnumColumn>();
  for (const row of result.rows) {
    const type = enumeration.parse(JSON.parse(String(row.c0)));
    for (const { name, typeOid } of enumColumns.parse(JSON.parse(String(row.c1)))) fields.set(name, { type, typeOid });
  }
  return fields;
}

/** 跨引擎原生 ENUM 只接收标量。枚举数组没有可保留同一类型的 InnoDB 对应字段。 */
export async function readPostgresScalarTransferEnums(connection: PostgresConnection, tableOid: string) {
  const columns = await readPostgresTransferEnumColumns(connection, tableOid);
  return new Map([...columns].filter(([, field]) => !isArray(field)));
}

/** 复用同名且成员顺序一致的目标类型。缺失的独立枚举随新表事务建立。 */
export async function preparePostgresTransferEnums(connection: PostgresConnection, fields: ReadonlyMap<string, TransferEnumColumn>) {
  const types = [...new Map([...fields.values()].map(({ type }) => [type.oid, type])).values()];
  return preparePostgresEnumDefinitions(connection, types);
}

/** 跨引擎的来源没有 PostgreSQL OID，仍使用同一套目标类型身份和有序成员校验。 */
export async function preparePostgresEnumDefinitions<Source extends PostgresEnumDefinition>(connection: PostgresConnection,
  types: readonly Source[], skipUnavailable = false): Promise<TransferEnumPlan<Source>[]> {
  if (!types.length) return [];
  if (!connection.standardStrings) throw Error('枚举标签的字符串模式未确认');
  const result = await connection.query(`
    SELECT n.oid::text, e.typtype, CASE WHEN e.typtype='e' THEN ${enumJson} END,
      pg_catalog.has_schema_privilege(n.oid, 'USAGE') AND pg_catalog.has_schema_privilege(n.oid, 'CREATE'),
      pg_catalog.current_setting('max_identifier_length')::int
    FROM pg_catalog.jsonb_array_elements($1::jsonb) WITH ORDINALITY AS requested(item, position)
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname::text COLLATE pg_catalog."C"=requested.item->>'schema'
    LEFT JOIN pg_catalog.pg_type e ON e.typnamespace=n.oid AND e.typname::text COLLATE pg_catalog."C"=requested.item->>'name'
    ORDER BY requested.position`, [JSON.stringify(types.map(({ schema, name }) => ({ schema, name })))], budget());
  if (result.truncated || result.rows.length !== types.length) throw Error('目标枚举目录未完整返回');
  return types.flatMap((source, index): TransferEnumPlan<Source>[] => {
    const row = result.rows[index], name = qualified(source);
    const unavailable = (reason: string) => {
      if (skipUnavailable) return [];
      throw Error(reason + '：' + name);
    };
    if (typeof row.c0 !== 'string') return unavailable('目标缺少枚举所在 schema');
    if (row.c1 !== null) {
      const existing = row.c1 === 'e' ? enumeration.parse(JSON.parse(String(row.c2))) : undefined;
      if (!existing?.usable || !sameEnum(source, existing)) return unavailable('目标枚举类型或成员顺序不兼容');
      return [{ source, namespace: row.c0, existing, sql: [] }];
    }
    if (source.managed) return unavailable('目标需已有与来源扩展匹配的枚举');
    if (row.c3 !== 't' || source.schema.startsWith('pg_') || source.schema === 'information_schema')
      return unavailable('目标 schema 缺少新建枚举的权限');
    const limit = Number(row.c4);
    if (Buffer.byteLength(source.name) > limit) return unavailable('枚举类型名超过目标标识符长度');
    if (connection.serverEncoding === 'UTF8' && source.labels.some(label => Buffer.byteLength(label) > limit))
      return unavailable('枚举成员超过目标允许的字节长度');
    const sql = ['CREATE TYPE ' + name + ' AS ENUM (' + source.labels.map(postgresDdlLiteral).join(', ') + ')'];
    if (source.comment !== null) sql.push('COMMENT ON TYPE ' + name + ' IS ' + postgresDdlLiteral(source.comment));
    return [{ source, namespace: row.c0, sql }];
  });
}

/** 同批表共用同一个枚举。发现目标名称冲突或计划期间的目录漂移时中止。 */
export function postgresTransferEnumSql<Source extends PostgresEnumDefinition>(plans: readonly TransferEnumPlan<Source>[], targets: readonly string[]) {
  const result = new Map<string, TransferEnumPlan<Source>>(), reserved = new Set(targets);
  for (const plan of plans) {
    const name = qualified(plan.source), previous = result.get(name);
    if (reserved.has(name)) throw Error('目标枚举与待建的表或视图名称冲突：' + name);
    if (previous && JSON.stringify(previous) !== JSON.stringify(plan)) throw Error('批内枚举定义或目标身份已变化：' + name);
    result.set(name, plan);
  }
  return [...result.values()].flatMap(plan => plan.sql);
}

/** 原生创建后回读真实类型身份、成员顺序及目标 schema。 */
export function postgresEnumMatchesPlan(plan: TransferEnumPlan<PostgresEnumDefinition>, found: TransferEnumColumn) {
  return found.type.usable && sameEnum(plan.source, found.type) && found.type.namespace === plan.namespace &&
    (plan.existing ? found.type.oid === plan.existing.oid && found.type.arrayOid === plan.existing.arrayOid :
      found.type.comment === plan.source.comment && !found.type.managed);
}

export function compatiblePostgresTransferEnums(left: TransferEnumColumn | undefined, right: TransferEnumColumn | undefined) {
  return !!left && !!right && right.type.usable && isArray(left) === isArray(right) && sameEnum(left.type, right.type);
}

export function verifyPostgresCreatedEnums(source: ReadonlyMap<string, TransferEnumColumn>, actual: ReadonlyMap<string, TransferEnumColumn>,
  plans: readonly TransferEnumPlan[]) {
  const byOid = new Map(plans.map(plan => [plan.source.oid, plan]));
  if (source.size !== actual.size) throw Error('目标枚举列的数量与来源不同，整批未提交');
  for (const [column, field] of source) {
    const found = actual.get(column), plan = byOid.get(field.type.oid);
    if (!plan || !found || !compatiblePostgresTransferEnums(field, found) || !postgresEnumMatchesPlan(plan, found))
      throw Error('目标字段的枚举定义或绑定与预览不同：' + column);
  }
}
