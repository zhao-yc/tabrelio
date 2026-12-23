export const transferProfileTablesZh = {
  open: '按表载入', apply: '载入勾选表', plan: '方案', destination: '本次目标库', original: '方案目标', current: '窗口当前目标',
  loading: '正在核对方案和两端目录…', applying: '正在重新核对勾选的表…', list: '方案中的已有表',
  hint: '勾选已有表来替换当前传输草稿。保留字段映射、匹配键和筛选。载入后需重新预览和确认，原方案保持不变。',
  omitted: (n: number) => `已排除 ${n} 个待建表或视图。需要新建对象时，请返回并载入完整方案。`,
  redirected: '将使用窗口当前目标库。请核对同名表的业务含义、字段、键和替换范围。',
  missingSource: '来源表缺失', missingTarget: '目标表缺失', overlap: '目标与方案来源重叠', available: '两端均有此表',
  filter: '筛选表对', filters: { all: '全部表对', available: '可勾选', missing: '无法勾选', replace: '含替换操作' },
  state: '目录核对', pick: '勾选显示的可用表', choose: (source: string, target: string) => `载入 ${source} → ${target}`,
  changed: '方案、连接或目录已变化，请关闭后重新核对。当前草稿保持不变。',
  invalid: '所选表的映射或目标不符合传输要求，请核对后重新勾选。',
  missing: (names: string[]) => '目标表已不可用，请重新核对。' + names.join('、'),
  loaded: (n: number, target: string) => `已载入 ${n} 对表，目标为 ${target}。请核对草稿并重新预览。`,
};
