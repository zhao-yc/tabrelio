import { describe, expect, it, vi } from 'vitest';
import type { MysqlDataTransferDependencyObject, MysqlDataTransferTableReference } from '../../src/shared/mysqlDataTransfer';
import type { SchemaCompareCatalogueObject } from '../../src/shared/schemaCompare';
import { collectMysqlStructureDependencies, mysqlStructureTriggerBindings } from '../../src/renderer/mysqlStructureDependencies';

const ref = (table: string, database = 'source') => ({ table, database });
const table = (name: string): SchemaCompareCatalogueObject => ({ name, baseTable: true, innoDB: true });
const view = (name: string): SchemaCompareCatalogueObject => ({ name, baseTable: false, innoDB: false, view: true });
const draft = { source: 'child_report', target: 'child_copy', kind: 'view' as const };
const readGraph = (graph: Record<string, MysqlDataTransferTableReference[]>, triggers: Record<string, MysqlDataTransferTableReference[]> = {}) =>
  vi.fn(async (objects: MysqlDataTransferDependencyObject[]) => objects.map(item => ({ ...item, references: graph[item.table] ?? [],
    triggerReferences: triggers[item.table] })));

describe('MySQL／MariaDB 结构比较依赖补选', () => {
  it('递归加入缺失对象并留空占用的目标名，已有异名和同名依赖作为边界', async () => {
    const read = readGraph({ child_report: [ref('child_detail'), ref('parent_report')], child_detail: [ref('orders'), ref('same_view')],
      orders: [ref('regions'), ref('owners', 'other')] });
    const result = await collectMysqlStructureDependencies({ database: 'source', read, creations: [draft],
      catalogue: [[view('child_report'), view('child_detail'), view('parent_report'), view('same_view'), table('orders'), table('regions')],
        [table('Orders'), table('regions_copy'), view('same_view'), view('parent_copy')]],
      pairs: [{ source: 'regions', target: 'regions_copy' }], viewPairs: [{ source: 'parent_report', target: 'parent_copy' }],
    });
    expect(result).toEqual({ additions: [{ source: 'child_detail', target: 'child_detail', kind: 'view' },
      { source: 'orders', target: '', kind: 'table' }], external: 1 });
    expect(read.mock.calls.flatMap(([objects]) => objects.map(object => object.table))).toEqual(['child_report', 'child_detail', 'orders']);
  });

  it('已有配对类型变化时拒绝将引用改绑到另一个同名对象', async () => {
    const read = readGraph({ child_report: [ref('parent_report')] });
    await expect(collectMysqlStructureDependencies({ database: 'source', read, creations: [draft], pairs: [],
      viewPairs: [{ source: 'parent_report', target: 'parent_copy' }],
      catalogue: [[view('child_report'), view('parent_report')], [table('parent_copy'), view('parent_report')]],
    })).rejects.toThrow('依赖「parent_report」的已有配对已失效');
  });

  it('同名目标已被另一来源配对时引导指定空闲名称', async () => {
    const read = readGraph({ child_report: [ref('orders')] });
    const result = await collectMysqlStructureDependencies({ database: 'source', read, creations: [draft],
      pairs: [{ source: 'old_orders', target: 'orders' }], viewPairs: [],
      catalogue: [[view('child_report'), table('orders'), table('old_orders')], [table('orders')]],
    });
    expect(result.additions).toEqual([{ source: 'orders', target: '', kind: 'table' }]);
  });

  it('循环外键只读取各表一次，并保留原有补建目标名', async () => {
    const read = readGraph({ first: [ref('second')], second: [ref('first')] });
    const result = await collectMysqlStructureDependencies({ database: 'source', read, creations: [{ source: 'first', target: 'first_alias', kind: 'table' }],
      pairs: [], viewPairs: [], catalogue: [[table('first'), table('second')], []],
    });
    expect(result.additions).toEqual([{ source: 'second', target: 'second', kind: 'table' }]);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('从视图底表展开触发器引用，只补建目标缺少的表', async () => {
    const read = readGraph({ child_report: [ref('items')] }, {
      items: [ref('audit'), ref('counter'), ref('across', 'other')], audit: [ref('items'), ref('same')],
    });
    const result = await collectMysqlStructureDependencies({ database: 'source', read, creations: [draft],
      pairs: [{ source: 'counter', target: 'counter_archive' }], viewPairs: [],
      catalogue: [[view('child_report'), table('items'), table('audit'), table('counter'), table('same')], [table('counter_archive'), table('same')]],
    });
    expect(result).toEqual({ additions: [{ source: 'items', target: 'items', kind: 'table' },
      { source: 'audit', target: 'audit', kind: 'table' }], external: 1 });
    expect(read.mock.calls.flatMap(([objects]) => objects.map(object => object.table))).toEqual(['child_report', 'items', 'audit']);
  });

  it('预填触发器的异名或同名配对，保留库外或目标已占用的依赖供手工处理', () => {
    const input = { sourceDatabase: 'source', targetDatabase: 'target', targetCatalogue: ['counter_archive', 'counter', 'same', 'busy'].map(table),
      pairs: [{ source: 'counter', target: 'counter_archive' }, { source: 'other', target: 'busy' }],
      dependencies: [{ table: 'items', kind: 'table' as const, references: [],
        triggerReferences: [ref('audit'), ref('counter'), ref('same'), ref('busy'), ref('audit', 'other')] },
      { table: 'audit', kind: 'table' as const, references: [], triggerReferences: [ref('same')] }],
    };
    expect(mysqlStructureTriggerBindings(input)).toEqual({
      triggerReferences: [ref('counter'), ref('same'), ref('busy'), ref('audit', 'other')],
      triggerMappings: [{ source: ref('counter'), target: ref('counter_archive', 'target') }, { source: ref('same'), target: ref('same', 'target') }],
    });
    expect(() => mysqlStructureTriggerBindings({ ...input, targetCatalogue: [table('counter')] }))
      .toThrow('依赖「counter」的已有配对已失效');
  });
});
