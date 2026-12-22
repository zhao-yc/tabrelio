import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DataCompareProfileFiles } from '../../src/main/dataCompareProfileFiles';
import { writeQueryFileBytes } from '../../src/main/queryFiles';
import { LocalStore } from '../../src/main/storage';
import { bindCompareProfileFile, compareProfileFileSchema } from '../../src/shared/dataCompareProfileFile';
import { dataCompareProfileSchema, type DataCompareProfileScope } from '../../src/shared/dataCompareProfiles';
import { profileFileSlots } from '../../src/shared/profileFile';
import { validateCommand } from '../../src/shared/validation';

const wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const protector = { available: () => false, encrypt() { throw Error('比较方案无需密码'); }, decrypt() { throw Error('比较方案无需密码'); } };
const families = ['sqlite', 'postgresql', 'mysql'] as const;
const mapping = [{ source: 'code', target: 'old_code', key: true }, { source: 'qty', target: 'old_qty', key: false }];
const cases: { scope: DataCompareProfileScope; configuration: unknown }[] = families.flatMap(family => {
  const left = { connectionId: family + '-origin', database: family === 'sqlite' ? 'main' : 'staging' };
  const right = { connectionId: family + '-destination', database: family === 'sqlite' ? 'main' : 'archive' };
  const source = family === 'postgresql' ? '"public"."stock"' : 'stock';
  const target = family === 'postgresql' ? '"archive"."inventory"' : 'inventory';
  const filter = family === 'sqlite' ? { column: 'code', targetColumn: 'old_code', value: { kind: 'integer', value: '9223372036854775807' } } :
    { column: 'code', targetColumn: 'old_code', text: 'East' };
  return [
    { scope: { family }, configuration: { family, source: { ...left, table: source }, target: { ...right, table: target }, mapping, filter } },
    { scope: { family, area: 'batch' as const }, configuration: { family, source: left, target: right,
      pairs: [{ source, target, mapping, filter, syncActions: ['insert', 'update'] }], excludedSyncSources: [source] } },
    { scope: { family, area: 'structure' as const }, configuration: { family, area: 'structure', source: left, target: right,
      ...(family === 'sqlite' ? {
        pairs: [{ source, target, selected: true, columnPairs: [{ source: 'code', target: 'old_code', attributes: ['nullable', 'default'] }] },
          { source: 'extra', target: null, selected: true, newTarget: 'new_extra' }],
        views: [{ source: 'report', name: 'new_report' }], includeMissingTriggers: true,
      } : family === 'postgresql' ? {
        pairs: [{ source, target, columnPairs: [{ source: 'code', target: 'old_code', attributes: ['column-type', 'nullability'] }] }],
        viewPairs: [{ source: '"public"."summary"', target: '"archive"."summary"', create: true }],
      } : {
        pairs: [{ source, target, columnPairs: [{ source: 'code', target: 'old_code', attributes: ['type', 'default'] }] }],
        creations: [{ source: 'extra', target: 'new_extra', kind: 'table' }], includeTriggers: true,
      }),
    } },
  ];
});
cases.push({ scope: { family: 'sqlite', area: 'view-structure' }, configuration: {
  family: 'sqlite', area: 'view-structure', source: { connectionId: 'sqlite-origin', database: 'main' },
  target: { connectionId: 'sqlite-destination', database: 'main' },
  pairs: [{ source: 'detail', target: 'report', action: 'replace' }, { source: 'summary', target: 'rollup', action: 'create' }],
  tablePairs: [{ source: 'old_items', target: 'live_items' }],
} });
const crossScope = { family: 'cross-engine', area: 'structure' } as const;
const pgEnd = { connectionId: 'postgresql-origin', database: 'staging' };
const mysqlEnd = { connectionId: 'mysql-destination', database: 'archive' };
const forwardStructure = { ...crossScope, source: pgEnd, target: mysqlEnd, tables: [
  { source: '"public"."stock"', target: 'inventory', fields: [{ source: 'code', target: 'old_code' }] },
  { source: '"public"."detail"', target: 'new_detail', create: true, fields: [{ source: 'id', target: 'id' }] },
  { source: '"public"."parent"', target: 'parent', referenceOnly: true, fields: [{ source: 'id', target: 'id' }] },
] };
cases.push({ scope: crossScope, configuration: forwardStructure },
  { scope: crossScope, configuration: { ...crossScope, direction: 'mysql-to-postgres', source: mysqlEnd, target: pgEnd,
    tables: [{ source: 'inventory', target: '"public"."stock"', fields: [{ source: 'old_code', target: 'code' }] }] } });
const crossDataScope = { family: 'cross-engine', area: 'data' } as const;
const groupedFilter = (column: string) => ({ mode: 'all', group: { mode: 'all', children: [0, { mode: 'any', children: [1, 2] }] },
  rules: [{ column: 'active', operator: '=', value: '1' }, ...['SH', 'HZ'].map(value => ({ column, operator: '=', value }))] });
const pgFilter = groupedFilter('region');
const mysqlFilter = groupedFilter('site');
const forwardData = { ...crossDataScope, source: pgEnd, target: mysqlEnd, tables: [
  { ...forwardStructure.tables[0], compareKey: ['old_code'], filter: pgFilter, targetFilter: mysqlFilter },
] };
cases.push({ scope: crossDataScope, configuration: forwardData },
  { scope: crossDataScope, configuration: { ...crossDataScope, direction: 'mysql-to-postgres', source: mysqlEnd, target: pgEnd,
    tables: [{ source: 'inventory', target: '"public"."stock"', fields: [{ source: 'old_code', target: 'code' }],
      compareKey: ['code'], filter: mysqlFilter, targetFilter: pgFilter }] } });
const sqliteNetworkScope = { family: 'sqlite-network' } as const;
const sqliteEnd = { connectionId: 'sqlite-origin', database: 'main', table: 'stock' };
const sqliteNetworkFilters = { sqlite: { mode: 'and', filters: [
  { column: 'code', operator: 'eq', value: { kind: 'integer', value: '9223372036854775807' } },
] }, network: pgFilter };
const sqliteNetworkProfile = { ...sqliteNetworkScope, sqliteSide: 'source', source: sqliteEnd,
  target: { ...pgEnd, table: '"public"."stock"' }, mapping, filters: sqliteNetworkFilters };
const pausedSqlite = { mode: 'or', filters: [{ ...sqliteNetworkFilters.sqlite.filters[0], enabled: false }] };
const pausedNetwork = { ...pgFilter, rules: pgFilter.rules.map(rule => ({ ...rule, enabled: false })) };
cases.push({ scope: sqliteNetworkScope, configuration: sqliteNetworkProfile },
  { scope: sqliteNetworkScope, configuration: { ...sqliteNetworkProfile, matchFilteredKeys: true,
    filters: { sqlite: pausedSqlite, network: pausedNetwork } } },
  { scope: sqliteNetworkScope, configuration: { ...sqliteNetworkProfile, matchFilteredKeys: true,
    filters: { sqlite: { ...pausedSqlite, filters: [...pausedSqlite.filters, { column: 'qty', operator: 'notNull' }] }, network: pausedNetwork } } },
  { scope: sqliteNetworkScope, configuration: { ...sqliteNetworkProfile, sqliteSide: 'target',
    source: { ...mysqlEnd, table: 'inventory', family: 'mysql' }, target: sqliteEnd,
    mapping: [{ source: 'old_code', target: 'code', key: true }], matchFilteredKeys: true, filters: { sqlite: pausedSqlite, network: mysqlFilter },
  } });

let root: string, path: string, store: LocalStore, service: DataCompareProfileFiles;
const owner = { document: {}, assertCurrent() {} }, anotherOwner = { document: {}, assertCurrent() {} };
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'tabrelio-compare-profile-files-'));
  path = join(root, '库存比对.json');
  store = await LocalStore.open(join(root, 'settings.sqlite'), wasm, protector);
  service = new DataCompareProfileFiles(store);
  for (const family of families) for (const site of ['', 'replacement-']) for (const side of ['origin', 'destination']) {
    const base = { id: site + family + '-' + side, name: side === 'origin' ? '业务库' : '核对库', group: '', color: '' };
    if (family === 'sqlite') store.saveConnection({ ...base, dialect: 'sqlite', sqlite: { filePath: join(root, site + side + '.sqlite'), readOnly: true, busyTimeoutMs: 1000 } });
    else store.saveConnection({ ...base, dialect: family === 'mysql' && site ? 'mariadb' : family, host: 'private-route.invalid',
      port: family === 'mysql' ? 3306 : 5432, user: 'private-login-fixture' });
  }
});
afterEach(async () => { store.close(); await rm(root, { recursive: true, force: true }); });

it.each(cases)('往返 $scope.family $scope.area 比较配置并绑定本机连接', async ({ scope, configuration: raw }) => {
  const profile = dataCompareProfileSchema.parse({ name: '库存比对', configuration: raw });
  const [selected] = store.mutateDataCompareProfiles({ ...scope, kind: 'add', profile });
  await service.export(owner, { scope, selected }, async () => path, writeQueryFileBytes);
  const exported = await readFile(path, 'utf8'), archive = compareProfileFileSchema.parse(JSON.parse(exported));
  expect(archive.profile.configuration).toEqual(bindCompareProfileFile(profile.configuration, profileFileSlots));
  for (const value of [profile.configuration.source.connectionId, profile.configuration.target.connectionId, root,
    'private-route.invalid', 'private-login-fixture', selected.revision]) expect(exported).not.toContain(value);

  const preview = (await service.inspect(owner, scope, async () => path))!;
  const ids = ['replacement-' + profile.configuration.source.connectionId, 'replacement-' + profile.configuration.target.connectionId] as const;
  const request = { token: preview.token, name: '本机库存比对', sourceId: ids[0], targetId: ids[1] };
  if (scope.family === 'cross-engine') {
    const dialects = 'direction' in profile.configuration ? ['mysql', 'postgresql'] : ['postgresql', 'mysql'];
    expect([preview.source.dialect, preview.target.dialect]).toEqual(dialects);
    expect(() => service.apply(owner, { ...request, sourceId: ids[1], targetId: ids[0] })).toThrow('数据库类型匹配');
  }
  if (profile.configuration.family === 'sqlite-network') {
    expect(profile.configuration).toEqual(raw);
    const dialects = profile.configuration.sqliteSide === 'source' ? ['sqlite', 'postgresql'] : ['mysql', 'sqlite'];
    expect([preview.source.dialect, preview.target.dialect]).toEqual(dialects);
    expect(() => service.apply(owner, { ...request, sourceId: ids[1], targetId: ids[0] })).toThrow('数据库类型匹配');
  }
  expect(() => service.apply(anotherOwner, request)).toThrow('预览已失效');
  expect(store.listDataCompareProfiles(scope)).toEqual([selected]);
  const { profiles } = service.apply(owner, request);
  expect(store.readDataCompareProfile({ ...scope, selected: profiles[1] })).toEqual(bindCompareProfileFile(profile.configuration, ids));
  expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(profile.configuration);
  expect(() => service.apply(owner, request)).toThrow('预览已失效');
});

it('SQLite 跨库比较方案拒绝运行字段、缺失匹配键及错误的连接类型', () => {
  const add = (configuration: unknown, scope: DataCompareProfileScope = sqliteNetworkScope) =>
    store.mutateDataCompareProfiles({ ...scope, kind: 'add', profile: { name: 'SQLite 库存核对', configuration } });
  expect(() => add({ ...sqliteNetworkProfile, taskId: '旧任务' })).toThrow();
  expect(() => add({ ...sqliteNetworkProfile, sync: true })).toThrow();
  expect(() => add({ ...sqliteNetworkProfile, matchFilteredKeys: true, filters: undefined })).toThrow();
  expect(() => add({ ...sqliteNetworkProfile, filters: { sqlite: { mode: 'or', filters: [] } } })).toThrow();
  expect(() => add({ ...sqliteNetworkProfile, filters: { sqlite: { mode: 'and', filters: [
    { ...pausedSqlite.filters[0], value: { kind: 'integer', value: '9223372036854775808' } },
  ] } } })).toThrow();
  expect(() => add({ ...sqliteNetworkProfile, mapping: mapping.map(pair => ({ ...pair, key: false })) })).toThrow();
  expect(() => add({ ...sqliteNetworkProfile, target: { ...sqliteNetworkProfile.target, connectionId: mysqlEnd.connectionId } })).toThrow('连接不可用');
  expect(() => add(sqliteNetworkProfile, { family: 'sqlite' })).toThrow('比较方案与当前入口或数据库类型不一致');
  const [selection] = add(sqliteNetworkProfile);
  store.saveConnection({ id: sqliteEnd.connectionId, name: '业务库', group: '', color: '', dialect: 'sqlite',
    sqlite: { filePath: join(root, '不同文件.sqlite'), readOnly: true, busyTimeoutMs: 1000 } });
  expect(() => store.readDataCompareProfile({ ...sqliteNetworkScope, selected: selection })).toThrow('连接配置已变化');
});

it('只读按键回查须有生效条件，不能携带同步选择或把全停用的一侧当成全表命中', () => {
  const input = { sqlite: sqliteEnd, network: sqliteNetworkProfile.target, sqliteSide: 'source', mapping,
    taskId: 'review', filters: sqliteNetworkFilters, matchFilteredKeys: true };
  const validate = (value: unknown) => validateCommand('sqlite.compareNetworkData', value);
  expect(validate(input)).toEqual(input);
  expect(validate(input)).not.toHaveProperty('sync');
  for (const filters of [undefined, {}, { sqlite: pausedSqlite }, { network: pausedNetwork },
    { ...sqliteNetworkFilters, network: pausedNetwork }, { ...sqliteNetworkFilters, sqlite: pausedSqlite }]) {
    expect(() => validate({ ...input, filters })).toThrow();
  }
  const previousSelection = { snapshotId: '5a172503-6874-4c6a-8ecc-60f42a5f5b9b', selected: [0] };
  expect(() => validate({ ...input, previousSelection })).toThrow();
  expect(validate({ ...input, sync: true, previousSelection })).toMatchObject({ sync: true, previousSelection });
});

it('跨库结构方案拒绝写入参数、旧计划和来源类型错误的连接', () => {
  const add = (configuration: unknown) => store.mutateDataCompareProfiles({
    ...crossScope, kind: 'add', profile: { name: '结构核对', configuration },
  });
  expect(() => add({ ...forwardStructure, taskId: '旧执行任务' })).toThrow();
  expect(() => add({ ...forwardStructure, tables: [{ ...forwardStructure.tables[0], mode: 'replace' }] })).toThrow();
  expect(() => add({ ...forwardStructure, tables: [{ ...forwardStructure.tables[0], create: true, referenceOnly: true }] })).toThrow();
  expect(() => add({ ...forwardStructure, source: mysqlEnd, target: pgEnd })).toThrow('连接不可用');
  expect(store.listDataCompareProfiles(crossScope)).toEqual([]);
});

it('跨库数据方案与结构方案隔离，拒绝运行状态、未映射核对键和缺少条件的分组', async () => {
  const add = (configuration: unknown) => store.mutateDataCompareProfiles({ ...crossDataScope, kind: 'add', profile: { name: '库存核对', configuration } });
  expect(() => add(forwardStructure)).toThrow('比较方案与当前入口或数据库类型不一致');
  expect(() => add({ ...forwardData, taskId: '旧任务' })).toThrow();
  expect(() => add({ ...forwardData, tables: [{ ...forwardData.tables[0], mode: 'replace' }] })).toThrow();
  expect(() => add({ ...forwardData, tables: [{ ...forwardData.tables[0], compareKey: ['缺少映射'] }] })).toThrow();
  const filter = { ...pgFilter, group: { mode: 'all', children: [0] } };
  expect(() => add({ ...forwardData, tables: [{ ...forwardData.tables[0], filter }] })).toThrow();
  const [selected] = add(forwardData);
  expect(store.listDataCompareProfiles(crossScope)).toEqual([]);
  await service.export(owner, { scope: crossDataScope, selected }, async () => path, writeQueryFileBytes);
  await expect(service.inspect(owner, crossScope, async () => path)).rejects.toThrow('当前比较入口');
});

it('拒绝跨入口文件、运行状态、连接变更和已释放的预览', async () => {
  const { scope, configuration } = cases[0];
  const [selected] = store.mutateDataCompareProfiles({ ...scope, kind: 'add', profile: { name: '库存比对', configuration } });
  await service.export(owner, { scope, selected }, async () => path, writeQueryFileBytes);
  await expect(service.inspect(owner, { ...scope, area: 'structure' }, async () => path)).rejects.toThrow('当前比较入口');
  const original = await readFile(path, 'utf8'), archive = JSON.parse(original);
  await writeFile(path, JSON.stringify({ ...archive, profile: { ...archive.profile, configuration: { ...archive.profile.configuration, previewId: '旧预览' } } }));
  await expect(service.inspect(owner, scope, async () => path)).rejects.toThrow('有效的 Tabrelio');
  await writeFile(path, original);
  const preview = (await service.inspect(owner, scope, async () => path))!;
  service.release(owner, { token: preview.token });
  const request = { token: preview.token, name: '应当拒绝', sourceId: 'replacement-sqlite-origin', targetId: 'replacement-sqlite-destination' };
  expect(() => service.apply(owner, request)).toThrow('预览已失效');
  const again = (await service.inspect(owner, scope, async () => path))!;
  const target = store.connections().find(item => item.id === request.targetId);
  if (target?.dialect !== 'sqlite') throw Error('测试目标不可用');
  store.saveConnection({ ...target, sqlite: { ...target.sqlite, filePath: join(root, 'changed.sqlite') } });
  expect(() => service.apply(owner, { ...request, token: again.token })).toThrow('预览已失效');
  expect(store.listDataCompareProfiles(scope)).toEqual([selected]);
});
