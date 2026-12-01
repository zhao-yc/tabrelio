import { fullQueryExportProfilesZh as commonProfiles } from './fullQueryExportProfiles.zh-CN';

export const mysqlDataTransferProfilesZh = {
  ...commonProfiles,
  title: '传输方案',
  hint: '在本机保存两端连接、库名、所选表和传输方式。应用后请重新预览。',
  applied: '已载入传输方案，请重新预览',
  missingTables: (names: string[]) => '源库缺少方案中的可用表 ' + names.join('、'),
};

export const mysqlDataTransferZh = {
  source: '源端', target: '目标端', connection: '连接', database: '数据库',
  load: '读取源表', tables: '选择要传输的表', mode: '传输内容', structure: '仅结构', all: '结构及数据', append: '向现有表追加数据', replace: '替换现有表数据',
  preview: '预览传输', apply: '确认传输', stop: '停止任务', close: '关闭',
  limits: '支持相同服务器系列和主次版本的普通 InnoDB 表，每批最多 32 张表、100,000 行和 256 MiB 编码数据。',
  targetHint: '输入目标数据库名', acknowledge: '确认在目标库创建所选表',
  consequences: '预览按外键依赖排序，也可使用目标库中已存在的兼容父表。所选表若在目标库同名会阻止传输。建表各自提交，数据在一个事务中验证并提交。',
  structureLimits: '支持相同服务器系列和主次版本的普通 InnoDB 表，每批最多补建 32 张表。',
  structureConsequences: '预览按外键依赖排序，并核对目标库已有父表。确认前会重新核对来源定义和目标同名对象。多条建表语句分别提交。',
  reusedParents: (names: string[]) => '使用目标库已有父表 ' + names.join('、'),
  deferredSteps: '循环外键会在空表全部建好后补齐。建表和补外键语句各自提交。',
  verifyForeignKeysBeforeCommit: '写入循环引用数据时暂时暂停此任务连接的外键检查，提交前恢复检查并核对本批全部外键。',
  appendLimits: '支持至多 32 张同名同结构的 InnoDB 表。目标原有记录与待追加记录合计最多 100,000 行和 256 MiB 编码数据。',
  appendConsequences: '保留原有记录，锁定并核对追加前后的数据。键值冲突会停止整批追加。',
  appendAcknowledge: '确认向目标库中的现有表追加数据', appendSql: '查看追加 SQL 模板',
  replaceLimits: '支持至多 32 张同名同结构的 InnoDB 表。来源记录和目标原有记录各自最多 100,000 行和 256 MiB 编码数据。',
  replaceConsequences: '在同一事务中删除目标原有记录并写入来源记录。来源空表会清空对应目标表。批次外的表引用目标表时会停止替换。',
  replaceAcknowledge: '确认删除这些目标表的原有记录并写入来源数据', replaceSql: '查看替换 SQL 模板',
  replaceCount: (name: string, oldRows: number, newRows: number) => `${name} · 将删除 ${oldRows} 行 · 将写入 ${newRows} 行`,
  replacedRows: (count: number) => '已移除 ' + count + ' 行',
  foreignKeys: { pending: '循环外键待补齐', submitted: '已发送补外键，待核对', verified: '循环外键已补齐' },
  noTables: '源库无可选的 InnoDB 表', noMatchingTables: '没有匹配当前表名筛选的源表。', tableSearch: '筛选表名', selectAll: '全选源表', clearSelection: '清空选择', tooManyTables: (count: number) => `源库有超过 ${count} 张可传输表，请手动缩小选择范围。`, sql: '查看迁移 SQL',
  completed: '传输完成，目标已回读核对', incomplete: '传输未全部完成', unknown: '部分结果需到目标库核对',
  pending: '未创建', submitted: '已发送建表，待核对', created: '已创建', existing: '现有目标表', rows: (count: number) => '已提交 ' + count + ' 行',
  invalid: '请填写准确的连接与数据库，选择要传输的表。',
};
