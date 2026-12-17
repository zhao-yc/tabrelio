import { describe, expect, it } from 'vitest';
import { dataCompareBatchConfigurationSchema, reverseComparePair } from '../../src/shared/dataCompareBatch';
import { batchSyncActionsForPair, batchSyncLimits } from '../../src/shared/dataCompareBatchSync';
import { sqliteCompareCondition } from '../../src/shared/dataComparePairFilter';
import { fillBatchPreviewBudget, filterBatchPreview, indexBatchPreview, planBatchFieldSelection, suggestComparePairs } from '../../src/renderer/dataCompareBatch';
import { validateCommand } from '../../src/shared/validation';

describe('多表数据比较', () => {
  it('表对限制只缩小批次操作范围，方案换向保持对目标的写入策略', () => {
    const pair = { source: '源表', target: '目标表', syncActions: ['delete', 'update'] as ('delete' | 'update')[] };
    expect(batchSyncActionsForPair(['insert', 'update'], pair.syncActions)).toEqual(['update']);
    expect(batchSyncActionsForPair(['insert'], pair.syncActions)).toEqual([]);
    expect(batchSyncActionsForPair(['delete'])).toEqual(['delete']);
    expect(reverseComparePair(pair)).toEqual({ source: pair.target, target: pair.source, syncActions: pair.syncActions });
  });

  it('批量同步 IPC 只接受非空且不重复的表级操作', () => {
    const source = { connectionId: 'left', database: 'staging' }, target = { connectionId: 'right', database: 'dev' };
    const request = { taskId: '31f0759b-9e09-4eb3-ac92-a1b50f6000d3', actions: ['insert', 'update'] };
    const pair = { source: 'a', target: 'b', syncActions: ['delete', 'update'] };
    for (const [command, scopes] of [
      ['mysql.compareData.batchPreview', { source, target }],
      ['postgres.compareData.batchPreview', { source, target }],
      ['sqlite.compareSync.batchPreview', { sourceConnectionId: source.connectionId, targetConnectionId: target.connectionId }],
    ] as const) {
      expect(validateCommand(command, { ...request, ...scopes, pairs: [pair] })).toMatchObject({ pairs: [pair] });
      for (const syncActions of [[], ['insert', 'insert'], ['truncate']])
        expect(() => validateCommand(command, { ...request, ...scopes, pairs: [{ ...pair, syncActions }] })).toThrow();
    }
  });

  it('预览组合筛选按显示键文本匹配，保留原表与原序号', () => {
    const counts = { insert: 0, update: 0, delete: 0 };
    const tables = indexBatchPreview([
      { table: 'main.a', confirmation: 'main.a', counts, rows: [
        { action: 'update', key: ['"项目A"', '18446744073709551615'], cells: [], writeBytes: 12 },
        { action: 'insert', key: ['"项目A"', '18446744073709551615'], cells: [], writeBytes: 12 },
      ] },
      { table: 'main.b', confirmation: 'main.b', counts, rows: [
        { action: 'insert', key: ['"项目A"', '18446744073709551614'], cells: [], writeBytes: 12 },
        { action: 'insert', key: ['"项目A"', '18446744073709551615'], cells: [], writeBytes: 12 },
      ] },
    ]);
    const match = filterBatchPreview(tables, { table: 'main.b', action: 'insert', key: ' 项目a" / 18446744073709551615 ' });
    expect(match.map(table => [table.table, table.rows.map(row => row.ordinal)])).toEqual([['main.b', [3]]]);
    expect(filterBatchPreview(tables, { table: 'main.b', action: 'update', key: '项目' })).toEqual([]);
    expect(filterBatchPreview(tables, { table: '', action: '', key: '  ' })).toEqual(tables);
  });

  it('当前候选段按原值筛选并保留匹配行的原序号', () => {
    const rows = [null, 'NULL', ''].map((target, index) => ({
      action: 'update' as const, key: [String(index)], writeBytes: 12,
      cells: [{ sourceColumn: 'old_name', targetColumn: 'memo', source: '来源值', target }],
    }));
    const tables = indexBatchPreview([{ table: 'main.a', confirmation: 'main.a', counts: { insert: 0, update: 3, delete: 0 }, rows }]);
    const filter = { table: '', action: '', key: '', changedField: 'memo' } as const;
    expect(filterBatchPreview(tables, { ...filter, valueSearch: { field: 'memo', side: 'target', mode: 'empty' } })
      .flatMap(table => table.rows.map(row => row.ordinal))).toEqual([2]);
    expect(filterBatchPreview(tables, { ...filter, valueSearch: { side: 'target', mode: 'contains', query: 'null' } })
      .flatMap(table => table.rows.map(row => row.ordinal))).toEqual([1]);
  });

  it('按原预览顺序补选，已有的隐藏记录同样占用条数预算', () => {
    const rows = Array.from({ length: 150 }, (_, index) => ({ ordinal: index + 30, writeBytes: 1 }));
    expect(fillBatchPreviewBudget(rows, { rowCount: 25, writeBytes: 26 })).toEqual(
      Array.from({ length: 75 }, (_, index) => index + 30));
    expect(fillBatchPreviewBudget(rows, { rowCount: batchSyncLimits.selected + 1, writeBytes: 1 })).toEqual([]);
  });

  it('现有写入证据接近上限时跳过过大的记录，并允许填满字节预算', () => {
    const rows = [{ ordinal: 10, writeBytes: 8 }, { ordinal: 30, writeBytes: 5 },
      { ordinal: 32, writeBytes: 2 }, { ordinal: 33, writeBytes: 1 }];
    expect(fillBatchPreviewBudget(rows, { rowCount: 1, writeBytes: batchSyncLimits.writeBytes - 7 })).toEqual([30, 32]);
    expect(fillBatchPreviewBudget(rows, { rowCount: 1, writeBytes: batchSyncLimits.writeBytes + 1 })).toEqual([]);
  });

  it('在当前多表范围按准确目标名调整勾选，并用预计保留的目标值预算补选', () => {
    const counts = { insert: 0, update: 0, delete: 0 };
    const row = (key: string, targetColumn: string, retainedWriteBytes: number, writeBytes = 100) => ({
      action: 'update' as const, key: [key], writeBytes, retainedWriteBytes, cells: [
        { sourceColumn: 'source_memo', targetColumn, updateField: 2, sourceWriteDelta: 0 },
        { sourceColumn: 'other', targetColumn: 'other', updateField: 3, sourceWriteDelta: 0 },
      ],
    });
    const tables = [{ table: 'hidden', confirmation: 'hidden', counts, rows: [row('0', 'memo', 450_000, 450_000)] },
      { table: 'a', confirmation: 'a', counts, rows: [row('1', 'memo', 200), row('2', 'memo', 700_000)] },
      { table: 'b', confirmation: 'b', counts, rows: [row('3', 'memo_copy', 200), row('4', 'memo', 200)] }];
    const candidates = indexBatchPreview(tables).slice(1).flatMap(table => table.rows);
    const result = planBatchFieldSelection(tables, candidates, [0, 1], new Map([[0, [3]], [1, [3]]]), ['memo']);
    expect(result).toEqual({ masks: new Map([[0, [3]], [1, [2]], [4, [2]]]), added: [4], adjusted: 1, remaining: 1 });
  });

  it('严格匹配同名对象，跳过相同连接同库的自比较', () => {
    expect(suggestComparePairs(['a', 'B', 'c'], ['b', 'c', 'a'], false, false))
      .toEqual([{ source: 'a', target: 'a' }, { source: 'c', target: 'c' }]);
    expect(suggestComparePairs(['a'], ['a'], false, true)).toEqual([]);
  });

  it('PostgreSQL 只为两侧唯一的短名建议跨 Schema 映射，保留准确全名优先级', () => {
    expect(suggestComparePairs(
      ['"a"."dup"', '"b"."dup"', '"a"."quoted""name"', '"a"."exact"'],
      ['"b"."dup"', '"c"."dup"', '"b"."quoted""name"', '"a"."exact"'], true, false,
    )).toEqual([
      { source: '"b"."dup"', target: '"b"."dup"' }, { source: '"a"."exact"', target: '"a"."exact"' },
      { source: '"a"."quoted""name"', target: '"b"."quoted""name"' },
    ]);
  });

  it('换向保留联合键、映射顺序及默认表对，两次换向恢复原方案', () => {
    const pair = { source: '订单', target: '归档', mapping: [
      { source: '租户', target: '组织', key: true }, { source: '编号', target: '业务键', key: true },
      { source: '备注', target: '说明', key: false },
    ] };
    expect(reverseComparePair(pair)).toEqual({ source: '归档', target: '订单', mapping: [
      { source: '组织', target: '租户', key: true }, { source: '业务键', target: '编号', key: true },
      { source: '说明', target: '备注', key: false },
    ] });
    expect(reverseComparePair(reverseComparePair(pair))).toEqual(pair);
    expect(reverseComparePair({ source: 'a', target: 'b' })).toEqual({ source: 'b', target: 'a' });
  });

  it('只接受显式摘要模式，已有逐行请求仍有效，模式不能进入已保存方案', () => {
    const source = { connectionId: 'left', database: 'main', table: 'ledger' };
    const target = { ...source, connectionId: 'right' };
    const taskId = '31f0759b-9e09-4eb3-ac92-a1b50f6000d3';
    for (const [command, request] of [
      ['mysql.compareData', { source, target, taskId }],
      ['postgres.compareData', { source, target, taskId }],
      ['sqlite.compareData', { source, target, taskId, filters: [], mode: 'and' }],
    ] as const) {
      expect(() => validateCommand(command, request)).not.toThrow();
      expect(() => validateCommand(command, { ...request, summaryOnly: true })).not.toThrow();
      expect(() => validateCommand(command, { ...request, summaryOnly: false })).toThrow();
    }
    expect(() => validateCommand('dataCompareProfiles.mutate', { family: 'mysql', kind: 'add',
      profile: { name: '库存', configuration: { family: 'mysql', source, target, summaryOnly: true } },
    })).toThrow();
  });

  it('保存方案时保留各表对的筛选，换向保留原值并拒绝其它驱动的筛选类型', () => {
    const source = { connectionId: 'left', database: 'main' };
    const target = { ...source, connectionId: 'right' };
    const network = { column: '地区', text: '41' };
    const sqlite = { column: '地区', value: { kind: 'integer' as const, value: '9223372036854775807' } };
    for (const [family, filter, invalidFilter] of [
      ['sqlite', sqlite, network], ['postgresql', network, sqlite], ['mysql', network, sqlite],
    ] as const) {
      const pair = { source: '订单', target: '归档', filter };
      const configuration = { family, source, target, pairs: [pair] };
      expect(dataCompareBatchConfigurationSchema.parse(configuration)).toEqual(configuration);
      expect(reverseComparePair(pair)).toEqual({ ...pair, source: '归档', target: '订单' });
      expect(dataCompareBatchConfigurationSchema.safeParse({
        ...configuration, pairs: [{ ...pair, filter: invalidFilter }],
      }).success).toBe(false);
    }
  });

  it('异名筛选随表对换向，SQLite 右侧列按条件顺序校验', () => {
    const pair = { source: '订单', target: '归档',
      filter: { column: '地区', targetColumn: '分区', value: { kind: 'integer' as const, value: '41' } } };
    expect(reverseComparePair(pair)).toEqual({ source: '归档', target: '订单',
      filter: { ...pair.filter, column: '分区', targetColumn: '地区' } });
    expect(reverseComparePair(reverseComparePair(pair))).toEqual(pair);
    const source = { connectionId: 'left', database: 'main', table: pair.source };
    const target = { connectionId: 'right', database: 'main', table: pair.target };
    const taskId = '31f0759b-9e09-4eb3-ac92-a1b50f6000d3';
    const condition = sqliteCompareCondition(pair.filter);
    expect(condition).toEqual({ mode: 'and', filters: [{ column: '地区', operator: 'eq', value: pair.filter.value }], targetFilterColumns: ['分区'] });
    expect(() => validateCommand('sqlite.compareData', { source, target, taskId, ...condition })).not.toThrow();
    expect(() => validateCommand('sqlite.compareData', {
      source, target, taskId, ...condition, targetFilterColumns: ['分区', '多余列'],
    })).toThrow();
    for (const command of ['postgres.compareData', 'mysql.compareData'] as const) {
      const filter = { column: pair.filter.column, targetColumn: pair.filter.targetColumn, text: '41' };
      expect(validateCommand(command, { source, target, taskId, filter })).toMatchObject({ filter });
      expect(() => validateCommand(command, { source, target, taskId, filter: { ...filter, text: '' } })).toThrow();
    }
  });
});
