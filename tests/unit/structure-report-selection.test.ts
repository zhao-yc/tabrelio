import { expect, it, vi } from 'vitest';
import { captureStructureCompareBatch, sqliteStructureReportRow } from '../../src/renderer/structureCompareReport';
import { extractStructureRows, indexStructureReport } from '../../src/renderer/structureReportBrowser';
import { bindStructureSelection } from '../../src/renderer/structureReportSelection';
import { structureBrowserZh as text } from '../../src/renderer/locales/structureReportBrowser.zh-CN';
import { structureCompareReportFormat, type StructureCompareReport } from '../../src/shared/structureCompareReport';

function fixture() {
  const report = (table: string): StructureCompareReport => ({
    format: structureCompareReportFormat, version: 1, engine: 'sqlite', scope: 'table',
    source: { connection: '来源', database: 'main', table }, target: { connection: '目标', database: 'main', table },
    differences: [
      sqliteStructureReportRow('checks', { name: '同名', source: 'value > 0' }),
      sqliteStructureReportRow('checks', { name: '同名', source: 'value < 100' }),
      sqliteStructureReportRow('columns', { name: '旧列', target: '旧列 TEXT' }),
    ],
  });
  const document = captureStructureCompareBatch('sqlite', ['甲', '乙'], table => ({ status: 'compared', report: report(table) }));
  const update = vi.fn(() => undefined);
  const sync = bindStructureSelection(document, i => [
    { key: '内部甲', selected: i === 0, removal: false },
    { key: '内部乙', selected: false, removal: false },
    i === 1 ? text.paired : { key: '内部丙', selected: false, removal: true },
  ], update);
  const index = indexStructureReport(document);
  return { index, rows: index.rows, sync, update };
}

it('只提交发生变化的原始内部键，重复显示名不串选，报告和选摘均不携带内部键', () => {
  const { index, rows, sync, update } = fixture();
  expect(rows.map(sync.state)).toEqual(['selected', 'available', 'removal', 'available', 'available', 'blocked']);
  const selected = [rows[0], rows[1], rows[3]];
  expect(sync.change(selected, true, false)).toBeUndefined();
  expect(update).toHaveBeenCalledWith([{ index: 0, keys: ['内部乙'] }, { index: 1, keys: ['内部甲'] }], true);
  expect(sync.change(selected, false, false)).toBeUndefined();
  expect(update).toHaveBeenLastCalledWith([{ index: 0, keys: ['内部甲'] }], false);
  expect(JSON.stringify([index.document, extractStructureRows(index, rows, 'selected')])).not.toContain('内部');
});

it('拒绝无改动、跨快照、乱序、重复以及位置与原条目不符的选择', () => {
  const { rows, sync, update } = fixture();
  for (const invalid of [[rows[1], rows[1]], [rows[3], rows[0]], [rows[1], fixture().rows[3]],
    [{ ...rows[1], position: 1 }], [{ ...rows[1], pair: 2 }]]) {
    expect(sync.change(invalid, true, true)).toBe(text.staleSelection);
  }
  expect(sync.change([rows[0]], true, true)).toBe(text.noChange);
  expect(sync.change([rows[1]], false, false)).toBe(text.noChange);
  expect(update).not.toHaveBeenCalled();
});

it('存在配对冲突、明细缺失或删除未经确认时不接纳前面任何表的选择', () => {
  const { index, rows, sync, update } = fixture();
  expect(sync.change([rows[1], rows[5]], true, true)).toBe(text.paired);
  expect(sync.change([rows[1], rows[2]], true, false)).toBe(text.removalRequired);
  const mismatch = bindStructureSelection(index.document, () => [], update);
  expect(mismatch.change([rows[1]], true, true)).toBe(text.staleSelection);
  expect(update).not.toHaveBeenCalled();
  expect(sync.change([rows[1], rows[2]], true, true)).toBeUndefined();
  expect(update).toHaveBeenCalledWith([{ index: 0, keys: ['内部乙', '内部丙'] }], true);
});
