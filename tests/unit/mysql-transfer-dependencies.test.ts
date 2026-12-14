import { describe, expect, it, vi } from 'vitest';
import { collectMysqlTransferDependencies } from '../../src/renderer/mysqlDataTransferDependencies';
import type { MysqlDataTransferDependencyObject, MysqlDataTransferTableReference } from '../../src/shared/mysqlDataTransfer';
import type { SchemaCompareCatalogueObject } from '../../src/shared/schemaCompare';

const ref = (table: string, database = 'source') => ({ table, database });
const table = (name: string, innoDB = true): SchemaCompareCatalogueObject => ({ name, baseTable: true, innoDB });
const view = (name: string): SchemaCompareCatalogueObject => ({ name, baseTable: false, innoDB: false, view: true });
const readGraph = (graph: Record<string, MysqlDataTransferTableReference[]>) => vi.fn(async (items: MysqlDataTransferDependencyObject[]) =>
  items.map(item => ({ ...item, references: graph[item.table] ?? [] })));

describe('MySQL／MariaDB 传输依赖补选', () => {
  it('保留已配对的表和同名目标对象，沿多层关系继承实际数据选项', async () => {
    const read = readGraph({ report: [ref('detail'), ref('borrowed_view')], detail: [ref('middle')],
      writes: [ref('leaf'), ref('paired')], middle: [ref('leaf')], leaf: [ref('middle'), ref('existing_parent')] });
    const result = await collectMysqlTransferDependencies({ sourceDatabase: 'source', targetDatabase: 'target', read,
      selected: [{ table: 'report', kind: 'view', target: 'report_copy', mode: 'schema' },
        { table: 'writes', kind: 'table', target: 'writes', mode: 'all' }, { table: 'paired', kind: 'table', target: 'paired_copy' }],
      sourceCatalogue: [view('report'), view('detail'), view('borrowed_view'), ...['writes', 'middle', 'leaf', 'paired', 'existing_parent'].map(name => table(name))],
      targetCatalogue: [view('borrowed_view'), table('existing_parent'), table('paired_copy')], parentMappings: [], viewMappings: [],
    });
    expect(result).toEqual({ addedTables: [{ table: 'leaf', content: 'all' }, { table: 'middle', content: 'all' }],
      addedViews: ['detail'], externalParents: [ref('existing_parent')], externalViews: [], missingMappings: [] });
    expect(read.mock.calls.flatMap(([items]) => items.map(item => item.table))).toEqual(['report', 'writes', 'detail', 'leaf', 'middle']);
  });

  it('保留异名父表映射并引导配置库外视图，不把它们加入本批', async () => {
    const read = readGraph({ report: [ref('items'), ref('external_view', 'other')], items: [ref('owners')] });
    const result = await collectMysqlTransferDependencies({ sourceDatabase: 'source', targetDatabase: 'target', read,
      selected: [{ table: 'report', target: 'report', kind: 'view', mode: 'schema' }], sourceCatalogue: [view('report'), table('items'), table('owners')],
      targetCatalogue: [table('owners_copy')], parentMappings: [{ source: ref('owners'), target: ref('owners_copy', 'target') }], viewMappings: [],
    });
    expect(result).toEqual({ addedTables: [{ table: 'items', content: 'schema' }], addedViews: [], externalParents: [ref('owners')],
      externalViews: [ref('external_view', 'other')], missingMappings: ['other.external_view'] });
  });

  it.each([view('parent'), table('Parent'), table('parent', false)])('目标名称冲突时拒绝补选 $name', async occupied => {
    const read = readGraph({ child: [ref('parent')] });
    await expect(collectMysqlTransferDependencies({ sourceDatabase: 'source', targetDatabase: 'target', read,
      selected: [{ table: 'child', target: 'child', kind: 'table', mode: 'all' }], sourceCatalogue: [table('child'), table('parent')],
      targetCatalogue: [occupied], parentMappings: [], viewMappings: [],
    })).rejects.toThrow('依赖「source.parent」的目标名称已被');
  });

  it('依赖超过现有批次上限时不读取下一层', async () => {
    const parents = Array.from({ length: 32 }, (_, index) => 'parent_' + index);
    const read = readGraph({ child: parents.map(name => ref(name)) });
    await expect(collectMysqlTransferDependencies({ sourceDatabase: 'source', targetDatabase: 'target', read,
      selected: [{ table: 'child', target: 'child', kind: 'table', mode: 'all' }], sourceCatalogue: [table('child'), ...parents.map(name => table(name))],
      targetCatalogue: [], parentMappings: [], viewMappings: [],
    })).rejects.toThrow('超过 32 个对象');
    expect(read).toHaveBeenCalledTimes(1);
  });
});
