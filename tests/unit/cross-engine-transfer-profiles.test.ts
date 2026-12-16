import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import { crossEngineTransferConfigurationSchema, type CrossEngineTransferConfiguration } from '../../src/shared/postgresMysqlTransfer';
import type { CrossEngineTransferProfileConfiguration } from '../../src/shared/crossEngineTransferProfiles';
import type { PostgresAdvancedTableFilter } from '../../src/shared/postgresTable';
import { validateCommand } from '../../src/shared/validation';

const wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const protector = { available: () => false, encrypt() { throw Error('方案不得写入凭据'); }, decrypt() { throw Error('方案不得读取凭据'); } };
const postgres = { id: 'profile-pg', name: '业务 PostgreSQL', group: '', color: '', dialect: 'postgresql' as const, host: 'postgres.invalid', port: 5432, user: 'operator' };
const mysql = { ...postgres, id: 'profile-mysql', name: '归档 MariaDB', dialect: 'mariadb' as const, host: 'maria.invalid', port: 3306 };
const forward: CrossEngineTransferConfiguration = {
  source: { connectionId: postgres.id, database: '订单' }, target: { connectionId: mysql.id, database: 'archive' },
  tables: [
    { source: '"public"."订单"', target: 'legacy_order', mode: 'merge', fields: [{ source: '单号', target: 'reference' }],
      key: { name: 'business_key', columns: ['reference'] }, filter: { mode: 'any', rules: [{ column: '地区', operator: '=', value: '北区' }] } },
    { source: '"public"."记录"', target: 'legacy_log', fields: [{ source: '编号', target: 'id' }] },
    { source: '"public"."记录"', target: 'current_log', mode: 'replace', fields: [{ source: '编号', target: 'id' }],
      replacement: { scope: 'filtered', filter: { mode: 'all', rules: [{ column: 'batch', operator: '=', value: 'current' }] } } },
  ],
};
const backward: CrossEngineTransferConfiguration = {
  direction: 'mysql-to-postgres', source: forward.target, target: forward.source,
  tables: [
    { source: 'legacy_order', target: '"internal"."订单"', mode: 'update-existing', fields: [{ source: 'reference', target: '单号' }] },
    { source: 'legacy_log', target: '"归档 区"."结构副本"', mode: 'create-structure', fields: [{ source: 'id', target: '编号' }] },
    { source: 'legacy_log', target: '"internal"."当期记录"', mode: 'replace', fields: [{ source: 'id', target: '编号' }],
      replacement: { scope: 'filtered', filter: { mode: 'all', rules: [{ column: '批次', operator: '=', value: '当期' }] } } },
  ],
};
const add = { kind: 'add' as const, profile: { name: '跨库归档', configuration: forward } };
let root: string, file: string, store: LocalStore;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tabrelio-cross-transfer-profiles-'));
  file = join(root, 'local.sqlite');
  store = await LocalStore.open(file, wasm, protector);
  store.saveConnection(postgres);
  store.saveConnection(mysql);
});
afterEach(() => { store.close(); rmSync(root, { recursive: true, force: true }); });

it('重开配置库后恢复双向批次、键、异名映射和筛选，读取列表不写入旧库', async () => {
  const initial = readFileSync(file);
  expect(store.listCrossEngineTransferProfiles()).toEqual([]);
  expect(readFileSync(file)).toEqual(initial);
  const [source] = store.mutateCrossEngineTransferProfiles(validateCommand('crossEngineTransferProfiles.mutate', add));
  const [, target] = store.mutateCrossEngineTransferProfiles({ ...add, profile: { name: '回写及新建', configuration: backward } });
  const mixed: CrossEngineTransferProfileConfiguration = { ...forward, tables: [forward.tables[0], { ...forward.tables[1], mode: 'create-structure' }] };
  const [, , structure] = store.mutateCrossEngineTransferProfiles(validateCommand('crossEngineTransferProfiles.mutate',
    { ...add, profile: { name: '补建及结构同步', configuration: mixed } }));
  store.saveConnection({ ...postgres, name: '来源已改名' });
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.listCrossEngineTransferProfiles()).toEqual([source, target, structure]);
  expect(Object.keys(source).sort()).toEqual(['name', 'revision']);
  expect(store.readCrossEngineTransferProfile({ selected: source })).toEqual(forward);
  expect(store.readCrossEngineTransferProfile({ selected: target })).toEqual(backward);
  expect(store.readCrossEngineTransferProfile({ selected: structure })).toEqual(mixed);
  expect(crossEngineTransferConfigurationSchema.safeParse(mixed).success).toBe(true);
  expect(store.listMysqlDataTransferProfiles()).toEqual([]);
  expect(store.listPostgresBatchDataTransferProfiles()).toEqual([]);
});

it('路由或方案修订改变后拒绝旧引用，手动更新可绑定新路由', () => {
  const [selected] = store.mutateCrossEngineTransferProfiles(add);
  store.saveConnection({ ...mysql, host: 'other-maria.invalid' });
  expect(() => store.readCrossEngineTransferProfile({ selected })).toThrow('连接配置已变化');
  const [updated] = store.mutateCrossEngineTransferProfiles({ ...add, kind: 'update', selected });
  expect(updated.revision).not.toBe(selected.revision);
  expect(store.readCrossEngineTransferProfile({ selected: updated })).toEqual(forward);
  expect(() => store.mutateCrossEngineTransferProfiles({ kind: 'delete', selected })).toThrow('方案已变化');
  expect(store.mutateCrossEngineTransferProfiles({ kind: 'delete', selected: updated })).toEqual([]);
});

it('双向方案保留仅引用的父键映射，并拒绝单独传输或筛选引用父表', () => {
  const toMysql = { ...forward, tables: [{ ...forward.tables[1], mode: 'reference' as const },
    { ...forward.tables[2], source: '"public"."子表"', mode: 'create' as const, replacement: undefined }] };
  const toPostgres = { ...backward, tables: [{ ...backward.tables[0], mode: 'reference' as const }, backward.tables[1]] };
  for (const [index, configuration] of [toMysql, toPostgres].entries()) {
    const profile = { name: '仅引用父表 ' + index, configuration };
    const summaries = store.mutateCrossEngineTransferProfiles(validateCommand('crossEngineTransferProfiles.mutate', { kind: 'add', profile }));
    const selected = summaries.find(summary => summary.name === profile.name)!;
    expect(store.readCrossEngineTransferProfile({ selected })).toEqual(configuration);
    expect(crossEngineTransferConfigurationSchema.safeParse({ ...configuration, tables: configuration.tables.slice(0, 1) }).success).toBe(false);
    expect(crossEngineTransferConfigurationSchema.safeParse({ ...configuration,
      tables: [{ ...configuration.tables[0], referenceWhenUsed: true }, configuration.tables[1]] }).success).toBe(true);
    expect(crossEngineTransferConfigurationSchema.safeParse({ ...configuration,
      tables: [configuration.tables[0], { ...configuration.tables[1], referenceWhenUsed: true }] }).success).toBe(false);
    const afterCreation = { ...configuration, tables: [configuration.tables[0], { ...configuration.tables[1], mode: 'append' as const }] };
    const saved = store.mutateCrossEngineTransferProfiles(validateCommand('crossEngineTransferProfiles.mutate', {
      kind: 'update', selected, profile: { ...profile, configuration: afterCreation },
    })).find(summary => summary.name === profile.name)!;
    expect(store.readCrossEngineTransferProfile({ selected: saved })).toEqual(afterCreation);
    expect(crossEngineTransferConfigurationSchema.safeParse(afterCreation).success).toBe(false);
    const compareSourceFilter = { mode: 'all' as const, rules: [{ column: 'id', operator: '=', value: '3' }] };
    const inspection = { ...configuration, tables: [{ ...configuration.tables[0], referenceWhenUsed: true as const, compareSourceFilter }, configuration.tables[1]] };
    const updated = store.mutateCrossEngineTransferProfiles(validateCommand('crossEngineTransferProfiles.mutate', {
      kind: 'update', selected: saved, profile: { ...profile, configuration: inspection },
    })).find(summary => summary.name === profile.name)!;
    expect(store.readCrossEngineTransferProfile({ selected: updated })).toEqual(inspection);
    expect(crossEngineTransferConfigurationSchema.safeParse(inspection).success).toBe(false);
    expect(() => validateCommand('crossEngineTransferProfiles.mutate', { kind: 'add', profile: { ...profile, configuration: {
      ...inspection, tables: [{ ...inspection.tables[0], referenceWhenUsed: undefined }, inspection.tables[1]],
    } } })).toThrow();
    const filter = { mode: 'all', rules: [{ column: 'id', operator: '=', value: '3' }] };
    expect(crossEngineTransferConfigurationSchema.safeParse({ ...configuration,
      tables: [{ ...configuration.tables[0], filter }, configuration.tables[1]] }).success).toBe(false);
  }
});

it('新旧方案可并存，核对复合键和分组筛选随方案重开，传输配置保持严格', async () => {
  const [legacy] = store.mutateCrossEngineTransferProfiles(add);
  const grouped: PostgresAdvancedTableFilter = { mode: 'all', rules: [{ column: '批次', operator: '=', value: '当期' },
    { column: '区域', operator: '=', value: '南' }, { column: '区域', operator: '=', value: '北' }],
    group: { mode: 'all', children: [0, { mode: 'any', children: [1, 2] }] } };
  const configured: CrossEngineTransferProfileConfiguration = { ...forward, tables: [
    { ...forward.tables[0], fields: [...forward.tables[0].fields, { source: '子号', target: 'line_id' }],
      compareKey: ['reference', 'line_id'], compareTargetFilter: grouped },
    { ...forward.tables[2], compareKey: ['id'], replacement: { scope: 'filtered', filter: grouped } },
  ] };
  const [, selected] = store.mutateCrossEngineTransferProfiles({ kind: 'add', profile: { name: '核对并归档', configuration: configured } });
  const reverseGrouped = { ...backward, tables: [{ ...backward.tables[0], filter: grouped }, backward.tables[1], backward.tables[2]] };
  const [, , reverseSelected] = store.mutateCrossEngineTransferProfiles({ kind: 'add', profile: { name: '回写归档', configuration: reverseGrouped } });
  store.close();
  store = await LocalStore.open(file, wasm, protector);
  expect(store.readCrossEngineTransferProfile({ selected })).toEqual(configured);
  expect(store.readCrossEngineTransferProfile({ selected: reverseSelected })).toEqual(reverseGrouped);
  expect(store.readCrossEngineTransferProfile({ selected: legacy })).toEqual(forward);
  expect(crossEngineTransferConfigurationSchema.safeParse(configured).success).toBe(false);
  expect(crossEngineTransferConfigurationSchema.safeParse(reverseGrouped).success).toBe(true);
});

it('拒绝错向连接、凭据、运行回执、错误分组和重复的混合批次目标', () => {
  const initial = readFileSync(file);
  const replacement = backward.tables[2];
  const rules = [{ column: '批次', operator: '=', value: '当期' }];
  for (const configuration of [
    { ...forward, taskId: 'b1c30e4b-b3bd-4aac-90da-bef6532c1872' },
    { ...forward, previewId: 'b1c30e4b-b3bd-4aac-90da-bef6532c1872', confirmed: true },
    { ...forward, source: { ...forward.source, password: '无效资料' } },
    { ...forward, tables: [forward.tables[0], { ...forward.tables[1], target: forward.tables[0].target.toUpperCase(), mode: 'create' }] },
    { ...forward, tables: [{ ...forward.tables[0], filter: { ...forward.tables[0].filter, group: { mode: 'any', children: [0, 0] } } }] },
    { ...forward, tables: [{ ...forward.tables[2], replacement: undefined }] },
    { ...forward, tables: [{ ...forward.tables[2], mode: 'append' }] },
    { ...forward, tables: [{ ...forward.tables[2], replacement: { scope: 'filtered',
      filter: { mode: 'all', rules, group: { mode: 'all', children: [1] } } } }] },
    { ...forward, confirmation: forward.target.database },
    { ...backward, tables: [{ ...replacement, replacement: undefined }] },
    { ...backward, tables: [{ ...replacement, mode: 'append' }] },
    { ...backward, tables: [{ ...replacement, replacement: { scope: 'filtered', filter: { mode: 'all', rules: [] } } }] },
    { ...backward, tables: [{ ...replacement, replacement: { scope: 'filtered',
      filter: { mode: 'all', rules, group: { mode: 'any', children: [0] } } } }] },
    { ...forward, tables: [{ ...forward.tables[0], compareKey: ['reference', 'reference'] }] },
    { ...forward, tables: [{ ...forward.tables[0], compareKey: ['没映射'] }] },
    { ...backward, tables: [{ ...backward.tables[1], compareKey: ['编号'] }] },
    { ...forward, tables: [{ ...forward.tables[2], compareTargetFilter: { mode: 'all', rules } }] },
    { ...backward, tables: [{ ...backward.tables[0], compareTargetFilter: { mode: 'all', rules, group: { mode: 'all', children: [] } } }] },
    { ...forward, tables: [{ ...forward.tables[0], compareTargetFilter: { mode: 'any',
      rules: Array.from({ length: 30 }, (_, i) => ({ column: '范围' + i, operator: '=', value: '汉'.repeat(4096) })) } }] },
  ]) {
    const attempt = { ...add, profile: { ...add.profile, configuration } };
    expect(() => validateCommand('crossEngineTransferProfiles.mutate', attempt)).toThrow();
    expect(() => store.mutateCrossEngineTransferProfiles(attempt)).toThrow();
  }
  expect(() => store.mutateCrossEngineTransferProfiles({ ...add, profile: { ...add.profile,
    configuration: { ...forward, source: forward.target, target: forward.source } } })).toThrow('与方向不符');
  expect(() => validateCommand('crossEngineTransferProfiles.list', { direction: 'all' })).toThrow();
  expect(readFileSync(file)).toEqual(initial);
});
