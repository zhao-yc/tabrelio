import { expect, it, vi } from 'vitest';
import type { PostgresStructureCatalogueObject, PostgresStructureDependency, PostgresStructureDependencyObject } from '../../src/shared/postgresStructureCompare';
import { collectPostgresTransferDependencies } from '../../src/renderer/postgresTransferDependencies';

const object = (name: string, kind: PostgresStructureDependencyObject['kind'] = 'table') => ({ name, kind });
const label = (name: string, schema = 'source') => `"${schema}"."${name}"`;
const readGraph = (graph: Record<string, PostgresStructureDependency[]>) => vi.fn(async (objects: PostgresStructureDependencyObject[]) =>
  objects.map(({ name }) => ({ name, dependencies: graph[name] ?? [] })));

it('按目标 schema 递归补选新对象并把已有父表和父视图交给各自配对', async () => {
  const root = label('root'), child = label('child'), base = label('base'), parent = label('parent'), reused = label('existing_view');
  const read = readGraph({ [root]: [object(child, 'view'), object(reused, 'view')], [child]: [object(base)], [base]: [object(parent)] });
  const readOccupied = vi.fn(async (names: string[]): Promise<PostgresStructureCatalogueObject[]> => names.includes(label('base', 'archive'))
    ? [{ name: label('base', 'archive'), kind: 'occupied' }] : []);
  const result = await collectPostgresTransferDependencies({ read, readOccupied, schemas: ['archive'], parentPairs: [], viewReferencePairs: [],
    selected: [{ name: root, kind: 'view', schema: 'archive', target: label('report', 'archive'), mode: 'create-data' }],
    sourceCatalogue: [object(root, 'view'), object(child, 'view'), object(base), object(parent), object(reused, 'view')],
    targetCatalogue: [object(label('parent', 'archive')), object(label('existing_view', 'archive'), 'view')],
  });
  expect(result).toEqual({ addedTables: [{ source: base, schema: 'archive', name: '', mode: 'create-data' }],
    addedViews: [{ source: child, schema: 'archive', name: 'child' }], parents: [{ source: parent, target: label('parent', 'archive') }],
    viewBindings: [{ source: reused, target: label('existing_view', 'archive'), kind: 'view' }] });
  expect(read.mock.calls.flatMap(([items]) => items.map(item => item.name))).toEqual([root, child, base]);
});

it('异名显式配对优先，多个目标 schema 时要求明确补选位置', async () => {
  const root = label('root'), second = label('second'), existing = label('existing'), alias = label('alias', 'archive');
  const selected = [{ ...object(root), schema: 'archive', target: label('root', 'archive'), mode: 'create-structure' as const },
    { ...object(second), schema: 'other', target: label('second', 'other'), mode: 'create-structure' as const }];
  const request = { selected, viewReferencePairs: [], read: readGraph({ [root]: [object(existing)] }), readOccupied: async () => [],
    schemas: ['archive', 'other'], sourceCatalogue: [object(root), object(second), object(existing)], targetCatalogue: [object(alias)] };
  await expect(collectPostgresTransferDependencies({ ...request, parentPairs: [] })).rejects.toThrow('关联了不同目标');
  expect((await collectPostgresTransferDependencies({ ...request, parentPairs: [{ source: existing, target: alias }] })).parents)
    .toEqual([{ source: existing, target: alias }]);
});

it('缺失子分区须通过可迁移的分区父表处理', async () => {
  const root = label('root'), leaf = label('leaf');
  await expect(collectPostgresTransferDependencies({ read: readGraph({ [root]: [object(leaf)] }), readOccupied: async () => [],
    schemas: ['archive'], parentPairs: [], viewReferencePairs: [],
    selected: [{ name: root, kind: 'table', schema: 'archive', target: label('root', 'archive'), mode: 'create-data' }],
    sourceCatalogue: [object(root), { ...object(leaf), partition: true }], targetCatalogue: [],
  })).rejects.toThrow('是子分区');
});

it('缺失子分区补选分区根表，同树已有子分区切换为生成目标', async () => {
  const view = label('snapshot'), table = label('events'), root = label('root'), first = label('first'), second = label('second', 'leaves');
  const read = readGraph({ [view]: [{ ...object(first), partitionRoot: root }, object(table)],
    [table]: [{ ...object(second), partitionRoot: root }] });
  const result = await collectPostgresTransferDependencies({ read, schemas: ['archive'], parentPairs: [], viewReferencePairs: [],
    readOccupied: async names => names.includes(label('root', 'archive')) ? [{ name: label('root', 'archive'), kind: 'occupied' }] : [],
    selected: [{ ...object(view, 'view'), schema: 'archive', target: label('snapshot', 'archive'), mode: 'create-data' }],
    sourceCatalogue: [object(view, 'view'), object(table), object(root), { ...object(first), partition: true }],
    targetCatalogue: [object(label('first', 'archive'))],
  });
  expect(result).toEqual({ addedTables: [
    { source: table, schema: 'archive', name: 'events', mode: 'create-data' },
    { source: root, schema: 'archive', name: '', mode: 'create-data' },
  ], addedViews: [], parents: [], viewBindings: [] });
  expect(read.mock.calls.map(([objects]) => objects)).toEqual([[object(view, 'view')], [object(table)], [object(root)]]);
});

it('子分区可显式指向已有目标，和待建分区树重叠时报告冲突', async () => {
  const table = label('events'), root = label('root'), leaf = label('leaf'), dest = label('existing_leaf', 'archive');
  const entry = (name: string) => ({ ...object(label(name)), target: label(name, 'archive'), schema: 'archive', mode: 'create-data' as const });
  const request = { read: readGraph({ [table]: [{ ...object(leaf), partitionRoot: root }] }), readOccupied: async () => [],
    schemas: ['archive'], parentPairs: [{ source: leaf, target: dest }], viewReferencePairs: [],
    sourceCatalogue: [object(table), object(root), { ...object(leaf), partition: true as const }], targetCatalogue: [object(dest)] };
  expect((await collectPostgresTransferDependencies({ ...request, selected: [entry('events')] })).parents).toEqual(request.parentPairs);
  await expect(collectPostgresTransferDependencies({ ...request, selected: [entry('events'), entry('root')] })).rejects.toThrow('移除该子分区的单独配对');
});

it('已有父表只有 REFERENCES 权限时仍保留显式配对供预览核验', async () => {
  const child = label('child'), parent = label('parent'), dest = label('allowed_parent', 'archive');
  const readOccupied = vi.fn(async (): Promise<PostgresStructureCatalogueObject[]> => [{ name: dest, kind: 'occupied' }]);
  const result = await collectPostgresTransferDependencies({ read: readGraph({ [child]: [object(parent)] }), readOccupied,
    schemas: ['archive'], parentPairs: [{ source: parent, target: dest }], viewReferencePairs: [], sourceCatalogue: [object(child)], targetCatalogue: [],
    selected: [{ name: child, kind: 'table', schema: 'archive', target: label('child', 'archive'), mode: 'create-data' }],
  });
  expect(readOccupied).toHaveBeenCalledWith([dest]);
  expect(result.parents).toEqual([{ source: parent, target: dest }]);
});
