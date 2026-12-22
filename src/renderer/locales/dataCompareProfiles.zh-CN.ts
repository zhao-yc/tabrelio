import { fullQueryExportProfilesZh as common } from './fullQueryExportProfiles.zh-CN';

export const dataCompareProfilesZh = {
  ...common,
  title: '比较方案',
  hint: '在本机保存左右表和筛选条件。应用后请重新比较。',
  applied: '已应用方案，请重新比较',
  swap: '交换左侧与右侧',
};

export const dataCompareBatchProfilesZh = {
  ...dataCompareProfilesZh,
  title: '多表比较方案',
  hint: '在本机保存左右范围、表映射、筛选和纳入同步的表对。载入后可开始比较或重新预览同步。',
  applied: '已载入多表方案，请重新比较',
};

export const sqliteNetworkCompareProfilesZh = {
  ...dataCompareProfilesZh,
  receiptHint: '仅列出当前连接和表对的方案。反向方案会按回执方向配对字段。可另存为新方案，包含停用的筛选值。应用后请重新比较。',
  receiptRepairHint: '为缺失字段选择当前列。修复只用于本次核对，需要保留时请另存为新方案。',
  hint: '保存比较方向、左右表、字段配对、匹配键和筛选核对方式。本机方案和导出的 JSON 均包含已停用的筛选值，分享前请检查敏感信息。',
  staleFilter: (side: string, column: string) => side + '筛选字段已不存在：' + column,
  staleMapping: (side: string, column: string) => side + '映射字段不存在：' + column,
  repairTitle: (name: string) => '重新配对方案字段 · ' + name,
  repairHint: '为缺失的字段选择当前列。确认只载入本次比较，原方案保持不变。要保存修改，请在比较方案中更新或另存。',
  side: (sqlite: boolean) => sqlite ? 'SQLite 侧' : '网络库侧',
  left: '左侧',
  right: '右侧',
  replacement: (side: string, column: string) => side + '「' + column + '」的新字段',
  paired: (name: string) => '配对「' + name + '」',
  filter: '筛选',
  chooseReplacement: '请选择当前字段',
  noReplacement: '没有可配对的字段，请取消后检查表结构或重新设置比较。',
  applyRepair: '重新配对并载入',
  cancelRepair: '取消配对',
  columnsChanged: '表字段已变化，请取消配对后重新应用方案。',
  configurationChanged: '当前比较设置或连接已变化，请取消配对后重新应用方案。',
  invalidRepair: '配对无效，请核对所选字段是否重复，或是否适用于原筛选条件。',
};
