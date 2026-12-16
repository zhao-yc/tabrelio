import { expect, it, vi } from 'vitest';
import { collectCrossEngineParents, type CrossEngineParentReference } from '../../src/renderer/crossEngineTransferDependencies';

type Options = Parameters<typeof collectCrossEngineParents>[0];
const pg = (name: string, schema = 'public') => `"${schema}"."${name}"`;
const field = (source: string, target = source) => ({ source, target });
const parent = (source: string, local = 'parent_id', remote = 'id'): CrossEngineParentReference => ({ source, local: [local], remote: [remote] });

it('数据需求沿缺表传播，已存在的父表只加入一次且不再展开', async () => {
  const readParents = vi.fn(async (name: string) => new Map([
    [pg('structure'), [parent(pg('shared'))]],
    [pg('with_rows'), [parent(pg('middle'))]],
    [pg('middle'), [parent(pg('shared'), 'parent_id', 'alt_key')]],
    [pg('shared'), [parent(pg('base'))]],
  ]).get(name) ?? []);
  const current: Options['current'] = [
    { source: pg('structure'), target: 'structure_copy', destination: 'create-structure', fields: [field('parent_id')] },
    { source: pg('with_rows'), target: 'rows_copy', destination: 'create', fields: [field('parent_id')] },
  ];
  const result = await collectCrossEngineParents({ reverse: false, current, writableSchemas: [], readParents,
    readOccupants: async targets => new Map(targets.filter(name => name === 'base').map(name => [name, 'table'])) });
  expect(result).toEqual([
    { source: pg('shared'), target: 'shared', destination: 'create', requiredColumns: new Set(['id', 'alt_key']) },
    { source: pg('middle'), target: 'middle', destination: 'create', requiredColumns: new Set(['id']) },
    { source: pg('base'), target: 'base', destination: 'reference', requiredColumns: new Set(['id']) },
  ]);
  expect(readParents).not.toHaveBeenCalledWith(pg('base'));
  expect(current.map(pair => pair.destination)).toEqual(['create-structure', 'create']);
});

it('反向补选沿用子表所在的 schema，同时保留手工绑定的异名父键', async () => {
  const children: Options['current'] = [
    { source: 'child', target: pg('child_copy', 'archive'), destination: 'create-structure', fields: [field('parent_id'), field('ref_id')] },
    { source: 'explicit', target: pg('existing', 'central'), destination: 'reference', fields: [field('code', 'legacy_code')] },
  ];
  const readParents = vi.fn(async (name: string) => name === 'child' ? [parent('explicit', 'ref_id', 'code'), parent('middle')] : []);
  expect(await collectCrossEngineParents({ reverse: true, current: children, writableSchemas: ['archive'], readParents,
    readOccupants: async () => new Map() })).toEqual([
    { source: 'middle', target: pg('middle', 'archive'), destination: 'create-structure', requiredColumns: new Set(['id']) },
  ]);
  expect(readParents).not.toHaveBeenCalledWith('explicit');
});

it('歧义位置、同名对象和缺失父键映射都阻止补选', async () => {
  const child: Options['current'][number] = { source: 'child', target: pg('child', 'archive'), destination: 'create', fields: [field('parent_id')] };
  const common = { reverse: true, writableSchemas: ['archive', 'sales'], readParents: async () => [parent('parent')],
    readOccupants: async () => new Map<string, 'occupied'>([[pg('parent', 'archive'), 'occupied']]) };
  await expect(collectCrossEngineParents({ ...common, current: [child] })).rejects.toThrow('候选目标');
  await expect(collectCrossEngineParents({ ...common, current: [child, { ...child, source: 'another', target: pg('another', 'sales') }] }))
    .rejects.toThrow('多个目标位置');
  await expect(collectCrossEngineParents({ ...common, current: [child,
    { source: 'parent', target: pg('renamed'), destination: 'reference', fields: [field('other')] },
  ] })).rejects.toThrow('映射键列 id');
});

it('跳过未选中的映射，阻止自动创建指向来源库以外的外键配对', async () => {
  const child: Options['current'][number] = { source: 'child', target: pg('child'), destination: 'create', fields: [field('id')] };
  const common = { reverse: true, writableSchemas: ['public'],
    readParents: async () => [{ ...parent('other.parent'), outsideDatabase: true as const }],
    readOccupants: vi.fn(async () => new Map()) };
  expect(await collectCrossEngineParents({ ...common, current: [child] })).toEqual([]);
  await expect(collectCrossEngineParents({ ...common, current: [{ ...child, fields: [field('parent_id')] }] })).rejects.toThrow('来源库之外');
  expect(common.readOccupants).not.toHaveBeenCalled();
});
