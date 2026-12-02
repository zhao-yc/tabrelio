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
  for (const change of [
    { createTables: [] }, { createTables: [{ ...newTable, source: existing.source }] },
    { createTables: [{ ...newTable, target: existing.target }] }, { createTables: [{ ...newTable, withData: true }] },
    { createTables: [{ ...newTable, target: '"pg_temp"."系统表"' }] }, { tablePairs: [newTable] },
  ]) expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, ...change })).toThrow();
});
