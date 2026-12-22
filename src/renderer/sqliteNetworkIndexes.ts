import { mappedColumns, reverseDataCompareMapping, type DataCompareMapping } from '../shared/dataCompareMapping';
import { postgresNewIdentifier } from '../shared/postgresCreateTable';
import { parseSqliteIndexDesign, sqliteIndexesActionsSchema, type SqliteIndexesAction, type SqliteIndexesInspectOutput,
  type SqliteIndexesKey } from '../shared/sqliteIndexes';
import type { SqliteNetworkIndex, SqliteNetworkIndexCatalogue } from '../shared/sqliteNetworkStructure';
import { indexDefinitionSchema, tableIndexPatchLimits } from '../shared/tableIndexPatches';

type LocalIndex = SqliteIndexesInspectOutput['indexes'][number];
type Status = 'sqliteOnly' | 'networkOnly' | 'same' | 'changed' | 'review';
type OrderedColumn = { name: string; order: 'asc' | 'desc' };
export type SqliteNetworkIndexChange = { kind: 'add' | 'replace'; name: string; unique: boolean; keys: OrderedColumn[] }
  | { kind: 'drop'; name: string };
export type SqliteNetworkIndexRow = { sqlite?: LocalIndex; network?: SqliteNetworkIndex; status: Status;
  actions?: SqliteIndexesAction[]; networkChange?: SqliteNetworkIndexChange };
const fold = (name: string) => name.replace(/[A-Z]/g, char => char.toLowerCase());

export function sqliteIndexCatalogueKey(value: SqliteIndexesInspectOutput) {
  const { target, columns, indexes, structure, collations, readOnly } = value;
  return JSON.stringify([target, columns, indexes, structure, collations, readOnly]);
}

function localKeys(index: LocalIndex, columns: SqliteIndexesInspectOutput['columns']): OrderedColumn[] | undefined {
  if (index.origin !== 'c' || index.partial || !index.sql) return;
  const parsed = parseSqliteIndexDesign(index.sql, columns);
  if (!parsed || parsed.keys.some(key => key.kind !== 'column' || key.collation !== undefined)) return;
  const keys = index.keys.filter(key => key.key).sort((left, right) => left.seqno - right.seqno);
  if (keys.length !== parsed.keys.length || keys.some(key => key.name === null || key.cid < 0)) return;
  return keys.map(key => ({ name: key.name!, order: key.desc ? 'desc' : 'asc' }));
}

/** 同名索引按 SQLite 的 ASCII 标识符规则配对。显式字段配对优先，已占用的目标列不再按同名补配。 */
export function compareSqliteNetworkIndexes(local: SqliteIndexesInspectOutput, remote: SqliteNetworkIndexCatalogue,
  sqliteSide: 'source' | 'target', mapping: DataCompareMapping, family?: 'mysql' | 'postgresql'): SqliteNetworkIndexRow[] {
  const networkMapping = sqliteSide === 'target' ? mapping : reverseDataCompareMapping(mapping);
  mappedColumns(remote.columns.map(name => ({ name })), networkMapping, 'source');
  mappedColumns(local.columns, networkMapping, 'target');
  const fields = new Map(networkMapping.map(pair => [pair.source, pair.target]));
  const claimed = new Set(fields.values()), localNames = new Set(local.columns.map(column => column.name));
  for (const name of remote.columns) if (!fields.has(name) && !claimed.has(name) && localNames.has(name)) fields.set(name, name);
  const networkFields = new Map([...fields].map(([network, sqlite]) => [sqlite, network]));

  function outbound(sqlite: LocalIndex, keys: OrderedColumn[] | undefined, network?: SqliteNetworkIndex): SqliteNetworkIndexChange | undefined {
    if (sqliteSide !== 'source' || !remote.editStamp || !family || !keys?.length || keys.length > tableIndexPatchLimits.keyParts ||
      (network && (!network.plain || network.replacementProtected || network.unique !== sqlite.unique))) return;
    const name = network?.name ?? sqlite.name;
    if (!(family === 'postgresql' ? postgresNewIdentifier : indexDefinitionSchema.shape.name).safeParse(name).success) return;
    const mapped = keys.map(key => ({ name: networkFields.get(key.name), order: key.order }));
    if (mapped.some(key => key.name === undefined) || new Set(mapped.map(key => key.name)).size !== mapped.length) return;
    return { kind: network ? 'replace' : 'add', name, unique: sqlite.unique, keys: mapped as OrderedColumn[] };
  }

  const localIndexes = new Map(local.indexes.filter(index => index.origin !== 'pk').map(index => [fold(index.name), index]));
  // 主键索引不参与普通索引配对，但仍占用来源名称，不能误判同名目标索引为可删除。
  const localPrimary = new Set(local.indexes.filter(index => index.origin === 'pk').map(index => fold(index.name)));
  const networkPrimary = new Set(remote.primaryIndexNames.map(fold));
  const networkNames = new Map<string, number>();
  for (const index of remote.indexes) networkNames.set(fold(index.name), (networkNames.get(fold(index.name)) ?? 0) + 1);
  const rows = remote.indexes.map((network): SqliteNetworkIndexRow => {
    const name = fold(network.name), sqlite = localIndexes.get(name);
    if (networkNames.get(name) !== 1 || localPrimary.has(name)) return { sqlite, network, status: 'review' };
    const targetKeys = network.parts.map(part => ({ name: part.name === null ? undefined : fields.get(part.name), order: part.order }));
    const existingKeys = sqlite && localKeys(sqlite, local.columns);
    const comparable = network.plain && targetKeys.every(key => key.name !== undefined);
    if (sqlite && (!comparable || !existingKeys || sqlite.unique !== network.unique)) return { sqlite, network, status: 'review' };
    if (sqlite && JSON.stringify(existingKeys) === JSON.stringify(targetKeys)) return { sqlite, network, status: 'same' };
    const status = sqlite ? 'changed' : 'networkOnly';
    if (sqliteSide === 'source') {
      const networkChange = sqlite ? outbound(sqlite, existingKeys, network)
        : remote.editStamp && family && network.plain && !network.unique && !network.replacementProtected
          ? { kind: 'drop' as const, name: network.name } : undefined;
      return { sqlite, network, status, networkChange };
    }
    if (!comparable || local.readOnly) return { sqlite, network, status };
    const keys = targetKeys.map((key): SqliteIndexesKey => ({ kind: 'column', name: key.name!, order: key.order }));
    const parsed = sqliteIndexesActionsSchema.safeParse([
      ...(sqlite ? [{ kind: 'drop', name: sqlite.name }] : []),
      { kind: 'create', design: { name: sqlite?.name ?? network.name, unique: network.unique, keys } },
    ]);
    return { sqlite, network, status, ...(parsed.success ? { actions: parsed.data } : {}) };
  });
  for (const [name, sqlite] of localIndexes) {
    if (networkNames.has(name)) continue;
    if (networkPrimary.has(name)) { rows.push({ sqlite, status: 'review' }); continue; }
    const keys = localKeys(sqlite, local.columns);
    const actions = sqliteSide === 'target' && !local.readOnly && !sqlite.unique && keys
      ? sqliteIndexesActionsSchema.safeParse([{ kind: 'drop', name: sqlite.name }]) : undefined;
    rows.push({ sqlite, status: 'sqliteOnly', networkChange: outbound(sqlite, keys), ...(actions?.success ? { actions: actions.data } : {}) });
  }
  return rows;
}
