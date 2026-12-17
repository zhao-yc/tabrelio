import { describe, expect, it, vi } from 'vitest';
import type { PostgresConnection } from '../../src/engine/postgres/connection';
import { postgresCompareKeyScope, readPostgresCompareKeys } from '../../src/engine/postgres/compareKeys';
import { comparePostgresSnapshots } from '../../src/engine/postgres/dataCompare';
import { selectDataSyncRows } from '../../src/shared/dataCompareSyncSelection';
import { postgresDataSyncPreviewSchema } from '../../src/shared/postgresDataCompare';

describe('PostgreSQL 表数据比较', () => {
  const columns = [{ name: 'id', type: 'numeric' }, { name: 'bytes', type: 'bytea' }, { name: 'note', type: 'text' }];
  const keys = ['id'];
  const bytes = { type: 'binary', base64: 'AP+A' } as const;

  it('局部更新保留目标字段原值和完整旧行，并拒绝越过勾选记录或字段范围', () => {
    const rows = [{ before: ['目标备注', '1', null, '未映射'], after: ['1', bytes, '来源备注'] }, { after: ['2', null, '新增'] }];
    const fields = ['id', 'bytes', 'note'], original = ['note', 'id', 'bytes', 'local'];
    const layout = { columns: fields, originalColumns: original, writableFields: [1, 2] };
    const request = postgresDataSyncPreviewSchema.parse({ snapshotId: '6330ef64-4583-4bea-af7f-8aa6dd1daf42',
      selected: [0, 1], updateFields: [{ rowIndex: 0, fields: [1] }] });
    const result = selectDataSyncRows(rows, request.selected, request.updateFields, layout, 1024);
    expect(result).toEqual([{ before: rows[0].before, after: ['1', bytes, '目标备注'], updateFields: [1] }, rows[1]]);
    expect(result[0].before).toBe(rows[0].before);
    expect(rows[0].after[2]).toBe('来源备注');
    expect(() => selectDataSyncRows(rows, [0], [{ rowIndex: 0, fields: [0] }], layout, 1024)).toThrow('可写差异');
    expect(() => selectDataSyncRows(rows, [1], [{ rowIndex: 1, fields: [1] }], layout, 1024)).toThrow('可写差异');
    expect(() => postgresDataSyncPreviewSchema.parse({ ...request, selected: [1] })).toThrow('已勾选的差异');
  });

  it('按精确数值键匹配并保留小数形式、字节及空值差异', () => {
    const result = comparePostgresSnapshots(
      { filtered: { columns, keys, rows: [['9007199254740993.00', bytes, null], ['2', null, '左']] } },
      { filtered: { columns, keys, rows: [['9007199254740993.0', { ...bytes }, ''], ['3', null, '右']] } }, false,
    );
    expect(result.counts).toEqual({ 'source-only': 1, 'target-only': 1, different: 1 });
    expect(result.differences.find(row => row.kind === 'different')).toEqual({
      kind: 'different', key: ['9007199254740993.00'],
      cells: [
        { column: 0, source: '9007199254740993.00', target: '9007199254740993.0' },
        { column: 2, source: null, target: '' },
      ],
    });
  });

  it('拒绝无损表示仍重复的主键及声明类型不一致', () => {
    const original = { columns, keys, rows: [['1', null, null]] };
    expect(() => comparePostgresSnapshots({ filtered: original },
      { filtered: { columns, keys, rows: [['1.0', null, null], ['1.00', null, null]] } }, true))
      .toThrow('重复的主键');
    expect(() => comparePostgresSnapshots({ filtered: original },
      { filtered: { ...original, columns: [{ name: 'id', type: 'text' }, ...columns.slice(1)] } }, true))
      .toThrow('声明类型须一致');
  });

  it('两侧主键声明顺序不同时仍按同一字段顺序汇集精确键', () => {
    const left = { columns, keys: ['id', 'bytes'], rows: [['9007199254740993.00', bytes, null]] };
    const right = { columns, keys: ['bytes', 'id'], rows: [['9007199254740993.0', { ...bytes }, '另侧']] };
    const scope = postgresCompareKeyScope(left, right, false);
    expect(scope?.rightKeys).toEqual(['id', 'bytes']);
    expect([...scope!.values]).toEqual([['["9007199254740993",{"type":"binary","base64":"AP+A"}]', ['9007199254740993.0', bytes]]]);
  });

  it('回读以原输出匹配非内置文本键，并保留同键重复行给上层拦截', async () => {
    const columns = [{ name: 'id', type: 'numeric' }, { name: 'payload', type: 'json' }, { name: 'bytes', type: 'bytea' }];
    const exact = { c0: '41.00', c1: '{"x":1}', c2: bytes };
    const scope = postgresCompareKeyScope({ columns, keys: ['id', 'payload', 'bytes'], rows: [['41.0', '{"x":1}', bytes]] },
      { columns, keys: ['id', 'payload', 'bytes'], rows: [] }, false);
    const query = vi.fn().mockResolvedValue({ columns, truncated: false, rows: [exact, { ...exact }, { ...exact, c1: '{"x": 1}' }] });
    const connection = { query } as unknown as PostgresConnection;
    expect(await readPostgresCompareKeys(connection, { relation: 'ONLY "public"."table"', columns,
      keys: ['id', 'payload', 'bytes'], scope: scope!.values })).toEqual([exact, exact]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining(`pg_catalog.format('%s', "payload") COLLATE pg_catalog."C" = $3`),
      [10001, '41.0', '{"x":1}', Buffer.from(bytes.base64, 'base64')], { rows: 10000, bytes: 8 * 1024 * 1024 });
  });

  it('SQL_ASCII 保留有界扫描和客户端解码后的精确匹配', async () => {
    const columns = [{ name: 'code', type: 'text' }], keys = ['code'];
    const query = vi.fn().mockResolvedValue({ columns, truncated: false, rows: [{ c0: '�' }, { c0: 'outside' }] });
    const connection = { query, serverEncoding: 'SQL_ASCII' } as unknown as PostgresConnection;
    const scope = new Map([['["�"]', ['�']]]);
    expect(await readPostgresCompareKeys(connection, { relation: 'ONLY "public"."table"', columns, keys, scope })).toEqual([{ c0: '�' }]);
    expect(query).toHaveBeenCalledWith('SELECT "code" FROM ONLY "public"."table" LIMIT $1',
      [10001], { rows: 10000, bytes: 8 * 1024 * 1024 });
  });
});
