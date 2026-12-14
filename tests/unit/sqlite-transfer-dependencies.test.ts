import { expect, it, vi } from 'vitest';
import { collectSqliteTransferDependencies } from '../../src/renderer/sqliteTransferDependencies';
import { validateCommand } from '../../src/shared/validation';
import type { SqliteTransferCatalogueObject, SqliteTransferDependencyObject } from '../../src/shared/sqliteTableCreate';

const object = (name: string, kind: SqliteTransferCatalogueObject['kind'] = 'table'): SqliteTransferCatalogueObject => ({ name, kind });
const graph = (edges: Record<string, string[]>) => vi.fn(async (objects: SqliteTransferDependencyObject[]) =>
  objects.map(item => ({ ...item, references: edges[item.name] ?? [] })));

it('按 SQLite ASCII 规则解析多层依赖，保留已有父表和冲突项', async () => {
  const read = graph({ summary: ['detail', 'existing'], detail: ['orders'], orders: ['OWNERS', 'line'], line: ['orders'] });
  const result = await collectSqliteTransferDependencies({ read, parentTables: [],
    selected: [{ name: 'summary', kind: 'view', target: 'summary_copy', mode: 'data' }],
    sourceCatalogue: [object('summary', 'view'), object('detail', 'view'), object('existing', 'view'), object('orders'), object('owners'), object('line')],
    targetCatalogue: [object('ORDERS', 'occupied'), object('Owners'), object('Existing', 'view')],
  });
  expect(result).toEqual({ addedTables: [{ source: 'orders', name: '', mode: 'data' }, { source: 'line', name: 'line', mode: 'data' }],
    addedViews: [{ source: 'detail', name: 'detail' }], parentTables: [{ source: 'owners', target: 'Owners' }] });
  expect(read.mock.calls.flatMap(([layer]) => layer.map(item => item.name))).toEqual(['summary', 'detail', 'orders', 'line']);
});

it('已有异名父表配对优先于同名对象，原配对失效时停止补选', async () => {
  const request = { read: graph({ orders: ['parents'] }), parentTables: [{ source: 'parents', target: 'renamed' }],
    selected: [{ name: 'orders', kind: 'table' as const, target: 'orders_copy', mode: 'structure' as const }],
    sourceCatalogue: [object('orders'), object('parents')], targetCatalogue: [object('parents'), object('renamed')],
  };
  expect((await collectSqliteTransferDependencies(request)).parentTables).toEqual(request.parentTables);
  await expect(collectSqliteTransferDependencies({ ...request, targetCatalogue: [object('parents'), object('renamed', 'view')] }))
    .rejects.toThrow('父表配对「parents → renamed」不可用');
});

it('结构目录中尚未选中的新表名称随补选保留，已占用名称须重新填写', async () => {
  const request = { read: graph({ report: ['orders'] }), parentTables: [], proposedTargets: new Map([['orders', 'orders_archive']]),
    selected: [{ name: 'report', kind: 'view' as const, target: 'report_copy', mode: 'structure' as const }],
    sourceCatalogue: [object('report', 'view'), object('orders')], targetCatalogue: [object('orders')],
  };
  expect((await collectSqliteTransferDependencies(request)).addedTables).toEqual([{ source: 'orders', name: 'orders_archive', mode: 'structure' }]);
  const targetCatalogue = [...request.targetCatalogue, object('orders_archive', 'occupied')];
  expect((await collectSqliteTransferDependencies({ ...request, targetCatalogue })).addedTables)
    .toEqual([{ source: 'orders', name: '', mode: 'structure' }]);
});

it('读取依赖只接收限定的对象和任务编号，拒绝重复关系及文件路径', () => {
  const request = { connectionId: 'sqlite', taskId: '8972ffd0-e6b7-4162-b1b2-288ba3368e21', purpose: 'references', objects: [{ name: 'orders', kind: 'table' }] };
  expect(validateCommand('sqlite.tableTransfer.dependencies', request)).toEqual(request);
  expect(() => validateCommand('sqlite.tableTransfer.dependencies', { ...request, objects: [...request.objects, { name: 'ORDERS', kind: 'view' }] })).toThrow();
  expect(() => validateCommand('sqlite.tableTransfer.dependencies', { ...request, path: '/tmp/database.sqlite' })).toThrow();
});

it('单张新表可随已有父表配对进入传输预览', () => {
  const input = { connectionId: 'target', database: 'main', taskId: 'sqlite-preview', copy: { sourceConnectionId: 'source', mode: 'data',
    tables: [{ source: 'orders', name: 'orders_copy' }], parentTables: [{ source: 'owners', target: 'owners_archive' }] } };
  expect(validateCommand('sqlite.tableCreate.preview', input)).toEqual(input);
  const { parentTables: _parents, ...unpaired } = input.copy;
  expect(() => validateCommand('sqlite.tableCreate.preview', { ...input, copy: unpaired })).toThrow();
});
