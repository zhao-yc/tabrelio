import { expect, test as base } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text } from '../../src/shared/postgresStructureCompare';
import { navigationMenuItem } from './navigation-menu';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_PG_POLICY_SYNC_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占的 PostgreSQL 策略同步实例');
test.use({ trace: 'off', screenshot: 'off', video: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('跨库同步 PostgreSQL 行级策略、字段和强制状态并核对真实权限', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const config = (side: 'SOURCE' | 'TARGET') => {
    const key = 'DBARK_PG_POLICY_' + side;
    const port = Number(process.env[key + '_PORT']), database = process.env[key + '_DATABASE'] ?? '';
    const password = process.env[key + '_PASSWORD'] ?? '';
    if (!Number.isInteger(port) || port <= 1024 || port > 65535 || !/^[a-f0-9]{64}$/.test(password))
      throw Error('需要独占回环 PostgreSQL 实例');
    return { host: '127.0.0.1', port, database, user: database, password };
  };
  const origin = config('SOURCE'), destination = config('TARGET');
  const readerPassword = process.env.DBARK_PG_POLICY_READER_PASSWORD ?? '';
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
      info.config.workers !== 1 || info.retry || !/^tabrelio_pg_[a-f0-9]{12}$/.test(origin.database) ||
      destination.database !== origin.database + '_target' || origin.port === destination.port ||
      !/^[a-f0-9]{64}$/.test(readerPassword) || new Set([origin.password, destination.password, readerPassword]).size !== 3)
    throw Error('需要同一轮独占实例和角色');
  const readerRole = origin.database + '_reader', sourceOnlyRole = origin.database + '_local';
  const sourceTable = '"public"."source_rows"', targetTable = '"public"."target_rows"';
  const left = new Client({ ...origin, connectionTimeoutMillis: 5000 });
  const right = new Client({ ...destination, connectionTimeoutMillis: 5000 });
  const reader = new Client({ ...destination, user: readerRole, password: readerPassword, connectionTimeoutMillis: 5000 });
  try {
    await left.connect();
    await right.connect();
    await reader.connect();
    await left.query(`CREATE TABLE ${sourceTable} (
      id integer PRIMARY KEY, tenant integer NOT NULL, visible boolean, extra integer,
      calculated integer GENERATED ALWAYS AS (tenant + 1) STORED);
      CREATE POLICY visible_rows ON ${sourceTable} FOR SELECT TO ${readerRole} USING (tenant=7);
      COMMENT ON POLICY visible_rows ON ${sourceTable} IS '租户可见记录';
      CREATE POLICY limits ON ${sourceTable} AS RESTRICTIVE FOR SELECT TO ${readerRole} USING (visible);
      CREATE POLICY insert_rows ON ${sourceTable} FOR INSERT TO ${readerRole} WITH CHECK (tenant=7 AND extra>0);
      CREATE POLICY no_delete ON ${sourceTable} FOR DELETE TO PUBLIC USING (false);
      CREATE POLICY missing_role ON ${sourceTable} FOR UPDATE TO ${sourceOnlyRole} USING (false);
      CREATE FUNCTION public.accept_tenant(integer) RETURNS boolean LANGUAGE sql AS 'SELECT $1=7';
      CREATE POLICY custom_rule ON ${sourceTable} FOR UPDATE TO ${readerRole} USING (public.accept_tenant(tenant));
      ALTER TABLE ${sourceTable} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${sourceTable} FORCE ROW LEVEL SECURITY`);
    await right.query(`CREATE TABLE ${targetTable} (id integer PRIMARY KEY, tenant integer NOT NULL, visible boolean);
      INSERT INTO ${targetTable} VALUES (1,7,true),(2,9,true),(3,7,false);
      GRANT SELECT,INSERT,DELETE ON ${targetTable} TO ${readerRole};
      CREATE POLICY visible_rows ON ${targetTable} FOR ALL TO ${readerRole} USING (true);
      COMMENT ON POLICY visible_rows ON ${targetTable} IS '旧备注';
      CREATE POLICY limits ON ${targetTable} AS RESTRICTIVE FOR SELECT TO ${readerRole} USING (true);
      COMMENT ON POLICY limits ON ${targetTable} IS '待清理备注';
      CREATE POLICY obsolete ON ${targetTable} FOR SELECT TO PUBLIC USING (true);
      CREATE POLICY kept ON ${targetTable} FOR UPDATE TO PUBLIC USING (false)`);
    const native = async () => (await right.query(`
      SELECT p.oid::text, polname::text AS name, polcmd AS command, polpermissive AS permissive,
       polroles::text AS roles, pg_get_expr(polqual,polrelid) AS using,
       pg_get_expr(polwithcheck,polrelid) AS check, obj_description(p.oid,'pg_policy') AS comment
      FROM pg_policy p WHERE polrelid=$1::regclass ORDER BY polname`, [targetTable])).rows;
    const flags = async () => (await right.query('SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid=$1::regclass', [targetTable])).rows[0];
    const original = await native();
    const profile = (data: typeof origin, name: string): PostgresConnectionProfile =>
      ({ ...data, id: '', name, dialect: 'postgresql', group: '', color: '#123456', rememberPassword: false });
    const connections = [profile(origin, '策略来源'), profile(destination, '策略目标')];
    await page.evaluate(async input => {
      for (const model of input) await window.dbark.invoke('connections.save', model);
    }, connections);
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
    const selection = (name: string) => modal.getByRole('checkbox', { name, exact: true });
    const alert = modal.getByRole('alert'), confirmation = modal.getByLabel(text.confirmation, { exact: true });
    async function preview() {
      await action(text.preview).click();
      await expect(confirmation).toBeVisible();
      await confirmation.fill(destination.database + '.' + targetTable);
    }
    const success = modal.getByRole('status').filter({ hasText: '已同步并核对' });
    await choose(text.source, '策略来源', origin.database, sourceTable);
    await choose(text.target, '策略目标', destination.database, targetTable);
    await action(text.run).click();
    const custom = modal.getByRole('row').filter({ has: page.getByRole('cell', { name: 'custom_rule', exact: true }) });
    await expect(custom).toContainText('自定义函数');
    await expect(custom.getByRole('checkbox')).toHaveCount(0);
    await selection('行级策略 missing_role').check();
    await action(text.preview).click();
    await expect(alert).toContainText('策略角色不存在');
    expect(await native()).toEqual(original);
    await selection('行级策略 missing_role').uncheck();
    await selection('行级策略 insert_rows').check();
    await action(text.preview).click();
    await expect(alert).toContainText('请一并同步策略引用字段 extra');
    await selection('行级策略 insert_rows').uncheck();

    // 只选策略时保留行级安全状态，目标仍沿用原有表级权限。
    await selection('行级策略 limits').check();
    await preview();
    await expect(modal.getByText(/ALTER POLICY "limits"/)).toBeVisible();
    expect(await flags()).toEqual({ enabled: false, forced: false });
    await action(text.apply).click();
    await expect(success).toContainText('1 项');
    expect(await flags()).toEqual({ enabled: false, forced: false });
    const updated = await native();
    expect(updated.find(row => row.name === 'limits')).toMatchObject({
      oid: original.find(row => row.name === 'limits').oid, using: 'visible', comment: null,
    });
    expect((await reader.query(`SELECT id FROM ${targetTable} ORDER BY id`)).rows).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);

    await action(text.run).click();
    const selected = ['字段定义 extra', '字段定义 calculated', '行级策略 visible_rows', '行级策略 insert_rows',
      '行级策略 obsolete', '行级策略 no_delete', '行级安全状态'];
    for (const name of selected) await selection(name).check();
    await preview();
    await expect(modal.getByText(/FORCE ROW LEVEL SECURITY/)).toBeVisible();
    expect(await native()).toEqual(updated);
    expect(await flags()).toEqual({ enabled: false, forced: false });
    await action(text.apply).click();
    await expect(success).toContainText('7 项');
    expect(await flags()).toEqual({ enabled: true, forced: true });
    const final = await native();
    expect(final.map(row => row.name)).toEqual(['insert_rows', 'kept', 'limits', 'no_delete', 'visible_rows']);
    expect(final.find(row => row.name === 'kept')).toEqual(original.find(row => row.name === 'kept'));
    expect(final.find(row => row.name === 'visible_rows')).toMatchObject({ command: 'r', comment: '租户可见记录' });
    expect(final.find(row => row.name === 'no_delete')).toMatchObject({ command: 'd', roles: '{0}' });
    expect((await right.query(`SELECT id FROM ${targetTable}`)).rows).toEqual([]);
    expect((await reader.query(`SELECT id, calculated FROM ${targetTable} ORDER BY id`)).rows).toEqual([{ id: 1, calculated: 8 }]);
    await expect(reader.query(`INSERT INTO ${targetTable}(id,tenant,visible,extra) VALUES (4,9,true,1)`)).rejects.toThrow(/row-level security/i);
    await reader.query(`INSERT INTO ${targetTable}(id,tenant,visible,extra) VALUES (4,7,true,1)`);
    expect((await reader.query(`DELETE FROM ${targetTable} WHERE id=4`)).rowCount).toBe(0);
    expect((await reader.query(`SELECT id, calculated FROM ${targetTable} ORDER BY id`)).rows)
      .toEqual([{ id: 1, calculated: 8 }, { id: 4, calculated: 8 }]);
    await writeFile(info.outputPath('行级策略独立读回.json'), JSON.stringify({ flags: await flags(), policies: final }, null, 2));
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await Promise.allSettled([left.end(), right.end(), reader.end()]);
  }
});
