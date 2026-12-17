import { describe, expect, it } from 'vitest';
import { batchPreviewFilterSchema, batchSyncLimits, batchSyncPreviewRow, batchSyncTargetColumn, createBatchPreviewMatcher, createBatchSyncPreviewWindow, requireBatchSyncSelection, resolveBatchSyncSelection,
  selectBatchSyncGroups, type BatchSyncPreview } from '../../src/shared/dataCompareBatchSync';
import { displayServerCompareValue, displaySqliteCompareValue } from '../../src/shared/dataCompareValues';
import type { CellValue } from '../../src/shared/contracts';
import { validateCommand } from '../../src/shared/validation';

const tables: BatchSyncPreview<string>['tables'] = [
  { table: 'a', confirmation: 'main.a', counts: { insert: 1, update: 0, delete: 1 },
    rows: [{ action: 'insert', key: ['1'], cells: [], writeBytes: 10 }, { action: 'delete', key: ['2'], cells: [], writeBytes: 12 }] },
  { table: 'b', confirmation: 'main.b', counts: { insert: 0, update: 1, delete: 1 },
    rows: [{ action: 'delete', key: ['3'], cells: [], writeBytes: 14 }, { action: 'update', key: ['4'], cells: [], writeBytes: 16 }] },
];

describe('多表预览的差异选择', () => {
  it('保留原顺序，按实选目标重新生成确认文字和操作计数', () => {
    expect(resolveBatchSyncSelection(tables, [3, 0])).toEqual({
      groups: [{ tableIndex: 0, rows: [0], counts: { insert: 1, update: 0, delete: 0 } },
        { tableIndex: 1, rows: [1], counts: { insert: 0, update: 1, delete: 0 } }],
      counts: { insert: 1, update: 1, delete: 0 }, rowCount: 2, writeBytes: 27, confirmation: 'main.a 等 2 张表',
    });
    expect(resolveBatchSyncSelection(tables, [3]).confirmation).toBe('main.b');
    expect(resolveBatchSyncSelection(tables, []).confirmation).toBe('');
    expect(resolveBatchSyncSelection(tables).counts).toEqual({ insert: 1, update: 1, delete: 2 });
    expect(() => resolveBatchSyncSelection(tables, [4])).toThrow('已失效');
    expect(() => resolveBatchSyncSelection(tables, [1, 1])).toThrow('重复');
  });

  it('各驱动只接受预览序号，原单表合同不接受批次选择', () => {
    const id = '31f0759b-9e09-4eb3-ac92-a1b50f6000d3';
    const base = { previewId: id, taskId: id, confirmation: 'main.b' };
    for (const command of ['sqlite.compareSync.batchApply', 'postgres.compareData.batchApply', 'mysql.compareData.batchApply'] as const) {
      expect(validateCommand(command, { ...base, selected: [1999] })).toEqual({ ...base, selected: [1999] });
      for (const selected of [[], [0, 0], [-1], [2000], ['1'], [{ key: '4' }], Array.from({ length: 101 }, (_, index) => index)])
        expect(() => validateCommand(command, { ...base, selected })).toThrow();
    }
    expect(() => validateCommand('sqlite.compareSync.apply', { ...base, selected: [3] })).toThrow();
  });

  it('把原预览序号的字段选择分配给各表，保持目标旧值并复核整个批次预算', () => {
    const columns = ['id', 'note', 'flag'], writableFields = [1, 2];
    const layout = () => ({ columns, writableFields });
    const makeRow = (key: string, note: string) => ({ before: [key, note, '旧标记'], after: [key, '新备注', '新标记'] });
    const details = (row: ReturnType<typeof makeRow>) => batchSyncPreviewRow('update', { key: [row.before[0]], cells: [
      { column: 1, source: row.after[1], target: row.before[1] }, { column: 2, source: row.after[2], target: row.before[2] },
    ] }, columns, row, undefined, layout());
    const group = (name: string, rows: ReturnType<typeof makeRow>[]) => ({ table: name, confirmation: name,
      counts: { insert: 0, update: rows.length, delete: 0 }, rows: rows.map(details) });
    const a = [makeRow('1', '甲旧备注')], b = [makeRow('2', '乙旧备注'), makeRow('3', '丙旧备注')];
    const tables = [group('a', a), group('b', b)];
    const updateFields = [{ rowIndex: 0, fields: [2] }, { rowIndex: 2, fields: [1] }];
    const selection = requireBatchSyncSelection(tables, [2, 0], updateFields);
    expect(selection.groups.map(({ updateFields }) => updateFields)).toEqual([[{ rowIndex: 0, fields: [2] }], [{ rowIndex: 1, fields: [1] }]]);
    const planned = selectBatchSyncGroups([{ rows: a }, { rows: b }], selection, layout);
    expect(selection.projectedWriteBytes).toBe(Buffer.byteLength(JSON.stringify(planned.flatMap(group => group.rows))));
    expect(planned.map(group => group.rows[0].after)).toEqual([['1', '甲旧备注', '新标记'], ['3', '新备注', '旧标记']]);
    expect(planned[1].rows[0].before).toBe(b[1].before);
    expect(() => requireBatchSyncSelection(tables, [0], updateFields)).toThrow('已勾选');
    expect(() => requireBatchSyncSelection(tables, [0], [{ rowIndex: 0, fields: [0] }])).toThrow('可写差异');

    const large = 'x'.repeat(260 * 1024), originals = [makeRow('1', large), makeRow('2', large)];
    const heavyTables = originals.map((row, index) => group(String(index), [row]));
    const masks = [{ rowIndex: 0, fields: [2] }, { rowIndex: 1, fields: [2] }];
    expect(() => requireBatchSyncSelection(heavyTables, [0, 1], masks)).toThrow('写入证据超过 1 MiB');
    const heavy = resolveBatchSyncSelection(heavyTables, [0, 1], masks);
    expect(() => selectBatchSyncGroups(originals.map(row => ({ rows: [row] })), heavy, layout)).toThrow('写入证据超过 1 MiB');
  });

  it('三个批量预览入口接受候选偏移，写入入口不接受偏移', () => {
    const taskId = '31f0759b-9e09-4eb3-ac92-a1b50f6000d3';
    const base = { pairs: [{ source: 'a', target: 'b' }], actions: ['insert'], taskId };
    const network = { ...base, source: { connectionId: 'left', database: 'db' }, target: { connectionId: 'right', database: 'db' } };
    for (const [command, input] of [
      ['sqlite.compareSync.batchPreview', { ...base, sourceConnectionId: 'left', targetConnectionId: 'right' }],
      ['postgres.compareData.batchPreview', network],
      ['mysql.compareData.batchPreview', network],
    ] as const) {
      const candidateFilter = { table: 'main.b', action: 'insert', key: '22000' };
      expect(validateCommand(command, { ...input, windowOffset: 2000, candidateFilter }))
        .toEqual({ ...input, windowOffset: 2000, candidateFilter });
      const byField = { table: '', action: '', key: '', changedField: '目标字段', valueSearch: { side: 'target', mode: 'null', field: '目标字段' } };
      expect(validateCommand(command, { ...input, candidateFilter: byField })).toEqual({ ...input, candidateFilter: byField });
      for (const windowOffset of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '2000'])
        expect(() => validateCommand(command, { ...input, windowOffset })).toThrow();
      expect(() => validateCommand(command, { ...input, candidateFilter: { ...candidateFilter, sql: 'SELECT 1' } })).toThrow();
      expect(() => validateCommand(command, { ...input, candidateFilter: { table: '', action: '', key: '  ' } })).toThrow();
    }
    expect(() => validateCommand('sqlite.compareSync.batchApply', { previewId: taskId, taskId, confirmation: 'main.b', windowOffset: 1 })).toThrow();
  });

  it('按映射后的目标字段名与指定侧原值查找，区分空值、缺行及字节大小写', () => {
    const mapping = [{ source: 'id', target: 'id', key: true }, { source: 'left_note', target: '目标备注', key: false },
      { source: 'payload', target: '字节', key: false }];
    const columns = mapping.map(({ source }) => source);
    const cells = [{ column: 1, source: null, target: '' },
      { column: 2, source: { type: 'binary' as const, base64: 'AP8=' }, target: 'NULL' }];
    const target = ({ column }: { column: number }) => batchSyncTargetColumn(columns, column, mapping);
    const base = { table: '', key: '', action: '' } as const;
    const filter = (options: { changedField?: string; valueSearch?: { side: string; mode: string; query?: string; field?: string } }) =>
      createBatchPreviewMatcher(batchPreviewFilterSchema.parse({ ...base, ...options }), displaySqliteCompareValue);
    expect(filter({ changedField: '目标备注', valueSearch: { field: '字节', side: 'source', mode: 'contains', query: 'AP8=' } })
      ('表', 'update', [], cells, target)).toBe(true);
    expect(filter({ changedField: 'left_note' })('表', 'update', [], cells, target)).toBe(false);
    expect(filter({ changedField: '目标备注' })('表', 'insert', [], cells, target)).toBe(false);
    expect(filter({ valueSearch: { side: 'source', mode: 'contains', query: 'ap8=' } })('表', 'update', [], cells, target)).toBe(false);
    expect(filter({ valueSearch: { side: 'target', mode: 'null' } })('表', 'update', [], cells, target)).toBe(false);
    expect(filter({ valueSearch: { side: 'target', mode: 'empty' } })('表', 'update', [], cells, target)).toBe(true);
    expect(filter({ valueSearch: { side: 'source', mode: 'null' } })('表', 'update', [], cells, target)).toBe(true);
    expect(filter({ valueSearch: { side: 'target', mode: 'null' } })('表', 'insert', [], [{ column: 1, source: null }], target)).toBe(false);
    expect(batchPreviewFilterSchema.safeParse({ ...base, action: 'insert', changedField: '目标备注' }).success).toBe(false);
    expect(batchPreviewFilterSchema.safeParse({ ...base, valueSearch: { side: 'target', mode: 'contains' } }).success).toBe(false);
    expect(batchPreviewFilterSchema.safeParse({ ...base, valueSearch: { side: 'target', mode: 'null', query: 'NULL' } }).success).toBe(false);
  });

  it('全范围查找用准确表名和操作，联合键按显示的数值、文本及字节匹配', () => {
    const sqlite = createBatchPreviewMatcher({ table: 'B', action: 'insert', key: '  9223372036854775807 / text "miXeD"  ' },
      displaySqliteCompareValue);
    const key = [{ type: 'integer' as const, value: '9223372036854775807' }, 'Mixed'];
    expect(sqlite('B', 'insert', key)).toBe(true);
    expect(sqlite('b', 'insert', key)).toBe(false);
    expect(sqlite('B', 'update', key)).toBe(false);
    expect(sqlite('B', 'insert', [{ type: 'integer', value: '9223372036854775806' }, 'Mixed'])).toBe(false);
    for (const dialect of ['postgres', 'mysql'] as const) {
      const matches = createBatchPreviewMatcher<CellValue>({ table: '', action: '', key: '"mixed" / ' +
        (dialect === 'postgres' ? 'bytea' : '字节') + ' base64 ap8=' }, value => displayServerCompareValue(value, dialect));
      expect(matches('table', 'delete', ['Mixed', { type: 'binary', base64: 'AP8=' }])).toBe(true);
      expect(matches('table', 'delete', ['Mixed', { type: 'binary', base64: 'AAg=' }])).toBe(false);
    }
  });

  it('字段详情保留两侧的异名字段、空值与缺行', () => {
    const detail = batchSyncPreviewRow('insert', { key: ['1'], cells: [{ column: 0, source: '1' }, { column: 1, source: null }] },
      ['id', 'value'], { after: ['1', '中文'] },
      [{ source: 'id', target: '编号', key: true }, { source: 'value', target: '载荷', key: false }]);
    expect(detail.writeBytes).toBe(Buffer.byteLength(JSON.stringify({ after: ['1', '中文'] })) + 1);
    expect(detail.cells).toEqual([
      { sourceColumn: 'id', targetColumn: '编号', source: '1', target: undefined },
      { sourceColumn: 'value', targetColumn: '载荷', source: null, target: undefined },
    ]);
  });

  it('候选和提交分别计量，超过 100 行时仍可领取原预览靠后的少量记录', () => {
    const row = tables[0].rows[0];
    const large = [{ ...tables[0], rows: Array.from({ length: 125 }, () => row) }];
    expect(requireBatchSyncSelection(large, [124]).groups[0].rows).toEqual([124]);
    expect(() => requireBatchSyncSelection(large)).toThrow('100 条');
    expect(() => requireBatchSyncSelection(large, [125])).toThrow('已失效');
    const heavy = [{ ...tables[0], rows: [{ ...row, writeBytes: batchSyncLimits.writeBytes }, row] }];
    expect(() => requireBatchSyncSelection(heavy, [0])).toThrow('1 MiB');
    expect(requireBatchSyncSelection(heavy, [1]).rowCount).toBe(1);
  });

  it('计入所有候选，上一段和下一段各自只生成对应区间的证据', () => {
    const row = tables[0].rows[0];
    const first = createBatchSyncPreviewWindow();
    let built = 0;
    const total = batchSyncLimits.candidates + 3;
    for (let index = 0; index < total; index++) first.include(() => { built++; return row; });
    expect(built).toBe(batchSyncLimits.candidates);
    expect(first.range()).toEqual({ total, start: 0, end: batchSyncLimits.candidates, oversized: 0, nextOffset: batchSyncLimits.candidates });
    const next = createBatchSyncPreviewWindow(first.range()!.nextOffset);
    const kept = Array.from({ length: total }, (_, index) => next.include(() => ({ ...row, key: [String(index)] }))).filter(Boolean);
    expect(kept.map(item => item?.key[0])).toEqual(['2000', '2001', '2002']);
    expect(next.range()).toEqual({ total, start: 2000, end: total, oversized: 0 });
  });

  it('候选段先触及字节上限时可换段，单条超限和已失效的偏移有明确信息', () => {
    const row = tables[0].rows[0];
    const half = { ...row, writeBytes: batchSyncLimits.previewBytes / 2 };
    const oversized = { ...row, writeBytes: batchSyncLimits.previewBytes };
    const preview = createBatchSyncPreviewWindow();
    expect(preview.include(() => oversized)).toBeUndefined();
    expect(preview.include(() => half)).toBe(half);
    expect(preview.include(() => half)).toBeUndefined();
    expect(preview.range()).toEqual({ total: 3, start: 0, end: 2, oversized: 1, nextOffset: 2 });
    const empty = createBatchSyncPreviewWindow(20);
    expect(empty.include(() => row)).toBeUndefined();
    expect(empty.range()).toEqual({ total: 1, start: 1, end: 1, oversized: 0 });
    const normal = createBatchSyncPreviewWindow();
    expect(normal.include(() => row)).toBe(row);
    expect(normal.range()).toBeUndefined();
  });
});
