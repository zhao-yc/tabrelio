import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { mysqlDataTransferLimits, mysqlDataTransferTableKey, type MysqlDataTransferDependencies,
  type MysqlDataTransferDependencyObject, type MysqlDataTransferParentMapping, type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import type { SchemaCompareCatalogueObject } from '../shared/schemaCompare';
import { mysqlDataTransferZh as text } from './locales/mysqlDataTransfer.zh-CN';

type Mode = 'schema' | 'all';
type Selection = MysqlDataTransferDependencyObject & { target: string; mode?: Mode };

/** 从已选的新建对象展开。目标可沿用的对象是边界，只有缺失对象才加入本批。 */
export async function collectMysqlTransferDependencies({ sourceDatabase, targetDatabase, selected, sourceCatalogue, targetCatalogue,
  parentMappings, viewMappings, read }: {
  sourceDatabase: string; targetDatabase: string; selected: Selection[];
  sourceCatalogue: readonly SchemaCompareCatalogueObject[]; targetCatalogue: readonly SchemaCompareCatalogueObject[];
  parentMappings: readonly MysqlDataTransferParentMapping[]; viewMappings: readonly MysqlDataTransferParentMapping[];
  read(objects: MysqlDataTransferDependencyObject[]): Promise<MysqlDataTransferDependencies>;
}) {
  const sources = new Map(sourceCatalogue.map(object => [object.name, object]));
  const targets = new Map(targetCatalogue.map(object => [object.name, object]));
  const targetNames = new Set(targetCatalogue.map(object => object.name.toLowerCase()));
  const chosen = new Map(selected.map(object => [object.table, object]));
  const sourceNames = new Set(selected.map(object => object.table.toLowerCase()));
  const reserved = new Set(selected.map(object => object.target.toLowerCase()));
  if (sourceNames.size !== selected.length || reserved.size !== selected.length) throw Error(text.invalid);
  const parents = new Map(parentMappings.map(item => [mysqlDataTransferTableKey(item.source), item.target]));
  const views = new Map(viewMappings.map(item => [mysqlDataTransferTableKey(item.source), item.target]));
  const externalParents = new Map<string, MysqlDataTransferTableReference>();
  const externalViews = new Map<string, MysqlDataTransferTableReference>();
  const mapped = new Set<MysqlDataTransferTableReference>();
  const missingMappings = new Set<string>();
  const added: MysqlDataTransferDependencyObject[] = [];
  const edges = new Map<string, Set<string>>();
  let frontier: MysqlDataTransferDependencyObject[] = selected.filter(object => object.mode).map(({ table, kind }) => ({ table, kind }));
  while (frontier.length) {
    const layer = await read(frontier);
    frontier = [];
    for (const object of layer) {
      const foreignKey = object.kind === 'table';
      const outgoing = new Set<string>();
      edges.set(object.table, outgoing);
      for (const ref of object.references) {
        const key = mysqlDataTransferTableKey(ref), local = ref.database === sourceDatabase;
        const caption = ref.database + '.' + ref.table;
        const binding = (foreignKey ? parents : views).get(key);
        const paired = local ? chosen.get(ref.table) : undefined;
        if (paired) {
          if (binding || foreignKey && paired.kind !== 'table') throw Error(text.dependencyConflict(caption));
          outgoing.add(ref.table);
          continue;
        }
        if (binding || !local) {
          (foreignKey ? externalParents : externalViews).set(key, ref);
          if (binding?.database && binding.table) mapped.add(binding);
          else missingMappings.add(caption);
          continue;
        }
        const source = sources.get(ref.table), target = targets.get(ref.table), folded = ref.table.toLowerCase();
        if (!source || foreignKey && !source.innoDB) throw Error(text.dependencyUnavailable(caption));
        if (reserved.has(folded)) throw Error(text.dependencyConflict(caption));
        if (target) {
          const matches = foreignKey ? target.innoDB : source.view ? target.view : source.baseTable && target.baseTable;
          if (!matches) throw Error(text.dependencyConflict(caption));
          if (foreignKey) externalParents.set(key, ref);
          continue;
        }
        if (targetNames.has(folded) || sourceNames.has(folded) || parents.has(key)) throw Error(text.dependencyConflict(caption));
        if (!mysqlBackupTableName.safeParse(ref.table).success || !source.innoDB && !source.view) throw Error(text.dependencyUnavailable(caption));
        if (chosen.size >= mysqlDataTransferLimits.tables) throw Error(text.dependencyLimit(mysqlDataTransferLimits.tables));
        const next = { table: ref.table, kind: source.view ? 'view' as const : 'table' as const };
        chosen.set(next.table, { ...next, target: next.table });
        sourceNames.add(folded); reserved.add(folded); outgoing.add(next.table);
        added.push(next); frontier.push(next);
      }
    }
  }
  for (const binding of mapped) {
    if (binding.database.toLowerCase() === targetDatabase.toLowerCase() && reserved.has(binding.table.toLowerCase()))
      throw Error(text.dependencyConflict(binding.database + '.' + binding.table));
  }
  if (externalParents.size > mysqlDataTransferLimits.tables) throw Error(text.parentsOverLimit);
  if (externalViews.size > mysqlDataTransferLimits.viewDependencies) throw Error(text.dependencyLimit(mysqlDataTransferLimits.viewDependencies));

  // 只让依赖的数据选项继承可达的「结构和数据」，保留已选对象的显式设置。
  const addedNames = new Set(added.map(object => object.table));
  const withData = new Set<string>();
  const queue = selected.filter(object => object.mode === 'all').map(object => object.table);
  for (const table of queue) {
    for (const name of edges.get(table) ?? []) {
      if (!addedNames.has(name) || withData.has(name)) continue;
      withData.add(name); queue.push(name);
    }
  }
  return {
    addedTables: added.filter(item => item.kind === 'table').map(({ table }): { table: string; content: Mode } =>
      ({ table, content: withData.has(table) ? 'all' : 'schema' })),
    addedViews: added.filter(item => item.kind === 'view').map(item => item.table),
    externalParents: [...externalParents.values()], externalViews: [...externalViews.values()], missingMappings: [...missingMappings],
  };
}
