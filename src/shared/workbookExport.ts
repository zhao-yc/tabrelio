import { z } from 'zod';
import { FILTER_LIMITS, filterRuleSchema, validateFilterRules } from './filtering';
import { queryStreamExportLimits } from './queryStreamExport';

export const workbookExportColumnsSchema = z.array(z.string().min(1).max(512).refine(name => !/[\u0000\uD800-\uDFFF]/u.test(name)))
  .min(1).max(queryStreamExportLimits.columns)
  .refine(names => new Set(names).size === names.length, '工作表导出字段不能重复');

export const workbookExportNetworkFilterSchema = z.object({
  rules: z.array(filterRuleSchema).min(1).max(FILTER_LIMITS.conditions),
  mode: z.enum(['all', 'any']),
}).strict().superRefine(({ rules, mode }, context) => {
  try {
    validateFilterRules(rules, mode);
    if (rules.some(rule => [rule.column, rule.value ?? '', ...(rule.values ?? [])].some(value => /[\u0000\uD800-\uDFFF]/u.test(value))))
      throw Error('筛选字段和值须为有效文本且不能包含 NUL');
  } catch (reason) {
    context.addIssue({ code: 'custom', message: reason instanceof Error ? reason.message : '筛选条件无效' });
  }
});

/** 导出时按快照内的字段名复核，筛选可引用完整目录中未输出的字段。 */
export function selectWorkbookExportColumns<T extends { name: string }>(columns: T[], selected?: readonly string[]): T[] {
  if (!selected) return columns;
  const names = new Map(columns.map(column => [column.name, column]));
  return selected.map(name => {
    const column = names.get(name);
    if (!column) throw Error('工作表导出字段已不存在：' + name);
    return column;
  });
}
