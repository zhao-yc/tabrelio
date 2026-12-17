import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import type { SqliteConnectionProfile } from '../../src/shared/contracts';
import { sqliteExistingTransferBatchAction, sqliteTableCreateConfirmation, type SqliteTableTransferConfiguration } from '../../src/shared/sqliteTableCreate';
import { validateCommand } from '../../src/shared/validation';

const wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const protector = { available: () => false, encrypt() { throw Error('SQLite 传输方案无需读写凭据'); }, decrypt() { throw Error('SQLite 传输方案无需读写凭据'); } };
let directory: string, configFile: string, store: LocalStore;
let source: SqliteConnectionProfile, target: SqliteConnectionProfile;
const configuration: SqliteTableTransferConfiguration = { targetConnectionId: 'target', copy: { sourceConnectionId: 'source', mode: 'merge', tables: [
  { source: '明细', name: '归档', columns: [{ source: '记录号', name: 'id' }, { source: '状态', name: 'state' }], sourceFilter: { mode: 'or', filters: [
    { column: '记录号', operator: 'eq', value: { kind: 'integer', value: '9223372036854775807' } },
    { column: '状态', operator: 'oneOf', selectedValues: [{ kind: 'text', value: "原文'\0" }, { kind: 'null' }] },
    { column: '状态', operator: 'in', values: [{ kind: 'text', value: '' }], enabled: false },
  ] } },
  { source: '来源父表', name: '父表存档' },
] } };
const add = { kind: 'add' as const, profile: { name: '日终归档', configuration } };

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'tabrelio-sqlite-transfer-profiles-'));
  configFile = join(directory, 'local.sqlite');
  store = await LocalStore.open(configFile, wasm, protector);
  source = { id: 'source', name: '来源', group: '', color: '', dialect: 'sqlite',
    sqlite: { filePath: join(directory, 'source.sqlite'), readOnly: true, busyTimeoutMs: 100 } };
  target = { ...source, id: 'target', name: '目标', sqlite: { ...source.sqlite, filePath: join(directory, 'target.sqlite'), readOnly: false } };
  store.saveConnection(source);
  store.saveConnection(target);
});
afterEach(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });

it('重开本机配置库后保留顺序、映射和原类型条件，连接改名可继续使用', async () => {
  const before = readFileSync(configFile);
  expect(store.listSqliteDataTransferProfiles()).toEqual([]);
  expect(readFileSync(configFile)).toEqual(before);
  const [selected] = store.mutateSqliteDataTransferProfiles(validateCommand('sqliteDataTransferProfiles.mutate', add));
  expect(Object.keys(selected).sort()).toEqual(['name', 'revision']);
  store.saveConnection({ ...source, name: '新来源名' });
  store.close();
  store = await LocalStore.open(configFile, wasm, protector);
  expect(store.listSqliteDataTransferProfiles()).toEqual([selected]);
  expect(store.readSqliteDataTransferProfile(validateCommand('sqliteDataTransferProfiles.read', { selected }))).toEqual(configuration);
  expect(store.listPostgresBatchDataTransferProfiles()).toEqual([]);
});

it.each(['update-existing', 'skip-existing'] as const)('保存并读回单向主键处理方式（%s）', mode => {
  const options = { ...configuration, copy: { ...configuration.copy, mode } };
  const [selected] = store.mutateSqliteDataTransferProfiles(validateCommand('sqliteDataTransferProfiles.mutate',
    { ...add, profile: { ...add.profile, configuration: options } }));
  expect(store.readSqliteDataTransferProfile({ selected })).toEqual(options);
});

it('保存逐表写入方式并按实际含替换的表确定确认文字', () => {
  const [first, second] = configuration.copy.tables;
  const targetFilter = { mode: 'and' as const, filters: [{ column: 'state', operator: 'eq' as const,
    value: { kind: 'text' as const, value: '归档' } }] };
  const copy = { sourceConnectionId: 'source', mode: 'append' as const, tables: [
    { ...first, mode: 'replace' as const, targetFilter },
    { ...second, mode: 'skip-existing' as const },
  ] };
  const options = { ...configuration, copy };
  const mutation = (tables: unknown[]) => ({ ...add, profile: { ...add.profile, configuration: { ...options, copy: { ...copy, tables } } } });
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate', mutation([{ ...copy.tables[0], mode: undefined }, copy.tables[1]]))).toThrow();
  const [saved] = store.mutateSqliteDataTransferProfiles(validateCommand('sqliteDataTransferProfiles.mutate', mutation(copy.tables)));
  expect(store.readSqliteDataTransferProfile({ selected: saved })).toEqual(options);
  const names = copy.tables.map(({ name }) => name);
  expect(sqliteTableCreateConfirmation(names, sqliteExistingTransferBatchAction(copy))).toBe('替换 main');
  const overrides = { ...copy, mode: 'replace' as const, tables: [copy.tables[1], { ...first, mode: 'append' as const }] };
  expect(sqliteTableCreateConfirmation(names, sqliteExistingTransferBatchAction(overrides))).toBe('main');
});

it('同批保存更新已有表、新建空表和建表传数据，校验逐表选项', () => {
  const [parent] = configuration.copy.tables;
  const tables = [parent, { source: '空表来源', name: '空表目标', mode: 'structure' },
    { source: '明细来源', name: '新明细', mode: 'data', sourceFilter: parent.sourceFilter }];
  const mutation = (entries: unknown[]) => ({ ...add, profile: { ...add.profile, configuration: { ...configuration,
    copy: { ...configuration.copy, mode: 'update-existing', includeTriggers: true, tables: entries },
  } } });
  const [saved] = store.mutateSqliteDataTransferProfiles(validateCommand('sqliteDataTransferProfiles.mutate', mutation(tables)));
  expect(store.readSqliteDataTransferProfile({ selected: saved })).toEqual(mutation(tables).profile.configuration);
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate',
    mutation([parent, { ...tables[1], sourceFilter: parent.sourceFilter }, tables[2]]))).toThrow();
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate',
    mutation([parent, tables[1], { ...tables[2], columns: parent.columns }]))).toThrow();
});

it('保存有序唯一键配对，拒绝不适用模式和漏映射的唯一键', () => {
  const [first, second] = configuration.copy.tables;
  const keyed = { ...first, matchKey: { name: '有效记录键', columns: ['state', 'id'] } };
  const build = (mode: string, tables: unknown[]) => ({ ...add, profile: { ...add.profile,
    configuration: { targetConnectionId: 'target', copy: { sourceConnectionId: 'source', mode, tables } } } });
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate', build('append', [keyed, second]))).toThrow();
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate', build('merge', [
    { ...keyed, matchKey: { name: '不完整字段配对', columns: ['unknown'] } }, second,
  ]))).toThrow();
  const input = validateCommand('sqliteDataTransferProfiles.mutate', build('merge', [keyed, second]));
  const [selected] = store.mutateSqliteDataTransferProfiles(input);
  expect(store.readSqliteDataTransferProfile({ selected }).copy.tables[0]).toEqual(keyed);
});

it('替换方案保存目标筛选，拒绝空条件、全部停用及其它传输方式', () => {
  const [first, second] = configuration.copy.tables;
  const targetFilter = { mode: 'and', filters: [{ column: 'state', operator: 'eq', value: { kind: 'text', value: '选中' } }] };
  const build = (mode: string, filter: unknown) => ({ ...add, profile: { ...add.profile,
    configuration: { ...configuration, copy: { sourceConnectionId: 'source', mode, tables: [{ ...first, targetFilter: filter }, second] } } } });
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate', build('append', targetFilter))).toThrow();
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate', build('replace', { ...targetFilter, filters: [] }))).toThrow();
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate', build('replace', { ...targetFilter,
    filters: [{ ...targetFilter.filters[0], enabled: false }],
  }))).toThrow();
  const input = validateCommand('sqliteDataTransferProfiles.mutate', build('replace', targetFilter));
  const [saved] = store.mutateSqliteDataTransferProfiles(input);
  expect(store.readSqliteDataTransferProfile({ selected: saved })).toEqual(build('replace', targetFilter).profile.configuration);
});

it('保存并读回实际外键及异名父表字段配对', () => {
  const [first, second] = configuration.copy.tables;
  const foreignKeyRemaps = [{
    source: { table: '来源父表', pairs: [{ local: '所属号', remote: null }] },
    target: { table: '父表存档', pairs: [{ local: 'parent_id', remote: 'id' }] },
    targetKey: { name: '业务号索引', columns: ['code'] }, sourceFields: ['来源业务号'],
  }];
  const options = { ...configuration, copy: { ...configuration.copy, tables: [{ ...first, foreignKeyRemaps }, second] } };
  const input = validateCommand('sqliteDataTransferProfiles.mutate', { ...add, profile: { ...add.profile, configuration: options } });
  const [saved] = store.mutateSqliteDataTransferProfiles(input);
  expect(store.readSqliteDataTransferProfile({ selected: saved })).toEqual(options);
});

it('更换文件或目标改为只读后拒绝载入，更新方案后过期修订无法更改或删除', () => {
  const [selected] = store.mutateSqliteDataTransferProfiles(add);
  store.saveConnection({ ...target, sqlite: { ...target.sqlite, filePath: join(directory, 'another.sqlite') } });
  expect(() => store.readSqliteDataTransferProfile({ selected })).toThrow('连接配置已变化');
  store.saveConnection({ ...target, sqlite: { ...target.sqlite, readOnly: true } });
  expect(() => store.readSqliteDataTransferProfile({ selected })).toThrow('只读连接');
  expect(() => store.mutateSqliteDataTransferProfiles(add)).toThrow('同名');
  store.saveConnection({ ...target, sqlite: { ...target.sqlite, filePath: join(directory, 'another.sqlite') } });
  const replacement: SqliteTableTransferConfiguration = { ...configuration, copy: { ...configuration.copy, mode: 'structure', includeTriggers: true,
    tables: [{ source: '明细', name: '新副本' }, { source: '来源父表', name: '新父表' }] } };
  const update = { kind: 'update', selected, profile: { name: '补建结构', configuration: replacement } };
  const [fresh] = store.mutateSqliteDataTransferProfiles(update);
  expect(store.readSqliteDataTransferProfile({ selected: fresh })).toEqual(replacement);
  expect(() => store.mutateSqliteDataTransferProfiles(update)).toThrow('方案已变化');
  expect(() => store.mutateSqliteDataTransferProfiles({ kind: 'delete', selected })).toThrow('方案已变化');
  expect(store.mutateSqliteDataTransferProfiles({ kind: 'delete', selected: fresh })).toEqual([]);
});

it('同文件传输方案可保存并读回，改为只读后拒绝加载', () => {
  const local = { ...configuration, copy: { ...configuration.copy, sourceConnectionId: target.id } };
  const input = validateCommand('sqliteDataTransferProfiles.mutate', { ...add, profile: { ...add.profile, configuration: local } });
  const [saved] = store.mutateSqliteDataTransferProfiles(input);
  expect(store.readSqliteDataTransferProfile({ selected: saved })).toEqual(local);
  store.saveConnection({ ...target, sqlite: { ...target.sqlite, readOnly: true } });
  expect(() => store.readSqliteDataTransferProfile({ selected: saved })).toThrow('只读连接');
});

it('两端使用不同连接指向同一文件时拒绝保存方案', () => {
  store.saveConnection({ ...source, sqlite: { ...source.sqlite, filePath: target.sqlite.filePath } });
  const input = validateCommand('sqliteDataTransferProfiles.mutate', add);
  expect(() => store.mutateSqliteDataTransferProfiles(input)).toThrow('同一连接');
  expect(store.listSqliteDataTransferProfiles()).toEqual([]);
});

it('IPC 和存储拒绝文件路径、任务确认、同文件表冲突或仅结构的无效筛选', () => {
  const before = readFileSync(configFile);
  const [first, second] = configuration.copy.tables;
  for (const invalid of [
    { ...configuration, sqlite: { filePath: source.sqlite.filePath } },
    { ...configuration, taskId: '运行编号', previewId: '旧能力', confirmation: 'main' },
    { ...configuration, copy: { ...configuration.copy, sourceConnectionId: target.id, tables: [{ ...first, name: second.source }, second] } },
    { ...configuration, copy: { ...configuration.copy, mode: 'structure' } },
    { ...configuration, copy: { ...configuration.copy, includeTriggers: true } },
  ]) {
    const input = { ...add, profile: { ...add.profile, configuration: invalid } };
    expect(() => validateCommand('sqliteDataTransferProfiles.mutate', input)).toThrow();
    expect(() => store.mutateSqliteDataTransferProfiles(input)).toThrow();
  }
  expect(readFileSync(configFile)).toEqual(before);
});

it('保存仅迁移视图的方案，拦截表和视图的同名占用', () => {
  const options = { ...configuration, copy: { ...configuration.copy, tables: [], views: [{ source: '统计', name: '统计档案' }] } };
  const input = validateCommand('sqliteDataTransferProfiles.mutate', { ...add, profile: { ...add.profile, configuration: options } });
  const [selected] = store.mutateSqliteDataTransferProfiles(input);
  expect(store.readSqliteDataTransferProfile({ selected })).toEqual(options);
  const conflict = { ...options, copy: { ...options.copy, tables: [{ source: '原表', name: '统计档案' }] } };
  expect(() => validateCommand('sqliteDataTransferProfiles.mutate', { ...add, profile: { ...add.profile, configuration: conflict } })).toThrow();
});
