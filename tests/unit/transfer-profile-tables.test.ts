import { expect, it } from 'vitest';
import { profileTableList, selectProfileTables } from '../../src/renderer/transferProfileTables';
import { pendingTransferProfile, singlePostgresTransfer, type SplitSource } from '../../src/renderer/transferSplitProfile';
import { mysqlDataTransferConfigurationSchema } from '../../src/shared/mysqlDataTransfer';
import { postgresTableTransferBatchConfigurationSchema } from '../../src/shared/postgresTableTransfer';
import { sqliteTableTransferConfigurationSchema } from '../../src/shared/sqliteTableCreate';

const source = { connectionId: 'from', database: 'sales' };
const target = { connectionId: 'to', database: 'archive' };
const alternate = { connectionId: 'mirror', database: 'stage' };
const key = { name: 'business_key', columns: ['sku'] };

it('SQLite 混合方案只载入已有表，保留列和业务键，拒绝顺序、名称或目标不符的表对', () => {
  const plan = sqliteTableTransferConfigurationSchema.parse({ targetConnectionId: 'to',
    copy: { sourceConnectionId: 'from', mode: 'data', includeTriggers: true, tables: [
      { source: 'catalog', name: 'next' }, { source: 'items', name: 'inventory', mode: 'merge',
        columns: [{ source: 'code', name: 'sku' }], matchKey: key },
      { source: 'sales', name: 'CATALOG', mode: 'replace' },
    ], views: [{ source: 'list', name: 'new_list' }] } });
  const full = { kind: 'sqlite' as const, configuration: plan };
  const { rows, omitted, target } = profileTableList(full);
  expect(omitted).toBe(2);
  expect(rows.map(row => row.mode)).toEqual(['merge', 'whole']);
  expect(selectProfileTables(full, rows, target)).toEqual({ kind: 'sqlite', configuration: {
    targetConnectionId: 'to', copy: { sourceConnectionId: 'from', mode: 'data', tables: plan.copy.tables.slice(1) } } });
  expect(selectProfileTables(full, [rows[0]], { connectionId: 'mirror', database: 'main' }))
    .toMatchObject({ configuration: { targetConnectionId: 'mirror', copy: { tables: [plan.copy.tables[1]] } } });
  expect(selectProfileTables(full, [rows[1]], { connectionId: 'from', database: 'main' })).toBeUndefined();
  expect(selectProfileTables(full, rows, alternate)).toBeUndefined();
  for (const selection of [[], [...rows].reverse(), [rows[0], rows[0]], [{ source: 'catalog', target: 'next' }],
    [{ ...rows[1], target: 'new' }], [rows[0], { source: 'absent', target: 'lost' }]]) {
    expect(selectProfileTables(full, selection, target)).toBeUndefined();
  }
  expect(pendingTransferProfile(full, [rows[0]])).toBeUndefined();
});

it('PostgreSQL 混合方案取一张已有表时沿用条件替换和列配对，默认新建方式不改变单表执行', () => {
  const pair = { source: '"public"."book"', target: '"store"."inventory"', mode: 'replace',
    mapping: [{ source: 'code', target: 'sku', key: false }],
    sourceFilter: { mode: 'any', rules: [{ column: 'code', operator: '>=', value: '5' }] },
    replacement: { scope: 'filtered', filter: { mode: 'all', rules: [{ column: 'sku', operator: '<', value: '90' }] } } };
  const configuration = postgresTableTransferBatchConfigurationSchema.parse({
    source, target, mode: 'create-data', tables: [pair, { source: '"public"."a"', target: '"store"."b"' }],
  });
  const full = { kind: 'postgres_batch' as const, configuration };
  const list = profileTableList(full);
  expect(list.rows).toEqual([{ source: pair.source, target: pair.target, mode: 'range', filtered: true }]);
  expect(list.omitted).toBe(1);
  const draft = selectProfileTables(full, list.rows, alternate);
  if (draft?.kind !== 'postgres_batch') throw Error('单表草稿丢失');
  expect(singlePostgresTransfer(draft.configuration)).toEqual({ ...pair, source: { ...source, table: pair.source },
    target: { ...alternate, table: pair.target } });
  expect(configuration.target).toEqual(target);
  expect(selectProfileTables(full, configuration.tables, alternate)).toBeUndefined();
});

it('MySQL 和 MariaDB 保留覆盖方式、两端筛选，裁剪对象别名和建表配置，避免写到未选来源', () => {
  const rule = { table: 'sales', filterMode: 'all', filters: [{ column: 'region', operator: '=', value: 'east' }] };
  const plan = mysqlDataTransferConfigurationSchema.parse({
    source, target, content: 'all', tables: ['sales', 'stores', 'catalog'], views: ['unavailable'], includeTriggers: true,
    tableNames: [{ source: 'sales', target: 'STORES' }, { source: 'stores', target: 'store_copy' }, { source: 'catalog', target: 'items' }],
    tableContents: [{ table: 'sales', content: 'replaceRange' }, { table: 'catalog', content: 'merge' }],
    mappings: [{ table: 'catalog', fields: [{ source: 'code', target: 'sku' }], matchKey: key }],
    sourceFilters: [rule], targetFilters: [rule],
  });
  const full: SplitSource = { kind: 'mysql', configuration: plan };
  const { rows, omitted } = profileTableList(full);
  expect(omitted).toBe(2);
  expect(rows.map(row => row.mode)).toEqual(['range', 'merge']);
  expect(JSON.stringify(rows)).not.toContain('east');
  expect(selectProfileTables(full, [rows[0]], alternate)).toEqual({ kind: 'mysql', configuration: {
    source, target: alternate, tables: ['sales'], tableNames: [plan.tableNames![0]], content: 'all',
    tableContents: [plan.tableContents![0]], sourceFilters: [rule], targetFilters: [rule],
  } });
  expect(selectProfileTables(full, [rows[0]], { ...source, database: 'SALES' })).toBeUndefined();
  expect(selectProfileTables(full, [rows[1]], source)).toEqual({ kind: 'mysql', configuration: {
    source, target: source, tables: ['catalog'], content: 'all', mappings: plan.mappings,
    tableContents: [plan.tableContents![1]], tableNames: [plan.tableNames![2]],
  } });
  expect(plan.tables).toHaveLength(3);
  expect(plan.target).toEqual(target);
  expect(pendingTransferProfile(full, [rows[1]])).toBeUndefined();
});
