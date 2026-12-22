import { expect, it } from 'vitest';
import type { MysqlDataTransferPreview } from '../../src/shared/mysqlDataTransfer';
import type { PostgresTableTransferBatchPreview } from '../../src/shared/postgresTableTransfer';
import { impactTotals, mysqlImpact, postgresImpact, sqliteImpact, visibleImpact } from '../../src/renderer/transferBatchImpact';

it('SQLite 仅键匹配保留的来源计入跳过，空来源仍标明整表替换，结构表不算空替换', () => {
  const rows = sqliteImpact([
    { source: 'S', target: 'T', rows: 3, inserted: 1, updated: 0, deleted: 0 },
    { source: 'X', target: 'Y', rows: 0, inserted: 0, updated: 0, deleted: 7 },
    { source: '定义', target: '副本', rows: 0, inserted: 0, updated: 0, deleted: 0 },
  ], { sourceConnectionId: '来源', mode: 'merge', tables: [
    { source: 'S', name: 'T' }, { source: 'X', name: 'Y', mode: 'replace' }, { source: '定义', name: '副本', mode: 'structure' },
  ] });
  expect(visibleImpact(rows, '', 'empty', 'plan')).toEqual([rows[1]]);
  expect(visibleImpact(rows, 't', 'skipped', 'plan')).toEqual([rows[0]]);
  expect(visibleImpact(rows, '', 'any', 'deletes')).toEqual([rows[1], rows[0], rows[2]]);
  expect(rows.map(row => row.mode)).toEqual(['merge', 'whole', 'structure']);
  expect(impactTotals(rows)).toEqual({ inserted: 1, updated: 0, deleted: 7, skipped: 2 });
});

it('PostgreSQL 依赖重排后仍按完整表对使用模式，更新计数与跳过缺失分开', () => {
  const first = { source: '"甲"."商品"', target: '"甲"."存货"' };
  const second = { source: '"乙"."商品"', target: '"乙"."存货"' };
  const preview: PostgresTableTransferBatchPreview = { token: '预览', confirmation: '目标', sql: '', tables: [
    { ...second, rows: 4, merge: { key: 'sku', columns: ['code'], counts: {
      inserted: 0, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 3,
    } } }, { ...first, rows: 2, replacement: { deleted: 5 } },
  ] };
  const rows = postgresImpact(preview, { source: { connectionId: '甲', database: '甲' }, target: { connectionId: '乙', database: '乙' },
    mode: 'update-existing', tables: [{ ...first, mode: 'replace', replacement: { scope: 'all' } }, second] });
  expect(visibleImpact(rows, '商品', 'whole', 'plan')).toEqual([rows[1]]);
  expect(visibleImpact(rows, '', 'any', 'writes')).toEqual([rows[1], rows[0]]);
  expect(impactTotals(rows)).toEqual({ inserted: 2, updated: 1, deleted: 5, skipped: 3 });
});

it('MySQL 按别名配对来源和目标，排除视图，不把目标保留行或未完成的映射算入跳过', () => {
  const a = { name: '商品', sourceName: 'goods', content: 'insertMissing' as const };
  const b = { name: '标签', content: 'replaceRange' as const };
  const preview: MysqlDataTransferPreview = { previewId: '预览', expiresAt: '', sourceVersion: '', targetVersion: '',
    tables: [{ ...a, sql: '' }, { ...b, sql: '' }, { kind: 'view', name: '总览', sql: '' }],
    sourceSelection: [{ ...b, filtered: true, rows: 0 }, { ...a, filtered: false, rows: 4 }],
    merge: [{ ...a, insertedRows: 3, matchedRows: 0, retainedRows: 700, skippedSourceRows: 1, keys: ['编号'] }],
    replacement: { tables: [{ ...b, targetRows: 10, sourceRows: 0 }], deletes: [] },
    reusedParents: [], verifyForeignKeysBeforeCommit: false, foreignKeyStatements: [] };
  const rows = mysqlImpact(preview, 'append');
  expect(rows).toHaveLength(2);
  expect(visibleImpact(rows, '', 'filtered', 'plan')).toEqual([rows[1]]);
  expect(visibleImpact(rows, 'GOODS', 'inserted', 'plan')).toEqual([rows[0]]);
  expect(visibleImpact(rows, '', 'range', 'plan')).toEqual([rows[1]]);
  expect(impactTotals(rows)).toEqual({ inserted: 3, updated: 0, deleted: 10, skipped: 1 });
  expect(mysqlImpact({ ...preview, collationSelectionRequired: true }, 'append')).toEqual([]);
  expect(mysqlImpact({ ...preview, merge: undefined }, 'append')).toEqual([]);
  expect(mysqlImpact({ ...preview, tables: [{ name: '未计数', sql: '' }] }, 'append')).toEqual([]);
});
