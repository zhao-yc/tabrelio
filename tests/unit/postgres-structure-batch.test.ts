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
