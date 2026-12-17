import { z } from 'zod';

export const dataSyncFieldSelection = z.array(z.object({
  rowIndex: z.number().int().nonnegative(),
  fields: z.array(z.number().int().min(0).max(4095)).min(1).max(4096)
    .refine(fields => new Set(fields).size === fields.length, '更新字段不能重复'),
}).strict()).min(1).max(100)
  .refine(rows => new Set(rows.map(row => row.rowIndex)).size === rows.length, '更新字段选择不能重复指定记录').optional();

export type DataSyncFieldSelection = NonNullable<z.infer<typeof dataSyncFieldSelection>>;

export function validDataSyncFieldSelection({ selected, updateFields }: { selected?: number[]; updateFields?: DataSyncFieldSelection }) {
  return updateFields?.every(row => selected?.includes(row.rowIndex)) ?? true;
}

export const dataComparePreviousSelectionSchema = z.object({
  snapshotId: z.uuid(), selected: z.array(z.number().int().min(0).max(19999)).min(1).max(100),
  updateFields: dataSyncFieldSelection,
}).strict().refine(({ selected }) => new Set(selected).size === selected.length, '同步选择不能重复')
  .refine(validDataSyncFieldSelection, '只能为已勾选的差异指定更新字段');
export type DataComparePreviousSelection = z.infer<typeof dataComparePreviousSelectionSchema>;
export type RestoredDataCompareSelection = Pick<DataComparePreviousSelection, 'selected' | 'updateFields'>;

export interface DataSyncFieldLayout {
  columns: readonly string[];
  originalColumns?: readonly string[];
  writableFields: readonly number[];
}

/** 原行用于并发核对。缩小更新范围时，仅用目标旧值替换未选字段的预计写入值。 */
export function selectDataSyncRows<Row extends { before?: unknown[]; after?: unknown[] }>(
  rows: readonly Row[], selected: readonly number[], choice: DataSyncFieldSelection | undefined,
  { columns, originalColumns = columns, writableFields }: DataSyncFieldLayout, bytes: number,
): (Row & { updateFields?: number[] })[] {
  const picked = selected.map(index => rows[index]);
  const withinBudget = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length <= bytes;
  if (picked.some(row => !row) || !withinBudget(picked)) throw Error('同步选择无效或超过 1 MiB，请减少所选行');
  if (!choice) return picked;
  const masks = new Map(choice.map(({ rowIndex, fields }) => [rowIndex, fields]));
  const positions = columns.map(name => originalColumns.indexOf(name));
  if (positions.some(position => position < 0)) throw Error('同步目标的原值字段已变化，请重新比较');
  const result = picked.map((row, index) => {
    const fields = masks.get(selected[index]);
    if (!fields) return row;
    const { before, after } = row;
    if (!before || !after || fields.some(field => !writableFields.includes(field) ||
      JSON.stringify(before[positions[field]]) === JSON.stringify(after[field])))
      throw Error('所选更新字段不在该记录的可写差异中，请重新比较');
    return { ...row, after: after.map((value, field) => fields.includes(field) ? value : before[positions[field]]), updateFields: fields };
  });
  if (!withinBudget(result)) throw Error('同步选择超过 1 MiB，请减少所选行或字段');
  return result;
}
