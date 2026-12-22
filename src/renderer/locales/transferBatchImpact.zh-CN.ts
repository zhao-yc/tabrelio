import type { ImpactCounts } from '../transferBatchImpact';

export const transferImpactZh = {
  title: '预计写入影响', tables: '逐表核对', pairs: '来源表 → 目标表', action: '写入方式',
  total: (n: number, rows: ImpactCounts) => `共 ${n} 张表 · 新增 ${rows.inserted} 行 · 更新 ${rows.updated} 行 · 删除 ${rows.deleted} 行 · 跳过 ${rows.skipped} 行`,
  caution: (whole: number, empty: number) => [
    whole ? `${whole} 张表将替换全部目标记录，来源筛选不会限制删除范围。` : '',
    empty ? `${empty} 张表的替换来源为空，删除范围内不会写入新记录。` : '',
  ].join(''),
  search: '查找来源表或目标表', filter: '按写入影响筛选', order: '影响明细排序', reset: '显示全部表',
  filters: { any: '全部影响', whole: '整表替换', range: '条件替换', empty: '替换来源为空', deleted: '有删除',
    updated: '有更新', inserted: '有新增', skipped: '有跳过', filtered: '已筛选来源' },
  orders: { plan: '预览顺序', deletes: '删除行数从多到少', writes: '新增和更新行数从多到少' },
  modes: { structure: '仅建结构', data: '新建并写入', append: '追加', merge: '按键合并', 'update-existing': '仅更新',
    'skip-existing': '仅补入', whole: '整表替换', range: '条件替换' },
  counts: { inserted: '新增', updated: '更新', deleted: '删除', skipped: '跳过' },
  filtered: '已筛选来源', empty: '替换来源为空', none: '没有符合条件的表',
  showing: (n: number, total: number) => `显示 ${n} / ${total} 张表。筛选仅改变明细，合计和执行仍包含整批。`,
  hint: '跳过只统计参与键匹配但未写入的来源行。更新按计划匹配行数统计。视图不计入表数。',
};
