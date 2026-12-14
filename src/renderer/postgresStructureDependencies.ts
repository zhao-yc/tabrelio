import { batchPairLimit } from '../shared/dataCompareBatch';
import { parsePostgresCatalogName } from '../shared/postgresSql';
import type { PostgresStructureDependencies, PostgresStructureDependencyObject, PostgresStructureSchemaPair } from '../shared/postgresStructureCompare';
import type { PostgresDirectoryCandidate, PostgresStructureCatalogue } from './components/PostgresStructureCatalogueDifferences';
import { postgresStructureBatchZh as text } from './locales/postgresStructureBatch.zh-CN';

/** 只展开用户勾选的对象和需要补建的依赖。已有关系可绑定，但不会因此隐式加入它的结构改动。 */
export async function collectPostgresDirectoryDependencies({ selected, candidates, paired, catalogue, schemas, read }: {
  selected: PostgresDirectoryCandidate[];
  candidates: ReadonlyMap<string, PostgresDirectoryCandidate>;
  paired: readonly PostgresDirectoryCandidate[];
  catalogue: PostgresStructureCatalogue;
  schemas?: PostgresStructureSchemaPair;
  read(objects: PostgresStructureDependencyObject[]): Promise<PostgresStructureDependencies>;
}) {
  const prior = [...paired, ...selected];
  const bindings = new Map(prior.map(item => [item.source, item]));
  const reserved = new Set(prior.map(item => item.target));
  const targets = new Map(catalogue[1].map(item => [item.name, item.kind]));
  const found: PostgresDirectoryCandidate[] = [];
  const unresolved = new Set<string>();
  const partitionRoots = new Map<string, string>();
  const visited = new Set(selected.map(item => item.source));
  let frontier = selected.map(({ source: name, kind }) => ({ name, kind }));
  while (frontier.length) {
    if (visited.size > batchPairLimit) throw Error(text.dependencyLimit(batchPairLimit));
    const reply = await read(frontier);
    frontier = [];
    for (const { dependencies } of reply) {
      for (const { name: dependency, kind, partitionRoot } of dependencies) {
        if (partitionRoot) partitionRoots.set(dependency, partitionRoot);
        let name = partitionRoot && bindings.get(partitionRoot)?.create ? partitionRoot : dependency;
        let pair = bindings.get(name);
        if (!pair) {
          let candidate = candidates.get(name);
          const mapped = schemas && parsePostgresCatalogName(name)?.schema === schemas.source;
          // 当前 schema 的占名不能回退为原限定名，否则新对象可能引用意义不同的旧表或旧视图。
          if (!mapped && targets.get(name) === kind && !reserved.has(name)) continue;
          if (partitionRoot && (!candidate || candidate.create || candidate.kind !== kind || reserved.has(candidate.target))) {
            name = partitionRoot;
            candidate = candidates.get(name);
            if (!candidate?.create || bindings.has(name)) { unresolved.add(dependency); continue; }
          }
          if (!candidate || candidate.kind !== kind || reserved.has(candidate.target)) { unresolved.add(dependency); continue; }
          pair = candidate;
          if (!pair.create && pair.target === name) continue;
          bindings.set(name, pair); reserved.add(pair.target); found.push(pair);
        }
        if (pair.kind !== kind) { unresolved.add(dependency); continue; }
        if (pair.create && !visited.has(name)) { visited.add(name); frontier.push({ name, kind }); }
      }
    }
  }
  const implicitChildren = new Set<string>();
  for (const [child, root] of partitionRoots) {
    if (!bindings.get(root)?.create) continue;
    // 整棵树补建后，引用应改用将生成的子分区。已有的手动配对必须先由用户处理。
    if (prior.some(pair => pair.source === child)) throw Error(text.partitionPairConflict(child, root));
    implicitChildren.add(child);
    unresolved.delete(child);
  }
  return { found: found.filter(pair => !implicitChildren.has(pair.source)), unresolved: [...unresolved] };
}
