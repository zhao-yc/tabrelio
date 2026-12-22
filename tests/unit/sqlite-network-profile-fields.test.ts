import { expect, it } from 'vitest';
import { sqliteNetworkCompareProfileSchema } from '../../src/shared/sqliteNetworkCompare';
import { missingProfileFields, repairNetworkProfile, type FieldReplacement } from '../../src/renderer/sqliteNetworkProfileFields';

const sqlite = { connectionId: 'local', database: 'main', table: '库存' };
const postgres = { connectionId: 'remote', database: 'db', table: '"public"."stock"' };
const mysql = { ...postgres, table: 'stock', family: 'mysql' };
const mapping = [{ source: 'code', target: 'code', key: true }, { source: 'name', target: 'label', key: false },
  { source: '分区', target: 'region', key: true }];
const filters = {
  sqlite: { mode: 'and', filters: [{ column: 'code', operator: 'eq', value: { kind: 'integer', value: '9223372036854775807' } }] },
  network: { mode: 'all', group: { mode: 'all', children: [0, { mode: 'any', children: [1, 2, 3] }] }, rules: [
    { column: 'code', operator: '=', value: 'code' }, { column: 'picked', operator: '=', value: '1' },
    { column: 'picked', operator: '=', value: '2' }, { column: 'picked', operator: '=', value: '3', enabled: false },
  ] },
};
const profile = sqliteNetworkCompareProfileSchema.parse({
  family: 'sqlite-network', sqliteSide: 'source', source: sqlite, target: postgres, mapping, filters, matchFilteredKeys: true,
});
const columns = { source: ['编号', 'name', '分区'], target: ['id', 'label', 'region', 'flag'] };
const replacements: FieldReplacement[] = [
  { side: 'source', column: 'code', replacement: '编号' },
  { side: 'target', column: 'code', replacement: 'id' },
  { side: 'target', column: 'picked', replacement: 'flag' },
];

it('同名缺列按侧区分，映射排除已占用列，重复筛选、匹配键与映射只需确认一次', () => {
  expect(missingProfileFields(profile, columns)).toEqual([
    { side: 'source', column: 'code', key: true, filter: true, pairedWith: 'code', candidates: ['编号'] },
    { side: 'target', column: 'code', key: true, filter: true, pairedWith: 'code', candidates: ['id', 'flag'] },
    { side: 'target', column: 'picked', key: false, filter: true, candidates: columns.target },
  ]);
});

it('替换保留映射顺序、联合键、精确值、停用状态和原有分组，不改写原方案', () => {
  const before = structuredClone(profile);
  const next = repairNetworkProfile(profile, columns, [...replacements].reverse());
  expect(next.matchFilteredKeys).toBe(true);
  expect(next.mapping).toEqual([{ source: '编号', target: 'id', key: true }, ...mapping.slice(1)]);
  expect(next.filters).toEqual({
    sqlite: { mode: 'and', filters: [{ ...filters.sqlite.filters[0], column: '编号' }] },
    network: { ...filters.network, rules: filters.network.rules.map((rule, i) => ({ ...rule, column: i ? 'flag' : 'id' })) },
  });
  expect(missingProfileFields(next, columns)).toEqual([]);
  expect(profile).toEqual(before);
});

it('网络库在左时筛选跟随引擎，区分大小写及原型属性名', () => {
  const reverse = sqliteNetworkCompareProfileSchema.parse({ family: 'sqlite-network', sqliteSide: 'target',
    source: mysql, target: sqlite, filters, mapping: mapping.map(({ source, target, key }) => ({ source: target, target: source, key })) });
  const next = repairNetworkProfile(reverse, { source: ['region', 'label', 'CODE', 'constructor'], target: ['__proto__', 'name', '分区'] }, [
    { side: 'source', column: 'code', replacement: 'CODE' },
    { side: 'source', column: 'picked', replacement: 'constructor' },
    { side: 'target', column: 'code', replacement: '__proto__' },
  ]);
  expect(next.mapping[0]).toEqual({ source: 'CODE', target: '__proto__', key: true });
  expect(next.filters?.network?.rules.map(rule => rule.column)).toEqual(['CODE', 'constructor', 'constructor', 'constructor']);
  expect(next.filters?.sqlite?.filters[0].column).toBe('__proto__');
  expect(next.source).toEqual(mysql);
  expect(next.target).toEqual(sqlite);
});

it('确认时拒绝旧列恢复、候选消失、其他列缺失、遗漏替换和跨侧冒用', () => {
  for (const current of [{ ...columns, target: [...columns.target, 'picked'] }, { ...columns, source: ['name', '分区'] },
    { ...columns, target: ['region', 'id', 'flag'] }, { ...columns, source: ['编号', 'code', '分区'] }]) {
    expect(() => repairNetworkProfile(profile, current, replacements)).toThrow('表字段已变化');
  }
  for (const changes of [replacements.slice(1), [...replacements, replacements[0]], [replacements[0], replacements[0], replacements[2]],
    [{ ...replacements[0], replacement: 'id' }, ...replacements.slice(1)],
    [{ ...replacements[0], replacement: 'name' }, ...replacements.slice(1)]]) {
    expect(() => repairNetworkProfile(profile, columns, changes)).toThrow('表字段已变化');
  }
});

it('两个映射不能共用替换列，只有停用条件失效仍可直接载入', () => {
  expect(() => repairNetworkProfile(profile, { ...columns, source: ['编号', '分区'] },
    [...replacements, { side: 'source', column: 'name', replacement: '编号' }])).toThrow('配对无效');
  const disabled = structuredClone(profile);
  disabled.filters!.network!.rules[3].column = '停用字段';
  expect(missingProfileFields(disabled, { source: ['code', 'name', '分区'], target: ['code', 'label', 'region', 'picked'] })).toEqual([]);
});
