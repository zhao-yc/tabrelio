import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { validateCommand } from '../../src/shared/validation';
import { postgresStructureRenameDifferences, type PostgresStructureDifference } from '../../src/shared/postgresStructureCompare';
import { collectPostgresDirectoryDependencies } from '../../src/renderer/postgresStructureDependencies';
import { restorePostgresStructureColumnPairs, savePostgresStructureColumnPairs } from '../../src/renderer/postgresStructureRenameProfiles';
import type { PostgresDirectoryCandidate } from '../../src/renderer/components/PostgresStructureCatalogueDifferences';

const request = () => ({
  taskId: randomUUID(), source: { connectionId: 'source', database: 'upstream' }, target: { connectionId: 'target', database: 'warehouse' },
  tables: ['上游', '下游'].map(table => ({ source: '"public"."' + table + '"', target: '"public"."' + table + '"',
    comparison: 'a'.repeat(64), selected: [JSON.stringify(['column', '新增字段'])] })),
});

it('配对后的属性选择拒绝不兼容默认值及移除主键非空性，仍可选择备注', () => {
  const differences: PostgresStructureDifference[] = [
    { id: 'new', category: 'column', name: 'new_code', source: 'bigint',
      renameAttributes: { defaultExpression: '42', defaultSignature: 'bigint', nullable: true, comment: '新备注' } },
    { id: 'old', category: 'column', name: 'old_code', target: 'integer',
      renameAttributes: { defaultExpression: null, defaultSignature: 'integer', nullable: false, requiresNotNull: true, comment: null } },
  ];
  const [defaultValue, nullable, comment] = postgresStructureRenameDifferences(differences, [{ source: 'new_code', target: 'old_code' }]);
  expect(defaultValue).toMatchObject({ category: 'default', blocked: expect.any(String) });
  expect(nullable).toMatchObject({ category: 'nullability', blocked: expect.any(String) });
  expect(comment).toEqual({ id: '["column-comment","new_code"]', category: 'column-comment', name: 'new_code', source: '新备注', target: undefined });
});

it('恢复方案时跳过相同属性，目标类型不兼容或缺少类型选择时提示核对', () => {
  const differences: PostgresStructureDifference[] = [
    { id: 'left', category: 'column', name: 'new_code', source: 'integer', renameAttributes: { type: 'integer', typeBinding: 'numeric',
      defaultExpression: '42', defaultSignature: 'integer', nullable: false, comment: null } },
    { id: 'right', category: 'column', name: 'old_code', target: 'smallint', renameAttributes: { type: 'smallint', typeBinding: 'numeric',
      defaultExpression: '7', defaultSignature: 'smallint', nullable: false, comment: null } },
  ];
  const selected = ['["column-type","new_code"]', '["default","new_code"]'];
  const pairs = [{ source: 'new_code', target: 'old_code' }];
  const saved = savePostgresStructureColumnPairs(pairs, [...selected, '["column-comment","new_code"]']);
  expect(restorePostgresStructureColumnPairs(differences, saved)).toEqual({ pairs, selected, unavailable: undefined });
  expect(restorePostgresStructureColumnPairs(differences, savePostgresStructureColumnPairs(pairs, selected.slice(1))).unavailable).toBe('new_code');
  differences[1].renameAttributes!.typeBinding = 'text';
  expect(restorePostgresStructureColumnPairs(differences, saved)).toEqual({ pairs, selected: [], unavailable: 'new_code' });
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

it('单个父表可补建并复制已选子分区，复制选项不能另行指定表或未选分区', () => {
  const preview = request(), partition = JSON.stringify(['partition', 'leaf']);
  const table = { ...preview.tables[0], selected: [partition], copyPartitions: [partition] };
  expect(validateCommand('postgres.structureCompare.batch.preview', { ...preview, tables: [table] })).toEqual({ ...preview, tables: [table] });
  for (const changed of [[partition, partition], ['未选分区'], []])
    expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, tables: [{ ...table, copyPartitions: changed }] })).toThrow();
  expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, tables: [{ ...table, sql: 'SELECT 1' }] })).toThrow();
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

it('比较已暂存的待建表时只接收批次中已有的建表配对', () => {
  const batch = request(), [existing, creation] = batch.tables;
  const pairs = batch.tables.map(({ source, target }) => ({ source, target }));
  const read = { source: { ...batch.source, table: existing.source }, target: { ...batch.target, table: existing.target },
    taskId: batch.taskId, tablePairs: pairs, createTablePairs: [pairs[1]] };
  expect(validateCommand('postgres.structureCompare.read', read)).toEqual(read);
  expect(() => validateCommand('postgres.structureCompare.read', { ...read, createTablePairs: [{ source: creation.source, target: existing.target }] })).toThrow();
  expect(() => validateCommand('postgres.structureCompare.read', { ...read, createTablePairs: [{ ...pairs[1], withData: true }] })).toThrow();
  expect(() => validateCommand('postgres.structureCompare.preview', { ...read, comparison: existing.comparison, selected: existing.selected })).toThrow();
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

it('依赖目录只接受限定关系名，批次引用视图与所选差异各自校验', () => {
  const regular = request();
  const source = { ...regular.source, objects: [{ name: '"public"."源表"', kind: 'table' }] };
  expect(validateCommand('postgres.structureCompare.dependencies', source)).toEqual(source);
  for (const objects of [[], [source.objects[0], source.objects[0]], [{ name: '"pg_catalog"."pg_class"', kind: 'table' }],
    [{ name: '未限定名', kind: 'view' }], [{ ...source.objects[0], kind: 'sequence' }]]) {
    expect(() => validateCommand('postgres.structureCompare.dependencies', { ...source, objects })).toThrow();
  }
  expect(() => validateCommand('postgres.structureCompare.dependencies', { ...source, sql: 'SELECT 1' })).toThrow();
  const pair = { source: '"public"."左侧视图"', target: '"目标"."右侧视图"' };
  const preview = { ...regular, viewPairs: [pair] };
  expect(validateCommand('postgres.structureCompare.batch.preview', preview)).toEqual(preview);
  expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, viewPairs: [{ ...pair, create: true }] })).toThrow();
  expect(() => validateCommand('postgres.structureCompare.batch.preview', { ...preview, views: [{
    ...pair, create: false, comparison: 'b'.repeat(64), selected: ['definition'],
  }] })).toThrow();
});

it('按当前 schema 补选递归依赖，循环终止且占用时不回退原限定名', async () => {
  const make = (name: string, kind: PostgresDirectoryCandidate['kind'], create: boolean): PostgresDirectoryCandidate =>
    ({ source: `"来源"."${name}"`, target: `"目标"."${name}"`, kind, create });
  const root = make('汇总', 'view', true), detail = make('明细', 'table', true), parent = make('父表', 'table', true);
  const existing = make('已有视图', 'view', false), occupied = make('名称占用', 'table', true);
  const options = [root, detail, parent, existing];
  const edges = new Map([[root, [detail, existing]], [detail, [parent]], [parent, [detail, occupied]]]);
  const rounds: string[][] = [];
  const result = await collectPostgresDirectoryDependencies({ selected: [root], candidates: new Map(options.map(item => [item.source, item])),
    paired: [], catalogue: [[], [{ name: occupied.source, kind: 'table' }, { name: occupied.target, kind: 'occupied' }]],
    schemas: { source: '来源', target: '目标' }, read: async objects => {
      rounds.push(objects.map(item => item.name));
      return objects.map(({ name }) => ({ name, dependencies: (edges.get(options.find(item => item.source === name)!) ?? [])
        .map(({ source: name, kind }) => ({ name, kind })) }));
    },
  });
  expect(rounds).toEqual([[root.source], [detail.source], [parent.source]]);
  expect(result).toEqual({ found: [detail, existing, parent], unresolved: [occupied.source] });
});

it('目录补选整棵分区树，并避免把随树生成的叶分区加入表配对', async () => {
  const candidate = (name: string, kind: PostgresDirectoryCandidate['kind'], create = true): PostgresDirectoryCandidate =>
    ({ source: `"来源"."${name}"`, target: `"目标"."${name}"`, kind, create });
  const view = candidate('视图', 'view'), table = candidate('表', 'table', false), root = candidate('父表', 'table');
  const leaf = candidate('叶片', 'table', false), other = candidate('另一叶片', 'table');
  const request: Parameters<typeof collectPostgresDirectoryDependencies>[0] = {
    selected: [view, table], paired: [], candidates: new Map([view, table, root, leaf].map(item => [item.source, item])),
    catalogue: [[], [{ name: leaf.target, kind: 'table' }]], schemas: { source: '来源', target: '目标' },
    read: async objects => objects.map(({ name }) => ({ name, dependencies: name === view.source
      ? [{ name: leaf.source, kind: 'table', partitionRoot: root.source }] : name === table.source
        ? [{ name: other.source, kind: 'table', partitionRoot: root.source }] : [] })),
  };
  expect(await collectPostgresDirectoryDependencies(request)).toEqual({ found: [root], unresolved: [] });
  await expect(collectPostgresDirectoryDependencies({ ...request, paired: [leaf] })).rejects.toThrow('移除该子分区的单独配对');
});
