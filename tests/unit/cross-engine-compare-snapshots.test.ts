import { afterEach, describe, expect, it, vi } from 'vitest';
import { countComparedRow, CrossEngineCompareSnapshots, packCompareRow, type CompletedCrossEngineCompare, type PackedCompareRow } from '../../src/engine/crossEngineCompareSnapshots';
import { verifyFilteredCrossSyncResult, type CrossSyncTable } from '../../src/engine/crossEngineCompareSync';
import { addTransferRowDigest } from '../../src/engine/transferRowDigest';
import { crossEngineCompareReportFormat, crossEngineCompareReportZh, type CrossEngineCompareReport } from '../../src/shared/crossEngineCompareReport';
import { canReverseCrossEngineCompareBatch, crossEngineCompareBatchSelectionSchema, crossEngineCompareFillSchema, crossEngineComparePageSize, crossEngineCompareSelectionPageSchema,
  crossEngineSyncPreviewSchema, crossEngineTransferCompareSchema,
  reverseCrossEngineCompareRequest, type CrossEngineSyncRow } from '../../src/shared/postgresMysqlTransfer';
import { validateCommand } from '../../src/shared/validation';

const hex = (value: string) => Buffer.from(value, 'utf8').toString('hex');
const first = { tableIndex: 0, side: 'source' as const, page: 0 };
const large = 'a'.repeat(63) + '😀' + '完整字段';

function compared(): CompletedCrossEngineCompare {
  const rows = new Map<string, PackedCompareRow>();
  for (let index = 0; index <= crossEngineComparePageSize; index++)
    countComparedRow(rows, String(index), [hex(String(index)), '00ff', null, '', hex(large)]);
  countComparedRow(rows, '0', ['30', '00ff', null, '', hex(large)]);
  return {
    tables: [{ source: '来自', target: '目标', fields: [], equal: 0, sourceOnly: crossEngineComparePageSize + 2, targetOnly: 0 }],
    details: [{ source: { rows: [...rows.values()], formats: ['text', 'mysql-binary', 'text', 'text', 'text'] }, target: { rows: [], formats: [] } }],
  };
}

afterEach(() => vi.useRealTimers());

describe('跨库反向核对请求', () => {
  const route = { source: { connectionId: 'postgres', database: 'pg_source' }, target: { connectionId: 'mysql', database: 'my_target' },
    taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd' };
  const newTaskId = '10356b5c-9bb6-4b32-83ce-32d0b936d169';
  const pair = { source: '"public"."orders"', target: 'invoice',
    fields: [{ source: 'pg_id', target: 'my_id' }, { source: 'account', target: 'customer' }] };

  it('交换两端已有表及筛选，并按原顺序转换复合核对键', () => {
    const filter = { mode: 'all', rules: [{ column: 'pg_scope', operator: '=', value: '甲' }] };
    const targetFilter = { mode: 'any', rules: [{ column: 'my_scope', operator: '=', value: '乙' }] };
    const request = crossEngineTransferCompareSchema.parse({
      ...route, tables: [{ ...pair, compareKey: ['customer', 'my_id'], filter, targetFilter },
        { source: '"archive"."logs"', target: 'history', fields: [{ source: 'message', target: 'memo' }] }],
    });
    const reversed = reverseCrossEngineCompareRequest(request, newTaskId);
    if (!reversed.success) throw reversed.error;
    expect(reversed.data).toEqual({
      source: route.target, target: route.source, taskId: newTaskId, direction: 'mysql-to-postgres',
      tables: [{ source: 'invoice', target: '"public"."orders"', compareKey: ['account', 'pg_id'],
        fields: [{ source: 'my_id', target: 'pg_id' }, { source: 'customer', target: 'account' }],
        filter: request.tables[0].targetFilter, targetFilter: request.tables[0].filter },
      { source: 'history', target: '"archive"."logs"', fields: [{ source: 'memo', target: 'message' }] }],
    });
    expect(reverseCrossEngineCompareRequest(reversed.data, route.taskId)).toEqual({ success: true, data: request });
  });

  it('按两种引擎的表名规则识别换向冲突，仍可单独核对每个配对', () => {
    const pg = crossEngineTransferCompareSchema.parse({ ...route,
      tables: [pair, { ...pair, target: 'invoice_2' }] });
    expect(canReverseCrossEngineCompareBatch(pg)).toBe(false);
    expect(() => reverseCrossEngineCompareRequest(pg, newTaskId)).toThrow('请逐表反向核对');
    expect(reverseCrossEngineCompareRequest(pg, newTaskId, 1)).toMatchObject({ success: true, data: { tables: [{ source: 'invoice_2', target: pair.source }] } });
    const mysql = crossEngineTransferCompareSchema.parse({ ...route, source: route.target, target: route.source, direction: 'mysql-to-postgres',
      tables: [{ ...pair, source: 'invoice', target: pair.source }, { ...pair, source: 'INVOICE', target: '"public"."orders_2"' }] });
    expect(canReverseCrossEngineCompareBatch(mysql)).toBe(false);
    expect(reverseCrossEngineCompareRequest(mysql, newTaskId, 0)).toMatchObject({ success: true, data: { tables: [{ target: 'invoice' }] } });
    expect(reverseCrossEngineCompareRequest(mysql, newTaskId, 2).success).toBe(false);
  });
});

describe('跨库数据核对快照', () => {
  it('跨表按完整目标字段名定位不同映射列，跳过生成列、近似名和筛选范围外的选择', async () => {
    const store = new CrossEngineCompareSnapshots();
    const input = crossEngineTransferCompareSchema.parse({ source: { connectionId: 'pg', database: 'left' },
      target: { connectionId: 'my', database: 'right' }, taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd',
      tables: [['id', 'status', 'memo', 'title'], ['id', 'title', 'memo', 'status'], ['id', 'Status', 'memo', 'status_detail']]
        .map((names, index) => ({ source: `"public"."items_${index}"`, target: `items_${index}`, compareKey: ['id'],
          fields: names.map((target, field) => ({ source: `field_${field}`, target })) })) });
    const target = { records: 2, bytes: 80, digest: '0' };
    const change = (id: number, value: string) => ({
      source: packCompareRow([hex(String(id)), hex(value), hex('新备注'), hex('新值')]),
      target: packCompareRow([hex(String(id)), hex('旧值'), hex('旧备注'), hex('旧字段')]),
      fieldIndexes: Uint8Array.of(1, 2, 3),
    });
    const { snapshotId } = await store.capture('窗口', 1, async () => ({
      tables: input.tables.map((pair, index) => ({ ...pair, equal: 0, sourceOnly: 0, targetOnly: 0, changed: index === 0 ? 2 : 1,
        canSync: true, readOnlyFields: index === 2 ? [2] : undefined })),
      details: input.tables.map((pair, index) => ({
        source: { rows: [], formats: ['text', 'text', 'text', 'text'] }, target: { rows: [], formats: ['text', 'text', 'text', 'text'] },
        changed: index === 0 ? [change(1, '命中'), change(2, '范围外')] : [change(1, '命中')],
        sync: { stamp: '目标', sourceStamp: '来源', target, comparison: { fields: pair.fields, writable: index === 2 ? [0, 1, 3] : [0, 1, 2, 3], target } },
      })),
      input, syncKey: '00'.repeat(32),
    }));
    const row = (tableIndex: number, rowIndex: number) => ({ tableIndex, rowIndex, side: 'changed' as const });
    const request = crossEngineCompareBatchSelectionSchema.parse({ snapshotId, tableIndexes: [2, 1, 0], category: 'changed', mode: 'add',
      valueSearch: { query: '命中', endpoint: 'source' }, updateFieldNames: ['status', 'memo'],
      selected: [row(0, 0), row(0, 1), row(2, 0)] });
    expect(store.batchSelection(request, '窗口', 1)).toEqual({
      added: [{ ...row(1, 0), updateFields: [2, 3] }], updated: [{ ...row(0, 0), updateFields: [1, 2] }], removed: [], matched: 2, remaining: 0,
    });
    expect(() => validateCommand('mysql.dataTransfer.crossCompareBatchSelection', { ...request, mode: 'remove' })).toThrow();
    store.clear();
  });

  it('按单字段跨页补选时限制已选匹配项，并按保留的目标旧值计量', async () => {
    const store = new CrossEngineCompareSnapshots();
    const fields = ['id', 'note', 'title', 'generated'].map(name => ({ source: name, target: name }));
    const pair = { source: '"public"."items"', target: 'items', fields, compareKey: ['id'] };
    const input = crossEngineTransferCompareSchema.parse({ source: { connectionId: 'pg', database: 'left' },
      target: { connectionId: 'my', database: 'right' }, taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd', tables: [pair] });
    const target = { records: 24, bytes: 60, digest: '0' };
    const firstMatch = crossEngineComparePageSize + 1;
    const changes = Array.from({ length: firstMatch + 3 }, (_, index) => ({
      source: packCompareRow([hex(String(index)), hex('新备注'), hex('新标题'), hex('新生成值')]),
      target: packCompareRow([hex(String(index)), hex(index < firstMatch ? '新备注' : '旧备注'),
        index === firstMatch ? '78'.repeat(1024 * 1024) : hex('旧标题'), hex('旧生成值')]),
      fieldIndexes: index < firstMatch ? Uint8Array.of(2, 3) : Uint8Array.of(1, 2, 3),
    }));
    const { snapshotId } = await store.capture('窗口', 1, async () => ({
      tables: [{ ...pair, equal: 0, sourceOnly: 0, targetOnly: 0, changed: changes.length, canSync: true, readOnlyFields: [3] }],
      details: [{ source: { rows: [], formats: ['text', 'text', 'text', 'text'] }, target: { rows: [], formats: ['text', 'text', 'text', 'text'] },
        changed: changes, sync: { stamp: '目标', sourceStamp: '来源', target, comparison: { fields, writable: [0, 1, 2], target } } }],
      input, syncKey: '00'.repeat(32),
    }));
    const row = (rowIndex: number) => ({ tableIndex: 0, side: 'changed' as const, rowIndex });
    const request = crossEngineCompareFillSchema.parse({ snapshotId, tableIndex: 0, side: 'changed', changedFieldIndex: 1,
      onlyChangedField: true, selected: [row(0), row(firstMatch + 1)] });
    expect(store.fillSelection(request, '窗口', 1)).toEqual({
      added: [{ ...row(firstMatch + 2), updateFields: [1] }], updated: [{ ...row(firstMatch + 1), updateFields: [1] }], remaining: 1,
    });
    expect(() => store.fillSelection({ ...request, selected: [row(firstMatch)] }, '窗口', 1)).toThrow('所选差异超过 1 MiB');
    expect(() => store.fillSelection({ ...request, changedFieldIndex: 3 }, '窗口', 1)).toThrow('所筛选的字段不可写入');
    expect(() => validateCommand('mysql.dataTransfer.crossCompareFillSelection', { ...request, changedFieldIndex: undefined })).toThrow();
    store.clear();
  });

  it('只生成普通列写入计划，并拒绝提交只含生成值差异的行号', async () => {
    const fields = ['id', 'total', 'qty', 'note'].map(name => ({ source: name, target: name }));
    const pair = { source: '"public"."items"', target: 'items', fields, compareKey: ['id'] };
    const input = crossEngineTransferCompareSchema.parse({ source: { connectionId: 'pg', database: 'left' },
      target: { connectionId: 'my', database: 'right' }, taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd', tables: [pair] });
    const row = (...values: string[]) => packCompareRow(values.map(hex));
    const store = new CrossEngineCompareSnapshots();
    const { snapshotId } = await store.capture('窗口', 1, async () => ({
      tables: [{ ...pair, equal: 0, sourceOnly: 0, targetOnly: 0, changed: 2, syncableChanged: 1, canSync: true, readOnlyFields: [1] }],
      details: [{ source: { rows: [], formats: ['text', 'text', 'text', 'text'] }, target: { rows: [], formats: ['text', 'text', 'text', 'text'] }, changed: [
        { source: row('1', '60', '20', 'new'), target: row('1', '20', '10', 'old'), fieldIndexes: Uint8Array.from([1, 2, 3]) },
        { source: row('2', '30', '10', 'same'), target: row('2', '20', '10', 'same'), fieldIndexes: Uint8Array.from([1]) },
      ], sync: { stamp: '目标', sourceStamp: '来源', target: { records: 2, bytes: 40, digest: '0' },
        comparison: { fields, writable: [0, 2, 3], target: { records: 2, bytes: 60, digest: '1' } } } }],
      input, syncKey: '00'.repeat(32),
    }));
    const picked = { tableIndex: 0, side: 'changed' as const, rowIndex: 0 };
    const request = crossEngineSyncPreviewSchema.parse({ source: input.source, target: input.target, taskId: input.taskId,
      selection: { snapshotId, rows: [picked] } });
    expect(store.syncSelection(request, '窗口', 1)).toMatchObject({ input: { tables: [{ fields: [fields[0], fields[2], fields[3]] }] },
      selection: { tables: [{ rows: [['31', '3230', '6E6577']],
        updates: [{ fields: [1, 2], records: [{ source: ['31', '3230', '6E6577'], targetKey: ['31'] }] }],
        comparison: { fields, writable: [0, 2, 3] } }] } });
    const onlyQty = { ...request, selection: { ...request.selection, rows: [{ ...picked, updateFields: [2] }] } };
    expect(store.syncSelection(onlyQty, '窗口', 1)).toMatchObject({ selection: { tables: [{
      updates: [{ fields: [1], records: [{ targetKey: ['31'], preserved: { position: 0, values: ['31', '3130', '6F6C64'] } }] }],
    }] } });
    const withGenerated = { ...onlyQty, selection: { ...onlyQty.selection, rows: [{ ...picked, updateFields: [1, 2] }] } };
    expect(() => store.syncSelection(withGenerated, '窗口', 1)).toThrow();
    expect(() => store.syncSelection({ ...request, selection: { ...request.selection, rows: [{ ...picked, rowIndex: 1 }] } }, '窗口', 1))
      .toThrow('只有目标生成列存在差异');
    store.clear();
  });

  it('刷新按完整差异重新定位并保留选定字段，原行号被占用、旧值变化及类别切换均不会误选', async () => {
    const fields = [{ source: 'id', target: 'serial' }, { source: 'note', target: 'memo' }, { source: 'mark', target: 'mark' }];
    const request = crossEngineTransferCompareSchema.parse({
      source: { connectionId: 'pg', database: 'source' }, target: { connectionId: 'my', database: 'target' },
      taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd', tables: [{ source: '"public"."orders"', target: 'invoice', fields, compareKey: ['serial'] }],
    });
    const row = (id: number, note: string, mark = '相同') => packCompareRow([hex(String(id)), hex(note), hex(mark)]);
    const change = (id: number, target: string) => ({
      source: row(id, '来源', '新标记'), target: row(id, target, '旧标记'), fieldIndexes: Uint8Array.of(1, 2),
    });
    const before = (fresh: boolean): CompletedCrossEngineCompare => ({
      input: { ...request, taskId: fresh ? '1b0603c1-e367-4cc8-ba97-6fe4023c427e' : request.taskId }, syncKey: fresh ? 'fresh' : 'old',
      tables: [{ ...request.tables[0], equal: 0, sourceOnly: fresh ? 5 : 3, targetOnly: fresh ? 1 : 2, changed: fresh ? 3 : 2, canSync: true }],
      details: [{
        source: { rows: fresh ? [row(9, '同一旧行号'), row(2, large + '后'), row(1, '保留'), row(6, '重复'), row(6, '重复')]
          : [row(1, '保留'), row(2, large + '前'), row(6, '重复')], formats: ['text', 'text', 'text'] },
        target: { rows: fresh ? [row(8, '保留')] : [row(3, '将切换类别'), row(8, '保留')], formats: ['text', 'text', 'text'] },
        changed: fresh ? [change(3, '将切换类别'), change(4, large + '后'), change(5, '保留')] : [change(4, large + '前'), change(5, '保留')],
        sync: { stamp: '目标身份', sourceStamp: '来源身份', target: { records: 4, bytes: 30, digest: fresh ? 'fresh' : 'old' } },
      }],
    });
    const choice = (side: CrossEngineSyncRow['side'], rowIndex: number): CrossEngineSyncRow => ({ tableIndex: 0, side, rowIndex });
    const rows = [choice('target', 1), choice('source', 0), choice('source', 1), choice('source', 2),
      choice('target', 0), { ...choice('changed', 0), updateFields: [1] }, { ...choice('changed', 1), updateFields: [2] }];
    const store = new CrossEngineCompareSnapshots();
    const { snapshotId } = await store.capture('窗口', 4, async () => before(false));
    const previousSelection = { snapshotId: snapshotId!, rows };
    expect(validateCommand('mysql.dataTransfer.crossCompare', { ...request, previousSelection })).toEqual({ ...request, previousSelection });
    expect(() => validateCommand('mysql.dataTransfer.crossCompare', { ...request, previousSelection: { ...previousSelection, rows: [rows[0], rows[0]] } })).toThrow();
    expect((await store.capture('另一窗口', 4, async () => before(true), undefined, previousSelection)).restoredSelection).toEqual([]);
    const refreshed = await store.capture('窗口', 4, async () => before(true), undefined, previousSelection);
    expect(refreshed.restoredSelection).toEqual([choice('target', 0), choice('source', 2), { ...choice('changed', 2), updateFields: [2] }]);
    expect(() => store.page({ ...first, snapshotId: snapshotId! }, '窗口', 4)).toThrow('快照已失效');
    const selected = { snapshotId: refreshed.snapshotId!, rows: refreshed.restoredSelection! };
    const changedScope = before(true);
    changedScope.input = { ...changedScope.input!, target: { ...request.target, database: 'other' } };
    expect((await store.capture('窗口', 4, async () => changedScope, undefined, selected)).restoredSelection).toEqual([]);
    const changedTable = before(true);
    changedTable.details[0].sync!.stamp = '重建后的目标';
    const sameScope = await store.capture('窗口', 4, async () => before(true));
    const selectedAgain = { ...selected, snapshotId: sameScope.snapshotId! };
    expect((await store.capture('窗口', 4, async () => changedTable, undefined, selectedAgain)).restoredSelection).toEqual([]);
    store.clear();
  });

  it('按完整复合键搜索全部差异，并保留原始页与完整记录的序号', async () => {
    const store = new CrossEngineCompareSnapshots();
    const fields = [{ source: 'a', target: 'account' }, { source: 'old_id', target: 'id' }, { source: 'note', target: 'memo' }];
    const formats = ['text', 'text', 'text'] as const;
    const rows = [
      packCompareRow([hex('Other'), hex('11'), hex('末尾😀')]),
      ...Array.from({ length: 21 }, (_, index) => packCompareRow([hex('Account ' + index), hex('9007199254740993'), hex('改前')])),
      packCompareRow([hex(large), hex('9007199254740993'), hex('末段记录')]),
    ];
    const { snapshotId } = await store.capture('窗口一', 4, async () => ({
      tables: [{ source: '来源', target: '目标', fields, compareKey: ['id', 'account'], equal: 0, sourceOnly: rows.length, targetOnly: 0, changed: 1 }],
      details: [{ source: { rows, formats: [...formats] }, target: { rows: [], formats: [...formats] },
        changed: [{ source: rows[22], target: rows[22], fieldIndexes: Uint8Array.of(2) }] }],
    }));
    const input = { ...first, snapshotId: snapshotId!, keySearch: '  9007199254740993 / ACCOUNT  ' };
    expect(store.page(input, '窗口一', 4).groups).toBe(21);
    expect(store.page({ ...input, page: 1 }, '窗口一', 4).records.map(row => row.rowIndex)).toEqual([21]);
    expect(store.page({ ...input, keySearch: '末尾😀' }, '窗口一', 4)).toEqual({ groups: 0, records: [] });
    const tail = store.page({ ...input, side: 'changed', keySearch: '😀完整字段' }, '窗口一', 4);
    expect(tail.records).toMatchObject([{ rowIndex: 0, shortened: [0] }]);
    expect(store.record({ snapshotId: snapshotId!, tableIndex: 0, side: 'source', rowIndex: 22 }, '窗口一', 4).values[0]).toBe(large);
    expect(validateCommand('mysql.dataTransfer.crossComparePage', input)).toEqual(input);
    expect(() => validateCommand('mysql.dataTransfer.crossComparePage', { ...input, keySearch: 'a'.repeat(4097) })).toThrow();
    expect(() => store.page(input, '窗口二', 4)).toThrow('快照已失效');
    store.clear();
  });

  it('无匹配键时可搜索跨页的完整字段值，SQL NULL 不与文本 NULL 混淆', async () => {
    const store = new CrossEngineCompareSnapshots();
    const fields = [{ source: 'code', target: 'code' }, { source: 'note', target: 'memo' }];
    const rows = [
      packCompareRow([hex('首条'), null]),
      packCompareRow([hex('次条'), hex('NULL')]),
      ...Array.from({ length: 21 }, () => packCompareRow([hex('😀完整字段'), hex(large)])),
    ];
    const { snapshotId } = await store.capture('窗口一', 4, async () => ({
      tables: [{ source: '来源', target: '目标', fields, equal: 0, sourceOnly: rows.length, targetOnly: 0 }],
      details: [{ source: { rows, formats: ['text', 'text'] }, target: { rows: [], formats: ['text', 'text'] } }],
    }));
    const request = { ...first, snapshotId: snapshotId!, valueSearch: { query: '😀完整字段', fieldIndex: 1 } };
    const page = store.page(request, '窗口一', 4);
    expect(page.groups).toBe(21);
    expect(page.records).toHaveLength(20);
    expect(page.records[0]).toMatchObject({ rowIndex: 2, shortened: [1] });
    expect(store.page({ ...request, page: 1 }, '窗口一', 4).records.map(row => row.rowIndex)).toEqual([22]);
    expect(store.page({ ...request, valueSearch: { query: 'null', fieldIndex: 1 } }, '窗口一', 4).records.map(row => row.rowIndex)).toEqual([1]);
    expect(store.page({ ...request, valueSearch: { ...request.valueSearch, endpoint: 'target' } }, '窗口一', 4)).toEqual({ groups: 0, records: [] });
    expect(() => store.page({ ...request, valueSearch: { ...request.valueSearch, fieldIndex: 2 } }, '窗口一', 4)).toThrow('搜索字段已变化');
    expect(validateCommand('mysql.dataTransfer.crossComparePage', request)).toEqual(request);
    expect(() => validateCommand('mysql.dataTransfer.crossComparePage', { ...request, valueSearch: { query: ' ' } })).toThrow();
    store.clear();
  });

  it('从原快照导出跨表完整差异，按 UTF-8 拒绝超限文件并保护快照身份', async () => {
    const fields = [{ source: 'id', target: 'serial' }, { source: 'note', target: 'memo' }, { source: 'data', target: 'payload' }];
    const pairs = [
      { source: '"public"."订单"', target: 'invoices', fields, compareKey: ['serial'],
        filter: { mode: 'all', rules: [{ column: 'scope', operator: '=', value: '甲' }] },
        targetFilter: { mode: 'all', rules: [{ column: 'segment', operator: '=', value: '乙' }] } },
      { source: '"public"."其它"', target: 'other', fields },
    ];
    const input = crossEngineTransferCompareSchema.parse({
      source: { connectionId: 'pg-private-id', database: 'master' }, target: { connectionId: 'mysql-private-id', database: 'copy' },
      taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd', tables: pairs,
    });
    const data: CompletedCrossEngineCompare = {
      tables: [{ ...pairs[0], equal: 0, sourceOnly: 2, targetOnly: 1, changed: 1 }, { ...pairs[1], equal: 7, sourceOnly: 0, targetOnly: 0 }],
      details: [{
        source: { rows: [{ ...packCompareRow([hex('9007199254740993'), hex(large), '']), copies: 2 }], formats: ['text', 'text', 'mysql-binary'] },
        target: { rows: [packCompareRow([hex('3'), null, 'ff'])], formats: ['text', 'text', 'mysql-binary'] },
        changed: [{ source: packCompareRow([hex('2'), hex('行\n"甲"'), '00ff']), target: packCompareRow([hex('2'), '', '00ff']), fieldIndexes: Uint8Array.of(1) }],
        sync: { stamp: '目标身份', sourceStamp: '来源身份', target: { records: 2, bytes: 1, digest: '1' } },
      }, { source: { rows: [], formats: [] }, target: { rows: [], formats: [] } }],
      input, syncKey: 'private-hmac-key',
    };
    const store = new CrossEngineCompareSnapshots();
    const route = { source: { connection: '来源', dialect: 'postgresql' }, target: { connection: '目标', dialect: 'mysql' } } as const;
    const { snapshotId } = await store.capture('窗口一', 4, async () => data, route);
    const request = { snapshotId: snapshotId! };
    const output = store.report(request, '窗口一', 4);
    const report: CrossEngineCompareReport = JSON.parse(output.json);
    expect(report.format).toBe(crossEngineCompareReportFormat);
    expect(report.source).toEqual({ ...route.source, database: 'master' });
    expect(report.target).toEqual({ ...route.target, database: 'copy' });
    expect(report.tables[0]).toMatchObject({ keyColumns: [fields[0]], filter: input.tables[0].filter, targetFilter: input.tables[0].targetFilter, differences: [
      { side: 'source', source: ['9007199254740993', large, '0x'], copies: 2 },
      { side: 'target', target: ['3', null, '0xff'], copies: 1 },
      { side: 'changed', source: ['2', '行\n"甲"', '0x00ff'], target: ['2', '', '0x00ff'], changedFields: [1], copies: 1 },
    ] });
    expect(report.tables[0].differences[0]).not.toHaveProperty('target');
    expect(report).not.toHaveProperty('scope');
    const filtered = { ...request, tableIndex: 0, scope: { mode: 'filtered', side: 'source', keySearch: '9007199254740993' } } as const;
    const onlyMatches = store.report(filtered, '窗口一', 4);
    expect(JSON.parse(onlyMatches.json)).toMatchObject({
      scope: { ...filtered.scope, groups: 1 },
      tables: [{ sourceOnly: 2, targetOnly: 1, differences: [report.tables[0].differences[0]] }],
    });
    expect(store.report(filtered, '窗口一', 4, Buffer.byteLength(onlyMatches.json))).toEqual(onlyMatches);
    expect(() => store.report(request, '窗口一', 4, Buffer.byteLength(onlyMatches.json))).toThrow(crossEngineCompareReportZh.budget);
    const noMatches = store.report({ ...filtered, scope: { ...filtered.scope, keySearch: '未找到' } }, '窗口一', 4);
    expect(JSON.parse(noMatches.json)).toMatchObject({ scope: { groups: 0 }, tables: [{ differences: [] }] });
    const valueFilter = { ...request, tableIndex: 0, scope: { mode: 'filtered', side: 'changed', keySearch: '2',
      valueSearch: { query: '0x00FF', fieldIndex: 2, endpoint: 'target' } } } as const;
    expect(validateCommand('dataCompare.crossEngineReport.save', valueFilter)).toEqual(valueFilter);
    expect(JSON.parse(store.report(valueFilter, '窗口一', 4).json)).toMatchObject({
      scope: { ...valueFilter.scope, groups: 1 }, tables: [{ differences: [report.tables[0].differences[2]] }],
    });
    expect(JSON.parse(store.report({ ...valueFilter, scope: { ...valueFilter.scope, keySearch: '9' } }, '窗口一', 4).json))
      .toMatchObject({ scope: { groups: 0 }, tables: [{ differences: [] }] });
    const changedField = { ...valueFilter, scope: { ...valueFilter.scope, changedFieldIndex: 1 } };
    expect(validateCommand('dataCompare.crossEngineReport.save', changedField)).toEqual(changedField);
    expect(JSON.parse(store.report(changedField, '窗口一', 4).json)).toMatchObject({
      scope: { ...changedField.scope, groups: 1 }, tables: [{ differences: [report.tables[0].differences[2]] }],
    });
    // 搜索命中的二进制字段本身没有变化，不能把值搜索误作变化字段筛选。
    expect(JSON.parse(store.report({ ...changedField, scope: { ...changedField.scope, changedFieldIndex: 2 } }, '窗口一', 4).json))
      .toMatchObject({ scope: { groups: 0 }, tables: [{ differences: [] }] });
    expect(() => store.page({ snapshotId: snapshotId!, tableIndex: 0, side: 'source', page: 0, changedFieldIndex: 1 }, '窗口一', 4))
      .toThrow('按变化字段筛选须选择同键值不同');
    const selected = { ...request, scope: { mode: 'selected' as const, rows: [
      { tableIndex: 0, side: 'changed' as const, rowIndex: 0 }, { tableIndex: 0, side: 'target' as const, rowIndex: 0 },
    ] } };
    expect(JSON.parse(store.report(selected, '窗口一', 4).json)).toMatchObject({
      scope: { mode: 'selected', groups: 2 }, tables: [{ differences: [report.tables[0].differences[2], report.tables[0].differences[1]] }],
    });
    expect(validateCommand('dataCompare.crossEngineReport.save', filtered)).toEqual(filtered);
    expect(validateCommand('dataCompare.crossEngineReport.save', selected)).toEqual(selected);
    expect(() => validateCommand('dataCompare.crossEngineReport.save', { ...request, scope: filtered.scope })).toThrow('报告范围与表配对不一致');
    expect(() => validateCommand('dataCompare.crossEngineReport.save', { ...selected, tableIndex: 0 })).toThrow('报告范围与表配对不一致');
    expect(() => validateCommand('dataCompare.crossEngineReport.save', { ...selected, scope: { mode: 'selected', rows: [selected.scope.rows[0], selected.scope.rows[0]] } })).toThrow();
    expect(() => store.report({ ...selected, scope: { mode: 'selected', rows: [{ ...selected.scope.rows[0], rowIndex: 1 }] } }, '窗口一', 4))
      .toThrow('所选差异记录不存在');
    const single = store.report({ ...request, tableIndex: 1 }, '窗口一', 4);
    expect(single.tableCount).toBe(1);
    expect(JSON.parse(single.json).tables).toEqual([report.tables[1]]);
    expect(report.tables[1]).toMatchObject({ equal: 7, keyColumns: [], differences: [] });
    expect(output.json).not.toMatch(/private-|taskId|snapshotId/);
    const bytes = Buffer.byteLength(output.json);
    expect(store.report(request, '窗口一', 4, bytes)).toEqual(output);
    expect(() => store.report(request, '窗口一', 4, bytes - 1)).toThrow(crossEngineCompareReportZh.budget);
    expect(() => store.report({ ...request, tableIndex: 2 }, '窗口一', 4)).toThrow('核对表配对已变化');
    expect(() => store.report(request, '窗口二', 4)).toThrow('快照已失效');
    expect(validateCommand('dataCompare.crossEngineReport.save', { ...request, tableIndex: 1 })).toEqual({ ...request, tableIndex: 1 });
    expect(() => validateCommand('dataCompare.crossEngineReport.save', { ...request, owner: '窗口一', path: '差异.json' })).toThrow();
    expect(() => validateCommand('mysql.dataTransfer.crossCompareReport', request)).toThrow();
    expect(() => store.report(request, '窗口一', 5)).toThrow('快照已失效');
    expect(validateCommand('mysql.dataTransfer.crossCompare', { ...input, readOnly: true })).toMatchObject({ readOnly: true });
    expect(() => validateCommand('mysql.dataTransfer.crossCompare', { ...input, readOnly: true,
      previousSelection: { snapshotId, rows: selected.scope.rows } })).toThrow();
    const review = await store.capture('窗口一', 4, async () => ({ input, tables: data.tables,
      details: data.details.map(({ sync: _proof, ...detail }) => detail) }), route);
    expect(JSON.parse(store.report({ snapshotId: review.snapshotId! }, '窗口一', 4).json)).toEqual(report);
    expect(() => store.syncSelection({ source: input.source, target: input.target, taskId: input.taskId,
      selection: { snapshotId: review.snapshotId!, rows: selected.scope.rows } }, '窗口一', 4)).toThrow('快照已失效');
    store.clear();
  });

  it('筛选范围回读校验原值，即使越界后行数和字节数恰好一样也会拒绝', async () => {
    const key = Buffer.alloc(32, 7);
    const old = ['31', 'AA'], removed = ['32', null], kept = ['33', 'CC'];
    const updated = ['31', 'BB'], inserted = ['34', null], unexpected = ['35', null];
    const summary = (rows: (string | null)[][]) => ({
      records: rows.length,
      bytes: rows.reduce((sum, values) => sum + values.reduce((bytes, value) => bytes + 8 + (value?.length ?? 0), 0), 0),
      digest: rows.reduce((sum, values) => addTransferRowDigest(sum, key, values), 0n).toString(16),
    });
    const table: CrossSyncTable = { stamp: '目标身份', sourceStamp: '来源身份', target: summary([old, removed, kept]),
      keys: ['id'], inserted: 1, updates: [{ fields: [1], records: [{ source: updated, targetKey: ['31'] }] }],
      rows: [updated, inserted], before: [old], deletions: [removed] };
    const valid = summary([kept, inserted, updated]), invalid = summary([kept, unexpected, updated]);
    expect(invalid.records).toBe(valid.records);
    expect(invalid.bytes).toBe(valid.bytes);
    await expect(verifyFilteredCrossSyncResult(table, key.toString('hex'), async () => valid)).resolves.toBeUndefined();
    await expect(verifyFilteredCrossSyncResult(table, key.toString('hex'), async () => invalid)).rejects.toThrow('与目标筛选范围不一致');
  });

  it('只有同键值不同的记录时仍可分页并读取两端完整字段', async () => {
    const store = new CrossEngineCompareSnapshots();
    const { snapshotId } = await store.capture('窗口一', 4, async () => ({
      tables: [{ source: '来自', target: '目标', fields: [{ source: 'id', target: 'id' }, { source: 'note', target: 'memo' }],
        compareKey: ['id'], equal: 0, sourceOnly: 0, targetOnly: 0, changed: 1 }],
      details: [{ source: { rows: [], formats: ['text', 'text'] }, target: { rows: [], formats: ['text', 'text'] },
        changed: [{ source: packCompareRow([hex('419'), null]), target: packCompareRow([hex('419'), hex(large)]), fieldIndexes: Uint8Array.of(1) }] }],
    }));
    const input = { ...first, snapshotId: snapshotId!, side: 'changed' as const };
    expect(store.page(input, '窗口一', 4)).toEqual({ groups: 1,
      records: [{ rowIndex: 0, copies: 1, values: ['419', null], shortened: [], fieldIndexes: [1] }] });
    expect(store.record({ ...input, rowIndex: 0 }, '窗口一', 4)).toEqual({ rowIndex: 0, copies: 1, values: ['419', null],
      change: { targetValues: ['419', large], fieldIndexes: [1] } });
    store.clear();
  });

  it('按差异组合分页，完整字段仍保留长文本、NULL、空串、二进制与重复次数', async () => {
    const store = new CrossEngineCompareSnapshots();
    const { snapshotId } = await store.capture('窗口一', 4, async () => compared());
    const input = { snapshotId: snapshotId!, ...first };
    const page = store.page(input, '窗口一', 4);
    expect(page.groups).toBe(crossEngineComparePageSize + 1);
    expect(page.records).toHaveLength(crossEngineComparePageSize);
    expect(page.records[0]).toEqual({ rowIndex: 0, copies: 2, values: ['0', '0x00ff', null, '', 'a'.repeat(63)], shortened: [4] });
    expect(store.record({ ...input, rowIndex: 0 }, '窗口一', 4)).toEqual({ rowIndex: 0, copies: 2, values: ['0', '0x00ff', null, '', large] });
    expect(store.page({ ...input, page: 1 }, '窗口一', 4).records.map(row => row.rowIndex)).toEqual([crossEngineComparePageSize]);
    expect(store.page({ ...input, side: 'target' }, '窗口一', 4)).toEqual({ groups: 0, records: [] });
    store.clear();
  });

  it('拒绝其他文档与新连接修订，并精确释放旧快照或超时快照', async () => {
    vi.useFakeTimers();
    const store = new CrossEngineCompareSnapshots();
    const older = (await store.capture('窗口一', 4, async () => compared())).snapshotId!;
    expect(() => store.page({ ...first, snapshotId: older }, '窗口二', 4)).toThrow('快照已失效');
    store.release(older, '窗口二');
    expect(store.page({ ...first, snapshotId: older }, '窗口一', 4).records.length).toBeGreaterThan(0);
    const active = (await store.capture('窗口一', 4, async () => compared())).snapshotId!;
    expect(() => store.page({ ...first, snapshotId: older }, '窗口一', 4)).toThrow('快照已失效');
    expect(() => store.page({ ...first, snapshotId: active }, '窗口一', 5)).toThrow('快照已失效');
    const idle = (await store.capture('窗口一', 5, async () => compared())).snapshotId!;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(() => store.page({ ...first, snapshotId: idle }, '窗口一', 5)).toThrow('快照已失效');
    store.clear();
  });

  it('只能用原窗口和原路线的快照选择增删改，写入值和键来自引擎', async () => {
    const store = new CrossEngineCompareSnapshots();
    const route = {
      direction: 'mysql-to-postgres',
      source: { connectionId: 'mysql', database: 'source' },
      target: { connectionId: 'postgres', database: 'target' },
      taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd',
    };
    const fields = [{ source: 'id', target: 'id' }, { source: 'note', target: 'memo' }];
    const input = crossEngineTransferCompareSchema.parse({
      ...route, tables: [{ source: 'feed', target: '"public"."archive"', fields, compareKey: ['id'] }],
    });
    const targetProof = { stamp: '目标身份', sourceStamp: '来源身份', target: { records: 2, bytes: 30, digest: '123' } };
    const completed: CompletedCrossEngineCompare = {
      input, syncKey: '证明密钥',
      tables: [{ ...input.tables[0], equal: 0, sourceOnly: 1, targetOnly: 1, changed: 1 }],
      details: [{ source: { rows: [packCompareRow([hex('2'), '00ff'])], formats: ['text', 'mysql-binary'] },
        target: { rows: [packCompareRow([hex('3'), hex('旧')])], formats: ['text', 'text'] }, sync: targetProof,
        changed: [{ source: packCompareRow([hex('1'), null]), target: packCompareRow([hex('1'), hex('旧')]), fieldIndexes: Uint8Array.of(1) }] }],
    };
    const { snapshotId } = await store.capture('窗口一', 4, async () => completed);
    const choice = { tableIndex: 0, side: 'source', rowIndex: 0 };
    const selection = { snapshotId, rows: [choice, { ...choice, side: 'changed' }, { ...choice, side: 'target' }] };
    const request = crossEngineSyncPreviewSchema.parse({ ...route, selection });
    expect(store.syncSelection(request, '窗口一', 4)).toEqual({
      input: { ...route, tables: [{ source: 'feed', target: '"public"."archive"', fields, mode: 'merge' }] },
      selection: { targetKey: '证明密钥', tables: [{ ...targetProof, keys: ['id'], rows: [['32', '00FF'], ['31', null]],
        before: [], deletions: [['33', hex('旧').toUpperCase()]], inserted: 1,
        updates: [{ fields: [1], records: [{ source: ['31', null], targetKey: ['31'] }] }] }] },
    });
    expect(() => store.syncSelection(request, '窗口二', 4)).toThrow('快照已失效');
    expect(() => store.syncSelection({ ...request, target: { ...request.target, database: '另一目标' } }, '窗口一', 4)).toThrow('快照已失效');
    expect(crossEngineSyncPreviewSchema.safeParse({ ...route, selection: { snapshotId, rows: [choice, choice] } }).success).toBe(false);
    expect(crossEngineSyncPreviewSchema.safeParse({ ...route, selection: { snapshotId, rows: [{ ...choice, side: 'target', values: ['33'] }] } }).success).toBe(false);
    store.release(snapshotId!, '窗口一');
    expect(() => store.syncSelection(request, '窗口一', 4)).toThrow('快照已失效');

    const filter = { mode: 'all' as const, rules: [{ column: 'id', operator: '=' as const, value: '2' }] };
    const filtered = crossEngineTransferCompareSchema.parse({ ...route, tables: [{ ...input.tables[0], filter, targetFilter: filter }] });
    const filteredId = (await store.capture('窗口一', 4, async () => ({ ...completed, input: filtered, syncKey: '证明密钥',
      details: [{ ...completed.details[0], sync: { ...targetProof, targetFilter: filter } }] }))).snapshotId!;
    const onlySource = { ...request, selection: { snapshotId: filteredId, rows: [{ ...choice, side: 'source' as const }] } };
    expect(store.syncSelection(onlySource, '窗口一', 4).selection.tables[0].inserted).toBe(1);
    const table = store.syncSelection({ ...request, selection: { ...request.selection, snapshotId: filteredId } }, '窗口一', 4).selection.tables[0];
    expect(table.targetFilter).toEqual(filter);
    expect(table.before).toEqual([['31', hex('旧').toUpperCase()]]);
    expect(table.deletions).toEqual([['33', hex('旧').toUpperCase()]]);
    store.clear();
  });

  it('跨页补选保留其它表与类别，按预览预算计入筛选更新的目标原值', async () => {
    const store = new CrossEngineCompareSnapshots();
    const fields = [{ source: 'id', target: 'id' }, { source: 'note', target: 'note' }];
    const filter = { mode: 'all' as const, rules: [{ column: 'scope', operator: '=' as const, value: '启用' }] };
    const route = { source: { connectionId: 'postgres', database: 'source' }, target: { connectionId: 'mysql', database: 'target' },
      taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd' };
    const input = crossEngineTransferCompareSchema.parse({ ...route, tables: [
      { source: '"public"."feed"', target: 'feed', fields, compareKey: ['id'], targetFilter: filter },
      { source: '"public"."other"', target: 'other', fields, compareKey: ['id'] },
    ] });
    const proof = { stamp: '目标身份', sourceStamp: '来源身份', target: { records: 2, bytes: 30, digest: '123' } };
    const formats = ['text', 'text'] as const;
    const { snapshotId } = await store.capture('窗口一', 4, async () => ({
      tables: [{ ...input.tables[0], equal: 0, sourceOnly: 110, targetOnly: 1, changed: 2 },
        { ...input.tables[1], equal: 0, sourceOnly: 2, targetOnly: 0, changed: 0 }],
      details: [{
        source: { formats: [...formats], rows: Array.from({ length: 110 }, (_, index) => packCompareRow([hex(String(index + 10)), null])) },
        target: { formats: [...formats], rows: [packCompareRow([hex('5'), ''])] },
        changed: [
          { source: packCompareRow([hex('1'), '61'.repeat(640 * 1024)]), target: packCompareRow([hex('1'), '62'.repeat(370 * 1024)]), fieldIndexes: Uint8Array.of(1) },
          { source: packCompareRow([hex('2'), hex('新')]), target: packCompareRow([hex('2'), hex('原')]), fieldIndexes: Uint8Array.of(1) },
        ],
        sync: { ...proof, targetFilter: filter },
      }, {
        source: { formats: [...formats], rows: [packCompareRow([hex('1'), '63'.repeat(32 * 1024)]), packCompareRow([hex('12'), null])] },
        target: { formats: [...formats], rows: [] }, sync: proof,
      }],
      input, syncKey: '证明密钥',
    }));
    const other = { tableIndex: 1, side: 'source' as const, rowIndex: 0 };
    const deleteOne = { tableIndex: 0, side: 'target' as const, rowIndex: 0 };
    const far = { tableIndex: 0, side: 'source' as const, rowIndex: 109 };
    const request = crossEngineCompareFillSchema.parse({ snapshotId, tableIndex: 0, side: 'source', selected: [other, deleteOne, far] });
    const filled = store.fillSelection(request, '窗口一', 4);
    expect(filled.added).toEqual(Array.from({ length: 97 }, (_, rowIndex) => ({ tableIndex: 0, side: 'source', rowIndex })));
    expect(filled.remaining).toBe(12);
    expect(store.fillSelection({ ...request, selected: [...request.selected, ...filled.added] }, '窗口一', 4)).toEqual({ added: [], remaining: 12 });
    const filtered = { ...request, keySearch: '11' };
    expect(validateCommand('mysql.dataTransfer.crossCompareFillSelection', filtered)).toEqual(filtered);
    expect(store.fillSelection(filtered, '窗口一', 4)).toEqual({
      added: [1, ...Array.from({ length: 9 }, (_, index) => index + 100)].map(rowIndex => ({ tableIndex: 0, side: 'source', rowIndex })), remaining: 0,
    });
    expect(store.fillSelection({ ...filtered, keySearch: '不存在的键' }, '窗口一', 4)).toEqual({ added: [], remaining: 0 });
    const review = crossEngineCompareSelectionPageSchema.parse({ snapshotId, rows: [...request.selected, ...filled.added], page: 0 });
    const firstPage = store.selectionPage(review, '窗口一', 4);
    expect(firstPage).toHaveLength(crossEngineComparePageSize);
    expect(firstPage.slice(0, 3)).toEqual([
      { ...other, copies: 1, values: ['1', 'c'.repeat(64)], shortened: [1] },
      { ...deleteOne, copies: 1, values: ['5', ''], shortened: [] },
      { ...far, copies: 1, values: ['119', null], shortened: [] },
    ]);
    expect(store.selectionPage({ ...review, page: 4 }, '窗口一', 4).map(row => row.rowIndex))
      .toEqual(Array.from({ length: 20 }, (_, index) => 77 + index));
    expect(() => store.selectionPage({ ...review, rows: [other], page: 1 }, '窗口一', 4)).toThrow('已选差异页超出范围');
    expect(() => store.selectionPage(review, '窗口二', 4)).toThrow('快照已失效');
    expect(validateCommand('mysql.dataTransfer.crossCompareSelectionPage', review)).toEqual(review);
    expect(() => validateCommand('mysql.dataTransfer.crossCompareSelectionPage', { ...review, rows: [far, far] })).toThrow();

    const changed = { ...request, side: 'changed' as const, selected: [other, deleteOne] };
    const small = { tableIndex: 0, side: 'changed' as const, rowIndex: 1 };
    const large = { ...small, rowIndex: 0 };
    expect(store.fillSelection(changed, '窗口一', 4)).toEqual({ added: [small], remaining: 1 });
    const priorValue = { query: '原', fieldIndex: 1, endpoint: 'target' as const };
    expect(store.fillSelection({ ...changed, valueSearch: priorValue }, '窗口一', 4)).toEqual({ added: [small], remaining: 0 });
    expect(store.fillSelection({ ...changed, valueSearch: priorValue, changedFieldIndex: 1 }, '窗口一', 4))
      .toEqual({ added: [small], remaining: 0 });
    expect(store.fillSelection({ ...changed, valueSearch: priorValue, changedFieldIndex: 0 }, '窗口一', 4))
      .toEqual({ added: [], remaining: 0 });
    expect(store.fillSelection({ ...changed, valueSearch: { ...priorValue, endpoint: 'source' } }, '窗口一', 4))
      .toEqual({ added: [], remaining: 0 });
    const preview = (rows: unknown[]) => crossEngineSyncPreviewSchema.parse({ ...route, selection: { snapshotId, rows } });
    expect(store.syncSelection(preview([...changed.selected, small]), '窗口一', 4).selection.tables[1].before).toEqual([['32', hex('原').toUpperCase()]]);
    expect(() => store.syncSelection(preview([...changed.selected, large]), '窗口一', 4)).toThrow('所选差异超过 1 MiB');
    expect(() => store.fillSelection({ ...changed, selected: [...changed.selected, { ...other, rowIndex: 2 }] }, '窗口一', 4)).toThrow('所选差异记录不存在');
    expect(() => store.fillSelection(changed, '窗口二', 4)).toThrow('快照已失效');
    expect(validateCommand('mysql.dataTransfer.crossCompareFillSelection', request)).toEqual(request);
    expect(() => validateCommand('mysql.dataTransfer.crossCompareFillSelection', { ...request, selected: [other, other] })).toThrow();
    expect(() => validateCommand('mysql.dataTransfer.crossCompareFillSelection', { ...request, selected: [{ ...other, bytes: 0 }] })).toThrow();
    const batch = crossEngineCompareBatchSelectionSchema.parse({ snapshotId, tableIndexes: [1, 0], category: 'writes',
      mode: 'add', selected: [deleteOne, far], keySearch: '12' });
    expect(validateCommand('mysql.dataTransfer.crossCompareBatchSelection', batch)).toEqual(batch);
    const added = [{ tableIndex: 0, side: 'source', rowIndex: 2 }, { tableIndex: 0, side: 'source', rowIndex: 102 },
      { tableIndex: 1, side: 'source', rowIndex: 1 }];
    expect(store.batchSelection(batch, '窗口一', 4)).toEqual({ added, removed: [], matched: 3, remaining: 0 });
    const full = store.batchSelection({ ...batch, keySearch: undefined, selected: [deleteOne] }, '窗口一', 4);
    expect(full).toEqual({ added: Array.from({ length: 99 }, (_, rowIndex) => ({ tableIndex: 0, side: 'source', rowIndex })),
      removed: [], matched: 114, remaining: 15 });
    const selectedAcross = crossEngineCompareBatchSelectionSchema.parse({ ...batch, mode: 'remove', tableIndexes: [0],
      selected: [...batch.selected, ...added] });
    expect(store.batchSelection(selectedAcross, '窗口一', 4)).toEqual({ added: [], removed: added.slice(0, 2), matched: 2, remaining: 2 });
    expect(store.batchSelection({ ...batch, keySearch: undefined, valueSearch: { query: '原' } }, '窗口一', 4))
      .toEqual({ added: [small], removed: [], matched: 1, remaining: 0 });
    expect(store.batchSelection({ ...batch, mode: 'remove', selected: [deleteOne, small, far], keySearch: undefined, valueSearch: { query: '原' } }, '窗口一', 4))
      .toEqual({ added: [], removed: [small], matched: 1, remaining: 1 });
    const byChangedField = crossEngineCompareBatchSelectionSchema.parse({ ...batch, category: 'changed', keySearch: undefined,
      valueSearch: { query: '原' }, changedFieldSearch: 'NoTe' });
    expect(store.batchSelection(byChangedField, '窗口一', 4)).toEqual({ added: [small], removed: [], matched: 1, remaining: 0 });
    expect(store.batchSelection({ ...byChangedField, changedFieldSearch: 'id' }, '窗口一', 4))
      .toEqual({ added: [], removed: [], matched: 0, remaining: 0 });
    expect(() => validateCommand('mysql.dataTransfer.crossCompareBatchSelection', { ...byChangedField, category: 'writes' })).toThrow('按变化字段批选须选择同键值不同');
    const overBudget = { ...selectedAcross, selected: [other, large], keySearch: '1' };
    expect(store.batchSelection(overBudget, '窗口一', 4).removed).toEqual([large]);
    expect(() => store.batchSelection({ ...overBudget, mode: 'add' }, '窗口一', 4)).toThrow('所选差异超过 1 MiB');
    expect(() => store.batchSelection({ ...batch, tableIndexes: [0, 2] }, '窗口一', 4)).toThrow('须按键核对');
    expect(() => store.batchSelection(batch, '窗口二', 4)).toThrow('快照已失效');
    expect(() => validateCommand('mysql.dataTransfer.crossCompareBatchSelection', { ...batch, tableIndexes: [0, 0] })).toThrow();
    expect(() => validateCommand('mysql.dataTransfer.crossCompareBatchSelection', { ...batch, category: 'all' })).toThrow();
    expect(() => store.fillSelection(changed, '窗口一', 5)).toThrow('快照已失效');
    expect(() => store.batchSelection(batch, '窗口一', 4)).toThrow('快照已失效');
    store.clear();
  });
});
