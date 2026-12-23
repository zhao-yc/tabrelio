import { expect, it } from 'vitest';
import type { MysqlDataTransferConfiguration, MysqlDataTransferPreview } from '../../src/shared/mysqlDataTransfer';
import type { PostgresTableTransferBatchConfiguration, PostgresTableTransferBatchPreview } from '../../src/shared/postgresTableTransfer';
import type { SqliteTableTransferConfiguration } from '../../src/shared/sqliteTableCreate';
import { mysqlImpact, postgresImpact, postgresSingleImpact, sqliteImpact, visibleImpact } from '../../src/renderer/transferBatchImpact';
import { inspectTransferRows, mysqlTransferComparison, postgresPreviewComparison, sqliteTransferComparison } from '../../src/renderer/transferDataCompare';

const source = { connectionId: 's', database: 'source' }, target = { connectionId: 't', database: 'target' };
const rule = { column: 'note', operator: '=' as const, value: '选中' };
const targetRule = { ...rule, column: 'label', value: '即将替换' };

it('SQLite 混建时只核对已有表，空来源替换仍核对整张目标，提交后可另行复核新表', () => {
  const config: SqliteTableTransferConfiguration = { targetConnectionId: 't', copy: { sourceConnectionId: 's', mode: 'data',
    tables: [{ source: 'a', name: 'events' }, { source: 'b', name: 'history', mode: 'replace' },
      { source: 'c', name: 'empty', mode: 'structure' }] } };
  const zero = { rows: 0, inserted: 0, updated: 0, deleted: 0 };
  const rows = sqliteImpact(config.copy.tables.map(({ source, name }) => ({ ...zero, source, target: name,
    deleted: source === 'b' ? 27 : 0 })), config.copy);
  const review = sqliteTransferComparison(config, false)!;
  const checked = inspectTransferRows(review, rows)!;
  expect(checked.pairs).toEqual([{ source: 'b', target: 'history' }]);
  expect(checked.transferScopes.get('b')?.range.targetRange).toBe('all');
  expect(checked.impacts.get('b')?.deleted).toBe(27);
  expect(inspectTransferRows(review, [rows[0], rows[2]])).toBeUndefined();
  expect(sqliteTransferComparison(config, true)?.pairs.map(item => item.source)).toEqual(['a', 'b']);
});

it('PostgreSQL 同名异 schema 按预览顺序找回目标联合键和替换条件，显示筛选只带入指定表', () => {
  const a = { source: '"a"."orders"', target: '"x"."out"' }, b = { source: '"b"."orders"', target: '"y"."out"' };
  const config: PostgresTableTransferBatchConfiguration = { source, target, mode: 'merge', tables: [
    { ...a, mode: 'replace', sourceFilter: { rules: [rule], mode: 'any' },
      replacement: { scope: 'filtered', filter: { rules: [targetRule], mode: 'all' } } },
    { ...b, mapping: ['id', 'item', 'place'].map((name, i) => ({ source: name, target: ['id', 'sku', 'shop'][i], key: false })) },
  ] };
  const preview: PostgresTableTransferBatchPreview = { token: '预览令牌', confirmation: '确认文字', sql: '写入语句', tables: [
    { ...b, rows: 3, merge: { key: '库存', columns: ['shop', 'sku'], counts: {
      matchedUpdates: 1, inserted: 2, skippedMissing: 0, skippedExisting: 0,
    } } }, { ...a, rows: 3, replacement: { deleted: 5 } },
  ] };
  const review = postgresPreviewComparison(config, preview)!;
  const rows = postgresImpact(preview, config);
  const selected = inspectTransferRows(review, visibleImpact(rows, '', 'any', 'deletes'))!;
  expect(selected.pairs.map(pair => pair.source)).toEqual([a.source, b.source]);
  expect(selected.pairs[1].mapping?.map(field => field.key)).toEqual([false, true, true]);
  expect(selected.transferScopes.get(a.source)?.range).toEqual({ sourceFilter: { rules: [rule], mode: 'any' },
    targetRange: { rules: [targetRule], mode: 'all' } });
  const one = inspectTransferRows(review, [rows[0]])!;
  expect(one.transferScopes.has(a.source)).toBe(false);
  expect(one.impacts.size).toBe(1);
  expect(JSON.stringify(one)).not.toMatch(/预览令牌|确认文字|写入语句/);
  expect(review.pairs.map(pair => pair.source)).toEqual([b.source, a.source]);
});

it('单表 PostgreSQL 旧方案省略方式时按引擎的默认追加计数', () => {
  const rows = postgresSingleImpact({ token: '预览', confirmation: '目标', sql: '', rows: 3, columns: [] },
    { source: { ...source, table: 'a' }, target: { ...target, table: 'b' } });
  expect(rows).toMatchObject([{ source: 'a', target: 'b', inserted: 3, mode: 'append' }]);
});

const config: MysqlDataTransferConfiguration = { source, target, tables: ['goods', 'old', 'fresh'], content: 'all',
  tableNames: [{ source: 'goods', target: '商品' }, { source: 'old', target: '归档' }],
  tableContents: [{ table: 'goods', content: 'insertMissing' }, { table: 'old', content: 'replaceRange' }],
  sourceFilters: [{ table: 'old', filters: [rule], filterMode: 'any' }],
  targetFilters: [{ table: 'old', filters: [targetRule], filterMode: 'all' }],
  mappings: [{ table: 'goods', fields: [{ source: 'code', target: '编号' }, { source: 'unused', target: null }] }],
};
const goods = { name: '商品', sourceName: 'goods', content: 'insertMissing' as const };
const old = { name: '归档', sourceName: 'old', content: 'replaceRange' as const };
const preview: MysqlDataTransferPreview = { previewId: '预览', expiresAt: '', sourceVersion: '', targetVersion: '',
  tables: [{ ...old, sql: '' }, { ...goods, sql: '' }, { name: 'fresh', sql: '' }, { kind: 'view', name: 'v', sql: '' }],
  mappings: [{ ...config.mappings![0], targetTable: '商品', defaultFields: [] }],
  sourceSelection: [{ ...old, rows: 0, filtered: true }, { ...goods, rows: 2, filtered: false }, { name: 'fresh', rows: 2, filtered: false }],
  merge: [{ ...goods, insertedRows: 1, matchedRows: 0, retainedRows: 7, skippedSourceRows: 1, keys: ['编号'] }],
  replacement: { tables: [{ ...old, targetRows: 7, sourceRows: 0 }], deletes: [] },
  reusedParents: [], verifyForeignKeysBeforeCommit: false, foreignKeyStatements: [] };

it('MySQL 和 MariaDB 依来源表取条件，按目标名称取键，区分跳过行、待建表及提交回执', () => {
  const before = mysqlTransferComparison(config, preview)!;
  const selected = inspectTransferRows(before, mysqlImpact(preview, config.content))!;
  expect(selected.pairs.map(pair => pair.source)).toEqual(['old', 'goods']);
  expect(selected.pairs[1].mapping).toEqual([{ source: 'code', target: '编号', key: true }]);
  expect(selected.impacts.get('goods')?.skipped).toBe(1);
  expect(selected.transferScopes.get('old')?.range).toEqual({
    sourceFilter: { mode: 'any', rules: [rule] }, targetRange: { mode: 'all', rules: [targetRule] },
  });
  const after = mysqlTransferComparison(config, preview, [{ name: 'fresh', structure: 'created', rows: 0 },
    { ...goods, structure: 'existing', rows: 1 }, { name: 'v', kind: 'view', structure: 'created', rows: null }])!;
  expect(after.pairs.map(pair => pair.source)).toEqual(['fresh', 'goods']);
});

it('缺失替换条件、方向错配、目标更换、来源筛选不符或重复来源时，不准改为整表比较或只核对部分表', () => {
  const review = mysqlTransferComparison(config, preview)!;
  const [replace, merge] = mysqlImpact(preview, config.content);
  const missing = mysqlTransferComparison({ ...config, targetFilters: undefined }, preview)!;
  expect(inspectTransferRows(missing, [merge, replace])).toBeUndefined();
  expect(inspectTransferRows(review, [merge, { ...replace, filtered: false }])).toBeUndefined();
  expect(inspectTransferRows(review, [merge, { ...replace, mode: 'whole' }])).toBeUndefined();
  expect(inspectTransferRows(review, [merge, { ...replace, target: '新归档' }])).toBeUndefined();
  expect(inspectTransferRows(review, [merge, { ...merge }])).toBeUndefined();
  expect(inspectTransferRows({ ...review, family: 'sqlite' }, [replace])).toBeUndefined();
  expect(inspectTransferRows(review, [])).toBeUndefined();
});
