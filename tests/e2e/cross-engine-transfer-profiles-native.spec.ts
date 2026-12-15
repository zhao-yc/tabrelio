import { Client } from 'pg';
import mysql from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { mysqlPostgresTransferTitle, postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { crossEngineTransferProfilesZh as profiles, postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 PostgreSQL 和 MySQL／MariaDB 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('重开窗口恢复双向核对和传输方案，目标筛选或键失效时保留原确认', async ({}, info) => {
  test.setTimeout(180000);
  const pgDb = process.env.DBARK_TRANSFER_DATABASE ?? '', mysqlDb = pgDb + '_target';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
  const pgPort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), mysqlPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
    info.config.workers !== 1 || info.retry || !/^tabrelio_xfer_[a-f0-9]{12}$/.test(pgDb) || !/^[a-f0-9]{64}$/.test(password) ||
    (dialect !== 'mysql' && dialect !== 'mariadb') || pgPort === mysqlPort ||
    [pgPort, mysqlPort].some(port => !Number.isInteger(port) || port < 1025 || port > 65535)) throw Error('需要本轮独占回环数据库');
  const { page } = ownedDesktopResources(info);
  const login = { host: '127.0.0.1', user: pgDb, password };
  const pg = new Client({ ...login, database: pgDb, port: pgPort });
  let network: Awaited<ReturnType<typeof mysql.createConnection>> | undefined;
  try {
    await pg.connect();
    network = await mysql.createConnection({ ...login, database: mysqlDb, port: mysqlPort, charset: 'utf8mb4_bin' });
    await pg.query(`CREATE TABLE public.profile_pg_src (id int PRIMARY KEY, ref text, incoming_note text, region text, tag text);
      INSERT INTO public.profile_pg_src VALUES (10,'A','已归档','东区','照合'),(11,'B','应过滤','西区','照合');
      CREATE TABLE public.profile_pg_dst (id int PRIMARY KEY, memo text);
      INSERT INTO public.profile_pg_dst VALUES (1,'待回写');
      CREATE SCHEMA profile_archive;`);
    await network.query(`CREATE TABLE profile_mysql_dst (id int PRIMARY KEY, job_code varchar(30) NOT NULL, memo varchar(40),
      tag varchar(30), phase varchar(30) DEFAULT '活动', UNIQUE KEY profile_business (job_code)) ENGINE=InnoDB`);
    await network.query("INSERT INTO profile_mysql_dst VALUES (100,'A','原值','照合','活动'),(200,'B','应保留','照合','备用')");
    await network.query('CREATE TABLE profile_mysql_src (id int PRIMARY KEY, note varchar(40)) ENGINE=InnoDB');
    await network.query("INSERT INTO profile_mysql_src VALUES (1,'已回写'),(2,'不补入')");
    const logins: ConnectionProfile[] = [
      { ...login, database: pgDb, port: pgPort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
      { ...login, database: mysqlDb, port: mysqlPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
    ];
    const ids = await page.evaluate(async connections => {
      const saved: string[] = [];
      for (const connection of connections) saved.push((await window.dbark.invoke('connections.save', connection)).id);
      return saved;
    }, logins);
    const open = async () => {
      await page.reload();
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
    };
    await open();
    const forward = page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true });
    const reverse = page.getByRole('dialog', { name: mysqlPostgresTransferTitle, exact: true });
    await forward.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await forward.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await forward.getByLabel(text.source + endpoint.database, { exact: true }).selectOption(pgDb);
    await forward.getByLabel(text.target + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await forward.getByLabel(text.source + endpoint.table, { exact: true }).selectOption('"public"."profile_pg_src"');
    await forward.getByLabel(text.target + endpoint.table, { exact: true }).selectOption('profile_mysql_dst');
    await forward.getByLabel(text.targetMode, { exact: true }).selectOption('merge');
    await forward.getByRole('button', { name: text.add, exact: true }).click();
    await forward.getByLabel(`profile_mysql_dst ref ${text.targetField}`, { exact: true }).selectOption('job_code');
    await forward.getByLabel(`profile_mysql_dst incoming_note ${text.targetField}`, { exact: true }).selectOption('memo');
    await forward.getByLabel(`profile_mysql_dst ${text.key}`, { exact: true }).selectOption('profile_business');
    const putRule = async (panel: typeof forward, label: string, column: string, value: string) => {
      const heading = panel.getByText(label, { exact: true });
      await heading.click();
      const rules = heading.locator('..').locator('form.filter-rule-form');
      await rules.getByLabel(zh.table.text009).selectOption(column);
      await rules.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await rules.getByLabel(zh.table.text011).fill(value);
      await rules.locator('button[type="submit"]').click();
    };
    await putRule(forward, text.filter, 'region', '东区');
    await putRule(forward, text.compareTargetFilter, 'phase', '活动');
    await forward.getByText(text.compareKey, { exact: true }).click();
    await forward.getByRole('checkbox', { name: 'ref → job_code', exact: true }).check();
    await forward.getByRole('checkbox', { name: 'tag → tag', exact: true }).check();

    const forwardProfiles = forward.locator('details').filter({ has: page.getByText(profiles.title, { exact: true }) });
    const reverseProfiles = reverse.locator('details').filter({ has: page.getByText(profiles.title, { exact: true }) });
    const save = async (panel: typeof forwardProfiles, name: string) => {
      const heading = panel.getByText(profiles.title, { exact: true });
      if (!await panel.getByLabel(profiles.select, { exact: true }).isVisible()) await heading.click();
      await panel.getByLabel(profiles.name, { exact: true }).fill(name);
      await panel.getByRole('button', { name: profiles.add, exact: true }).click();
      await expect(panel.getByText(profiles.saved, { exact: true })).toBeVisible();
    };
    await save(forwardProfiles, '东区归档');
    await forward.getByLabel(text.direction).selectOption('reverse');
    await reverse.getByLabel(text.mysqlSource + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await reverse.getByLabel(text.postgresTarget + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await reverse.getByLabel(text.mysqlSource + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await reverse.getByLabel(text.postgresTarget + endpoint.database, { exact: true }).selectOption(pgDb);
    await reverse.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption('profile_mysql_src');
    await reverse.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption('"public"."profile_pg_dst"');
    await reverse.getByLabel(text.targetMode, { exact: true }).selectOption('update-existing');
    await reverse.getByRole('button', { name: text.add, exact: true }).click();
    await reverse.getByLabel(`"public"."profile_pg_dst" note ${text.targetField}`, { exact: true }).selectOption('memo');
    await putRule(reverse, text.compareTargetFilter, 'memo', '待回写');
    await reverse.getByText(text.compareKey, { exact: true }).click();
    await reverse.getByRole('checkbox', { name: 'id → id', exact: true }).check();
    await reverse.getByLabel(text.targetMode, { exact: true }).selectOption('create-structure');
    await reverse.getByLabel(text.targetSchema, { exact: true }).selectOption('profile_archive');
    await reverse.getByLabel(text.targetTableName, { exact: true }).fill('profile_shape');
    await reverse.getByRole('button', { name: text.add, exact: true }).click();
    await expect(reverse.getByText(/profile_mysql_src →.*profile_shape/)).toBeVisible();
    await save(reverseProfiles, '月末回写');

    await open();
    await forward.getByText(profiles.title, { exact: true }).click();
    const load = async (panel: typeof forwardProfiles, name: string) => {
      await panel.getByLabel(profiles.select, { exact: true }).selectOption(name);
      await panel.getByRole('button', { name: profiles.apply, exact: true }).click();
    };
    await load(forwardProfiles, '东区归档');
    await expect(forward.getByLabel(`profile_mysql_dst ${text.key}`, { exact: true })).toHaveValue('profile_business');
    await expect(forward.getByLabel(`profile_mysql_dst incoming_note ${text.targetField}`, { exact: true })).toHaveValue('memo');
    const preview = (dialog: typeof forward) => dialog.getByRole('button', { name: text.previewTransfer, exact: true });
    const apply = (dialog: typeof forward) => dialog.getByRole('button', { name: text.applyTransfer, exact: true });
    const compare = async (dialog: typeof forward, counts: string[]) => {
      await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await expect(comparison.getByRole('row').nth(1).getByRole('cell')).toHaveText([...counts, text.openDifferences]);
    };
    await expect(apply(forward)).toHaveCount(0);
    await compare(forward, ['0', '0', '0', '1']);
    await expect(forward.getByText(text.selectedCompareKey(['job_code', 'tag']), { exact: true }).first()).toBeVisible();
    await preview(forward).click();
    await expect(forward.getByText(text.sourceRows(1), { exact: true })).toBeVisible();

    await load(forwardProfiles, '月末回写');
    await expect(reverse.getByLabel(`"public"."profile_pg_dst" note ${text.targetField}`, { exact: true })).toHaveValue('memo');
    await compare(reverse, ['0', '1', '0', '1']);
    await expect(apply(reverse)).toHaveCount(0);
    expect((await network.query('SELECT id,memo FROM profile_mysql_dst ORDER BY id'))[0]).toEqual([
      { id: 100, memo: '原值' }, { id: 200, memo: '应保留' },
    ]);

    await load(reverseProfiles, '东区归档');
    await expect(forward.getByLabel(`profile_mysql_dst ${text.key}`, { exact: true })).toHaveValue('profile_business');
    await preview(forward).click();
    await apply(forward).click();
    await expect(forward.getByRole('status').filter({ hasText: text.committed })).toContainText(text.written(1));
    expect((await network.query('SELECT id,memo FROM profile_mysql_dst ORDER BY id'))[0]).toEqual([
      { id: 100, memo: '已归档' }, { id: 200, memo: '应保留' },
    ]);

    await load(forwardProfiles, '月末回写');
    await expect(reverse.getByText(/profile_mysql_src →.*profile_shape/)).toBeVisible();
    await preview(reverse).click();
    await expect(apply(reverse)).toBeVisible();
    await network.query('ALTER TABLE profile_mysql_dst DROP COLUMN phase');
    await load(reverseProfiles, '东区归档');
    await expect(reverseProfiles.getByRole('alert')).toContainText('已缺少筛选字段「phase」');
    await expect(apply(reverse)).toBeVisible();
    await network.query("ALTER TABLE profile_mysql_dst ADD COLUMN phase varchar(30) DEFAULT '活动'");
    await network.query('ALTER TABLE profile_mysql_dst DROP INDEX profile_business, ADD UNIQUE KEY changed_key (job_code)');
    await load(reverseProfiles, '东区归档');
    await expect(reverseProfiles.getByRole('alert')).toContainText('匹配键「profile_business」已缺失或定义已变化');
    await expect(reverseProfiles.getByRole('button', { name: profiles.reload, exact: true })).toBeVisible();
    await expect(apply(reverse)).toBeVisible();
    await apply(reverse).click();
    await expect(reverse.getByRole('status').filter({ hasText: text.committed })).toContainText(text.created(1, 1));
    expect((await pg.query('SELECT id,memo FROM public.profile_pg_dst ORDER BY id')).rows).toEqual([{ id: 1, memo: '已回写' }]);
    expect((await pg.query('SELECT count(*) FROM profile_archive.profile_shape')).rows).toEqual([{ count: '0' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await network?.end(); await pg.end(); }
  await confirmOwnedDesktopExit(info);
});
