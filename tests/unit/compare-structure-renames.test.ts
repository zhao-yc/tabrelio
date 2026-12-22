import { expect, it } from 'vitest';
import type { ComparePair } from '../../src/shared/dataCompareBatch';
import { compareRenameSession, mappingUpdateCurrent, matchRenameLink } from '../../src/renderer/compareStructureRenames';
import { comparisonTableBatch } from '../../src/renderer/structureDataCompare';

const source = { connectionId: 'left', database: 'source_db' }, target = { connectionId: 'right', database: 'target_db' };
const code = { source: 'code', target: 'legacy_code', key: true }, note = { source: 'note', target: 'label', key: false };
const pair: ComparePair = {
  source: 'items', target: 'archive', mapping: [code, { source: 'id', target: 'id', key: true }, note],
  filter: { column: 'note', targetColumn: 'label', text: '原值' }, syncActions: ['update'],
};
const batch = comparisonTableBatch('mysql', source, target, [pair])!;

it('只在原连接、库、方向和原表对提供异名字段，不带入筛选值或同步操作', () => {
  const { link, updates } = compareRenameSession(batch, [pair, { ...pair, source: 'other', target: 'more' }]);
  expect(matchRenameLink(link, 'mysql', source, target)).toBe(link);
  expect(matchRenameLink(link, 'mysql', target, source)).toBeUndefined();
  expect(matchRenameLink(link, 'postgresql', source, target)).toBeUndefined();
  expect(matchRenameLink(link, 'mysql', source, { ...target, database: 'elsewhere' })).toBeUndefined();
  expect(matchRenameLink(link, 'mysql', { ...source, connectionId: 'third' }, target)).toBeUndefined();
  expect(link.lookup(pair)).toEqual([code, note]);
  expect(link.lookup({ source: 'other', target: 'more' })).toBeUndefined();
  expect(JSON.stringify(link)).not.toContain('原值');
  link.verified({ ...pair, target: 'copy' }, [code]);
  link.verified(pair, [{ ...note, target: 'Label' }, { ...code, source: 'Code' }]);
  expect(updates()).toEqual([]);
});

it('多轮核验只累计已执行配对，保持原顺序、联合键、同步范围和条件值，不改动原始方案', () => {
  const original = structuredClone(pair);
  const { link, updates } = compareRenameSession(batch, [pair]);
  link.verified(pair, [code]);
  const [first] = updates();
  expect(first.next.mapping).toEqual([{ ...code, target: 'code' }, pair.mapping![1], note]);
  expect(first.next.filter).toBe(pair.filter);
  expect(first.filter).toBeUndefined();
  link.verified(pair, [note, code]);
  const [both] = updates();
  expect(both.next.mapping).toEqual([{ ...code, target: 'code' }, pair.mapping![1], { ...note, target: 'note' }]);
  expect(both.fields).toEqual([code, note]);
  expect(both.next.syncActions).toEqual(['update']);
  expect(both.next.filter).toEqual({ column: 'note', text: '原值' });
  expect(both.original).toBe(pair);
  expect(pair).toEqual(original);
});

it('PostgreSQL 通过带引号的准确目录名称找回原字段，跨 schema 或不唯一的候选不复用', () => {
  const pg = { ...pair, source: '表"一', target: '"归.档"."表""二"' };
  const names = { source: '"public"."表""一"', target: pg.target };
  const config = comparisonTableBatch('postgresql', source, target, [pg])!;
  const { link, updates } = compareRenameSession(config, [pg]);
  expect(link.lookup(names)).toEqual([code, note]);
  expect(link.lookup({ ...names, source: '"归档"."表""一"' })).toBeUndefined();
  link.verified(names, [code]);
  expect(updates()[0].next.source).toBe(pg.source);
  expect(compareRenameSession(config, [pg, { ...pg, source: names.source }]).link.lookup(names)).toBeUndefined();
});

it('筛选左列与映射左列不同，仍按被改名的目标列替换，保留 SQLite 精确筛选类型', () => {
  const sqlite = { ...pair, filter: { column: 'scope', targetColumn: 'label', value: { kind: 'integer' as const, value: '9007199254740993' } } };
  const config = comparisonTableBatch('sqlite', { ...source, database: 'main' }, { ...target, database: 'main' }, [sqlite])!;
  const { link, updates } = compareRenameSession(config, [sqlite]);
  link.verified(pair, [note]);
  expect(updates()[0].next.filter).toEqual({ ...sqlite.filter, targetColumn: 'note' });
});

it('改名后核对完整配对和筛选，拒绝旧列重现、缺失字段及未映射的筛选列消失', () => {
  const item = { ...pair, filter: { column: 'scope', text: 'A' } };
  const { link, updates } = compareRenameSession(batch, [item]);
  link.verified(pair, [note]);
  const [change] = updates(), left = ['id', 'code', 'note', 'scope'], right = ['id', 'legacy_code', 'note', 'scope'];
  expect(mappingUpdateCurrent(change, left, right)).toBe(true);
  expect(mappingUpdateCurrent(change, left, [...right, 'label'])).toBe(false);
  expect(mappingUpdateCurrent(change, left, right.slice(1))).toBe(false);
  expect(mappingUpdateCurrent(change, left.slice(0, -1), right)).toBe(false);
  expect(mappingUpdateCurrent(change, left, right.slice(0, -1))).toBe(false);
  expect(mappingUpdateCurrent(change, left, right.filter(name => name !== 'note'))).toBe(false);
});
