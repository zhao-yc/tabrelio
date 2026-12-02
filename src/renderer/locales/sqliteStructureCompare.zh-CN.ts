import { sqliteStructureCompareTitle } from '../../shared/sqliteIndexes';
import type { SqliteTableRebuildChange } from '../../shared/sqliteTableRebuild';
import { schemaCompareBatchProfilesZh } from './schemaCompareBatch.zh-CN';

export const sqliteStructureCompareZh = {
  title: sqliteStructureCompareTitle, source: '来源', target: '目标', connection: '连接', table: '表',
  view: '视图', compareViews: '比较视图', compareTables: '比较表结构', viewAction: '目标视图操作',
  viewCreate: '创建缺失视图', viewReplace: '替换已有视图', viewDrop: '删除目标视图', targetViewName: '新目标视图名',
  viewSame: '视图定义和输出列相同', viewDifferent: '视图定义或输出列有差异', outputColumns: '输出列', viewUnavailable: '无法解析原输出列',
  previewView: '预览视图同步', applyView: '确认视图同步', viewTriggerCount: (count: number) => '目标附属触发器 ' + count + ' 个',
  viewSnapshot: '查询正文按目标库解析。提交前核对来源输出列及目标保留的触发器。',
  viewDropSnapshot: '删除视图会同时删除其附属触发器。',
  compare: '比较结构', swap: '交换方向', changed: '连接已变化，请重新比较结构。',
  tableSame: '建表定义文本相同', tableChanged: '建表定义文本有差异',
  trigger: '触发器', triggersSame: '触发器定义相同', triggersChanged: '触发器定义有差异',
  triggers: '触发器', selectTrigger: (name: string) => '同步触发器 ' + name, triggersMatched: '没有待同步的触发器差异',
  triggerName: '目标触发器名称', previewTrigger: '预览所选触发器', applyTrigger: '确认同步触发器',
  triggerSnapshot: 'ON 表按所选目标绑定。正文保留原写法，引用按目标库解析。',
  indexes: '显式索引', indexesSame: '显式索引定义相同', select: (name: string) => '同步索引 ' + name,
  scope: '比较内容', columns: '字段', columnsSame: '字段定义相同', selectColumn: (name: string) => '同步字段 ' + name,
  columnChange: (value: SqliteTableRebuildChange) => '同步' + [value.declaredType !== undefined && '类型', value.default !== undefined && '默认值',
    value.notNull !== undefined && '可空性'].filter(Boolean).join('、'),
  columnSnapshot: '新增字段追加到末尾。收紧可空性时会核对目标存量记录。',
  rebuildSnapshot: '将重建目标表并核对存量记录。数据无法无损保留时，整批回滚。',
  mixedColumns: '请分别确认新增字段和需要重建表的修改。', targetChanged: '目标表或依赖定义已变化，请重新比较。',
  previewColumns: '预览所选字段', applyColumns: '确认同步字段',
  create: '新增', replace: '重建', drop: '删除', unavailable: '需手动核对',
  sourceSnapshot: '按本次读取的来源定义生成。表达式和部分索引的条件按目标表计算。',
  preview: '预览所选索引', apply: '确认同步索引', confirmation: '输入目标库和表名',
  pending: '正在处理 SQLite 结构比较', stop: '停止任务', stopping: '正在等待取消结果', close: '关闭',
  unknown: '结构同步结果待确认，请核对目标表。',
};

export const sqliteStructureBatchZh = {
  title: 'SQLite 多表结构比较与同步', open: '多表比较', detail: '查看单表详情', back: '返回多表比较',
  read: '读取两端表目录', compare: '比较所选表', search: '筛选来源表',
  select: (name: string) => '选择来源表 ' + name, pair: (name: string) => '编辑目标配对 ' + name, targetChoice: '选择配对目标表',
  unpaired: '未配对', missing: '目标缺表', different: '定义文本有差异', same: '定义文本相同',
  counts: (columns: number, indexes: number, triggers: number) => `${columns} 项字段、${indexes} 项索引、${triggers} 项触发器差异`,
  maximum: (count: number) => `一次最多选择 ${count} 张来源表。`,
  maximumParents: (count: number) => `一次最多引用 ${count} 张已有父表，请缩小本批范围。`,
  selected: (count: number) => `已选择 ${count} 张来源表`,
  previous: '上一页', next: '下一页', page: (index: number, count: number) => `第 ${index} / ${count} 页`,
  targetOnly: (count: number) => `未配对目标表（${count}）`, noSource: '当前筛选没有来源表。',
  changed: '目录或连接已变化，请重新读取和比较。',
  missingHint: '补建时同步表结构和显式索引。缺失的父表需一并选入，已有父表沿用目录配对。',
  preview: '预览补建缺表', apply: '确认补建缺表', confirmation: '输入补建目标名称',
  indexChanges: '选择索引差异', selectIndex: (table: string, index: string) => `同步 ${table} 的索引 ${index}`,
  previewIndexes: '预览所选表索引同步', applyIndexes: '确认所选表索引同步', indexConfirmation: '输入索引同步确认名称',
  indexChanged: '所选索引或表配对已变化，请重新比较。',
  indexTarget: '在同一个目标事务中执行这些索引变更。',
  columnChanges: '选择字段差异', selectColumn: (table: string, column: string) => `同步 ${table} 的字段 ${column}`,
  nullableColumn: '修改可空性', columnDetail: '在单表详情核对',
  previewColumns: '预览所选表字段同步', applyColumns: '确认所选表字段同步', columnConfirmation: '输入字段同步确认名称',
  columnChanged: '所选字段或表配对已变化，请重新比较。', columnTarget: '在同一个目标事务中执行这些字段变更。',
};

export const sqliteStructureBatchProfilesZh = {
  ...schemaCompareBatchProfilesZh,
  hint: '选择已配对或等待补建的来源表，即可保存两端连接和表配对。载入后请重新比较或预览。',
  sourceMissing: (name: string) => `方案中的来源表 ${name} 不存在或不是普通表。`,
  targetMissing: (name: string) => `方案中的目标表 ${name} 不存在或不是普通表。`,
  occupied: (name: string) => `方案待补建的目标名称 ${name} 已被占用。请核对后更新方案。`,
};
