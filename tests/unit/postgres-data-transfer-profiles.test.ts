import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import type { PostgresTableTransferBatchConfiguration, PostgresTableTransferConfiguration } from '../../src/shared/postgresTableTransfer';
import { validateCommand } from '../../src/shared/validation';

const wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const protector = { available: () => false, encrypt() { throw Error('方案不得写入凭据'); }, decrypt() { throw Error('方案不得读取凭据'); } };
const source = { id: 'source', name: '来源连接', group: '', color: '', dialect: 'postgresql' as const, host: 'source.invalid', port: 5432, user: 'operator' };
const target = { ...source, id: 'target', name: '目标连接', host: 'target.invalid' };
const configuration: PostgresTableTransferConfiguration = {
  source: { connectionId: source.id, database: '库存', table: '"public"."批次"' },
  target: { connectionId: target.id, database: 'warehouse', table: '"public"."归档"' },
  mode: 'replace', mapping: [{ source: '批次号', target: 'id', key: false }],
  sourceFilter: { mode: 'any', rules: [{ column: '批次号', operator: '>=', value: '33' }] },
  replacement: { scope: 'filtered', filter: { mode: 'all', rules: [{ column: 'id', operator: '<', value: '90' }] } },
};
const add = { kind: 'add' as const, profile: { name: '仓库补录', configuration } };
const batchConfiguration: PostgresTableTransferBatchConfiguration = {
  source: { connectionId: source.id, database: '库存' }, target: { connectionId: target.id, database: 'warehouse' },
  mode: 'create-data', tables: [
    { source: configuration.source.table, target: '"归档 区"."批次"', sourceFilter: configuration.sourceFilter },
    { source: '"来源 区"."批次"', target: '"归档 区"."批次明细"' },
  ],
};
const addBatch = { ...add, profile: { ...add.profile, configuration: batchConfiguration } };
let dir: string, file: string, store: LocalStore;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tabrelio-postgres-transfer-profiles-'));
  file = join(dir, 'local.sqlite');
  store = await LocalStore.open(file, wasm, protector);
  store.saveConnection(source);
  store.saveConnection(target);
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

it('重开配置库后恢复两端表、异名映射与替换筛选，连接改名可继续使用', async () => {
  const before = readFileSync(file);
  expect(store.listPostgresDataTransferProfiles()).toEqual([]);
  expect(readFileSync(file)).toEqual(before);
  const [selected] = store.mutatePostgresDataTransferProfiles(validateCommand('postgresDataTransferProfiles.mutate', add));
  expect(Object.keys(selected).sort()).toEqual(['name', 'revision']);
  store.saveConnection({ ...source, name: '改名后的来源' });
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.listPostgresDataTransferProfiles()).toEqual([selected]);
  expect(store.readPostgresDataTransferProfile({ selected })).toEqual(configuration);
  expect(store.listMysqlDataTransferProfiles()).toEqual([]);
});

it('路由变更时阻止还原，可更新为新建表方案，过期修订不能覆盖或删除', () => {
  const [selected] = store.mutatePostgresDataTransferProfiles(add);
  store.saveConnection({ ...target, host: 'moved.invalid' });
  expect(() => store.readPostgresDataTransferProfile({ selected })).toThrow('连接配置已变化');
  const replacement: PostgresTableTransferConfiguration = { source: configuration.source,
    target: { ...configuration.target, table: '"接收 区"."数据副本"' }, mode: 'create-data', sourceFilter: configuration.sourceFilter };
  const update = { kind: 'update', selected, profile: { name: '新建副本', configuration: replacement } };
  const [next] = store.mutatePostgresDataTransferProfiles(update);
  expect(store.readPostgresDataTransferProfile({ selected: next })).toEqual(replacement);
  expect(() => store.mutatePostgresDataTransferProfiles(update)).toThrow('方案已变化');
  expect(() => store.mutatePostgresDataTransferProfiles({ kind: 'delete', selected })).toThrow('方案已变化');
  expect(store.mutatePostgresDataTransferProfiles({ kind: 'delete', selected: next })).toEqual([]);
});

it('重名及写盘失败保留原方案，失败后可继续使用原修订', () => {
  const [selected] = store.mutatePostgresDataTransferProfiles(add);
  const before = readFileSync(file);
  const update = { kind: 'update', selected, profile: { ...add.profile, name: '月末补录' } };
  expect(() => store.mutatePostgresDataTransferProfiles({ ...add, profile: { ...add.profile, name: ' 仓库补录 ' } })).toThrow('同名');
  mkdirSync(file + '.tmp');
  expect(() => store.mutatePostgresDataTransferProfiles(update)).toThrow('修改未保存');
  expect(readFileSync(file)).toEqual(before);
  expect(store.readPostgresDataTransferProfile({ selected })).toEqual(configuration);
  rmdirSync(file + '.tmp');
  const [next] = store.mutatePostgresDataTransferProfiles(update);
  expect(next).toMatchObject({ name: '月末补录' });
  expect(next.revision).not.toBe(selected.revision);
});

it('IPC 和存储拒绝凭据、确认回执、同端、缺失替换范围和失效的新表配置', () => {
  const before = readFileSync(file);
  for (const invalid of [
    { ...configuration, taskId: '运行编号' },
    { ...configuration, token: '旧预览', confirmation: '旧目标' },
    { ...configuration, source: { ...configuration.source, password: '任意输入' } },
    { ...configuration, target: configuration.source },
    { ...configuration, replacement: undefined },
    { ...configuration, replacement: undefined, mode: 'create-data' },
    { ...configuration, sourceFilter: { ...configuration.sourceFilter, group: { mode: 'any', children: [0] } } },
  ]) {
    const input = { ...add, profile: { ...add.profile, configuration: invalid } };
    expect(() => validateCommand('postgresDataTransferProfiles.mutate', input)).toThrow();
    expect(() => store.mutatePostgresDataTransferProfiles(input)).toThrow();
  }
  expect(readFileSync(file)).toEqual(before);
});

it('只允许新建表的传输请求从比较清单携带父表配对', () => {
  const tablePairs = [{ source: '"public"."来源父表"', target: '"archive"."目标父表"' }];
  const options = { source: configuration.source, target: configuration.target, mode: 'create-structure' as const, tablePairs };
  const request = { ...options, taskId: randomUUID() };
  expect(validateCommand('postgres.tableTransfer.preview', request)).toEqual(request);
  const apply = { ...request, token: randomUUID(), confirmation: 'warehouse.' + configuration.target.table };
  expect(validateCommand('postgres.tableTransfer.apply', apply)).toEqual(apply);
  expect(() => validateCommand('postgres.tableTransfer.preview', { ...request, mode: 'append' })).toThrow();
  expect(() => validateCommand('postgres.tableTransfer.preview', { ...request, tablePairs: [...tablePairs, ...tablePairs] })).toThrow();
  expect(() => store.mutatePostgresDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: options } })).toThrow();
});

it('批量传输校验限定表、逐表选项、目标确认和令牌', () => {
  const request = { ...batchConfiguration, taskId: randomUUID() };
  expect(validateCommand('postgres.tableTransfer.batch.preview', request)).toEqual(request);
  const approval = { ...request, token: randomUUID(), confirmation: 'warehouse' };
  expect(validateCommand('postgres.tableTransfer.batch.apply', approval)).toEqual(approval);
  const [first, second] = request.tables;
  for (const mode of ['append', 'merge', 'update-existing', 'skip-existing'] as const)
    expect(validateCommand('postgres.tableTransfer.batch.preview', { ...request, mode })).toEqual({ ...request, mode });
  for (const invalid of [
    { ...request, mode: 'replace' }, { ...request, mode: 'create-structure' },
    { ...request, tables: [first] }, { ...request, tables: [first, { ...second, target: first.target }] },
    { ...request, tables: [first, { ...second, source: first.source }] },
    { ...request, tables: [first, { ...second, source: '未限定表' }] },
    { ...request, mode: 'append', tables: [first, { ...second, target: '未限定表' }] },
    { ...request, tables: [first, { ...second, target: '"pg_catalog"."系统表"' }] },
    { ...request, tables: [{ ...first, mapping: configuration.mapping }, second] },
    { ...request, mode: 'append', tables: [{ ...first, mapping: [{ source: '批次号', target: 'id', key: true }] }, second] },
    { ...request, target: request.source, tables: [{ ...first, target: first.source }, second] },
    { ...request, source: { ...request.source, password: '凭据' } },
  ]) expect(() => validateCommand('postgres.tableTransfer.batch.preview', invalid)).toThrow();
  expect(() => validateCommand('postgres.tableTransfer.batch.apply', { ...approval, token: undefined })).toThrow();
  expect(() => validateCommand('postgres.tableTransfer.batch.apply', { ...approval, confirmation: '' })).toThrow();
});

it('已有表方案保留逐表映射和替换范围，拒绝嵌套目标条件', async () => {
  const [first, second] = batchConfiguration.tables;
  const options: PostgresTableTransferBatchConfiguration = { ...batchConfiguration, mode: 'replace', tables: [
    { ...first, mapping: configuration.mapping, replacement: configuration.replacement }, { ...second, replacement: { scope: 'all' } },
  ] };
  const request = { ...addBatch, profile: { ...addBatch.profile, configuration: options } };
  const [saved] = store.mutatePostgresBatchDataTransferProfiles(validateCommand('postgresBatchDataTransferProfiles.mutate', request));
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.readPostgresBatchDataTransferProfile({ selected: saved })).toEqual(options);
  const replacement = configuration.replacement!;
  if (replacement.scope !== 'filtered') throw Error('需要筛选替换夹具');
  const nested = { scope: 'filtered', filter: { ...replacement.filter, group: { mode: 'any', children: [0] } } };
  expect(() => store.mutatePostgresBatchDataTransferProfiles({ ...request, profile: { ...request.profile,
    configuration: { ...options, tables: [{ ...options.tables[0], replacement: nested }, options.tables[1]] },
  } })).toThrow();
});

it('批量已有表可逐表覆盖默认方式，方案重开后保留方式与各自的写入选项', async () => {
  const [first, second] = batchConfiguration.tables;
  const options: PostgresTableTransferBatchConfiguration = { ...batchConfiguration, mode: 'append', tables: [
    { ...first, mode: 'merge', mapping: [{ source: '批次号', target: 'id', key: true }] },
    { ...second, mode: 'replace', replacement: configuration.replacement },
  ] };
  const request = { ...options, taskId: randomUUID() };
  expect(validateCommand('postgres.tableTransfer.batch.preview', request)).toEqual(request);
  const approval = { ...request, token: randomUUID(), confirmation: options.target.database };
  expect(validateCommand('postgres.tableTransfer.batch.apply', approval)).toEqual(approval);
  for (const invalid of [
    { ...options, mode: 'create-data', tables: [options.tables[0], { ...options.tables[1], mode: undefined }] },
    { ...options, tables: [{ ...options.tables[0], mode: 'create-structure' }, options.tables[1]] },
    { ...options, tables: [{ ...options.tables[0], mode: 'append' }, options.tables[1]] },
    { ...options, tables: [options.tables[0], { ...options.tables[1], mode: 'skip-existing' }] },
    { ...options, tables: [options.tables[0], { ...options.tables[1], replacement: undefined }] },
  ]) expect(() => validateCommand('postgres.tableTransfer.batch.preview', { ...invalid, taskId: request.taskId })).toThrow();
  const [saved] = store.mutatePostgresBatchDataTransferProfiles({ ...addBatch, profile: { ...addBatch.profile, configuration: options } });
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.readPostgresBatchDataTransferProfile({ selected: saved })).toEqual(options);
});

it('同批可保存已有表写入、新建表、库外父表配对及视图', () => {
  const [first, second] = batchConfiguration.tables;
  const input: PostgresTableTransferBatchConfiguration = { ...batchConfiguration, mode: 'merge',
    tables: [first, { ...second, mode: 'create-data' }],
    parentPairs: [{ source: '"public"."独立引用"', target: '"归档 区"."已有引用"' }],
    views: [{ source: '"public"."概况"', target: '"归档 区"."概况"' }] };
  expect(validateCommand('postgres.tableTransfer.batch.preview', { ...input, taskId: randomUUID() })).toMatchObject(input);
  const [saved] = store.mutatePostgresBatchDataTransferProfiles({ ...addBatch, profile: { ...addBatch.profile, configuration: input } });
  expect(store.readPostgresBatchDataTransferProfile({ selected: saved })).toEqual(input);
  for (const change of [
    { tables: [first, second] }, { parentPairs: [{ source: first.source, target: '"public"."无关目标"' }] },
    { tables: [first, { ...input.tables[1], mapping: [{ source: 'a', target: 'b', key: false }] }] },
  ]) expect(() => validateCommand('postgres.tableTransfer.batch.preview', { ...input, ...change, taskId: randomUUID() })).toThrow();
});

it('批量补建可继承不同的已有配对，执行态配对不能混入存盘方案', () => {
  const binding = { source: '"public"."父关系"', target: '"归档 区"."父关系副本"' };
  const request = { ...batchConfiguration, taskId: randomUUID(), tablePairs: [binding] };
  expect(validateCommand('postgres.tableTransfer.batch.preview', request)).toEqual(request);
  const approval = { ...request, token: randomUUID(), confirmation: 'warehouse' };
  expect(validateCommand('postgres.tableTransfer.batch.apply', approval)).toEqual(approval);
  for (const change of [
    { mode: 'append' }, { tablePairs: [binding, binding] }, { tablePairs: [{ ...binding, source: '未限定' }] },
    { tablePairs: [{ ...binding, source: request.tables[0].source }] },
    { tablePairs: [{ ...binding, target: request.tables[1].target }] },
  ]) expect(() => validateCommand('postgres.tableTransfer.batch.preview', { ...request, ...change })).toThrow();
  expect(() => store.mutatePostgresBatchDataTransferProfiles({ ...addBatch, profile: { ...addBatch.profile,
    configuration: { ...batchConfiguration, tablePairs: [binding] },
  } })).toThrow();
});

it('单表和批量新建方案保存指定的已有父表，并拒绝待建表及继承配对冲突', async () => {
  const pair = { source: '"public"."来源父项"', target: '"归档 区"."已登记父项"' };
  const single: PostgresTableTransferConfiguration = { source: configuration.source, target: configuration.target,
    mode: 'create-structure', parentPairs: [pair] };
  const batch = { ...batchConfiguration, parentPairs: [pair] };
  const [savedSingle] = store.mutatePostgresDataTransferProfiles(validateCommand('postgresDataTransferProfiles.mutate',
    { ...add, profile: { ...add.profile, configuration: single } }));
  const [savedBatch] = store.mutatePostgresBatchDataTransferProfiles(validateCommand('postgresBatchDataTransferProfiles.mutate',
    { ...addBatch, profile: { ...addBatch.profile, configuration: batch } }));
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.readPostgresDataTransferProfile({ selected: savedSingle })).toEqual(single);
  expect(store.readPostgresBatchDataTransferProfile({ selected: savedBatch })).toEqual(batch);
  for (const change of [
    { mode: 'append' }, { tablePairs: [pair] },
    { parentPairs: [{ ...pair, source: single.source.table }] },
    { parentPairs: [{ ...pair, target: single.target.table }] },
    { parentPairs: [{ ...pair, target: '未限定表' }] },
  ]) expect(() => validateCommand('postgres.tableTransfer.preview', { ...single, ...change, taskId: randomUUID() })).toThrow();
  for (const change of [
    { mode: 'append' }, { tablePairs: [pair] },
    { parentPairs: [{ ...pair, source: batch.tables[0].source }] },
    { parentPairs: [{ ...pair, target: batch.tables[1].target }] },
  ]) expect(() => validateCommand('postgres.tableTransfer.batch.preview', { ...batch, ...change, taskId: randomUUID() })).toThrow();
});

it('重开配置库后按原顺序载入批次及筛选，与同名单表方案独立', async () => {
  const [single] = store.mutatePostgresDataTransferProfiles(add);
  const before = readFileSync(file);
  expect(store.listPostgresBatchDataTransferProfiles()).toEqual([]);
  expect(readFileSync(file)).toEqual(before);
  const [selected] = store.mutatePostgresBatchDataTransferProfiles(validateCommand('postgresBatchDataTransferProfiles.mutate', addBatch));
  store.saveConnection({ ...target, name: '目标新名称' });
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.listPostgresBatchDataTransferProfiles()).toEqual([selected]);
  expect(store.listPostgresDataTransferProfiles()).toEqual([single]);
  expect(store.readPostgresDataTransferProfile({ selected: single })).toEqual(configuration);
  expect(store.readPostgresBatchDataTransferProfile({ selected })).toEqual(batchConfiguration);
  store.saveConnection({ ...target, port: 5433 });
  expect(() => store.readPostgresBatchDataTransferProfile({ selected })).toThrow('连接配置已变化');
  const [rebound] = store.mutatePostgresBatchDataTransferProfiles({ ...addBatch, kind: 'update', selected });
  expect(() => store.readPostgresBatchDataTransferProfile({ selected })).toThrow('方案已变化');
  expect(store.readPostgresBatchDataTransferProfile({ selected: rebound })).toEqual(batchConfiguration);
});

it('一张表和普通视图可随批量新建方案保存，拒绝写入已有表及交叉重名', async () => {
  const view = { source: '"public"."汇总视图"', target: '"归档 区"."新汇总视图"' };
  const [table] = batchConfiguration.tables;
  const mixed = { ...batchConfiguration, tables: [table], views: [view] };
  const mutation = { ...addBatch, profile: { ...addBatch.profile, configuration: mixed } };
  const [selected] = store.mutatePostgresBatchDataTransferProfiles(validateCommand('postgresBatchDataTransferProfiles.mutate', mutation));
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.readPostgresBatchDataTransferProfile({ selected })).toEqual(mixed);
  const request = { ...mixed, taskId: randomUUID() };
  expect(validateCommand('postgres.tableTransfer.batch.preview', request)).toEqual(request);
  const structure = { ...request, mode: 'create-structure', tables: [{ source: table.source, target: table.target }] };
  expect(validateCommand('postgres.tableTransfer.batch.preview', structure)).toEqual(structure);
  const viewOnly = { ...request, mode: 'create-structure', tables: [], viewReferencePairs: [
    { source: '"public"."明细视图"', target: '"归档 区"."已有明细"', kind: 'view' },
  ] };
  expect(validateCommand('postgres.tableTransfer.batch.preview', viewOnly)).toEqual(viewOnly);
  for (const change of [
    { mode: 'append' }, { tables: [], views: undefined }, { views: [view, view] },
    { views: [{ ...view, source: table.source }] }, { views: [{ ...view, target: table.target }] },
    { parentPairs: [{ source: '"public"."父表"', target: view.target }] },
    { tablePairs: [{ source: '"public"."父表"', target: view.target }] },
    { viewReferencePairs: [{ ...view, kind: 'view' }] },
  ]) expect(() => validateCommand('postgres.tableTransfer.batch.preview', { ...request, ...change })).toThrow();
});

it('批量方案拒绝嵌套筛选、执行状态和凭据，写盘失败保留旧修订', () => {
  const [selected] = store.mutatePostgresBatchDataTransferProfiles(addBatch);
  const [first, second] = batchConfiguration.tables;
  for (const invalid of [
    { ...batchConfiguration, taskId: randomUUID() }, { ...batchConfiguration, confirmation: 'warehouse', token: randomUUID() },
    { ...batchConfiguration, target: { ...batchConfiguration.target, password: '凭据' } },
    { ...batchConfiguration, tables: [{ ...first, sourceFilter: { ...first.sourceFilter, group: { mode: 'any', children: [0] } } }, second] },
  ]) {
    const request = { ...addBatch, profile: { ...addBatch.profile, configuration: invalid } };
    expect(() => validateCommand('postgresBatchDataTransferProfiles.mutate', request)).toThrow();
    expect(() => store.mutatePostgresBatchDataTransferProfiles(request)).toThrow();
  }
  const before = readFileSync(file);
  const update = { ...addBatch, kind: 'update', selected, profile: { ...addBatch.profile, name: '月末批次' } };
  mkdirSync(file + '.tmp');
  expect(() => store.mutatePostgresBatchDataTransferProfiles(update)).toThrow('修改未保存');
  expect(readFileSync(file)).toEqual(before);
  expect(store.readPostgresBatchDataTransferProfile({ selected })).toEqual(batchConfiguration);
  rmdirSync(file + '.tmp');
  const [next] = store.mutatePostgresBatchDataTransferProfiles(update);
  expect(() => store.mutatePostgresBatchDataTransferProfiles({ kind: 'delete', selected })).toThrow('方案已变化');
  expect(store.mutatePostgresBatchDataTransferProfiles({ kind: 'delete', selected: next })).toEqual([]);
});
