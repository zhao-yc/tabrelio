export const compareRenamesZh = {
  mode: '复用数据比较配对', hint: '按各表在数据比较中的异名字段填入。只有两侧各自独有的字段可以改名。缺列或配对冲突时跳过该表。',
  missing: '没有来自数据比较的异名配对', key: '匹配键', acknowledge: '已核对本次改名涉及的数据比较匹配键',
  title: '结构同步后更新数据比较', intro: '这些目标字段已完成改名。勾选要更新的表，核对通过后替换本次数据比较中的旧列名。保存的方案不会自动修改。',
  note: '字段顺序、匹配键、筛选值和数据同步操作保持不变。请重新比较数据后再决定是否同步。',
  table: '来源表 → 目标表', fields: '目标字段（旧 → 新）', filter: '目标筛选列（旧 → 新）',
  select: (table: string) => '更新 ' + table + ' 的数据比较', all: '全选', none: '全不选',
  summary: (count: number) => '已选 ' + count + ' 张表', apply: '核对并更新勾选表', checking: '正在核对两端字段…',
  keep: '保留原配对', stale: '连接或原比较清单已有变化，请返回后手动核对配对。',
  changed: (table: string) => table + ' 的字段与改名结果不符，已保留整批原配对。',
  updated: (count: number) => '已按结构同步结果更新 ' + count + ' 张表的配对，请重新比较数据。',
};
