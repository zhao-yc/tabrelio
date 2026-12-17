/** SQL 编辑器行操作在各入口使用相同的命令顺序。 */
export const sqlLineCommandIds = [
  'sql-duplicate-lines', 'sql-move-lines-up', 'sql-move-lines-down', 'sql-delete-lines', 'sql-indent-lines', 'sql-outdent-lines',
] as const;
export const sqlEditorZoomCommandIds = ['sql-editor-zoom-in', 'sql-editor-zoom-out', 'sql-editor-zoom-reset'] as const;
export const sqlEditorFoldCommandIds = ['sql-editor-fold-block', 'sql-editor-unfold-block', 'sql-editor-fold-all', 'sql-editor-unfold-all'] as const;
export const sqlSelectionFindCommandIds = ['sql-find-selection', 'sql-replace-selection'] as const;

/** 沙箱预加载只依赖纯白名单，不引入校验器、文件系统或数据库运行时。 */
export const uiCommandIds = [
  'new-connection', 'new-query', 'open-sql-file', 'recent-sql-file', 'save-query', 'save-sql-file', 'save-current-statement', 'save-sql-selection',
  'open-bound-sql-external', 'reveal-bound-sql-file', 'edit-bound-sql-external', 'external-sql-editor-preferences',
  'connections-transfer', 'connections-organize', 'find', 'replace', 'sql-goto-line', 'sql-goto-bracket', 'sql-select-bracket', 'sql-toggle-comment', 'sql-toggle-block-comment', 'sql-uppercase', 'sql-lowercase', 'toggle-theme', 'focus-mode',
  'focus-query-pane', 'object-information',
  ...sqlLineCommandIds, 'sql-selection-to-snippet', 'sql-clipboard-stack', 'sql-copy-quoted', 'sql-copy-current-statement', 'sql-copy-current-statement-quoted',
  ...sqlSelectionFindCommandIds,
  'editor-font', ...sqlEditorZoomCommandIds, ...sqlEditorFoldCommandIds, 'editor-word-wrap', 'editor-line-numbers', 'editor-match-brackets', 'editor-local-references', 'editor-sql-folding', 'editor-indent', 'favorite-toggle', 'favorites-manage', 'object-link',
  'execute', 'execute-selection', 'execute-current', 'execute-current-next', 'execute-all', 'stop', 'format', 'format-current-statement', 'compact-sql', 'sql-format-options', 'sql-format-preferences', 'parameters', 'explain', 'analyze', 'object-definition', 'syntax-check', 'statement-navigation', 'select-current-statement', 'open-current-statement-query', 'previous-statement', 'next-statement',
  'explain-current', 'analyze-current', 'previous-query-error', 'next-query-error', 'find-query-receipts', 'previous-query-result', 'next-query-result', 'transaction-settings', 'import', 'export', 'schema-compare', 'postgres-structure-compare', 'cross-engine-structure-compare', 'mysql-data-transfer', 'postgres-mysql-transfer', 'staged-draft-transfer', 'postgres-table-transfer', 'sqlite-table-transfer', 'sqlite-structure-compare', 'sqlite-data-compare', 'sqlite-network-data-compare', 'postgres-data-compare', 'mysql-data-compare', 'cross-engine-data-compare', 'structure-search', 'server-monitor', 'postgres-roles', 'backup-archive', 'postgres-table-backup', 'postgres-database-backup', 'postgres-custom-archive', 'postgres-sql-file', 'mysql-sql-file', 'mysql-database-backup',
  'explain-snapshot', 'result-snapshot', 'task-center', 'tab-search', 'rename-query-tab', 'pin-query-tab', 'close-tab', 'close-all-tabs', 'reopen-query', 'retained-query-list', 'close-other-queries',
  'close-left-queries', 'close-right-queries', 'next-tab', 'previous-tab', 'last-used-tab', 'help', 'shortcuts', 'about'
] as const;

/** 只读取两个自有数据字段，不求值访问器，也不向页面转发额外内容。 */
export function isUiCommandInvocation(value: unknown): value is { id: typeof uiCommandIds[number]; revision: number } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes('id') || !keys.includes('revision')) return false;
  const id = Object.getOwnPropertyDescriptor(value, 'id'), revision = Object.getOwnPropertyDescriptor(value, 'revision');
  return !!id && id.enumerable === true && 'value' in id && typeof id.value === 'string' && uiCommandIds.some(command => command === id.value)
    && !!revision && revision.enumerable === true && 'value' in revision && Number.isSafeInteger(revision.value) && revision.value >= 0;
}
