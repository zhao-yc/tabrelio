import { sqliteStructureCompareTitle } from '../../shared/sqliteIndexes';
import type { SqliteTableRebuildChange } from '../../shared/sqliteTableRebuild';

export const sqliteStructureCompareZh = {
  title: sqliteStructureCompareTitle, source: '来源', target: '目标', connection: '连接', table: '表',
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
