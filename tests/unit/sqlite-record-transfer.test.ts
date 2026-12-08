import { describe, expect, it } from 'vitest';
import type { SqliteEditColumn } from '../../src/shared/sqliteTableEdit';
import type { SqliteTablePage } from '../../src/shared/sqliteTableBrowse';
import type { PostgresTableColumn, PostgresTablePage } from '../../src/shared/postgresTable';
import { buildSqliteStagedTableCreate, sqliteTableCreatePreviewSchema } from '../../src/shared/sqliteTableCreate';
import { captureMysqlQueryTransfer, captureMysqlTableTransfer, capturePostgresQueryTransfer, capturePostgresRecordTransfer, captureSqliteQueryTransfer, captureSqliteTableTransfer } from '../../src/renderer/postgresRecordTransfer';
import { defaultSqliteTransferMapping, queryToSqliteValues, prepareSqliteRecordTransfer, prepareSqliteStagedTable, sqliteTransferEngine, sqliteTransferTargets } from '../../src/renderer/sqliteRecordTransfer';
import { sqlitePastePlanValues } from '../../src/renderer/sqliteTableClipboard';

const column = (name: string, declaredType: string, extra: Partial<SqliteEditColumn> = {}): SqliteEditColumn =>
  ({ name, declaredType, nullable: true, generated: false, hasDefault: false, ...extra });
const source = (names = ['exact', 'precise', 'raw', 'missing']) => {
  const columns = ['BIGINT', 'NUMERIC', 'BYTEA', 'TEXT'].map((type, index) => ({ key: 'c' + index, name: names[index], type }));
  return capturePostgresQueryTransfer({ connectionId: 'pg', label: 'PG', database: 'postgres', title: '源', result: 1 }, {
    columns, rows: [{ c0: '9223372036854775807', c1: '9007199254740993.000000000000000001', c2: { type: 'binary', base64: 'AP8=' }, c3: null },
      { c0: '-9223372036854775808', c1: '0.000000000000000001', c2: { type: 'binary', base64: '' }, c3: '' }],
    truncated: false, elapsedMs: 0, statement: '',
  }, columns);
};
const tableSource = () => {
  const columns: PostgresTableColumn[] = [{ key: 'c0', name: 'id', type: 'bigint', nullable: false, defaultValue: false, generated: false, primary: true, binary: false }];
  const page: PostgresTablePage = { exportToken: 'page', columns, rows: [{ c0: '9223372036854775807' }], capabilities: { insert: false, update: false, delete: false }, hasNext: false, truncated: false, order: 'primary', relationKind: 'r' };
  return capturePostgresRecordTransfer({ connectionId: 'pg', database: 'postgres', table: 'public.source', label: 'PG' }, page, columns, new Set([0]));
};
function destination(columns: SqliteEditColumn[], strict?: true): SqliteTablePage {
  return { target: { connectionId: 'sqlite', database: 'main', table: '目标', kind: 'table' }, schemaKey: 'schema',
    columns, result: { columns: [], rows: [], truncated: false, elapsedMs: 0, statement: '' }, offset: 0, limit: 10, hasMore: false,
    edit: { kind: 'editable', snapshotId: 'page', expiresAt: '2000-01-01T00:00:00Z', columns, rows: [], strict, locator: { kind: 'rowid', columns: [] } } };
}

describe('PostgreSQL 查询结果复制到 SQLite', () => {
  it('保留整数上下界、精确小数、字节及空值，STRICT ANY 可保存小数原文', () => {
    const snapshot = source(), values = queryToSqliteValues(snapshot);
    const page = destination([column('exact', 'INTEGER'), column('precise', 'ANY'), column('raw', 'BLOB'), column('missing', 'TEXT')], true);
    const mapping = defaultSqliteTransferMapping(snapshot, page, values);
    expect(mapping.map(item => item.column)).toEqual(['exact', 'precise', 'raw', 'missing']);
    expect(sqlitePastePlanValues(prepareSqliteRecordTransfer(snapshot, page, values, mapping), page)).toEqual([
      [{ kind: 'integer', value: '9223372036854775807' }, { kind: 'text', value: '9007199254740993.000000000000000001' }, { kind: 'blob', value: '00ff' }, { kind: 'null' }],
      [{ kind: 'integer', value: '-9223372036854775808' }, { kind: 'text', value: '0.000000000000000001' }, { kind: 'blob', value: '' }, { kind: 'text', value: '' }],
    ]);
  });

  it('拒绝隐式小数浮点转换和 NULL 主键，重复别名不自动匹配', () => {
    const snapshot = source(['precise', 'precise', 'raw', 'missing']), values = queryToSqliteValues(snapshot);
    const page = destination([column('precise', 'NUMERIC'), column('safe', 'TEXT'), column('raw', 'BLOB'), column('missing', 'INTEGER', { primary: true })]);
    const mapping = defaultSqliteTransferMapping(snapshot, page, values);
    expect(mapping.map(item => item.column)).toEqual([null, null, 'raw', null]);
    expect(sqliteTransferTargets(snapshot, page, values, 1).map(item => item.name)).toEqual(['safe', 'raw']);
    mapping[1].column = 'precise';
    expect(() => prepareSqliteRecordTransfer(snapshot, page, values, mapping)).toThrow('不能原样保留');
    expect(sqliteTransferTargets(snapshot, page, values, 3).map(item => item.name)).toEqual(['safe', 'raw']);
  });
});

it('PostgreSQL 表页勾选快照沿查询结果同一映射链路复制到 SQLite', () => {
  const snapshot = tableSource(), values = queryToSqliteValues(snapshot);
  expect(sqliteTransferEngine(snapshot)).toBe('PostgreSQL');
  const page = destination([column('id', 'INTEGER', { primary: true, nullable: false })]);
  const mapping = defaultSqliteTransferMapping(snapshot, page, values);
  expect(mapping).toEqual([{ column: 'id', kind: 'preserve' }]);
  expect(sqlitePastePlanValues(prepareSqliteRecordTransfer(snapshot, page, values, mapping), page)).toEqual([[{ kind: 'integer', value: '9223372036854775807' }]]);
});

it('暂存新表按列位置消除重名，并以原生参数而非 SQL 文本传递精确值', () => {
  const { design, rows } = prepareSqliteStagedTable(source(['ID', 'id', '', 'id']));
  expect(design.columns.map(column => [column.name, column.declaredType])).toEqual([
    ['ID', 'INTEGER'], ['id_2', 'TEXT'], ['字段_3', 'BLOB'], ['id_3', 'TEXT'],
  ]);
  const staged = { name: '暂存"表', columns: design.columns.map(column => column.name), rows };
  const input = sqliteTableCreatePreviewSchema.parse({ connectionId: 'x', database: 'main', taskId: 't', staged });
  expect(input).toHaveProperty('staged', staged);
  const plan = buildSqliteStagedTableCreate(staged, 5);
  expect(plan.sql).toHaveLength(3);
  expect(plan.sql[1]).toContain('"暂存""表" ("ID", "id_2", "字段_3", "id_3") VALUES (?, ?, ?, ?)');
  expect(plan.sql.join('\n')).not.toContain('9007199254740993');
  expect(plan.parameters[1]).toEqual([{ type: 'integer', value: '9223372036854775807' }, '9007199254740993.000000000000000001',
    { type: 'binary', base64: 'AP8=' }, null]);
  expect(plan.parameters[2]).toEqual(rows[1]);
  expect(sqliteTableCreatePreviewSchema.safeParse({ connectionId: 'x', database: 'main', taskId: 't',
    staged: { ...staged, rows: [[null]] } }).success).toBe(false);
});

it('MySQL 表页勾选快照保留协议类型并复制到 SQLite', () => {
  const columns = [{ key: 'c0', name: 'id', type: 'LONGLONG' }];
  const snapshot = captureMysqlTableTransfer({ connectionId: 'mysql', database: 'db', table: 'source', label: 'MySQL' }, 'mysql',
    { columns, rows: [{ c0: '18446744073709551615' }], truncated: false }, columns);
  expect(sqliteTransferEngine(snapshot)).toBe('MySQL');
  expect(queryToSqliteValues(snapshot)).toEqual([[{ kind: 'text', value: '18446744073709551615' }]]);
});

it('SQLite 表页勾选快照保留隐藏列投影和逐格存储类', () => {
  const columns = [
    { key: 'id', name: 'id', type: 'SQLITE' },
    { key: 'note', name: 'note', type: 'SQLITE' },
    { key: 'raw', name: 'raw', type: 'SQLITE' },
  ];
  const snapshot = captureSqliteTableTransfer({ connectionId: 'sqlite', database: 'main', table: 'source', label: 'SQLite' },
    { columns: columns.slice(0, 2), rows: [{ id: '0007', note: '原文' }, { id: '0', note: '第二行' }], truncated: false }, columns.slice(0, 2), ['tt', 'it']);
  expect(sqliteTransferEngine(snapshot)).toBe('SQLite');
  expect(snapshot.columns.map(column => column.name)).toEqual(['id', 'note']);
  expect(snapshot.sqliteStorage).toEqual(['tt', 'it']);
  expect(queryToSqliteValues(snapshot)).toEqual([
    [{ kind: 'text', value: '0007' }, { kind: 'text', value: '原文' }],
    [{ kind: 'integer', value: '0' }, { kind: 'text', value: '第二行' }],
  ]);
  const target = destination([column('id', 'ANY'), column('note', 'TEXT')], true);
  const values = queryToSqliteValues(snapshot), mapping = defaultSqliteTransferMapping(snapshot, target, values);
  expect(mapping).toEqual([{ column: 'id', kind: 'preserve' }, { column: 'note', kind: 'preserve' }]);
  const plan = prepareSqliteRecordTransfer(snapshot, target, values, mapping);
  expect(sqlitePastePlanValues(plan, target)).toEqual([
    [{ kind: 'text', value: '0007' }, { kind: 'text', value: '原文' }],
    [{ kind: 'integer', value: '0' }, { kind: 'text', value: '第二行' }],
  ]);
});

describe('MySQL 和 MariaDB 查询结果复制到 SQLite', () => {
  it.each(['mysql', 'mariadb'] as const)('%s 超出 int64 的整数列整体保留文本，定点数和实际字节独立映射', dialect => {
    const columns = [
      { key: 'c0', name: 'unsigned', type: 'LONGLONG' }, { key: 'c1', name: 'signed', type: 'LONGLONG' },
      { key: 'c2', name: 'precise', type: 'NEWDECIMAL' }, { key: 'c3', name: 'raw', type: 'BLOB' },
      { key: 'c4', name: 'note', type: 'BLOB' }, { key: 'c5', name: 'small', type: 'LONG' },
    ];
    const capture = (unsigned: string | number) => captureMysqlQueryTransfer({ connectionId: 'src', label: dialect, title: '源', result: 1 }, dialect, {
      columns, rows: [
        { c0: unsigned, c1: '-9223372036854775808', c2: '9007199254740993.00000000000000000001', c3: { type: 'binary', base64: 'AP8=' }, c4: '0007', c5: 17 },
        { c0: '0', c1: '9223372036854775807', c2: '0.00000000000000000001', c3: { type: 'binary', base64: '' }, c4: null, c5: 0 },
      ], truncated: false, elapsedMs: 0, statement: '',
    }, columns);
    const snapshot = capture('18446744073709551615'), values = queryToSqliteValues(snapshot);
    const page = destination([column('unsigned', 'TEXT'), column('signed', 'INTEGER'), column('precise', 'ANY'),
      column('raw', 'BLOB'), column('note', 'TEXT'), column('small', 'INT'), column('lossy', 'REAL')], true);
    expect(sqliteTransferTargets(snapshot, page, values, 0).map(item => item.name)).toEqual(['unsigned', 'precise', 'note']);
    const mapping = defaultSqliteTransferMapping(snapshot, page, values);
    expect(mapping.map(item => item.column)).toEqual(['unsigned', 'signed', 'precise', 'raw', 'note', 'small']);
    expect(sqlitePastePlanValues(prepareSqliteRecordTransfer(snapshot, page, values, mapping), page)).toEqual([
      [{ kind: 'text', value: '18446744073709551615' }, { kind: 'integer', value: '-9223372036854775808' },
        { kind: 'text', value: '9007199254740993.00000000000000000001' }, { kind: 'blob', value: '00ff' }, { kind: 'text', value: '0007' }, { kind: 'integer', value: '17' }, undefined],
      [{ kind: 'text', value: '0' }, { kind: 'integer', value: '9223372036854775807' },
        { kind: 'text', value: '0.00000000000000000001' }, { kind: 'blob', value: '' }, { kind: 'null' }, { kind: 'integer', value: '0' }, undefined],
    ]);
    const inRange = capture('9223372036854775807'), inRangeValues = queryToSqliteValues(inRange);
    expect(inRangeValues[0][0]).toEqual({ kind: 'integer', value: '9223372036854775807' });
    const nextBatch = prepareSqliteRecordTransfer(inRange, page, inRangeValues, defaultSqliteTransferMapping(inRange, page, inRangeValues));
    expect(sqlitePastePlanValues(nextBatch, page).map(row => row[0]))
      .toEqual([{ kind: 'text', value: '9223372036854775807' }, { kind: 'text', value: '0' }]);
    expect(() => queryToSqliteValues(capture(9007199254740992))).toThrow('缺少可验证的精确整数原值');
  });
});

it('SQLite 复制沿用逐格存储类，保留混合值与负零，含无穷大的列可以跳过', () => {
  const columns = ['mixed', 'negative', 'amount', 'exact', 'exceptional'].map((name, index) => ({ key: 'c' + index, name, type: 'SQLITE' }));
  const snapshot = captureSqliteQueryTransfer({ connectionId: 'src', label: '只读库', title: '源', result: 1 }, {
    columns, rows: [{ c0: '0007', c1: '-0', c2: '2', c3: '9223372036854775807', c4: 'Infinity' },
      { c0: { type: 'binary', base64: '' }, c1: '0', c2: '0.25', c3: '-9223372036854775808', c4: null }],
    sqliteStorage: { version: 1, rows: ['trrir', 'brrin'] }, truncated: false, elapsedMs: 0, statement: '',
  });
  const values = queryToSqliteValues(snapshot);
  const page = destination([column('mixed', 'ANY'), column('negative', 'ANY'), column('amount', 'REAL'),
    column('exact', 'INTEGER'), column('exceptional', 'ANY'), column('textOnly', 'TEXT')], true);
  expect(sqliteTransferTargets(snapshot, page, values, 0).map(item => item.name)).toEqual(['mixed', 'negative', 'exceptional']);
  expect(sqliteTransferTargets(snapshot, page, values, 1).map(item => item.name)).toEqual(['mixed', 'negative', 'exceptional']);
  expect(sqliteTransferTargets(snapshot, page, values, 3).map(item => item.name)).toEqual(['mixed', 'negative', 'exact', 'exceptional']);
  expect(sqliteTransferTargets(snapshot, page, values, 4)).toEqual([]);
  const mapping = defaultSqliteTransferMapping(snapshot, page, values);
  expect(mapping.map(item => item.column)).toEqual(['mixed', 'negative', 'amount', 'exact', null]);
  expect(sqlitePastePlanValues(prepareSqliteRecordTransfer(snapshot, page, values, mapping), page)).toEqual([
    [{ kind: 'text', value: '0007' }, { kind: 'real', value: '-0' }, { kind: 'real', value: '2' }, { kind: 'integer', value: '9223372036854775807' }, undefined, undefined],
    [{ kind: 'blob', value: '' }, { kind: 'real', value: '0' }, { kind: 'real', value: '0.25' }, { kind: 'integer', value: '-9223372036854775808' }, undefined, undefined],
  ]);
  mapping[1].column = 'amount';
  expect(() => prepareSqliteRecordTransfer(snapshot, page, values, mapping)).toThrow('不能原样保留');
});
