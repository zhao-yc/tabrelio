import { queryFileLimit } from './queryFiles';

export const sqliteStructurePreviewKinds = {
  'sqlite.columns.preview': 'columns', 'sqlite.indexes.preview': 'indexes', 'sqlite.objects.preview': 'objects',
  'sqlite.tableCreate.preview': 'create', 'sqlite.tableRebuild.preview': 'rebuild',
} as const;
type Kind = typeof sqliteStructurePreviewKinds[keyof typeof sqliteStructurePreviewKinds];
type PublishedPlan = { previewId: string; sql: readonly string[] };
type Entry = { previewId: string; sql: readonly string[]; assertCurrent(): void };
const stale = 'SQLite 结构同步预览已过期或变更，请重新预览。';

/** 每种写入只保留原文档最新的导出快照。导出依赖原预览，释放或消费后立即失效。 */
export class SqliteStructureScripts {
  private readonly documents = new WeakMap<object, Map<Kind, Entry>>();

  remember(document: object, kind: Kind, plan: PublishedPlan, assertCurrent: () => void): void {
    const entries = this.documents.get(document) ?? new Map<Kind, Entry>();
    entries.delete(kind);
    if (plan.sql.reduce((total, statement) => total + Buffer.byteLength(statement), 0) >= queryFileLimit) return;
    entries.set(kind, { previewId: plan.previewId, sql: [...plan.sql], assertCurrent });
    this.documents.set(document, entries);
  }

  read(document: object, previewId: string): { kind: Kind; sql: readonly string[] } {
    const entries = this.documents.get(document);
    if (entries) for (const [kind, entry] of entries) {
      if (entry.previewId !== previewId) continue;
      try { entry.assertCurrent(); }
      catch { entries.delete(kind); throw Error(stale); }
      return { kind, sql: entry.sql };
    }
    throw Error(stale);
  }
}

/** 普通同步计划保留原语句顺序。重建依赖应用内逐值校验及运行时参数，单独生成注释审阅稿。 */
export function sqliteStructureScript(kind: Kind, statements: readonly string[]): string {
  const comments = (statement: string) => '-- ' + statement.replace(/\n/g, '\n-- ');
  if (kind === 'rebuild') return [
    '-- tabrelio SQLite 结构同步 SQL 审阅稿',
    '-- 重建由应用绑定运行时参数并核对数据。请在 tabrelio 中确认该重建。',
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
