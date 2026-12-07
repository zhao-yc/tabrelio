import { expect, test as base } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text } from '../../src/shared/postgresStructureCompare';
import { navigationMenuItem } from './navigation-menu';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_PG_TRIGGER_SYNC_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占 PostgreSQL 触发器同步实例');
test.use({ trace: 'off', screenshot: 'off', video: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('同步 PostgreSQL 普通触发器并核对函数、字段和触发模式', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const config = (side: 'SOURCE' | 'TARGET') => {
    const key = 'DBARK_PG_TRIGGER_' + side;
    const port = Number(process.env[key + '_PORT']);
    const database = process.env[key + '_DATABASE'] ?? '', password = process.env[key + '_PASSWORD'] ?? '';
    if (!Number.isInteger(port) || port <= 1024 || port > 65535 || !/^[a-f0-9]{64}$/.test(password))
      throw Error('需要独占回环 PostgreSQL 实例');
    return { host: '127.0.0.1', port, database, user: database, password };
  };
  const origin = config('SOURCE'), destination = config('TARGET');
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
      info.config.workers !== 1 || info.retry || !/^tabrelio_pg_[a-f0-9]{12}$/.test(origin.database) ||
      destination.database !== origin.database + '_target' || origin.port === destination.port || origin.password === destination.password)
    throw Error('需要两端同一轮的独占测试范围');
  const left = new Client({ ...origin, connectionTimeoutMillis: 5000 });
  const right = new Client({ ...destination, connectionTimeoutMillis: 5000 });
  const sourceTable = '"public"."source_rows"', targetTable = '"public"."target_rows"';
  const functionSql = `CREATE OR REPLACE FUNCTION public.mirror_note() RETURNS trigger
    LANGUAGE plpgsql AS $$ BEGIN NEW.note := TG_ARGV[0] || ':' || COALESCE(NEW.note, ''); RETURN NEW; END; $$`;
  const sourceProfile = '触发器来源', targetProfile = '触发器目标';
  try {
    for (const client of [left, right]) {
      await client.connect();
      await client.query(functionSql);
    }
    await left.query(`CREATE FUNCTION public.accept_note(text) RETURNS boolean LANGUAGE sql AS 'SELECT $1 IS NOT NULL';
      CREATE TABLE ${sourceTable} (id integer PRIMARY KEY, note text, flag integer, extra text);
      CREATE TRIGGER created BEFORE UPDATE OF extra ON ${sourceTable} FOR EACH ROW
        WHEN (NEW.extra IS NOT NULL) EXECUTE FUNCTION public.mirror_note('补建');
      CREATE TRIGGER replaced BEFORE INSERT OR UPDATE OF note ON ${sourceTable} FOR EACH ROW
        WHEN (NEW.flag > 0) EXECUTE FUNCTION public.mirror_note('中''文');
      ALTER TABLE ${sourceTable} ENABLE ALWAYS TRIGGER replaced;
      COMMENT ON TRIGGER replaced ON ${sourceTable} IS '来源备注';
      CREATE TRIGGER mode_only BEFORE UPDATE OF flag ON ${sourceTable} FOR EACH ROW EXECUTE FUNCTION public.mirror_note('模式');
      ALTER TABLE ${sourceTable} ENABLE REPLICA TRIGGER mode_only;
      CREATE TRIGGER kept BEFORE UPDATE OF flag ON ${sourceTable} FOR EACH ROW EXECUTE FUNCTION public.mirror_note('请保留目标');
      ALTER TABLE ${sourceTable} DISABLE TRIGGER kept;
      CREATE TRIGGER custom_rule BEFORE INSERT ON ${sourceTable} FOR EACH ROW
        WHEN (public.accept_note(NEW.note)) EXECUTE FUNCTION public.mirror_note('外部依赖')`);
    await right.query(`CREATE TABLE ${targetTable} (id integer PRIMARY KEY, note text, flag integer);
      INSERT INTO ${targetTable} VALUES (1,'原记录',1);
      CREATE TRIGGER replaced BEFORE UPDATE OF note ON ${targetTable} FOR EACH ROW EXECUTE FUNCTION public.mirror_note('旧版');
      CREATE TRIGGER mode_only BEFORE UPDATE OF flag ON ${targetTable} FOR EACH ROW EXECUTE FUNCTION public.mirror_note('模式');
      COMMENT ON TRIGGER mode_only ON ${targetTable} IS '待清理备注';
      CREATE TRIGGER kept BEFORE UPDATE OF flag ON ${targetTable} FOR EACH ROW EXECUTE FUNCTION public.mirror_note('请保留目标');
      CREATE TRIGGER obsolete BEFORE DELETE ON ${targetTable} FOR EACH ROW EXECUTE FUNCTION public.mirror_note('待移除')`);
    const profile = (data: typeof origin, name: string): PostgresConnectionProfile =>
      ({ ...data, id: '', name, dialect: 'postgresql', group: '', color: '#123456', rememberPassword: false });
    for (const model of [profile(origin, sourceProfile), profile(destination, targetProfile)])
      await page.evaluate(input => window.dbark.invoke('connections.save', input), model);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true }, () => {
      const current = runtime.ownedDesktopResources(info);
      if (current.page !== page || current.application !== application || current.closed) throw Error('结构同步窗口归属已变化');
    })).click();
    const modal = page.getByRole('dialog', { name: text.title, exact: true });
    const choose = async (side: string, label: string, database: string, table: string) => {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(database);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(table);
    };
    const action = (name: string) => modal.getByRole('button', { name, exact: true });
    const check = (name: string) => modal.getByRole('checkbox', { name, exact: true }).check();
    const alert = modal.getByRole('alert');
    const confirmation = modal.getByLabel(text.confirmation, { exact: true });
    const readTriggers = async () => (await right.query(`
      SELECT t.oid::text, tgname::text AS name, tgenabled AS mode, pg_get_triggerdef(t.oid) AS ddl,
        obj_description(t.oid, 'pg_trigger') AS comment
      FROM pg_trigger t WHERE tgrelid=$1::regclass AND NOT tgisinternal ORDER BY tgname`, [targetTable])).rows;
    const before = await readTriggers();
    await choose(text.source, sourceProfile, origin.database, sourceTable);
    await choose(text.target, targetProfile, destination.database, targetTable);
    await action(text.run).click();
    const custom = modal.getByRole('row').filter({ has: page.getByRole('cell', { name: 'custom_rule', exact: true }) });
    await expect(custom).toContainText('自定义依赖');
    await expect(custom.getByRole('checkbox')).toHaveCount(0);
    await check('触发器 created');
    await action(text.preview).click();
    await expect(alert).toContainText('请一并同步触发器引用字段 extra');
    expect(await readTriggers()).toEqual(before);

    const selected = ['触发器 created', '触发器 replaced', '触发器 mode_only', '触发器 obsolete', '字段定义 extra'];
    for (const name of selected.slice(1)) await check(name);
    async function preview() {
      await action(text.preview).click();
      await expect(confirmation).toBeVisible();
      await expect(modal.getByText(/CREATE OR REPLACE TRIGGER "replaced"/)).toBeVisible();
      await expect(modal.getByText(/ENABLE REPLICA TRIGGER "mode_only"/)).toBeVisible();
      await confirmation.fill(destination.database + '.' + targetTable);
    }
    await preview();
    // 替换函数正文不会改变 OID，仍须撤销已经生成的同步预览。
    await right.query(functionSql.replace("|| ':' ||", "|| '/变化/' ||"));
    await action(text.apply).click();
    await expect(alert).toContainText(text.stale);
    expect(await readTriggers()).toEqual(before);
    await action(text.run).click();
    for (const name of selected) await check(name);
    await action(text.preview).click();
    await expect(alert).toContainText('目标触发器函数定义与来源不同');
    expect(await readTriggers()).toEqual(before);

    await right.query(functionSql);
    await action(text.run).click();
    for (const name of selected) await check(name);
    await preview();
    expect(await readTriggers()).toEqual(before);
    await action(text.apply).click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('5 项');
    const after = await readTriggers();
    expect(after.map(row => [row.name, row.mode, row.comment])).toEqual([
      ['created', 'O', null], ['kept', 'O', null], ['mode_only', 'R', null], ['replaced', 'A', '来源备注'],
    ]);
    expect(after[1]).toEqual(before.find(row => row.name === 'kept'));
    expect(after[2].oid).toBe(before.find(row => row.name === 'mode_only').oid);
    expect(after[3].oid).toBe(before.find(row => row.name === 'replaced').oid);
    expect((await right.query(`SELECT note, extra FROM ${targetTable} WHERE id=1`)).rows).toEqual([{ note: '原记录', extra: null }]);
    expect((await right.query(`INSERT INTO ${targetTable} VALUES (2,'新值',1,NULL),(3,'条件不符',0,NULL) RETURNING note`)).rows)
      .toEqual([{ note: "中'文:新值" }, { note: '条件不符' }]);
    expect((await right.query(`UPDATE ${targetTable} SET extra='有值' WHERE id=1 RETURNING note`)).rows).toEqual([{ note: '补建:原记录' }]);
    expect((await right.query(`UPDATE ${targetTable} SET flag=2 WHERE id=1 RETURNING note`)).rows).toEqual([{ note: '请保留目标:补建:原记录' }]);
    await writeFile(info.outputPath('触发器独立读回.json'), JSON.stringify(after, null, 2));
    await action(text.run).click();
    await expect(modal.getByRole('checkbox', { name: '触发器 replaced', exact: true })).toHaveCount(0);
    await expect(modal.getByRole('checkbox', { name: '触发器 kept', exact: true })).toBeVisible();
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await Promise.allSettled([left.end(), right.end()]);
  }
});
