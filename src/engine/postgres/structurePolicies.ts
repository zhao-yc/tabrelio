import { postgresPolicyDefinitionSchema, postgresPolicyRequiresReplacement, type PostgresPolicyCatalog,
  type PostgresPolicyDefinition } from '../../shared/postgresPolicy';
import type { PostgresConnection } from './connection';

export interface StructurePolicy {
  native: PostgresPolicyCatalog;
  shape: ReturnType<typeof policyShape>;
  definition?: PostgresPolicyDefinition;
  columns: string[];
  external: boolean;
}

function policyShape(policy: PostgresPolicyCatalog) {
  const { command, permissive, using, check, comment } = policy;
  // PUBLIC 是伪角色，和恰好使用同一拼写的普通角色按目录 OID 区分。
  const roles = policy.roles.length === 1 && policy.roles[0].oid === '0'
    ? null : policy.roles.map(role => role.oid === '0' ? null : role.name).sort();
  return { command, permissive, roles, using, check, comment };
}

/** 批量读取策略依赖，跨库只编译原生运算及本表字段的条件。角色单独在目标库解析。 */
export async function readPostgresStructurePolicies(connection: PostgresConnection, tableOid: string,
  policies: readonly PostgresPolicyCatalog[]): Promise<Map<string, StructurePolicy>> {
  if (!policies.length) return new Map();
  const result = await connection.query(`
    SELECT p.oid::text, EXISTS (
      SELECT FROM pg_catalog.pg_depend d
      WHERE d.classid='pg_catalog.pg_policy'::regclass AND d.objid=p.oid
        AND d.refobjid>=16384 AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=p.polrelid)
    ), pg_catalog.to_jsonb(ARRAY(
      SELECT DISTINCT a.attname::text COLLATE pg_catalog."C"
      FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_attribute a
        ON a.attrelid=d.refobjid AND a.attnum=d.refobjsubid AND NOT a.attisdropped
      WHERE d.classid='pg_catalog.pg_policy'::regclass AND d.objid=p.oid
        AND d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=p.polrelid AND d.refobjsubid>0
      ORDER BY 1
    ))::text
    FROM pg_catalog.pg_policy p WHERE p.polrelid=$1::oid
  `, [tableOid], { rows: 2001, bytes: 4 * 1024 * 1024 });
  if (result.truncated || result.rows.length !== policies.length) throw Error('PostgreSQL 策略依赖目录未完整返回');
  const byOid = new Map(result.rows.map(row => [row.c0, row]));
  return new Map(policies.map(native => {
    const found = byOid.get(native.oid);
    if (!found || (found.c1 !== 't' && found.c1 !== 'f') || typeof found.c2 !== 'string')
      throw Error('PostgreSQL 策略依赖目录无效');
    const columns: unknown = JSON.parse(found.c2);
    if (!Array.isArray(columns) || columns.some(name => typeof name !== 'string')) throw Error('策略引用字段无效');
    const shape = policyShape(native);
    const { comment: _comment, ...input } = shape;
    const parsed = postgresPolicyDefinitionSchema.safeParse(input);
    return [native.name, { native, shape, columns, external: found.c1 === 't', definition: parsed.data }];
  }));
}

export function postgresStructurePolicyBlocked(source: StructurePolicy | undefined, target: StructurePolicy | undefined): string | undefined {
  if (source?.native.rebuildBlocked || target?.native.rebuildBlocked) return '扩展绑定或带安全标签的策略仅供比较';
  if (!source) return undefined;
  if (!source.definition) return '策略条件或角色列表未能核对';
  const replaces = !target || postgresPolicyRequiresReplacement(target.native, source.definition);
  if (source.external && (replaces || source.native.using !== target.native.using || source.native.check !== target.native.check))
    return '策略条件依赖需单独核对的自定义函数、类型或其它关系';
  return undefined;
}
