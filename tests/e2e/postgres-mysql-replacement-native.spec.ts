import { Client } from 'pg';
import mysql from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { mysqlPostgresTransferTitle, postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresTableTransferZh as replacement } from '../../src/shared/postgresTableTransfer';
import { crossEngineTransferProfilesZh as profileText, postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 PostgreSQL 和 MySQL／MariaDB 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('替换 InnoDB 目标范围，校验陈旧预览、越界写入、外键和空来源', async ({}, info) => {
  test.setTimeout(120000);
  const name = process.env.DBARK_TRANSFER_DATABASE ?? '', targetName = name + '_target';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
  const sourcePort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), targetPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
    info.config.workers !== 1 || info.retry || !/^tabrelio_xfer_[a-f0-9]{12}$/.test(name) || !/^[a-f0-9]{64}$/.test(password) ||
    (dialect !== 'mysql' && dialect !== 'mariadb') || sourcePort === targetPort ||
    [sourcePort, targetPort].some(port => !Number.isInteger(port) || port < 1025 || port > 65535)) throw Error('需要本轮独占回环数据库');
  const { page } = ownedDesktopResources(info);
  const login = { host: '127.0.0.1', user: name, password };
  const source = new Client({ ...login, database: name, port: sourcePort });
  let target: Awaited<ReturnType<typeof mysql.createConnection>> | undefined;
  try {
    await source.connect();
    target = await mysql.createConnection({ ...login, database: targetName, port: targetPort, charset: 'utf8mb4_bin' });
    const db = target;
    await source.query(`
      CREATE TABLE public.refresh_parent_source (id int PRIMARY KEY);
      CREATE TABLE public.refresh_child_source (id int PRIMARY KEY, parent_id int NOT NULL);
      CREATE TABLE public.refresh_scope_source (id int PRIMARY KEY, note text);
      INSERT INTO public.refresh_parent_source VALUES (2);
      INSERT INTO public.refresh_child_source VALUES (20, 2);
      INSERT INTO public.refresh_scope_source VALUES (2, '来源新值');
    `);
    await db.query('CREATE TABLE refresh_parent_target (id INT PRIMARY KEY) ENGINE=InnoDB');
    await db.query(`CREATE TABLE refresh_child_target (id INT PRIMARY KEY, parent_id INT NOT NULL,
      FOREIGN KEY (parent_id) REFERENCES refresh_parent_target(id) ON DELETE RESTRICT) ENGINE=InnoDB`);
    await db.query(`CREATE TABLE refresh_keep_child (id INT PRIMARY KEY,
      FOREIGN KEY (id) REFERENCES refresh_parent_target(id) ON DELETE RESTRICT) ENGINE=InnoDB`);
    await db.query(`CREATE TABLE refresh_scope_target (id INT PRIMARY KEY, note VARCHAR(40),
      bucket VARCHAR(20) NOT NULL DEFAULT 'refresh') ENGINE=InnoDB`);
    await db.query('CREATE TABLE refresh_block_parent (id INT PRIMARY KEY) ENGINE=InnoDB');
    await db.query(`CREATE TABLE refresh_block_child (id INT PRIMARY KEY,
      FOREIGN KEY (id) REFERENCES refresh_block_parent(id) ON DELETE CASCADE) ENGINE=InnoDB`);
    await db.query('INSERT INTO refresh_parent_target VALUES (1)');
    await db.query('INSERT INTO refresh_child_target VALUES (10, 1)');
    await db.query("INSERT INTO refresh_scope_target VALUES (1, '目标旧值', 'refresh'), (9, '其它批次', 'keep'), (200, '范围外', 'refresh')");
    await db.query('INSERT INTO refresh_block_parent VALUES (1)');
    await db.query('INSERT INTO refresh_block_child VALUES (1)');

    const profiles: ConnectionProfile[] = [
      { ...login, database: name, port: sourcePort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
      { ...login, database: targetName, port: targetPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
    ];
    const ids = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const profile of profiles) ids.push((await window.dbark.invoke('connections.save', profile)).id);
      return ids;
    }, profiles);
    await page.reload();
    const configuration = { source: { connectionId: ids[0], database: name }, target: { connectionId: ids[1], database: targetName } };
    const reviewDirect = (table: string) => page.evaluate(({ configuration, table }) => window.dbark.invoke('mysql.dataTransfer.crossPreview', {
      ...configuration, taskId: crypto.randomUUID(), tables: [{ source: '"public"."refresh_parent_source"', target: table,
        mode: 'replace', replacement: { scope: 'all' }, fields: [{ source: 'id', target: 'id' }] }],
    }), { configuration, table });
    await expect(reviewDirect('refresh_block_parent')).rejects.toThrow('可能级联删除');
    const direct = await reviewDirect('refresh_parent_target');
    expect(direct.confirmation).toBe(targetName);
    await expect(page.evaluate(input => window.dbark.invoke('mysql.dataTransfer.crossApply', { ...input, taskId: crypto.randomUUID(), confirmed: true }),
      { ...configuration, previewId: direct.previewId })).rejects.toThrow('目标数据库名称');
    await page.evaluate(previewId => window.dbark.invoke('mysql.dataTransfer.crossRelease', { previewId }), direct.previewId);

    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true });
    await dialog.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await dialog.getByLabel(text.source + endpoint.database, { exact: true }).selectOption(name);
    await dialog.getByLabel(text.target + endpoint.database, { exact: true }).selectOption(targetName);
    await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('replace');
    for (const key of ['child', 'scope', 'parent']) {
      const table = `refresh_${key}_target`;
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(`"public"."refresh_${key}_source"`);
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(table);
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
    const profile = dialog.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    const heading = profile.getByText(profileText.title, { exact: true });
    await heading.click();
    await profile.getByLabel(profileText.name, { exact: true }).fill('刷新目标范围');
    await profile.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profile.getByText(profileText.saved, { exact: true })).toBeVisible();
    await dialog.getByLabel(text.direction).selectOption('reverse');
    await page.getByRole('dialog', { name: mysqlPostgresTransferTitle, exact: true }).getByLabel(text.direction).selectOption('forward');
    if (!await profile.getByLabel(profileText.select, { exact: true }).isVisible()) await heading.click();
    await profile.getByLabel(profileText.select, { exact: true }).selectOption('刷新目标范围');
    await profile.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(profile.getByText(profileText.applied, { exact: true })).toBeVisible();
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
        const row = plan.getByRole('row').filter({ hasText: `refresh_${key}_target` });
        await expect(row.getByRole('cell').last()).toHaveText('1');
      }
      await expect(submit).toBeDisabled();
      await confirmation.fill(targetName);
      await expect(submit).toBeEnabled();
    };
    const scopeRows = async () => (await db.query('SELECT id,note,bucket FROM refresh_scope_target ORDER BY id'))[0];
    const childRows = async () => (await db.query('SELECT id,parent_id FROM refresh_child_target'))[0];
    const outside = [{ id: 9, note: '其它批次', bucket: 'keep' }, { id: 200, note: '范围外', bucket: 'refresh' }];
    await preview(3);
    await confirmation.fill(targetName + ' ');
    await expect(submit).toBeDisabled();
    await confirmation.fill(targetName);
    await db.query("UPDATE refresh_scope_target SET note='预览后修改' WHERE id=1");
    await submit.click();
    await expect(outcome).toContainText('待替换记录已变化');
    const original = [{ id: 1, note: '预览后修改', bucket: 'refresh' }, ...outside];
    expect(await scopeRows()).toEqual(original);

    await source.query("INSERT INTO public.refresh_scope_source VALUES (500, '不在目标范围')");
    await preview(4);
    await submit.click();
    await expect(outcome).toContainText('目标筛选条件失败');
    await expect(outcome).toContainText('本批记录均已回滚');
    expect(await scopeRows()).toEqual(original);
    expect(await childRows()).toEqual([{ id: 10, parent_id: 1 }]);

    await source.query('DELETE FROM public.refresh_scope_source WHERE id=500');
    await preview(3);
    await submit.click();
    const receipt = dialog.getByRole('status').filter({ hasText: text.committed });
    await expect(receipt).toContainText(text.replacementRows(1, 1));
    expect(await childRows()).toEqual([{ id: 20, parent_id: 2 }]);
    const updated = [{ id: 2, note: '来源新值', bucket: 'refresh' }, ...outside];
    expect(await scopeRows()).toEqual(updated);

    await source.query('TRUNCATE public.refresh_child_source, public.refresh_parent_source, public.refresh_scope_source');
    await db.query('INSERT INTO refresh_keep_child VALUES (2)');
    await preview(0);
    await submit.click();
    await expect(outcome).toContainText('本批记录均已回滚');
    expect(await childRows()).toEqual([{ id: 20, parent_id: 2 }]);
    expect(await scopeRows()).toEqual(updated);
    await db.query('DELETE FROM refresh_keep_child WHERE id=2');
    await preview(0);
    await submit.click();
    await expect(receipt).toContainText(text.replacementRows(1, 0));
    expect(await scopeRows()).toEqual(outside);
    expect(await childRows()).toEqual([]);
    expect((await db.query('SELECT id FROM refresh_parent_target'))[0]).toEqual([]);
    expect((await db.query('SELECT id FROM refresh_block_child'))[0]).toEqual([{ id: 1 }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await target?.end(); await source.end(); }
  await confirmOwnedDesktopExit(info);
});
