import { Client } from 'pg';
import mysql from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { mysqlPostgresTransferTitle, postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 MySQL／MariaDB 和 PostgreSQL 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('反向批量追加到 PostgreSQL，核对筛选、原值、分区回读和整批回滚', async ({}, info) => {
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
    await target.query("SET TIME ZONE 'UTC'");
    source = await mysql.createConnection({ ...login, database: mysqlDb, port: mysqlPort, charset: 'utf8mb4_bin' });
    const big = '18446744073709551615', amount = '9007199254740993.01234000';
    const note = '🌊中文\t甲\n乙\r尾\\N', marker = "北区\\O'Reilly";
    await source.query("SET SESSION time_zone = '+03:00'");
    await source.query(`CREATE TABLE reverse_parent_out (id BIGINT UNSIGNED PRIMARY KEY, active TINYINT, service_day DATE) ENGINE=InnoDB`);
    await source.query("INSERT INTO reverse_parent_out VALUES (?,1,'2026-12-14')", [big]);
    await source.query(`CREATE TABLE reverse_child_out (event_id INT PRIMARY KEY, parent_id BIGINT UNSIGNED NOT NULL, amount DECIMAL(30,8),
      payload VARBINARY(16), note VARCHAR(100), local_time DATETIME(6), event_time TIMESTAMP(6) NULL, fraction FLOAT, approx DOUBLE,
      region VARCHAR(80), FOREIGN KEY (parent_id) REFERENCES reverse_parent_out(id)) ENGINE=InnoDB`);
    const rows = Array.from({ length: 125 }, (_, i) => [i + 1, big, amount, i === 0 ? Buffer.from('00FF80', 'hex') : Buffer.alloc(0),
      i === 1 ? null : i === 2 ? '' : note, '2026-12-14 12:07:06.000123', '2026-12-14 12:07:06.000123', 0.1, 0.10000000000000002,
      i < 120 ? marker : '其他']);
    await source.query('INSERT INTO reverse_child_out VALUES ?', [rows]);
    await target.query(`CREATE TABLE public.reverse_parent_in (id numeric(20,0) PRIMARY KEY, active boolean, service_day date);
      INSERT INTO public.reverse_parent_in VALUES (10,false,'2001-01-01');
      CREATE TABLE public.reverse_child_in (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, parent_id numeric(20,0) NOT NULL,
        amount numeric(30,8), payload bytea, note varchar(100), local_time timestamp(6), event_time timestamptz(6), fraction real, approx double precision,
        local_note text NOT NULL DEFAULT '默认补齐', FOREIGN KEY (parent_id) REFERENCES public.reverse_parent_in(id) DEFERRABLE INITIALLY DEFERRED)
        PARTITION BY RANGE(id);
      CREATE TABLE public.reverse_first PARTITION OF public.reverse_child_in FOR VALUES FROM (0) TO (100);
      CREATE TABLE public.reverse_last PARTITION OF public.reverse_child_in FOR VALUES FROM (100) TO (1000);
      INSERT INTO public.reverse_child_in(id,parent_id) OVERRIDING SYSTEM VALUE VALUES (120,10);`);
    const profiles: ConnectionProfile[] = [
      { ...login, database: mysqlDb, port: mysqlPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
      { ...login, database: name, port: pgPort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
    ];
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const profile of profiles) saved.push((await window.dbark.invoke('connections.save', profile)).id);
      return saved;
    }, profiles);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
    await page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true }).getByLabel(text.direction).selectOption('reverse');
    const dialog = page.getByRole('dialog', { name: mysqlPostgresTransferTitle, exact: true });
    await dialog.getByLabel(text.mysqlSource + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel(text.postgresTarget + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await dialog.getByLabel(text.mysqlSource + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await dialog.getByLabel(text.postgresTarget + endpoint.database, { exact: true }).selectOption(name);
    for (const [from, to] of [['reverse_child_out', 'reverse_child_in'], ['reverse_parent_out', 'reverse_parent_in']]) {
      await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption(from);
      await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption('"public"."' + to + '"');
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await expect(dialog.getByRole('button', { name: text.remove + ' "public"."' + to + '"', exact: true })).toBeVisible();
    }
    await dialog.getByLabel('"public"."reverse_child_in" event_id ' + text.targetField, { exact: true }).selectOption('id');
    const filter = dialog.locator('details').filter({ hasText: '→ "public"."reverse_child_in"' }).getByText(text.filter, { exact: true });
    await filter.click();
    const form = filter.locator('..').locator('form.filter-rule-form');
    await form.getByLabel(zh.table.text009).selectOption('region');
    await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await form.getByLabel(zh.table.text011).fill(marker);
    await form.locator('button[type="submit"]').click();
    const review = dialog.getByRole('button', { name: text.preview, exact: true });
    const submit = dialog.getByRole('button', { name: text.apply, exact: true });
    const outcome = dialog.getByRole('alert');
    const preview = async () => {
      await review.click();
      await expect.poll(async () => await submit.isVisible() ? text.totalRows(121) : (await outcome.allTextContents()).join('；'), { timeout: 15000 }).toBe(text.totalRows(121));
      const plans = dialog.getByRole('region', { name: text.previewTitle, exact: true });
      await expect(plans).toContainText(text.totalRows(121));
      await expect(plans.locator('tbody tr').first()).toContainText('reverse_parent_out');
    };
    const parentCount = async () => Number((await target.query('SELECT count(*) FROM public.reverse_parent_in')).rows[0].count);
    await preview();
    await source.query("UPDATE reverse_child_out SET note='预览后变化' WHERE event_id=4");
    await submit.click();
    await expect(outcome).toContainText('的记录已变化');
    expect(await parentCount()).toBe(1);

    await preview();
    await target.query("ALTER TABLE public.reverse_child_in ADD extra_note text DEFAULT '补充'");
    await submit.click();
    await expect(outcome).toContainText('定义已变化');
    expect(await parentCount()).toBe(1);

    await preview();
    await submit.click();
    await expect(outcome).toContainText('本批记录均已回滚');
    expect(await parentCount()).toBe(1);
    expect((await target.query('SELECT id FROM public.reverse_child_in')).rows).toEqual([{ id: 120 }]);
    await target.query('DELETE FROM public.reverse_child_in WHERE id=120');
    await target.query('ALTER TABLE public.reverse_child_in ALTER COLUMN amount TYPE numeric(30,4)');
    await preview();
    await submit.click();
    await expect(outcome).toContainText('本批记录均已回滚');
    expect(await parentCount()).toBe(1);
    expect((await target.query('SELECT id FROM public.reverse_child_in')).rows).toEqual([]);

    await target.query('ALTER TABLE public.reverse_child_in ALTER COLUMN amount TYPE numeric(30,8)');
    await preview();
    await submit.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.totalRows(121));
    expect((await target.query('SELECT id::text, active, service_day::text FROM public.reverse_parent_in ORDER BY reverse_parent_in.id')).rows)
      .toEqual([{ id: '10', active: false, service_day: '2001-01-01' }, { id: big, active: true, service_day: '2026-12-14' }]);
    const bytes = (value: number) => { const bits = Buffer.alloc(8); bits.writeDoubleBE(value); return bits.toString('hex'); };
    expect((await target.query(`SELECT id,note,encode(payload,'hex') AS payload,amount::text,local_time::text,event_time::text,
      encode(float8send(fraction::float8),'hex') AS fraction, encode(float8send(approx),'hex') AS approx,local_note,extra_note
      FROM public.reverse_child_in WHERE id<=3 ORDER BY id`)).rows).toEqual([note, null, ''].map((note, i) => ({
        id: i + 1, note, payload: i ? '' : '00ff80', amount, local_time: '2026-12-14 12:07:06.000123', event_time: '2026-12-14 09:07:06.000123+00',
        local_note: '默认补齐', extra_note: '补充', fraction: bytes(Math.fround(0.1)), approx: bytes(0.10000000000000002),
      })));
    expect((await target.query('SELECT count(*) AS n FROM public.reverse_last')).rows).toEqual([{ n: '21' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await source?.end(); await target.end(); }
  await confirmOwnedDesktopExit(info);
});
