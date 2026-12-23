export const transferStructureZh = {
  open: '核对已有表结构',
  intro: '选择要比较的已有表。待建表和视图不参加。按完整结构比较，可在批量配对异名字段时复用传输映射。',
  caution: '进入结构比较将清除本次传输预览和写入确认。同步结构需在新窗口另行预览和确认，返回后保留传输草稿。',
  source: '来源表', target: '目标表', mode: '传输方式', pairs: '传输中的已有表',
  search: '查找来源表或目标表', pick: '勾选显示的表', clear: '取消全部勾选', reset: '显示全部表',
  only: '仅保留显示的勾选', hidden: (n: number) => `筛选隐藏了 ${n} 对已勾选的表，请显示全部表或取消隐藏项。`,
  choose: (source: string, target: string) => `核对 ${source} → ${target}`,
  summary: (n: number, total: number) => `已勾选 ${n} / ${total} 对表`,
  empty: '没有符合条件的表。', missing: '未指定目标表', invalid: '请核对两端名称，不能将表与自身配对。',
  conflict: '所选清单包含重复来源或目标，请调整勾选。', editing: '请先保存或关闭字段编辑。',
  changed: '连接或传输表对已变化，请返回传输窗口重新核对。',
  start: '打开结构比较', cancel: '取消', back: '返回数据传输',
  returned: '已返回传输草稿。请核对字段、匹配键和筛选条件，重新预览后再传输。',
};

export const transferRenamesZh = {
  mode: '复用传输字段映射', hint: '只建议本次传输中明确配对的异名字段。两端各自独有且没有其他配对的列才可改名。',
  missing: '没有可复用的传输字段映射', acknowledge: '已核对改名涉及的传输匹配键，包括按默认主键写入的表',
  title: '结构同步后更新传输草稿',
  intro: '以下目标列已完成改名。勾选要更新的传输表，按新列名调整字段映射、匹配键和目标条件。保存的方案保持不变。',
  note: '保留来源条件、目标条件值和写入方式。未更新的表请手动核对。返回后需重新预览整批传输。',
  filter: '目标条件列（旧 → 新）', select: (table: string) => '更新 ' + table + ' 的传输配置',
  apply: '核对并更新传输草稿', keep: '保留原传输配置',
  stale: '连接或原传输清单已有变化，请返回后手动核对配置。',
  changed: (table: string) => table + ' 的字段或匹配键与改名结果不符，已保留整批传输配置。',
  updated: (count: number) => '已更新 ' + count + ' 张表的传输配置。请核对字段、匹配键和目标条件，重新预览整批传输。',
};
