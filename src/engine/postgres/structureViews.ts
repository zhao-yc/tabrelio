import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresViewCompareInput, PostgresViewStaged } from '../../shared/postgresViewCompare';
import type { PostgresTransferViewReferencePair } from '../../shared/postgresTableTransfer';
import type { PostgresConnection } from './connection';
import { orderPostgresViews } from './viewBatch';
import type { TransferEnumPlan } from './tableTransferEnums';
import { preparePostgresViewSync, readPostgresViewComparison, type PostgresViewDependency } from './viewCompare';
import { postgresViewLockSql } from './viewDefinition';
import { postgresStructureTableName } from './structureDefinitions';

type Relation = { sourceOid: string; target: string; oid?: string };
type ViewSelection = PostgresViewStaged | (Pick<PostgresViewStaged, 'source' | 'target'> & {
  create: true; selected: ['create']; comparison?: undefined;
});
type Scope = Omit<PostgresViewCompareInput['source'], 'table'>;
type Batch = { source: Scope; target: Scope; views?: readonly ViewSelection[]; viewPairs?: readonly { source: string; target: string }[];
  viewReferencePairs?: readonly PostgresTransferViewReferencePair[]; unselectedPartitions?: ReadonlySet<string> };
type Snapshots = Awaited<ReturnType<typeof readPostgresViewComparison>>;
const small = { rows: 2, bytes: 8192 };

/** 表和父视图就绪后安装视图。只对源目录确认且清单明确配对的依赖改写查询。 */
export async function preparePostgresStructureViews(source: PostgresConnection, target: PostgresConnection, input: Batch,
  bindings: ReadonlyMap<string, string>, tables: Relation[], reserved: ReadonlySet<string>, writing: boolean, check: () => void,
  enumPlans: readonly TransferEnumPlan[] = []) {
  const views = input.views ?? [];
  if (!views.length) return [];
  if (writing) {
    for (const name of views.filter(view => !view.create).map(view => view.target).sort()) {
      await target.query(postgresViewLockSql(name, postgresRelationName(name).schema), undefined, small, undefined, 'extended');
      check();
    }
  }
  const entries: { view: typeof views[number]; snapshot: Snapshots; dependencies: PostgresViewDependency[] }[] = [];
  for (const view of views) {
    if (reserved.has(view.target)) throw Error('视图目标与同批待建表、索引或序列名称冲突 ' + view.target);
    const snapshot = await readPostgresViewComparison(source, target, {
      source: { ...input.source, table: view.source }, target: { ...input.target, table: view.target }, create: view.create,
    }, check);
    if (view.comparison !== undefined && snapshot.report.stamp !== view.comparison)
      throw Error('视图定义或依赖已变化，请重新比较 ' + view.target);
    entries.push({ view, snapshot, dependencies: view.create || view.selected.includes('definition') ? snapshot.left.deps : [] });
  }
  const relations = new Map(tables.map(table => [table.sourceOid, table]));
  const sourcesByOid = new Map<string, string>();
  const paired = new Map(bindings);
  const expectedRelations = new Map(input.viewReferencePairs?.map(pair => [postgresStructureTableName(pair.source), pair.kind]));
  for (const pair of input.viewReferencePairs ?? []) paired.set(postgresStructureTableName(pair.source), postgresStructureTableName(pair.target));
  for (const { view, snapshot } of entries) {
    const sourceOid = snapshot.left.facts.oid;
    relations.set(sourceOid, { sourceOid, target: view.target, oid: snapshot.right?.facts.oid });
    sourcesByOid.set(sourceOid, view.source);
    paired.set(view.source, view.target);
  }
  const targetPairs = new Map([...paired].map(([sourceName, targetName]) => [targetName, sourceName]));
  const referenceViews = new Set(input.viewPairs?.map(({ source }) => postgresStructureTableName(source)));
  const referenced = new Set(entries.flatMap(entry => entry.dependencies.flatMap(dep => dep.relation ?? [])));
  if (referenced.size > 8192) throw Error('批量结构同步的视图依赖超过目录预算');
  const names = new Map<string, string>();
  if (referenced.size) {
    const result = await source.query(`SELECT c.oid::text, n.nspname::text, c.relname::text
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=ANY($1::oid[])`,
    [[...referenced]], { rows: 8192, bytes: 4 * 1024 * 1024 });
    if (result.truncated || result.rows.length !== referenced.size) throw Error('来源视图的依赖身份读取不完整');
    for (const row of result.rows) {
      if (typeof row.c0 !== 'string' || typeof row.c1 !== 'string' || typeof row.c2 !== 'string') throw Error('来源视图的依赖身份读取不完整');
      names.set(row.c0, quote(row.c1) + '.' + quote(row.c2));
    }
    check();
  }
  const ordered = orderPostgresViews(entries.map(entry => ({ ...entry, source: entry.view.source,
    dependencies: [...new Set(entry.dependencies.flatMap(dep => dep.relation ? sourcesByOid.get(dep.relation) ?? [] : []))],
  })));
  const pendingTypes = new Set(enumPlans.flatMap(({ source, existing }) => existing ? [] : [source.oid, source.arrayOid]));
  const plans: { view: typeof views[number]; plan: Awaited<ReturnType<typeof preparePostgresViewSync>> }[] = [];
  const used = new Set<string>();
  for (const { view, snapshot } of ordered) {
    const plan = await preparePostgresViewSync(target, view.target, snapshot, view.selected, check, dep => {
      if (!dep.relation) return;
      const name = names.get(dep.relation)!;
      if (input.unselectedPartitions?.has(name)) throw Error('请一并选择视图引用的待建分区 ' + name);
      const destination = paired.get(name), owner = targetPairs.get(name);
      const expected = expectedRelations.get(name);
      if (expected) {
        if (dep.address.kind !== expected && dep.address.kind !== expected + ' column')
          throw Error('配对的来源视图依赖类型已变化：' + name);
        used.add(name);
      }
      if (referenceViews.has(name) && !/^view(?: column)?$/.test(dep.address.kind))
        throw Error('配对的来源依赖已不是普通视图：' + name);
      if (!destination && owner && owner !== name) throw Error('视图未配对的依赖名称已被其他目标占用：' + name);
      const planned = relations.get(dep.relation);
      if (!destination || destination === name) return planned && { source: name, target: planned.target, oid: planned.oid, pending: true };
      const original = postgresRelationName(name), mapped = postgresRelationName(destination);
      const { kind, names: addressNames } = dep.address;
      if (!/^(?:table|view)(?: column)?$/.test(kind) || addressNames[0] !== original.schema || addressNames[1] !== original.name)
        throw Error('异名依赖需要普通表或视图的目录地址：' + name);
      return { source: name, target: destination, oid: planned?.oid, pending: !!planned,
        address: { ...dep.address, names: [mapped.schema, mapped.name, ...addressNames.slice(2)] } };
    }, dep => dep.address.kind === 'type' && pendingTypes.has(dep.binding[1]));
    plans.push({ view, plan });
  }
  for (const name of expectedRelations.keys()) if (!used.has(name)) throw Error('所选视图不再引用配对对象：' + name);
  return plans;
}
