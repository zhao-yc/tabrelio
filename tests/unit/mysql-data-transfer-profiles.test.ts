import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import { validateCommand } from '../../src/shared/validation';

const wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const protector = { available: () => false, encrypt() { throw Error('不应写入凭据'); }, decrypt() { throw Error('不应读取凭据'); } };
const source = { id: 'source', name: '来源连接', group: '', color: '', dialect: 'mysql' as const, host: 'old.invalid', port: 3306, user: 'operator' };
const target = { ...source, id: 'target', name: '目标连接', host: 'target.invalid' };
const configuration = { source: { connectionId: source.id, database: '库存' }, target: { connectionId: target.id, database: 'warehouse' },
  tables: ['历史入库', 'z_receipts'], content: 'append' };
const add = { kind: 'add', profile: { name: '仓库补录', configuration } };
let dir: string, file: string, store: LocalStore;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tabrelio-transfer-profiles-'));
  file = join(dir, 'local.sqlite');
  store = await LocalStore.open(file, wasm, protector);
  store.saveConnection(source);
  store.saveConnection(target);
});
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

it('重开配置库可读出方案和顺序，连接改名可继续使用', async () => {
  const before = readFileSync(file);
  expect(store.listMysqlDataTransferProfiles()).toEqual([]);
  expect(readFileSync(file)).toEqual(before);
  const [selected] = store.mutateMysqlDataTransferProfiles(add);
  expect(Object.keys(selected).sort()).toEqual(['name', 'revision']);
  store.saveConnection({ ...source, name: '重命名后的连接' });
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.listMysqlDataTransferProfiles()).toEqual([selected]);
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(configuration);
  expect(store.listDataCompareProfiles({ family: 'mysql' })).toEqual([]);
});

it('改动连接路由后拒绝应用，可按新连接更新并作废旧修订', () => {
  const [selected] = store.mutateMysqlDataTransferProfiles(add);
  store.saveConnection({ ...source, host: 'new.invalid', port: 3307 });
  expect(() => store.readMysqlDataTransferProfile({ selected })).toThrow('连接配置已变化');
  const profile = { ...add.profile, configuration: { ...configuration, content: 'schema' } };
  const [next] = store.mutateMysqlDataTransferProfiles({ kind: 'update', selected, profile });
  expect(store.readMysqlDataTransferProfile({ selected: next })).toEqual(profile.configuration);
  expect(() => store.mutateMysqlDataTransferProfiles({ kind: 'delete', selected })).toThrow('传输方案已变化');
  expect(store.mutateMysqlDataTransferProfiles({ kind: 'delete', selected: next })).toEqual([]);
});

it('重名与写盘失败均保留旧版本，同一修订可重试', () => {
  const [selected] = store.mutateMysqlDataTransferProfiles(add);
  expect(() => store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, name: ' 仓库补录 ' } })).toThrow('同名');
  const mutation = { kind: 'update', selected, profile: { ...add.profile, name: '月末补录' } };
  const before = readFileSync(file);
  mkdirSync(file + '.tmp');
  expect(() => store.mutateMysqlDataTransferProfiles(mutation)).toThrow('修改未保存');
  expect(readFileSync(file)).toEqual(before);
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(configuration);
  rmdirSync(file + '.tmp');
  const [next] = store.mutateMysqlDataTransferProfiles(mutation);
  expect(next.name).toBe('月末补录');
  expect(next.revision).not.toBe(selected.revision);
});

it('已有视图同步可配对异名目标，拒绝非选中来源和重复目标', () => {
  const comparison = { ...configuration, tables: [], views: ['visible_orders'], content: 'syncViews' as const };
  const preview = { ...comparison, taskId: '视图比较任务' };
  expect(validateCommand('mysql.dataTransfer.preview', preview)).toEqual(preview);
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...preview, tables: ['orders'] })).toThrow();
  const aliased = { ...preview, tableNames: [{ source: 'visible_orders', target: 'other' }] };
  expect(validateCommand('mysql.dataTransfer.preview', aliased)).toEqual(aliased);
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...aliased, views: ['visible_orders', 'OTHER'] })).toThrow();
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...preview, tableNames: [{ source: 'unselected', target: 'other' }] })).toThrow();
  expect(() => store.mutateMysqlDataTransferProfiles({ kind: 'add', profile: { name: '已有视图', configuration: comparison } })).toThrow();
});

it('IPC 和存储拒绝凭据、运行状态、同端配置和重复表名', () => {
  expect(() => validateCommand('mysqlDataTransferProfiles.list', { filter: '不存在的选项' })).toThrow();
  for (const invalid of [
    { ...configuration, previewId: '旧预览' },
    { ...configuration, source: { ...configuration.source, password: '任意输入' } },
    { ...configuration, target: configuration.source },
    { ...configuration, tables: ['ledger', 'LEDGER'] },
  ]) {
    const request = { ...add, profile: { ...add.profile, configuration: invalid } };
    expect(() => validateCommand('mysqlDataTransferProfiles.mutate', request)).toThrow();
    expect(() => store.mutateMysqlDataTransferProfiles(request)).toThrow();
  }
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...configuration, target: configuration.source, taskId: 'test' })).toThrow();
});

it('允许保存和载入跨系列的普通表、视图和附属触发器方案', () => {
  store.saveConnection({ ...target, dialect: 'mariadb' });
  const [selected] = store.mutateMysqlDataTransferProfiles(add);
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(configuration);
  const schema = { ...configuration, content: 'schema' };
  const result = store.mutateMysqlDataTransferProfiles({ ...add, profile: { name: '跨系列建表', configuration: schema } });
  expect(store.readMysqlDataTransferProfile({ selected: result.find(item => item.name === '跨系列建表')! })).toEqual(schema);
  const mapping = { charset: 'utf8mb4', sourceCollation: 'utf8mb4_0900_ai_ci', targetCollation: 'utf8mb4_unicode_ci' };
  const mapped = { ...schema, collationMappings: [mapping] };
  const saved = store.mutateMysqlDataTransferProfiles({ ...add, profile: { name: '跨系列排序规则', configuration: mapped } });
  expect(store.readMysqlDataTransferProfile({ selected: saved.find(item => item.name === '跨系列排序规则')! })).toEqual(mapped);
  for (const rejected of [{ ...mapped, content: 'append' }, { ...mapped, collationMappings: [mapping, mapping] }])
    expect(() => validateCommand('mysql.dataTransfer.preview', { ...rejected, taskId: 'test' })).toThrow();
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...schema, taskId: 'test',
    collationMappings: [{ ...mapping, targetCollation: 'bad name' }] })).toThrow();
  const trigger = { ...mapped, includeTriggers: true };
  const triggerSaved = store.mutateMysqlDataTransferProfiles({ ...add, profile: { name: '跨系列触发器', configuration: trigger } });
  expect(store.readMysqlDataTransferProfile({ selected: triggerSaved.find(item => item.name === '跨系列触发器')! })).toEqual(trigger);
  const view = { ...mapped, tables: [], views: ['待办事项'] };
  const viewSaved = store.mutateMysqlDataTransferProfiles({ ...add, profile: { name: '跨系列视图', configuration: view } });
  expect(store.readMysqlDataTransferProfile({ selected: viewSaved.find(item => item.name === '跨系列视图')! })).toEqual(view);
});

it('现有表方案保存字段映射和明确跳过项，拒绝重复目标、全跳过或非现有表的映射', () => {
  const fields = [{ source: '旧编号', target: '新编号' }, { source: '历史备注', target: null }];
  const mapped = { ...configuration, mappings: [{ table: '历史入库', fields }] };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: mapped } });
  store.close();
  return LocalStore.open(file, wasm, protector).then(reopened => {
    store = reopened;
    expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);
    const request = { ...mapped, taskId: 'test' };
    expect(validateCommand('mysql.dataTransfer.preview', request)).toEqual(request);
    for (const invalid of [
      { ...request, content: 'all' },
      { ...request, mappings: [{ table: '未选表', fields }] },
      { ...request, mappings: [{ table: '历史入库', fields: [fields[0], { source: '其他编号', target: '新编号' }] }] },
      { ...request, mappings: [{ table: '历史入库', fields: [fields[1]] }] },
    ]) expect(() => validateCommand('mysql.dataTransfer.preview', invalid)).toThrow();
  });
});

it.each(['merge', 'updateExisting', 'insertMissing'])('按主键传输方案 %s 保留字段映射和来源条件', content => {
  const mapped = { ...configuration, content,
    mappings: [{ table: '历史入库', fields: [{ source: '编号', target: 'id' }] }],
    sourceFilters: [{ table: '历史入库', filterMode: 'all', filters: [{ column: '编号', operator: '>', value: '5' }] }] };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: mapped } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);
  expect(validateCommand('mysql.dataTransfer.preview', { ...mapped, taskId: 'test' })).toEqual({ ...mapped, taskId: 'test' });
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...mapped, targetFilters: mapped.sourceFilters, taskId: 'test' })).toThrow();
});

it('批次默认追加时可独立保存按键和条件替换选项', async () => {
  const mapped = { ...configuration, content: 'append', tableContents: [
    { table: '历史入库', content: 'merge' }, { table: 'z_receipts', content: 'replaceRange' },
  ], mappings: [{ table: '历史入库', fields: [{ source: '编号', target: 'id' }], matchKey: { name: 'PRIMARY', columns: ['id'] } }],
  targetFilters: [{ table: 'z_receipts', filterMode: 'all', filters: [{ column: 'id', operator: '>', value: '5' }] }] };
  const request = { ...mapped, taskId: 'test' };
  expect(validateCommand('mysql.dataTransfer.preview', request)).toEqual(request);
  const [selected] = store.mutateMysqlDataTransferProfiles(validateCommand('mysqlDataTransferProfiles.mutate',
    { ...add, profile: { ...add.profile, configuration: mapped } }));
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);
  expect(validateCommand('mysql.dataTransfer.preview', { ...request, content: 'all' })).toMatchObject({ tableContents: mapped.tableContents });
  for (const invalid of [
    { ...request, targetFilters: undefined },
    { ...request, tableContents: [...mapped.tableContents, mapped.tableContents[0]] },
    { ...request, tableContents: [{ table: '未选择', content: 'merge' }, mapped.tableContents[1]] },
    { ...request, tableContents: [{ table: '历史入库', content: 'append' }, mapped.tableContents[1]] },
    { ...request, targetFilters: [{ ...mapped.targetFilters[0], table: '历史入库' }] },
  ]) expect(() => validateCommand('mysql.dataTransfer.preview', invalid)).toThrow();
});

it('同批保存新建表及已有表的配对，限制字段映射和筛选适用范围', () => {
  const payload = { ...configuration, content: 'merge', tableContents: [{ table: 'z_receipts', content: 'schema' }],
    tableNames: [{ source: '历史入库', target: '写入目标' }, { source: 'z_receipts', target: '空表副本' }],
    mappings: [{ table: '历史入库', fields: [{ source: '编号', target: 'id' }] }], includeTriggers: true,
    views: ['inventory_view'] };
  const request = { ...payload, taskId: 'mixed' };
  expect(validateCommand('mysql.dataTransfer.preview', request)).toEqual(request);
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: payload } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(payload);
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, mappings: [{ ...payload.mappings[0], table: 'z_receipts' }] })).toThrow();
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...request,
    sourceFilters: [{ table: 'z_receipts', filterMode: 'all', filters: [{ column: 'id', operator: '>', value: '5' }] }],
  })).toThrow();
});

it('保存只写入已有表并同时创建视图的方案', () => {
  const mapped = { ...configuration, content: 'append', views: ['orders_view'], tableNames: [
    { source: '历史入库', target: '已存在的归档表' }, { source: 'orders_view', target: 'orders_archive' },
  ] };
  expect(validateCommand('mysql.dataTransfer.preview', { ...mapped, taskId: 'with-views' })).toMatchObject(mapped);
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: mapped } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);
  for (const request of [
    { ...mapped, tableNames: [{ source: 'orders_view', target: 'z_receipts' }] },
    { ...mapped, includeTriggers: true },
  ]) expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, taskId: 'invalid' })).toThrow();
});

it('传输方案保存目标匹配索引的字段顺序，并拒绝超出字段映射的匹配键', async () => {
  const fields = [{ source: '来源订单号', target: 'order_no' }, { source: '来源店号', target: 'store_no' }];
  const matchKey = { name: 'uq_store_order', columns: ['store_no', 'order_no'] };
  const mapping = { table: '历史入库', fields, matchKey };
  const mapped = { ...configuration, content: 'merge', mappings: [mapping] };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: mapped } });
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);

  const request = { ...mapped, taskId: 'test' };
  expect(validateCommand('mysql.dataTransfer.preview', request)).toEqual(request);
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, content: 'append' })).toThrow();
  for (const columns of [['store_no', 'store_no'], ['store_no', 'unmapped']]) {
    expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, mappings: [{ ...mapping, matchKey: { ...matchKey, columns } }] })).toThrow();
  }
});

it('表名映射可保存同库配对，拒绝漏配的同库表及与默认目标重名', () => {
  const tableNames = [{ source: '历史入库', target: '入库归档' }, { source: 'z_receipts', target: 'receipts_copy' }];
  const mapped = { ...configuration, target: configuration.source, tableNames };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: mapped } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);
  const request = { ...configuration, taskId: 'test' };
  expect(validateCommand('mysql.dataTransfer.preview', { ...mapped, taskId: 'test' })).toMatchObject({ tableNames });
  for (const invalid of [
    { ...request, tableNames: [{ source: '未选的表', target: '归档' }] },
    { ...request, tableNames: [{ source: '历史入库', target: 'Z_RECEIPTS' }] },
    { ...request, target: configuration.source, tableNames: [{ source: '历史入库', target: '入库归档' }] },
    { ...request, tableNames: [{ source: '历史入库', target: '归档' }, { source: '历史入库', target: '备份' }] },
  ]) expect(() => validateCommand('mysql.dataTransfer.preview', invalid)).toThrow();
});

it('建表方案按库表组合保存外键父表映射，拒绝重复来源及写现有表时改指向', () => {
  const parentMappings = [
    { source: { database: 'archive', table: 'parent' }, target: { database: 'ref', table: 'archive_parent' } },
    { source: { database: 'recent', table: 'parent' }, target: { database: 'ref', table: 'recent_parent' } },
  ];
  const mapped = { ...configuration, content: 'all', parentMappings };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: mapped } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);
  const request = { ...mapped, taskId: 'test' };
  expect(validateCommand('mysql.dataTransfer.preview', request)).toEqual(request);
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, content: 'replace' })).toThrow();
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, parentMappings: [parentMappings[0], parentMappings[0]] })).toThrow();
});

it('触发器方案保存跨库映射，并拒绝禁用触发器或重复绑定同一来源', () => {
  const triggerMappings = [{ source: { database: '旧审计库', table: 'event_log' }, target: { database: '审计库', table: 'archived_events' } }];
  const mapped = { ...configuration, content: 'all', includeTriggers: true, triggerMappings };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: mapped } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);
  const request = { ...mapped, taskId: 'test' };
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, includeTriggers: undefined })).toThrow();
  expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, triggerMappings: [...triggerMappings, ...triggerMappings] })).toThrow();
});

it('视图方案按来源库和对象保存依赖映射，拒绝重复、同库和未选视图的映射', () => {
  const viewMappings = [
    { source: { database: '旧归档库', table: 'orders' }, target: { database: '归档库', table: 'historical_orders' } },
    { source: { database: '旧业务库', table: 'orders' }, target: { database: '业务库', table: 'recent_orders' } },
  ];
  const mapped = { ...configuration, content: 'schema', tables: [], views: ['orders_view'], viewMappings };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: mapped } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(mapped);
  const request = { ...mapped, taskId: 'test' };
  expect(validateCommand('mysql.dataTransfer.preview', { ...request, content: 'syncViews' })).toMatchObject({ viewMappings });
  for (const invalid of [
    { ...request, viewMappings: [viewMappings[0], viewMappings[0]] },
    { ...request, viewMappings: [{ ...viewMappings[0], source: { database: configuration.source.database, table: 'orders' } }] },
    { ...request, tables: ['orders'], views: undefined },
  ]) expect(() => validateCommand('mysql.dataTransfer.preview', invalid)).toThrow();
});

it('视图结构预览可接收已有底表配对，拒绝抢用已选对象或重复名称', () => {
  const viewTablePairs = [{ source: 'orders', target: 'archived_orders' }];
  const request = { ...configuration, content: 'schema', tables: [], views: ['orders_view'], viewTablePairs, taskId: 'test' };
  expect(validateCommand('mysql.dataTransfer.preview', request)).toMatchObject({ viewTablePairs });
  expect(validateCommand('mysql.dataTransfer.preview', { ...request, content: 'syncViews' })).toMatchObject({ viewTablePairs });
  for (const invalid of [
    { ...request, tables: ['orders'], views: undefined },
    { ...request, tables: ['orders'] },
    { ...request, viewTablePairs: [{ source: 'orders_view', target: 'archived_orders' }] },
    { ...request, viewTablePairs: [...viewTablePairs, { source: 'orders', target: 'other_archive' }] },
    { ...request, viewTablePairs: [...viewTablePairs, { source: 'other_orders', target: 'archived_orders' }] },
  ]) expect(() => validateCommand('mysql.dataTransfer.preview', invalid)).toThrow();
});

it('父视图配对须绑定未选入本批的对象，且两侧不能与底表配对重复', () => {
  const viewDependencyPairs = [{ source: 'parent_view', target: 'parent_archive' }];
  const request = { ...configuration, content: 'schema', tables: [], views: ['orders_view'], viewDependencyPairs, taskId: 'test',
    viewTablePairs: [{ source: 'orders', target: 'archived_orders' }] };
  expect(validateCommand('mysql.dataTransfer.preview', request)).toMatchObject({ viewDependencyPairs });
  for (const pair of [{ source: 'orders_view', target: 'other' }, { source: 'orders', target: 'other' },
    { source: 'another_view', target: 'archived_orders' }])
    expect(() => validateCommand('mysql.dataTransfer.preview', { ...request, viewDependencyPairs: [pair] })).toThrow();
});

it('在方案中保存源表筛选原值，拒绝全停用条件或仅结构模式的筛选', () => {
  const condition = { table: '历史入库', filterMode: 'any', filters: [
    { column: '金额', operator: '>=', value: '9007199254740993' }, { column: '备注', operator: 'IS NULL' },
  ] };
  const filtered = { ...configuration, sourceFilters: [condition] };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: filtered } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(filtered);
  const request = { ...filtered, taskId: 'test' };
  expect(validateCommand('mysql.dataTransfer.preview', { ...request, content: 'replace' })).toMatchObject({ sourceFilters: [condition] });
  for (const invalid of [
    { ...request, content: 'schema' },
    { ...request, sourceFilters: [condition, condition] },
    { ...request, sourceFilters: [{ ...condition, table: '未选表' }] },
    { ...request, sourceFilters: [{ ...condition, filters: condition.filters.map(rule => ({ ...rule, enabled: false })) }] },
    { ...request, sourceFilters: [{ ...condition, where: '1=1' }] },
  ]) expect(() => validateCommand('mysql.dataTransfer.preview', invalid)).toThrow();
});

it('条件替换方案按源表保存两端条件，每张目标表都须有独立的有效范围', () => {
  const targetFilters = configuration.tables.map(table => ({ table, filterMode: 'all', filters: [{ column: '账期', operator: '=', value: '2026-12' }] }));
  const scoped = { ...configuration, content: 'replaceRange', targetFilters,
    tableNames: [{ source: '历史入库', target: '月末入库' }], sourceFilters: [{ table: '历史入库', filterMode: 'any', filters: [{ column: '月份', operator: '>=', value: '2026-12' }] }] };
  const [selected] = store.mutateMysqlDataTransferProfiles({ ...add, profile: { ...add.profile, configuration: scoped } });
  expect(store.readMysqlDataTransferProfile({ selected })).toEqual(scoped);
  const request = { ...scoped, taskId: 'test' };
  for (const invalid of [
    { ...request, content: 'replace' }, { ...request, targetFilters: undefined },
    { ...request, targetFilters: [targetFilters[0]] }, { ...request, targetFilters: [targetFilters[0], targetFilters[0]] },
    { ...request, targetFilters: [{ ...targetFilters[0], table: '月末入库' }, targetFilters[1]] },
    { ...request, targetFilters: [{ ...targetFilters[0], filters: [{ ...targetFilters[0].filters[0], enabled: false }] }, targetFilters[1]] },
  ]) expect(() => validateCommand('mysql.dataTransfer.preview', invalid)).toThrow();
  const fields = { ...configuration.target, table: '月末入库', taskId: '7cae5fef-4266-430f-9e06-0eac6a0e73bf' };
  expect(validateCommand('mysql.dataTransfer.fields', fields)).toEqual(fields);
  expect(() => validateCommand('mysql.dataTransfer.fields', { ...fields, profile: target })).toThrow();
});
