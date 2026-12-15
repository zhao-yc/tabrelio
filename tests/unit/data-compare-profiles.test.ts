import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { LocalStore } from '../../src/main/storage';
import { validateCommand } from '../../src/shared/validation';

const wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const protector = { available: () => false, encrypt() { throw Error('不应写入凭据'); }, decrypt() { throw Error('不应读取凭据'); } };
const sqlite = { family: 'sqlite' } as const, mysql = { family: 'mysql' } as const;
const fileConnection = { id: 'left', name: '左文件', group: '', color: '', dialect: 'sqlite' as const,
  sqlite: { filePath: '/fixtures/left.sqlite', readOnly: true, busyTimeoutMs: 500 } };
const network = { id: 'mysql', name: '网络连接', group: '', color: '', dialect: 'mysql' as const,
  host: 'mysql.invalid', port: 3306, user: 'offline' };
const exact = { column: 'id', value: { kind: 'integer', value: '9223372036854775807' } };
const profile = { name: '库存核对', configuration: { ...sqlite,
  source: { connectionId: 'left', database: 'main', table: '库存' },
  target: { connectionId: 'right', database: 'main', table: '库存' }, filter: exact,
} };
const add = { ...sqlite, kind: 'add', profile };
let dir: string, file: string, store: LocalStore;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tabrelio-data-compare-profiles-'));
  file = join(dir, 'local.sqlite');
  store = await LocalStore.open(file, wasm, protector);
  store.saveConnection(fileConnection);
  store.saveConnection({ ...fileConnection, id: 'right', sqlite: { ...fileConnection.sqlite, filePath: '/fixtures/right.sqlite' } });
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

describe('数据比较方案', () => {
  it('旧库读取为空且不改盘，精确筛选和两端在重开后保持，连接改名可用', async () => {
    const before = readFileSync(file);
    expect(store.listDataCompareProfiles(sqlite)).toEqual([]);
    expect(readFileSync(file)).toEqual(before);
    const [selected] = store.mutateDataCompareProfiles(add);
    expect(Object.keys(selected).sort()).toEqual(['name', 'revision']);
    expect(store.listDataCompareProfiles(mysql)).toEqual([]);
    store.saveConnection({ ...fileConnection, name: '左文件新名称' });
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.listDataCompareProfiles(sqlite)).toEqual([selected]);
    expect(store.readDataCompareProfile({ ...sqlite, selected })).toEqual(profile.configuration);
    expect(store.history()).toEqual([]);
    expect(store.tasks()).toEqual([]);
  });

  it('共享 MySQL 和 MariaDB 作用域，连接路由变化后必须重新保存', () => {
    store.saveConnection(network);
    store.saveConnection({ ...network, id: 'maria', host: 'maria.invalid', dialect: 'mariadb' });
    const configuration = { ...mysql, source: { connectionId: 'mysql', database: 'db', table: 'ledger' },
      target: { connectionId: 'maria', database: 'db', table: 'ledger' } };
    const request = { ...mysql, kind: 'add', profile: { name: profile.name, configuration } };
    const [selected] = store.mutateDataCompareProfiles(request);
    expect(store.readDataCompareProfile({ ...mysql, selected })).toEqual(configuration);
    store.saveConnection({ ...network, port: 3307 });
    expect(() => store.readDataCompareProfile({ ...mysql, selected })).toThrow('连接配置已变化');
    const [next] = store.mutateDataCompareProfiles({ ...request, kind: 'update', selected });
    expect(store.readDataCompareProfile({ ...mysql, selected: next })).toEqual(configuration);
    expect(() => store.mutateDataCompareProfiles({ ...request, kind: 'add', profile: {
      name: '无效连接', configuration: { ...configuration, target: { ...configuration.target, connectionId: 'left' } },
    } })).toThrow('连接不可用');
  });

  it('拒绝重名及过期修订，写盘失败保留旧方案并可按原修订重试', () => {
    const [selected] = store.mutateDataCompareProfiles(add);
    expect(() => store.mutateDataCompareProfiles({ ...add, profile: { ...profile, name: ' 库存核对 ' } })).toThrow('同名');
    const changed = { ...add, kind: 'update', selected, profile: { ...profile, name: '月末库存' } };
    const before = readFileSync(file);
    mkdirSync(file + '.tmp');
    expect(() => store.mutateDataCompareProfiles(changed)).toThrow('修改未保存');
    expect(readFileSync(file)).toEqual(before);
    expect(store.readDataCompareProfile({ ...sqlite, selected })).toEqual(profile.configuration);
    rmdirSync(file + '.tmp');
    const [next] = store.mutateDataCompareProfiles(changed);
    expect(() => store.readDataCompareProfile({ ...sqlite, selected })).toThrow('已变化');
    expect(() => store.mutateDataCompareProfiles({ ...sqlite, kind: 'delete', selected })).toThrow('已变化');
    expect(store.mutateDataCompareProfiles({ ...sqlite, kind: 'delete', selected: next })).toEqual([]);
  });

  it('IPC 与存储拒绝运行数据、凭据、相同目标和无效筛选', () => {
    const before = readFileSync(file);
    for (const configuration of [
      { ...profile.configuration, syncSnapshotId: '旧快照' },
      { ...profile.configuration, source: { ...profile.configuration.source, password: '凭据' } },
      { ...profile.configuration, target: profile.configuration.source },
      { ...profile.configuration, filter: { ...exact, value: { ...exact.value, value: '9223372036854775808' } } },
      { ...profile.configuration, family: 'postgresql' },
    ]) {
      const request = { ...add, profile: { ...profile, configuration } };
      expect(() => validateCommand('dataCompareProfiles.mutate', request)).toThrow();
      expect(() => store.mutateDataCompareProfiles(request)).toThrow();
    }
    expect(readFileSync(file)).toEqual(before);
  });
});

describe('多表比较方案', () => {
  const scope = { ...sqlite, area: 'batch' } as const;
  const configuration = { ...sqlite, source: { connectionId: 'left', database: 'main' }, target: { connectionId: 'right', database: 'main' },
    pairs: [{ source: 'ledger', target: 'ledger' }, { source: '旧名', target: '新名', mapping: [
      { source: '租户', target: '组织', key: true }, { source: '编码', target: '业务编号', key: true },
      { source: '原值', target: '新值', key: false },
    ] }] };
  const request = { ...scope, kind: 'add', profile: { name: profile.name, configuration } };

  it('独立于同名单表方案，重开后保持表对顺序，换路由及过期修订均拦截', async () => {
    const [single] = store.mutateDataCompareProfiles(add);
    const [selected] = store.mutateDataCompareProfiles(request);
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.listDataCompareProfiles(sqlite)).toEqual([single]);
    expect(store.listDataCompareProfiles(scope)).toEqual([selected]);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(configuration);
    expect(() => store.readDataCompareProfile({ ...sqlite, selected })).toThrow('已变化');
    store.saveConnection({ ...fileConnection, sqlite: { ...fileConnection.sqlite, filePath: '/fixtures/moved.sqlite' } });
    expect(() => store.readDataCompareProfile({ ...scope, selected })).toThrow('连接配置已变化');
    const [next] = store.mutateDataCompareProfiles({ ...request, kind: 'update', selected });
    expect(() => store.mutateDataCompareProfiles({ ...scope, kind: 'delete', selected })).toThrow('已变化');
    expect(store.mutateDataCompareProfiles({ ...scope, kind: 'delete', selected: next })).toEqual([]);
    expect(store.listDataCompareProfiles(sqlite)).toEqual([single]);
  });

  it('重开后保留各表允许的操作及只比较的表对，并允许整份方案只用于比较', async () => {
    const restricted = { ...configuration, pairs: [{ ...configuration.pairs[0], syncActions: ['insert', 'delete'] }, configuration.pairs[1]],
      excludedSyncSources: ['旧名'] };
    const [selected] = store.mutateDataCompareProfiles(validateCommand('dataCompareProfiles.mutate', {
      ...request, profile: { ...request.profile, configuration: restricted },
    }));
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(restricted);
    const compareOnly = { ...configuration, excludedSyncSources: ['ledger', '旧名'] };
    const [updated] = store.mutateDataCompareProfiles(validateCommand('dataCompareProfiles.mutate', {
      ...request, selected, kind: 'update', profile: { ...request.profile, configuration: compareOnly },
    }));
    expect(store.readDataCompareProfile({ ...scope, selected: updated })).toEqual(compareOnly);
  });

  it('拒绝混用入口、重复目标、无映射、同范围自比较和运行状态', () => {
    const before = readFileSync(file);
    for (const input of [
      { ...request, area: undefined },
      { ...add, area: 'batch' },
      ...[
        { ...configuration, pairs: [] },
        { ...configuration, pairs: [{ source: 'a', target: 'x' }, { source: 'b', target: 'x' }] },
        { ...configuration, pairs: [{ source: 'a', target: 'x' }, { source: 'a', target: 'y' }] },
        { ...configuration, pairs: Array.from({ length: 33 }, (_, index) => ({ source: 'a' + index, target: 'b' + index })) },
        { ...configuration, target: configuration.source },
        { ...configuration, pairs: [{ source: 'a', target: 'x', mapping: [{ source: 'k', target: 'n', key: false }] }] },
        { ...configuration, pairs: [{ source: 'a', target: 'x', mapping: [{ source: 'k', target: 'n', key: true }], snapshotId: '旧快照' }] },
        { ...configuration, excludedSyncSources: ['新名'] },
        { ...configuration, excludedSyncSources: ['旧名', '旧名'] },
        { ...configuration, excludedSyncSources: ['旧名'], confirmation: '旧预览' },
        { ...configuration, pairs: [{ source: 'a', target: 'x', syncActions: [] }] },
        { ...configuration, pairs: [{ source: 'a', target: 'x', syncActions: ['delete', 'delete'] }] },
        { ...configuration, results: [] },
        { ...configuration, source: { ...configuration.source, password: '凭据' } },
      ].map(item => ({ ...request, profile: { ...request.profile, configuration: item } })),
    ]) {
      expect(() => validateCommand('dataCompareProfiles.mutate', input)).toThrow();
      expect(() => store.mutateDataCompareProfiles(input)).toThrow();
    }
    expect(readFileSync(file)).toEqual(before);
  });
});

describe('多表结构比较方案', () => {
  const scope = { ...mysql, area: 'structure' } as const;
  const configuration = { ...scope, source: { connectionId: 'mysql', database: 'staging' },
    target: { connectionId: 'mysql', database: 'dev' }, pairs: [{ source: '新账簿', target: '账簿' }, { source: '流水', target: '流水' }] };
  const request = { ...scope, kind: 'add', profile: { name: '账簿核对', configuration } };
  const viewPairs = [{ source: '报表', target: '归档报表' }, { source: '明细', target: '归档明细' }];

  it('持久化表对下的异名字段，拒绝重复目标和预览状态', async () => {
    store.saveConnection(network);
    const [first, second] = configuration.pairs;
    const columnPairs = [{ source: '新编号', target: 'old_code', attributes: ['type', 'default'] }, { source: '名称', target: 'old_name' }];
    const option = { ...configuration, pairs: [{ ...first, columnPairs }, second] };
    const [selected] = store.mutateDataCompareProfiles({ ...request, profile: { ...request.profile, configuration: option } });
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(option);
    for (const invalid of [[...columnPairs, { source: '另一列', target: 'OLD_CODE' }], [{ ...columnPairs[0], previewId: '旧预览' }],
      [{ ...columnPairs[0], attributes: ['type', 'type'] }], [{ ...columnPairs[0], attributes: ['ALTER TABLE'] }]])
      expect(() => validateCommand('dataCompareProfiles.mutate', { ...request, kind: 'update', selected,
        profile: { ...request.profile, configuration: { ...option, pairs: [{ ...first, columnPairs: invalid }, second] } } })).toThrow();
  });

  it('与数据比较方案独立，重开后保留两侧及配对顺序，连接变更禁止沿用旧绑定', async () => {
    store.saveConnection(network);
    const dataScope = { ...mysql, area: 'batch' };
    const { area: _area, ...dataConfiguration } = configuration;
    const data = store.mutateDataCompareProfiles({ ...request, ...dataScope, profile: { ...request.profile, configuration: dataConfiguration } });
    const [selected] = store.mutateDataCompareProfiles(request);
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.listDataCompareProfiles(scope)).toEqual([selected]);
    expect(store.listDataCompareProfiles(dataScope)).toEqual(data);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(configuration);
    expect(store.readDataCompareProfile({ ...dataScope, selected: data[0] })).toEqual(dataConfiguration);
    store.saveConnection({ ...network, port: 3308 });
    expect(() => store.readDataCompareProfile({ ...scope, selected })).toThrow('连接配置已变化');
  });

  it('拒绝不支持的作用域，以及数据映射、重复配对、自比较和旧同步状态', () => {
    const before = readFileSync(file);
    const [first, second] = configuration.pairs;
    for (const input of [
      { ...request, family: 'sqlite' }, { ...request, area: 'batch' },
      ...[
        { ...configuration, pairs: [{ ...first, mapping: [] }] },
        { ...configuration, pairs: [first, { ...second, target: first.target }] },
        { ...configuration, target: configuration.source },
        { ...configuration, plans: [{ sql: 'ALTER TABLE 表' }] },
      ].map(configuration => ({ ...request, profile: { ...request.profile, configuration } })),
    ]) {
      expect(() => validateCommand('dataCompareProfiles.mutate', input)).toThrow();
      expect(() => store.mutateDataCompareProfiles(input)).toThrow();
    }
    expect(readFileSync(file)).toEqual(before);
  });

  it('重开存储后分别恢复纯表、纯视图和混合方案及配对顺序', async () => {
    store.saveConnection(network);
    const saved = [{ name: '纯表', configuration },
      { name: '纯视图', configuration: { ...configuration, pairs: [], viewPairs } },
      { name: '表和视图', configuration: { ...configuration, viewPairs } }];
    for (const profile of saved) store.mutateDataCompareProfiles({ ...request, profile });
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    const selections = store.listDataCompareProfiles(scope);
    expect(selections.map(item => item.name)).toEqual(saved.map(item => item.name));
    expect(selections.map(selected => store.readDataCompareProfile({ ...scope, selected }))).toEqual(saved.map(item => item.configuration));
  });

  it('保存补建对象的目标别名和触发器选项，拒绝无待补建对象或跨配对的重名', async () => {
    store.saveConnection(network);
    const creations = [
      { source: '订单', target: '归档订单', kind: 'table' }, { source: '订单报表', target: '归档订单报表', kind: 'view' },
    ];
    const pending = { ...configuration, pairs: [], creations, includeTriggers: true };
    const [selected] = store.mutateDataCompareProfiles({ ...request, profile: { ...request.profile, configuration: pending } });
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(pending);
    for (const invalid of [
      { ...configuration, includeTriggers: true },
      { ...configuration, creations: [{ ...creations[0], target: configuration.pairs[0].target }] },
      { ...pending, creations: [{ source: 'orders', target: 'Archive', kind: 'table' }, { source: 'report', target: 'archive', kind: 'view' }] },
      { ...pending, creations: [{ ...creations[0], target: '库.表' }] },
    ]) expect(() => validateCommand('dataCompareProfiles.mutate', { ...request, profile: { ...request.profile, configuration: invalid } })).toThrow();
  });

  it('拒绝空方案、同侧名称冲突、无效视图名和视图自比较', () => {
    store.saveConnection(network);
    const before = readFileSync(file);
    const first = configuration.pairs[0];
    for (const invalid of [
      { ...configuration, pairs: [] },
      { ...configuration, viewPairs: [] },
      { ...configuration, viewPairs: [{ source: first.source, target: '各月明细' }] },
      { ...configuration, viewPairs: [{ source: '月报', target: first.target }] },
      { ...configuration, viewPairs: [{ source: 'a', target: 'report' }, { source: 'b', target: 'REPORT' }] },
      { ...configuration, viewPairs: [{ source: 'report', target: 'a' }, { source: 'REPORT', target: 'b' }] },
      { ...configuration, viewPairs: [{ source: '源库.月报', target: '月报' }] },
      { ...configuration, target: { ...configuration.source, database: 'STAGING' }, pairs: [], viewPairs: [{ source: 'report', target: 'REPORT' }] },
    ]) {
      const input = { ...request, profile: { ...request.profile, configuration: invalid } };
      expect(() => validateCommand('dataCompareProfiles.mutate', input)).toThrow();
      expect(() => store.mutateDataCompareProfiles(input)).toThrow();
    }
    expect(readFileSync(file)).toEqual(before);
  });
});

describe('PostgreSQL 多表结构比较方案', () => {
  const scope = { family: 'postgresql', area: 'structure' } as const;
  const connection = { ...network, id: 'pg', dialect: 'postgresql' as const, host: 'postgres.invalid', port: 5432 };
  const configuration = { ...scope, source: { connectionId: 'pg', database: 'staging' }, target: { connectionId: 'pg', database: 'dev' },
    pairs: [{ source: '"public"."账簿.明细"', target: '"对照 区"."账簿"' }, { source: '"public"."流水"', target: '"public"."流水"' }] };
  const request = { ...scope, kind: 'add', profile: { name: '月末核对', configuration } };
  const createTables = [{ source: '"public"."产品"', target: '"对照 区"."产品副本"' }];
  const viewPairs = [{ source: '"public"."日报"', target: '"对照 区"."日报副本"', create: true },
    { source: '"public"."汇总"', target: '"对照 区"."已有汇总"', create: false }];

  it('保存异名字段配对并拒绝重复目标或预览令牌', async () => {
    store.saveConnection(connection);
    const [first, second] = configuration.pairs;
    const columnPairs = [{ source: '新编号', target: '原编号', attributes: ['column-type', 'nullability'] }, { source: '名称', target: '原名称' }];
    const saved = { ...configuration, pairs: [{ ...first, columnPairs }, second] };
    const [selected] = store.mutateDataCompareProfiles({ ...request, profile: { ...request.profile, configuration: saved } });
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(saved);
    for (const invalid of [[...columnPairs, { source: '另一列', target: '原编号' }], [{ ...columnPairs[0], previewToken: '旧预览' }],
      [{ ...columnPairs[0], attributes: [] }], [{ ...columnPairs[0], attributes: ['column-type', 'column-type'] }]]) {
      const input = { ...request, kind: 'update', selected,
        profile: { ...request.profile, configuration: { ...saved, pairs: [{ ...first, columnPairs: invalid }, second] } } };
      expect(() => validateCommand('dataCompareProfiles.mutate', input)).toThrow();
    }
  });

  it('沿用旧存储格式并隔离同名的 MySQL 结构方案和 PostgreSQL 数据方案', async () => {
    store.saveConnection(connection);
    store.saveConnection(network);
    const mysqlScope = { ...mysql, area: 'structure' } as const;
    const mysqlConfiguration = { ...configuration, ...mysqlScope, source: { connectionId: 'mysql', database: 'staging' },
      target: { connectionId: 'mysql', database: 'dev' }, pairs: [{ source: '账簿', target: '账簿' }] };
    const [mysqlEntry] = store.mutateDataCompareProfiles({ ...request, ...mysqlScope, profile: { ...request.profile, configuration: mysqlConfiguration } });
    const pgDataScope = { family: 'postgresql', area: 'batch' } as const;
    const { area: _area, ...pgDataConfiguration } = configuration;
    const [pgDataEntry] = store.mutateDataCompareProfiles({ ...request, ...pgDataScope, profile: { ...request.profile, configuration: pgDataConfiguration } });
    const [selected] = store.mutateDataCompareProfiles(validateCommand('dataCompareProfiles.mutate', request));
    store.saveConnection({ ...connection, name: '改名后的 PostgreSQL' });
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.listDataCompareProfiles(scope)).toEqual([selected]);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(configuration);
    expect(store.readDataCompareProfile({ ...mysqlScope, selected: mysqlEntry })).toEqual(mysqlConfiguration);
    expect(store.readDataCompareProfile({ ...pgDataScope, selected: pgDataEntry })).toEqual(pgDataConfiguration);
    store.saveConnection({ ...connection, port: 5433 });
    expect(() => store.readDataCompareProfile({ ...scope, selected })).toThrow('连接配置已变化');
    const [rebound] = store.mutateDataCompareProfiles({ ...request, kind: 'update', selected });
    expect(() => store.readDataCompareProfile({ ...scope, selected })).toThrow('比较方案已变化');
    expect(store.readDataCompareProfile({ ...scope, selected: rebound })).toEqual(configuration);
  });

  it('拒绝同一范围的自比较、重复映射、凭据和同步状态', () => {
    const before = readFileSync(file);
    const [first, second] = configuration.pairs;
    for (const bad of [
      { ...configuration, target: configuration.source },
      { ...configuration, pairs: [first, { ...second, target: first.target }] },
      { ...configuration, pairs: [{ ...first, comparison: 'a'.repeat(64), selected: ['字段'] }] },
      { ...configuration, source: { ...configuration.source, password: '凭据' } },
      { ...configuration, confirmation: 'dev' },
      { ...configuration, pairs: [] },
      { ...configuration, createTables: [{ ...createTables[0], target: first.target }] },
      { ...configuration, createTables, viewPairs: [{ ...viewPairs[0], source: createTables[0].source }] },
      { ...configuration, viewPairs: [{ ...viewPairs[0], comparison: 'a'.repeat(64), selected: ['create'] }] },
      { ...configuration, schemaPair: { source: 'public', target: 'pg_catalog' } },
      { ...configuration, pairs: [], target: configuration.source, schemaPair: { source: 'public', target: 'public' } },
    ]) {
      const input = { ...request, profile: { ...request.profile, configuration: bad } };
      expect(() => validateCommand('dataCompareProfiles.mutate', input)).toThrow();
      expect(() => store.mutateDataCompareProfiles(input)).toThrow();
    }
    expect(readFileSync(file)).toEqual(before);
  });

  it('持久化补建表、来源筛选及有序视图配对，并允许只保存视图', async () => {
    store.saveConnection(connection);
    const schemaPair = { source: 'public', target: '对照 区' };
    const mixed = { ...configuration, createTables, viewPairs, schemaPair };
    const viewsOnly = { ...configuration, pairs: [], viewPairs };
    const filtered = { ...configuration, createTables: [{ ...createTables[0], withData: true,
      sourceFilter: { mode: 'all', rules: [{ column: '版本', operator: '>=', value: '9' }] },
    }] };
    store.mutateDataCompareProfiles({ ...request, profile: { name: '表和视图', configuration: mixed } });
    store.mutateDataCompareProfiles({ ...request, profile: { name: '仅视图', configuration: viewsOnly } });
    store.mutateDataCompareProfiles({ ...request, profile: { name: '补建及数据', configuration: filtered } });
    const onlySchemas = { ...configuration, schemaPair, pairs: [] };
    store.mutateDataCompareProfiles({ ...request, profile: { name: '仅目录匹配', configuration: onlySchemas } });
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    const selections = store.listDataCompareProfiles(scope);
    expect(selections.map(selected => store.readDataCompareProfile({ ...scope, selected }))).toEqual([mixed, viewsOnly, filtered, onlySchemas]);
  });

  it('补建目标查询只接受有数据库范围的限定关系名', () => {
    const parameters = { connectionId: 'pg', database: 'dev', checkCreation: [createTables[0].target] };
    expect(validateCommand('postgres.compareData.catalogue', parameters)).toEqual(parameters);
    for (const input of [{ ...parameters, database: undefined }, { ...parameters, views: true },
      { ...parameters, table: createTables[0].target }, { ...parameters, checkCreation: ['产品'] },
      { ...parameters, checkCreation: ['"pg_catalog"."pg_class"'] }]) {
      expect(() => validateCommand('postgres.compareData.catalogue', input)).toThrow();
    }
  });
});

describe('SQLite 多表结构比较方案', () => {
  const scope = { ...sqlite, area: 'structure' } as const;
  const configuration = { ...scope, source: { connectionId: 'left', database: 'main' }, target: { connectionId: 'right', database: 'main' },
    includeMissingTriggers: true as const,
    pairs: [{ source: '台账', target: '目标台账', selected: true }, { source: '明细', target: null, selected: true, newTarget: '归档明细' },
      { source: '备注', target: null, selected: true },
      { source: '父表', target: '归档父表', selected: false }] };
  const input = { ...scope, kind: 'add', profile: { name: profile.name, configuration } };

  it('保存补建表和视图的配对，校验共享命名空间和总数', () => {
    const views = [{ source: '统计', name: '归档统计' }];
    const combined = { ...configuration, views };
    const request = (value: unknown) => ({ ...input, profile: { ...input.profile, configuration: value } });
    const [selected] = store.mutateDataCompareProfiles(validateCommand('dataCompareProfiles.mutate', request(combined)));
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(combined);
    expect(validateCommand('dataCompareProfiles.mutate', request({ ...combined, pairs: [], includeMissingTriggers: undefined }))).toBeTruthy();
    for (const invalid of [
      { ...combined, views: [{ source: '统计', name: '归档明细' }] },
      { ...combined, views: [{ source: '明细', name: '归档统计' }] },
      { ...combined, views: [...views, ...Array.from({ length: 13 }, (_, index) => ({ source: 'v' + index, name: 'new' + index }))] },
      { ...combined, target: combined.source, pairs: [], includeMissingTriggers: undefined },
    ]) expect(() => validateCommand('dataCompareProfiles.mutate', request(invalid))).toThrow();
  });

  it('重开后保留缺表与未选父表配对，和同名数据比较方案独立', async () => {
    const [data] = store.mutateDataCompareProfiles(add);
    const [selected] = store.mutateDataCompareProfiles(validateCommand('dataCompareProfiles.mutate', input));
    store.saveConnection({ ...fileConnection, name: '改名后的文件' });
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.listDataCompareProfiles(scope)).toEqual([selected]);
    expect(store.listDataCompareProfiles(sqlite)).toEqual([data]);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(configuration);
    store.saveConnection({ ...fileConnection, sqlite: { ...fileConnection.sqlite, filePath: '/fixtures/replaced.sqlite' } });
    expect(() => store.readDataCompareProfile({ ...scope, selected })).toThrow('连接配置已变化');
  });

  it('持久化已有表的异名字段配对，不接受重叠名称、缺表或执行能力', async () => {
    const pair = {
      ...configuration.pairs[0],
      columnPairs: [{ source: '订单号', target: 'old_number', attributes: ['declaredType', 'collation'] }, { source: 'Note', target: 'old_note' }],
    };
    const request = (table: unknown) => ({
      ...input, profile: { ...input.profile, configuration: { ...configuration, pairs: [table, ...configuration.pairs.slice(1)] } },
    });
    const [selected] = store.mutateDataCompareProfiles(validateCommand('dataCompareProfiles.mutate', request(pair)));
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.readDataCompareProfile({ ...scope, selected })).toEqual(request(pair).profile.configuration);
    for (const invalid of [
      { ...pair, target: null },
      { ...pair, columnPairs: [...pair.columnPairs, { source: 'note', target: 'old_misc' }] },
      { ...pair, columnPairs: [...pair.columnPairs, { source: 'Other', target: 'NOTE' }] },
      { ...pair, columnPairs: [{ ...pair.columnPairs[0], taskId: '旧任务' }] },
      { ...pair, columnPairs: [{ ...pair.columnPairs[0], attributes: ['declaredType', 'declaredType'] }] },
    ]) expect(() => validateCommand('dataCompareProfiles.mutate', request(invalid))).toThrow();
  });

  it('拒绝 ASCII 重复配对、同文件自比较或缺表、无选表和运行能力', () => {
    const before = readFileSync(file);
    const entry = (source: string, target: string | null, selected = true) => ({ source, target, selected });
    for (const invalid of [
      { ...configuration, pairs: [entry('a', 'x'), entry('A', 'y')] },
      { ...configuration, pairs: [entry('a', 'x'), entry('b', 'X', false)] },
      { ...configuration, pairs: [entry('a', null), { ...entry('b', null), newTarget: 'A' }] },
      { ...configuration, pairs: [entry('a', 'x'), { ...entry('b', null), newTarget: 'X' }] },
      { ...configuration, pairs: [{ ...entry('a', 'x'), newTarget: 'create_here' }] },
      { ...configuration, pairs: [{ ...entry('a', null), newTarget: 'sqlite_reserved' }] },
      { ...configuration, target: configuration.source, pairs: [entry('a', 'A')] },
      { ...configuration, target: configuration.source, pairs: [entry('a', null)] },
      { ...configuration, pairs: [entry('a', 'b', false)] },
      { ...configuration, pairs: [entry('a', 'b')] },
      { ...configuration, pairs: Array.from({ length: 17 }, (_, index) => entry(`table${index}`, null)) },
      { ...configuration, pairs: [{ ...entry('a', 'b'), previewId: '旧预览' }] },
    ]) {
      const request = { ...input, profile: { ...input.profile, configuration: invalid } };
      expect(() => validateCommand('dataCompareProfiles.mutate', request)).toThrow();
      expect(() => store.mutateDataCompareProfiles(request)).toThrow();
    }
    expect(readFileSync(file)).toEqual(before);
  });
});

describe('SQLite 批量视图同步方案', () => {
  const scope = { ...sqlite, area: 'view-structure' } as const;
  const configuration = { ...scope, source: { connectionId: 'left', database: 'main' }, target: { connectionId: 'right', database: 'main' },
    pairs: [{ source: 'detail', target: 'report', action: 'replace' }, { source: 'rollup', target: 'archive', action: 'create' }],
    tablePairs: [{ source: 'old_items', target: 'live_items' }] };
  const request = { ...scope, kind: 'add', profile: { name: profile.name, configuration } };

  it('重开后按保存顺序恢复补建、替换和底表配对，与同名多表结构方案隔离', async () => {
    const structure = { ...sqlite, area: 'structure' } as const;
    const [table] = store.mutateDataCompareProfiles({ ...request, ...structure, profile: { ...request.profile,
      configuration: { ...structure, source: configuration.source, target: configuration.target,
        pairs: [{ ...configuration.tablePairs[0], selected: true }] } } });
    const [saved] = store.mutateDataCompareProfiles(validateCommand('dataCompareProfiles.mutate', request));
    store.close();
    store = await LocalStore.open(file, wasm, protector);
    expect(store.listDataCompareProfiles(structure)).toEqual([table]);
    expect(store.listDataCompareProfiles(scope)).toEqual([saved]);
    expect(store.readDataCompareProfile({ ...scope, selected: saved })).toEqual(configuration);
    store.saveConnection({ ...fileConnection, sqlite: { ...fileConnection.sqlite, filePath: '/fixtures/new-source.sqlite' } });
    expect(() => store.readDataCompareProfile({ ...scope, selected: saved })).toThrow('连接配置已变化');
  });

  it('拒绝跨入口保存、重复对象、越界批次、同连接和运行能力', () => {
    const before = readFileSync(file);
    const [first, second] = configuration.pairs;
    for (const input of [
      { ...request, area: 'structure' },
      ...[
        { ...configuration, target: configuration.source },
        { ...configuration, pairs: [first] },
        { ...configuration, pairs: Array.from({ length: 17 }, (_, index) => ({ ...first, source: `v${index}`, target: `t${index}` })) },
        { ...configuration, pairs: [first, { ...second, target: 'REPORT' }] },
        { ...configuration, tablePairs: [{ ...configuration.tablePairs[0], source: 'DETAIL' }] },
        { ...configuration, tablePairs: [{ ...configuration.tablePairs[0], target: 'ARCHIVE' }] },
        { ...configuration, pairs: [first, { ...second, action: 'drop' }] },
        { ...configuration, pairs: [first, { ...second, previewId: '旧预览' }] },
      ].map(configuration => ({ ...request, profile: { ...request.profile, configuration } })),
    ]) {
      expect(() => validateCommand('dataCompareProfiles.mutate', input)).toThrow();
      expect(() => store.mutateDataCompareProfiles(input)).toThrow();
    }
    expect(readFileSync(file)).toEqual(before);
  });
});
