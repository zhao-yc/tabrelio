import { describe, expect, it } from 'vitest';
import type { QueryResult } from '../../src/shared/contracts';
import type { PostgresTableColumn, PostgresTablePage } from '../../src/shared/postgresTable';
import { captureMysqlQueryTransfer, capturePostgresQueryTransfer, capturePostgresRecordTransfer, captureSqliteQueryTransfer, captureSqliteTableTransfer } from '../../src/renderer/postgresRecordTransfer';
import { networkQueryTransferData, networkQueryTransferSource, networkTableTransferSource, networkTransferData } from '../../src/renderer/networkQueryTransfer';

const source = { connectionId: 'source', label: '源连接', title: '源查询', result: 1 };

describe('复制暂存查询结果到网络表', () => {
  it('投影精确 PostgreSQL 原值和字节，标记不能安全写入数值列的字段', () => {
    const result: QueryResult = { columns: ['NUMERIC', 'BYTEA', 'DOUBLE PRECISION', 'TEXT'].map((type, index) => ({
      key: 'c' + index, name: index < 2 ? '同名' : '字段' + index, type,
    })), rows: [{ c0: '9007199254740993.00000000000000000001', c1: { type: 'binary', base64: 'AP8=' }, c2: 'NaN', c3: '-0' }],
    truncated: true, statement: 'SELECT 精确数据', elapsedMs: 1 };
    const captured = capturePostgresQueryTransfer(source, result, result.columns);
    const transfer = networkQueryTransferData(captured);
    expect(transfer.data).toEqual({ columns: result.columns.map(({ key, name }) => ({ key, name })), rows: result.rows, truncated: true });
    expect([...transfer.textOnly]).toEqual(['c2']);
  });

  it.each(['mysql', 'mariadb'] as const)('%s 查询结果可作为网络表写入来源，并保留浮点特殊值文本约束', dialect => {
    const columns = [{ key: 'c0', name: '浮点', type: 'DOUBLE' }, { key: 'c1', name: '文本', type: 'VARCHAR' }];
    const result: QueryResult = { columns, rows: [{ c0: 'NaN', c1: '-0' }, { c0: -0, c1: '正常' }], truncated: false, statement: 'SELECT', elapsedMs: 1 };
    const captured = captureMysqlQueryTransfer(source, dialect, result, columns);
    expect(networkQueryTransferSource(captured)).toMatchObject({ dialect });
    const transfer = networkQueryTransferData(captured);
    expect(transfer.data).toEqual({ columns: columns.map(({ key, name }) => ({ key, name })), rows: [{ c0: 'NaN', c1: '-0' }, { c0: '-0', c1: '正常' }], truncated: false });
    expect([...transfer.textOnly]).toEqual(['c0']);
  });

  it('PostgreSQL 表页勾选快照可作为网络表来源，并保留数值原文', () => {
    const columns: PostgresTableColumn[] = [
      { key: 'c0', name: '金额', type: 'numeric(40,18)', nullable: true, defaultValue: false, generated: false, primary: false, binary: false },
      { key: 'c1', name: '字节', type: 'bytea', nullable: true, defaultValue: false, generated: false, primary: false, binary: true },
    ];
    const page: PostgresTablePage = { exportToken: 'page', columns, rows: [{ c0: '9007199254740993.000000000000000001', c1: { type: 'binary', base64: 'AP8=' } }], capabilities: { insert: false, update: false, delete: false }, hasNext: false, truncated: false, order: 'unstable', relationKind: 'r' };
    const captured = capturePostgresRecordTransfer({ connectionId: 'source', database: '源库', table: '源表', label: '源连接' }, page, columns, new Set([0]));
    expect(networkTableTransferSource(captured)).toMatchObject({ table: '源表' });
    const transfer = networkTransferData(captured);
    expect(transfer.data).toEqual({ columns: columns.map(({ key, name }) => ({ key, name })), rows: [{ c0: '9007199254740993.000000000000000001', c1: { type: 'binary', base64: 'AP8=' } }], truncated: false });
    expect([...transfer.textOnly]).toEqual([]);
  });

  it('SQLite 表页勾选快照可作为网络表来源，并按逐格存储类识别负零', () => {
    const columns = [{ key: 'amount', name: '金额', type: 'SQLITE' }, { key: 'note', name: '备注', type: 'SQLITE' }];
    const captured = captureSqliteTableTransfer({ connectionId: 'sqlite', database: 'main', table: 'source', label: 'SQLite' },
      { columns, rows: [{ amount: '-0', note: '文本' }], truncated: false }, columns, ['rt']);
    expect(networkTableTransferSource(captured)).toMatchObject({ table: 'source', dialect: 'sqlite' });
    const transfer = networkTransferData(captured);
    expect(transfer.data.rows).toEqual([{ amount: '-0', note: '文本' }]);
    expect([...transfer.textOnly]).toEqual(['amount']);
  });

  it('根据 SQLite 逐格存储类区分负零、同原文文本、空字节和 NULL', () => {
    const result: QueryResult = { columns: ['real', 'text', 'raw', 'nullable'].map((name, index) => ({ key: 'c' + index, name, type: 'SQLITE' })),
      rows: [{ c0: '-0', c1: '-0', c2: { type: 'binary', base64: '' }, c3: null }],
      sqliteStorage: { version: 1, rows: ['rtbn'] }, truncated: false, statement: '', elapsedMs: 1 };
    const captured = captureSqliteQueryTransfer(source, result);
    const transfer = networkQueryTransferData(captured);
    expect(transfer.data.rows).toEqual(result.rows);
    expect([...transfer.textOnly]).toEqual(['c0']);
    expect(() => networkQueryTransferData({ ...captured, sqliteStorage: undefined })).toThrow();
  });
});
