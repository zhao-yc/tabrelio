import { expect, it } from 'vitest';
import { structureCompareBatchReportSchema, structureCompareExtractSchema, structureCompareReportFormat,
  type StructureCompareBatchReport, type StructureCompareReport } from '../../src/shared/structureCompareReport';
import { captureStructureCompareBatch, sqliteStructureReportRow } from '../../src/renderer/structureCompareReport';
import { extractStructureRows, indexStructureReport } from '../../src/renderer/structureReportBrowser';
import { selectedStructureFile, structureFilePairs, type PairDirectory } from '../../src/renderer/structureFilePairs';
import { structureFileZh } from '../../src/renderer/locales/structureReportBrowser.zh-CN';

const left = { connection: '来源', database: 'main', table: 'A.订单' };
const right = { connection: '归档', database: 'main', table: '订单 副本' };
const directory: PairDirectory = {
  engine: 'sqlite', source: { ...left, connectionId: 'source', tables: [left.table, 'b'] },
  target: { ...right, connectionId: 'target', tables: [right.table, 'c'] },
};
const table: StructureCompareReport = {
  format: structureCompareReportFormat, version: 1, engine: 'sqlite', scope: 'table', source: left, target: right,
  differences: [sqliteStructureReportRow('columns', { name: 'code', source: 'TEXT' })],
};
const another = { ...table, source: { ...left, table: 'b' }, target: { ...right, table: 'c' } };
function batch(...reports: StructureCompareReport[]) {
  return structureCompareBatchReportSchema.parse(captureStructureCompareBatch(reports[0].engine as StructureCompareBatchReport['engine'],
    reports, report => ({ status: 'compared', report })));
}

it('完整报告和非连续选摘按两端名称找回异名表，保留选摘序号，清单中不带文件定义', () => {
  const full = batch(table, another);
  const index = indexStructureReport(full);
  const extract = structureCompareExtractSchema.parse(extractStructureRows(index, index.rows, 'selected'));
  for (const report of [full, extract]) {
    expect(structureFilePairs(report, directory).map(row => [row.position, row.reason, row.pair])).toEqual([
      [1, undefined, { source: left.table, target: right.table }], [2, undefined, { source: 'b', target: 'c' }],
    ]);
    const saved = selectedStructureFile({ name: '选择.json', report }, new Set([2]));
    const rows = structureFilePairs(saved.report, directory);
    expect(rows).toHaveLength(1);
    expect(rows[0].position).toBe(report === full ? 1 : 2);
    expect(rows[0].pair).toEqual({ source: 'b', target: 'c' });
    expect(structureFilePairs(report, directory)).toHaveLength(2);
  }
});

it('类型、连接方向、库名和大小写必须一致，拒绝同库同对象及非多表范围', () => {
  expect(() => structureFilePairs(batch(table), { ...directory, engine: 'mysql-family' })).toThrow(structureFileZh.engine);
  const invalid = batch({ ...table, source: right, target: left }, { ...table, source: { ...left, connection: '' } },
    { ...table, target: { ...right, database: 'Main' } }, { ...table, source: { ...left, table: 'a.订单' } },
    { ...table, target: { ...right, table: '订单' } }, { ...table, scope: 'columns' });
  expect(structureFilePairs(invalid, directory).map(row => row.reason)).toEqual(['route', 'route', 'route', 'source', 'target', 'unsupported']);
  expect(structureFilePairs(batch({ ...table, target: left }), { ...directory, target: directory.source })[0].reason).toBe('self');
});

it('重复占用任一端的配对全部禁用，其他库的同名对象不影响本次配对', () => {
  const conflict = batch(table, { ...table, target: another.target }, another);
  expect(structureFilePairs(conflict, directory).map(row => row.reason)).toEqual(['duplicate', 'duplicate', 'duplicate']);
  const mixed = batch(table, { ...table, source: { ...left, database: 'other' } });
  expect(structureFilePairs(mixed, directory).map(row => row.reason)).toEqual([undefined, 'route']);
});

it('PostgreSQL 保留限定名和对象种类，旧读取失败只提供配对，缺少目标视图时不推断新建', () => {
  const source = { ...left, table: '"sales"."orders"' }, target = { ...right, table: '"archive"."orders"' };
  const report = captureStructureCompareBatch('postgresql', [0], () => ({ status: 'failed', source, target, object: 'view' }));
  const current: PairDirectory = { engine: 'postgresql', source: { ...directory.source, views: [source.table] },
    target: { ...directory.target, tables: [target.table], views: ['"public"."orders"'] } };
  expect(structureFilePairs(report, current)[0].reason).toBe('target');
  const restored = structureFilePairs(report, { ...current, target: { ...current.target, views: [target.table] } });
  expect(restored[0]).toMatchObject({ view: true, reason: undefined, pair: { source: source.table, target: target.table } });
});
