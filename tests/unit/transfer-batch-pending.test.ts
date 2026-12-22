import { expect, it } from 'vitest';
import { pendingTransferProfile, type SplitSource } from '../../src/renderer/transferSplitProfile';
import { mysqlDataTransferConfigurationSchema } from '../../src/shared/mysqlDataTransfer';
import { postgresTableTransferBatchConfigurationSchema } from '../../src/shared/postgresTableTransfer';

const source = { connectionId: 'from', database: 'stock' };
const target = { connectionId: 'to', database: 'store' };
const pairs = ['a', 'b', 'c'].map(name => ({ source: name, target: 'out_' + name }));
const key = { name: 'stock_key', columns: ['sku'] };

it('SQLite 提取暂缓表保留异名列和业务键，后续改变原数据不会影响快照', () => {
  const tables = pairs.map(pair => ({ source: pair.source, name: pair.target, mode: 'merge' as const,
    columns: [{ source: 'code', name: 'sku' }], matchKey: key }));
  const full = { targetConnectionId: 'to', copy: { sourceConnectionId: 'from', mode: 'append' as const, tables } };
  const saved = pendingTransferProfile({ kind: 'sqlite', configuration: full }, [pairs[1]]);
  expect(saved).toEqual({ kind: 'sqlite', configuration: { ...full, copy: { ...full.copy, tables: [tables[1]] } } });
  tables[1].columns[0].name = 'changed';
  expect(saved).toMatchObject({ configuration: { copy: { tables: [{ columns: [{ name: 'sku' }] }] } } });
});

it('表对错位、重复、缺项、没有分组及混入新建表均拒绝保存', () => {
  const tables = pairs.map(pair => ({ source: pair.source, name: pair.target }));
  const full: SplitSource = { kind: 'sqlite', configuration: { targetConnectionId: 'to',
    copy: { sourceConnectionId: 'from', mode: 'append', tables } } };
  for (const selection of [[], pairs, pairs.slice(0, 2).reverse(), [pairs[0], pairs[0]],
    [pairs[1], { source: 'missing', target: 'absent' }], [{ ...pairs[2], target: 'wrong' }]]) {
    expect(pendingTransferProfile(full, selection)).toBeUndefined();
  }
  full.configuration.copy.tables[0].mode = 'structure';
  expect(pendingTransferProfile(full, [pairs[1]])).toBeUndefined();
});

it('PostgreSQL 单表恢复覆盖方式、字段和两端筛选，多表保留批次默认与原顺序', () => {
  const names = pairs.map(pair => ({ source: '"public"."' + pair.source + '"', target: '"other"."' + pair.target + '"' }));
  const entry = { ...names[0], mode: 'replace', mapping: [{ source: 'code', target: 'sku', key: false }],
    sourceFilter: { mode: 'any', rules: [{ column: 'code', operator: '>=', value: '5' }] },
    replacement: { scope: 'filtered', filter: { mode: 'all', rules: [{ column: 'sku', operator: '<', value: '90' }] } } };
  const configuration = postgresTableTransferBatchConfigurationSchema.parse({
    source, target, mode: 'append', tables: [entry, names[1], names[2]],
  });
  const full = { kind: 'postgres_batch' as const, configuration };
  expect(pendingTransferProfile(full, [names[0]])).toEqual({ kind: 'postgres', configuration: {
    source: { ...source, table: entry.source }, target: { ...target, table: entry.target },
    mode: entry.mode, mapping: entry.mapping, sourceFilter: entry.sourceFilter, replacement: entry.replacement,
  } });
  expect(pendingTransferProfile(full, [names[1]])).toMatchObject({ kind: 'postgres', configuration: { mode: 'append' } });
  expect(pendingTransferProfile(full, [names[0], names[2]])).toEqual({
    kind: 'postgres_batch', configuration: { ...configuration, tables: [entry, names[2]] },
  });
});

it('MySQL／MariaDB 同时裁剪别名、写入方式、键及两端筛选，空配置不带入方案', () => {
  const mapping = { table: 'a', fields: [{ source: 'code', target: 'sku' }], matchKey: key };
  const condition = (table: string) => ({ table, filterMode: 'all', filters: [{ column: 'sku', operator: '>', value: '5' }] });
  const configuration = mysqlDataTransferConfigurationSchema.parse({
    source, target, content: 'append', tables: ['a', 'b', 'c'], tableNames: pairs.slice(0, 2),
    tableContents: [{ table: 'a', content: 'merge' }, { table: 'b', content: 'replaceRange' }],
    mappings: [mapping], sourceFilters: [condition('a'), condition('b')], targetFilters: [condition('b')],
  });
  const full = { kind: 'mysql' as const, configuration };
  expect(pendingTransferProfile(full, [pairs[0]])).toEqual({ kind: 'mysql', configuration: {
    source, target, content: 'append', tables: ['a'], tableNames: [pairs[0]], mappings: [mapping],
    tableContents: [configuration.tableContents![0]], sourceFilters: [condition('a')],
  } });
  expect(pendingTransferProfile(full, [pairs[1], { source: 'c', target: 'c' }])).toEqual({ kind: 'mysql', configuration: {
    source, target, content: 'append', tables: ['b', 'c'], tableNames: [pairs[1]], tableContents: [configuration.tableContents![1]],
    sourceFilters: [condition('b')], targetFilters: [condition('b')],
  } });
});
