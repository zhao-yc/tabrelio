import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { TestInfo } from '@playwright/test';
import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as structure, type PostgresStructureBatchPreviewInput } from '../../src/shared/postgresStructureCompare';
import { postgresTableTransferZh as transfer } from '../../src/shared/postgresTableTransfer';
import { postgresIdentifier } from '../../src/shared/postgresSql';
import { postgresStructureBatchProfilesZh as profileText, postgresStructureBatchZh as compare } from '../../src/renderer/locales/postgresStructureBatch.zh-CN';
import { postgresTableTransferBatchZh as create } from '../../src/renderer/locales/postgresTableTransferBatch.zh-CN';
import { postgresViewCompareZh as viewText } from '../../src/renderer/locales/postgresViewCompare.zh-CN';
import { dataCompareBatchZh as dataText } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveStructureScript, selectScriptPath } from './structure-script-fixture';
import { saveStructureBatchReport } from './structure-report-fixture';

test.skip(process.env.DBARK_POSTGRES_STRUCTURE_COMPARE_NATIVE !== '1', '仅运行隔离 PostgreSQL 缺表批量补建');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

function creationFixture(info: TestInfo) {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', destination = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT), targetPort = Number(process.env.DBARK_POSTGRES_TARGET_PORT ?? port);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) || info.retry || info.config.workers !== 1 ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || (destination !== database + '_target' && (targetPort === port || destination !== database)) ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || [port, targetPort].some(value => !Number.isInteger(value) || value <= 1024 || value > 65535) ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要本轮独占源码和 PostgreSQL 回环连接');
  const { page } = ownedDesktopResources(info);
  const options = { host: '127.0.0.1', user, password, connectionTimeoutMillis: 2000 };
  const left = new Client({ ...options, port, database });
  const right = new Client({ ...options, port: targetPort, database: destination });
  return { page, left, right, database, destination, port, targetPort, user, password };
}

test('另存结构同步 SQL，取消保留原文件，可在核对目标库后执行', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const wrong = new Client({ host: '127.0.0.1', port: targetPort, user, password, database: 'postgres', connectionTimeoutMillis: 2000 });
  const table = '"public"."另存结构"';
  const filename = '结构变更.sql';
  try {
    await left.connect(); await right.connect(); await wrong.connect();
    await left.query(`CREATE TABLE ${table}(id integer PRIMARY KEY, "数量" integer NOT NULL DEFAULT 9)`);
    await right.query(`CREATE TABLE ${table}(id integer PRIMARY KEY); INSERT INTO ${table} VALUES (1)`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('脚本来源', database, port), profile('脚本目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('同步窗口归属已变化'); })).click();
    const modal = page.getByRole('dialog', { name: structure.title, exact: true });
    for (const [side, connection, db] of [[structure.source, '脚本来源', database], [structure.target, '脚本目标', destination]]) {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(table);
    }
    await modal.getByRole('button', { name: structure.run, exact: true }).click();
    await modal.getByRole('checkbox', { name: '字段定义 数量', exact: true }).check();
    await modal.getByRole('button', { name: structure.preview, exact: true }).click();
    const group = modal.getByRole('group', { name: structure.statements, exact: true });
    const save = group.getByRole('button', { name: structure.exportSql, exact: true });
    const sql = await group.locator('pre').innerText();
    const old = '保留既有文件';
    const filePath = await selectScriptPath(info, filename, true);
    await writeFile(filePath, old, 'utf8');
    await save.click();
    await expect(save).toBeEnabled();
    expect(await readFile(filePath, 'utf8')).toBe(old);
    await save.click();
    await expect(group.getByRole('status')).toHaveText(structure.exportedSql(filename));
    const script = await readFile(filePath, 'utf8');
    expect(script).toContain(sql);
    expect(script.endsWith('COMMIT;\n')).toBe(true);
    expect((await right.query(`SELECT * FROM ${table}`)).rows).toEqual([{ id: 1 }]);
    await expect(wrong.query(script)).rejects.toThrow('目标数据库与结构同步预览不一致');
    await wrong.query('ROLLBACK');
    await right.query(script);
    expect((await right.query(`SELECT * FROM ${table}`)).rows).toEqual([{ id: 1, 数量: 9 }]);
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end(), wrong.end()]); }
});

test('已有表同步枚举字段、检查约束和部分索引，核对已绑定类型及预览漂移', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const table = '"public"."枚举结构"', stage = '"public"."结构阶段"', status = '"public"."结构状态"';
  const modal = page.getByRole('dialog', { name: structure.title, exact: true });
  const compare = modal.getByRole('button', { name: structure.run, exact: true });
  const preview = modal.getByRole('button', { name: structure.preview, exact: true });
  const plan = modal.getByRole('group', { name: structure.statements, exact: true });
  const alert = modal.getByRole('alert');
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TYPE ${stage} AS ENUM ('待审','已完成');
      COMMENT ON TYPE ${stage} IS '阶段说明';
      CREATE TYPE ${status} AS ENUM ('旧','新');
      CREATE FUNCTION public.enum_structure_default() RETURNS ${stage} LANGUAGE sql IMMUTABLE AS 'SELECT ''待审''::${stage}';
      CREATE TABLE ${table}(id integer PRIMARY KEY, status ${status} DEFAULT '新',
        stage ${stage} NOT NULL DEFAULT '待审', trail ${stage}[] DEFAULT '[0:1]={已完成,NULL}',
        external_default ${stage} DEFAULT public.enum_structure_default(),
        CONSTRAINT stage_check CHECK (stage < '已完成'::${stage}),
        CONSTRAINT external_check CHECK (stage <> public.enum_structure_default()));
      CREATE INDEX trail_filter ON ${table}(id) WHERE trail @> ARRAY['已完成'::${stage}];
      CREATE INDEX status_sort ON ${table}(status);
      COMMENT ON COLUMN ${table}.stage IS '评审字段';`);
    await right.query(`CREATE TYPE ${stage} AS ENUM ('已完成','待审');
      CREATE TYPE ${status} AS ENUM ('旧','新');
      CREATE TABLE ${table}(id integer PRIMARY KEY, status ${status} DEFAULT '旧');
      INSERT INTO ${table}(id) VALUES (1);`);
    const typeOid = async () => (await right.query('SELECT $1::regtype::oid::text AS oid', [status])).rows[0].oid;
    const originalOid = await typeOid();
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('枚举来源', database, port), profile('枚举目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('同步窗口归属已变化'); })).click();
    for (const [side, connection, db] of [[structure.source, '枚举来源', database], [structure.target, '枚举目标', destination]]) {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(table);
    }
    const select = async () => {
      await compare.click();
      for (const name of ['字段定义 stage', '字段定义 trail', '默认值 status', '约束 stage_check', '索引 trail_filter'])
        await modal.getByRole('checkbox', { name, exact: true }).check();
      for (const object of ['external_default', 'external_check']) {
        await expect(modal.getByRole('row').filter({ has: page.getByRole('cell', { name: object, exact: true }) }))
          .toContainText('依赖目标库尚未核对');
      }
    };
    await compare.click();
    await modal.getByRole('checkbox', { name: '约束 stage_check', exact: true }).check();
    await preview.click();
    await expect(alert).toContainText('请一并同步约束引用字段 stage');
    await select();
    await preview.click();
    await expect(alert).toContainText('目标枚举类型或成员顺序不兼容');
    await right.query(`DROP TYPE ${stage}`);
    const prepare = async () => {
      await preview.click();
      const sql = await plan.locator('pre').innerText();
      expect(sql.match(/CREATE TYPE/g)).toHaveLength(1);
      expect(sql.indexOf('CREATE TYPE ' + stage)).toBeLessThan(sql.indexOf('ADD COLUMN "stage"'));
      expect(sql).toContain('COMMENT ON TYPE ' + stage);
      expect(sql.indexOf('ADD COLUMN "stage"')).toBeLessThan(sql.indexOf('ADD CONSTRAINT "stage_check"'));
      expect(sql.indexOf('ADD COLUMN "trail"')).toBeLessThan(sql.indexOf('CREATE INDEX "trail_filter"'));
      await plan.getByLabel(structure.confirmation, { exact: true }).fill(destination + '.' + table);
    };
    const apply = modal.getByRole('button', { name: structure.apply, exact: true });
    await prepare();
    await left.query(`ALTER TYPE ${stage} ADD VALUE '退回' BEFORE '已完成'`);
    await apply.click();
    await expect(alert).toContainText(structure.stale);
    expect((await right.query('SELECT to_regtype($1) AS created', [stage])).rows).toEqual([{ created: null }]);
    expect((await right.query(`SELECT * FROM ${table}`)).rows).toEqual([{ id: 1, status: '旧' }]);
    await select();
    await prepare();
    await apply.click();
    await expect(modal.getByRole('status')).toContainText('已同步并核对 5 项结构差异');
    expect(await typeOid()).toBe(originalOid);
    expect((await right.query(`SELECT id,status::text,stage::text,array_dims(trail) AS dims,
      trail[0]::text AS first,trail[1]::text AS second FROM ${table}`)).rows)
      .toEqual([{ id: 1, status: '旧', stage: '待审', dims: '[0:1]', first: '已完成', second: null }]);
    expect((await right.query(`INSERT INTO ${table}(id) VALUES (2) RETURNING status::text,stage::text`)).rows)
      .toEqual([{ status: '新', stage: '待审' }]);
    await expect(right.query(`INSERT INTO ${table}(id,stage) VALUES (3,'已完成')`))
      .rejects.toMatchObject({ code: '23514', constraint: 'stage_check' });
    expect((await right.query(`SELECT indisvalid AS valid, pg_get_expr(indpred, indrelid) AS predicate
      FROM pg_index WHERE indexrelid='public.trail_filter'::regclass`)).rows)
      .toEqual([{ valid: true, predicate: expect.stringContaining('已完成') }]);
    expect((await right.query(`SELECT enum_range(NULL::${stage})::text AS members, obj_description($1::regtype,'pg_type') AS note,
      col_description($2::regclass,3) AS field_note`, [stage, table])).rows)
      .toEqual([{ members: '{待审,退回,已完成}', note: '阶段说明', field_note: '评审字段' }]);
    await right.query(`ALTER TYPE ${status} ADD VALUE '中' BEFORE '新'`);
    await compare.click();
    await modal.getByRole('checkbox', { name: '索引 status_sort', exact: true }).check();
    await preview.click();
    await expect(alert).toContainText('请一并同步索引引用字段 status');
    expect((await right.query("SELECT to_regclass('public.status_sort') AS created")).rows).toEqual([{ created: null }]);
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('结构同步补建独占 serial 并为已有整数列绑定自增默认值', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const source = '"来源 区"."自增账目"', table = '"public"."既有账目"';
  const modal = page.getByRole('dialog', { name: structure.title, exact: true });
  const action = (name: string) => modal.getByRole('button', { name, exact: true });
  const select = (name: string) => modal.getByRole('checkbox', { name, exact: true });
  const preview = modal.getByRole('group', { name: structure.statements, exact: true });
  const alert = modal.getByRole('alert');
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE SCHEMA "来源 区";
      CREATE SEQUENCE "来源 区".shared_counter;
      CREATE TABLE ${source}(id int PRIMARY KEY, number bigserial UNIQUE, ticket smallserial, narrow smallserial,
        external bigint DEFAULT nextval('"来源 区".shared_counter'), shared serial);
      ALTER TABLE ${source} ADD COLUMN another int DEFAULT nextval('"来源 区"."自增账目_shared_seq"');
      ALTER SEQUENCE "来源 区"."自增账目_number_seq" START WITH 9007199254740993 INCREMENT BY 7 CACHE 2;
      ALTER SEQUENCE "来源 区"."自增账目_ticket_seq" MINVALUE -100 MAXVALUE 1 START WITH -1 INCREMENT BY -2 RESTART WITH -1;
      ALTER SEQUENCE "来源 区"."自增账目_narrow_seq" MINVALUE 0 MAXVALUE 1 CYCLE;`);
    await right.query(`CREATE TABLE ${table}(id int PRIMARY KEY, number bigint DEFAULT 17 UNIQUE);
      INSERT INTO ${table} VALUES (1,9007199254740995),(2,NULL);`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('序列来源', database, port), profile('序列目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('同步窗口归属已变化'); })).click();
    for (const [side, connection, db, relation] of [[structure.source, '序列来源', database, source], [structure.target, '序列目标', destination, table]]) {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(relation);
    }
    await action(structure.run).click();
    for (const field of ['external', 'shared', 'another']) {
      await expect(modal.getByRole('row').filter({ has: page.getByRole('cell', { name: field, exact: true }) }))
        .toContainText('源字段依赖独立序列');
    }
    await select('字段定义 narrow').check();
    await action(structure.preview).click();
    await expect(alert).toContainText('自增序列可分配的编号不足');
    const bind = async () => {
      await select('字段定义 ticket').check();
      await select('默认值 number').check();
    };
    const prepare = async (initial: string) => {
      await action(structure.preview).click();
      await expect(preview.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      const sql = await preview.locator('pre').innerText();
      expect(sql.match(/CREATE SEQUENCE/g)).toHaveLength(2);
      expect(sql.indexOf('CREATE SEQUENCE')).toBeLessThan(sql.indexOf('ADD COLUMN "ticket"'));
      expect(sql).toContain('OWNED BY ' + table + '."ticket"');
      expect(sql).toContain('RESTART WITH ' + initial);
      await preview.getByLabel(structure.confirmation, { exact: true }).fill(destination + '.' + table);
    };
    await select('字段定义 narrow').uncheck();
    await bind();
    await prepare('9007199254741000');
    await right.query(`INSERT INTO ${table} VALUES (3,9007199254741002)`);
    await action(structure.apply).click();
    await expect(alert).toContainText(structure.stale);
    expect((await right.query("SELECT pg_get_serial_sequence($1,'number') AS sequence", [table])).rows).toEqual([{ sequence: null }]);

    await action(structure.run).click();
    await bind();
    await prepare('9007199254741007');
    await action(structure.apply).click();
    await expect(modal.getByRole('status')).toContainText('已同步并核对 2 项结构差异');
    const rows = (await right.query(`SELECT id,number::text,ticket FROM ${table} ORDER BY id`)).rows;
    expect(rows.map(({ id, number }) => ({ id, number })))
      .toEqual([{ id: 1, number: '9007199254740995' }, { id: 2, number: null }, { id: 3, number: '9007199254741002' }]);
    expect(rows.map(row => row.ticket).sort((a, b) => a - b)).toEqual([-5, -3, -1]);
    expect((await right.query(`INSERT INTO ${table}(id) VALUES (4) RETURNING number::text,ticket`)).rows)
      .toEqual([{ number: '9007199254741007', ticket: -7 }]);
    expect((await right.query(`SELECT s.seqstart::text AS start, s.seqincrement::text AS step, s.seqcache::text AS cache
      FROM pg_sequence s WHERE s.seqrelid=pg_get_serial_sequence($1,'number')::regclass`, [table])).rows)
      .toEqual([{ start: '9007199254740993', step: '7', cache: '2' }]);
    await action(structure.run).click();
    await expect(modal.getByRole('row').filter({ has: page.getByRole('cell', { name: 'narrow', exact: true }) })).toBeVisible();
    await expect(select('默认值 number')).toHaveCount(0);
    await expect(select('字段定义 ticket')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
    await action(structure.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('原位同步自增序列的参数和日志属性，保留编号、权限和字段绑定', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const table = '"public"."序列维护"', narrow = '"public"."序列窄范围"';
  const sequence = '"public"."目标自增编号"', template = '"public"."来源自增编号"';
  const first = '9007199254740993';
  const modal = page.getByRole('dialog', { name: structure.title, exact: true });
  const action = (name: string) => modal.getByRole('button', { name, exact: true });
  const select = (name: string) => modal.getByRole('checkbox', { name, exact: true });
  const review = modal.getByRole('group', { name: structure.statements, exact: true });
  const alert = modal.getByRole('alert');
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE UNLOGGED SEQUENCE ${template} AS bigint START WITH 101 INCREMENT BY 3 CACHE 2 CYCLE;
      CREATE TABLE ${table}(number bigint DEFAULT nextval('${template}'), reserved serial, CONSTRAINT 序列主键 PRIMARY KEY(number));
      ALTER SEQUENCE ${template} OWNED BY ${table}.number;
      ALTER SEQUENCE public."序列维护_reserved_seq" START WITH 100 INCREMENT BY 5;
      CREATE TABLE ${narrow}(number bigserial PRIMARY KEY, reserved serial);
      ALTER SEQUENCE public."序列窄范围_number_seq" MAXVALUE 100;`);
    await right.query(`CREATE SEQUENCE ${sequence} AS bigint START WITH ${first} INCREMENT BY 2;
      CREATE TABLE ${table}(number bigint DEFAULT nextval('${sequence}'), reserved serial, CONSTRAINT 序列主键 PRIMARY KEY(number));
      ALTER SEQUENCE ${sequence} OWNED BY ${table}.number;
      GRANT USAGE,SELECT ON SEQUENCE ${sequence} TO PUBLIC;
      ALTER SEQUENCE public."序列维护_reserved_seq" RESTART WITH 41;
      INSERT INTO ${table}(reserved) VALUES (10);
      INSERT INTO ${table} VALUES (9007199254740996,11);`);
    const readAllocation = async () => (await right.query(`SELECT last_value::text AS value,is_called AS called FROM ${sequence}`)).rows[0];
    const readBinding = async () => (await right.query(`
      SELECT c.oid::text, c.relowner::text AS owner, c.relacl::text AS acl, c.relpersistence AS persistence,
        pg_get_serial_sequence($1::text,'number') AS bound, pg_get_expr(d.adbin,d.adrelid) AS expression,
        q.seqincrement::text AS step, q.seqstart::text AS start, q.seqcache::text AS cache, q.seqcycle AS cycle
      FROM pg_class c JOIN pg_sequence q ON q.seqrelid=c.oid
      JOIN pg_attribute a ON a.attrelid=$1::text::regclass AND a.attname='number'
      JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE c.oid=$2::regclass`, [table, sequence])).rows[0];
    const before = await readBinding();
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('参数来源', database, port), profile('参数目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('同步窗口归属已变化'); })).click();
    for (const [side, connection, db, relation] of [[structure.source, '参数来源', database, narrow], [structure.target, '参数目标', destination, table]]) {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(relation);
    }
    await action(structure.run).click();
    await select('默认值 number').check();
    await action(structure.preview).click();
    await expect(alert).toContainText('目标当前编号超出来源序列范围');
    await modal.getByLabel(structure.source + endpoint.table, { exact: true }).selectOption(table);
    await action(structure.run).click();
    await select('默认值 number').check();
    await select('默认值 reserved').check();
    await action(structure.preview).click();
    await expect(alert).toContainText('变更后的下一自增编号已被目标记录使用');
    expect(await readBinding()).toEqual(before);
    expect(await readAllocation()).toEqual({ value: first, called: true });
    await right.query(`DELETE FROM ${table} WHERE number=9007199254740996`);
    await action(structure.preview).click();
    await expect(review.or(alert).first()).toBeVisible();
    expect(await alert.allTextContents()).toEqual([]);
    const sql = await review.locator('pre').innerText();
    expect(sql).toContain('ALTER SEQUENCE ' + sequence + ' START WITH 101 INCREMENT BY 3');
    expect(sql).toContain('ALTER SEQUENCE ' + sequence + ' SET UNLOGGED');
    expect(sql).not.toMatch(/RESTART|CREATE SEQUENCE|DROP SEQUENCE|SET DEFAULT/i);
    await review.getByLabel(structure.confirmation, { exact: true }).fill(destination + '.' + table);
    expect((await right.query(`INSERT INTO ${table}(reserved) VALUES (12) RETURNING number::text`)).rows)
      .toEqual([{ number: '9007199254740995' }]);
    await action(structure.apply).click();
    await expect(modal.getByRole('status').or(alert).first()).toBeVisible();
    expect(await alert.allTextContents()).toEqual([]);
    await expect(modal.getByRole('status')).toContainText('已同步并核对 2 项结构差异');
    expect(await readBinding()).toEqual({ ...before, persistence: 'u', start: '101', step: '3', cache: '2', cycle: true });
    expect(await readAllocation()).toEqual({ value: '9007199254740995', called: true });
    const allocation = await right.query(`SELECT last_value::text AS value,is_called AS called FROM public."序列维护_reserved_seq"`);
    expect(allocation.rows).toEqual([{ value: '41', called: false }]);
    expect((await right.query(`SELECT number::text,reserved FROM ${table} ORDER BY number`)).rows)
      .toEqual([{ number: first, reserved: 10 }, { number: '9007199254740995', reserved: 12 }]);
    expect((await right.query(`INSERT INTO ${table} DEFAULT VALUES RETURNING number::text,reserved`)).rows)
      .toEqual([{ number: '9007199254740998', reserved: 41 }]);
    await action(structure.run).click();
    await expect(modal.getByText(structure.noDiff, { exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
    await action(structure.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('传统自增和标识列双向转换，检查原序列的分配与依赖', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const table = '"public"."编号转换"', identity = '"public"."标识模板"', serial = '"public"."自增模板"', plain = '"public"."普通模板"';
  const oldSequence = '"public"."手动保留序列"', first = '9007199254740993';
  const modal = page.getByRole('dialog', { name: structure.title, exact: true });
  const action = (name: string) => modal.getByRole('button', { name, exact: true });
  const select = (name: string) => modal.getByRole('checkbox', { name, exact: true });
  const review = modal.getByRole('group', { name: structure.statements, exact: true });
  const alert = modal.getByRole('alert');
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${identity}(number bigint GENERATED ALWAYS AS IDENTITY (START WITH ${first} INCREMENT BY 5), note text);
      CREATE TABLE ${serial}(number bigserial, note text);
      ALTER SEQUENCE public."自增模板_number_seq" START WITH ${first} INCREMENT BY 7;
      CREATE TABLE ${plain}(number bigint NOT NULL DEFAULT 77, note text);`);
    await right.query(`CREATE SEQUENCE ${oldSequence} AS bigint START WITH ${first} INCREMENT BY 2 CACHE 3;
      CREATE TABLE ${table}(number bigint NOT NULL DEFAULT nextval('${oldSequence}'), note text);
      ALTER SEQUENCE ${oldSequence} OWNED BY ${table}.number;
      GRANT USAGE ON SEQUENCE ${oldSequence} TO PUBLIC;
      INSERT INTO ${table}(note) VALUES ('原号');`);
    const binding = async () => (await right.query(`
      SELECT a.attidentity AS mode, pg_get_serial_sequence($1::text,'number') AS name,
        pg_get_serial_sequence($1::text,'number')::regclass::oid::text AS oid
      FROM pg_attribute a WHERE a.attrelid=$1::text::regclass AND a.attname='number'`, [table])).rows[0];
    const original = await binding();
    const oldAcl = (await right.query('SELECT relacl::text AS acl FROM pg_class WHERE oid=$1::regclass', [oldSequence])).rows[0].acl;
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('转换来源', database, port), profile('转换目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('同步窗口归属已变化'); })).click();
    for (const [side, connection, db, relation] of [[structure.source, '转换来源', database, identity], [structure.target, '转换目标', destination, table]]) {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(relation);
    }
    const read = () => action(structure.run).click();
    const preview = async () => {
      await action(structure.preview).click();
      await expect(review.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      const sql = await review.locator('pre').innerText();
      await review.getByLabel(structure.confirmation, { exact: true }).fill(destination + '.' + table);
      return sql;
    };
    const apply = async (items: number) => {
      await action(structure.apply).click();
      const status = modal.getByRole('status');
      await expect(status.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toContainText(`已同步并核对 ${items} 项结构差异`);
    };
    const selectBoth = async () => {
      await select('标识列 number').check();
      await select('默认值 number').check();
    };
    await read();
    await select('默认值 number').check();
    await action(structure.preview).click();
    await expect(alert).toContainText('请同时选择启用标识属性');
    await select('标识列 number').check();
    expect(await preview()).toContain('RESTART WITH 9007199254740998');
    for (let i = 0; i < 3; i++) await right.query('SELECT nextval($1::regclass)', [oldSequence]);
    await action(structure.apply).click();
    await expect(alert).toContainText(structure.stale);
    expect(await binding()).toEqual(original);
    await read();
    await selectBoth();
    const toIdentity = await preview();
    expect(toIdentity).toContain('ALTER SEQUENCE ' + oldSequence + ' OWNED BY NONE');
    expect(toIdentity).toContain('RESTART WITH 9007199254741008');
    await apply(2);
    const middle = await binding();
    expect(middle.mode).toBe('a');
    expect(middle.oid).not.toBe(original.oid);
    expect((await right.query('SELECT relacl::text AS acl FROM pg_class WHERE oid=$1::oid', [original.oid])).rows)
      .toEqual([{ acl: oldAcl }]);
    const ownedName = '"public"."' + (middle.name as string).split('.').at(-1)!.replaceAll('"', '') + '"';
    await right.query(`COMMENT ON SEQUENCE ${ownedName} IS '转换保留备注';`);
    expect((await right.query(`INSERT INTO ${table}(note) VALUES ('标识号') RETURNING number::text`)).rows)
      .toEqual([{ number: '9007199254741008' }]);
    await right.query(`CREATE TABLE public."外部编号" (n bigint DEFAULT nextval('${ownedName}'::regclass))`);
    const reference = await right.query(`SELECT count(*)::int AS n FROM pg_depend
      WHERE refclassid='pg_class'::regclass AND refobjid=$1::oid AND classid='pg_attrdef'::regclass`, [middle.oid]);
    expect(reference.rows).toEqual([{ n: 1 }]);
    await modal.getByLabel(structure.source + endpoint.table, { exact: true }).selectOption(serial);
    await read();
    await selectBoth();
    await action(structure.preview).click();
    await expect(alert).toContainText('原标识序列仍被其它对象引用');
    await right.query('DROP TABLE public."外部编号"');
    const toSerial = await preview();
    expect(toSerial.indexOf('DROP IDENTITY')).toBeLessThan(toSerial.indexOf('CREATE SEQUENCE ' + ownedName));
    expect(toSerial).toContain('RESTART WITH 9007199254741014');
    await apply(2);
    const converted = await binding();
    expect(converted).toMatchObject({ mode: '', name: middle.name });
    expect(converted.oid).not.toBe(middle.oid);
    expect((await right.query("SELECT obj_description($1::oid,'pg_class') AS note FROM pg_class WHERE oid=$1::oid", [converted.oid])).rows)
      .toEqual([{ note: '转换保留备注' }]);
    expect((await right.query(`INSERT INTO ${table}(note) VALUES ('传统号') RETURNING number::text`)).rows)
      .toEqual([{ number: '9007199254741014' }]);
    await modal.getByLabel(structure.source + endpoint.table, { exact: true }).selectOption(plain);
    await read();
    await select('默认值 number').check();
    expect(await preview()).toContain('OWNED BY NONE');
    await apply(1);
    expect(await binding()).toEqual({ mode: '', name: null, oid: null });
    expect((await right.query(`INSERT INTO ${table}(note) VALUES ('普通号') RETURNING number::text`)).rows)
      .toEqual([{ number: '77' }]);
    expect((await right.query(`SELECT number::text,note FROM ${table} WHERE note<>'普通号' ORDER BY number`)).rows)
      .toEqual([{ number: first, note: '原号' }, { number: '9007199254741008', note: '标识号' },
        { number: '9007199254741014', note: '传统号' }]);
    expect(pageErrors).toEqual([]);
    await action(structure.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('从多表比较批量补建，既有父表和同批父表按各自配对绑定', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const catalogue = '"public"."原目录"', pairedCatalogue = '"部署 区"."异名目录"';
  const order = '"public"."批建订单"', detail = '"public"."批建明细"';
  const orderCopy = '"部署 区"."订单归档"', detailCopy = '"部署 区"."批建明细"';
  const readMissing = async () => (await right.query('SELECT to_regclass($1) IS NULL AS orders, to_regclass($2) IS NULL AS details',
    [orderCopy, detailCopy])).rows[0];
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${catalogue}(id int PRIMARY KEY);
      INSERT INTO ${catalogue} VALUES (1),(2);
      CREATE TABLE ${order}(id int PRIMARY KEY, reference int CONSTRAINT "部署目录引用" REFERENCES ${catalogue}(id));
      INSERT INTO ${order} VALUES (10,1),(20,2);
      CREATE TABLE ${detail}(id int PRIMARY KEY, order_id int CONSTRAINT "部署订单引用" REFERENCES ${order}(id), note text);
      INSERT INTO ${detail} VALUES (100,10,'保留'),(200,20,'排除');`);
    await right.query(`CREATE SCHEMA "部署 区"; CREATE TABLE ${catalogue}(id int PRIMARY KEY);
      INSERT INTO ${catalogue} VALUES (1),(2);
      CREATE TABLE ${pairedCatalogue}(id int PRIMARY KEY); INSERT INTO ${pairedCatalogue} VALUES (1);`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('补建来源', database, port), profile('补建目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('补建窗口归属已变化'); })).click();
    await page.getByRole('dialog', { name: structure.title, exact: true }).getByRole('button', { name: compare.open, exact: true }).click();
    const comparison = page.getByRole('dialog', { name: compare.title, exact: true });
    for (const [side, connection, db] of [[compare.source, '补建来源', database], [compare.target, '补建目标', destination]]) {
      await comparison.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await comparison.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await comparison.getByRole('button', { name: compare.load, exact: true }).click();
    await comparison.getByLabel(compare.sourceTable, { exact: true }).selectOption(catalogue);
    await comparison.getByLabel(compare.targetTable, { exact: true }).selectOption(pairedCatalogue);
    await comparison.getByRole('button', { name: compare.add, exact: true }).click();
    await comparison.getByLabel(compare.filter, { exact: true }).fill('批建');
    await comparison.getByText(compare.sourceOnly(2), { exact: true }).click();
    await comparison.getByRole('button', { name: compare.createMissingBatch, exact: true }).click();
    const batch = page.getByRole('dialog', { name: create.createFromComparison, exact: true });
    const mode = batch.getByLabel(create.mode, { exact: true });
    await expect(mode).toHaveValue('create-structure');
    await expect(mode.locator('option')).toHaveCount(2);
    await batch.getByRole('button', { name: create.load, exact: true }).click();
    await expect(batch.getByLabel(create.tables, { exact: true }).locator('option')).toHaveCount(2);
    await batch.getByRole('button', { name: create.addMatches, exact: true }).click();
    for (const table of [order, detail]) await batch.getByLabel(create.schemaFor(table), { exact: true }).selectOption('部署 区');
    await batch.getByLabel(create.nameFor(order), { exact: true }).fill('订单归档');
    await mode.selectOption('create-data');
    const review = batch.getByRole('group', { name: create.preview, exact: true });
    const alert = batch.getByRole('alert');
    const apply = review.getByRole('button', { name: create.apply, exact: true });
    const plan = async (rows: number) => {
      await batch.getByRole('button', { name: create.preview, exact: true }).click();
      await expect(review.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      await expect(review.getByText(detail + ' → ' + detailCopy + ' · ' + create.rows(rows), { exact: true })).toBeVisible();
      await expect(apply).toBeDisabled();
      await review.getByLabel(create.confirm, { exact: true }).fill(destination);
    };
    await plan(2);
    await review.getByText(create.sql, { exact: true }).click();
    await expect(review.locator('pre')).toContainText('REFERENCES ' + pairedCatalogue);
    await expect(review.locator('pre')).toContainText('REFERENCES ' + orderCopy);
    expect(await readMissing()).toEqual({ orders: true, details: true });
    await right.query(`DROP TABLE ${pairedCatalogue}; CREATE TABLE ${pairedCatalogue}(id int PRIMARY KEY);
      INSERT INTO ${pairedCatalogue} VALUES (1);`);
    await apply.click();
    await expect(alert).toContainText('两端定义或记录范围已变化');
    expect(await readMissing()).toEqual({ orders: true, details: true });
    await plan(2);
    await apply.click();
    await expect(alert).toContainText(/foreign key constraint/i);
    expect(await readMissing()).toEqual({ orders: true, details: true });
    expect((await right.query('SELECT id FROM ' + catalogue + ' ORDER BY id')).rows).toEqual([{ id: 1 }, { id: 2 }]);

    for (const [table, id] of [[order, '10'], [detail, '100']]) {
      const entry = batch.getByRole('group', { name: table, exact: true });
      await entry.getByText(create.sourceFilter, { exact: true }).click();
      const form = entry.locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('id');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill(id);
      await form.locator('button[type="submit"]').click();
    }
    await plan(1);
    await apply.click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表并核对 2 行' })).toBeVisible();
    expect((await right.query('SELECT id, reference FROM ' + orderCopy)).rows).toEqual([{ id: 10, reference: 1 }]);
    expect((await right.query('SELECT * FROM ' + detailCopy)).rows).toEqual([{ id: 100, order_id: 10, note: '保留' }]);
    const binding = 'SELECT confrelid=$2::regclass AS matched FROM pg_constraint WHERE conrelid=$1::regclass AND conname=$3';
    expect((await right.query(binding, [orderCopy, pairedCatalogue, '部署目录引用'])).rows).toEqual([{ matched: true }]);
    expect((await right.query(binding, [detailCopy, orderCopy, '部署订单引用'])).rows).toEqual([{ matched: true }]);
    await batch.getByRole('button', { name: create.backToComparison, exact: true }).click();
    await expect(comparison.getByRole('status').filter({ hasText: compare.createdBatch(2, 2) })).toBeVisible();
    const pairRow = (source: string) => comparison.getByRole('row').filter({ has: page.getByRole('cell', { name: source, exact: true }) });
    for (const [source, target] of [[catalogue, pairedCatalogue], [order, orderCopy], [detail, detailCopy]]) {
      await expect(pairRow(source).getByRole('cell', { name: target, exact: true })).toBeVisible();
    }
    await comparison.getByRole('button', { name: dataText.openFromStructure, exact: true }).click();
    const data = page.getByRole('dialog', { name: dataText.title, exact: true });
    const results = data.getByRole('table', { name: dataText.result, exact: true });
    await expect(results.getByRole('row')).toHaveCount(3);
    await expect(results.getByRole('cell', { name: catalogue, exact: true })).toHaveCount(0);
    const orderResult = results.getByRole('row').filter({ has: page.getByRole('cell', { name: order, exact: true }) });
    await expect(orderResult.getByRole('cell', { name: orderCopy, exact: true })).toBeVisible();
    await data.getByRole('button', { name: dataText.run, exact: true }).click();
    await expect(orderResult).toContainText(dataText.equal + ' 1');
    await expect(orderResult).toContainText(dataText.leftOnly + ' 1');
    await data.getByRole('button', { name: dataText.returnToStructure, exact: true }).click();
    await expect(comparison.getByRole('status').filter({ hasText: compare.createdBatch(2, 2) })).toBeVisible();
    await comparison.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(comparison.getByRole('status')).toHaveText(compare.finished);
    await expect(pairRow(detail)).toContainText(compare.same);
    expect(pageErrors).toEqual([]);
    await comparison.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('表和普通视图按异名配对同步，按实际依赖排序并整批回滚', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const base = '"public"."联动基表"', missing = '"public"."联动缺表"', alias = '"迁移 区"."联动异名"';
  const parent = '"public"."联动父视图"', child = '"public"."联动子视图"', external = '"public"."联动外部"';
  const parentTarget = '"迁移 区"."父视图副本"', lookup = '"public"."联动查找"', lookupTarget = '"迁移 区"."联动查找"';
  const renamedParent = '"迁移 区"."父视图暂存"';
  const downstream = '"public"."原有下游"';
  const enumeration = '"public"."联动阶段"';
  const triggerFunction = 'public."补建字段写入"';
  const triggerSql = `CREATE FUNCTION ${triggerFunction}() RETURNS trigger LANGUAGE plpgsql AS $body$
    BEGIN NEW.id := NEW.id + 100; RETURN NEW; END;
  $body$`;
  const main = page.getByRole('dialog', { name: structure.title, exact: true });
  const comparison = page.getByRole('dialog', { name: compare.title, exact: true });
  const queue = comparison.getByRole('group', { name: compare.batchTitle, exact: true });
  const pending = comparison.getByRole('group', { name: compare.pendingViews, exact: true });
  const review = comparison.getByRole('group', { name: compare.batchSql, exact: true });
  const prepare = queue.getByRole('button', { name: compare.batchPlan, exact: true });
  const apply = review.getByRole('button', { name: compare.batchApply, exact: true });
  const alert = comparison.getByRole('alert');
  const viewIdentity = async () => (await right.query(
    "SELECT oid::text,relacl::text,pg_catalog.obj_description(oid,'pg_class') AS note FROM pg_class WHERE oid=to_regclass($1)", [parentTarget])).rows[0];
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${base}(id int PRIMARY KEY, amount int DEFAULT 7 NOT NULL,
      counter smallint GENERATED BY DEFAULT AS IDENTITY (INCREMENT BY 2));
      CREATE TABLE ${external}(extra int); INSERT INTO ${external} VALUES (42);
      CREATE TYPE ${enumeration} AS ENUM ('已新建','完成');
      ALTER TABLE ${base} ADD COLUMN trail ${enumeration}[] DEFAULT '{完成,NULL}';
      ALTER TABLE ${base} ADD COLUMN ticket smallserial;
      ALTER TABLE ${base} ADD CONSTRAINT trail_required CHECK (trail @> ARRAY['完成'::${enumeration}]);
      CREATE TABLE ${missing}(id int PRIMARY KEY, stage ${enumeration} DEFAULT '已新建');
      ${triggerSql};
      CREATE TRIGGER "随结构补建" BEFORE INSERT ON ${missing} FOR EACH ROW EXECUTE FUNCTION ${triggerFunction}();
      CREATE POLICY "补建行级策略" ON ${missing} FOR ALL TO PUBLIC USING (id > 0) WITH CHECK (id > 0);
      ALTER TABLE ${missing} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${missing} FORCE ROW LEVEL SECURITY;
      CREATE TABLE ${lookup}(code int);
      CREATE VIEW ${parent} AS SELECT id,amount FROM ${base};
      COMMENT ON VIEW ${parent} IS '同步备注';
      CREATE VIEW ${child} AS SELECT id,amount,(SELECT count(*) FROM ${missing}) AS empty_count,
        (SELECT extra FROM ${external} LIMIT 1) AS extra, (SELECT code FROM ${lookup} LIMIT 1) AS mapped_code,
        'public."联动缺表"'::text AS original_literal, '已新建'::${enumeration} AS stage FROM ${parent};`);
    await right.query(`CREATE SCHEMA "迁移 区"; CREATE TABLE ${base}(id int PRIMARY KEY, counter smallserial); INSERT INTO ${base}(id) VALUES (2);
      CREATE TABLE ${external}(extra bigint); INSERT INTO ${external} VALUES (42);
      CREATE TABLE ${lookup}(code int); INSERT INTO ${lookup} VALUES (999);
      CREATE TABLE ${lookupTarget}(code int); INSERT INTO ${lookupTarget} VALUES (21);
      CREATE VIEW ${parent} AS SELECT 999 AS id,555 AS amount;
      CREATE VIEW ${parentTarget} AS SELECT id FROM ${base}; GRANT SELECT ON ${parentTarget} TO PUBLIC;
      CREATE VIEW ${downstream} AS SELECT id FROM ${parentTarget}; ${triggerSql};`);
    const before = await viewIdentity();
    const readStep = async () => (await right.query(`SELECT seqincrement::text AS step FROM pg_sequence
      WHERE seqrelid=pg_get_serial_sequence($1,'counter')::regclass`, [base])).rows[0].step;
    const unchanged = async () => {
      expect(await viewIdentity()).toEqual(before);
      expect((await right.query(`SELECT * FROM ${base}`)).rows).toEqual([{ id: 2, counter: 1 }]);
      expect(await readStep()).toBe('1');
      expect((await right.query(`SELECT * FROM ${parentTarget}`)).rows).toEqual([{ id: 2 }]);
      expect((await right.query('SELECT to_regclass($1) AS created_table,to_regclass($2) AS created_view', [alias, child])).rows)
        .toEqual([{ created_table: null, created_view: null }]);
      expect((await right.query('SELECT to_regtype($1) AS created_type', [enumeration])).rows).toEqual([{ created_type: null }]);
    };
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('视图联动来源', database, port), profile('视图联动目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('同步窗口归属已变化'); })).click();
    await main.getByRole('button', { name: compare.open, exact: true }).click();
    for (const [side, connection, db] of [[compare.source, '视图联动来源', database], [compare.target, '视图联动目标', destination]]) {
      await comparison.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await comparison.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await comparison.getByRole('button', { name: compare.load, exact: true }).click();
    for (const [source, target] of [[base, base], [lookup, lookupTarget]]) {
      await comparison.getByLabel(compare.sourceTable, { exact: true }).selectOption(source);
      await comparison.getByLabel(compare.targetTable, { exact: true }).selectOption(target);
      await comparison.getByRole('button', { name: compare.add, exact: true }).click();
    }
    const baseRow = comparison.getByRole('row').filter({ has: page.getByRole('cell', { name: base, exact: true }) });
    const stageBase = async () => {
      await baseRow.getByRole('button', { name: compare.inspect, exact: true }).click();
      await main.getByRole('button', { name: structure.run, exact: true }).click();
      for (const name of ['字段定义 amount', '字段定义 trail', '字段定义 ticket', '默认值 counter', '标识列 counter', '约束 trail_required']) {
        await main.getByRole('checkbox', { name, exact: true }).check();
      }
      await main.getByRole('button', { name: compare.stage, exact: true }).click();
    };
    await stageBase();

    const stageView = async (source: string, createMissing: boolean, restored = false) => {
      if (restored) {
        await pending.getByRole('listitem').filter({ hasText: source + ' → ' }).getByRole('button', { name: compare.reviewView, exact: true }).click();
      } else await comparison.getByRole('button', { name: compare.addView, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: viewText.title, exact: true });
      await expect(dialog.getByLabel(viewText.source + endpoint.connection, { exact: true })).toBeDisabled();
      if (restored) {
        await expect(dialog.getByLabel(viewText.source + viewText.view, { exact: true })).toHaveValue(source);
        await expect(dialog.getByRole('button', { name: viewText.stage, exact: true })).toBeDisabled();
        if (createMissing) {
          await expect(dialog.getByLabel(viewText.mode, { exact: true })).toHaveValue('create');
          await expect(dialog.getByLabel(viewText.schema, { exact: true })).toHaveValue('public');
          await expect(dialog.getByLabel(viewText.viewName, { exact: true })).toHaveValue('联动子视图');
        } else await expect(dialog.getByLabel(viewText.target + viewText.view, { exact: true })).toHaveValue(parentTarget);
      } else if (createMissing) {
        await dialog.getByLabel(viewText.source + viewText.view, { exact: true }).selectOption(source);
        await dialog.getByLabel(viewText.mode, { exact: true }).selectOption('create');
        await dialog.getByLabel(viewText.schema, { exact: true }).selectOption('public');
      } else {
        await dialog.getByLabel(viewText.source + viewText.view, { exact: true }).selectOption(source);
        await dialog.getByLabel(viewText.target + viewText.view, { exact: true }).selectOption(parentTarget);
        await dialog.getByRole('button', { name: viewText.remember, exact: true }).click();
        await expect(comparison.getByRole('status')).toContainText(compare.viewPairKept);
        await expect(queue).not.toContainText(parentTarget);
        await pending.getByRole('listitem').filter({ hasText: parentTarget }).getByRole('button', { name: compare.reviewView, exact: true }).click();
      }
      await dialog.getByRole('button', { name: viewText.run, exact: true }).click();
      for (const action of createMissing ? ['create'] as const : ['definition', 'comment'] as const)
        await dialog.getByRole('checkbox', { name: viewText.actions[action], exact: true }).check();
      await dialog.getByRole('button', { name: viewText.stage, exact: true }).click();
    };
    await stageView(child, true);
    await stageView(parent, false);

    await comparison.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(comparison.getByRole('status')).toHaveText(compare.finished);
    const report = await saveStructureBatchReport(comparison, info);
    expect(report.comparisons).toMatchObject([
      { status: 'compared', report: { scope: 'table', source: { table: base } } },
      { status: 'compared', report: { scope: 'table', source: { table: lookup }, target: { table: lookupTarget } } },
      { status: 'compared', report: { scope: 'view', source: { table: child }, viewDefinitions: { source: {
        definition: expect.stringContaining('original_literal'), columns: expect.arrayContaining([
          expect.objectContaining({ name: 'original_literal', collation: expect.any(String) }),
        ]),
      } } } },
      { status: 'compared', report: { scope: 'view', source: { table: parent }, target: { table: parentTarget },
        viewDefinitions: { source: { comment: '同步备注' }, target: { columns: [{ name: 'id', type: 'integer', collation: null }] } } } },
    ]);
    await unchanged();

    const stageMissing = async (name: string) => {
      await comparison.getByLabel(compare.filter, { exact: true }).fill('联动缺表');
      const list = comparison.locator('details').filter({ has: page.getByText(compare.sourceOnly(1), { exact: true }) });
      if (await list.getAttribute('open') === null) await list.getByText(compare.sourceOnly(1), { exact: true }).click();
      await list.getByRole('button', { name: compare.createMissingFor(missing), exact: true }).click();
      const dialog = page.getByRole('dialog', { name: transfer.createFromComparison, exact: true });
      await dialog.getByLabel(transfer.createSchema, { exact: true }).selectOption('迁移 区');
      await dialog.getByLabel(transfer.createName, { exact: true }).fill(name);
      await dialog.getByRole('button', { name: transfer.stageCreation, exact: true }).click();
    };
    await stageMissing('联动异名');
    await right.query(`CREATE TABLE ${missing}(id int PRIMARY KEY); INSERT INTO ${missing} VALUES (999);`);

    const plan = async () => {
      await prepare.click();
      await expect(review.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(apply).toBeDisabled();
      await review.getByLabel(compare.batchConfirm, { exact: true }).fill(destination);
    };
    const profiles = comparison.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    const selectProfile = profiles.getByLabel(profileText.select, { exact: true });
    const loadProfile = profiles.getByRole('button', { name: profileText.apply, exact: true });
    const profileName = '重复部署结构核对';
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill(profileName);
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await plan();

    // 序列占名不会出现在表或视图列表，载入仍须识别并保留当前预览。
    await right.query(`CREATE SEQUENCE ${alias}`);
    await loadProfile.click();
    await expect(profiles.getByRole('alert')).toContainText(compare.unavailableCreation(alias));
    await expect(review).toBeVisible();
    await right.query(`DROP SEQUENCE ${alias}`);
    await right.query(`ALTER VIEW ${parentTarget} RENAME TO "父视图暂存"; CREATE TABLE ${parentTarget}(id int)`);
    await loadProfile.click();
    await expect(profiles.getByRole('alert')).toContainText(compare.unavailableProfileView(parent, parentTarget));
    await expect(review).toBeVisible();
    await right.query(`DROP TABLE ${parentTarget}; ALTER VIEW ${renamedParent} RENAME TO "父视图副本"`);

    await comparison.getByRole('button', { name: compare.swap, exact: true }).click();
    await expect(comparison.getByRole('status')).toContainText(compare.swappedWithCreations(2));
    await expect(queue).toHaveCount(0);
    await expect(review).toHaveCount(0);
    await expect(pending.getByRole('listitem')).toHaveCount(1);
    await expect(pending.getByRole('listitem')).toContainText(parentTarget + ' → ' + parent);

    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true })).click();
    await main.getByRole('button', { name: compare.open, exact: true }).click();
    await profiles.locator('summary').click();
    await selectProfile.selectOption(profileName);
    await loadProfile.click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(pending.getByRole('listitem')).toHaveText([
      /联动子视图.*联动子视图.*待建视图/, /联动父视图.*父视图副本.*同步视图/,
    ]);
    await expect(queue).toContainText(missing + ' → ' + alias);
    await expect(prepare).toBeDisabled();
    await pending.screenshot({ path: info.outputPath('载入表和视图配对.png') });
    await stageBase();
    await stageView(child, true, true);
    await stageView(parent, false, true);
    await plan();
    const sql = await review.locator('pre').innerText();
    const names = ['CREATE TYPE ' + enumeration, 'ALTER TABLE ONLY ' + base + ' ADD COLUMN', 'ADD CONSTRAINT "trail_required"',
      "SET LOCAL default_tablespace = ''", 'CREATE TABLE ' + alias,
      'CREATE TRIGGER "随结构补建"', 'CREATE POLICY "补建行级策略"', 'FORCE ROW LEVEL SECURITY',
      'CREATE OR REPLACE VIEW ' + parentTarget, 'CREATE VIEW ' + child];
    const positions = names.map(name => sql.indexOf(name));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(sql.match(/CREATE TYPE/g)).toHaveLength(1);
    const ownSequence = sql.match(/CREATE SEQUENCE ("public"\."tabrelio_[a-f0-9]{24}")/)?.[1];
    expect(ownSequence).toBeTruthy();
    expect(sql).toContain('FROM ' + alias);
    expect(sql).toContain('FROM ' + parentTarget);
    expect(sql).toContain('FROM ' + lookupTarget);
    const mappings = review.getByRole('list', { name: compare.viewDependencies, exact: true });
    for (const [source, target] of [[missing, alias], [parent, parentTarget], [lookup, lookupTarget]])
      await expect(mappings.getByText(source + ' → ' + target, { exact: true })).toBeVisible();
    const script = await saveStructureScript(review, info, '表与视图同步.sql');
    // 末尾视图占名时，脚本先前的加列、建表及父视图修改也要回滚。
    await right.query(`CREATE VIEW ${child} AS SELECT 3 AS id`);
    await expect(right.query(script)).rejects.toThrow(/already exists/);
    await right.query('ROLLBACK');
    await right.query(`DROP VIEW ${child}`);
    await unchanged();
    expect((await right.query('SELECT to_regclass($1) AS created', [ownSequence])).rows).toEqual([{ created: null }]);
    await right.query(`DROP TABLE ${external}; CREATE TABLE ${external}(extra bigint); INSERT INTO ${external} VALUES (42);`);
    await apply.click();
    await expect(alert).toContainText(structure.stale);
    await unchanged();
    await plan();
    await apply.click();
    await expect(alert).toContainText('目标视图定义、属性或实际依赖与预览不同');
    await unchanged();

    await right.query(`ALTER TABLE ${external} ALTER COLUMN extra TYPE integer`);
    await plan();
    await apply.click();
    await expect(comparison.getByRole('status')).toContainText('已同步并核对 10 项结构差异');
    const synced = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.structureCompare.batch.apply' && task.structureSyncReceipt?.outcome === 'verified');
    expect(synced).toMatchObject({ status: 'completed', structureSyncReceipt: {
      mode: 'batch', planned: 4,
      tables: expect.arrayContaining([
        expect.objectContaining({ table: base, stage: 'verified' }),
        expect.objectContaining({ table: alias, create: true, verified: 1 }),
        expect.objectContaining({ table: parentTarget, kind: 'view', verified: 2 }),
        expect.objectContaining({ table: child, kind: 'view', create: true, verified: 1 }),
      ]),
    } });
    await expect(queue).toHaveCount(0);
    expect(await viewIdentity()).toEqual({ ...before, note: '同步备注' });
    expect((await right.query(`SELECT * FROM ${child}`)).rows).toEqual([{
      id: 2, amount: 7, empty_count: '0', extra: 42, mapped_code: 21, original_literal: 'public."联动缺表"', stage: '已新建',
    }]);
    await comparison.getByRole('button', { name: dataText.openFromStructure, exact: true }).click();
    const data = page.getByRole('dialog', { name: dataText.title, exact: true });
    const results = data.getByRole('table', { name: dataText.result, exact: true });
    await expect(results.getByRole('row')).toHaveCount(3);
    const newTable = results.getByRole('row').filter({ has: page.getByRole('cell', { name: missing, exact: true }) });
    await expect(newTable.getByRole('cell', { name: alias, exact: true })).toBeVisible();
    await expect(results.getByRole('cell', { name: parentTarget, exact: true })).toHaveCount(0);
    await data.getByRole('button', { name: dataText.returnToStructure, exact: true }).click();
    await expect(comparison.getByRole('status')).toContainText('已同步并核对 10 项结构差异');
    expect((await right.query(`SELECT * FROM ${downstream}`)).rows).toEqual([{ id: 2 }]);
    expect((await right.query(`SELECT * FROM ${missing}`)).rows).toEqual([{ id: 999 }]);
    expect((await right.query(`SELECT * FROM ${parent}`)).rows).toEqual([{ id: 999, amount: 555 }]);
    expect((await right.query(`SELECT * FROM ${lookup}`)).rows).toEqual([{ code: 999 }]);
    expect((await right.query(`SELECT trail::text FROM ${base}`)).rows).toEqual([{ trail: '{完成,NULL}' }]);
    expect(await readStep()).toBe('2');
    expect((await right.query(`SELECT ticket, pg_get_serial_sequence($1,'ticket') AS sequence FROM ${base}`, [base])).rows)
      .toEqual([{ ticket: 1, sequence: ownSequence?.replaceAll('"', '') }]);
    await expect(right.query(`UPDATE ${base} SET trail='{}' WHERE id=2`))
      .rejects.toMatchObject({ code: '23514', constraint: 'trail_required' });
    const dependencies = await right.query("SELECT count(DISTINCT d.refobjid)::int AS bound FROM pg_rewrite r JOIN pg_depend d ON " +
      "d.classid='pg_rewrite'::regclass AND d.objid=r.oid WHERE r.ev_class=$1::regclass AND d.refclassid='pg_class'::regclass " +
      'AND d.refobjid=ANY($2::regclass[])', [child, [parentTarget, alias, external, lookupTarget]]);
    expect(dependencies.rows).toEqual([{ bound: 4 }]);
    expect((await right.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced
      FROM pg_class WHERE oid=$1::regclass`, [alias])).rows).toEqual([{ enabled: true, forced: true }]);
    expect((await right.query(`INSERT INTO ${alias}(id) VALUES (1) RETURNING id,stage::text`)).rows)
      .toEqual([{ id: 101, stage: '已新建' }]);
    await expect(right.query(`INSERT INTO ${alias} VALUES (-101)`)).rejects.toMatchObject({ code: '42501' });
    expect(pageErrors).toEqual([]);
    await comparison.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('已有表与缺表统一同步，双向外键和新增唯一键同批生效', async ({}, info) => mixedCreation(info, false));
test('已有表与缺表统一同步并复制筛选数据，双向外键失败一起回滚', async ({}, info) => mixedCreation(info, true));

test('结构目录补建整棵分区树，已有表、新表和视图重绑叶分区并原子提交', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const fromSchema = '分区比较.来源', toSchema = '分区比较.目标';
  const qualify = (schema: string, name: string) => postgresIdentifier(schema) + '.' + postgresIdentifier(name);
  const from = (name: string) => qualify(fromSchema, name), to = (name: string) => qualify(toSchema, name);
  const label = (name: string) => `${from(name)} → ${to(name)}`;
  const main = page.getByRole('dialog', { name: structure.title, exact: true });
  const batch = page.getByRole('dialog', { name: compare.title, exact: true });
  const directory = batch.locator('.schema-compare-catalogue-differences');
  const form = batch.locator('details').filter({ has: page.getByText(compare.schemaScope, { exact: true }) });
  const queue = batch.getByRole('group', { name: compare.batchTitle, exact: true });
  const review = batch.getByRole('group', { name: compare.batchSql, exact: true });
  const differences = batch.getByRole('group', { name: compare.compareDetails, exact: true });
  const alert = batch.getByRole('alert');
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({ id: '', dialect: 'postgresql', name,
    group: '', color: '#426381', host: '127.0.0.1', port: dbPort, database: db, user, password, rememberPassword: false });
  const fk = (name: string) => `CONSTRAINT leaf_fk FOREIGN KEY(bucket,id) REFERENCES ${from(name)}(bucket,id)`;
  const binding = `SELECT confrelid::text AS oid FROM pg_constraint
    WHERE conrelid=$1::regclass AND conname='leaf_fk' AND conparentid=0`;
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE SCHEMA ${postgresIdentifier(fromSchema)};
      CREATE TABLE ${from('stock')}(bucket int, id int, PRIMARY KEY (bucket,id)) PARTITION BY RANGE (bucket);
      CREATE TABLE ${from('region')} PARTITION OF ${from('stock')} FOR VALUES FROM (0) TO (10) PARTITION BY LIST (bucket);
      CREATE TABLE ${from('leaf')} PARTITION OF ${from('region')} FOR VALUES IN (1);
      CREATE TABLE ${from('remote')} PARTITION OF ${from('stock')} DEFAULT;
      INSERT INTO ${from('stock')} VALUES (1,7),(20,7);
      CREATE TABLE ${from('live')}(bucket int, id int, ${fk('leaf')});
      CREATE TABLE ${from('pending')}(bucket int, id int, ${fk('leaf')});
      INSERT INTO ${from('pending')} VALUES (1,7);
      CREATE VIEW ${from('report')} AS SELECT l.bucket,l.id FROM ${from('leaf')} l
        JOIN ${from('live')} e USING(bucket,id) JOIN ${from('pending')} p USING(bucket,id);`);
    await right.query(`CREATE SCHEMA ${postgresIdentifier(fromSchema)}; CREATE SCHEMA ${postgresIdentifier(toSchema)};
      CREATE TABLE ${from('leaf')}(bucket int,id int,PRIMARY KEY(bucket,id)); INSERT INTO ${from('leaf')} VALUES (1,7),(1,8);
      CREATE TABLE ${to('live')}(bucket int, id int, ${fk('leaf')}); INSERT INTO ${to('live')} VALUES (1,7),(1,8);`);
    const originalBinding = (await right.query(binding, [to('live')])).rows;
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('分区同步来源', database, port), profile('分区同步目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true })).click();
    await main.getByRole('button', { name: compare.open, exact: true }).click();
    for (const [side, connection, db] of [[compare.source, '分区同步来源', database], [compare.target, '分区同步目标', destination]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await batch.getByRole('button', { name: compare.load, exact: true }).click();
    await form.locator('summary').click();
    await form.getByLabel(compare.sourceSchema, { exact: true }).selectOption(fromSchema);
    await form.getByLabel(compare.targetSchema, { exact: true }).fill(toSchema);
    await form.getByRole('button', { name: compare.applySchemaScope, exact: true }).click();
    await expect(batch.getByText(compare.currentSchemaScope(fromSchema, toSchema), { exact: true })).toBeVisible();
    if (await directory.getAttribute('open') === null) await directory.locator('summary').click();
    await directory.getByLabel(compare.catalogueCategory, { exact: true }).selectOption('sourceOnly');
    await expect(directory.getByText(`${label('leaf')} · ${compare.partitionRequiresRoot}`, { exact: true })).toBeVisible();
    await directory.getByRole('checkbox', { name: `${label('report')} · 视图`, exact: true }).check();
    await directory.getByRole('button', { name: compare.includeDependencies, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText(compare.dependenciesFound(3));
    await expect(directory.getByRole('checkbox', { name: `${label('stock')} · 表`, exact: true })).toBeChecked();
    await directory.getByRole('button', { name: compare.configureCreation(2), exact: true }).click();
    const configuration = page.getByRole('dialog', { name: create.createFromComparison, exact: true });
    await configuration.getByRole('button', { name: create.load, exact: true }).click();
    await configuration.getByLabel(create.nameFor(from('stock')), { exact: true }).fill('stock_archive');
    for (const name of ['stock', 'pending']) await configuration.getByLabel(create.modeFor(from(name)), { exact: true }).selectOption('create-data');
    await configuration.getByRole('button', { name: transfer.stageCreation, exact: true }).click();
    await expect(queue).toContainText(to('stock_archive'));
    await directory.getByRole('button', { name: compare.addCatalogueObjects, exact: true }).click();
    await batch.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText(compare.finished);
    const live = differences.locator(':scope > details').filter({ hasText: label('live') });
    await live.locator('summary').click();
    await live.getByRole('checkbox', { name: `${structure.categories.constraint} leaf_fk`, exact: true }).check();
    const view = differences.locator(':scope > details').filter({ hasText: label('report') });
    await view.locator('summary').click();
    await view.getByRole('checkbox', { name: viewText.actions.create, exact: true }).check();
    const plan = async () => {
      await queue.getByRole('button', { name: compare.batchPlan, exact: true }).click();
      await expect(review.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      const sql = await review.locator('pre').innerText();
      const references = [...sql.matchAll(/REFERENCES ("分区比较\.目标"\."tabrelio_part_[a-f0-9]{24}")/g)].map(([, name]) => name);
      expect(references).toHaveLength(2);
      expect(references[0]).toBe(references[1]);
      await expect(review.getByText(`${from('leaf')} → ${references[0]}`, { exact: true })).toBeVisible();
      await review.getByLabel(compare.batchConfirm, { exact: true }).fill(destination);
      return references[0];
    };
    const leaf = await plan();
    const apply = () => review.getByRole('button', { name: compare.batchApply, exact: true }).click();
    await apply();
    await expect(alert).toContainText('leaf_fk');
    expect((await right.query(binding, [to('live')])).rows).toEqual(originalBinding);
    expect((await right.query('SELECT to_regclass($1) AS root, to_regclass($2) AS pending, to_regclass($3) AS report',
      [to('stock_archive'), to('pending'), to('report')])).rows).toEqual([{ root: null, pending: null, report: null }]);
    await right.query(`DELETE FROM ${to('live')} WHERE id=8`);
    expect(await plan()).toBe(leaf);
    await apply();
    await expect(batch.getByRole('status')).toContainText('已复制并核对 3 行');
    const leafOid = (await right.query('SELECT to_regclass($1)::oid::text AS oid', [leaf])).rows;
    for (const name of ['live', 'pending']) expect((await right.query(binding, [to(name)])).rows).toEqual(leafOid);
    expect((await right.query(`SELECT EXISTS (SELECT FROM pg_rewrite r JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=r.oid
      WHERE r.ev_class=$1::regclass AND d.refclassid='pg_class'::regclass AND d.refobjid=$2::regclass) AS bound`,
      [to('report'), leaf])).rows).toEqual([{ bound: true }]);
    expect((await right.query('SELECT level,isleaf FROM pg_partition_tree($1::regclass) WHERE relid=$2::regclass', [to('stock_archive'), leaf])).rows)
      .toEqual([{ level: 2, isleaf: true }]);
    expect((await right.query(`SELECT * FROM ${to('report')}`)).rows).toEqual([{ bucket: 1, id: 7 }]);
    expect((await right.query(`SELECT * FROM ${from('leaf')} ORDER BY id`)).rows).toEqual([{ bucket: 1, id: 7 }, { bucket: 1, id: 8 }]);
    await batch.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText(compare.finished);
    for (const name of ['live', 'pending']) {
      const row = batch.getByRole('row').filter({ has: page.getByRole('cell', { name: from(name), exact: true }) });
      await expect(row.getByRole('cell', { name: compare.same, exact: true })).toBeVisible();
    }
    expect(pageErrors).toEqual([]);
    await batch.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('已有分区树补建叶片可同批复制数据和安装外键，来源内容变化时撤销预览', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const origin = '联动分区.来源', target = '联动分区.目标';
  const name = (schema: string, table: string) => postgresIdentifier(schema) + '.' + postgresIdentifier(table);
  const from = (table: string) => name(origin, table), to = (table: string) => name(target, table);
  const label = (table: string) => `${from(table)} → ${to(table)}`;
  const root = '(bucket int,id int,payload bytea,size int GENERATED ALWAYS AS (octet_length(payload)) STORED,' +
    'PRIMARY KEY(bucket,id)) PARTITION BY RANGE (bucket)';
  const dependent = `(event int PRIMARY KEY, bucket int, id int,
    CONSTRAINT leaf_fk FOREIGN KEY(bucket,id) REFERENCES ${from('leaf')}(bucket,id))`;
  const profile = (label: string, db: string, dbPort: number): PostgresConnectionProfile => ({ id: '', dialect: 'postgresql', name: label,
    group: '', color: '#426381', host: '127.0.0.1', port: dbPort, database: db, user, password, rememberPassword: false });
  const main = page.getByRole('dialog', { name: structure.title, exact: true });
  const batch = page.getByRole('dialog', { name: compare.title, exact: true });
  const directory = batch.locator('.schema-compare-catalogue-differences');
  const category = directory.getByLabel(compare.catalogueCategory, { exact: true });
  const form = batch.locator('details').filter({ has: page.getByText(compare.schemaScope, { exact: true }) });
  const queue = batch.getByRole('group', { name: compare.batchTitle, exact: true });
  const review = batch.getByRole('group', { name: compare.batchSql, exact: true });
  const differences = batch.getByRole('group', { name: compare.compareDetails, exact: true });
  const alert = batch.getByRole('alert');
  const binding = `SELECT oid::text, confrelid::text AS parent, conindid::text AS key
    FROM pg_constraint WHERE conrelid=$1::regclass AND conname='leaf_fk' AND conparentid=0`;
  const routine = `CREATE FUNCTION public.tabrelio_attach_mark() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.payload := NEW.payload || decode(TG_ARGV[0],'hex'); RETURN NEW; END $$`;
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE SCHEMA ${postgresIdentifier(origin)};
      ${routine};
      CREATE TABLE ${from('stock')} ${root};
      CREATE TABLE ${from('old')} PARTITION OF ${from('stock')} FOR VALUES FROM (0) TO (10);
      CREATE TABLE ${from('branch')} PARTITION OF ${from('stock')} FOR VALUES FROM (10) TO (20) PARTITION BY LIST(id);
      CREATE TABLE ${from('leaf')} PARTITION OF ${from('branch')} DEFAULT;
      INSERT INTO ${from('stock')}(bucket,id,payload) VALUES (15,7,decode('00ff','hex'));
      CREATE TRIGGER root_mark BEFORE UPDATE OF payload ON ${from('stock')} FOR EACH ROW
        EXECUTE FUNCTION public.tabrelio_attach_mark('');
      ALTER TABLE ${from('stock')} ENABLE ALWAYS TRIGGER root_mark;
      CREATE TRIGGER branch_mark BEFORE INSERT ON ${from('branch')} FOR EACH ROW
        EXECUTE FUNCTION public.tabrelio_attach_mark('cd');
      ALTER TABLE ${from('branch')} ENABLE ALWAYS TRIGGER branch_mark;
      COMMENT ON TRIGGER branch_mark ON ${from('leaf')} IS '叶片克隆备注';
      CREATE TRIGGER leaf_mark BEFORE INSERT ON ${from('leaf')} FOR EACH ROW
        EXECUTE FUNCTION public.tabrelio_attach_mark('ef');
      CREATE POLICY branch_scope ON ${from('branch')} FOR SELECT TO PUBLIC USING (bucket=15);
      ALTER TABLE ONLY ${from('branch')} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ONLY ${from('branch')} FORCE ROW LEVEL SECURITY;
      CREATE POLICY leaf_scope ON ${from('leaf')} FOR ALL TO PUBLIC USING (bucket=15) WITH CHECK (id=7);
      ALTER TABLE ONLY ${from('leaf')} ENABLE ROW LEVEL SECURITY;
      CREATE TABLE ${from('live')} ${dependent};
      CREATE TABLE ${from('new_events')} ${dependent}; INSERT INTO ${from('new_events')} VALUES (99,NULL,NULL);
      CREATE VIEW ${from('report')} AS SELECT e.event,e.bucket,e.id FROM ${from('leaf')} s JOIN ${from('live')} e USING(bucket,id);`);
    await right.query(`CREATE SCHEMA ${postgresIdentifier(origin)}; CREATE SCHEMA ${postgresIdentifier(target)};
      ${routine};
      CREATE TABLE ${from('leaf')}(bucket int,id int,PRIMARY KEY(bucket,id)); INSERT INTO ${from('leaf')} VALUES (15,7);
      CREATE TABLE ${to('stock')} ${root};
      CREATE TABLE ${to('keep')} PARTITION OF ${to('stock')} FOR VALUES FROM (0) TO (10);
      INSERT INTO ${to('stock')}(bucket,id) VALUES (1,9);
      CREATE TRIGGER root_mark BEFORE UPDATE OF payload ON ${to('stock')} FOR EACH ROW
        EXECUTE FUNCTION public.tabrelio_attach_mark('');
      ALTER TABLE ONLY ${to('keep')} DISABLE TRIGGER root_mark;
      CREATE TRIGGER keep_mark BEFORE UPDATE OF payload ON ${to('keep')} FOR EACH ROW
        EXECUTE FUNCTION public.tabrelio_attach_mark('');
      CREATE TRIGGER leaf_mark BEFORE UPDATE OF payload ON ${to('stock')} FOR EACH ROW
        EXECUTE FUNCTION public.tabrelio_attach_mark('');
      CREATE POLICY root_scope ON ${to('stock')} FOR SELECT TO PUBLIC USING (bucket<10);
      ALTER TABLE ONLY ${to('stock')} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ONLY ${to('stock')} FORCE ROW LEVEL SECURITY;
      CREATE POLICY keep_scope ON ${to('keep')} FOR SELECT TO PUBLIC USING (id=9);
      CREATE TABLE ${to('live')} ${dependent}; INSERT INTO ${to('live')} VALUES(1,15,7);`);
    const original = (await right.query(binding, [to('live')])).rows;
    const originalPartition = (await right.query('SELECT to_regclass($1)::oid::text AS oid', [to('keep')])).rows;
    const policies = async () => (await right.query(`
      SELECT p.oid::text, p.polname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
        pg_get_expr(p.polqual,c.oid) AS condition, pg_get_expr(p.polwithcheck,c.oid) AS check,
        obj_description(p.oid,'pg_policy') AS comment
      FROM pg_partition_tree($1::regclass) t JOIN pg_class c ON c.oid=t.relid
      JOIN pg_policy p ON p.polrelid=c.oid ORDER BY p.polname`, [to('stock')])).rows;
    const originalPolicies = await policies();
    const triggers = async () => (await right.query(`
      SELECT g.oid::text, g.tgname AS name, g.tgenabled AS mode, n.level,
        g.tgrelid::text AS relation, g.tgparentid::text AS parent, n.parentrelid::oid::text AS parent_relation,
        obj_description(g.oid,'pg_trigger') AS comment
      FROM pg_partition_tree($1::regclass) n JOIN pg_trigger g ON g.tgrelid=n.relid
      WHERE NOT g.tgisinternal ORDER BY name,n.level,g.oid`, [to('stock')])).rows;
    const originalTriggers = await triggers();
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('已有分区来源', database, port), profile('已有分区目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true })).click();
    await main.getByRole('button', { name: compare.open, exact: true }).click();
    for (const [side, connection, db] of [[compare.source, '已有分区来源', database], [compare.target, '已有分区目标', destination]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await batch.getByRole('button', { name: compare.load, exact: true }).click();
    await form.locator('summary').click();
    await form.getByLabel(compare.sourceSchema, { exact: true }).selectOption(origin);
    await form.getByLabel(compare.targetSchema, { exact: true }).fill(target);
    await form.getByRole('button', { name: compare.applySchemaScope, exact: true }).click();
    await expect(batch.getByText(compare.currentSchemaScope(origin, target), { exact: true })).toBeVisible();
    if (await directory.getAttribute('open') === null) await directory.locator('summary').click();
    await category.selectOption('matched');
    for (const item of ['stock', 'live']) await directory.getByRole('checkbox', { name: `${label(item)} · 表`, exact: true }).check();
    await category.selectOption('sourceOnly');
    await directory.getByRole('checkbox', { name: `${label('new_events')} · 表`, exact: true }).check();
    await directory.getByRole('checkbox', { name: `${label('report')} · 视图`, exact: true }).check();
    await directory.getByRole('button', { name: compare.configureCreation(1), exact: true }).click();
    const creation = page.getByRole('dialog', { name: transfer.createFromComparison, exact: true });
    await creation.getByLabel(transfer.mode, { exact: true }).selectOption('create-data');
    await creation.getByRole('button', { name: transfer.stageCreation, exact: true }).click();
    await expect(queue).toContainText(to('new_events'));
    await directory.getByRole('button', { name: compare.addCatalogueObjects, exact: true }).click();
    await batch.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText(compare.finished);
    const details = (item: string) => differences.locator(':scope > details').filter({ hasText: label(item) });
    const live = details('live');
    await live.locator('summary').click();
    await expect(live.getByText(structure.requiresPartition, { exact: true })).toBeVisible();
    await live.getByRole('checkbox', { name: `${structure.categories.constraint} leaf_fk`, exact: true }).check();
    const preview = queue.getByRole('button', { name: compare.batchPlan, exact: true });
    await preview.click();
    await expect(alert).toContainText('请一并选择需要补建的外键父分区 ' + from('leaf'));
    const stock = details('stock');
    await stock.locator('summary').click();
    const copy = stock.getByRole('checkbox', { name: structure.copyPartitionFor(from('leaf')), exact: true });
    await expect(copy).toBeDisabled();
    await expect(stock.getByRole('checkbox', { name: structure.copyPartitionFor(from('branch')), exact: true })).toHaveCount(0);
    await stock.getByRole('checkbox', { name: `${structure.categories.partition} ${from('leaf')}`, exact: true }).check();
    await preview.click();
    await expect(alert).toContainText('请一并选择待建的上级分区 ' + from('branch'));
    await stock.getByRole('checkbox', { name: `${structure.categories.partition} ${from('branch')}`, exact: true }).check();
    await details('report').locator('summary').click();
    await details('report').getByRole('checkbox', { name: viewText.actions.create, exact: true }).check();
    await preview.click();
    await expect(alert).toContainText('待建分区的独立触发器与目标父分区的同名克隆冲突：leaf_mark');
    expect(await triggers()).toEqual(originalTriggers);
    await stock.getByRole('checkbox', { name: '触发器 leaf_mark', exact: true }).check();
    await stock.getByRole('checkbox', { name: '触发器 root_mark', exact: true }).check();
    const plan = async (copyData = false) => {
      await preview.click();
      await expect(review.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      const sql = await review.locator('pre').innerText();
      const references = [...sql.matchAll(/REFERENCES ("联动分区\.目标"\."tabrelio_part_[a-f0-9]{24}")/g)].map(([, table]) => table);
      expect(references).toHaveLength(2);
      expect(references[1]).toBe(references[0]);
      expect(sql.indexOf(`CREATE TABLE ${references[0]} PARTITION OF`)).toBeGreaterThanOrEqual(0);
      expect(sql.indexOf(`CREATE TABLE ${references[0]} PARTITION OF`)).toBeLessThan(sql.indexOf(`REFERENCES ${references[0]}`));
      const rolePolicy = sql.indexOf('CREATE POLICY "leaf_scope"');
      expect(rolePolicy).toBeGreaterThan(sql.lastIndexOf(`REFERENCES ${references[0]}`));
      const localTrigger = sql.indexOf('CREATE TRIGGER "leaf_mark"');
      expect(localTrigger).toBeGreaterThan(sql.lastIndexOf(`REFERENCES ${references[0]}`));
      if (copyData) {
        const insert = sql.indexOf(`INSERT INTO ${references[0]}`);
        expect(insert).toBeGreaterThan(sql.indexOf(`CREATE TABLE ${references[0]} PARTITION OF`));
        expect(insert).toBeLessThan(sql.indexOf(`REFERENCES ${references[0]}`));
        await expect(review.getByText(`${from('leaf')} → ${references[0]} · ${compare.copyRows(1)}`, { exact: true })).toBeVisible();
      }
      await expect(review.getByText(`${from('leaf')} → ${references[0]}`, { exact: true })).toBeVisible();
      await review.getByLabel(compare.batchConfirm, { exact: true }).fill(destination);
      return references[0];
    };
    const leaf = await plan();
    const apply = () => review.getByRole('button', { name: compare.batchApply, exact: true }).click();
    await apply();
    await expect(alert).toContainText('leaf_fk');
    const unchanged = async () => {
      expect((await right.query(binding, [to('live')])).rows).toEqual(original);
      expect((await right.query('SELECT to_regclass($1) AS leaf,to_regclass($2) AS added,to_regclass($3) AS report',
        [leaf, to('new_events'), to('report')])).rows).toEqual([{ leaf: null, added: null, report: null }]);
      expect((await right.query('SELECT count(*)::int AS members FROM pg_partition_tree($1::regclass)', [to('stock')])).rows).toEqual([{ members: 2 }]);
      expect(await policies()).toEqual(originalPolicies);
      expect(await triggers()).toEqual(originalTriggers);
    };
    await unchanged();
    await copy.check();
    await expect(queue).toContainText(compare.plannedPartitionCopies(1));
    await left.query(`ALTER TABLE ONLY ${from('leaf')} FORCE ROW LEVEL SECURITY`);
    await preview.click();
    await expect(alert).toContainText('row-level security policy');
    await unchanged();
    await left.query(`ALTER TABLE ONLY ${from('leaf')} NO FORCE ROW LEVEL SECURITY`);
    expect(await plan(true)).toBe(leaf);
    await left.query(`COMMENT ON POLICY leaf_scope ON ${from('leaf')} IS '预览后更新策略';`);
    await apply();
    await expect(alert).toContainText(structure.stale);
    await unchanged();
    expect(await plan(true)).toBe(leaf);
    await left.query(`UPDATE ${from('leaf')} SET payload=decode('ffff','hex') WHERE bucket=15 AND id=7`);
    await apply();
    await expect(alert).toContainText(structure.stale);
    await unchanged();
    await left.query(`UPDATE ${from('leaf')} SET payload=decode('00ff','hex') WHERE bucket=15 AND id=7`);
    expect(await plan(true)).toBe(leaf);
    await apply();
    await expect(batch.getByRole('status')).toContainText('已复制并核对 2 行');
    const targetLeaf = (await right.query('SELECT relid::oid::text AS oid,level,isleaf FROM pg_partition_tree($1::regclass) WHERE relid=$2::regclass',
      [to('stock'), leaf])).rows[0];
    expect(targetLeaf).toMatchObject({ level: 2, isleaf: true });
    expect((await right.query('SELECT to_regclass($1)::oid::text AS oid', [to('keep')])).rows).toEqual(originalPartition);
    const afterPolicies = await policies();
    expect(afterPolicies.filter(({ name }) => name === 'keep_scope' || name === 'root_scope')).toEqual(originalPolicies);
    expect(afterPolicies).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'branch_scope', enabled: true, forced: true, condition: '(bucket = 15)' }),
      expect.objectContaining({ name: 'leaf_scope', enabled: true, forced: false, check: '(id = 7)', comment: '预览后更新策略' }),
    ]));
    expect((await right.query(`SELECT id FROM ${to('stock')} ORDER BY id`)).rows).toEqual([{ id: 9 }]);
    for (const table of ['live', 'new_events']) {
      const actual = (await right.query(binding, [to(table)])).rows[0];
      expect(actual.parent).toBe(targetLeaf.oid);
      expect((await right.query('SELECT indrelid::text,indisunique FROM pg_index WHERE indexrelid=$1::oid', [actual.key])).rows)
        .toEqual([{ indrelid: targetLeaf.oid, indisunique: true }]);
    }
    await expect(right.query(`UPDATE ${to('live')} SET bucket=1,id=9 WHERE event=1`)).rejects.toMatchObject({ constraint: 'leaf_fk' });
    expect((await right.query(`SELECT bucket,id,encode(payload,'hex') AS payload,size FROM ${leaf}`)).rows)
      .toEqual([{ bucket: 15, id: 7, payload: '00ff', size: 2 }]);
    expect((await right.query(`SELECT * FROM ${to('report')}`)).rows).toEqual([{ event: 1, bucket: 15, id: 7 }]);
    const afterTriggers = await triggers();
    const rootFamily = afterTriggers.filter(trigger => trigger.name === 'root_mark');
    expect(rootFamily.map(({ level, mode }) => [level, mode])).toEqual([[0, 'A'], [1, 'D'], [1, 'A'], [2, 'A']]);
    expect(rootFamily.slice(0, 2).map(({ oid }) => oid)).toEqual(originalTriggers.filter(trigger => trigger.name === 'root_mark').map(({ oid }) => oid));
    expect(afterTriggers.find(trigger => trigger.name === 'keep_mark')).toEqual(originalTriggers.find(trigger => trigger.name === 'keep_mark'));
    const branch = afterTriggers.filter(trigger => trigger.name === 'branch_mark');
    expect(branch).toMatchObject([{ level: 1, mode: 'A', parent: '0' },
      { relation: targetLeaf.oid, level: 2, mode: 'A', parent: branch[0].oid, comment: '叶片克隆备注' }]);
    expect(afterTriggers.filter(trigger => trigger.name === 'leaf_mark'))
      .toMatchObject([{ relation: targetLeaf.oid, level: 2, mode: 'O', parent: '0' }]);
    expect((await right.query(`INSERT INTO ${leaf}(bucket,id,payload) VALUES(15,8,decode('aa','hex'))
      RETURNING encode(payload,'hex') AS payload`)).rows).toEqual([{ payload: 'aacdef' }]);
    expect((await right.query(`SELECT EXISTS (SELECT FROM pg_rewrite r JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=r.oid
      WHERE r.ev_class=$1::regclass AND d.refclassid='pg_class'::regclass AND d.refobjid=$2::oid) AS bound`,
      [to('report'), targetLeaf.oid])).rows).toEqual([{ bound: true }]);
    expect((await right.query(`SELECT * FROM ${to('new_events')}`)).rows).toEqual([{ event: 99, bucket: null, id: null }]);
    expect((await right.query(`SELECT bucket,id FROM ${from('leaf')}`)).rows).toEqual([{ bucket: 15, id: 7 }]);
    await batch.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText(compare.finished);
    for (const item of ['live', 'new_events']) {
      const row = batch.getByRole('row').filter({ has: page.getByRole('cell', { name: from(item), exact: true }) });
      await expect(row.getByRole('cell', { name: compare.same, exact: true })).toBeVisible();
    }
    expect(pageErrors).toEqual([]);
    await batch.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('可单独补建并复制叶分区，保留标识值且不签发跨库复制的 SQL 导出', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const origin = '"public"."单独复制来源"', target = '"public"."单独复制目标"', leaf = '"public"."单独复制来源叶"';
  const shape = '(bucket int,id bigint GENERATED ALWAYS AS IDENTITY (START WITH 500),PRIMARY KEY(bucket,id)) PARTITION BY RANGE(bucket)';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({ id: '', dialect: 'postgresql', name,
    group: '', color: '#426381', host: '127.0.0.1', port: dbPort, database: db, user, password, rememberPassword: false });
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${origin} ${shape}; CREATE TABLE ${leaf} PARTITION OF ${origin} FOR VALUES FROM (0) TO (10);
      INSERT INTO ${origin} (bucket,id) OVERRIDING SYSTEM VALUE VALUES (1,9007199254740993);`);
    await right.query(`CREATE TABLE ${target} ${shape};
      CREATE FUNCTION public.reject_partition_copy() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION '不应触发此函数'; END $$;
      CREATE TRIGGER guard_insert BEFORE INSERT ON ${target} FOR EACH ROW EXECUTE FUNCTION public.reject_partition_copy();`);
    const ids = await page.evaluate(async profiles => {
      const entries: string[] = [];
      for (const item of profiles) entries.push((await window.dbark.invoke('connections.save', item)).id);
      return entries;
    }, [profile('单独复制来源', database, port), profile('单独复制目标', destination, targetPort)]);
    const source = { connectionId: ids[0], database }, dest = { connectionId: ids[1], database: destination };
    const compareLeaf = async () => {
      const report = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), {
        source: { ...source, table: origin }, target: { ...dest, table: target }, taskId: randomUUID(),
      });
      const copy = report.differences.find(item => item.name === leaf && item.copyPartition);
      expect(copy).toBeDefined();
      return { source, target: dest, taskId: randomUUID(), tables: [{ source: origin, target, comparison: report.stamp,
        selected: [copy!.id], copyPartitions: [copy!.id] }] } satisfies PostgresStructureBatchPreviewInput;
    };
    const preview = (input: PostgresStructureBatchPreviewInput) => page.evaluate(value => window.dbark.invoke('postgres.structureCompare.batch.preview', value), input);
    await expect(preview(await compareLeaf())).rejects.toThrow('INSERT 触发器会阻止复制');
    await right.query(`DROP TRIGGER guard_insert ON ${target}`);
    const request = await compareLeaf();
    const plan = await preview(request);
    expect(plan.partitionCopies).toEqual([{ source: leaf, target: expect.stringMatching(/^"public"\."tabrelio_part_/), rows: 1 }]);
    await expect(page.evaluate(token => window.dbark.invoke('postgres.structureCompare.exportSql', { token }), plan.token))
      .rejects.toThrow('结构同步预览已过期或变更');
    const result = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.apply', input),
      { ...request, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    expect(result).toMatchObject({ outcome: 'committed', affected: 1, message: expect.stringContaining('已复制并核对 1 行') });
    expect((await right.query(`SELECT bucket,id::text FROM ${target}`)).rows).toEqual([{ bucket: 1, id: '9007199254740993' }]);
    expect((await right.query(`INSERT INTO ${target}(bucket) VALUES (2) RETURNING id::text`)).rows).toEqual([{ id: '500' }]);
    expect((await left.query(`SELECT bucket,id::text FROM ${origin}`)).rows).toEqual([{ bucket: 1, id: '9007199254740993' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

async function mixedCreation(info: TestInfo, withData: boolean) {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const suffix = withData ? '数据' : '';
  const schema = `混合 ${suffix}区`;
  const primary = `统一本表主键${suffix}`, unique = `补入唯一键${suffix}`;
  const existing = `"public"."主档来源${suffix}"`, live = `"${schema}"."主档目标"`;
  const missing = `"public"."混合待建${suffix}"`, created = `"${schema}"."新档配对"`;
  const spare = [`"public"."${suffix}预备表一"`, `"public"."${suffix}预备表二"`];
  const mainDialog = page.getByRole('dialog', { name: structure.title, exact: true });
  const comparison = page.getByRole('dialog', { name: compare.title, exact: true });
  const queue = comparison.getByRole('group', { name: compare.batchTitle, exact: true });
  const review = comparison.getByRole('group', { name: compare.batchSql, exact: true });
  const alert = comparison.getByRole('alert');
  const prepare = queue.getByRole('button', { name: compare.batchPlan, exact: true });
  const apply = review.getByRole('button', { name: compare.batchApply, exact: true });
  const existingRow = comparison.getByRole('row').filter({ has: page.getByRole('cell', { name: existing, exact: true }) });
  const expectNoChanges = async () => {
    const scope = await right.query('SELECT to_regclass($1) IS NULL AS missing, ' +
      'ARRAY(SELECT conname::text FROM pg_constraint WHERE conrelid=$2::regclass AND contype IN (\'p\',\'u\',\'f\') ORDER BY conname) AS rules', [created, live]);
    expect(scope.rows).toEqual([{ missing: true, rules: [primary] }]);
    expect((await right.query(`SELECT * FROM ${live}`)).rows).toEqual([{ id: 1, code: 7, link: 101, note: '原记录' }]);
  };
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${existing}(id int CONSTRAINT "${primary}" PRIMARY KEY, code int, link int, note text,
        CONSTRAINT "${unique}" UNIQUE(code));
      CREATE TABLE ${missing}(id int GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        code int CONSTRAINT "新表指向已有表" REFERENCES ${existing}(code), selector text, payload bytea);
      ALTER TABLE ${existing} ADD CONSTRAINT "已有表指向新表" FOREIGN KEY(link) REFERENCES ${missing}(id);
      CREATE TABLE ${spare[0]}(id int PRIMARY KEY); CREATE TABLE ${spare[1]}(id int PRIMARY KEY);`);
    if (withData) await left.query(`INSERT INTO ${existing} VALUES(1,7,NULL,'来源');
      INSERT INTO ${missing} VALUES (102,7,'本批',decode('00ff','hex')), (999,7,'排除',decode('fd','hex'));
      INSERT INTO ${spare[0]} VALUES (9); INSERT INTO ${spare[1]} VALUES (10);`);
    await right.query(`CREATE SCHEMA "${schema}";
      CREATE TABLE ${live}(id int CONSTRAINT "${primary}" PRIMARY KEY, code int, link int, note text);
      INSERT INTO ${live} VALUES (1,7,101,'原记录');`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#135790', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('混合来源', database, port), profile('混合目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('同步窗口归属已变化'); })).click();
    await mainDialog.getByRole('button', { name: compare.open, exact: true }).click();
    for (const [side, connection, db] of [[compare.source, '混合来源', database], [compare.target, '混合目标', destination]]) {
      await comparison.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await comparison.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await comparison.getByRole('button', { name: compare.load, exact: true }).click();
    await comparison.getByLabel(compare.sourceTable, { exact: true }).selectOption(existing);
    await comparison.getByLabel(compare.targetTable, { exact: true }).selectOption(live);
    await comparison.getByRole('button', { name: compare.add, exact: true }).click();
    await comparison.getByLabel(compare.filter, { exact: true }).fill('混合待建' + suffix);
    await comparison.getByText(compare.sourceOnly(1), { exact: true }).click();
    await comparison.getByRole('button', { name: compare.createMissingFor(missing), exact: true }).click();
    const singleCreate = page.getByRole('dialog', { name: transfer.createFromComparison, exact: true });
    await singleCreate.getByLabel(transfer.createSchema, { exact: true }).selectOption(schema);
    await singleCreate.getByLabel(transfer.createName, { exact: true }).fill('新档配对');
    if (withData) {
      await singleCreate.getByLabel(transfer.mode, { exact: true }).selectOption('create-data');
      await singleCreate.getByText(transfer.sourceFilter, { exact: true }).click();
      const form = singleCreate.locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('selector');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill('本批');
      await form.locator('button[type="submit"]').click();
    }
    await singleCreate.getByRole('button', { name: transfer.stageCreation, exact: true }).click();
    await expect(queue).toContainText(missing + ' → ' + created);
    await expect(prepare).toBeDisabled();
    await expectNoChanges();

    const stageExisting = async (changes: string[]) => {
      await existingRow.getByRole('button', { name: compare.inspect, exact: true }).click();
      await mainDialog.getByRole('button', { name: structure.run, exact: true }).click();
      for (const change of changes) await mainDialog.getByRole('checkbox', { name: '约束 ' + change, exact: true }).check();
      await mainDialog.getByRole('button', { name: compare.stage, exact: true }).click();
    };
    await stageExisting(['已有表指向新表']);
    await prepare.click();
    await expect(alert).toContainText('请一并选择外键父表可引用的唯一键');
    await expectNoChanges();
    await stageExisting(['已有表指向新表', unique]);
    const plan = async () => {
      await prepare.click();
      await expect(review.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      await expect(apply).toBeDisabled();
      await review.getByLabel(compare.batchConfirm, { exact: true }).fill(destination);
    };
    await plan();
    const sql = await review.locator('pre').innerText();
    expect(sql.indexOf('CREATE TABLE ' + created)).toBeGreaterThanOrEqual(0);
    expect(sql.indexOf('CREATE TABLE ' + created)).toBeLessThan(sql.indexOf('ADD CONSTRAINT "已有表指向新表"'));
    expect(sql.indexOf(`ADD CONSTRAINT "${unique}"`)).toBeLessThan(sql.indexOf('ADD CONSTRAINT "新表指向已有表"'));
    if (withData) {
      await expect(review).toContainText(compare.copyRows(1));
      await expect(review.getByRole('button', { name: structure.exportSql, exact: true })).toHaveCount(0);
      expect(sql.indexOf('COPY (SELECT')).toBeGreaterThan(sql.indexOf('CREATE TABLE ' + created));
      expect(sql.indexOf('COPY (SELECT')).toBeLessThan(sql.indexOf('ADD CONSTRAINT "已有表指向新表"'));
    }
    await right.query(`CREATE TABLE ${created}(sentinel text); INSERT INTO ${created} VALUES ('保留占名表');`);
    await apply.click();
    await expect(alert).toContainText('同名关系');
    expect((await right.query(`SELECT * FROM ${created}`)).rows).toEqual([{ sentinel: '保留占名表' }]);
    await right.query(`DROP TABLE ${created}`);
    await plan();
    await apply.click();
    await expect(alert).toContainText(/foreign key constraint/i);
    await expectNoChanges();

    if (withData) {
      await left.query(`UPDATE ${missing} SET id=101 WHERE id=102`);
      await plan();
      await left.query(`UPDATE ${missing} SET payload=decode('feff','hex') WHERE id=101`);
      await apply.click();
      await expect(alert).toContainText(structure.stale);
      await expectNoChanges();
      await plan();
      await left.query(`INSERT INTO ${missing} VALUES (103,7,'本批',decode('ee','hex'))`);
      await apply.click();
      await expect(alert).toContainText(structure.stale);
      await expectNoChanges();
      await left.query(`DELETE FROM ${missing} WHERE id=103`);
    } else await right.query(`UPDATE ${live} SET link=NULL WHERE id=1`);
    await plan();
    if (withData) await left.query(`UPDATE ${missing} SET payload=decode('55','hex') WHERE id=999`);
    await apply.click();
    await expect(comparison.getByRole('status')).toContainText('已同步并核对 3 项结构差异');
    await expect(queue).toHaveCount(0);
    expect((await right.query(`SELECT * FROM ${live}`)).rows).toEqual([{ id: 1, code: 7, link: withData ? 101 : null, note: '原记录' }]);
    expect((await right.query(`SELECT id, code, encode(payload,'hex') AS payload FROM ${created}`)).rows)
      .toEqual(withData ? [{ id: 101, code: 7, payload: 'feff' }] : []);
    if (withData) {
      await expect(comparison.getByRole('status')).toContainText('已复制并核对 1 行');
      expect((await right.query(`INSERT INTO ${created}(code) VALUES (7) RETURNING id`)).rows).toEqual([{ id: 102 }]);
      expect((await left.query(`SELECT id FROM ${missing} ORDER BY id`)).rows).toEqual([{ id: 101 }, { id: 999 }]);
    }
    const binding = 'SELECT confrelid=$2::regclass AS matched, conindid = to_regclass($4) AS index_matched FROM pg_constraint ' +
      'WHERE conrelid=$1::regclass AND conname=$3';
    expect((await right.query(binding, [created, live, '新表指向已有表', `"${schema}"."${unique}"`])).rows)
      .toEqual([{ matched: true, index_matched: true }]);
    const newPrimary = (await right.query('SELECT conindid::regclass::text AS name FROM pg_constraint WHERE conrelid=$1::regclass AND contype=\'p\'',
      [created])).rows[0].name;
    expect((await right.query(binding, [live, created, '已有表指向新表', newPrimary])).rows).toEqual([{ matched: true, index_matched: true }]);
    const createdRow = comparison.getByRole('row').filter({ has: page.getByRole('cell', { name: missing, exact: true }) });
    await expect(createdRow.getByRole('cell', { name: created, exact: true })).toBeVisible();

    // 两张缺表也可直接加入同一清单，并在没有已有表改动时一批补建。
    await comparison.getByLabel(compare.filter, { exact: true }).fill(suffix + '预备表');
    const missingList = comparison.locator('details').filter({ has: page.getByText(compare.sourceOnly(2), { exact: true }) });
    if (await missingList.getAttribute('open') === null) await missingList.getByText(compare.sourceOnly(2), { exact: true }).click();
    await missingList.getByRole('button', { name: compare.createMissingBatch, exact: true }).click();
    const batchCreate = page.getByRole('dialog', { name: create.createFromComparison, exact: true });
    await batchCreate.getByRole('button', { name: create.load, exact: true }).click();
    await batchCreate.getByRole('button', { name: create.addMatches, exact: true }).click();
    if (withData) await batchCreate.getByLabel(create.modeFor(spare[0]), { exact: true }).selectOption('create-data');
    await batchCreate.getByRole('button', { name: transfer.stageCreation, exact: true }).click();
    await expect(queue.getByRole('listitem')).toHaveCount(2);
    await plan();
    await apply.click();
    await expect(comparison.getByRole('status')).toContainText('已同步并核对 2 项结构差异');
    expect((await right.query(`SELECT * FROM ${spare[0]}`)).rows).toEqual(withData ? [{ id: 9 }] : []);
    expect((await right.query(`SELECT * FROM ${spare[1]}`)).rows).toEqual([]);
    expect(pageErrors).toEqual([]);
    await comparison.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
}

test('PostgreSQL 对象目录统一配对和补建表与视图，目标占用时保留原清单', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const qualified = (name: string) => `"public"."目录_${name}"`;
  const sameTable = qualified('相同表'), sameView = qualified('相同视图');
  const longTable = qualified('多页表');
  const moreColumns = Array.from({ length: 29 }, (_, index) => `field_${String(index).padStart(2, '0')} text`).join(', ');
  const preservedView = qualified('保留列视图');
  const newTable = qualified('待建表'), newView = qualified('待建视图');
  const occupied = qualified('序列占用'), reverseOccupied = qualified('来源占用');
  const mismatched = qualified('类型冲突'), targetOnly = qualified('目标独有');
  const main = page.getByRole('dialog', { name: structure.title, exact: true });
  const batch = page.getByRole('dialog', { name: compare.title, exact: true });
  const objects = batch.locator('.schema-compare-catalogue-differences');
  const category = objects.getByLabel(compare.catalogueCategory, { exact: true });
  const selectPage = objects.getByRole('button', { name: compare.selectObjectPage, exact: true });
  const add = objects.getByRole('button', { name: compare.addCatalogueObjects, exact: true });
  const pending = batch.getByRole('group', { name: compare.pendingViews, exact: true });
  const differences = batch.getByRole('group', { name: compare.compareDetails, exact: true });
  const queue = batch.getByRole('group', { name: compare.batchTitle, exact: true });
  const review = batch.getByRole('group', { name: compare.batchSql, exact: true });
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${sameTable}(id int PRIMARY KEY, note text);
      CREATE TABLE ${longTable}(id int PRIMARY KEY, ${moreColumns});
      CREATE VIEW ${sameView} AS SELECT id FROM ${sameTable} WHERE id > 0;
      CREATE VIEW ${preservedView} AS SELECT 1 AS id;
      CREATE TABLE ${newTable}(id int PRIMARY KEY); INSERT INTO ${newTable} VALUES (7);
      CREATE VIEW ${newView} AS SELECT count(*) FROM ${newTable};
      CREATE TABLE ${occupied}(id int);
      CREATE SEQUENCE ${reverseOccupied};
      CREATE VIEW ${mismatched} AS SELECT 1 AS id`);
    await right.query(`CREATE TABLE ${sameTable}(id int PRIMARY KEY, kept text); INSERT INTO ${sameTable} VALUES (31,'原记录');
      CREATE TABLE ${longTable}(id int PRIMARY KEY);
      CREATE VIEW ${sameView} AS SELECT id FROM ${sameTable} WHERE id < 0;
      CREATE VIEW ${preservedView} AS SELECT 1 AS id, '保留'::text AS kept;
      CREATE SEQUENCE ${occupied}; CREATE VIEW ${reverseOccupied} AS SELECT 2 AS id;
      CREATE TABLE ${mismatched}(id int); CREATE TABLE ${targetOnly}(id int PRIMARY KEY)`);

    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('对象目录来源', database, port), profile('对象目录目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true })).click();
    await main.getByRole('button', { name: compare.open, exact: true }).click();
    for (const [side, connection, db] of [[compare.source, '对象目录来源', database], [compare.target, '对象目录目标', destination]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await batch.getByRole('button', { name: compare.load, exact: true }).click();
    await batch.getByLabel(compare.filter, { exact: true }).fill('目录_');
    await objects.locator('summary').click();

    await category.selectOption('targetOnly');
    await expect(objects.getByRole('listitem')).toHaveText([targetOnly + ' · ' + compare.objectKind.table]);
    await category.selectOption('conflicts');
    await expect(objects.getByRole('listitem').filter({ hasText: occupied })).toContainText(compare.objectTypes('table', 'occupied'));
    await expect(objects.getByRole('listitem').filter({ hasText: reverseOccupied })).toContainText(compare.objectTypes('occupied', 'view'));
    await expect(objects.getByRole('listitem').filter({ hasText: mismatched })).toContainText(compare.objectTypes('view', 'table'));
    await expect(objects.getByRole('checkbox')).toHaveCount(0);
    await objects.locator('fieldset').screenshot({ path: info.outputPath('对象目录名称占用.png') });

    await category.selectOption('matched');
    await expect(objects.getByRole('checkbox')).toHaveCount(4);
    await selectPage.click();
    await category.selectOption('sourceOnly');
    await expect(objects.getByRole('checkbox')).toHaveCount(2);
    await selectPage.click();
    await expect(objects.getByText(compare.selectedObjects(6), { exact: true })).toBeVisible();

    // 目录读取后出现占名时，原勾选保留，任何一项都不加入。
    await right.query(`CREATE SEQUENCE ${newTable}`);
    await add.click();
    await expect(batch.getByRole('alert')).toContainText(compare.unavailableCreation(newTable));
    await expect(queue).toHaveCount(0);
    await expect(pending).toHaveCount(0);
    await expect(batch.getByRole('table')).toHaveCount(0);
    await right.query(`DROP SEQUENCE ${newTable}`);
    await add.click();
    await expect(batch.getByRole('status')).toContainText(compare.catalogueObjectsAdded(6));
    await expect(batch.getByRole('row').filter({ hasText: sameTable })).toBeVisible();
    await expect(queue).toContainText(newTable + ' → ' + newTable);
    await expect(pending.getByRole('listitem')).toHaveCount(3);
    expect((await right.query('SELECT to_regclass($1) AS table_name,to_regclass($2) AS view_name', [newTable, newView])).rows)
      .toEqual([{ table_name: null, view_name: null }]);

    const compareBatch = () => batch.getByRole('button', { name: compare.run, exact: true }).click();
    const detailsFor = (name: string) => differences.locator(':scope > details').filter({ hasText: name + ' → ' + name });
    const openDetails = (name: string) => detailsFor(name).locator(':scope > summary').click();
    const noteChoice = detailsFor(sameTable).getByRole('checkbox', { name: '字段定义 note', exact: true });
    const keptChoice = detailsFor(sameTable).getByRole('checkbox', { name: '字段定义 kept', exact: true });
    const definitionChoice = detailsFor(sameView).getByRole('checkbox', { name: viewText.actions.definition, exact: true });
    const createChoice = detailsFor(newView).getByRole('checkbox', { name: viewText.actions.create, exact: true });
    const prepare = () => queue.getByRole('button', { name: compare.batchPlan, exact: true }).click();
    await compareBatch();
    await expect(batch.getByRole('status')).toContainText(compare.finished);
    const differenceSearch = differences.getByLabel(compare.differenceSearch, { exact: true });
    const differenceCategory = differences.getByLabel(compare.differenceCategory, { exact: true });
    const chooseDifferences = differences.getByRole('button', { name: compare.selectFilteredDifferences, exact: true });
    const clearDifferences = differences.getByRole('button', { name: compare.clearFilteredDifferences, exact: true });
    const includeTargetOnly = differences.getByRole('checkbox', { name: compare.includeTargetOnly, exact: true });
    await differenceCategory.selectOption('column');
    await chooseDifferences.click();
    await expect(differences.getByText(compare.selectedFilteredDifferences(30), { exact: true })).toBeVisible();
    await openDetails(longTable);
    await detailsFor(longTable).getByRole('button', { name: compare.next, exact: true }).click();
    await expect(detailsFor(longTable).getByRole('checkbox', { name: '字段定义 field_28', exact: true })).toBeChecked();
    await differenceSearch.fill('目录_多页表');
    await clearDifferences.click();
    await expect(detailsFor(longTable).getByRole('checkbox', { name: '字段定义 field_28', exact: true })).not.toBeChecked();

    await differenceSearch.fill('目录_相同表');
    await openDetails(sameTable);
    await expect(noteChoice).toBeChecked();
    await expect(keptChoice).not.toBeChecked();
    await expect(differences.getByText(compare.selectedFilteredDifferences(1), { exact: true })).toBeVisible();
    await includeTargetOnly.check();
    await chooseDifferences.click();
    await expect(keptChoice).toBeChecked();
    await includeTargetOnly.uncheck();
    await clearDifferences.click();
    await expect(noteChoice).not.toBeChecked();
    await expect(keptChoice).not.toBeChecked();
    await chooseDifferences.click();

    await differenceSearch.fill('目录_相同视图');
    await differenceCategory.selectOption('view');
    await openDetails(sameView);
    await chooseDifferences.click();
    await expect(definitionChoice).toBeChecked();
    await expect(detailsFor(newView)).toHaveCount(0);
    await differenceSearch.fill('');
    await openDetails(newView);
    await expect(createChoice).not.toBeChecked();
    await chooseDifferences.click();
    await expect(createChoice).toBeChecked();
    await openDetails(preservedView);
    await expect(detailsFor(preservedView).getByRole('checkbox', { name: viewText.actions.definition, exact: true })).toBeDisabled();
    await prepare();
    await expect(review.locator('pre')).toContainText('ADD COLUMN "note"');
    await differenceSearch.fill('目录_相同表');
    await differenceCategory.selectOption('column');
    await clearDifferences.click();
    await expect(review).toHaveCount(0);
    await expect(queue).toContainText(sameView + ' → ' + sameView);
    await expect(queue).toContainText(newView + ' → ' + newView);
    await chooseDifferences.click();
    await differenceSearch.fill('');
    await prepare();
    await expect(review.locator('pre')).toContainText('ADD COLUMN "note"');
    if (!await detailsFor(newView).evaluate(node => (node as HTMLDetailsElement).open)) await openDetails(newView);
    await createChoice.uncheck();
    await expect(review).toHaveCount(0);
    await createChoice.check();

    // 重读确认目标定义变动后清除该表的旧选择，未变化的视图选择继续可用。
    await right.query(`COMMENT ON TABLE ${sameTable} IS '比较后的目标备注'`);
    await compareBatch();
    await expect(batch.getByRole('status')).toContainText(compare.comparisonSelectionsReset(1));
    await expect(queue.getByRole('listitem')).toHaveCount(3);
    await openDetails(sameTable);
    await expect(noteChoice).not.toBeChecked();
    await noteChoice.check();
    await openDetails(sameView);
    await expect(definitionChoice).toBeChecked();
    await openDetails(newView);
    await expect(createChoice).toBeChecked();
    await detailsFor(sameTable).screenshot({ path: info.outputPath('批量比较中勾选表差异.png') });
    await prepare();
    await expect(review.locator('pre')).toContainText('CREATE TABLE ' + newTable);
    await expect(review.locator('pre')).toContainText('CREATE VIEW ' + newView);
    await review.getByLabel(compare.batchConfirm, { exact: true }).fill(destination);
    await review.getByRole('button', { name: compare.batchApply, exact: true }).click();
    await expect(queue).toHaveCount(0);
    await expect(batch.getByRole('alert')).toHaveCount(0);
    expect((await right.query(`SELECT * FROM ${sameView}`)).rows).toEqual([{ id: 31 }]);
    expect((await right.query(`SELECT id,note,kept FROM ${sameTable}`)).rows).toEqual([{ id: 31, note: null, kept: '原记录' }]);
    expect((await right.query(`SELECT * FROM ${preservedView}`)).rows).toEqual([{ id: 1, kept: '保留' }]);
    expect((await right.query(`SELECT * FROM ${newView}`)).rows).toEqual([{ count: '0' }]);
    expect((await right.query('SELECT relkind FROM pg_class WHERE oid=to_regclass($1)', [occupied])).rows).toEqual([{ relkind: 'S' }]);
    expect((await right.query(`SELECT * FROM ${targetOnly}`)).rows).toEqual([]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('按异名 schema 配对目录，保留占用和方案并同步实际目标依赖', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const origin = '来源."蓝', target = '目标.绿', empty = '空白目标';
  const object = (schema: string, name: string) => `${postgresIdentifier(schema)}.${postgresIdentifier(name)}`;
  const [master, detail, report, occupied, reverse, extra, audit] = ['主表', '明细', '汇总', '被占用', '反向占用', '目标独有', '记录'];
  const namePair = (name: string) => `${object(origin, name)} → ${object(target, name)}`;
  const main = page.getByRole('dialog', { name: structure.title, exact: true });
  const batch = page.getByRole('dialog', { name: compare.title, exact: true });
  const directory = batch.locator('.schema-compare-catalogue-differences');
  const schemaForm = batch.locator('details').filter({ has: page.getByText(compare.schemaScope, { exact: true }) });
  const category = directory.getByLabel(compare.catalogueCategory, { exact: true });
  const queue = batch.getByRole('group', { name: compare.batchTitle, exact: true });
  const review = batch.getByRole('group', { name: compare.batchSql, exact: true });
  const differences = batch.getByRole('group', { name: compare.compareDetails, exact: true });
  const alert = batch.getByRole('alert');
  const openDirectory = async () => {
    if (await directory.getAttribute('open') === null) await directory.locator('summary').click();
  };
  const setSchemaPair = async (schema: string) => {
    await schemaForm.getByLabel(compare.sourceSchema, { exact: true }).selectOption(origin);
    await schemaForm.getByLabel(compare.targetSchema, { exact: true }).fill(schema);
    await schemaForm.getByRole('button', { name: compare.applySchemaScope, exact: true }).click();
    await expect(batch.getByText(compare.currentSchemaScope(origin, schema), { exact: true })).toBeVisible();
    await openDirectory();
  };
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE SCHEMA ${postgresIdentifier(origin)};
      CREATE TABLE ${object(origin, master)}(id int PRIMARY KEY, note text);
      CREATE TABLE ${object(origin, detail)}(id int PRIMARY KEY, parent int REFERENCES ${object(origin, master)}(id));
      CREATE TABLE ${object(origin, audit)}(id int PRIMARY KEY, detail int REFERENCES ${object(origin, detail)}(id));
      INSERT INTO ${object(origin, master)} VALUES (7, '要复制的父键'), (9, '目标缺少的父键');
      INSERT INTO ${object(origin, detail)} VALUES (1, 7), (2, 9);
      INSERT INTO ${object(origin, audit)} VALUES (3, 1);
      CREATE VIEW ${object(origin, report)} AS SELECT child.id FROM ${object(origin, detail)} child
        JOIN ${object(origin, master)} parent ON parent.id=child.parent;
      CREATE TABLE ${object(origin, occupied)}(id int);
      CREATE SEQUENCE ${object(origin, reverse)};
      CREATE TABLE ${object('public', '范围外')}(id int)`);
    await right.query(`CREATE SCHEMA ${postgresIdentifier(target)}; CREATE SCHEMA ${postgresIdentifier(empty)};
      CREATE SCHEMA ${postgresIdentifier(origin)};
      CREATE TABLE ${object(origin, master)}(id int PRIMARY KEY);
      CREATE TABLE ${object(origin, detail)}(id int PRIMARY KEY); INSERT INTO ${object(origin, detail)} VALUES (99);
      CREATE TABLE ${object(target, master)}(id int PRIMARY KEY, kept text);
      INSERT INTO ${object(target, master)} VALUES(7,'保留');
      CREATE SEQUENCE ${object(target, occupied)};
      CREATE VIEW ${object(target, reverse)} AS SELECT 1 AS id;
      CREATE VIEW ${object(target, extra)} AS SELECT 2 AS id`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('schema 来源', database, port), profile('schema 目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true })).click();
    await main.getByRole('button', { name: compare.open, exact: true }).click();
    for (const [side, connection, db] of [[compare.source, 'schema 来源', database], [compare.target, 'schema 目标', destination]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await batch.getByRole('button', { name: compare.load, exact: true }).click();
    await schemaForm.locator('summary').click();
    await setSchemaPair(empty);
    await category.selectOption('sourceOnly');
    await expect(directory.getByRole('checkbox', { name: `${object(origin, master)} → ${object(empty, master)} · 表`, exact: true })).toBeVisible();

    await setSchemaPair(target);
    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('跨 schema 目录');
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await schemaForm.getByRole('button', { name: compare.resetSchemaScope, exact: true }).click();
    await expect(batch.getByText(compare.currentSchemaScope(origin, target), { exact: true })).toHaveCount(0);
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption({ label: '跨 schema 目录' });
    await profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(batch.getByText(compare.currentSchemaScope(origin, target), { exact: true })).toBeVisible();
    await openDirectory();
    await category.selectOption('conflicts');
    await expect(directory.getByRole('listitem').filter({ hasText: namePair(occupied) })).toContainText(compare.objectTypes('table', 'occupied'));
    await expect(directory.getByRole('listitem').filter({ hasText: namePair(reverse) })).toContainText(compare.objectTypes('occupied', 'view'));
    await expect(directory.getByRole('checkbox')).toHaveCount(0);
    await category.selectOption('targetOnly');
    await expect(directory.getByRole('listitem')).toHaveText([`${object(target, extra)} · 视图`]);

    await batch.getByLabel(compare.filter, { exact: true }).fill(target);
    await category.selectOption('matched');
    await directory.getByRole('checkbox', { name: `${namePair(master)} · 表`, exact: true }).check();
    await category.selectOption('sourceOnly');
    await directory.getByRole('checkbox', { name: `${namePair(detail)} · 表`, exact: true }).check();
    await directory.getByRole('checkbox', { name: `${namePair(report)} · 视图`, exact: true }).check();
    const add = directory.getByRole('button', { name: compare.addCatalogueObjects, exact: true });
    await right.query(`CREATE SEQUENCE ${object(target, detail)}`);
    await add.click();
    await expect(alert).toContainText(compare.unavailableCreation(object(target, detail)));
    await expect(directory.getByText(compare.selectedObjects(3), { exact: true })).toBeVisible();
    await expect(queue).toHaveCount(0);
    await right.query(`DROP SEQUENCE ${object(target, detail)}`);

    await directory.getByRole('button', { name: compare.configureCreation(1), exact: true }).click();
    const single = page.getByRole('dialog', { name: transfer.createFromComparison, exact: true });
    await expect(single.getByLabel(transfer.createSchema, { exact: true })).toHaveValue(target);
    await expect(single.getByLabel(transfer.createName, { exact: true })).toHaveValue(detail);
    await single.getByRole('button', { name: transfer.backToComparison, exact: true }).click();
    await expect(directory.getByText(compare.selectedObjects(3), { exact: true })).toBeVisible();
    await expect(category).toHaveValue('sourceOnly');

    await directory.getByRole('checkbox', { name: `${namePair(audit)} · 表`, exact: true }).check();
    await right.query(`REVOKE CREATE ON SCHEMA ${postgresIdentifier(target)} FROM ${postgresIdentifier(user)}`);
    await directory.getByRole('button', { name: compare.configureCreation(2), exact: true }).click();
    const creation = page.getByRole('dialog', { name: create.createFromComparison, exact: true });
    const loadCreation = creation.getByRole('button', { name: create.load, exact: true });
    const stageCreation = creation.getByRole('button', { name: transfer.stageCreation, exact: true });
    const detailMode = creation.getByLabel(create.modeFor(object(origin, detail)), { exact: true });
    const detailSchema = creation.getByLabel(create.schemaFor(object(origin, detail)), { exact: true });
    const auditSchema = creation.getByLabel(create.schemaFor(object(origin, audit)), { exact: true });
    await expect(creation.getByRole('group', { name: object(origin, detail), exact: true })).toBeVisible();
    await expect(loadCreation).toBeEnabled();
    await detailMode.selectOption('create-data');
    await expect(detailSchema).toHaveValue(target);
    await expect(auditSchema).toHaveValue(target);
    await expect(stageCreation).toBeDisabled();
    await right.query(`GRANT CREATE ON SCHEMA ${postgresIdentifier(target)} TO ${postgresIdentifier(user)}`);
    await loadCreation.click();
    await expect(stageCreation).toBeEnabled();
    const entry = creation.getByRole('group', { name: object(origin, detail), exact: true });
    await entry.getByText(create.sourceFilter, { exact: true }).click();
    const form = entry.locator('form.filter-rule-form');
    await form.getByLabel(zh.table.text009).selectOption('id');
    await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await form.getByLabel(zh.table.text011).fill('1');
    await form.locator('button[type="submit"]').click();
    await stageCreation.click();
    await expect(queue).toContainText(`${namePair(detail)} · ${compare.plannedFilteredData}`);
    await expect(queue).toContainText(`${namePair(audit)} · ${compare.plannedCreation}`);
    await expect(directory.getByText(compare.selectedObjects(2), { exact: true })).toBeVisible();
    await add.click();
    await expect(queue).toContainText(namePair(detail));
    await batch.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText(compare.finished);
    const selectDifference = async (name: string, choice: string) => {
      const section = differences.locator(':scope > details').filter({ hasText: namePair(name) });
      await section.locator('summary').click();
      await section.getByRole('checkbox', { name: choice, exact: true }).check();
    };
    await selectDifference(master, '字段定义 note');
    await selectDifference(report, viewText.actions.create);
    await queue.getByRole('button', { name: compare.batchPlan, exact: true }).click();
    await expect(review.locator('pre')).toContainText(`REFERENCES ${object(target, master)}`);
    await expect(review.locator('pre')).toContainText(`CREATE VIEW ${object(target, report)}`);
    await expect(review).toContainText(compare.copyRows(1));
    await review.getByLabel(compare.batchConfirm, { exact: true }).fill(destination);
    await review.getByRole('button', { name: compare.batchApply, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText('已同步并核对 4 项结构差异，已复制并核对 1 行');
    expect((await right.query(`SELECT * FROM ${object(target, master)}`)).rows).toEqual([{ id: 7, kept: '保留', note: null }]);
    expect((await right.query(`SELECT * FROM ${object(origin, master)}`)).fields.map(item => item.name)).toEqual(['id']);
    expect((await right.query(`SELECT * FROM ${object(origin, detail)}`)).rows).toEqual([{ id: 99 }]);
    expect((await right.query(`SELECT * FROM ${object(target, detail)}`)).rows).toEqual([{ id: 1, parent: 7 }]);
    expect((await right.query(`SELECT * FROM ${object(target, audit)}`)).rows).toEqual([]);
    expect((await right.query(`SELECT * FROM ${object(target, report)}`)).rows).toEqual([{ id: 1 }]);
    expect((await right.query('SELECT confrelid=$2::regclass AS bound FROM pg_constraint WHERE conrelid=$1::regclass AND contype=\'f\'',
      [object(target, detail), object(target, master)])).rows).toEqual([{ bound: true }]);
    await batch.getByLabel(compare.target + endpoint.connection, { exact: true }).selectOption({ label: 'schema 来源' });
    await batch.getByLabel(compare.target + endpoint.database, { exact: true }).selectOption(database);
    await batch.getByRole('button', { name: compare.load, exact: true }).click();
    await schemaForm.locator('summary').click();
    await setSchemaPair('public');
    await batch.getByLabel(compare.filter, { exact: true }).fill('');
    await category.selectOption('sourceOnly');
    await expect(directory.getByRole('checkbox', { name: `${object(origin, master)} → ${object('public', master)} · 表`, exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
    await batch.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('从目录补选递归依赖并沿用异名现有视图，依赖漂移时整批停止', async ({}, info) => {
  const { page, left, right, database, destination, port, targetPort, user, password } = creationFixture(info);
  const origin = '依赖.来源', target = '依赖.目标';
  const object = (schema: string, name: string) => `${postgresIdentifier(schema)}.${postgresIdentifier(name)}`;
  const [summary, list, label, orders, periods, accounts] = ['汇总', '订单视图', '标签', '订单', '账期', '账户'];
  const namePair = (name: string) => `${object(origin, name)} → ${object(target, name)}`;
  const main = page.getByRole('dialog', { name: structure.title, exact: true });
  const batch = page.getByRole('dialog', { name: compare.title, exact: true });
  const directory = batch.locator('.schema-compare-catalogue-differences');
  const schemaForm = batch.locator('details').filter({ has: page.getByText(compare.schemaScope, { exact: true }) });
  const category = directory.getByLabel(compare.catalogueCategory, { exact: true });
  const queue = batch.getByRole('group', { name: compare.batchTitle, exact: true });
  const review = batch.getByRole('group', { name: compare.batchSql, exact: true });
  const differences = batch.getByRole('group', { name: compare.compareDetails, exact: true });
  const alert = batch.getByRole('alert');
  const include = directory.getByRole('button', { name: compare.includeDependencies, exact: true });
  const applyScope = async () => {
    const apply = schemaForm.getByRole('button', { name: compare.applySchemaScope, exact: true });
    await apply.click();
    await expect(apply).toBeEnabled();
    await expect(batch.getByText(compare.currentSchemaScope(origin, target), { exact: true })).toBeVisible();
    if (await directory.getAttribute('open') === null) await directory.locator('summary').click();
    await category.selectOption('sourceOnly');
    await directory.getByRole('checkbox', { name: `${namePair(summary)} · 视图`, exact: true }).check();
  };
  const expectMissing = async () => {
    expect((await right.query('SELECT array_agg(to_regclass(name)::text) AS actual FROM unnest($1::text[]) items(name)',
      [[orders, periods, list, summary].map(name => object(target, name))])).rows).toEqual([{ actual: [null, null, null, null] }]);
  };
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE SCHEMA ${postgresIdentifier(origin)};
      CREATE TABLE ${object(origin, accounts)}(id int PRIMARY KEY);
      CREATE TABLE ${object(origin, periods)}(id int PRIMARY KEY);
      CREATE TABLE ${object(origin, orders)}(id int PRIMARY KEY, period int REFERENCES ${object(origin, periods)}(id),
        account int REFERENCES ${object(origin, accounts)}(id));
      CREATE VIEW ${object(origin, list)} AS SELECT o.id FROM ${object(origin, orders)} o
        JOIN ${object(origin, periods)} p ON p.id=o.period;
      CREATE VIEW ${object(origin, label)} AS SELECT '源标签'::text AS tag;
      CREATE VIEW ${object(origin, summary)} AS SELECT q.id, s.tag FROM ${object(origin, list)} q
        CROSS JOIN ${object(origin, label)} s`);
    const labelDdl = `CREATE VIEW ${object(target, label)} AS SELECT '保留目标标签'::text AS tag;
      GRANT SELECT ON ${object(target, label)} TO PUBLIC`;
    await right.query(`CREATE SCHEMA ${postgresIdentifier(target)}; CREATE SCHEMA ${postgresIdentifier(origin)};
      CREATE TABLE ${object(target, accounts)}(id int PRIMARY KEY); INSERT INTO ${object(target, accounts)} VALUES(7);
      CREATE VIEW ${object(origin, label)} AS SELECT '误用了原限定名'::text AS tag;
      CREATE SEQUENCE ${object(target, periods)};
      ${labelDdl}`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#426381', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('依赖来源', database, port), profile('依赖目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true })).click();
    await main.getByRole('button', { name: compare.open, exact: true }).click();
    for (const [side, connection, db] of [[compare.source, '依赖来源', database], [compare.target, '依赖目标', destination]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await batch.getByRole('button', { name: compare.load, exact: true }).click();
    await schemaForm.locator('summary').click();
    await schemaForm.getByLabel(compare.sourceSchema, { exact: true }).selectOption(origin);
    await schemaForm.getByLabel(compare.targetSchema, { exact: true }).fill(target);
    await applyScope();
    await include.click();
    await expect(alert).toContainText(compare.unresolvedDependencies);
    await expect(alert).toContainText(object(origin, periods));
    await expect(directory.getByText(compare.selectedObjects(1), { exact: true })).toBeVisible();
    await expect(queue).toHaveCount(0);
    await right.query(`DROP SEQUENCE ${object(target, periods)}`);
    await applyScope();
    await include.click();
    await expect(batch.getByRole('status')).toContainText(compare.dependenciesFound(5));
    await expect(directory.getByText(compare.selectedObjects(6), { exact: true })).toBeVisible();
    await category.selectOption('matched');
    await expect(directory.getByRole('checkbox', { name: `${namePair(label)} · 视图`, exact: true })).toBeChecked();
    await expect(directory.getByRole('checkbox', { name: `${namePair(accounts)} · 表`, exact: true })).toBeChecked();
    await directory.getByRole('button', { name: compare.addCatalogueObjects, exact: true }).click();
    await expect(queue).toContainText(namePair(orders));
    await expect(queue).toContainText(namePair(periods));
    await batch.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText(compare.finished);
    for (const name of [list, summary]) {
      const section = differences.locator(':scope > details').filter({ hasText: namePair(name) });
      await section.locator('summary').click();
      await section.getByRole('checkbox', { name: viewText.actions.create, exact: true }).check();
    }
    const plan = async () => {
      await queue.getByRole('button', { name: compare.batchPlan, exact: true }).click();
      await expect(review.locator('pre')).toContainText(`REFERENCES ${object(target, accounts)}`);
      await expect(review.locator('pre')).toContainText(`REFERENCES ${object(target, periods)}`);
      await expect(review).toContainText(namePair(label));
      await expect(review.locator('pre')).not.toContainText(`CREATE OR REPLACE VIEW ${object(target, label)}`);
      await review.getByLabel(compare.batchConfirm, { exact: true }).fill(destination);
    };
    const apply = () => review.getByRole('button', { name: compare.batchApply, exact: true }).click();
    await plan();
    await expectMissing();
    await right.query(`DROP VIEW ${object(target, label)}; ${labelDdl}`);
    await apply();
    await expect(alert).toContainText(structure.stale);
    await expectMissing();
    const labelState = "SELECT oid::text, relacl::text, pg_get_viewdef(oid) AS definition FROM pg_class WHERE oid=to_regclass($1)";
    const before = (await right.query(labelState, [object(target, label)])).rows;
    await plan();
    await apply();
    await expect(batch.getByRole('status')).toContainText('已同步并核对 4 项结构差异');
    expect((await right.query(labelState, [object(target, label)])).rows).toEqual(before);
    await right.query(`INSERT INTO ${object(target, periods)} VALUES(5); INSERT INTO ${object(target, orders)} VALUES(1,5,7)`);
    expect((await right.query(`SELECT * FROM ${object(target, summary)}`)).rows).toEqual([{ id: 1, tag: '保留目标标签' }]);
    expect((await right.query(`SELECT * FROM ${object(origin, label)}`)).rows).toEqual([{ tag: '误用了原限定名' }]);
    expect(pageErrors).toEqual([]);
    await batch.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});
