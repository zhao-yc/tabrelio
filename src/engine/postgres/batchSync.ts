import { randomUUID } from 'node:crypto';
import { locateBatchDifferences } from '../batchDifferenceSelection';
import { assertDifferencePreview } from '../../shared/batchDifferenceSelection';
import type { PostgresBatchSyncPreview, PostgresBatchSyncPreviewInput } from '../../shared/postgresBatchSync';
import type { PostgresDataCompareInput, PostgresDataCompareOutput } from '../../shared/postgresDataCompare';
import { postgresSyncFieldLayout, type PostgresSyncEvidence } from './dataCompare';
import type { CellValue } from '../../shared/contracts';
import { requireDistinctPostgresSyncTargets, type PostgresSyncGroup } from './tableWorkspace';
import { batchSyncActionsForPair, batchSyncConfirmation, batchSyncPreviewRow, batchSyncTargetColumn, createBatchPreviewMatcher, requireBatchSyncFilterScope } from '../../shared/dataCompareBatchSync';
import { displayServerCompareValue } from '../../shared/dataCompareValues';
import { createBatchSyncCandidates, type BatchSyncRetainedSelection } from '../batchSyncRetainedSelection';
import { dataCompareSelectionStamp } from '../dataCompareSelectionEvidence';

type Compare = (input: Pick<PostgresDataCompareInput, 'source' | 'target' | 'mapping' | 'filter'>, capture: boolean) =>
  Promise<{ report: PostgresDataCompareOutput; evidence?: PostgresSyncEvidence }>;

export function postgresBatchSyncSelectionStamp(evidence: PostgresSyncEvidence) {
  return dataCompareSelectionStamp('', postgresSyncFieldLayout(evidence),
    [evidence.relation.fingerprint, evidence.relation.syncCapabilities, evidence.partition?.stamp]);
}

/** 保留已选操作的可信快照证据。各表依次读取，累计行数及字节共用批次预算。 */
export async function preparePostgresBatchSync(input: PostgresBatchSyncPreviewInput, compare: Compare, previous?: BatchSyncRetainedSelection) {
  const groups: PostgresSyncGroup[] = [], tables: PostgresBatchSyncPreview['tables'] = [];
  const allTargets: PostgresSyncGroup[] = [];
  const counts = { insert: 0, update: 0, delete: 0 };
  const actions = { 'source-only': 'insert', 'target-only': 'delete', different: 'update' } as const;
  const candidates = createBatchSyncCandidates(input.windowOffset, previous);
  const matches = createBatchPreviewMatcher<CellValue>(input.candidateFilter, value => displayServerCompareValue(value, 'postgres'));
  const candidateTables: string[] = [];
  for (const [pairIndex, pair] of input.pairs.entries()) {
    const allowed = batchSyncActionsForPair(input.actions, pair.syncActions);
    if (!allowed.length) continue;
    const { report, evidence } = await compare({
      source: { ...input.source, table: pair.source }, target: { ...input.target, table: pair.target }, mapping: pair.mapping,
      ...(pair.filter ? { filter: pair.filter } : {}),
    }, true);
    if (pair.filter) requireBatchSyncFilterScope(pair.target, report.filterScope);
    const exact = locateBatchDifferences(input.differenceIds?.[pairIndex], pair, report);
    const selected = report.differences.flatMap((row, index) => {
      const action = actions[row.kind];
      return allowed.includes(action) && (!exact || exact.has(index)) ? [{ action, row, index }] : [];
    });
    if (!selected.length) continue;
    if (!evidence) throw Error('右侧表不能生成同步证据：' + pair.target);
    const tableCounts = { insert: 0, update: 0, delete: 0 };
    const columns = report.columns.map(column => column.name);
    const fieldLayout = postgresSyncFieldLayout(evidence);
    const table = evidence.relation.sql;
    const include = candidates.forTable(table, postgresBatchSyncSelectionStamp(evidence));
    candidateTables.push(table);
    const group: PostgresSyncGroup = { table: pair.target, rows: [], evidence: { ...evidence, rows: [] } };
    allTargets.push(group);
    const details: PostgresBatchSyncPreview['tables'][number]['rows'] = [];
    for (const { action, row: difference, index } of selected) {
      const row = evidence.rows[index];
      if (!row || !evidence.relation.syncCapabilities[action]) throw Error('右侧表缺少准确行版本或所选写权限：' + pair.target);
      const inSearch = matches(table, action, difference.key, difference.cells, cell => batchSyncTargetColumn(columns, cell.column, pair.mapping));
      const detail = include(row, inSearch, () => batchSyncPreviewRow(action, difference, columns, row, pair.mapping, fieldLayout, exact?.get(index)));
      if (!detail) continue;
      tableCounts[action]++; counts[action]++;
      group.rows.push(row); details.push(detail);
    }
    if (!details.length) continue;
    groups.push(group);
    tables.push({ table, confirmation: input.target.database + '.' + table, counts: tableCounts,
      rows: details });
  }
  const window = candidates.range();
  assertDifferencePreview(input.differenceIds, tables, window);
  if (!groups.length && !window && !input.candidateFilter && !input.previousSelection) return null;
  requireDistinctPostgresSyncTargets(allTargets);
  const confirmation = batchSyncConfirmation(tables.map(table => table.confirmation));
  const preview: PostgresBatchSyncPreview = { previewId: randomUUID(), confirmation, counts, tables, ...(window ? { window } : {}),
    ...(window || input.candidateFilter ? { candidateTables } : {}),
    ...(input.previousSelection ? { restoredSelection: candidates.restoredSelection() } : {}) };
  return { preview, groups };
}
