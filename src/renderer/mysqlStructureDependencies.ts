import { batchPairLimit, type ComparePair } from '../shared/dataCompareBatch';
import type { SchemaCompareCreation } from '../shared/dataCompareProfiles';
import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { mysqlDataTransferLimits, mysqlDataTransferTableKey, type MysqlDataTransferDependencies,
  type MysqlDataTransferDependencyObject, type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import type { SchemaCompareCatalogueObject } from '../shared/schemaCompare';
import { schemaCompareBatchZh as text } from './locales/schemaCompareBatch.zh-CN';
import { mysqlDataTransferZh as transferText } from './locales/mysqlDataTransfer.zh-CN';

/** 只展开待补建的对象。配对和同名已有依赖均由预览复核，不加入补建清单。 */
export async function collectMysqlStructureDependencies({ database, catalogue: [left, right], creations, pairs, viewPairs, read }: {
  database: string; catalogue: readonly [readonly SchemaCompareCatalogueObject[], readonly SchemaCompareCatalogueObject[]];
  creations: readonly SchemaCompareCreation[]; pairs: readonly ComparePair[]; viewPairs: readonly ComparePair[];
  read(objects: MysqlDataTransferDependencyObject[]): Promise<MysqlDataTransferDependencies>;
}) {
  const sources = new Map(left.map(object => [object.name, object]));
  const targets = new Map(right.map(object => [object.name, object]));
  const occupied = new Set(right.map(object => object.name.toLowerCase()));
  const drafts = new Map(creations.map(object => [object.source, object]));
  const paired = new Map<string, { target: string; kind: SchemaCompareCreation['kind'] }>([
    ...pairs.map(({ source, target }) => [source, { target, kind: 'table' }] as const),
    ...viewPairs.map(({ source, target }) => [source, { target, kind: 'view' }] as const),
  ]);
  const assigned = [...pairs, ...viewPairs, ...creations];
  const reservedSources = new Set(assigned.map(object => object.source.toLowerCase()));
  const reservedTargets = new Set(assigned.map(object => object.target.toLowerCase()));
  const additions: SchemaCompareCreation[] = [];
  const external = new Set<string>();
  let totalTables = pairs.length + creations.filter(object => object.kind === 'table').length;
  let totalViews = viewPairs.length + creations.filter(object => object.kind === 'view').length;
  let frontier = creations.map(({ source: table, kind }) => ({ table, kind }));
  while (frontier.length) {
    const layer = await read(frontier);
    frontier = [];
    for (const { kind: ownerKind, references, triggerReferences } of layer) {
      for (const reference of [...references, ...triggerReferences ?? []]) {
        const { database: namespace, table: name } = reference;
        if (namespace !== database) { external.add(mysqlDataTransferTableKey(reference)); continue; }
        const source = sources.get(name), foreignKey = ownerKind === 'table';
        if (!source || (foreignKey ? !source.innoDB : !source.baseTable && !source.view)) throw Error(text.creationSourceUnavailable(name));
        const kind = source.view ? 'view' as const : 'table' as const;
        const draft = drafts.get(name);
        if (draft) {
          if (draft.kind !== kind) throw Error(text.creationSourceUnavailable(name));
          continue;
        }
        const pair = paired.get(name);
        if (pair) {
          const target = targets.get(pair.target);
          if (pair.kind !== kind || !(kind === 'view' ? target?.view : target?.innoDB)) throw Error(text.dependencyPairUnavailable(name));
          continue;
        }
        const fold = name.toLowerCase(), target = targets.get(name);
        const reusable = foreignKey ? target?.innoDB : source.view ? target?.view : target?.baseTable;
        if (!reservedTargets.has(fold) && reusable) continue;
        if (reservedSources.has(fold) || !mysqlBackupTableName.safeParse(name).success || !source.view && !source.innoDB)
          throw Error(text.dependencySourceUnavailable(name));
        if (kind === 'view') totalViews++; else totalTables++;
        if (totalTables > batchPairLimit || totalViews > mysqlDataTransferLimits.tables || drafts.size >= mysqlDataTransferLimits.tables)
          throw Error(text.creationLimit);
        // 冲突名称只保留为待编辑的来源对象，由用户填写空闲的目标名。
        const targetName = occupied.has(fold) || reservedTargets.has(fold) ? '' : name;
        const next = { source: name, target: targetName, kind };
        drafts.set(name, next); reservedSources.add(fold);
        if (targetName) reservedTargets.add(fold);
        additions.push(next); frontier.push({ table: name, kind });
      }
    }
  }
  return { additions, external: external.size };
}

/** 优先沿用清单中的异名配对。仅为本批触发器实际引用的已有表填入映射。 */
export function mysqlStructureTriggerBindings({ sourceDatabase, targetDatabase, dependencies, targetCatalogue, pairs }: {
  sourceDatabase: string; targetDatabase: string; dependencies: MysqlDataTransferDependencies;
  targetCatalogue: readonly SchemaCompareCatalogueObject[]; pairs: readonly ComparePair[];
}) {
  const selected = new Set(dependencies.map(object => object.table));
  const references = new Map<string, MysqlDataTransferTableReference>();
  for (const object of dependencies) for (const ref of object.triggerReferences ?? []) {
    if (ref.database !== sourceDatabase || !selected.has(ref.table)) references.set(mysqlDataTransferTableKey(ref), ref);
  }
  if (references.size > mysqlDataTransferLimits.tables) throw Error(transferText.triggersOverLimit);
  const targets = new Set(targetCatalogue.filter(object => object.innoDB).map(object => object.name));
  const pairedSources = new Map(pairs.map(pair => [pair.source, pair.target]));
  const pairedTargets = new Set(pairs.map(pair => pair.target.toLowerCase()));
  const triggerReferences = [...references.values()];
  const triggerMappings = triggerReferences.flatMap(source => {
    if (source.database !== sourceDatabase) return [];
    const paired = pairedSources.get(source.table);
    if (paired && !targets.has(paired)) throw Error(text.dependencyPairUnavailable(source.table));
    if (!paired && (!targets.has(source.table) || pairedTargets.has(source.table.toLowerCase()))) return [];
    return [{ source, target: { database: targetDatabase, table: paired ?? source.table } }];
  });
  return { triggerReferences, triggerMappings };
}
