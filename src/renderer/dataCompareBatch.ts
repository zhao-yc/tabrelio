import type { ComparePair } from '../shared/dataCompareBatch';
import { batchSyncLimits, batchSyncRowWriteBytes, batchSyncSelectionIssue, createBatchPreviewMatcher, resolveBatchSyncSelection,
  type BatchPreviewFilter, type BatchSyncPreview } from '../shared/dataCompareBatchSync';
import type { DataCompareDifferenceValue } from '../shared/dataCompareDifferenceFilter';
import { postgresRelationName } from '../shared/postgresSql';

/** 先匹配准确全名。PostgreSQL 两端仅在同一个短名各自唯一时才跨 Schema 建议映射。 */
export function suggestComparePairs(left: string[], right: string[], postgres: boolean, sameScope: boolean): ComparePair[] {
  if (sameScope) return [];
  const available = new Set(right);
  const exact = left.filter(name => available.has(name)).map(name => ({ source: name, target: name }));
  if (!postgres) return exact;
  const byName = (items: string[]) => {
    const index = new Map<string, string | undefined>();
    for (const relation of items) {
      const { name } = postgresRelationName(relation);
      index.set(name, index.has(name) ? undefined : relation);
    }
    return index;
  };
  const leftNames = byName(left), rightNames = byName(right);
  for (const [name, source] of leftNames) {
    const target = rightNames.get(name);
    if (source && target && source !== target) exact.push({ source, target });
  }
  return exact;
}

/** 序号在原预览中生成。筛选、分页和批量勾选只引用该序号。 */
export function indexBatchPreview<Value>(tables: BatchSyncPreview<Value>['tables']) {
  let ordinal = 0;
  return tables.map(table => ({ ...table, rows: table.rows.map(row => ({ ...row, ordinal: ordinal++ })) }));
}

export function filterBatchPreview<Value extends DataCompareDifferenceValue>(tables: ReturnType<typeof indexBatchPreview<Value>>,
  filter: BatchPreviewFilter, display: (value: Value) => string = String) {
  const matches = createBatchPreviewMatcher(filter, display);
  return tables.flatMap(table => {
    const rows = table.rows.filter(row => matches(table.table, row.action, row.key, row.cells, cell => cell.targetColumn));
    return rows.length ? [{ ...table, rows }] : [];
  });
}

/** 从已筛选的未选行按预览顺序补选。预算起点包含筛选隐藏的勾选，装不下的行留待下一批。 */
export function fillBatchPreviewBudget(rows: readonly { ordinal: number; writeBytes: number; projectedWriteBytes?: number }[],
  selection: { rowCount: number; writeBytes: number; projectedWriteBytes?: number }) {
  const additions: number[] = [];
  let { writeBytes, projectedWriteBytes = writeBytes } = selection;
  for (const row of rows) {
    if (selection.rowCount + additions.length >= batchSyncLimits.selected) break;
    const projected = row.projectedWriteBytes ?? row.writeBytes;
    if (writeBytes + row.writeBytes > batchSyncLimits.writeBytes || projectedWriteBytes + projected > batchSyncLimits.writeBytes) continue;
    additions.push(row.ordinal);
    writeBytes += row.writeBytes;
    projectedWriteBytes += projected;
  }
  return additions;
}

/** 已选匹配行先调整字段范围。剩余预算按原预览顺序补选，保留筛选外的勾选及范围。 */
export function planBatchFieldSelection<Value>(tables: BatchSyncPreview<Value>['tables'],
  candidates: readonly ReturnType<typeof indexBatchPreview<Value>>[number]['rows'][number][], selected: readonly number[],
  fieldMasks: ReadonlyMap<number, number[]>, names: readonly string[]) {
  const wanted = new Set(names), marked = new Set(selected), masks = new Map(fieldMasks);
  const pending: { ordinal: number; writeBytes: number; projectedWriteBytes: number; fields?: number[] }[] = [];
  let adjusted = 0;
  for (const row of candidates) {
    if (row.action !== 'update') continue;
    const fields = row.cells.flatMap(cell => cell.updateField !== undefined && wanted.has(cell.targetColumn) ? [cell.updateField] : []);
    if (!fields.length) continue;
    const mask = fields.length === row.cells.filter(cell => cell.updateField !== undefined).length ? undefined : fields;
    if (!marked.has(row.ordinal)) {
      pending.push({ ordinal: row.ordinal, writeBytes: row.writeBytes, projectedWriteBytes: batchSyncRowWriteBytes(row, mask), fields: mask });
      continue;
    }
    const previous = masks.get(row.ordinal);
    if (mask ? mask.length === previous?.length && mask.every((field, index) => field === previous[index]) : !previous) continue;
    if (mask) masks.set(row.ordinal, mask);
    else masks.delete(row.ordinal);
    adjusted++;
  }
  const retained = [...masks].flatMap(([rowIndex, fields]) => marked.has(rowIndex) ? [{ rowIndex, fields }] : []);
  const selection = resolveBatchSyncSelection(tables, selected, retained);
  const issue = batchSyncSelectionIssue(selection);
  if (issue) return { issue } as const;
  const added = fillBatchPreviewBudget(pending, selection);
  const additions = new Set(added);
  for (const { ordinal, fields } of pending) if (additions.has(ordinal) && fields) masks.set(ordinal, fields);
  return { masks, added, adjusted, remaining: pending.length - added.length };
}
