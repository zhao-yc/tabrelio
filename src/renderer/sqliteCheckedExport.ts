import type { ResultColumn, ResultExportData } from '../shared/contracts';
import type { SqliteTablePage } from '../shared/sqliteTableBrowse';
import { sqliteResultStorageZh } from '../shared/sqliteResultStorage.zh-CN';
import { projectQueryResultRows } from './queryResultColumns';
import { tableCheckedExportZh } from './locales/tableCheckedExport.zh-CN';

export function sqliteCheckedExportSignature(page: SqliteTablePage, columns: readonly ResultColumn[]): string {
  const { connectionId, database, table, kind } = page.target;
  return JSON.stringify([connectionId, database, table, kind, page.schemaKey, page.limit, columns.map(({ key, name }) => [key, name])]);
}

export function snapshotSqliteCheckedExport(page: SqliteTablePage, columns: ResultColumn[], selected: ReadonlySet<number>): ResultExportData | undefined {
  if (!selected.size) return;
  return structuredClone(projectQueryResultRows(page.result, columns, [...selected].sort((a, b) => a - b)));
}

/** 用与值快照相同的行序、可见列序投影 SQLite 存储类。 */
export function projectSqliteTableStorage(page: SqliteTablePage, columns: readonly ResultColumn[], indices: readonly number[]): string[] | undefined {
  const storageTypes = page.storageTypes;
  if (!storageTypes || !indices.length) return;
  const positions = columns.map(column => page.result.columns.indexOf(column));
  if (positions.some(position => position < 0)) throw Error(tableCheckedExportZh.invalid);
  return indices.map(index => {
    const storage = storageTypes[index];
    if (typeof storage !== 'string' || storage.length !== page.result.columns.length || !/^[ntirb]+$/.test(storage))
      throw Error(sqliteResultStorageZh.invalid);
    return positions.map(position => storage[position]).join('');
  });
}
