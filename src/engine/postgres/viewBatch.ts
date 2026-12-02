import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresViewColumnsSql, postgresViewOptionsSql, postgresViewQuery } from '../../shared/postgresCreateView';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import { postgresViewBatchLimits, type PostgresViewBatchInput } from '../../shared/postgresViewCompare';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './createTable';
import { startPostgresStructureTransactions } from './structureCompare';
import { readPostgresViewSnapshot, resolvePostgresViewDependencies } from './viewCompare';

type View = Awaited<ReturnType<typeof readPostgresViewSnapshot>>;
type Pair = PostgresViewBatchInput['views'][number];
type ViewEntry = Pair & { view: View; dependencies: string[] };
type ViewPlan = ViewEntry & {
  staged: string; namespace: string; stagedNamespace: string;
  resolved: Awaited<ReturnType<typeof resolvePostgresViewDependencies>>;
  create: string[]; free: string[]; relocate: string[];
};
const small = () => ({ rows: 2, bytes: 4096 });
const json = (value: unknown) => JSON.stringify(value);
const digest = (value: unknown) => createHash('sha256').update(json(value)).digest('hex');
const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);

/** 保持用户清单中无依赖视图的顺序，有父视图时先创建父项。 */
export function orderPostgresViews<T extends { source: string; dependencies: readonly string[] }>(entries: readonly T[]) {
  const pending = [...entries], available = new Set<string>(), ordered: T[] = [];
  while (pending.length) {
    const index = pending.findIndex(entry => entry.dependencies.every(name => available.has(name)));
    if (index < 0) throw Error('所选来源视图中存在循环依赖');
    const [entry] = pending.splice(index, 1);
    ordered.push(entry);
    available.add(entry.source);
  }
  return ordered;
}

/** 只核对目标事务内保存的重写树，ALTER 改名后不按 SQL 显示文本比较。 */
async function ruleVersion(connection: PostgresConnection, oid: string) {
  const reply = await connection.query(`SELECT pg_catalog.md5(r.ev_action::text) FROM pg_catalog.pg_rewrite r
    WHERE r.ev_class=$1::oid AND r.rulename='_RETURN'`, [oid], small());
  if (reply.truncated || typeof reply.rows[0]?.c0 !== 'string') throw Error('目标视图重写规则读取不完整');
  return reply.rows[0].c0;
}

const withoutDisplayNames = ({ type: _type, collation: _collation, ...column }: View['columns'][number]) => column;
const boundObjects = (view: View) => view.deps.map(dep => json(dep.binding)).sort();

/** 在源快照确定依赖，目标先按原限定名建被引用项，再原生改名，避免重写查询文本和误绑。 */
export async function preparePostgresViewBatch(source: PostgresConnection, target: PostgresConnection,
  input: PostgresViewBatchInput, writing: boolean, check: () => void) {
  await startPostgresStructureTransactions(source, target, writing);
  const snapshots: (Pair & { view: View })[] = [];
  for (const pair of input.views) {
    snapshots.push({ ...pair, view: await readPostgresViewSnapshot(source, pair.source) });
    check();
  }
  const sources = new Map(snapshots.map(item => [item.view.facts.oid, item.source]));
  const dependencySource = (dep: View['deps'][number]) => dep.relation ? sources.get(dep.relation) : undefined;
  const ordered = orderPostgresViews(snapshots.map(entry => ({
    ...entry, dependencies: [...new Set(entry.view.deps.flatMap(dep => dependencySource(dep) ?? []))],
  })));
  const pinned = new Set(ordered.flatMap(entry => entry.dependencies));
  const finalNames = new Set(ordered.map(entry => entry.target));
  const stagedNames = new Set<string>(), temporaryNames = new Set<string>();
  const preflight = (table: string, columns: string[]) => {
    const name = postgresRelationName(table);
    return preflightPostgresNewRelation(target, { database: input.target.database, schema: name.schema }, name.name, columns, '视图');
  };
  const plans: ViewPlan[] = [];
  for (const entry of ordered) {
    const final = postgresRelationName(entry.target);
    const temporary = '_tabrelio_view_' + digest([entry.source, entry.target]).slice(0, 24);
    const staged = pinned.has(entry.source) ? entry.source : pinned.has(entry.target) ? qualified(final.schema, temporary) : entry.target;
    const before = postgresRelationName(staged);
    const namespace = await preflight(entry.target, entry.view.facts.columns);
    const stagedNamespace = staged === entry.target ? namespace : await preflight(staged, entry.view.facts.columns);
    if (stagedNames.has(staged)) throw Error('批次建立依赖时的视图名称冲突 ' + staged);
    stagedNames.add(staged);
    const free: string[] = [], relocate: string[] = [];
    if (staged !== entry.target) {
      const oldTemporary = qualified(before.schema, temporary), newTemporary = qualified(final.schema, temporary);
      for (const candidate of new Set([oldTemporary, newTemporary])) {
        if (finalNames.has(candidate) || temporaryNames.has(candidate) || pinned.has(candidate))
          throw Error('批量视图的临时名称冲突 ' + candidate);
        temporaryNames.add(candidate);
        if (candidate !== staged) await preflight(candidate, []);
      }
      if (staged !== oldTemporary) free.push('ALTER VIEW ' + staged + ' RENAME TO ' + quote(temporary));
      if (before.schema !== final.schema) relocate.push('ALTER VIEW ' + oldTemporary + ' SET SCHEMA ' + quote(final.schema));
      relocate.push('ALTER VIEW ' + newTemporary + ' RENAME TO ' + quote(final.name));
    }
    const deps = entry.view.deps;
    const external = deps.filter(dep => !dependencySource(dep)).map(dep => dep.address);
    const resolved = await resolvePostgresViewDependencies(target, external);
    const { definition, options, comment } = entry.view.detail;
    const create = ['CREATE VIEW ' + staged + postgresViewColumnsSql(entry.view.facts.columns) +
      postgresViewOptionsSql(options) + ' AS\n' + postgresViewQuery(definition)];
    if (comment !== null) create.push('COMMENT ON VIEW ' + staged + ' IS ' + postgresDdlLiteral(comment));
    plans.push({ ...entry, staged, namespace, stagedNamespace, resolved, create, free, relocate });
    check();
  }
  const changes = [...plans.flatMap(plan => plan.free), ...plans.flatMap(plan => plan.relocate)];
  const sql = [...plans.flatMap(plan => plan.create), ...changes];
  if (Buffer.byteLength(sql.join(';\n')) > postgresViewBatchLimits.sqlBytes) throw Error('批量视图 SQL 超过预览预算');
  const execute = async (statements: string[]) => {
    for (const statement of statements) {
      await target.query(statement, undefined, small(), undefined, 'extended');
      check();
    }
  };
  return { sql, stamp: digest([plans, changes]),
    views: plans.map(({ source, target, dependencies }) => ({ source, target, dependencies })), async apply() {
      const created = new Map<string, { view: View; rule: string }>();
      for (const plan of plans) {
        await execute(plan.create);
        const current = await readPostgresViewSnapshot(target, plan.staged);
        const deps = plan.view.deps;
        if (current.facts.namespace !== plan.stagedNamespace || json(current.detail) !== json(plan.view.detail) ||
            json(current.deps.map(dep => dep.address)) !== json(deps.map(dep => dep.address)))
          throw Error('目标视图定义、属性或依赖与来源不同 ' + plan.staged);
        const external = current.deps.filter((_dep, i) => !dependencySource(deps[i])).map(dep => dep.binding);
        const correctParents = current.deps.every((dep, i) => {
          const parent = dependencySource(deps[i]);
          return !parent || dep.relation === created.get(parent)?.view.facts.oid;
        });
        if (json(external) !== json(plan.resolved) || !correctParents)
          throw Error('目标视图依赖没有绑定预览对象 ' + plan.staged);
        created.set(plan.source, { view: current, rule: await ruleVersion(target, current.facts.oid) });
        check();
      }
      await execute(changes);
      for (const plan of plans) {
        const before = created.get(plan.source)!;
        const after = await readPostgresViewSnapshot(target, plan.target);
        if (after.facts.oid !== before.view.facts.oid || after.facts.namespace !== plan.namespace ||
            after.facts.owner !== before.view.facts.owner || after.facts.acl !== before.view.facts.acl ||
            after.detail.comment !== before.view.detail.comment || json(after.detail.options) !== json(before.view.detail.options) ||
            json(after.columns.map(withoutDisplayNames)) !== json(before.view.columns.map(withoutDisplayNames)) ||
            json(boundObjects(after)) !== json(boundObjects(before.view)) || await ruleVersion(target, after.facts.oid) !== before.rule)
          throw Error('批量视图改名后的身份、规则或依赖未确认 ' + plan.target);
        check();
      }
    } };
}
