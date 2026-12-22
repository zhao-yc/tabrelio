import { expect, it } from 'vitest';
import { emptyTablePairRules } from '../../src/renderer/tablePairRules';
import { editTransferName, reviewTransferNames, suggestTransferName, type TransferNames } from '../../src/renderer/transferBatchNames';

const rows = [{ source: 'dev_a', name: 'a' }, { source: 'dev_b', name: 'b', view: true }];
const sqlite: TransferNames = { family: 'sqlite', rows, reserved: ['kept'] };
const mysql: TransferNames = { ...sqlite, family: 'mysql' };
const postgres: TransferNames = { family: 'postgresql', schemas: ['public', '归档.1'], reserved: ['"public"."held"'], rows: [
  { source: '"Raw.X"."Dev_a.""B_old"', name: 'a', schema: 'public' },
  { source: '"Raw.X"."dev_b_old"', name: 'a', schema: '归档.1', view: true },
] };

it('从带引号的 PostgreSQL 来源短名替换字面前后缀，不重复叠加，目标 schema 可以保留或改选', () => {
  const rules = { ...emptyTablePairRules, sourcePrefix: 'dev_', sourceSuffix: '_old', targetPrefix: '*%', targetSuffix: '_存' };
  const [row] = postgres.rows;
  expect(suggestTransferName(row, row, rules)).toBeUndefined();
  const fold = { ...rules, ignoreCase: true };
  const proposal = suggestTransferName(row, row, fold)!;
  expect(proposal).toEqual({ schema: 'public', name: '*%a."B_存' });
  expect(suggestTransferName(row, proposal, fold)).toEqual(proposal);
  const next = suggestTransferName(row, proposal, { ...fold, targetSchema: '归档.1' })!;
  const edits = editTransferName(new Map(), row, next);
  expect(reviewTransferNames(postgres, edits)[0].full).toBe('"归档.1"."*%a.""B_存"');
  expect(editTransferName(edits, row, row).size).toBe(0);
  expect(edits.size).toBe(1);
});

it('重叠前后缀不命中，空结果需修正，百分号和星号按原字符处理', () => {
  const [row] = rows;
  for (const prefix of ['%', '*', 'dev_']) {
    expect(suggestTransferName(row, row, { ...emptyTablePairRules, sourcePrefix: prefix, sourceSuffix: '_a' })).toBeUndefined();
  }
  const empty = suggestTransferName(row, row, { ...emptyTablePairRules, sourcePrefix: 'dev_', sourceSuffix: 'a' });
  expect(empty).toEqual({ name: '' });
  expect(reviewTransferNames(sqlite, new Map([[row.source, empty!]]))[0].issue).toBe('invalid');
});

it.each([sqlite, mysql])('$family 新表和视图共用命名空间，按整批最终名称核对交换、保留目标和目录占用', options => {
  const first = editTransferName(new Map(), rows[0], { name: 'B' });
  expect(reviewTransferNames(options, first).map(item => item.issue)).toEqual(['duplicate', 'duplicate']);
  const swap = editTransferName(first, rows[1], { name: 'A' });
  expect(reviewTransferNames(options, swap).map(item => item.issue)).toEqual([undefined, undefined]);
  const conflict = editTransferName(swap, rows[1], { name: 'kePt' });
  expect(reviewTransferNames(options, conflict, ['b']).map(item => item.issue)).toEqual(['occupied', 'reserved']);
});

it('PostgreSQL 在同一 schema 内精确匹配，同名跨 schema 互不占用，拒绝不可用 schema 和超长 UTF-8 名称', () => {
  const [row] = postgres.rows;
  const check = (name: string, schema = 'public') => reviewTransferNames(postgres,
    editTransferName(new Map(), row, { name, schema }), ['"public"."A"'])[0].issue;
  expect(check('a')).toBeUndefined();
  expect(check('a', '归档.1')).toBe('duplicate');
  expect(check('held')).toBe('reserved');
  expect(check('A')).toBe('occupied');
  expect(check('a', 'other')).toBe('schema');
  expect(check('表'.repeat(21))).toBeUndefined();
  expect(check('表'.repeat(22))).toBe('invalid');
});

it('SQLite 只折叠英文并保留内部名称限制，MySQL 名称沿用传输校验', () => {
  const check = (options: TransferNames, name: string) => reviewTransferNames(options,
    new Map([[rows[0].source, { name }]]), ['Ä'])[0].issue;
  expect(check(sqlite, 'ä')).toBeUndefined();
  expect(check(sqlite, 'SQLITE_master')).toBe('invalid');
  expect(check(sqlite, '表'.repeat(255))).toBeUndefined();
  expect(check(sqlite, '表'.repeat(256))).toBe('invalid');
  expect(check(mysql, 'ä')).toBe('occupied');
  for (const name of ['a.b', 'a/', 'a ', 'a'.repeat(65)]) expect(check(mysql, name)).toBe('invalid');
});
