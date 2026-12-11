import { queryFileLimit } from './queryFiles';

export const sqliteStructurePreviewKinds = {
  'sqlite.columns.preview': 'columns', 'sqlite.indexes.preview': 'indexes', 'sqlite.objects.preview': 'objects',
  'sqlite.tableCreate.preview': 'create', 'sqlite.tableRebuild.preview': 'rebuild',
} as const;
type Kind = typeof sqliteStructurePreviewKinds[keyof typeof sqliteStructurePreviewKinds];
type PublishedPlan = { previewId: string; sql: readonly string[]; confirmDrop?: true; triggers?: readonly unknown[]; triggerCount?: number; createdTables?: readonly string[]; createdViews?: readonly string[]; views?: readonly string[] };
type Entry = { previewId: string; sql: readonly string[]; reviewOnly?: true; assertCurrent(): void };
const stale = 'SQLite 结构同步预览已过期或变更，请重新预览。';

/** 每种写入只保留原文档最新的导出快照。导出依赖原预览，释放或消费后立即失效。 */
export class SqliteStructureScripts {
  private readonly documents = new WeakMap<object, Map<Kind, Entry>>();

  remember(document: object, kind: Kind, plan: PublishedPlan, assertCurrent: () => void): void {
    const entries = this.documents.get(document) ?? new Map<Kind, Entry>();
    entries.delete(kind);
    if (plan.sql.reduce((total, statement) => total + Buffer.byteLength(statement), 0) >= queryFileLimit) return;
    entries.set(kind, { previewId: plan.previewId, sql: [...plan.sql],
      ...(kind === 'columns' && (plan.confirmDrop || plan.triggers?.length || plan.createdTables?.length || plan.createdViews?.length) ||
        kind === 'create' && plan.triggerCount || (kind === 'create' || kind === 'objects') && plan.views?.length
        ? { reviewOnly: true } : {}), assertCurrent });
    this.documents.set(document, entries);
  }

  read(document: object, previewId: string): { kind: Kind; sql: readonly string[]; reviewOnly?: true } {
    const entries = this.documents.get(document);
    if (entries) for (const [kind, entry] of entries) {
      if (entry.previewId !== previewId) continue;
      try { entry.assertCurrent(); }
      catch { entries.delete(kind); throw Error(stale); }
      return { kind, sql: entry.sql, ...(entry.reviewOnly ? { reviewOnly: true } : {}) };
    }
    throw Error(stale);
  }
}

/** 依赖应用内重建、删除或对象依赖校验的操作保存为注释审阅稿。 */
export function sqliteStructureScript(kind: Kind, statements: readonly string[], reviewOnly?: true): string {
  const comments = (statement: string) => '-- ' + statement.replace(/(\r\n|\r|\n)/g, '$1-- ');
  if (kind === 'rebuild' || reviewOnly) return [
    '-- tabrelio SQLite 结构同步 SQL 审阅稿',
    kind === 'rebuild' ? '-- 重建由应用绑定运行时参数并核对数据。请在 tabrelio 中确认该重建。'
      : '-- 此批次依赖应用内目录和依赖对象校验。请在 tabrelio 中确认结构同步。',
    '', ...statements.map(statement => comments(statement) + '\n-- ;\n'), '',
  ].join('\n');
  return [
    '-- tabrelio SQLite 结构同步',
    '-- 请先核对目标文件及当前结构，在新连接中使用遇错即停止的执行模式。',
    '-- 若有错误，关闭连接或回滚事务后重新核对。',
    'PRAGMA foreign_keys = ON;', 'BEGIN IMMEDIATE;', '',
    ...statements.map(statement => statement + '\n;\n'), 'COMMIT;', '',
  ].join('\n');
}
