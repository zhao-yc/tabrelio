import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';
import type { PostgresDataCompareEndpoint as Endpoint } from '../shared/postgresDataCompare';
import type { SqliteIndexesInspectOutput } from '../shared/sqliteIndexes';
import { invoke, uid } from './lib';

export interface CompareDirectory { names: string[]; primary?: string[] }
export interface CompareIndexKey { name: string; primary: boolean; columns: string[] }

/** SQLite 的 INTEGER PRIMARY KEY 可能没有对应的索引行，须保留字段目录中的主键序号。 */
export async function readDataCompareDirectory(family: DataCompareProfileFamily, endpoint: Endpoint): Promise<CompareDirectory> {
  if (family !== 'sqlite') return { names: await invoke(family === 'mysql' ? 'mysql.compareData.catalogue' : 'postgres.compareData.catalogue', endpoint) };
  const catalogue = await invoke('sqlite.columns.inspect', { ...endpoint, database: 'main', taskId: uid() });
  try {
    const columns = catalogue.columns.filter(column => column.hidden !== 1);
    const primary = columns.filter(column => column.primaryKey).sort((a, b) => a.primaryKey - b.primaryKey);
    return { names: columns.map(column => column.name),
      primary: primary.every((column, i) => column.primaryKey === i + 1) ? primary.map(column => column.name) : [] };
  } finally { await invoke('sqlite.columns.release', { catalogueId: catalogue.catalogueId }); }
}

export async function readDataCompareFields(family: DataCompareProfileFamily, endpoint: Endpoint) {
  return (await readDataCompareDirectory(family, endpoint)).names;
}

/** 仅使用覆盖整表、以真实列为键的唯一索引。辅助存储列不能参与联合键，表达式不能被裁成较短的键。 */
function sqliteKeys(indexes: SqliteIndexesInspectOutput['indexes'], primary: string[]): CompareIndexKey[] {
  const keys: CompareIndexKey[] = primary.length ? [{ name: '', primary: true, columns: primary }] : [];
  for (const index of indexes) {
    if (!index.unique || index.partial || index.origin === 'pk') continue;
    const parts = index.keys.filter(part => part.key).sort((a, b) => a.seqno - b.seqno);
    if (parts.some((part, i) => part.seqno !== i || part.cid < 0 || !part.name)) continue;
    keys.push({ name: index.name, primary: false, columns: parts.map(part => part.name!) });
  }
  return keys;
}

/** 仅在用户请求建议时读取索引。真实值的唯一性、空值及写权限仍由比较或传输预览复核。 */
export async function readCompareIndexKeys(family: DataCompareProfileFamily, endpoint: Endpoint, directory: CompareDirectory) {
  const { connectionId, database, table } = endpoint;
  let keys: CompareIndexKey[];
  if (family === 'sqlite') {
    const catalogue = await invoke('sqlite.indexes.inspect', { connectionId, database: 'main', table, taskId: uid() });
    try { keys = sqliteKeys(catalogue.indexes, directory.primary ?? []); }
    finally { await invoke('sqlite.indexes.release', { catalogueId: catalogue.catalogueId }); }
  } else if (family === 'postgresql') {
    const structure = await invoke('postgres.structure.read', { connectionId, database, table, includeCompareKeys: true });
    const primary = structure.indexes.find(index => index.primary)?.name;
    keys = (structure.compareKeys ?? []).map(key => ({ ...key, primary: key.name === primary }));
  } else {
    const info = await invoke('mysql.dataTransfer.fields', { connectionId, database, table, taskId: uid() });
    keys = (info.transferMatchKeys ?? []).map(key => ({ ...key, primary: key.name === 'PRIMARY' }));
  }
  const fields = new Set(directory.names);
  return keys.filter(({ columns }) => columns.length && new Set(columns).size === columns.length && columns.every(name => fields.has(name)))
    .sort((a, b) => Number(b.primary) - Number(a.primary));
}
