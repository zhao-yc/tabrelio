import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { postgresNewIdentifier } from '../shared/postgresCreateTable';
import { crossTransferCreatesTable, type MysqlPostgresTransferMode } from '../shared/postgresMysqlTransfer';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import type { CrossEngineTablePair } from './crossEngineTransferPairs';
import { invoke } from './lib';
import { postgresMysqlTransferZh as text } from './locales/postgresMysqlTransfer.zh-CN';

export type CrossEngineParentReference = { source: string; local: readonly string[]; remote: readonly string[]; outsideDatabase?: true };
type TransferPair = CrossEngineTablePair & { destination: MysqlPostgresTransferMode; fields: { source: string; target: string }[] };
type DependencyPair = CrossEngineTablePair & { destination: 'create-structure' | 'create' | 'reference'; requiredColumns: Set<string> };
type Occupant = 'table' | 'occupied';

/** 只展开本批要建的表。手工配对优先，已有父表只作为外键引用，缺表的复制方式沿依赖链传递。 */
export async function collectCrossEngineParents({ reverse, current, writableSchemas, readParents, readOccupants }: {
  reverse: boolean;
  current: readonly TransferPair[];
  writableSchemas: readonly string[];
  readParents(source: string): Promise<readonly CrossEngineParentReference[]>;
  readOccupants(targets: string[]): Promise<ReadonlyMap<string, Occupant>>;
}): Promise<DependencyPair[]> {
  const explicit = new Map<string, TransferPair[]>();
  const key = (target: string) => reverse ? target : target.toLowerCase();
  const reserved = new Set(current.map(pair => key(pair.target)));
  for (const pair of current) {
    const matches = explicit.get(pair.source) ?? [];
    matches.push(pair); explicit.set(pair.source, matches);
  }
  const roots = current.filter(pair => crossTransferCreatesTable(pair.destination));
  const added = new Map<string, DependencyPair>();
  const parentEdges = new Map<string, Set<string>>();
  const catalogues = new Map<string, readonly CrossEngineParentReference[]>();
  let frontier: (TransferPair | DependencyPair)[] = roots;
  while (frontier.length) {
    const pending = new Map<string, DependencyPair>();
    for (const owner of frontier) {
      const parents = catalogues.get(owner.source) ?? await readParents(owner.source);
      catalogues.set(owner.source, parents);
      const outgoing = new Set<string>();
      parentEdges.set(owner.target, outgoing);
      const mapped = 'fields' in owner ? new Set(owner.fields.filter(field => field.target).map(field => field.source)) : undefined;
      for (const parent of parents) {
        if (mapped && parent.local.some(name => !mapped.has(name))) continue;
        if (parent.outsideDatabase) throw Error(text.parentOutsideDatabase(parent.source));
        if (parent.source === owner.source) continue;
        const matches = explicit.get(parent.source);
        if (matches) {
          if (matches.length !== 1) throw Error(text.parentPairAmbiguous(parent.source));
          const fields = new Set(matches[0].fields.filter(field => field.target).map(field => field.source));
          const missing = parent.remote.filter(name => !fields.has(name));
          if (missing.length) throw Error(text.parentFieldsUnmapped(parent.source, missing));
          continue;
        }
        const short = reverse ? parent.source : postgresRelationName(parent.source).name;
        const { schema } = postgresRelationName(owner.target);
        if (!(reverse ? postgresNewIdentifier : mysqlBackupTableName).safeParse(short).success) throw Error(text.parentNameInvalid(parent.source));
        const target = reverse ? postgresIdentifier(schema) + '.' + postgresIdentifier(short) : short;
        const existing = added.get(parent.source) ?? pending.get(parent.source);
        if (existing) {
          if (existing.target !== target) throw Error(text.parentPairAmbiguous(parent.source));
          for (const name of parent.remote) existing.requiredColumns.add(name);
        } else {
          if (reserved.has(key(target))) throw Error(text.parentTargetOccupied(parent.source, target));
          if (current.length + added.size + pending.size >= limits.tables) throw Error(text.parentBatchLimit(limits.tables));
          reserved.add(key(target));
          pending.set(parent.source, { source: parent.source, target, destination: 'create-structure', requiredColumns: new Set(parent.remote) });
        }
        outgoing.add(parent.source);
      }
    }
    if (!pending.size) break;
    const occupants = await readOccupants([...pending.values()].map(pair => pair.target));
    frontier = [];
    for (const pair of pending.values()) {
      const occupant = occupants.get(pair.target);
      if (occupant === 'occupied') throw Error(text.parentTargetOccupied(pair.source, pair.target));
      if (occupant === 'table') pair.destination = 'reference';
      else {
        const { schema } = postgresRelationName(pair.target);
        if (reverse && !writableSchemas.includes(schema)) throw Error(text.parentSchemaUnavailable(pair.source, schema));
        frontier.push(pair);
      }
      added.set(pair.source, pair);
    }
  }
  // 先收齐边再传播，以免同一个父表先被仅结构分支发现时漏复制其记录。
  const withRows = roots.filter(pair => pair.destination === 'create').map(pair => pair.target);
  for (const child of withRows) {
    for (const source of parentEdges.get(child) ?? []) {
      const parent = added.get(source)!;
      if (parent.destination !== 'create-structure') continue;
      parent.destination = 'create';
      withRows.push(parent.target);
    }
  }
  return [...added.values()];
}

/** 两端都读取原生目录。目标缺名须按完整对象命名规则复核，已有对象的键在传输预览再次验证。 */
export async function readCrossEngineParents({ reverse, source, target, current, check, nextTask }: {
  reverse: boolean; source: MysqlDataTransferEndpoint; target: MysqlDataTransferEndpoint;
  current: readonly TransferPair[]; check(): void; nextTask(): string;
}) {
  const postgresTables = new Set<string>();
  const mysqlNames = new Map<string, { name: string; innoDB: boolean } | null>();
  let writableSchemas: string[] = [];
  if (reverse) {
    const catalogue = await invoke('postgres.structureCompare.catalogue', { ...target, taskId: nextTask() });
    check();
    for (const item of catalogue) if (item.kind === 'table' && !item.partition) postgresTables.add(item.name);
    writableSchemas = await invoke('postgres.createTable.schemas', target);
    check();
  } else {
    const catalogue = await invoke('mysql.schemaCompare.catalogue', { ...target, taskId: nextTask() });
    for (const item of catalogue) {
      const folded = item.name.toLowerCase();
      mysqlNames.set(folded, mysqlNames.has(folded) ? null : item);
    }
  }
  return collectCrossEngineParents({ reverse, current, writableSchemas,
    readParents: async table => {
      check();
      if (reverse) {
        const result = await invoke('mysql.dataTransfer.fields', { ...source, table, taskId: nextTask() });
        check();
        if (result.objectKind !== 'table' || result.engine.toUpperCase() !== 'INNODB') throw Error(text.parentUnavailable(table));
        return result.foreignKeys.map(key => key.referencedDatabase === source.database ?
          { source: key.referencedTable, local: key.columns, remote: key.referencedColumns } :
          { source: key.referencedDatabase + '.' + key.referencedTable, local: key.columns, remote: key.referencedColumns, outsideDatabase: true });
      }
      const result = await invoke('postgres.structure.read', { ...source, table });
      check();
      if (result.kind !== 'r' && result.kind !== 'p' || result.partitionBound !== null) throw Error(text.parentUnavailable(table));
      return result.constraints.flatMap(({ foreign, inherited, validated }) => !foreign || inherited || !validated || !foreign.enforced || foreign.match !== 's' ? [] :
        [{ source: postgresIdentifier(foreign.schema) + '.' + postgresIdentifier(foreign.table),
          local: foreign.pairs.map(pair => pair.local), remote: foreign.pairs.map(pair => pair.remote) }]);
    },
    readOccupants: async targets => {
      check();
      if (reverse) {
        const occupied = await invoke('postgres.structureCompare.catalogue', { ...target, taskId: nextTask(), occupiedNames: targets });
        check();
        return new Map(occupied.map(({ name }) => [name, postgresTables.has(name) ? 'table' : 'occupied']));
      }
      return new Map(targets.flatMap(name => {
        const occupant = mysqlNames.get(name.toLowerCase());
        return occupant === undefined ? [] : [[name, occupant?.innoDB && occupant.name === name ? 'table' : 'occupied']];
      }));
    },
  });
}
