import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DataTransferProfileFiles } from '../../src/main/dataTransferProfileFiles';
import { writeQueryFileBytes } from '../../src/main/queryFiles';
import { LocalStore } from '../../src/main/storage';
import { bindTransferProfileFile, transferProfileConnectionIds, transferProfileFileSchema,
  type TransferProfileConfiguration, type TransferProfileKind } from '../../src/shared/dataTransferProfileFile';
import { profileFileSlots } from '../../src/shared/profileFile';
import { verifySqliteNetworkImportConfiguration } from '../../src/shared/sqliteNetworkImportProfiles';
import type { SqliteTableImportInspectOutput } from '../../src/shared/sqliteTableImport';
import { sqliteOutboundKeyMatches, sqliteOutboundTransferConfigurationSchema } from '../../src/shared/sqliteOutboundTransferProfiles';

const wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
const protector = { available: () => false, encrypt() { throw Error('方案无需加密'); }, decrypt() { throw Error('方案无需密码'); } };
const postgres = { connectionId: 'pg-origin', database: '业务' }, pgTarget = { connectionId: 'pg-destination', database: '归档' };
const mysql = { connectionId: 'mysql-origin', database: 'business' }, mysqlTarget = { connectionId: 'mysql-destination', database: 'archive' };
const filter = { mode: 'all' as const, rules: [{ column: 'id', operator: '>=' as const, value: '33' }] };
const name = '归档配置';
const sqliteTarget = { connectionId: 'sqlite-destination', database: 'main' as const, table: 'ledger_local' };
const networkMapping = [{ source: 'id', target: 'code', kind: 'integer' }, { source: 'doc', target: 'payload', kind: 'jsonb' }] as const;
const networkKey = { id: 'unique:business_code', name: 'business_code', parts: [{ name: 'code', collation: 'BINARY' as const }] };
const networkConfiguration = {
  source: { ...postgres, table: '"public"."ledger"', filter }, target: sqliteTarget,
  mapping: [...networkMapping], conflict: { mode: 'upsert' as const, key: networkKey },
};
const outbound = {
  source: { connectionId: 'sqlite-origin', database: 'main' as const, table: 'ledger', mode: 'and' as const,
    filters: [{ column: 'id', operator: 'gte' as const, value: { kind: 'integer' as const, value: '9007199254740993' } }] },
  mapping: [{ source: 'id', target: 'account_id' }, { source: 'line', target: 'line_id' }, { source: 'doc', target: 'payload' }],
  conflict: { mode: 'upsert' as const, key: { name: 'business', columns: ['account_id', 'line_id'] } },
};
const cases = [
  { kind: 'sqlite', read: 'readSqliteDataTransferProfile', save: 'mutateSqliteDataTransferProfiles', configuration: {
    targetConnectionId: 'sqlite-destination', copy: { sourceConnectionId: 'sqlite-origin', mode: 'merge', tables: [{
      source: '来源', name: '目标', columns: [{ source: '编号', name: 'id' }], sourceFilter: { mode: 'and', filters: [
        { column: '编号', operator: 'eq', value: { kind: 'integer', value: '9223372036854775807' } },
      ] },
    }] },
  } },
  { kind: 'mysql', read: 'readMysqlDataTransferProfile', save: 'mutateMysqlDataTransferProfiles', configuration: {
    source: mysql, target: mysqlTarget, tables: ['ledger'], tableNames: [{ source: 'ledger', target: 'archived_ledger' }], content: 'append',
  } },
  { kind: 'postgres', read: 'readPostgresDataTransferProfile', save: 'mutatePostgresDataTransferProfiles', configuration: {
    source: { ...postgres, table: '"public"."原表"' }, target: { ...pgTarget, table: '"archive"."旧表"' },
    mode: 'replace', mapping: [{ source: 'id', target: 'id', key: false }], sourceFilter: filter,
    replacement: { scope: 'filtered', filter },
  } },
  { kind: 'postgres_batch', read: 'readPostgresBatchDataTransferProfile', save: 'mutatePostgresBatchDataTransferProfiles', configuration: {
    source: postgres, target: pgTarget, mode: 'create-data', tables: [
      { source: '"public"."原表"', target: '"归档区"."副本"', sourceFilter: filter },
      { source: '"public"."明细"', target: '"归档区"."副本明细"' },
    ],
  } },
  { kind: 'cross_engine', read: 'readCrossEngineTransferProfile', save: 'mutateCrossEngineTransferProfiles', configuration: {
    source: postgres, target: mysqlTarget, tables: [{ source: '"public"."原表"', target: 'ledger', mode: 'merge',
      fields: [{ source: '编号', target: 'id' }, { source: '子编号', target: 'line_id' }], key: { name: 'business_key', columns: ['id'] },
      compareKey: ['id', 'line_id'], filter, compareTargetFilter: { mode: 'any', rules: [{ column: 'batch', operator: '=', value: 'current' }] } }],
  } },
  { kind: 'cross_engine', read: 'readCrossEngineTransferProfile', save: 'mutateCrossEngineTransferProfiles', configuration: {
    direction: 'mysql-to-postgres', source: mysql, target: pgTarget, tables: [{ source: 'ledger', target: '"public"."原表"',
      mode: 'replace', fields: [{ source: 'id', target: 'id' }], compareKey: ['id'], replacement: { scope: 'filtered', filter } }],
  } },
  { kind: 'sqlite_network', read: 'readSqliteNetworkImportProfile', save: 'mutateSqliteNetworkImportProfiles', configuration: networkConfiguration },
  { kind: 'sqlite_network', read: 'readSqliteNetworkImportProfile', save: 'mutateSqliteNetworkImportProfiles', configuration: {
    ...networkConfiguration,
    source: { ...mysql, family: 'mysql', table: 'ledger', filter: { table: 'ledger', filterMode: 'all',
      filters: [...filter.rules, { column: 'state', operator: '=', value: '活动' }, { column: 'state', operator: '=', value: '保留' }],
      group: { mode: 'all', children: [0, { mode: 'any', children: [1, 2] }] },
    } },
  } },
  { kind: 'sqlite_outbound', read: 'readSqliteOutboundTransferProfile', save: 'mutateSqliteOutboundTransferProfiles', configuration: {
    ...outbound, dialect: 'postgresql', target: { ...pgTarget, table: '"archive"."ledger"' },
  } },
  { kind: 'sqlite_outbound', read: 'readSqliteOutboundTransferProfile', save: 'mutateSqliteOutboundTransferProfiles', configuration: {
    ...outbound, dialect: 'mysql', target: { ...mysqlTarget, table: 'ledger' },
  } },
] as const satisfies readonly { kind: TransferProfileKind; read: keyof LocalStore; save: keyof LocalStore; configuration: TransferProfileConfiguration }[];

let root: string, store: LocalStore, path: string, service: DataTransferProfileFiles;
const owner = { document: {}, assertCurrent() {} };
const otherWindow = { document: {}, assertCurrent() {} };
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'tabrelio-transfer-profile-files-'));
  store = await LocalStore.open(join(root, 'settings.sqlite'), wasm, protector);
  path = join(root, '归档.json');
  service = new DataTransferProfileFiles(store);
  for (const side of ['origin', 'destination']) for (const machine of ['', 'new-']) {
    const base = { group: '', color: '', user: 'workspace-db-login-fixture' };
    store.saveConnection({ ...base, id: machine + 'pg-' + side, name: 'PG ' + machine + side, dialect: 'postgresql', host: 'pg.internal.test', port: 5432 });
    store.saveConnection({ ...base, id: machine + 'mysql-' + side, name: 'MySQL ' + machine + side, dialect: 'mysql', host: 'my.internal.test', port: 3306 });
    store.saveConnection({ ...base, id: machine + 'sqlite-' + side, name: 'SQLite ' + machine + side, dialect: 'sqlite', sqlite: {
      filePath: join(root, machine + side + '.sqlite'), readOnly: side === 'origin', busyTimeoutMs: 1000,
    } });
  }
});
afterEach(async () => { store.close(); await rm(root, { recursive: true, force: true }); });

it.each(cases)('迁移 $kind 方案时保留配置并重新绑定连接', async ({ kind, read, save, configuration }) => {
  // 各方案仍通过自己的 LocalStore 校验与持久化路径。
  const [selected] = store[save]({ kind: 'add', profile: { name, configuration } });
  await service.export(owner, { kind, selected }, async () => path, writeQueryFileBytes);
  const bytes = await readFile(path, 'utf8'), file = transferProfileFileSchema.parse(JSON.parse(bytes));
  const [source, target] = transferProfileConnectionIds(configuration);
  expect(file.profile.configuration).toEqual(bindTransferProfileFile(configuration, profileFileSlots));
  for (const value of [source, target, root, 'pg.internal.test', 'my.internal.test', 'workspace-db-login-fixture', selected.revision]) expect(bytes).not.toContain(value);

  const preview = (await service.inspect(owner, kind, async () => path))!;
  const input = { token: preview.token, sourceId: 'new-' + source, targetId: 'new-' + target, name };
  expect(() => service.apply(otherWindow, input)).toThrow('预览已失效');
  expect(() => service.apply(owner, input)).toThrow('同名');
  await writeFile(path, '替换源文件不改变已核对的快照');
  const imported = service.apply(owner, { ...input, name: '导入归档配置' });
  const newProfile = imported.profiles.find(item => item.name === imported.name)!;
  expect(store[read]({ selected: newProfile })).toEqual(bindTransferProfileFile(configuration, [input.sourceId, input.targetId]));
  expect(store[read]({ selected })).toEqual(configuration);
  expect(() => service.apply(owner, input)).toThrow('预览已失效');
});

it('拒绝夹带本机连接 ID、额外凭据及连接改路由后的旧预览', async () => {
  const { configuration } = cases[0];
  const [selected] = store.mutateSqliteDataTransferProfiles({ kind: 'add', profile: { name, configuration } });
  await service.export(owner, { kind: 'sqlite', selected }, async () => path, writeQueryFileBytes);
  const bytes = await readFile(path, 'utf8'), file = JSON.parse(bytes);
  await writeFile(path, JSON.stringify({ ...file, password: '配置文件中的额外字段' }));
  await expect(service.inspect(owner, 'sqlite', async () => path)).rejects.toThrow('有效的 Tabrelio');
  await writeFile(path, JSON.stringify({ ...file, profile: { ...file.profile, configuration } }));
  await expect(service.inspect(owner, 'sqlite', async () => path)).rejects.toThrow('有效的 Tabrelio');
  await writeFile(path, bytes);
  await expect(service.inspect(owner, 'mysql', async () => path)).rejects.toThrow('当前传输入口不匹配');
  const preview = (await service.inspect(owner, 'sqlite', async () => path))!;
  const target = store.connections().find(connection => connection.id === 'new-sqlite-destination')!;
  expect(target.dialect).toBe('sqlite');
  if (target.dialect !== 'sqlite') throw Error('测试目标配置无效');
  store.saveConnection({ ...target, sqlite: { ...target.sqlite, filePath: join(root, 'changed.sqlite') } });
  expect(() => service.apply(owner, { token: preview.token, name: '应当拒绝', sourceId: 'new-sqlite-origin', targetId: target.id })).toThrow('预览已失效');
  expect(store.listSqliteDataTransferProfiles()).toEqual([selected]);
});

it('跨库写入 SQLite 的方案拒绝凭据及变更后的来源路由', () => {
  const [selected] = store.mutateSqliteNetworkImportProfiles({ kind: 'add', profile: { name, configuration: networkConfiguration } });
  const source = store.connections().find(connection => connection.id === postgres.connectionId)!;
  expect(() => store.mutateSqliteNetworkImportProfiles({ kind: 'add', profile: { name: '含凭据',
    configuration: { ...networkConfiguration, source: { ...networkConfiguration.source, password: '仅用于合同测试' } },
  } })).toThrow();
  if (source.dialect === 'sqlite') throw Error('来源应是网络连接');
  store.saveConnection({ ...source, name: '更名' });
  expect(store.readSqliteNetworkImportProfile({ selected })).toEqual(networkConfiguration);
  store.saveConnection({ ...source, host: 'changed.internal.test' });
  expect(() => store.readSqliteNetworkImportProfile({ selected })).toThrow('连接配置已变化');
});

it('重新检查时拒绝同名异排序规则的键、转换类型变化及被重命名的目标字段', () => {
  const snapshot: SqliteTableImportInspectOutput = { inspectionId: 'current', target: sqliteTarget,
    source: { sha256: 'a'.repeat(64), bytes: 60 }, sourceColumns: ['id', 'doc'], transferKinds: ['integer', 'text'],
    sample: [], sampleOmitted: true, records: 1, strict: true, readOnly: false, expiresAt: new Date().toISOString(),
    columns: [
      { name: 'code', declaredType: 'INTEGER', affinity: 'integer', nullable: false, hasDefault: false, generated: false },
      { name: 'payload', declaredType: 'BLOB', affinity: 'blob', nullable: true, hasDefault: false, generated: false },
    ], matchKeys: [networkKey] };
  expect(verifySqliteNetworkImportConfiguration(networkConfiguration, snapshot)).toEqual({ mode: 'upsert', keyId: networkKey.id });
  expect(() => verifySqliteNetworkImportConfiguration(networkConfiguration, { ...snapshot, matchKeys: [
    { ...networkKey, parts: [{ name: 'code', collation: 'NOCASE' }] },
  ] })).toThrow('匹配键已变化');
  expect(() => verifySqliteNetworkImportConfiguration(networkConfiguration, { ...snapshot, transferKinds: ['integer', 'blob-hex'] })).toThrow('类型或目标字段已变化');
  expect(() => verifySqliteNetworkImportConfiguration(networkConfiguration, { ...snapshot, columns: [snapshot.columns[0],
    { ...snapshot.columns[1], name: 'PAYLOAD' },
  ] })).toThrow('类型或目标字段已变化');
});

it('从 SQLite 写出时匹配完整的有序目标键，也拒绝方案中的预览令牌', () => {
  const configuration = { ...outbound, dialect: 'mysql', target: { ...mysqlTarget, table: 'ledger' } };
  expect(sqliteOutboundTransferConfigurationSchema.safeParse(configuration).success).toBe(true);
  expect(sqliteOutboundTransferConfigurationSchema.safeParse({ ...configuration, mapping: outbound.mapping.slice(1) }).success).toBe(false);
  expect(sqliteOutboundTransferConfigurationSchema.safeParse({ ...configuration, previewId: '旧预览' }).success).toBe(false);
  expect(sqliteOutboundKeyMatches({ name: 'business', columns: ['line_id', 'account_id'] }, outbound.conflict.key)).toBe(false);
});
