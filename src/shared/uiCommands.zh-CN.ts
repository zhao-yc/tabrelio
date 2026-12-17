import { sqliteTableCopyBatchTitle } from './sqliteTableCreate';
import { sqliteStructureCompareTitle } from './sqliteIndexes';
import { postgresStructureCompareZh } from './postgresStructureCompare';
import { postgresTableTransferZh } from './postgresTableTransfer';
import { mysqlDataTransferTitle } from './mysqlDataTransfer';
import { crossEngineDataCompareMenu, crossEngineStructureMenu, postgresMysqlTransferMenu } from './postgresMysqlTransfer';
import { mysqlDatabaseBackupTitle } from './mysqlDatabaseBackup';
import { mysqlSqlFileTitle } from './mysqlSqlFile';
import { mysqlDataCompareZh } from './mysqlDataCompare';
import { postgresDataCompareZh } from './postgresDataCompare';
import { sqliteDataCompareZh } from './sqliteDataCompare';
import { sqliteNetworkCompareTitle } from './sqliteNetworkCompare';
import { databaseBackupArchiveZh } from './databaseBackupArchiveFiles';
import { postgresBackupSetTitle } from './postgresTable';
import { postgresDatabaseBackupTitle } from './postgresDatabaseBackup';
import { postgresArchiveTitle } from './postgresArchive';
import { postgresSqlFileTitle } from './postgresSqlFile';
import type { UiCommandId } from './uiCommands';

/** 菜单文案集中维护，分类不重复散落在主进程与页面中。 */
export const uiCommandLabels: Record<UiCommandId, string> = {
  'postgres-mysql-transfer': postgresMysqlTransferMenu,
  'cross-engine-structure-compare': crossEngineStructureMenu,
  'cross-engine-data-compare': crossEngineDataCompareMenu,
  'sqlite-network-data-compare': sqliteNetworkCompareTitle,
  'new-connection': '新建连接', 'new-query': '新建查询', 'open-sql-file': '打开 SQL 文件',
  'recent-sql-file': '最近 SQL 文件', 'save-query': '保存查询', 'save-sql-file': '另存 SQL 文件',
  'save-current-statement': '另存当前语句',
  'save-sql-selection': '另存 SQL 选区',
  'open-bound-sql-external': '用默认应用打开磁盘文件', 'reveal-bound-sql-file': '定位 SQL 文件',
  'edit-bound-sql-external': '用外部编辑器打开', 'external-sql-editor-preferences': '外部 SQL 编辑器',
  'connections-transfer': '连接导入导出', 'connections-organize': '整理连接', 'find': '查找', 'replace': '替换',
  'sql-uppercase': '选区转为大写', 'sql-lowercase': '选区转为小写',
  'sql-goto-line': '跳到行列',
  'sql-goto-bracket': '跳到匹配括号', 'sql-select-bracket': '选中括号范围',
  'sql-selection-to-snippet': '将选区保存为片段',
  'sql-clipboard-stack': '从 SQL 剪贴板栈粘贴',
  'sql-copy-quoted': '带引号复制 SQL',
  'sql-copy-current-statement': '复制当前语句',
  'sql-copy-current-statement-quoted': '带引号复制当前语句',
  'sql-toggle-comment': '切换行注释', 'sql-toggle-block-comment': '切换块注释',
  'sql-duplicate-lines': '向下复制行', 'sql-move-lines-up': '上移行', 'sql-move-lines-down': '下移行', 'sql-delete-lines': '删除行',
  'sql-indent-lines': '增加缩进', 'sql-outdent-lines': '减少缩进',
  'toggle-theme': '切换明暗主题', 'focus-mode': '专注模式', 'editor-font': '编辑器字体',
  'focus-query-pane': '切换编辑器与结果焦点',
  'object-information': '对象信息',
  'sql-editor-zoom-in': '放大当前 SQL 编辑器',
  'sql-editor-zoom-out': '缩小当前 SQL 编辑器',
  'sql-editor-zoom-reset': '重置当前 SQL 编辑器缩放',
  'sql-editor-fold-block': '折叠光标所在块', 'sql-editor-unfold-block': '展开光标所在块',
  'sql-editor-fold-all': '折叠当前编辑器中的全部块', 'sql-editor-unfold-all': '展开当前编辑器中的全部块',
  'editor-word-wrap': '自动换行', 'editor-line-numbers': '显示行号', 'editor-match-brackets': '高亮匹配括号', 'editor-local-references': '高亮局部 SQL 引用', 'editor-sql-folding': '按 SQL 语句折叠', 'editor-indent': '编辑器缩进', 'favorite-toggle': '添加／取消当前对象收藏',
  'favorites-manage': '管理收藏与分组', 'object-link': '粘贴对象链接', 'execute': '执行查询',
  'execute-selection': '仅执行选区', 'execute-current': '执行当前语句', 'execute-current-next': '执行当前语句并跳到下一条', 'execute-all': '执行整个脚本', 'stop': '停止', 'format': '格式化 SQL',
  'compact-sql': '压缩 SQL',
  'format-current-statement': '格式化当前语句',
  'sql-find-selection': '在选区内查找', 'sql-replace-selection': '在选区内替换',
  'sql-format-preferences': 'SQL 格式化偏好',
  'sql-format-options': '按选项格式化 SQL',
  'parameters': '参数执行', 'explain': '执行计划', 'analyze': '实际执行分析', 'transaction-settings': '事务设置',
  'explain-current': '查看当前语句执行计划',
  'analyze-current': '实际分析当前语句',
  'object-definition': '查看对象结构',
  'syntax-check': '检查 SQL 语法',
  'statement-navigation': '语句导航',
  'select-current-statement': '选中当前语句',
  'open-current-statement-query': '在新查询中打开当前语句',
  'previous-statement': '上一条语句', 'next-statement': '下一条语句',
  'previous-query-error': '上一处执行错误', 'next-query-error': '下一处执行错误',
  'find-query-receipts': '查找执行回执',
  'previous-query-result': '上一组结果', 'next-query-result': '下一组结果',
  'import': '导入数据', 'export': '导出数据', 'sqlite-data-compare': sqliteDataCompareZh.title, 'postgres-data-compare': postgresDataCompareZh.title, 'mysql-data-compare': mysqlDataCompareZh.title, 'schema-compare': '结构比较与同步', 'postgres-structure-compare': postgresStructureCompareZh.title, 'mysql-data-transfer': mysqlDataTransferTitle, 'staged-draft-transfer': '传输暂存记录', 'postgres-table-transfer': postgresTableTransferZh.title, 'sqlite-table-transfer': sqliteTableCopyBatchTitle, 'sqlite-structure-compare': sqliteStructureCompareTitle, 'structure-search': '全库搜索',
  'server-monitor': '服务器监控', 'postgres-roles': 'PostgreSQL 角色与权限', 'backup-archive': databaseBackupArchiveZh.title, 'postgres-table-backup': postgresBackupSetTitle, 'postgres-database-backup': postgresDatabaseBackupTitle, 'postgres-custom-archive': postgresArchiveTitle, 'explain-snapshot': '打开计划快照', 'result-snapshot': '打开结果快照',
  'mysql-database-backup': mysqlDatabaseBackupTitle,
  'mysql-sql-file': mysqlSqlFileTitle,
  'postgres-sql-file': postgresSqlFileTitle,
  'task-center': '任务中心', 'tab-search': '查找已打开标签', 'close-tab': '关闭当前标签', 'reopen-query': '重新打开上个保留查询',
  'retained-query-list': '查看已保留的查询草稿',
  'rename-query-tab': '重命名当前查询标签',
  'pin-query-tab': '固定当前查询标签',
  'close-all-tabs': '关闭所有未固定标签',
  'close-other-queries': '关闭其他查询', 'close-left-queries': '关闭左侧查询', 'close-right-queries': '关闭右侧查询',
  'next-tab': '下一个标签', 'previous-tab': '上一个标签', 'last-used-tab': '切换到上次使用的标签', 'help': '使用说明', 'shortcuts': '快捷键', 'about': '关于 tabrelio'
};
export const uiMenuLabels = {
  file: '文件', edit: '编辑', view: '查看', favorites: '收藏夹', tools: '工具', window: '窗口', help: '帮助',
  query: '查询执行与分析', transfer: '数据导入导出', snapshots: '快照', editor: '编辑器',
  sqlLines: '行操作', sqlFolding: '代码折叠', gotoPosition: '跳到行／行列',
  undo: '撤销', redo: '重做', cut: '剪切', copy: '复制', paste: '粘贴', selectAll: '全选',
  zoomIn: '放大', zoomOut: '缩小', resetZoom: '重置缩放', fullscreen: '全屏', quit: '退出',
  addFavorite: '添加当前对象收藏', removeFavorite: '取消当前对象收藏',
  hide: '隐藏 tabrelio', hideOthers: '隐藏其他应用', showAll: '显示全部'
} as const;
