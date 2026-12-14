import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { validateCommand } from '../../src/shared/validation';

const request = () => ({
  taskId: randomUUID(), source: { connectionId: 'source', database: 'upstream' }, target: { connectionId: 'target', database: 'warehouse' },
  tables: ['上游', '下游'].map(table => ({ source: '"public"."' + table + '"', target: '"public"."' + table + '"',
    comparison: 'a'.repeat(64), selected: [JSON.stringify(['column', '新增字段'])] })),
});

it('批量 IPC 只接收两侧范围、各表的差异摘要及选择，执行另需令牌和目标名', () => {
  const preview = request(), apply = { ...preview, token: randomUUID(), confirmation: 'warehouse' };
  expect(validateCommand('postgres.structureCompare.batch.preview', preview)).toEqual(preview);
  expect(validateCommand('postgres.structureCompare.batch.apply', apply)).toEqual(apply);
  expect(() => validateCommand('postgres.structureCompare.batch.apply', preview)).toThrow();
  expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, sql: 'SELECT 1' })).toThrow();
  expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, target: { ...preview.target, password: 'invalid' } })).toThrow();
});

it('批量 IPC 拒绝重复表、重复选择和仅含一张表的计划', () => {
  const preview = request(), [left, right] = preview.tables;
  for (const tables of [[left], [left, { ...right, target: left.target }], [left, { ...right, selected: [...right.selected, ...right.selected] }]]) {
    expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, tables })).toThrow();
  }
});

it('已有表与待建表共享批量请求，拒绝名称冲突和额外的数据写入选项', () => {
  const regular = request(), [existing, creation] = regular.tables;
  const newTable = { source: creation.source, target: '"部署 区"."异名新表"' };
  const preview = { ...regular, tables: [existing], createTables: [newTable] };
  expect(validateCommand('postgres.structureCompare.batch.preview', preview)).toEqual(preview);
  const apply = { ...preview, token: randomUUID(), confirmation: 'warehouse' };
  expect(validateCommand('postgres.structureCompare.batch.apply', apply)).toEqual(apply);
  const sourceFilter = { mode: 'all', rules: [{ column: 'id', operator: '>=', value: '2' }] };
  const withData = { ...newTable, withData: true, sourceFilter };
  const copyPreview = { ...preview, createTables: [withData] };
  expect(validateCommand('postgres.structureCompare.batch.preview', copyPreview)).toEqual(copyPreview);
  expect(validateCommand('postgres.structureCompare.batch.apply', { ...apply, createTables: [withData] })).toMatchObject(copyPreview);
  for (const change of [
    { createTables: [] }, { createTables: [{ ...newTable, source: existing.source }] },
    { createTables: [{ ...newTable, target: existing.target }] }, { createTables: [{ ...newTable, sourceFilter }] },
    { createTables: [{ ...withData, rows: 2 }] }, { tablePairs: [withData] },
    { createTables: [{ ...newTable, target: '"pg_temp"."系统表"' }] }, { tablePairs: [newTable] },
  ]) expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, ...change })).toThrow();
});

it('视图差异与表共享批量请求，按目标方式校验动作并拒绝跨类别占名', () => {
  const regular = request();
  const view = { source: '"public"."源视图"', target: '"public"."目标视图"', create: false, comparison: 'b'.repeat(64), selected: ['definition'] };
  const preview = { ...regular, tables: regular.tables.slice(0, 1), views: [view] };
  expect(validateCommand('postgres.structureCompare.batch.preview', preview)).toEqual(preview);
  expect(validateCommand('postgres.structureCompare.batch.apply', { ...preview, token: randomUUID(), confirmation: 'warehouse' })).toMatchObject(preview);
  expect(validateCommand('postgres.structureCompare.batch.preview', { ...preview, views: [{ ...view, create: true, selected: ['create'] }] })).toBeTruthy();
  for (const invalid of [
    { ...view, create: true }, { ...view, selected: ['create'] }, { ...view, selected: ['comment', 'comment'] },
    { ...view, source: preview.tables[0].source }, { ...view, target: preview.tables[0].target }, { ...view, sql: 'SELECT 1' },
  ]) expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, views: [invalid] })).toThrow();
  expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, views: [view, view] })).toThrow();
});
