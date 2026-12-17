import { createHash } from 'node:crypto';
import type { DataComparePreviousSelection, DataSyncFieldLayout, RestoredDataCompareSelection } from '../shared/dataCompareSyncSelection';

type SyncRow = { before?: readonly unknown[]; after?: readonly unknown[] };
type Evidence = { stamp: string; rows: Map<string, { fields?: number[] } | null> };

export function dataCompareEvidenceDigest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value, (_key, item) => Object.is(item, -0) ? { negativeZero: true } : item)).digest('base64url');
}

export function dataCompareSelectionStamp(scope: string, layout: DataSyncFieldLayout, target: unknown) {
  return dataCompareEvidenceDigest([scope, layout, target]);
}

/** 在比较任务清理旧快照前只保留所选完整行的摘要，含未投影的目标旧值及驱动提供的行版本。 */
export function captureDataCompareSelection(selection: DataComparePreviousSelection, stamp: string, rows: readonly SyncRow[],
  layout: DataSyncFieldLayout): Evidence {
  const selected = new Map<string, { fields?: number[] } | null>();
  const masks = new Map(selection.updateFields?.map(({ rowIndex, fields }) => [rowIndex, fields]));
  const beforePositions = layout.columns.map(column => (layout.originalColumns ?? layout.columns).indexOf(column));
  for (const index of selection.selected) {
    const row = rows[index], fields = masks.get(index);
    if (!row || fields?.some(field => !row.before || !row.after || !layout.writableFields.includes(field) ||
      JSON.stringify(row.before[beforePositions[field]]) === JSON.stringify(row.after[field]))) continue;
    const fingerprint = dataCompareEvidenceDigest(row);
    selected.set(fingerprint, selected.has(fingerprint) ? null : { fields });
  }
  return { stamp, rows: selected };
}

/** 每次重新从新快照分配序号，重复的摘要无法唯一确认时取消对应勾选。 */
export function restoreDataCompareSelection(evidence: Evidence | undefined, stamp: string,
  rows: readonly SyncRow[]): RestoredDataCompareSelection {
  const selected: number[] = [], updateFields: NonNullable<RestoredDataCompareSelection['updateFields']> = [];
  if (!evidence?.rows.size || evidence.stamp !== stamp) return { selected };
  const matches = new Map<string, { index: number; fields?: number[] } | null>();
  for (const [index, row] of rows.entries()) {
    const fingerprint = dataCompareEvidenceDigest(row), choice = evidence.rows.get(fingerprint);
    if (choice) matches.set(fingerprint, matches.has(fingerprint) ? null : { index, fields: choice.fields });
  }
  for (const match of matches.values()) {
    if (!match) continue;
    selected.push(match.index);
    if (match.fields) updateFields.push({ rowIndex: match.index, fields: match.fields });
  }
  return { selected, ...(updateFields.length ? { updateFields } : {}) };
}
