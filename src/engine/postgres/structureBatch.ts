import { createHash } from 'node:crypto';
import { postgresStructureCompareZh, type PostgresStructureBatchPreviewInput } from '../../shared/postgresStructureCompare';
import { postgresTableTransferLimits } from '../../shared/postgresTableTransfer';
import type { PostgresConnection } from './connection';
import { readPostgresForeignTarget } from './foreignKeyEdit';
import { commitPostgresStructureSync, preparePostgresStructureSync, readPostgresStructureSnapshots,
  startPostgresStructureTransactions } from './structureCompare';
import { postgresStructurePairBindings, postgresStructureTableName } from './structureDefinitions';
import { assertDistinctPostgresRelations } from './tableTransfer';

type Snapshots = Awaited<ReturnType<typeof readPostgresStructureSnapshots>>;
const small = { rows: 2, bytes: 8192 };
const reference = ({ facts }: Snapshots['left']) => ({ schema: facts.output.schema, name: facts.output.name });

/** 候选键来自两端目录。保留未选目标键，只加入用户明确选中的来源键。 */
async function projectedKeys(source: PostgresConnection, target: PostgresConnection, snapshot: Snapshots, selected: readonly string[]) {
  const { left, right } = snapshot;
  const [before, origin] = await Promise.all([
    readPostgresForeignTarget(target, reference(right)), readPostgresForeignTarget(source, reference(left), true),
  ]);
  if ((before?.keys.length ?? 0) > 128 || (origin?.keys.length ?? 0) > 128) throw Error('外键父表的唯一键超过核对范围');
  const active = new Set(selected);
  const keys = (side: Snapshots['left'], eligible: typeof before, copied: boolean) => {
    const names = new Map([...side.facts.indexIds].map(([name, oid]) => [oid, name]));
    return (eligible?.keys ?? []).flatMap(key => {
      const name = names.get(key.oid), definition = name && side.indexes.get(name);
      if (!definition) throw Error('无法核对外键支持索引的目录身份');
      const selection = JSON.stringify(definition.constraint ? ['constraint', definition.constraint] : ['index', definition.name]);
      return active.has(selection) === copied ? [key.columns.map(column => column.name)] : [];
    });
  };
  return { oid: right.facts.oid, keys: [...keys(right, before, false), ...keys(left, origin, true)] };
}

/** 所有目标表共用一个写事务，先持有整批锁并复核目录，再跨表按 DDL 阶段排序。 */
export async function preparePostgresStructureBatch(source: PostgresConnection, target: PostgresConnection,
  input: PostgresStructureBatchPreviewInput, writing: boolean, check: () => void) {
  const tables = input.tables.map(table => ({ ...table, source: postgresStructureTableName(table.source), target: postgresStructureTableName(table.target) }));
  const leftNames = new Set(tables.map(table => table.source)), rightNames = new Set(tables.map(table => table.target));
  if (leftNames.size !== tables.length || rightNames.size !== tables.length) throw Error('批量结构同步含重复表配对');
  const bindings = postgresStructurePairBindings(input.tablePairs ?? tables);
  if (tables.some(table => bindings.get(table.source) !== table.target)) throw Error('所选表与多表清单配对不一致');
  await startPostgresStructureTransactions(source, target, writing);
  for (const connection of [source, target]) {
    // 批次的总时限仍由原双端任务管理，来源持锁时允许等待另一端完成目录核对和 DDL。
    await connection.query(`SET LOCAL idle_in_transaction_session_timeout = '${postgresTableTransferLimits.timeoutMs}ms'`, undefined, small);
  }
  if (writing) {
    for (const table of [...leftNames].sort()) {
      await source.query(`LOCK TABLE ONLY ${table} IN ACCESS SHARE MODE`, undefined, small);
      check();
    }
  }
  if (source.database === target.database && [...leftNames].some(name => rightNames.has(name)))
    await assertDistinctPostgresRelations(source, target);
  check();
  if (writing) {
    for (const table of [...rightNames].sort()) {
      await target.query(`LOCK TABLE ONLY ${table} IN ACCESS EXCLUSIVE MODE`, undefined, small);
      check();
    }
    await target.query("SET LOCAL statement_timeout = '120s'", undefined, small);
  }

  const snapshots = new Map<string, { snapshot: Snapshots; selected: string[] }>();
  for (const table of tables) {
    const snapshot = await readPostgresStructureSnapshots(source, target, table.source, table.target, check, bindings);
    if (snapshot.report.stamp !== table.comparison) throw Error(postgresStructureCompareZh.stale + '：' + table.target);
    snapshots.set(table.target, { snapshot, selected: table.selected });
  }
  const projected = new Map<string, Awaited<ReturnType<typeof projectedKeys>>>();
  const parents = {
    async keys(name: string) {
      const entry = snapshots.get(name);
      if (!entry) return;
      const keys = projected.get(name) ?? await projectedKeys(source, target, entry.snapshot, entry.selected);
      projected.set(name, keys);
      return keys;
    },
  };
  const plans: { name: string; plan: Awaited<ReturnType<typeof preparePostgresStructureSync>> }[] = [];
  for (const [name, item] of snapshots) {
    const plan = await preparePostgresStructureSync(target, item.snapshot, item.selected, check, parents);
    plans.push({ name, plan });
    check();
  }
  const steps = plans.flatMap(({ name, plan }) => plan.steps.map(({ sql, phase }, index) => ({ name, plan, sql, phase, index })))
    .sort((a, b) => a.phase - b.phase);
  const statements = steps.map(({ name, sql }) => ({ target: name, sql }));
  const effects = plans.map(({ name, plan }) => ({ target: name, checkedColumns: plan.checkedColumns,
    generationEdits: plan.generationEdits, columnDrops: plan.columnDrops }));
  if (Buffer.byteLength(JSON.stringify([statements, effects])) > 4 * 1024 * 1024) throw Error('批量结构同步预览超过 4 MiB，请减少所选差异');
  const stamp = createHash('sha256').update(JSON.stringify(plans.map(({ name, plan }) => [name, plan.stamp]))).digest('hex');
  return { stamp, statements, tables: effects,
    async apply(committing: () => void) {
      for (const { plan, index } of steps) await plan.execute(index);
      for (const { plan } of plans) { await plan.verify(); check(); }
      return commitPostgresStructureSync(source, target, tables.reduce((count, table) => count + table.selected.length, 0), check, committing);
    } };
}
