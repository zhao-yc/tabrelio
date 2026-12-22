import { expect, it } from 'vitest';
import { structureCompareBatchReportSchema, structureCompareExtractSchema, structureCompareReportFormat,
  type StructureCompareBatchReport, type StructureCompareReport } from '../../src/shared/structureCompareReport';
import { captureStructureCompareBatch, capturePostgresStructureReport, sqliteStructureReportRow } from '../../src/renderer/structureCompareReport';
import { extractStructureRows, indexStructureReport } from '../../src/renderer/structureReportBrowser';
import { reviewStructureFile } from '../../src/renderer/structureFileReview';
import { bindStructureSelection } from '../../src/renderer/structureReportSelection';

const source = { connection: '进货端', database: 'main', table: 'orders' };
const target = { connection: '汇总端', database: 'main', table: 'archive_orders' };
const added = sqliteStructureReportRow('columns', { name: 'code', source: 'TEXT' });
const removed = sqliteStructureReportRow('columns', { name: 'old', target: 'INT' });
const report: StructureCompareReport = {
  format: structureCompareReportFormat, version: 1, engine: 'sqlite', scope: 'table', source, target,
  differences: [added, removed],
};
const second = { ...report, source: { ...source, table: 'notes' }, target: { ...target, table: 'notes_copy' } };
function index(...items: StructureCompareReport[]) {
  return indexStructureReport(captureStructureCompareBatch(items[0].engine as StructureCompareBatchReport['engine'],
    items, report => ({ status: 'compared', report })));
}
const batch = index(report, second);
const file = structureCompareExtractSchema.parse(extractStructureRows(batch, batch.rows, 'selected'));
const extract = structureCompareExtractSchema.parse(extractStructureRows(batch, [batch.rows[0]], 'filtered'));
const full = structureCompareBatchReportSchema.parse(batch.document);

it.each([['完整报告', full], ['选摘', file]] as const)('%s 重新配对时按两端身份和类别匹配，忽略文件序号和对象属性顺序', (_, saved) => {
  const current = index(second, { ...report, differences: [removed, added] });
  const review = reviewStructureFile(saved, current);
  expect(review.rows.map(row => row.state)).toEqual(Array(4).fill('remaining'));
  expect(review.rows.map(row => row.current?.ordinal)).toEqual([3, 2, 0, 1]);
  const chosen = review.rows[0];
  expect(chosen.current).toBe(current.rows[3]);
  const sync = bindStructureSelection(current.document, (_, value) =>
    value.differences.map(row => ({ key: row.name, selected: false, removal: row.status === 'removed' })), () => undefined);
  expect(sync.state(chosen.current!)).toBe('available');
  expect(sync.change([review.rows[1].current!], true, false)).toContain('删除');
  expect(sync.state(batch.rows[0])).toBe('blocked');
});

it('只把完整报告范围内的新项目列为新出现。选摘未包含的字段不能推断为新增', () => {
  const current = index({ ...report, differences: [{ ...added, source: { definition: 'TEXT NOT NULL' } },
    { ...added, name: 'audit' }] }, second);
  expect(reviewStructureFile(full, current).rows.map(row => row.state)).toEqual(['changed', 'gone', 'remaining', 'remaining', 'fresh']);
  expect(reviewStructureFile(extract, current).rows.map(row => row.state)).toEqual(['changed']);
  expect(reviewStructureFile(file, current).rows.map(row => row.state)).toEqual(['changed', 'gone', 'remaining', 'remaining']);
  expect(reviewStructureFile(extract, index({ ...report, differences: [{ ...added, target: { definition: null } }] })).rows[0].state).toBe('changed');
  expect(reviewStructureFile(extract, index({ ...report, differences: [{ ...added, blocked: '限制变化' }] })).rows[0].state).toBe('changed');
});

it('连接名、方向、数据库、版本、大小写、重复配对、同名项目、未知状态和读取失败均不能补选', () => {
  for (const other of [
    { ...report, source: target, target: source }, { ...report, source: { ...source, connection: '新连接' } },
    { ...report, target: { ...target, database: 'store' } }, { ...report, source: { ...source, version: '另一个版本' } },
    { ...report, source: { ...source, table: 'Orders' } }, { ...report, differences: [added, added] },
    { ...report, differences: [{ ...added, status: 'unknown' as const }] },
  ]) expect(reviewStructureFile(extract, index(other)).rows[0].state).toBe('uncertain');
  expect(reviewStructureFile(extract, index(report, report)).rows[0].state).toBe('uncertain');
  const failed = indexStructureReport({ ...full, comparisons: [{ object: 'table', source, target, status: 'failed' }] });
  expect(reviewStructureFile(extract, failed)).toMatchObject({ incomplete: 1, rows: [{ state: 'uncertain' }] });
  const duplicate = { ...file, objects: [file.objects[0], { ...file.objects[0], position: 2 }] };
  expect(reviewStructureFile(duplicate, batch).rows.every(row => row.state === 'uncertain')).toBe(true);
  const repeats = { ...extract, objects: [{ ...extract.objects[0], differences: [
    extract.objects[0].differences[0], { ...extract.objects[0].differences[0], position: 2 },
  ] }] };
  expect(reviewStructureFile(repeats, batch).rows.every(row => row.state === 'uncertain')).toBe(true);
  expect(() => reviewStructureFile({ ...file, engine: 'postgresql' }, batch)).toThrow('数据库类型');
});

it('从源端覆盖范围无法确定的 MySQL 选摘及字段位置变化中拒绝补选', () => {
  const mysql = { ...report, engine: 'mysql-family' as const,
    differences: [{ ...added, source: { definition: 'code INT', ordinal: 2 } }] };
  const current = index(mysql);
  const saved = extractStructureRows(current, current.rows, 'selected');
  const limited = { ...saved, objects: [{ ...saved.objects[0], incomplete: true as const }] };
  expect(reviewStructureFile(limited, current).rows[0].state).toBe('uncertain');
  expect(reviewStructureFile(saved, index({ ...mysql, coverage: { comparable: false, same: 0, ignored: [], ignoredFragments: [] } }))
    .rows[0].state).toBe('uncertain');
  const moved = index({ ...mysql, differences: [{ ...added, source: { definition: 'code INT', ordinal: 3 } }] });
  expect(reviewStructureFile(saved, moved).rows[0].state).toBe('changed');
});

it('PostgreSQL 视图备注区分 NULL 与空字符串，选摘不足以复核输出列，完整报告可核对', () => {
  const view = capturePostgresStructureReport({ ...source, connectionId: 'a' }, { ...target, connectionId: 'b' },
    [{ id: 'a', name: source.connection }, { id: 'b', name: target.connection }], {
      stamp: '不导出的比较戳', source: { definition: 'SELECT 1', columns: [], options: [], comment: null },
      target: { definition: 'SELECT 2', columns: [], options: [], comment: '' },
      differences: [{ action: 'definition' }, { action: 'comment' }],
    });
  const current = index(view);
  const saved = structureCompareExtractSchema.parse(extractStructureRows(current, current.rows, 'selected'));
  expect(reviewStructureFile(saved, current).rows.map(row => row.state)).toEqual(['uncertain', 'remaining']);
  const parsed = structureCompareBatchReportSchema.parse(current.document);
  expect(reviewStructureFile(parsed, current).rows.map(row => row.state)).toEqual(['remaining', 'remaining']);
  view.viewDefinitions!.target!.comment = null;
  expect(reviewStructureFile(saved, current).rows[1].state).toBe('changed');
  view.viewDefinitions!.source.columns.push({ name: 'x', type: 'text' });
  expect(reviewStructureFile(parsed, current).rows[0].state).toBe('changed');
});
