import { postgresNewIdentifier } from '../shared/postgresCreateTable';
import { batchPairLimit } from '../shared/dataCompareBatch';
import { parsePostgresCatalogName, postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import type { PostgresStructureCatalogueObject, PostgresStructureDependencies, PostgresStructureDependencyObject, PostgresStructureTablePair } from '../shared/postgresStructureCompare';
import { postgresTableTransferBatchLimits, type PostgresTransferViewReferencePair } from '../shared/postgresTableTransfer';
import { postgresViewBatchLimits } from '../shared/postgresViewCompare';
import { postgresTableTransferBatchZh as text } from './locales/postgresTableTransferBatch.zh-CN';

type CopyMode = 'create-structure' | 'create-data';
type Selection = PostgresStructureDependencyObject & { schema: string; target: string; mode?: CopyMode };
const qualified = (schema: string, name: string) => postgresIdentifier(schema) + '.' + postgresIdentifier(name);

/** 只展开待建对象。配对优先，未配对依赖继承唯一的目标 schema，已有对象不加入写入清单。 */
export async function collectPostgresTransferDependencies({ sourceCatalogue, targetCatalogue, schemas, selected, parentPairs,
  viewReferencePairs, read, readOccupied }: {
  sourceCatalogue: readonly PostgresStructureCatalogueObject[]; targetCatalogue: readonly PostgresStructureCatalogueObject[];
  schemas: readonly string[]; selected: readonly Selection[]; parentPairs: readonly PostgresStructureTablePair[];
  viewReferencePairs: readonly PostgresTransferViewReferencePair[];
  read(objects: PostgresStructureDependencyObject[]): Promise<PostgresStructureDependencies>;
  readOccupied(names: string[]): Promise<PostgresStructureCatalogueObject[]>;
}) {
  const sources = new Map(sourceCatalogue.map(item => [item.name, item]));
  const targets = new Map(targetCatalogue.map(item => [item.name, item.kind]));
  const knownNames = new Set(targets.keys());
  const included = new Map(selected.map(item => [item.name, item]));
  const reserved = new Map(selected.filter(item => item.target).map(item => [item.target, item.name]));
  const explicit = new Map<string, PostgresTransferViewReferencePair>();
  for (const pair of [...parentPairs.map(item => ({ ...item, kind: 'table' as const })), ...viewReferencePairs]) {
    const source = postgresRelationName(pair.source), target = postgresRelationName(pair.target);
    const normalized = { ...pair, source: qualified(source.schema, source.name), target: qualified(target.schema, target.name) };
    if (!included.has(normalized.source)) {
      explicit.set(normalized.source, normalized);
      if (!reserved.has(normalized.target)) reserved.set(normalized.target, normalized.source);
    }
  }
  const mapSchemas = new Map<string, Set<string>>();
  for (const item of selected.filter(item => item.mode)) {
    const { schema } = postgresRelationName(item.name);
    const mapped = mapSchemas.get(schema) ?? new Set<string>();
    mapped.add(item.schema); mapSchemas.set(schema, mapped);
  }
  function destination(name: string) {
    const original = postgresRelationName(name), mapped = mapSchemas.get(original.schema);
    if (mapped && (mapped.size !== 1 || mapped.has(''))) throw Error(text.dependencyAmbiguousSchema(original.schema));
    const schema = mapped?.values().next().value ?? original.schema;
    return { schema, name: original.name, target: qualified(schema, original.name) };
  }
  const reused = new Map<string, PostgresTransferViewReferencePair>();
  const foreign = new Set<string>();
  const added: (Selection & { shortName: string })[] = [];
  const willCreate = new Set(selected.filter(item => item.mode).map(item => item.name));
  const edges = new Map<string, Set<string>>();
  const partitionEdges: { child: string; root: string; outgoing: Set<string> }[] = [];
  async function loadOccupants(names: Iterable<string>) {
    const missing = [...new Set(names)].filter(name => !knownNames.has(name));
    if (!missing.length) return;
    for (const item of await readOccupied(missing)) targets.set(item.name, item.kind);
    for (const name of missing) knownNames.add(name);
  }
  let tableCount = selected.filter(item => item.kind === 'table').length, viewCount = selected.length - tableCount;
  let frontier = selected.filter(item => item.mode).map(({ name, kind }) => ({ name, kind }));
  while (frontier.length) {
    const layer = await read(frontier);
    frontier = [];
    await loadOccupants(layer.flatMap(item => item.dependencies.flatMap(({ name, partitionRoot }) => {
      if (included.has(name) || reused.has(name) || partitionRoot && willCreate.has(partitionRoot)) return [];
      return [explicit.get(name)?.target ?? destination(name).target];
    })));
    for (const { name: owner, dependencies } of layer) {
      const foreignKey = included.get(owner)?.kind === 'table';
      const outgoing = new Set<string>();
      edges.set(owner, outgoing);
      for (const { name: dependency, kind, partitionRoot } of dependencies) {
        if (partitionRoot) {
          partitionEdges.push({ child: dependency, root: partitionRoot, outgoing });
          if (willCreate.has(partitionRoot)) continue;
        }
        let name = dependency;
        const chosen = included.get(name);
        if (chosen) {
          if (chosen.kind !== kind) throw Error(text.dependencyUnavailable(name));
          outgoing.add(name);
          continue;
        }
        const pair = reused.get(name) ?? explicit.get(name);
        if (pair) {
          const present = targets.get(pair.target);
          // 已显式配对的外键父表可能只有 REFERENCES 权限，实际父键和对象类型由原预览核对。
          const referenceOnly = foreignKey && kind === 'table' && explicit.has(name) && present === 'occupied';
          if (pair.kind !== kind || present !== kind && !referenceOnly || reserved.get(pair.target) !== name)
            throw Error(text.dependencyPairUnavailable(name, pair.target));
          reused.set(name, pair);
          if (foreignKey) foreign.add(name);
          continue;
        }
        let next = destination(name);
        const present = targets.get(next.target);
        if (present === kind && !reserved.has(next.target)) {
          reused.set(name, { source: name, target: next.target, kind }); reserved.set(next.target, name);
          if (foreignKey) foreign.add(name);
          continue;
        }
        const source = sources.get(name);
        if (source ? source.kind !== kind : !partitionRoot) throw Error(text.dependencyUnavailable(name));
        if (source?.partition || partitionRoot) {
          const root = partitionRoot && sources.get(partitionRoot);
          if (!root || root.kind !== 'table' || root.partition || included.has(root.name)) throw Error(text.dependencyPartition(name));
          // 子分区随整树生成，由引擎按实际分区名称重绑。占用的父表名称须由用户重填。
          name = root.name;
          next = destination(name);
          await loadOccupants([next.target]);
        }
        if (!schemas.includes(next.schema)) throw Error(text.dependencySchemaUnavailable(name, next.schema));
        if (kind === 'table') tableCount++; else viewCount++;
        if (tableCount > postgresTableTransferBatchLimits.tables || viewCount > postgresViewBatchLimits.views) throw Error(text.dependencyLimit);
        const blocked = targets.has(next.target) || reserved.has(next.target) || !postgresNewIdentifier.safeParse(next.name).success;
        const entry = { name, kind, schema: next.schema, shortName: blocked ? '' : next.name, target: blocked ? '' : next.target };
        included.set(name, entry); willCreate.add(name); outgoing.add(name);
        if (entry.target) reserved.set(entry.target, name);
        added.push(entry); frontier.push({ name, kind });
      }
    }
  }
  const addedNames = new Set(added.map(item => item.name));
  // 某个依赖可能先遇到已有子分区，后续层才发现需要复制整树。生成对象优先于自动复用。
  for (const { child, root, outgoing } of partitionEdges) {
    if (!willCreate.has(root)) continue;
    if (explicit.has(child) || included.has(child)) throw Error(text.dependencyPartitionConflict(child, root));
    reused.delete(child); foreign.delete(child); outgoing.delete(child); outgoing.add(root);
  }
  // 新表的复制范围沿新建对象传播，已有对象和手工选择的方式始终留在原配置中。
  const data = new Set<string>();
  const queue = selected.filter(item => item.mode === 'create-data').map(item => item.name);
  for (const owner of queue) {
    for (const name of edges.get(owner) ?? []) {
      if (!addedNames.has(name) || data.has(name)) continue;
      data.add(name); queue.push(name);
    }
  }
  const parents: PostgresStructureTablePair[] = [], viewBindings: PostgresTransferViewReferencePair[] = [];
  for (const pair of reused.values()) {
    if (foreign.has(pair.source)) parents.push({ source: pair.source, target: pair.target });
    else if (pair.source !== pair.target) viewBindings.push(pair);
  }
  if (parents.length > batchPairLimit || viewBindings.length > postgresViewBatchLimits.views) throw Error(text.dependencyPairLimit);
  return { addedTables: added.filter(item => item.kind === 'table').map(({ name: source, schema, shortName: name }):
    { source: string; schema: string; name: string; mode: CopyMode } => ({ source, schema, name, mode: data.has(source) ? 'create-data' : 'create-structure' })),
  addedViews: added.filter(item => item.kind === 'view').map(({ name: source, schema, shortName: name }) => ({ source, schema, name })),
  parents, viewBindings };
}
