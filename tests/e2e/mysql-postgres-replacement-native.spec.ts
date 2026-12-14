import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import mysql from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { mysqlPostgresTransferTitle, postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresTableTransferZh as replacement } from '../../src/shared/postgresTableTransfer';
import { postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 MySQL／MariaDB 和 PostgreSQL 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('替换 PostgreSQL 目标记录，要求确认并复核范围，按外键顺序提交或整批回滚', async ({}, info) => {
  test.setTimeout(120000);
  const name = process.env.DBARK_TRANSFER_DATABASE ?? '', mysqlDb = name + '_target';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
  const pgPort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), mysqlPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
    info.config.workers !== 1 || info.retry || !/^tabrelio_xfer_[a-f0-9]{12}$/.test(name) || !/^[a-f0-9]{64}$/.test(password) ||
    (dialect !== 'mysql' && dialect !== 'mariadb') || pgPort === mysqlPort ||
    [pgPort, mysqlPort].some(port => !Number.isInteger(port) || port < 1025 || port > 65535)) throw Error('需要本轮独占回环数据库');
  const { page } = ownedDesktopResources(info);
  const login = { host: '127.0.0.1', user: name, password };
  const target = new Client({ ...login, database: name, port: pgPort });
  let source: Awaited<ReturnType<typeof mysql.createConnection>> | undefined;
  try {
    await target.connect();
    source = await mysql.createConnection({ ...login, database: mysqlDb, port: mysqlPort, charset: 'utf8mb4_bin' });
    await source.query('CREATE TABLE replace_parent_in (id int PRIMARY KEY) ENGINE=InnoDB');
    await source.query('CREATE TABLE replace_child_in (id int PRIMARY KEY, parent_id int NOT NULL) ENGINE=InnoDB');
    await source.query('CREATE TABLE replace_scope_in (id int PRIMARY KEY, note varchar(30)) ENGINE=InnoDB');
    await source.query('CREATE TABLE replace_update_in (id int PRIMARY KEY, reference int NOT NULL) ENGINE=InnoDB');
    await source.query('INSERT INTO replace_update_in VALUES (1, 11)');
    await source.query('INSERT INTO replace_parent_in VALUES (2)');
    await source.query('INSERT INTO replace_child_in VALUES (20, 2)');
    await source.query("INSERT INTO replace_scope_in VALUES (2, '来源新值')");
    await target.query(`
      CREATE TABLE public.replace_parent_out (id int PRIMARY KEY);
      CREATE TABLE public.replace_child_out (id int PRIMARY KEY, parent_id int NOT NULL REFERENCES public.replace_parent_out ON DELETE RESTRICT);
      CREATE TABLE public.replace_scope_out (id int PRIMARY KEY, note text, bucket text NOT NULL DEFAULT 'refresh');
      CREATE TABLE public.replace_block_parent (id int PRIMARY KEY, reference int NOT NULL DEFAULT 1 UNIQUE);
      CREATE TABLE public.replace_block_child (id int PRIMARY KEY REFERENCES public.replace_block_parent (reference) ON DELETE CASCADE ON UPDATE CASCADE);
      INSERT INTO public.replace_parent_out VALUES (1);
      INSERT INTO public.replace_child_out VALUES (10, 1);
      INSERT INTO public.replace_scope_out VALUES (1, '目标旧值', 'refresh'), (9, '其它批次', 'keep'), (200, '范围外', 'refresh');
      INSERT INTO public.replace_block_parent VALUES (1, 1);
      INSERT INTO public.replace_block_child VALUES (1);
    `);
    const profiles: ConnectionProfile[] = [
      { ...login, database: mysqlDb, port: mysqlPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
      { ...login, database: name, port: pgPort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
    ];
    const [mysqlId, pgId] = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const profile of profiles) ids.push((await window.dbark.invoke('connections.save', profile)).id);
      return ids;
    }, profiles);
    await page.reload();
    const configuration = {
      direction: 'mysql-to-postgres' as const,
      source: { connectionId: mysqlId, database: mysqlDb }, target: { connectionId: pgId, database: name },
    };
    const request = (table: string) => ({ ...configuration, taskId: randomUUID(), tables: [{
      source: 'replace_parent_in', target: table, mode: 'replace' as const, replacement: { scope: 'all' as const },
      fields: [{ source: 'id', target: 'id' }],
    }] });
    await expect(page.evaluate(input => window.dbark.invoke('mysql.dataTransfer.crossPreview', input),
      request('"public"."replace_block_parent"'))).rejects.toThrow('可能级联删除');
    const mixed = request('"public"."replace_parent_out"');
    await expect(page.evaluate(input => window.dbark.invoke('mysql.dataTransfer.crossPreview', input), {
      ...mixed, tables: [...mixed.tables, { source: 'replace_update_in', target: '"public"."replace_block_parent"', mode: 'update-existing' as const,
        fields: [{ source: 'id', target: 'id' }, { source: 'reference', target: 'reference' }] }],
    })).rejects.toThrow('按键传输需要当前写入方式允许的完整、非空、立即生效的唯一键');
    const direct = await page.evaluate(input => window.dbark.invoke('mysql.dataTransfer.crossPreview', input),
      request('"public"."replace_parent_out"'));
    expect(direct.confirmation).toBe(name);
    await expect(page.evaluate(input => window.dbark.invoke('mysql.dataTransfer.crossApply', input),
      { ...configuration, previewId: direct.previewId, taskId: randomUUID(), confirmed: true as const })).rejects.toThrow('目标数据库名称');
    await page.evaluate(previewId => window.dbark.invoke('mysql.dataTransfer.crossRelease', { previewId }), direct.previewId);

    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
    await page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true }).getByLabel(text.direction).selectOption('reverse');
    const dialog = page.getByRole('dialog', { name: mysqlPostgresTransferTitle, exact: true });
    await dialog.getByLabel(text.mysqlSource + endpoint.connection, { exact: true }).selectOption(mysqlId);
    await dialog.getByLabel(text.postgresTarget + endpoint.connection, { exact: true }).selectOption(pgId);
    await dialog.getByLabel(text.mysqlSource + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await dialog.getByLabel(text.postgresTarget + endpoint.database, { exact: true }).selectOption(name);
    await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('replace');
    for (const key of ['child', 'scope', 'parent']) {
      const table = `"public"."replace_${key}_out"`;
      await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption(`replace_${key}_in`);
      await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const pair = dialog.locator('details').filter({ has: page.getByRole('button', { name: `${text.remove} ${table}`, exact: true }) });
      await pair.getByLabel(replacement.targetScope, { exact: true }).selectOption(key === 'scope' ? 'filtered' : 'all');
    }
    await dialog.getByText(replacement.targetFilter, { exact: true }).click();
    const form = dialog.getByText(replacement.targetFilter, { exact: true }).locator('..').locator('form.filter-rule-form');
    for (const [field, operator, value] of [['id', '<', '100'], ['bucket', '=', 'refresh']]) {
      await form.getByLabel(zh.table.text009).selectOption(field);
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption(operator);
      await form.getByLabel(zh.table.text011).fill(value);
      await form.locator('button[type="submit"]').click();
    }
    const review = dialog.getByRole('button', { name: text.previewTransfer, exact: true });
    const submit = dialog.getByRole('button', { name: text.applyReplace, exact: true });
    const confirmation = dialog.getByLabel(text.replaceConfirmation, { exact: true });
    const outcome = dialog.getByRole('alert');
    const preview = async (records: number) => {
      await review.click();
      await expect.poll(async () => await submit.isVisible() ? '已预览' : (await outcome.allTextContents()).join('；'), { timeout: 15000 }).toBe('已预览');
      const plan = dialog.getByRole('region', { name: text.previewTransfer, exact: true });
      await expect(plan).toContainText(text.sourceRows(records));
      for (const key of ['parent', 'child', 'scope']) {
        const row = plan.getByRole('row').filter({ hasText: `replace_${key}_in` });
        await expect(row.getByRole('cell').last()).toHaveText('1');
      }
      await expect(submit).toBeDisabled();
      await confirmation.fill(name);
      await expect(submit).toBeEnabled();
    };
    const scopeIds = async () => (await target.query('SELECT id FROM public.replace_scope_out ORDER BY id')).rows.map(row => row.id);
    const childRows = async () => (await target.query('SELECT id,parent_id FROM public.replace_child_out')).rows;
    await preview(3);
    await confirmation.fill(name + ' ');
    await expect(submit).toBeDisabled();
    await confirmation.fill(name);
    await target.query("UPDATE public.replace_scope_out SET note='预览后修改' WHERE id=1");
    await submit.click();
    await expect(outcome).toContainText('待替换记录已变化');
    expect(await scopeIds()).toEqual([1, 9, 200]);
    expect(await childRows()).toEqual([{ id: 10, parent_id: 1 }]);

    await source.query("INSERT INTO replace_scope_in VALUES (500, '不在目标范围')");
    await preview(4);
    await submit.click();
    await expect(outcome).toContainText('目标筛选');
    await expect(outcome).toContainText('本批记录均已回滚');
    expect(await scopeIds()).toEqual([1, 9, 200]);
    expect(await childRows()).toEqual([{ id: 10, parent_id: 1 }]);

    await source.query('DELETE FROM replace_scope_in WHERE id=500');
    await preview(3);
    await submit.click();
    const receipt = dialog.getByRole('status').filter({ hasText: text.committed });
    await expect(receipt).toContainText(text.replacementRows(1, 1));
    expect(await childRows()).toEqual([{ id: 20, parent_id: 2 }]);
    expect((await target.query('SELECT id,note,bucket FROM public.replace_scope_out ORDER BY id')).rows).toEqual([
      { id: 2, note: '来源新值', bucket: 'refresh' }, { id: 9, note: '其它批次', bucket: 'keep' }, { id: 200, note: '范围外', bucket: 'refresh' },
    ]);

    for (const table of ['replace_child_in', 'replace_parent_in', 'replace_scope_in']) await source.query('DELETE FROM ??', [table]);
    await preview(0);
    await submit.click();
    await expect(receipt).toContainText(text.replacementRows(1, 0));
    expect(await scopeIds()).toEqual([9, 200]);
    expect(await childRows()).toEqual([]);
    expect((await target.query('SELECT id FROM public.replace_parent_out')).rows).toEqual([]);
    expect((await target.query('SELECT id FROM public.replace_block_child')).rows).toEqual([{ id: 1 }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await source?.end(); await target.end(); }
  await confirmOwnedDesktopExit(info);
});
