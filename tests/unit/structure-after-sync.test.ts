import { expect, it } from 'vitest';
import { compareAfterSync, currentRecheckDocument, selectableRecheckRows } from '../../src/renderer/structureAfterSync';
import { extractStructureRows } from '../../src/renderer/structureReportBrowser';
import { captureStructureCompareBatch, sqliteStructureReportRow } from '../../src/renderer/structureCompareReport';
import { structureCompareReportFormat, type StructureCompareBatchReport, type StructureCompareReport } from '../../src/shared/structureCompareReport';

type Entry = StructureCompareBatchReport['comparisons'][number];
const source = { connection: '来源', database: 'main', table: 'orders' };
const target = { connection: '目标', database: 'main', table: 'orders' };
const pair = { source, target, object: 'table' } as const;
const counts = { same: 3, added: 0, removed: 0, changed: 0, unknown: 0 };
const col = sqliteStructureReportRow('columns', { name: 'cost', source: 'INTEGER' });
const ix = sqliteStructureReportRow('indexes', { name: 'cost', target: 'CREATE INDEX ...' });
function compared(changes: Partial<StructureCompareReport> = {}): Entry {
  return { status: 'compared', report: { format: structureCompareReportFormat, version: 1, engine: 'sqlite',
    scope: 'table', source, target, differences: [col], ...changes } };
}
const batch = (...entries: Entry[]) => captureStructureCompareBatch('sqlite', entries, entry => entry);

it('只绑定从当前窗口重新投影的报告，任一对象换序、定义变化、失效或超限都降为只读', () => {
  const second = compared({ target: { ...target, table: 'other' } });
  const saved = batch(compared(), second);
  const latest = structuredClone(saved);
  expect(currentRecheckDocument(saved, () => latest)).toBe(latest);
  for (const different of [
    batch(compared()), batch(second, compared()), batch(compared(), { ...pair, status: 'stale' }),
    batch(compared({ differences: [{ ...col, source: { definition: 'TEXT' } }] }), second),
    batch(compared({ differences: [{ ...col, blocked: '受限' }] }), second),
    batch(compared({ target: { ...target, database: '新库' } }), second),
    { ...latest, engine: 'postgresql' as const },
  ]) expect(currentRecheckDocument(saved, () => different)).toBeUndefined();
  expect(currentRecheckDocument(saved, () => { throw Error('超过上限'); })).toBeUndefined();
});

it('只勾选可靠且仍存在的差异，按当前报告顺序跨对象导出，排除同名歧义和历史定义', () => {
  const second = { target: { ...target, table: 'orders_2' } };
  const gone = { ...col, name: '上次独有' }, added = { ...col, name: '本次独有' };
  const previous = batch(compared({ differences: [gone, ix, col] }), compared(second));
  const current = batch(compared({ ...second, differences: [added, col] }),
    compared({ differences: [{ ...col, source: { definition: 'TEXT' } }, ix, ix] }));
  const result = compareAfterSync(previous, current);
  const selection = selectableRecheckRows(result.rows);
  expect(selection.map(row => row.state)).toEqual(['fresh', 'remaining', 'changed']);
  expect(selection.map(row => row.after.ordinal)).toEqual([0, 1, 2]);
  const exportData = extractStructureRows(result.current, selection.map(row => row.after), 'selected');
  expect(exportData.objects.map(object => object.target.table)).toEqual(['orders_2', 'orders']);
  expect(exportData.objects[1].differences).toEqual([{ ...col, source: { definition: 'TEXT' }, position: 1 }]);
  expect(JSON.stringify(exportData)).not.toMatch(/上次独有|CREATE INDEX/);
});

it('按双端和类别对照重排后的同名差异，保留新旧定义', () => {
  const other = { target: { ...target, table: 'Orders' } };
  const old = batch(compared({ differences: [ix, col] }), compared(other));
  const current = batch(compared({ ...other, differences: [col, ix] }), compared({ differences: [{ ...col, target: { definition: null }, status: 'changed' }] }));
  const result = compareAfterSync(old, current);
  expect(result.counts).toEqual({ gone: 1, fresh: 1, remaining: 1, changed: 1, uncertain: 0 });
  expect(result.rows.map(row => [row.state, row.before?.pair, row.after?.pair])).toEqual([
    ['gone', 1, undefined], ['changed', 1, 2], ['remaining', 2, 1], ['fresh', undefined, 1],
  ]);
  expect(result.rows[1].before?.row.target).toBeUndefined();
  expect(result.rows[1].after?.row.target?.definition).toBeNull();
});

it('完整相同摘要可复核，失败、过期、超限或不完整报告不可据此认定差异消失', () => {
  const mysql = (...entries: Entry[]) => captureStructureCompareBatch('mysql-family', entries, entry => entry);
  const previous = mysql(compared({ engine: 'mysql-family', target: { ...target, version: '8.4' } }));
  const same = { status: 'summary', reason: 'same', ...pair, counts } as const;
  expect(compareAfterSync(previous, mysql(same)).counts.gone).toBe(1);
  expect(compareAfterSync(mysql(same), previous).counts.fresh).toBe(1);
  const incomplete: Entry[] = [{ ...pair, status: 'failed' }, { ...pair, status: 'stale' }, { ...pair, status: 'not-compared' },
    { ...same, reason: 'detail-budget' }, { ...same, counts: { ...counts, unknown: 1 } },
    compared({ engine: 'mysql-family', differences: [], coverage: { comparable: false, same: 0, ignored: [], ignoredFragments: [] } }),
    compared({ engine: 'mysql-family', differences: [], coverage: { comparable: true, same: 0, ignored: [],
      ignoredFragments: [{ category: 'columns', side: 'target', definition: '不可读' }] } })];
  for (const entry of incomplete) {
    expect(compareAfterSync(previous, mysql(entry))).toMatchObject({ incomplete: 1, counts: { uncertain: 1, gone: 0 } });
    expect(compareAfterSync(mysql(entry), previous).counts.fresh).toBe(0);
    expect(compareAfterSync(mysql(entry), mysql(same)).incomplete).toBe(1);
  }
});

it('MySQL 保留的两侧表尾选项不影响已比较字段的对照，无法确认的报告仍然阻断', () => {
  const mysql = (differences: StructureCompareReport['differences'], comparable = true) => {
    const entry = compared({ engine: 'mysql-family', differences, coverage: { same: 1, ignored: [], comparable,
      ignoredFragments: [{ side: 'source', category: 'tableOptions', definition: 'ENGINE=InnoDB' },
        { side: 'target', category: 'tableOptions', definition: 'ENGINE=InnoDB' }] } });
    return captureStructureCompareBatch('mysql-family', [entry], item => item);
  };
  expect(compareAfterSync(mysql([col, ix]), mysql([ix]))).toMatchObject({ incomplete: 0, counts: { gone: 1, remaining: 1 } });
  expect(compareAfterSync(mysql([col]), mysql([], false))).toMatchObject({ incomplete: 1, counts: { uncertain: 1, gone: 0 } });
});

it('更换目标、数据库、对象类型、比较工具或出现重复配对时拒绝关联', () => {
  const previous = batch(compared());
  for (const after of [batch(compared({ target: { ...target, table: 'history' } })),
    batch(compared({ source: { ...source, database: 'other' } })), batch(compared({ scope: 'view' })),
    { ...previous, engine: 'postgresql' as const }, batch(compared(), compared())]) {
    const result = compareAfterSync(previous, after);
    expect(result.incomplete).toBeGreaterThan(0);
    expect(result.rows.every(row => row.state === 'uncertain')).toBe(true);
    expect(result.rows).toHaveLength(after.comparisons.length + 1);
  }
});

it('同一对象内重复的约束名与无法判定的项目保留记录，不能按位置推断', () => {
  const unknown = sqliteStructureReportRow('checks', { name: '条件' });
  const before = batch(compared({ differences: [ix, ix, unknown] }));
  const result = compareAfterSync(before, batch(compared({ differences: [ix] })));
  expect(result.counts.uncertain).toBe(4);
  expect(result.rows.map(row => [row.before?.position, row.after?.position])).toEqual([
    [1, undefined], [2, undefined], [undefined, 1], [3, undefined],
  ]);
});

it('视图注释变化与定义变化独立，空文本与 NULL 分开', () => {
  function view(comment: string | null, definition = 'SELECT 1') {
    const table = { comment, definition, options: [], columns: [] };
    const entry = compared({ engine: 'postgresql', scope: 'view', viewDefinitions: { source: table, target: table },
      differences: ['comment', 'definition', 'options'].map(name => ({ category: 'view', name, status: 'changed' })) });
    return captureStructureCompareBatch('postgresql', [entry], item => item);
  }
  expect(compareAfterSync(view(null), view('')).rows.map(r => r.state)).toEqual(['changed', 'remaining', 'remaining']);
  expect(compareAfterSync(view(null), view(null, 'SELECT 2')).rows.map(r => r.state)).toEqual(['remaining', 'changed', 'remaining']);
});

it('列位置、阻断原因与触发器上下文变动都保留在差异中', () => {
  const context = { event: 'INSERT', timing: 'AFTER', order: 1, definer: 'root', sqlMode: '', charset: '', collation: '', databaseCollation: '' };
  const first = { ...col, source: { definition: 'INTEGER', ordinal: 1 } };
  const trigger = { ...col, category: 'triggers', target: { definition: 'BEGIN END', triggerContext: context } };
  const result = compareAfterSync(batch(compared({ differences: [first, trigger, ix] })), batch(compared({ differences: [
    { ...first, source: { ...first.source, ordinal: 2 } }, { ...trigger, target: { ...trigger.target, triggerContext: { ...context, order: 2 } } },
    { ...ix, blocked: '仅查看' },
  ] })));
  expect(result.counts.changed).toBe(3);
});
