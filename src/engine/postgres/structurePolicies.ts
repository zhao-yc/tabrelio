import { createHash } from 'node:crypto';
import { postgresPolicyDefinitionSchema, postgresPolicyRequiresReplacement, type PostgresPolicyCatalog,
  type PostgresPolicyDefinition } from '../../shared/postgresPolicy';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier } from '../../shared/postgresSql';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';
import { readPostgresRelationSecurity } from './relationStructure';
import { bindPostgresPolicyRoles, postgresCreatePolicySql, postgresRowSecuritySql } from './tablePolicies';

export interface StructurePolicy {
  native: PostgresPolicyCatalog;
  shape: ReturnType<typeof policyShape>;
  definition?: PostgresPolicyDefinition;
  columns: string[];
  external: boolean;
  bindings?: string;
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
  policies: readonly PostgresPolicyCatalog[], sameDatabase = false): Promise<Map<string, StructurePolicy>> {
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
    ))::text, CASE WHEN $2::boolean THEN pg_catalog.to_jsonb(ARRAY(
      SELECT pg_catalog.jsonb_build_array(d.refclassid::text, d.refobjid::text, d.refobjsubid, d.deptype::text)
      FROM pg_catalog.pg_depend d
      WHERE d.classid='pg_catalog.pg_policy'::regclass AND d.objid=p.oid
        AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=p.polrelid)
      ORDER BY d.refclassid, d.refobjid, d.refobjsubid, d.deptype
    ))::text END
    FROM pg_catalog.pg_policy p WHERE p.polrelid=$1::oid
  `, [tableOid, sameDatabase], { rows: 2001, bytes: 4 * 1024 * 1024 });
  if (result.truncated || result.rows.length !== policies.length) throw Error('PostgreSQL 策略依赖目录未完整返回');
  const byOid = new Map(result.rows.map(row => [row.c0, row]));
  return new Map(policies.map(native => {
    const found = byOid.get(native.oid);
    if (!found || (found.c1 !== 't' && found.c1 !== 'f') || typeof found.c2 !== 'string' ||
        (sameDatabase && typeof found.c3 !== 'string'))
      throw Error('PostgreSQL 策略依赖目录无效');
    const columns: unknown = JSON.parse(found.c2);
    if (!Array.isArray(columns) || columns.some(name => typeof name !== 'string')) throw Error('策略引用字段无效');
    const shape = policyShape(native);
    const { comment: _comment, ...input } = shape;
    const parsed = postgresPolicyDefinitionSchema.safeParse(input);
    return [native.name, { native, shape, columns, external: found.c1 === 't', definition: parsed.data,
      bindings: typeof found.c3 === 'string' ? found.c3 : undefined }];
  }));
}

export function postgresStructurePolicyBlocked(source: StructurePolicy | undefined, target: StructurePolicy | undefined,
  sameDatabase = false): string | undefined {
  if (source?.native.rebuildBlocked || target?.native.rebuildBlocked) return '扩展绑定或带安全标签的策略仅供比较';
  if (!source) return undefined;
  if (!source.definition) return '策略条件或角色列表未能核对';
  const replaces = !target || postgresPolicyRequiresReplacement(target.native, source.definition);
  if (source.external && !(sameDatabase && source.bindings !== undefined) &&
      (replaces || source.native.using !== target.native.using || source.native.check !== target.native.check))
    return '策略条件依赖需单独核对的自定义函数、类型或其它关系';
  return undefined;
}

/** 在历史记录就绪后启用策略。同库可核对原依赖 OID，跨库只重建可单独解析的定义。
 * 回读使用执行事务的连接。单表复制的预览连接在确认前已关闭。
 */
export async function preparePostgresCopiedPolicies(target: PostgresConnection, table: string,
  state: Pick<PostgresStructureResult, 'rowSecurity' | 'forceRowSecurity'>, policies: ReadonlyMap<string, StructurePolicy>,
  { check, sameDatabase = false }: { check?: () => void; sameDatabase?: boolean } = {}) {
  const expected: { policy: StructurePolicy; roles: string[] }[] = [];
  const statements: string[] = [];
  for (const [name, policy] of policies) {
    const blocked = postgresStructurePolicyBlocked(policy, undefined, sameDatabase);
    if (blocked) throw Error('无法随表迁移策略 ' + name + '：' + blocked);
    const definition = policy.definition;
    if (!definition || !target.standardStrings) throw Error('策略定义或字符串模式未核对：' + name);
    const roles = await bindPostgresPolicyRoles(target, definition.roles);
    if (sameDatabase && roles.join(',') !== policy.native.roles.map(role => role.oid).sort().join(','))
      throw Error('来源行级策略角色已变化：' + name);
    check?.();
    const qualified = postgresIdentifier(name) + ' ON ' + table;
    statements.push(postgresCreatePolicySql(qualified, definition));
    if (policy.native.comment !== null) statements.push('COMMENT ON POLICY ' + qualified + ' IS ' + postgresDdlLiteral(policy.native.comment));
    expected.push({ policy, roles });
  }
  statements.push(...postgresRowSecuritySql(table, { rowSecurity: false, forceRowSecurity: false },
    { enabled: state.rowSecurity, forced: state.forceRowSecurity }));
  const stamp = expected.map(({ policy, roles }) => [policy.native.oid, policy.native.roles, policy.columns, roles]);
  return { statements, stamp, async verify(connection: PostgresConnection, oid: string,
    actual: Pick<PostgresStructureResult, 'rowSecurity' | 'forceRowSecurity' | 'policies'>) {
    if (actual.rowSecurity !== state.rowSecurity || actual.forceRowSecurity !== state.forceRowSecurity ||
        (actual.policies?.length ?? 0) !== expected.length)
      throw Error('目标行级安全状态或策略数量与预览不同，整批未提交');
    const current = await readPostgresStructurePolicies(connection, oid, actual.policies ?? [], sameDatabase);
    for (const { policy, roles } of expected) {
      const item = current.get(policy.native.name);
      if (!item?.definition || item.native.rebuildBlocked || (sameDatabase ? item.bindings !== policy.bindings : item.external) ||
          JSON.stringify(item.shape) !== JSON.stringify(policy.shape) || JSON.stringify(item.columns) !== JSON.stringify(policy.columns) ||
          item.native.roles.map(role => role.oid).sort().join(',') !== roles.join(','))
        throw Error('目标行级策略定义、对象依赖或角色绑定与预览不同：' + policy.native.name);
    }
    check?.();
  } };
}

/** 新分区无论随整棵树新建还是附加到已有树，都要按目标角色重放各自的完整策略。 */
export async function preparePostgresPartitionPolicies(source: PostgresConnection, target: PostgresConnection,
  sourceOid: string, table: string, check: () => void, sameDatabase = false) {
  const readSource = async () => {
    const state = await readPostgresRelationSecurity(source, sourceOid);
    const policies = await readPostgresStructurePolicies(source, sourceOid, state.policies ?? [], sameDatabase);
    const stamp = createHash('sha256').update(JSON.stringify([state, [...policies]])).digest('hex');
    check();
    return { state, policies, stamp };
  };
  const { state, policies, stamp } = await readSource();
  const plan = await preparePostgresCopiedPolicies(target, table, state, policies, { check, sameDatabase });
  return {
    statements: plan.statements, stamp: [stamp, plan.stamp],
    async verifySource() {
      if ((await readSource()).stamp !== stamp) throw Error('来源分区策略在复制期间变化：' + table);
    },
    async verify(oid: string) {
      await plan.verify(target, oid, await readPostgresRelationSecurity(target, oid));
    },
  };
}
