import { expect, it } from 'vitest';
import { CrossEngineStructureReports } from '../../src/main/crossEngineStructureReports';
import { crossEngineStructureReportFormat, crossEngineStructureReportInputSchema, crossEngineStructureReportZh as text,
  type CrossEngineStructureReport } from '../../src/shared/crossEngineStructureReport';
import type { CrossEngineStructureComparison } from '../../src/shared/crossEngineStructureCompare';

const route = { source: { connection: '业务库', database: 'origin', dialect: 'mariadb' },
  target: { connection: '归档库', database: 'archive', dialect: 'postgresql' } } as const;
const comparison: CrossEngineStructureComparison = { tables: [
  { source: 'orders', target: 'public.invoices', sourceComment: '订单', targetComment: '发票',
    columns: [{ changes: [] }, { expectedName: 'status', changes: ['unsupported-default'], note: '需要手工迁移' }],
    keys: [{ kind: 'primary', status: 'same' }, { kind: 'index', status: 'manual', syncUnavailable: 'definition' }],
    checks: [{ status: 'source-only' }], foreignKeys: [{ status: 'manual', reason: 'parent' }],
    plan: { stamp: 'private-stamp', confirmation: 'private-target', tableSql: 'private-sql', mysql: false, fields: [] } },
  { source: 'clients', target: 'public.clients', sourceComment: '', targetComment: '', columns: [], keys: [],
    creation: { notes: ['保留补建提示'] } },
  { source: 'history', target: 'public.history', sourceComment: '', targetComment: '', columns: [], keys: [] },
] };

it('按原比较的方向和顺序导出手工差异、缺失表及无差异表', () => {
  const reports = new CrossEngineStructureReports(), document = {};
  const snapshotId = reports.capture(document, 1, route, comparison);
  const output = reports.encode(document, 1, { snapshotId });
  const report: CrossEngineStructureReport = JSON.parse(output.json);
  expect(output.tableCount).toBe(3);
  expect(report).toMatchObject({ ...route, format: crossEngineStructureReportFormat, version: 1,
    tables: [
      { source: 'orders', target: 'public.invoices', sourceComment: '订单', targetComment: '发票',
        columns: [comparison.tables[0].columns[1]], keys: [comparison.tables[0].keys[1]],
        checks: [{ status: 'source-only' }], foreignKeys: [{ status: 'manual', reason: 'parent' }] },
      { target: 'public.clients', creation: { notes: ['保留补建提示'] } },
      { target: 'public.history', columns: [], keys: [], foreignKeys: [], checks: [] },
    ] });
  expect(output.json).not.toContain('private-');
  expect(report.tables[0]).not.toHaveProperty('plan');
  const single = reports.encode(document, 1, { snapshotId, tableIndex: 1 });
  expect(single.tableCount).toBe(1);
  expect(JSON.parse(single.json)).toEqual({ ...report, tables: [report.tables[1]] });
});

it('拒绝跨文档、连接修订变化、旧比较、越界表和附带报告内容的请求', () => {
  const reports = new CrossEngineStructureReports(), document = {};
  const snapshotId = reports.capture(document, 1, route, comparison);
  expect(() => reports.encode({}, 1, { snapshotId })).toThrow(text.expired);
  expect(() => reports.encode(document, 2, { snapshotId })).toThrow(text.expired);
  expect(() => reports.encode(document, 1, { snapshotId, tableIndex: 3 })).toThrow(text.tableMissing);
  reports.capture(document, 1, { source: route.target, target: route.source }, comparison);
  expect(() => reports.encode(document, 1, { snapshotId })).toThrow(text.expired);
  expect(crossEngineStructureReportInputSchema.safeParse({ snapshotId, report: comparison }).success).toBe(false);
});
