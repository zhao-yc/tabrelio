import { randomUUID } from 'node:crypto';
import { locateBatchDifferences } from '../engine/batchDifferenceSelection';
import { assertDifferencePreview } from '../shared/batchDifferenceSelection';
import type { SqliteConnectionProfile } from '../shared/contracts';
import type { SqliteBatchSyncPreview, SqliteBatchSyncPreviewInput } from '../shared/sqliteBatchSync';
import { batchSyncActionsForPair, batchSyncConfirmation, batchSyncPreviewRow, batchSyncTargetColumn, createBatchPreviewMatcher,
  requireBatchSyncFilterScope, selectBatchSyncGroups, type requireBatchSyncSelection } from '../shared/dataCompareBatchSync';
import { displaySqliteCompareValue } from '../shared/dataCompareValues';
import { selectDataSyncRows, type DataSyncFieldSelection } from '../shared/dataCompareSyncSelection';
import { createBatchSyncCandidates, type BatchSyncRetainedSelection } from '../engine/batchSyncRetainedSelection';
import { dataCompareSelectionStamp } from '../engine/dataCompareSelectionEvidence';
import { sqliteCompareCondition } from '../shared/dataComparePairFilter';
import type { SqliteDataCompareEndpoint, SqliteDataCompareInput, SqliteDataCompareOutput } from '../shared/sqliteDataCompare';
import { sqliteDataSyncLimits as limits } from '../shared/sqliteDataCompare';
import type { SqliteFileIdentity, SqliteValue } from '../engine/sqlite/protocol';
import { sqliteEditLocator, type SqliteEditClaim } from './sqliteTableEdit';
import { quoteSqliteIdentifier as quote, type SqliteTableCatalogue } from './sqliteTableBrowse';

export interface SqliteSyncEvidence {
  target: SqliteDataCompareEndpoint;
  identity: SqliteFileIdentity;
  catalogue: SqliteTableCatalogue;
  schemaVersion: string;
  columns: string[];
  originalColumns: string[];
  keyColumns: string[];
  rows: { key: SqliteValue[]; before?: SqliteValue[]; after?: SqliteValue[] }[];
}

export function sqliteSyncFieldLayout({ columns, originalColumns, keyColumns }: SqliteSyncEvidence) {
  return { columns, originalColumns, writableFields: columns.flatMap((name, index) => keyColumns.includes(name) ? [] : [index]) };
}

export function sqliteSyncSelectionStamp(evidence: SqliteSyncEvidence) {
  return dataCompareSelectionStamp('', sqliteSyncFieldLayout(evidence), [evidence.identity, evidence.schemaVersion]);
}

/** 预览仅使用可信比较快照里的键和完整原值。确认前没有数据库写操作。 */
export function buildSqliteSyncClaim(evidence: SqliteSyncEvidence, selected: readonly number[], profile: SqliteConnectionProfile,
  updateFields?: DataSyncFieldSelection): SqliteEditClaim {
  if (profile.id !== evidence.target.connectionId || profile.sqlite.readOnly) throw Error('SQLite 同步目标连接为只读或已变化');
  const selectedRows = selectDataSyncRows(evidence.rows, selected, updateFields, sqliteSyncFieldLayout(evidence), limits.bytes);
  const columns = evidence.originalColumns.map(name => {
    const column = evidence.catalogue.columns.find(item => item.name === name)!;
    return { name, declaredType: column.declaredType, generated: false, nullable: true, hasDefault: false };
  });
  const expires = Date.now() + limits.lifetimeMs;
  const snapshot: SqliteEditClaim['snapshot'] = {
    id: randomUUID(), pageOffset: 0, pageLimit: limits.selected, target: evidence.target, profile,
    identity: evidence.identity, catalogue: evidence.catalogue, columns, schemaVersion: evidence.schemaVersion,
    locator: { kind: 'primary-key', columns: evidence.keyColumns, collations: evidence.keyColumns.map(() => 'BINARY') },
    rows: selectedRows.map(row => row.before ?? []), locators: selectedRows.map(row => row.key),
    expires, bytes: 0, active: 0, revoked: false,
  };
  const counts = { insert: 0, update: 0, delete: 0 };
  const table = '"main".' + quote(evidence.target.table);
  const nonKey = evidence.columns.map((name, index) => ({ name, index })).filter(field => !evidence.keyColumns.includes(field.name));
  const statements = selectedRows.map(({ before, after }, row) => {
    const where = sqliteEditLocator(snapshot, row);
    if (!after) {
      counts.delete++;
      return { kind: 'delete' as const, row, sql: `DELETE FROM ${table} WHERE ${where.sql}`, parameters: where.parameters };
    }
    if (!before) {
      counts.insert++;
      return { kind: 'insert' as const, sql: `INSERT OR ABORT INTO ${table} (${evidence.columns.map(quote).join(', ')}) VALUES (${after.map(() => '?').join(', ')})`, parameters: after };
    }
    // 保留未改动的引用列。写事务据实际 SET 字段核对可能产生副作用的外键。
    const changes = nonKey.filter(field => JSON.stringify(before[evidence.originalColumns.indexOf(field.name)]) !== JSON.stringify(after[field.index]));
    if (!changes.length) throw Error('SQLite 同步没有可更新字段');
    counts.update++;
    const updatedColumns = changes.map(field => field.name);
    return { kind: 'update' as const, row, updatedColumns,
      sql: `UPDATE OR ABORT ${table} SET ${updatedColumns.map(name => quote(name) + '=?').join(', ')} WHERE ${where.sql}`,
      parameters: [...changes.map(field => after[field.index]), ...where.parameters] };
  });
  if (statements.some(statement => statement.parameters.length > 1024)) throw Error('SQLite 同步参数数目超过上限');
  return { snapshot, statements, counts, confirmation: 'main.' + evidence.target.table,
    synchronization: { columns: evidence.columns, rows: selectedRows.map(row => row.after) } };
}

/** 冻结同一目标文件的候选差异。只有最终选中的行才编译绑定参数。 */
export async function buildSqliteBatchSync(
  input: SqliteBatchSyncPreviewInput, profile: SqliteConnectionProfile,
  compare: (request: SqliteDataCompareInput, capture: (evidence: SqliteSyncEvidence) => void) => Promise<SqliteDataCompareOutput>,
  previous?: BatchSyncRetainedSelection,
) {
  if (profile.id !== input.targetConnectionId || profile.sqlite.readOnly) throw Error('SQLite 多表同步需要可写的右侧连接');
  const groups: SqliteSyncEvidence[] = [], tables: SqliteBatchSyncPreview['tables'] = [];
  const counts = { insert: 0, update: 0, delete: 0 };
  const candidates = createBatchSyncCandidates(input.windowOffset, previous);
  const matches = createBatchPreviewMatcher(input.candidateFilter, displaySqliteCompareValue);
  const candidateTables: string[] = [];
  const byDifference = { insert: 'source-only', update: 'different', delete: 'target-only' } as const;
  let initialTarget: Pick<SqliteSyncEvidence, 'identity' | 'schemaVersion'> | undefined;
  for (const [pairIndex, pair] of input.pairs.entries()) {
    const allowed = batchSyncActionsForPair(input.actions, pair.syncActions);
    if (!allowed.length) continue;
    let evidence: SqliteSyncEvidence | undefined;
    const output = await compare({
      source: { connectionId: input.sourceConnectionId, database: 'main', table: pair.source },
      target: { connectionId: input.targetConnectionId, database: 'main', table: pair.target },
      taskId: input.taskId, ...sqliteCompareCondition(pair.filter), mapping: pair.mapping,
    }, value => { evidence = value; });
    if (pair.filter) requireBatchSyncFilterScope(pair.target, output.filterScope);
    const exact = locateBatchDifferences(input.differenceIds?.[pairIndex], pair, output);
    const requested = allowed.reduce((count, action) => count + output.counts[byDifference[action]], 0);
    if (!requested) continue;
    if (!evidence) throw Error('右侧表不能生成完整同步证据：' + pair.target);
    candidateTables.push(pair.target);
    const { identity, schemaVersion } = evidence;
    if (initialTarget && (JSON.stringify(initialTarget.identity) !== JSON.stringify(identity) || initialTarget.schemaVersion !== schemaVersion))
      throw Error('预览期间右侧文件身份或表结构已变化，请重新比较');
    initialTarget ??= { identity, schemaVersion };
    const selected: SqliteSyncEvidence['rows'] = [];
    const rows: SqliteBatchSyncPreview['tables'][number]['rows'] = [];
    const tableCounts = { insert: 0, update: 0, delete: 0 };
    const fieldLayout = sqliteSyncFieldLayout(evidence);
    const include = candidates.forTable(pair.target, sqliteSyncSelectionStamp(evidence));
    let found = 0;
    for (const [index, row] of evidence.rows.entries()) {
      const action = row.before ? row.after ? 'update' : 'delete' : 'insert';
      if (!allowed.includes(action)) continue;
      found++;
      const difference = output.differences[index];
      if (!difference || difference.kind !== byDifference[action]) throw Error('SQLite 多表同步证据与比较结果不一致');
      if (exact && !exact.has(index)) continue;
      const inSearch = matches(pair.target, action, difference.key, difference.cells,
        cell => batchSyncTargetColumn(output.columns, cell.column, pair.mapping));
      const detail = include(row, inSearch, () => batchSyncPreviewRow(action, difference, output.columns, row, pair.mapping, fieldLayout, exact?.get(index)));
      if (!detail) continue;
      selected.push(row); rows.push(detail);
      tableCounts[action]++; counts[action]++;
    }
    if (found !== requested) throw Error('SQLite 多表同步证据与比较计数不一致');
    if (!rows.length) continue;
    groups.push({ ...evidence, rows: selected });
    tables.push({ table: pair.target, confirmation: 'main.' + pair.target, counts: tableCounts, rows });
  }
  const window = candidates.range();
  assertDifferencePreview(input.differenceIds, tables, window);
  if (!groups.length && !window && !input.candidateFilter && !input.previousSelection) return;
  return { groups, counts, confirmation: batchSyncConfirmation(tables.map(table => table.confirmation)), tables, ...(window ? { window } : {}),
    ...(window || input.candidateFilter ? { candidateTables } : {}),
    ...(input.previousSelection ? { restoredSelection: candidates.restoredSelection() } : {}) };
}

function combineSqliteSyncClaims(groups: SqliteEditClaim[], counts: SqliteEditClaim['counts'], confirmation: string): SqliteEditClaim {
  return groups.length === 1 ? groups[0] : {
    snapshot: groups[0].snapshot, statements: groups.flatMap(group => group.statements), counts, confirmation, batch: groups,
  };
}

/** 领取可信候选的最终子集，沿用单表的原行定位、参数及写后复核。 */
export function selectSqliteBatchSyncClaim(evidence: SqliteSyncEvidence[], selection: ReturnType<typeof requireBatchSyncSelection>,
  profile: SqliteConnectionProfile): SqliteEditClaim {
  const snapshots = selectBatchSyncGroups(evidence, selection, sqliteSyncFieldLayout);
  const groups = snapshots.map(snapshot => buildSqliteSyncClaim(snapshot, snapshot.rows.map((_, index) => index), profile));
  return combineSqliteSyncClaims(groups, selection.counts, selection.confirmation);
}
