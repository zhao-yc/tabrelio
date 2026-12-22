import { batchSyncLimits, batchSyncPreviewRowBytes, createBatchSyncPreviewWindow, requireBatchSyncSelection,
  type BatchSyncPreview, type BatchSyncPreviousSelection, type BatchSyncRow } from '../shared/dataCompareBatchSync';
import type { DataSyncFieldSelection } from '../shared/dataCompareSyncSelection';
import { dataCompareEvidenceDigest } from './dataCompareSelectionEvidence';

interface GroupProof { stamp: string; rows: readonly object[]; }
interface RetainedTable { stamp: string; byRow: Map<string, { bytes: number; fields?: number[] } | null>; }

export function batchSyncRequestStamp(source: unknown, target: unknown, pairs: unknown, actions: unknown, differenceIds?: string[][]) {
  return dataCompareEvidenceDigest([source, target, pairs, actions, differenceIds]);
}

/** 旧预览失效前只提取可提交范围的摘要、更新范围和预算。各表分别按原有可靠键核对。 */
export function captureBatchSyncSelection(input: BatchSyncPreviousSelection, tables: BatchSyncPreview<unknown>['tables'],
  groupProof: (index: number) => GroupProof) {
  const selection = requireBatchSyncSelection(tables, input.selected, input.updateFields);
  const retained = new Map<string, RetainedTable>();
  let bytes = 0, retainedRows = 0;
  for (const { tableIndex, rows, updateFields } of selection.groups) {
    const { stamp, rows: originals } = groupProof(tableIndex);
    const table = tables[tableIndex], masks = new Map(updateFields?.map(({ rowIndex, fields }) => [rowIndex, fields]));
    const byRow: RetainedTable['byRow'] = new Map();
    for (const index of rows) {
      const fingerprint = dataCompareEvidenceDigest(originals[index]);
      const size = batchSyncPreviewRowBytes({ ...table.rows[index], outsideWindow: true });
      if (bytes + size > batchSyncLimits.previewBytes) continue;
      bytes += size;
      retainedRows++;
      byRow.set(fingerprint, byRow.has(fingerprint) ? null : { bytes: size, fields: masks.get(index) });
    }
    retained.set(table.table, { stamp, byRow });
  }
  return { reserved: { rows: retainedRows, bytes }, tables: retained };
}

export type BatchSyncRetainedSelection = ReturnType<typeof captureBatchSyncSelection>;

/** 重新扫描时为保留项预留空间。范围内重合的记录只计一次，范围外的记录也使用本次读到的证据。 */
export function createBatchSyncCandidates(offset: number | undefined, previous: BatchSyncRetainedSelection | undefined) {
  const window = createBatchSyncPreviewWindow(offset, previous?.reserved);
  const selected: number[] = [], updateFields: DataSyncFieldSelection = [];
  let ordinal = 0;
  return {
    forTable(table: string, stamp: string) {
      const old = previous?.tables.get(table);
      const matches = old?.stamp === stamp ? old.byRow : undefined;
      return <Value>(original: object, inSearch: boolean, build: () => BatchSyncRow<Value>): BatchSyncRow<Value> | undefined => {
        const fingerprint = matches ? dataCompareEvidenceDigest(original) : '';
        const choice = matches?.get(fingerprint);
        const detail = choice ? build() : undefined;
        const outside = detail && { ...detail, outsideWindow: true as const };
        const retained = choice && outside && batchSyncPreviewRowBytes(outside) <= choice.bytes ? outside : undefined;
        const candidate = inSearch ? window.include(() => detail ?? build(), !!retained) : undefined;
        const row = candidate ?? retained;
        if (!row) return;
        if (retained && choice) {
          matches?.delete(fingerprint);
          selected.push(ordinal);
          if (choice.fields) updateFields.push({ rowIndex: ordinal, fields: choice.fields });
        }
        ordinal++;
        return row;
      };
    },
    range: window.range,
    restoredSelection: () => ({ selected, ...(updateFields.length ? { updateFields } : {}) }),
  };
}
