import { expect, it } from 'vitest';
import { suggestCrossEngineMixedPairs, suggestCrossEnginePairs } from '../../src/renderer/crossEngineTransferPairs';
import type { PostgresStructureCatalogueObject } from '../../src/shared/postgresStructureCompare';
import type { SchemaCompareCatalogueObject } from '../../src/shared/schemaCompare';

const pg = (schema: string, name: string): PostgresStructureCatalogueObject => ({ name: `"${schema}"."${name}"`, kind: 'table' });
const mysql = (name: string): SchemaCompareCatalogueObject => ({ name, innoDB: true, baseTable: true });

it('双向只建议短名唯一的已有表，跳过分区子表和已配置的配对', () => {
  const left = [pg('sales', 'orders'), pg('public', 'audit'), pg('legacy', 'audit'), pg('public', 'items'),
    { ...pg('public', 'flags'), partition: true as const }];
  const right = ['orders', 'audit', 'flags', 'items'].map(mysql);
  expect(suggestCrossEnginePairs(left, right, { reverse: false, creating: false, schema: '',
    current: [{ source: '"public"."items"', target: 'custom_items' }] })).toEqual([{ source: '"sales"."orders"', target: 'orders' }]);
  expect(suggestCrossEnginePairs(left, right, { reverse: true, creating: false, schema: '',
    current: [{ source: 'manual_items', target: '"public"."items"' }] })).toEqual([{ source: 'orders', target: '"sales"."orders"' }]);
});

it('新建目标时按目标方言识别占用，保持指定的 PostgreSQL schema', () => {
  const left = [pg('public', 'new_table'), pg('public', 'taken'), pg('public', 'ambiguous'), pg('legacy', 'ambiguous')];
  expect(suggestCrossEnginePairs(left, [{ name: 'TAKEN', innoDB: false, baseTable: false, view: true }], {
    reverse: false, creating: true, schema: '', current: [],
  })).toEqual([{ source: '"public"."new_table"', target: 'new_table' }]);
  expect(suggestCrossEnginePairs([{ ...pg('归档 区', 'taken'), kind: 'occupied' }], ['taken', 'new_table'].map(mysql), {
    reverse: true, creating: true, schema: '归档 区', current: [],
  })).toEqual([{ source: 'new_table', target: '"归档 区"."new_table"' }]);
});

it('正向混合配对沿用已有表并补建缺表，跳过已占用名称和手工配对', () => {
  const left = ['existing', 'missing', 'taken', 'manual'].map(name => pg('public', name));
  expect(suggestCrossEngineMixedPairs(left, [mysql('existing'), { ...mysql('TAKEN'), innoDB: false, baseTable: false, view: true }], {
    reverse: false, schema: '', current: [{ source: '"public"."manual"', target: 'custom' }],
  })).toEqual({ existing: [{ source: '"public"."existing"', target: 'existing' }], missing: [{ source: '"public"."missing"', target: 'missing' }] });
});

it('反向混合配对统一限定到指定 schema，分区和同名视图占用的名称均不可补建', () => {
  const left = [pg('public', 'existing'), pg('public', 'missing'), pg('归档 区', 'existing'),
    { ...pg('归档 区', 'child'), partition: true as const }, { ...pg('归档 区', 'view'), kind: 'view' as const }];
  expect(suggestCrossEngineMixedPairs(left, ['existing', 'missing', 'child', 'view'].map(mysql), {
    reverse: true, schema: '归档 区', current: [],
  })).toEqual({ existing: [{ source: 'existing', target: '"归档 区"."existing"' }], missing: [{ source: 'missing', target: '"归档 区"."missing"' }] });
});

it('同一 PostgreSQL 短名可在指定 schema 内双向配对，已配对目标和分区子表仍被排除', () => {
  const schema = '归档.区';
  const left = [pg('public', 'orders'), pg(schema, 'orders'), pg(schema, 'stock'), pg('public', 'foreign_only'),
    { ...pg(schema, 'leaf'), partition: true as const }];
  const right = ['orders', 'leaf', 'foreign_only'].map(mysql);
  expect(suggestCrossEnginePairs(left, right, { reverse: false, creating: false, schema, current: [] }))
    .toEqual([{ source: '"归档.区"."orders"', target: 'orders' }]);
  expect(suggestCrossEnginePairs(left, right, { reverse: true, creating: false, schema,
    current: [{ source: 'historic_orders', target: '"public"."orders"' }] }))
    .toEqual([{ source: 'orders', target: '"归档.区"."orders"' }]);
  expect(suggestCrossEngineMixedPairs(left, right, { reverse: false, schema, current: [] })).toEqual({
    existing: [{ source: '"归档.区"."orders"', target: 'orders' }],
    missing: [{ source: '"归档.区"."stock"', target: 'stock' }],
  });
});
