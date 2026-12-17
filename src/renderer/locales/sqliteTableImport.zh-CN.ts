import type { SqliteImportWriteFact } from '../../shared/sqliteTableImport';
import { fullQueryExportProfilesZh } from './fullQueryExportProfiles.zh-CN';

export const sqliteNetworkImportProfilesZh = {
  ...fullQueryExportProfilesZh,
  title: '数据传输方案',
  hint: '检查来源并配置映射和写入方式后，可把设置保存为方案。筛选条件和值也会保存在方案中。',
  applied: '已载入传输方案',
  applyHint: '请重新检查方案中的来源和目标表。',
  rechecked: '已核对方案的字段与写入方式，请重新预检。',
  wrongTarget: '请从方案中保存的 SQLite 目标表打开传输窗口。',
  wrongFamily: '请从与该方案来源类型对应的传输入口打开。',
  sourceChanged: '来源连接已变化，请核对连接并重新检查。',
  discard: '放弃已载入的方案',
  comparisonDraft: '已带入左侧来源筛选和字段配对。检查来源时会重新读取记录和列类型。',
  compareFieldsChanged: '比较时选定的来源字段或 SQLite 目标字段已经变化，请返回比较重新配对。',
  compareTargetLoading: '正在核对 SQLite 目标表…',
  compareTargetUnavailable: '当前 SQLite 表不可写、连接已变化，或目标表有未提交的修改或活动作业。',
};

/** 现有SQLite表的完整文件检查、映射、预检与原子写入文案。 */
export const sqliteTableImportZh = {
  entry: '导入 SQLite 表数据', title: '导入数据到 SQLite 表',
  format: 'SQLite 导入格式', encoding: 'SQLite 导入编码', delimiter: 'SQLite CSV 分隔符', header: 'SQLite CSV 包含字段名记录',
  choose: '选择 SQLite 导入文件', chooseAgain: '重新选择 SQLite 导入文件', noFile: '尚未选择文件',
  chooseBatch: '选择多个 SQLite 导入文件', batchCount: (count: number) => `${count} 个文件`,
  workbookSheet: (index: number, name: string) => `第 ${index + 1} 本工作簿 ${name} 的工作表`,
  batchFiles: 'SQLite 导入批次文件', batchHash: '有序批次指纹',
  batchHint: '同一批次共用格式、类型映射和事务。样本来自第一份文件，诊断记录号沿整个批次累计。',
  inspect: '检查 SQLite 导入文件', inspectHint: '完整读取选中的文件并核对原表目录；下方样本有界展示，不代表只导入样本。此阶段不写入数据库。',
  source: 'SQLite 导入源文件', records: (count: number) => `全文件 ${count} 条记录`, sourceHash: '源文件 SHA-256', sample: 'SQLite 导入有限样本',
  mapping: 'SQLite 导入字段映射', target: (source: string) => `SQLite 导入 ${source} 目标字段`, kind: (source: string) => `SQLite 导入 ${source} 动态类型`, exclude: '排除此源字段',
  addMapping: '添加 SQLite 字段映射', sourceColumn: (row: number) => `SQLite 导入映射 ${row} 源字段`, noSource: '请选择源字段', removeMapping: (row: number) => `删除 SQLite 导入映射 ${row}`,
  emptySource: '（空键）', commitBoundary: '已进入 SQLite 提交确认阶段，不能保证撤销；正在等待原事务回执。',
  kinds: { text: '文本（保留原文）', integer: '有符号 64 位整数', real: '有限 REAL', 'blob-hex': 'BLOB（十六进制）', 'blob-base64': 'BLOB（Base64）', boolean: '布尔值（整数 0 / 1）' },
  jsonb: 'JSONB（SQLite 原生 BLOB）',
  mappingHint: '逐项明确选择目标字段和动态类型；未映射的目标字段使用 SQLite 默认值或 NULL，生成列禁止写入。文本不能静默进入数值亲和列；数值列请选择整数或 REAL，精确十进制文本应映射到 TEXT 列。',
  nullHint: 'CSV 空字段保留空字符串，不自动猜为 NULL；JSON 的 null 保留 NULL。已映射的源字段在任何一行缺失，整文件预检都会报错；只有完全未映射的目标字段才使用数据库默认值。JSON 数字与整数精度由全文件预检严格核对。',
  triggerHint: '导入作用于整张原表，使用原表的默认值、约束和触发器。任意一条失败会整批回滚。',
  conflictHint: '按目标键的亲和性和排序规则匹配。更新语句保留主键及匹配键，触发器仍可修改它们。实际匹配数在提交回执中显示，包含值未变化的更新。',
  conflictMappingHint: '为完整匹配键的每一列配置源字段。使用更新方式时，还需映射至少一个主键和匹配键之外的字段。',
  targetColumns: '原 SQLite 目标字段', generated: '生成列（不可写）', nullable: '允许 NULL', notNull: '不允许 NULL', hasDefault: '有默认值', noDefault: '无默认值',
  strict: 'STRICT 表', affinity: '类型亲和性', readonly: '当前连接为只读：可以检查文件和预检映射，不能提交导入。',
  preview: '预检 SQLite 全部导入记录', previewTitle: 'SQLite 导入 INSERT 模板', previewHint: '全文件预检验证每条记录和类型；以下为参数化 INSERT 模板，不含参数值，不能编辑。只有明确确认后才原子写入原表。',
  conflictPreviewTitle: 'SQLite 导入匹配与写入模板',
  conflictPreviewHint: '以下是匹配和对应的写入语句模板。每条记录在目标事务内根据实际匹配结果执行。',
  report: 'SQLite 导入预检报告', reportRow: '源记录', reportColumn: '源字段', reportReason: '固定原因', invalidRows: '预检发现错误，不能提交；请修正源文件或映射后重新检查。',
  failure: 'SQLite 导入失败明细', sampleLimit: '样本已按展示预算省略部分内容；检查与预检仍覆盖完整文件。',
  reportSummary: (checked: number, records: number, invalid: number, issues: number) => `已检查 ${checked} / ${records} 条记录 · 错误记录 ${invalid} 条 · 问题 ${issues} 项`,
  reportTruncated: (shown: number, total: number) => `仅显示前 ${shown} 项明细，共 ${total} 项问题。`,
  reportPartial: '检查未覆盖完整文件；已扫描记录不能代表全文件，不能提交。',
  confirmation: '输入 SQLite 导入确认名称', confirmationHint: (target: string) => `请输入 ${target} 确认导入`, apply: '确认导入 SQLite 表',
  close: '关闭 SQLite 导入', stop: '停止 SQLite 导入任务', working: '正在处理 SQLite 导入', cancelling: '正在等待原任务及取消响应；停止不能撤销已经确认的提交。',
  stale: '原表页、连接、来源或活动标签已变化，导入能力已失效；不会改取当前目标或自动重放。',
  invalid: 'SQLite 导入响应或目标不匹配，未使用该响应。', noMapping: '请至少明确映射一个源字段；目标字段不能重复。',
  expired: 'SQLite 导入检查或预检已过期，请重新选择文件并检查。',
  inspectionExpiredPreviewValid: '原检查已过期，不能修改映射或重新预检；已签发的当前预览仍可在其有效期内明确确认并提交。',
  busyDraft: '请先完成或明确放弃原表格草稿及正在运行的操作，再打开导入。',
  committed: (count: number) => `SQLite 已确认整批导入 ${count} 行。`, committedStale: 'SQLite 导入已确认提交，但原表页已失效；请在原连接核对，不会重放。',
  unknown: 'SQLite 导入结果未知，请核对原表；本批次已锁定，不能重试。',
  discard: '当前文件选择、映射和预检尚未提交。关闭将放弃本次导入草稿。', keep: '继续配置导入', discardClose: '放弃导入并关闭',
  missing: '（缺失：若映射则预检报错）', null: 'NULL', empty: '（空字符串）',
  factTitle: 'SQLite 导入事务回执', factOperation: '操作编号', factTarget: '准确目标', factRequested: '请求导入行数', factApplied: '已处理行数（不等于提交确认）',
  phases: { 'not-sent': '尚未发送写入', writing: '事务内写入，尚未提交', 'commit-pending': 'COMMIT 已可能发送，等待确认', committed: 'COMMIT 已确认提交', 'rolled-back': 'ROLLBACK 已确认整批回滚', unknown: '结果未知，请核对原表；禁止重复提交' },
} as const;

export function sqliteImportCommittedMessage(fact: SqliteImportWriteFact): string {
  if (!fact.conflict) return sqliteTableImportZh.committed(fact.appliedRows);
  const { inserted, matchedUpdates, skippedExisting, skippedMissing } = fact.conflict.counts;
  return `SQLite 已确认提交，新增 ${inserted} 行，匹配更新 ${matchedUpdates} 行，跳过已有 ${skippedExisting} 行，跳过未匹配 ${skippedMissing} 行。`;
}
export const postgresSqliteImportZh = {
  title: '从 PostgreSQL 表传输数据',
  source: 'PostgreSQL 来源连接',
  database: 'PostgreSQL 来源数据库',
  table: 'PostgreSQL 来源表',
  filter: '筛选 PostgreSQL 来源记录',
  loading: '正在读取 PostgreSQL 来源目录…',
  databaseMissing: '方案中的 PostgreSQL 来源数据库已不可用',
  inspect: '检查 PostgreSQL 来源',
  note: '匹配字段后预检并确认。PostgreSQL 定点数保存为精确文字，数据库时间和其他文字类型沿用 PostgreSQL 的文字表示。',
  jsonb: '源字段包含 JSON 文档时，可映射到 BLOB、STRICT 表的 ANY 或声明为 JSONB 的字段，并显式选择 JSONB。SQL NULL 仍为 NULL，文档 null 保存为 JSONB。',
  records: (count: number) => `来源快照 ${count} 条记录`,
  digest: '来源快照 SHA-256',
  sample: '样本按展示预算节选。预检仍覆盖全部来源记录。',
} as const;
export const mysqlSqliteImportZh = {
  ...postgresSqliteImportZh,
  title: '从 MySQL／MariaDB 表传输数据',
  source: 'MySQL／MariaDB 来源连接',
  database: 'MySQL／MariaDB 来源数据库',
  table: 'MySQL／MariaDB 来源表',
  filter: '筛选 MySQL／MariaDB 来源记录',
  loading: '正在读取 MySQL／MariaDB 来源目录…',
  databaseMissing: '方案中的 MySQL／MariaDB 来源数据库已不可用',
  inspect: '检查 MySQL／MariaDB 来源',
  note: '支持普通 InnoDB 表。定点数和无符号 BIGINT 保存为精确文字，时间戳按 UTC 保存为文字。',
} as const;
