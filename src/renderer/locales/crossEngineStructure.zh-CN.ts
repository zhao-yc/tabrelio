export const crossEngineStructureZh = {
  compare: '比较两端表结构', title: '跨库结构比较结果', close: '收起结构比较',
  scope: '字段类型按跨库建表规则转换。核对字段、表备注、主键与唯一索引的键列。',
  table: '表配对', columnDifferences: '字段差异', keyDifferences: '键差异',
  tableComment: '表备注', same: '一致', different: '有差异', selectTable: '查看表结构差异',
  onlyDifferences: '仅显示差异', column: '字段', source: '来源定义', target: '目标定义',
  expected: '预期目标', differences: '差异', nullable: '可空', nonNull: '非空', none: '—',
  columnOrder: (position: number) => `第 ${position} 列`,
  columnChanges: {
    'source-only': '来源独有字段', 'target-only': '目标独有字段', 'name-conflict': '目标名称已配对',
    'unsupported-type': '类型需要手工映射', type: '类型不同', nullable: '可空性不同', position: '位置不同',
    comment: '备注不同', generated: '生成属性不同', identity: '自增属性不同',
  },
  generated: '生成列', identity: '自增列', key: '键定义', primary: '主键', unique: '唯一索引',
  keyStatus: { same: '键列一致', different: '键列不同', 'source-only': '来源独有键', 'target-only': '目标独有键', manual: '需手工核对' },
  expression: '表达式', noDifferences: '已比较的字段、表备注和键列一致。',
} as const;
