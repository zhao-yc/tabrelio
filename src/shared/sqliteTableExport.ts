import { txtExportOptionsSchema, txtExportZh, validTxtExport } from './txtExport';
import { z } from 'zod';
import { sqliteTablePageSchema, sqliteTableBrowseLimits } from './sqliteTableBrowse';
import { EXCEL_LIMITS } from './excelTransfer';
import { csvExportDelimiters } from './csvExport';
import { dataFileFormats, dataMarkupText } from './dataMarkupExport';
import { workbookExportColumnsSchema } from './workbookExport';

/** 完整导出沿原已应用的typed筛选和排序；路径、任意SQL及凭据均不进入公共合同。 */
export const sqliteTableExportSchema = z.object({
  connectionId: sqliteTablePageSchema.shape.connectionId, database: z.literal('main'), table: sqliteTablePageSchema.shape.table,
  taskId: sqliteTablePageSchema.shape.taskId, fileToken: z.string().min(1).max(200), schemaKey: z.string().regex(/^[a-f0-9]{64}$/),
  relation: sqliteTablePageSchema.shape.relation, mode: sqliteTablePageSchema.shape.mode, filters: sqliteTablePageSchema.shape.filters, sort: sqliteTablePageSchema.shape.sort,
  columns: z.array(sqliteTablePageSchema.shape.table).max(sqliteTableBrowseLimits.columns),
  format: z.enum(['csv', 'json', 'sql', 'xlsx', ...dataFileFormats]), encoding: z.enum(['utf8', 'utf16le', 'gb18030']), csvDelimiter: z.enum(csvExportDelimiters).optional(), txtOptions: txtExportOptionsSchema.optional(),
  sqlContent: z.enum(['data', 'structure', 'structure-data']).optional(),
}).strict().superRefine((input, context) => {
  const page = sqliteTablePageSchema.safeParse({ connectionId: input.connectionId, database: input.database, table: input.table, taskId: input.taskId, offset: 0, limit: 1, mode: input.mode, filters: input.filters, ...(input.relation ? { relation: input.relation } : {}), sort: input.sort });
  if (!page.success) for (const issue of page.error.issues) context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  if (new Set(input.columns).size !== input.columns.length) context.addIssue({ code: 'custom', message: 'SQLite导出列不能重复' });
  if (Object.hasOwn(input, 'sqlContent') && (input.format !== 'sql' || input.sqlContent === undefined)) context.addIssue({ code: 'custom', message: '只有SQL可指定结构或数据内容' });
  // 旧请求省略sqlContent时仍为数据；仅结构固定无行投影，其它模式必须显式包含列。
  const structureOnly = input.format === 'sql' && input.sqlContent === 'structure';
  if (structureOnly ? input.columns.length !== 0 : input.columns.length === 0) context.addIssue({ code: 'custom', message: structureOnly ? '仅结构导出不接受数据列投影' : '数据导出至少选择一列' });
  if (Object.hasOwn(input, 'csvDelimiter') && (input.format !== 'csv' || input.csvDelimiter === undefined)) context.addIssue({ code: 'custom', message: '只有CSV可指定逗号、分号或Tab分隔符' });
  if (input.format === 'xlsx' && input.encoding !== 'utf8') context.addIssue({ code: 'custom', message: 'Excel导出只使用UTF-8内部编码' });
  if (!validTxtExport(input)) context.addIssue({ code: 'custom', path: ['txtOptions'], message: txtExportZh.invalid });
  const markup = dataMarkupText(input.format);
  if (markup && input.encoding !== 'utf8') context.addIssue({ code: 'custom', path: ['encoding'], message: markup.utf8 });
});
export const sqliteWorkbookExportSchema = z.object({
  connectionId: sqliteTablePageSchema.shape.connectionId, database: z.literal('main'), taskId: sqliteTablePageSchema.shape.taskId,
  fileToken: z.string().min(1).max(200), format: z.literal('xlsx'), encoding: z.literal('utf8'),
  objects: z.array(z.object({ name: sqliteTablePageSchema.shape.table, kind: z.enum(['table', 'view']), columns: workbookExportColumnsSchema.optional(),
    filter: z.object({ mode: sqliteTablePageSchema.shape.mode, filters: sqliteTablePageSchema.shape.filters }).strict().optional() }).strict())
    .min(2).max(EXCEL_LIMITS.maxSheets).refine(objects => new Set(objects.map(object => object.name)).size === objects.length, 'SQLite 工作簿导出对象不能重复'),
}).strict().superRefine((input, context) => {
  for (const [index, object] of input.objects.entries()) {
    if (!object.filter) continue;
    const parsed = sqliteTablePageSchema.safeParse({ connectionId: input.connectionId, database: input.database,
      table: object.name, taskId: input.taskId, offset: 0, limit: 1, sort: [], ...object.filter });
    if (!parsed.success) for (const issue of parsed.error.issues)
      context.addIssue({ code: 'custom', path: ['objects', index, 'filter', ...issue.path], message: issue.message });
  }
});
export type SqliteWorkbookExportInput = z.infer<typeof sqliteWorkbookExportSchema>;
export type SqliteTableExportInput = z.infer<typeof sqliteTableExportSchema>;
/** 仅真实文件原子提交完成可返回true；取消或失败不能伪造成功。 */
export interface SqliteTableExportOutput { rows: number; fileCommitted: true; }
/** 任务持久概要不得包含条件、实际行值、路径或驱动原始错误。 */
export const sqliteTableExportMessages = {
  running: '正在导出SQLite文件；定义、条件、原值和路径仅留在原窗口。',
  completed: 'SQLite导出文件已保存；定义、条件、原值、路径及错误原文未保存到概要。',
  failed: 'SQLite文件导出未正常完成；请核对所选文件，定义、条件、原值、路径及错误原文未保存到概要。',
} as const;
