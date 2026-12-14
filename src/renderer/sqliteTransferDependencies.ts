import { foldSqliteCompletionName as fold } from '../shared/sqliteCompletion';
import { sqliteTableCopyBatchLimit, sqliteTableCopyParentLimit, type SqliteTableCopyParentPair, type SqliteTransferCatalogueObject,
  type SqliteTransferDependenciesOutput, type SqliteTransferDependencyObject } from '../shared/sqliteTableCreate';
import { sqliteTableTransferZh as text } from './locales/sqliteTableTransfer.zh-CN';

type CopyMode = 'structure' | 'data';
type Selection = SqliteTransferDependencyObject & { target: string; mode?: CopyMode };

/** 只展开将新建的关系。目标已有父表产生只读配对，缺失依赖成为可编辑的待建对象。 */
export async function collectSqliteTransferDependencies({ sourceCatalogue, targetCatalogue, selected, parentTables, proposedTargets, read }: {
  sourceCatalogue: readonly SqliteTransferCatalogueObject[]; targetCatalogue: readonly SqliteTransferCatalogueObject[];
  selected: readonly Selection[]; parentTables: readonly SqliteTableCopyParentPair[];
  proposedTargets?: ReadonlyMap<string, string>;
  read(objects: SqliteTransferDependencyObject[]): Promise<Extract<SqliteTransferDependenciesOutput, { purpose: 'references' }>['entries']>;
}) {
  const sources = new Map(sourceCatalogue.map(item => [fold(item.name), item]));
  const targets = new Map(targetCatalogue.map(item => [fold(item.name), item]));
  const included = new Map(selected.map(item => [fold(item.name), item]));
  const parents = new Map(parentTables.map(pair => [fold(pair.source), pair]));
  const reserved = new Map(selected.filter(item => item.target).map(item => [fold(item.target), fold(item.name)]));
  for (const pair of parentTables) {
    const target = fold(pair.target);
    if (!reserved.has(target)) reserved.set(target, fold(pair.source));
  }
  const paired = new Map<string, SqliteTableCopyParentPair>();
  const added: Selection[] = [];
  const edges = new Map<string, Set<string>>();
  let frontier: SqliteTransferDependencyObject[] = selected.filter(item => item.mode).map(({ name, kind }) => ({ name, kind }));
  while (frontier.length) {
    const reply = await read(frontier);
    frontier = [];
    for (const { name, kind, references } of reply) {
      const outgoing = new Set<string>();
      edges.set(fold(name), outgoing);
      for (const ref of references) {
        const key = fold(ref), source = sources.get(key);
        if (!source || source.kind === 'occupied' || kind === 'table' && source.kind !== 'table')
          throw Error(text.dependencyUnavailable(ref));
        const selectedDependency = included.get(key);
        if (selectedDependency) {
          if (selectedDependency.kind !== source.kind) throw Error(text.dependencyUnavailable(ref));
          outgoing.add(key);
          continue;
        }
        const existingPair = paired.get(key) ?? parents.get(key);
        if (existingPair) {
          const targetKey = fold(existingPair.target);
          if (source.kind !== 'table' || targets.get(targetKey)?.kind !== 'table' || reserved.get(targetKey) !== key)
            throw Error(text.dependencyParentUnavailable(existingPair.source, existingPair.target));
          paired.set(key, existingPair);
          continue;
        }
        const proposed = proposedTargets?.get(key), target = targets.get(key);
        if (proposed === undefined && target?.kind === source.kind && !reserved.has(key)) {
          if (kind === 'table') { paired.set(key, { source: source.name, target: target.name }); reserved.set(key, key); }
          continue;
        }
        if (included.size >= sqliteTableCopyBatchLimit) throw Error(text.dependencyLimit);
        const candidate = proposed ?? source.name, destination = fold(candidate);
        const targetName = targets.has(destination) || reserved.has(destination) ? '' : candidate;
        const object = { name: source.name, kind: source.kind, target: targetName };
        included.set(key, object); outgoing.add(key);
        if (targetName) reserved.set(fold(targetName), key);
        added.push(object); frontier.push({ name: object.name, kind: object.kind });
      }
    }
  }
  if (paired.size > sqliteTableCopyParentLimit) throw Error(text.dependencyParentLimit);

  // 只传播新增对象的复制范围，已有表写入及其它已选对象由用户自己的设置决定。
  const addedKeys = new Set(added.map(item => fold(item.name))), withData = new Set<string>();
  const queue = selected.filter(item => item.mode === 'data').map(item => fold(item.name));
  for (const key of queue) {
    for (const dependency of edges.get(key) ?? []) {
      if (!addedKeys.has(dependency) || withData.has(dependency)) continue;
      withData.add(dependency); queue.push(dependency);
    }
  }
  return { addedTables: added.filter(item => item.kind === 'table').map(({ name: source, target: name }): { source: string; name: string; mode: CopyMode } =>
    ({ source, name, mode: withData.has(fold(source)) ? 'data' : 'structure' })),
  addedViews: added.filter(item => item.kind === 'view').map(({ name: source, target: name }) => ({ source, name })),
  parentTables: [...paired.values()] };
}
