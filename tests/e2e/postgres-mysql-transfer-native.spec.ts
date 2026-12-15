import { Client } from 'pg';
import mysql from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 PostgreSQL 和 MySQL／MariaDB 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('跨引擎批量追加，核对筛选、分区、字段映射、快照变化和整批回滚', async ({}, info) => {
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
    const note = '甲🚢\t换行\n反斜线\\', region = "北区\\O'Reilly";
    await source.query(`CREATE TABLE public.parent_out (id bigint PRIMARY KEY, active boolean, service_day date);
      INSERT INTO public.parent_out VALUES (9007199254740993,true,'2026-12-14');
      CREATE TABLE public.child_out (event_id int, parent_id bigint, amount numeric(30,8), payload bytea, note text, local_time timestamp(6), region text)
        PARTITION BY RANGE (event_id);
      CREATE TABLE public.child_out_first PARTITION OF public.child_out FOR VALUES FROM (0) TO (100);
      CREATE TABLE public.child_out_last PARTITION OF public.child_out FOR VALUES FROM (100) TO (1000);`);
    await source.query(`INSERT INTO public.child_out SELECT n, 9007199254740993, 9007199254740993.01234000,
      CASE WHEN n = 1 THEN decode('00ff80','hex') ELSE decode('','hex') END,
      CASE WHEN n = 2 THEN NULL WHEN n = 3 THEN '' ELSE $1 END,
      '2026-12-14 09:07:06.000123'::timestamp, CASE WHEN n <= 120 THEN $2 ELSE '其他' END FROM generate_series(1,125) AS n`, [note, region]);
    await target.query('CREATE TABLE parent_in (id BIGINT PRIMARY KEY, active TINYINT, service_day DATE) ENGINE=InnoDB');
    await target.query(`CREATE TABLE child_in (id INT PRIMARY KEY, parent_id BIGINT NOT NULL, amount DECIMAL(30,8), payload VARBINARY(16),
      note VARCHAR(100), local_time DATETIME(6), local_note VARCHAR(40) NOT NULL DEFAULT '默认补齐',
      FOREIGN KEY (parent_id) REFERENCES parent_in(id)) ENGINE=InnoDB`);
    await target.query("INSERT INTO parent_in VALUES (10,0,'2001-01-01')");
    await target.query('INSERT INTO child_in (id,parent_id) VALUES (120,10)');
    await source.query(`CREATE SCHEMA bulk_shadow; CREATE TABLE bulk_shadow.bulk_ambiguous(id int);
      CREATE TABLE public.bulk_ambiguous(id int); CREATE TABLE public.bulk_alpha(id int PRIMARY KEY);
      CREATE TABLE public.bulk_beta(id int PRIMARY KEY); INSERT INTO public.bulk_alpha VALUES(31); INSERT INTO public.bulk_beta VALUES(42)`);
    for (const name of ['bulk_ambiguous', 'bulk_alpha', 'bulk_beta'])
      await target.query('CREATE TABLE ?? (id INT PRIMARY KEY) ENGINE=InnoDB', [name]);
    const profiles: ConnectionProfile[] = [
      { ...login, database: name, port: sourcePort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
      { ...login, database: targetName, port: targetPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
    ];
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const profile of profiles) saved.push((await window.dbark.invoke('connections.save', profile)).id);
      return saved;
    }, profiles);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true });
    await dialog.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await dialog.getByLabel(text.source + endpoint.database, { exact: true }).selectOption(name);
    await dialog.getByLabel(text.target + endpoint.database, { exact: true }).selectOption(targetName);
    await dialog.getByRole('button', { name: text.suggestPairs, exact: true }).click();
    const suggested = dialog.getByRole('group', { name: text.suggestedPairs, exact: true });
    const suggestionError = dialog.getByRole('alert');
    await expect(suggested.or(suggestionError).first()).toBeVisible();
    expect(await suggestionError.allTextContents()).toEqual([]);
    const filterCandidates = suggested.getByRole('searchbox', { name: text.filterPairs, exact: true });
    await filterCandidates.fill('"public"."bulk_');
    await expect(suggested.getByRole('checkbox')).toHaveCount(2);
    await expect(suggested.getByText('bulk_ambiguous')).toHaveCount(0);
    await filterCandidates.fill('"public"."bulk_alpha"');
    await suggested.getByRole('button', { name: text.selectMatchingPairs, exact: true }).click();
    await filterCandidates.fill('"public"."bulk_beta"');
    await suggested.getByRole('button', { name: text.selectMatchingPairs, exact: true }).click();
    await suggested.getByRole('button', { name: text.addSuggestedPairs(2), exact: true }).click();
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.getByRole('region', { name: text.previewTitle })).toContainText(text.totalRows(2));
    await dialog.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText(text.committed);
    expect((await target.query('SELECT id FROM bulk_alpha UNION ALL SELECT id FROM bulk_beta ORDER BY id'))[0]).toEqual([{ id: 31 }, { id: 42 }]);
    for (const name of ['bulk_alpha', 'bulk_beta']) await dialog.getByRole('button', { name: text.remove + ' ' + name, exact: true }).click();
    for (const [from, to] of [['child_out', 'child_in'], ['parent_out', 'parent_in']]) {
      const sourceTable = dialog.getByLabel(text.source + endpoint.table, { exact: true });
      await sourceTable.selectOption('"public"."' + from + '"');
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(to);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await expect(dialog.getByRole('button', { name: text.remove + ' ' + to })).toBeVisible();
    }
    await dialog.getByLabel('child_in event_id ' + text.targetField, { exact: true }).selectOption('id');
    const child = dialog.locator('details').filter({ hasText: '→ child_in' });
    const filter = child.getByText(text.filter, { exact: true });
    await filter.click();
    const filterForm = filter.locator('..').locator('form.filter-rule-form');
    await filterForm.getByLabel(zh.table.text009).selectOption('region');
    await filterForm.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await filterForm.getByLabel(zh.table.text011).fill(region);
    await filterForm.locator('button[type="submit"]').click();
    // 独立 IPC 预览核对父表顺序、一次性确认及真实的回滚回执，其余流程走界面。
    const tasks = await page.evaluate(async ({ ids, name, targetName, region }) => {
      const source = { connectionId: ids[0], database: name }, target = { connectionId: ids[1], database: targetName };
      const fields = ['parent_id', 'amount', 'payload', 'note', 'local_time'].map(name => ({ source: name, target: name }));
      const preview = await window.dbark.invoke('mysql.dataTransfer.crossPreview', { source, target, taskId: crypto.randomUUID(), tables: [
        { source: '"public"."child_out"', target: 'child_in', fields: [{ source: 'event_id', target: 'id' }, ...fields],
          filter: { mode: 'all', rules: [{ column: 'region', operator: '=', value: region }] } },
        { source: '"public"."parent_out"', target: 'parent_in', fields: ['id', 'active', 'service_day'].map(name => ({ source: name, target: name })) },
      ] });
      return { source, target, preview };
    }, { ids, name, targetName, region });
    expect(tasks.preview.tables.map(table => [table.target, table.records])).toEqual([['parent_in', 1], ['child_in', 120]]);
    const apply = () => page.evaluate(({ source, target, preview }) => window.dbark.invoke('mysql.dataTransfer.crossApply',
      { source, target, taskId: crypto.randomUUID(), previewId: preview.previewId, confirmed: true }), tasks);
    expect(await apply()).toMatchObject({ status: 'rolledBack' });
    await expect(apply()).rejects.toThrow('预览已失效');
    expect((await target.query('SELECT COUNT(*) AS n FROM parent_in'))[0]).toEqual([{ n: 1 }]);
    expect((await target.query('SELECT id FROM child_in'))[0]).toEqual([{ id: 120 }]);
    await target.query('DELETE FROM child_in WHERE id = 120');
    const review = dialog.getByRole('button', { name: text.preview, exact: true });
    const submit = dialog.getByRole('button', { name: text.apply, exact: true });
    await review.click();
    await expect(dialog.getByRole('region', { name: text.previewTitle })).toContainText(text.totalRows(121));
    await source.query("UPDATE public.child_out SET note='预览后变化' WHERE event_id=4");
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText('的记录已变化');
    expect((await target.query('SELECT COUNT(*) AS n FROM parent_in'))[0]).toEqual([{ n: 1 }]);
    await review.click();
    await expect(submit).toBeEnabled();
    await target.query("ALTER TABLE child_in ADD COLUMN extra_text VARCHAR(20) DEFAULT '变化'");
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText('目标表定义已变化');
    await review.click();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.totalRows(121));
    expect((await target.query("SELECT CAST(id AS CHAR) AS id, active, CAST(service_day AS CHAR) AS day FROM parent_in ORDER BY parent_in.id"))[0])
      .toEqual([{ id: '10', active: 0, day: '2001-01-01' }, { id: '9007199254740993', active: 1, day: '2026-12-14' }]);
    expect((await target.query(`SELECT id, note, HEX(payload) AS payload, CAST(amount AS CHAR) AS amount, CAST(local_time AS CHAR) AS local_time,
      local_note, extra_text FROM child_in WHERE id <= 3 ORDER BY id`))[0]).toEqual(
      [note, null, ''].map((note, index) => ({ id: index + 1, note, payload: index ? '' : '00FF80', amount: '9007199254740993.01234000',
        local_time: '2026-12-14 09:07:06.000123', local_note: '默认补齐', extra_text: '变化' })));
    expect((await target.query('SELECT COUNT(*) AS n FROM child_in'))[0]).toEqual([{ n: 120 }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await target?.end(); await source.end(); }
  await confirmOwnedDesktopExit(info);
});
