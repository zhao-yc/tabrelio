import { describe, expect, it } from 'vitest';
import { captureDataCompareReport, collectDataCompareBatchReport } from '../../src/renderer/dataCompareReport';
import type { DataCompareMapping } from '../../src/shared/dataCompareMapping';
import { dataCompareBatchReportFormat, dataCompareBatchReportSchema, dataCompareReportSchema, dataCompareReportZh, encodeDataCompareReport,
  type DataCompareBatchReport } from '../../src/shared/dataCompareReport';
import type { SqliteDataCompareOutput } from '../../src/shared/sqliteDataCompare';
import { validateCommand } from '../../src/shared/validation';

const mapping: DataCompareMapping = [
  { source: 'code', target: 'ref', key: true }, { source: 'region', target: 'district', key: true },
  { source: 'data', target: 'value', key: false },
];
const output: SqliteDataCompareOutput = {
  snapshot: 'two-files', syncSnapshotId: '013ef0c0-5c4a-4b73-95aa-080b03a68b4e',
  columns: ['code', 'region', 'data'], keyColumns: ['code', 'region'], filterScope: 'either-side', sourceRows: 2, targetRows: 1, equal: 0,
  counts: { 'source-only': 1, 'target-only': 0, different: 1 },
  differences: [
    { kind: 'source-only', key: [{ type: 'integer', value: '9223372036854775807' }, '北京'], cells: [{ column: 2, source: null }] },
    { kind: 'different', key: [{ type: 'integer', value: '-9223372036854775808' }, '上海'],
      cells: [{ column: 2, source: { type: 'real', value: '-0' }, target: { type: 'binary', base64: 'AAH/' } }] },
  ],
};
const context = {
  engine: 'sqlite', source: { connection: '源', database: 'main', table: 'a' }, target: { connection: '目标', database: 'main', table: 'b' },
  scope: { mode: 'selected' },
} as const;

describe('表数据比较报告', () => {
  it('保存联合键、异名字段、原类型以及缺行与 NULL 的区别', () => {
    const report = captureDataCompareReport(output, mapping, output.differences, context);
    expect(validateCommand('dataCompare.report.save', { report })).toEqual({ report });
    const file = dataCompareReportSchema.parse(JSON.parse(encodeDataCompareReport(report)));
    expect(file.columns[2]).toEqual({ source: 'data', target: 'value' });
    expect(file.keyColumns).toEqual([{ source: 'code', target: 'ref' }, { source: 'region', target: 'district' }]);
    expect(file.differences).toEqual(output.differences);
    expect(file.differences[0].cells[0]).not.toHaveProperty('target');
    expect(file).not.toHaveProperty('syncSnapshotId');
  });

  it('数字负零从服务端比较结果导出后仍保留符号', () => {
    const report = captureDataCompareReport(output, mapping, [{ ...output.differences[1], cells: [{ column: 2, source: -0, target: 2 }] }],
      { ...context, engine: 'mysql-family' });
    const file = dataCompareReportSchema.parse(JSON.parse(encodeDataCompareReport(report)));
    expect(file.differences[0].cells[0]).toEqual({ column: 2, source: { type: 'real', value: '-0' }, target: 2 });
  });

  it('允许导出空筛选，拦截额外路径、连接秘密和错误列序号', () => {
    const report = captureDataCompareReport(output, mapping, [], { ...context, scope: { mode: 'filtered', key: 'missing', kind: 'all' } });
    expect(validateCommand('dataCompare.report.save', { report })).toEqual({ report });
    expect(() => validateCommand('dataCompare.report.save', { report, path: 'report.json' })).toThrow();
    expect(() => validateCommand('dataCompare.report.save', { report: { ...report, source: { ...report.source, password: 'example' } } })).toThrow();
    const invalid = { ...output.differences[0], cells: [{ column: 3, source: null }] };
    expect(() => validateCommand('dataCompare.report.save', { report: { ...report, differences: [invalid] } })).toThrow();
  });

  it('多表报告逐对计量并保留失败范围，超额时不截断数据或加入不完整的表对', () => {
    const report = captureDataCompareReport(output, mapping, output.differences, { ...context, scope: { mode: 'filtered', key: '', kind: 'all' } });
    const compared = { status: 'compared' as const, report };
    const failed = { status: 'failed' as const, source: { ...report.source, table: '第三张表' }, target: { ...report.target, table: '第四张表' } };
    const document: DataCompareBatchReport = { format: dataCompareBatchReportFormat, version: 1, comparisons: [compared, failed] };
    const size = new TextEncoder().encode(encodeDataCompareReport(document)).byteLength;
    const collected = collectDataCompareBatchReport(size);
    collected.append(compared);
    collected.append(failed);
    expect(validateCommand('dataCompare.report.save', { report: collected.document })).toEqual({ report: document });
    expect(() => collected.append(failed)).toThrow(dataCompareReportZh.batchBudget);
    expect(collected.document).toEqual(document);
    const partial = { ...compared, report: { ...report, differences: [report.differences[0]] } };
    expect(dataCompareBatchReportSchema.safeParse({ ...document, comparisons: [partial] }).success).toBe(false);
  });
});
