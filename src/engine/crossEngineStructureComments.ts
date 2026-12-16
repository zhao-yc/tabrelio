import { postgresDdlText } from '../shared/postgresCreateTable';
import { validateTableComment, type TableCommentBudget } from '../shared/tableComment';
import type { StructureTaskContext } from './structureDefinition';
import { readTableCommentBudget } from './tableCommentRead';

export type CrossEngineCommentBudgets = { table?: TableCommentBudget; column?: TableCommentBudget };

/** 元数据编码能力不明时只保留对应备注的比较，其他结构差异仍可继续。 */
export async function readCrossEngineCommentBudgets(context: StructureTaskContext): Promise<CrossEngineCommentBudgets> {
  const budgets: CrossEngineCommentBudgets = {};
  for (const scope of ['table', 'column'] as const) {
    try { budgets[scope] = await readTableCommentBudget(context, scope); }
    catch { context.checkCancelled(); }
  }
  return budgets;
}

/** 备注存于服务器元数据，列的数据字符集与备注编码能力无关。 */
export function canSyncMysqlColumnComment(value: string, budget: TableCommentBudget | undefined): boolean {
  return !!budget && postgresDdlText.safeParse(value).success && [...value].length <= budget.characters &&
    Buffer.byteLength(value) <= budget.utf8Bytes && (budget.supplementary || !/[\u{10000}-\u{10FFFF}]/u.test(value));
}

export function canSyncMysqlTableComment(value: string, budget: TableCommentBudget | undefined): boolean {
  if (!budget) return false;
  try { validateTableComment(value, budget); return true; }
  catch { return false; }
}
