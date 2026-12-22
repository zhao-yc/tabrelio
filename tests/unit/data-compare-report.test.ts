import { describe, expect, it } from 'vitest';
import { captureDataCompareReport, collectDataCompareBatchReport } from '../../src/renderer/dataCompareReport';
import { planSingleCompareFieldSelection } from '../../src/renderer/components/DataCompareResultControls';
import { createDataCompareDifferenceMatcher, type DataCompareDifferenceFilter, type DataCompareResultRow } from '../../src/shared/dataCompareDifferenceFilter';
import { displaySqliteCompareValue } from '../../src/shared/dataCompareValues';
import type { SqliteValue } from '../../src/engine/sqlite/protocol';
import type { DataCompareMapping } from '../../src/shared/dataCompareMapping';
import { dataCompareBatchReportFormat, dataCompareBatchReportSchema, dataCompareReportSchema, dataCompareReportZh, encodeDataCompareReport,
  type DataCompareBatchReport } from '../../src/shared/dataCompareReport';
import type { SqliteDataCompareOutput } from '../../src/shared/sqliteDataCompare';
import { validateCommand } from '../../src/shared/validation';
import type { TransferReviewScope } from '../../src/shared/transferCompareScope';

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

  it('导出筛选字段和左右值范围，多表完整报告拒绝以局部筛选冒充全量', () => {
    const scope = { mode: 'filtered', kind: 'different', key: '上海', changedColumn: 2,
      valueSearch: { mode: 'contains', side: 'target', column: 2, query: 'AAH/' } } as const;
    const report = captureDataCompareReport(output, mapping, [output.differences[1]], { ...context, scope });
    expect(dataCompareReportSchema.parse(JSON.parse(encodeDataCompareReport(report))).scope).toEqual(scope);
    expect(dataCompareReportSchema.safeParse({ ...report, scope: { ...scope, valueSearch: { ...scope.valueSearch, column: 3 } } }).success).toBe(false);
    expect(dataCompareBatchReportSchema.safeParse({
      format: dataCompareBatchReportFormat, version: 1,
      comparisons: [{ status: 'compared', report: { ...report, differences: output.differences } }],
    }).success).toBe(false);
  });

  it('跨引擎报告保存两种原生筛选和 SQLite 方向，拒绝错误的范围语义', () => {
    const filters = { sqliteSide: 'target',
      sqlite: { mode: 'and', filters: [{ column: 'ref', operator: 'eq', value: { kind: 'integer', value: '9007199254740993' } }] },
      network: { mode: 'all', rules: [{ column: 'active', operator: '=', value: '1' }] },
    } as const;
    const parsed = dataCompareReportSchema.parse({
      ...captureDataCompareReport({ ...output, snapshot: 'separate-engines', filterScope: 'independent' }, mapping,
        output.differences, { ...context, source: { ...context.source, database: 'inventory' }, engine: 'sqlite-network' }), sqliteNetworkFilters: filters,
    });
    expect(JSON.parse(encodeDataCompareReport(parsed)).sqliteNetworkFilters).toEqual(filters);
    expect(dataCompareReportSchema.safeParse({ ...parsed, engine: 'sqlite' }).success).toBe(false);
    const matched = { ...parsed, filterScope: 'either-side' };
    expect(dataCompareReportSchema.parse(matched).filterScope).toBe('either-side');
    expect(dataCompareReportSchema.safeParse({ ...matched, sqliteNetworkFilters: { ...filters, sqliteSide: 'source' } }).success).toBe(false);
    expect(dataCompareReportSchema.safeParse({ ...parsed, sqliteNetworkFilters: undefined }).success).toBe(false);
  });

  it('SQLite 作为来源也可导出两侧命中键报告，按实际方向核对数据库和筛选范围', () => {
    const report = captureDataCompareReport({ ...output, snapshot: 'separate-engines' }, mapping, output.differences, {
      ...context, engine: 'sqlite-network', target: { ...context.target, database: 'inventory' },
      sqliteNetworkFilters: { sqliteSide: 'source', network: { mode: 'all', rules: [{ column: 'active', operator: '=', value: '1' }] } },
    });
    expect(validateCommand('dataCompare.report.save', { report })).toEqual({ report });
    expect(JSON.parse(encodeDataCompareReport(report))).toMatchObject({
      filterScope: 'either-side', sqliteNetworkFilters: { sqliteSide: 'source' }, keyColumns: report.keyColumns,
    });
    for (const invalid of [{ ...report, source: report.target }, { ...report, snapshot: 'shared' },
      { ...report, filterScope: undefined }, { ...report, sqliteNetworkFilters: { ...report.sqliteNetworkFilters, sqliteSide: 'target' } }])
      expect(dataCompareReportSchema.safeParse(invalid).success).toBe(false);
  });

  it('单侧取键报告明确记录取键方向和 SQLite 端，拒绝越界差异、错误行数及取键表以外的筛选', () => {
    const sqliteNetworkKeyRange = { side: 'source', sqliteSide: 'target' } as const;
    const report = captureDataCompareReport({ ...output, snapshot: 'separate-engines', filterScope: undefined, sqliteNetworkKeyRange },
      mapping, output.differences, { ...context, engine: 'sqlite-network', source: { ...context.source, database: 'warehouse' } });
    expect(JSON.parse(encodeDataCompareReport(report)).sqliteNetworkKeyRange).toEqual(sqliteNetworkKeyRange);
    const conditions = { sqliteSide: 'target', network: { mode: 'all', rules: [{ column: 'flag', operator: '=', value: '1' }] } };
    expect(dataCompareReportSchema.parse({ ...report, sqliteNetworkFilters: conditions }).sqliteNetworkFilters).toEqual(conditions);
    for (const patch of [
      { engine: 'sqlite' }, { snapshot: 'shared' }, { filterScope: 'either-side' },
      { sqliteNetworkKeyRange: { side: 'target', sqliteSide: 'target' } },
      { sqliteNetworkKeyRange: { side: 'source', sqliteSide: 'source' } },
      { sqliteNetworkFilters: { ...conditions, sqliteSide: 'source' } },
      { sqliteNetworkFilters: { sqliteSide: 'target', sqlite: { mode: 'and', filters: [{ column: 'code', operator: 'notNull' }] } } },
      { totals: { ...report.totals, targetRows: 2 } },
      { differences: [{ kind: 'target-only', key: output.differences[0].key, cells: [{ column: 2, target: null }] }] },
    ]) expect(dataCompareReportSchema.safeParse({ ...report, ...patch }).success).toBe(false);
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

  it('范围核对报告保留原筛选和异名映射，版本与普通比较分别校验', () => {
    const transferScope: TransferReviewScope = { family: 'sqlite', range: {
      sourceFilter: { mode: 'and', filters: [{ column: 'data', operator: 'eq', value: { kind: 'integer', value: '9007199254740993' } }] },
      targetRange: 'keys',
    } };
    const report = captureDataCompareReport({ ...output, filterScope: undefined }, mapping, output.differences,
      { ...context, transferScope, scope: { mode: 'filtered', key: '', kind: 'all' } });
    expect(dataCompareReportSchema.parse(JSON.parse(encodeDataCompareReport(report)))).toMatchObject({ version: 2, transferScope,
      keyColumns: [{ source: 'code', target: 'ref' }, { source: 'region', target: 'district' }] });
    expect(dataCompareReportSchema.safeParse({ ...report, version: 1 }).success).toBe(false);
    expect(dataCompareReportSchema.safeParse({ ...report, engine: 'postgresql' }).success).toBe(false);
    expect(dataCompareReportSchema.safeParse({ ...report, comparisonFilter: { column: 'data', value: { kind: 'text', value: '样本' } } }).success).toBe(false);
    const failure = { status: 'failed' as const, engine: 'sqlite' as const, source: { ...report.source, table: '失效表' }, target: report.target, transferScope };
    const batch = collectDataCompareBatchReport(undefined, true);
    batch.append(failure);
    batch.append({ status: 'compared', report });
    expect(validateCommand('dataCompare.report.save', { report: batch.document })).toEqual({ report: batch.document });
    expect(dataCompareBatchReportSchema.safeParse({ ...batch.document, comparisons: [{ ...failure, transferScope: undefined }] }).success).toBe(false);
    expect(() => collectDataCompareBatchReport().append(failure)).toThrow('相同的比较方式');
  });
});

describe('单表差异字段筛选', () => {
  const rows: DataCompareResultRow<SqliteValue>[] = [
    ...output.differences,
    { kind: 'different', key: ['广州'], cells: [{ column: 1, source: 'NULL', target: '' }, { column: 2, source: '首行\nNeEdLe', target: null }] },
    { kind: 'target-only', key: ['深圳'], cells: [{ column: 1, target: '' }] },
  ];
  const query = (valueSearch: DataCompareDifferenceFilter['valueSearch'], filter: Partial<DataCompareDifferenceFilter> = {}) =>
    rows.filter(createDataCompareDifferenceMatcher<SqliteValue>({ kind: 'all', key: '', ...filter, valueSearch }, displaySqliteCompareValue));

  it('组合变更字段、键和指定侧的精确原值，区分缺行、NULL、空串及字节大小写', () => {
    expect(query({ mode: 'contains', side: 'source', query: 'null' })).toEqual([rows[2]]);
    expect(query({ mode: 'null', side: 'source' })).toEqual([rows[0]]);
    expect(query({ mode: 'null', side: 'target' })).toEqual([rows[2]]);
    expect(query({ mode: 'empty', side: 'target', column: 1 })).toEqual([rows[2], rows[3]]);
    expect(query({ mode: 'contains', side: 'target', query: 'aah/' })).toEqual([]);
    expect(query({ mode: 'contains', side: 'target', query: 'AAH/' }, { kind: 'different', changedColumn: 2, key: '上海' })).toEqual([rows[1]]);
    expect(query({ mode: 'contains', side: 'source', column: 2, query: '\nneedle' }, { kind: 'different', changedColumn: 1 })).toEqual([rows[2]]);
    expect(query({ mode: 'contains', side: 'source', query: '-9223372036854775808' })).toEqual([]);
  });

  it('跨页补选限定更新范围，保留筛选隐藏的已选记录并计入条数上限', () => {
    const hidden = { id: 0 }, matches = Array.from({ length: 101 }, (_, id) => ({ id: id + 1 }));
    const planned = planSingleCompareFieldSelection(matches, new Set([hidden, matches[75]]),
      new Map([[hidden, [4]], [matches[75], [1]]]), 2, 100);
    expect(planned.selected.size).toBe(100);
    expect(planned.masks.get(hidden)).toEqual([4]);
    expect(planned.masks.get(matches[75])).toEqual([2]);
    expect(planned.selected.has(matches[100])).toBe(false);
    expect(planned).toMatchObject({ added: 98, adjusted: 1, remaining: 2 });
  });
});
