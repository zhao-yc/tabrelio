import { describe, expect, it } from 'vitest';
import { capturePostgresStructureReport, captureStructureCompareBatch, sqliteStructureReportRow } from '../../src/renderer/structureCompareReport';
import { extractStructureRows, filterStructureRows, indexStructureReport, initialStructureFilter, needsReview,
  structureDefinition } from '../../src/renderer/structureReportBrowser';
import { structureCompareReportFormat, type StructureCompareBatchReport, type StructureCompareReport } from '../../src/shared/structureCompareReport';
import { validateCommand } from '../../src/shared/validation';

const source = { connection: '左', database: '数据库', table: 'orders' };
const target = { connection: '右', database: '数据库', table: 'archive_orders' };
const pair = { object: 'table', source, target } as const;
const report: StructureCompareReport = {
  format: structureCompareReportFormat, version: 1, engine: 'sqlite', scope: 'table', source, target,
  differences: [
    sqliteStructureReportRow('columns', { name: 'label', source: 'TEXT', target: 'INT' }),
    sqliteStructureReportRow('indexes', { name: 'label', source: null }),
    sqliteStructureReportRow('checks', { name: 'greater', target: 'CHECK (value > 0)' }),
  ],
  columnOrder: { source: ['label', '无关列'], target: ['label'] },
};
function batch(engine: StructureCompareBatchReport['engine'], ...entries: StructureCompareBatchReport['comparisons']) {
  return indexStructureReport(captureStructureCompareBatch(engine, entries, entry => entry));
}

describe('浏览多对象结构差异', () => {
  it('相同名称按原序号区分，无明细的表对不产生虚构行，保留空报告', () => {
    const index = batch('sqlite', { ...pair, status: 'not-compared' }, { status: 'compared', report },
      { ...pair, status: 'failed' }, { ...pair, status: 'stale' }, { status: 'compared', report: { ...report, differences: [] } },
      { status: 'compared', report: { ...report, target: { ...target, table: 'other' } } });
    expect(index.detailPairs).toBe(3);
    expect(index.objects.map(item => item.entry.status)).toEqual(['not-compared', 'compared', 'failed', 'stale', 'compared', 'compared']);
    expect(index.categories).toEqual(['columns', 'indexes', 'checks']);
    const filter = { ...initialStructureFilter, name: ' LABel ', category: 'columns', definition: ' TeXT ' };
    const matches = filterStructureRows(index.rows, filter);
    expect(matches.map(item => [item.ordinal, item.pair, item.position])).toEqual([[0, 2, 1], [3, 6, 1]]);
    expect(filterStructureRows(index.rows, { ...filter, side: 'target' })).toHaveLength(0);
    expect(filterStructureRows(index.rows, { ...filter, side: 'target', definition: 'int', pair: '6' })).toEqual([matches[1]]);
    expect(filterStructureRows(index.rows, { ...initialStructureFilter, status: 'removed', name: 'ARCHIVE' })).toEqual([index.rows[2]]);
    expect(structureDefinition(index.rows[1], 'source')).toBeNull();
    expect(structureDefinition(index.rows[1], 'target')).toBeUndefined();
    const extract = extractStructureRows(index, matches, 'filtered');
    expect(extract).toMatchObject({ pairCount: 6, detailPairs: 3, objects: [{ position: 2, total: 3 }, { position: 6, total: 3 }] });
    expect(JSON.stringify(extract)).not.toMatch(/无关列|greater|LABel/);
    expect(() => validateCommand('structureCompare.report.save', { report: extract })).not.toThrow();
    expect(() => extractStructureRows(index, [], 'filtered')).toThrow();
    expect(() => extractStructureRows(index, [matches[1], matches[0]], 'selected')).toThrow();
    expect(() => extractStructureRows(index, [{ ...matches[0] }], 'selected')).toThrow();
  });

  it('仅勾选视图备注时区分空文本与 NULL，不夹带查询、选项、内部标识或同步依据', () => {
    const view = capturePostgresStructureReport({ ...source, connectionId: 'a' }, { ...target, connectionId: 'b' }, [], {
      stamp: '内部戳', source: { definition: 'SELECT 1', columns: [], options: ['security_barrier=true'], comment: null },
      target: { definition: 'SELECT 2', columns: [], options: [], comment: '' },
      differences: [{ action: 'definition', blocked: '仅供查看' }, { action: 'options' }, { action: 'comment' }],
    });
    const index = batch('postgresql', { status: 'compared', report: view });
    expect(filterStructureRows(index.rows, { ...initialStructureFilter, definition: 'select 2' })).toEqual([index.rows[0]]);
    expect(filterStructureRows(index.rows, { ...initialStructureFilter, definition: 'barrier' })).toEqual([index.rows[1]]);
    expect(filterStructureRows(index.rows, { ...initialStructureFilter, status: 'attention' })).toEqual([index.rows[0]]);
    const extract = extractStructureRows(index, [index.rows[2]], 'selected');
    expect(extract.objects[0].differences).toMatchObject([{ position: 3, source: { definition: null }, target: { definition: '' } }]);
    expect(JSON.stringify(extract)).not.toMatch(/SELECT|security_barrier|内部戳|connectionId/);
    expect(() => validateCommand('structureCompare.report.save', { report: extract })).not.toThrow();
    expect(() => validateCommand('structureCompare.report.save', { report: { ...extract, engine: 'sqlite' } })).toThrow();
  });

  it('摘要只显示统计，不完整的可比范围在选摘里保留提示，忽略片段不出现在文件中', () => {
    const counts = { added: 1, removed: 0, changed: 0, same: 2, unknown: 0 };
    const index = batch('mysql-family', { ...pair, status: 'summary', counts, reason: 'detail-budget' },
      { ...pair, status: 'summary', counts: { ...counts, added: 0 }, reason: 'same' },
      { status: 'compared', report: { ...report, engine: 'mysql-family', coverage: { comparable: false, same: 2, ignored: [],
        ignoredFragments: [{ side: 'target', category: 'unclassified', definition: '未比较语句' }] } } });
    expect(index.detailPairs).toBe(1);
    expect(index.rows).toHaveLength(3);
    expect(index.rows.every(needsReview)).toBe(true);
    const extract = extractStructureRows(index, index.rows, 'selected');
    expect(extract.objects[0]).toMatchObject({ incomplete: true, position: 3 });
    expect(JSON.stringify(extract)).not.toContain('未比较语句');
    expect(() => validateCommand('structureCompare.report.save', { report: extract })).not.toThrow();
    const reasons = batch('mysql-family', { status: 'compared', report: { ...report, engine: 'mysql-family', differences: [
      { ...report.differences[0], reasons: ['存在限制'] }, { category: 'columns', name: 'field', status: 'unknown' }, report.differences[1],
    ] } });
    expect(reasons.rows.map(needsReview)).toEqual([true, true, false]);
  });

  it('保存入口拒绝越界、重排、重复及混入的执行参数', () => {
    const index = batch('sqlite', { status: 'compared', report }, { status: 'compared', report });
    const extract = extractStructureRows(index, index.rows, 'selected');
    const [a, b] = extract.objects, [first, second] = a.differences;
    for (const patch of [{ objects: [] }, { objects: [b, a] }, { objects: [b, b] }, { detailPairs: 1 }, { pairCount: 1 },
      { detailPairs: 3 }, { mode: 'all' }, { token: '不得写入' }, { objects: [{ ...a, total: 2 }] },
      { objects: [{ ...a, differences: [first, first] }] }, { objects: [{ ...a, differences: [second, first] }] },
      { objects: [{ ...a, differences: [{ ...first, position: 0 }] }] }, { objects: [{ ...a, position: 3 }] },
      { objects: [{ ...a, differences: [{ ...first, sql: '同步语句' }] }] }, { objects: [{ ...a, object: 'view' }] }]) {
      expect(() => validateCommand('structureCompare.report.save', { report: { ...extract, ...patch } })).toThrow();
    }
  });
});
