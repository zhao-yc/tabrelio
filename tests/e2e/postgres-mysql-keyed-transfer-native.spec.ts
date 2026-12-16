import { Client } from 'pg';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 PostgreSQL 和 MySQL／MariaDB 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('正向混合追加及按键写入，核对目标排序规则、原值、失效预览和整批回滚', async ({}, info) => {
  test.setTimeout(150000);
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
    await source.query(`CREATE TABLE public.fm_merge_src (id int, area text, item double precision, amount numeric(24,6));
      INSERT INTO public.fm_merge_src VALUES (11,'North',0.125,9007199254740993.012345),(12,'South',0.125,2.123456);
      CREATE TABLE public.fm_update_src (id int, note text);
      INSERT INTO public.fm_update_src VALUES (1,'新值'),(2,'未配对');
      CREATE TABLE public.fm_skip_src (id int, note text);
      INSERT INTO public.fm_skip_src VALUES (1,'新值'),(2,'新增');
      CREATE TABLE public.fm_append_src (id int PRIMARY KEY);
      INSERT INTO public.fm_append_src VALUES (3);
      CREATE TABLE public.fm_ref_src (id int PRIMARY KEY, computed int);`);
    await target.query(`CREATE TABLE fm_merge_dst (id int AUTO_INCREMENT PRIMARY KEY, area varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
      item double NOT NULL, amount decimal(24,6), UNIQUE KEY fm_business (area,item)) ENGINE=InnoDB`);
    await target.query("INSERT INTO fm_merge_dst VALUES (99,NULL,0.125,8),(100,'NORTH',0.125,1)");
    await target.query("CREATE TABLE fm_update_dst (id int PRIMARY KEY, note varchar(30) CHECK (note <> '拒绝'), local_note varchar(40) NOT NULL, UNIQUE KEY uq_note(note)) ENGINE=InnoDB");
    await target.query("INSERT INTO fm_update_dst VALUES (1,'原值','保留')");
    await target.query('CREATE TABLE fm_skip_dst (id int PRIMARY KEY, note varchar(30)) ENGINE=InnoDB');
    await target.query("INSERT INTO fm_skip_dst VALUES (1,'原值')");
    await target.query('CREATE TABLE fm_append_dst (id int PRIMARY KEY) ENGINE=InnoDB');
    await target.query('INSERT INTO fm_append_dst VALUES (30)');
    await target.query('CREATE TABLE fm_ref_dst (id INT PRIMARY KEY, computed INT GENERATED ALWAYS AS (id + 1) STORED) ENGINE=InnoDB');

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
    for (const table of ['merge', 'update', 'skip', 'append', 'ref']) {
      if (table === 'ref') await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('reference');
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(`"public"."fm_${table}_src"`);
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(`fm_${table}_dst`);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await expect(dialog.getByRole('button', { name: `${text.remove} fm_${table}_dst`, exact: true })).toBeVisible();
    }
    const pairMode = (table: string) => dialog.getByLabel(`fm_${table}_dst ${text.targetMode}`, { exact: true });
    const batchMode = dialog.getByLabel(text.batchWriteMode, { exact: true });
    await batchMode.selectOption('merge');
    await dialog.getByRole('button', { name: text.applyBatchWriteMode(4), exact: true }).click();
    for (const table of ['merge', 'update', 'skip', 'append']) await expect(pairMode(table)).toHaveValue('merge');
    await expect(pairMode('ref')).toHaveValue('reference');
    await pairMode('ref').selectOption('append');
    await expect(dialog.getByRole('alert')).toContainText('computed');
    await expect(pairMode('ref')).toHaveValue('reference');
    await dialog.getByLabel(`fm_ref_dst computed ${text.targetField}`, { exact: true }).selectOption('');
    await pairMode('ref').selectOption('append');
    await expect(pairMode('ref')).toHaveValue('append');
    await dialog.getByRole('button', { name: text.remove + ' fm_ref_dst', exact: true }).click();
    await pairMode('update').selectOption('update-existing');
    await pairMode('skip').selectOption('skip-existing');
    await pairMode('append').selectOption('append');
    await dialog.getByLabel('fm_merge_dst ' + text.key, { exact: true }).selectOption('fm_business');
    const review = dialog.getByRole('button', { name: text.previewTransfer, exact: true });
    const submit = dialog.getByRole('button', { name: text.applyTransfer, exact: true });
    const outcome = dialog.getByRole('alert');
    const preview = async () => {
      await review.click();
      await expect.poll(async () => await submit.isVisible() ? '已预览' : (await outcome.allTextContents()).join('；'), { timeout: 15000 }).toBe('已预览');
      const plan = dialog.getByRole('region', { name: text.previewTransfer, exact: true });
      await expect(plan.getByRole('row').filter({ hasText: 'fm_merge_src' })).toContainText('fm_business · 新增 1 · 更新 1');
      await expect(plan.getByRole('row').filter({ hasText: 'fm_update_src' })).toContainText('更新 1 · 跳过已存在 0 · 跳过未匹配 1');
      await expect(plan.getByRole('row').filter({ hasText: 'fm_skip_src' })).toContainText('新增 1 · 更新 0 · 跳过已存在 1');
    };
    const merged = async () => (await target!.query('SELECT id,area,CAST(amount AS CHAR) AS amount FROM fm_merge_dst ORDER BY id'))[0];
    await preview();
    await pairMode('merge').selectOption('append');
    await expect(submit).toHaveCount(0);
    await expect(dialog.getByLabel(`fm_merge_dst amount ${text.targetField}`, { exact: true })).toHaveValue('amount');
    await pairMode('merge').selectOption('merge');
    await expect(dialog.getByLabel('fm_merge_dst ' + text.key, { exact: true })).toHaveValue('fm_business');
    await preview();
    await target.query('UPDATE fm_merge_dst SET amount=7 WHERE id=100');
    await submit.click();
    await expect(outcome).toContainText('匹配记录或目标原值已变化');
    expect(await merged()).toEqual([{ id: 99, area: null, amount: '8.000000' }, { id: 100, area: 'NORTH', amount: '7.000000' }]);

    await source.query("UPDATE fm_update_src SET note='拒绝' WHERE id=1");
    await preview();
    await submit.click();
    await expect(outcome).toContainText('本批记录均已回滚');
    expect(await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).toContainEqual(expect.objectContaining({
      status: 'failed', dataTransferReceipt: expect.objectContaining({ kind: 'cross-engine', outcome: 'rolled-back', tables: [] }),
    }));
    expect(await merged()).toEqual([{ id: 99, area: null, amount: '8.000000' }, { id: 100, area: 'NORTH', amount: '7.000000' }]);
    expect((await target.query('SELECT id,note FROM fm_skip_dst'))[0]).toEqual([{ id: 1, note: '原值' }]);
    expect((await target.query('SELECT id FROM fm_append_dst'))[0]).toEqual([{ id: 30 }]);

    await source.query("UPDATE fm_update_src SET note='更新' WHERE id=1");
    await preview();
    await submit.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.written(5));
    const committed = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'completed');
    expect(committed).toMatchObject({ status: 'completed', dataTransferReceipt: {
      source: { dialect: 'postgresql', database: name, connection: '隔离 PostgreSQL' },
      target: { dialect, database: targetName, connection: '隔离 ' + dialect },
      tables: expect.arrayContaining([
        expect.objectContaining({ name: 'fm_merge_dst', rows: 2, matchedRows: 1, insertedRows: 1, skippedSourceRows: 0 }),
        expect.objectContaining({ name: 'fm_update_dst', rows: 1, matchedRows: 1, insertedRows: 0, skippedSourceRows: 1 }),
      ]),
    } });
    expect(await merged()).toEqual([{ id: 12, area: 'South', amount: '2.123456' }, { id: 99, area: null, amount: '8.000000' },
      { id: 100, area: 'NORTH', amount: '9007199254740993.012345' }]);
    expect((await target.query('SELECT id,note,local_note FROM fm_update_dst'))[0]).toEqual([{ id: 1, note: '更新', local_note: '保留' }]);
    expect((await target.query('SELECT id,note FROM fm_skip_dst ORDER BY id'))[0]).toEqual([{ id: 1, note: '原值' }, { id: 2, note: '新增' }]);
    expect((await target.query('SELECT id FROM fm_append_dst ORDER BY id'))[0]).toEqual([{ id: 3 }, { id: 30 }]);

    await source.query("INSERT INTO fm_merge_src VALUES (13,'north',0.125,3)");
    await review.click();
    await expect(outcome).toContainText('来源匹配键按目标规则存在重复值');
    await source.query('UPDATE fm_merge_src SET area=NULL WHERE id=13');
    await review.click();
    await expect(outcome).toContainText('来源匹配键不能包含空值');
    expect(await merged()).toHaveLength(3);

    await source.query('DELETE FROM fm_merge_src WHERE id=13');
    const [settings] = await target.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS nameMode');
    const aliases = Number(settings[0].nameMode) === 2;
    const reference = { db: aliases ? targetName.toUpperCase() : targetName, parent: aliases ? 'FM_UPDATE_DST' : 'fm_update_dst' };
    await target.query('CREATE TABLE fm_update_watch (id INT PRIMARY KEY, note varchar(30), CONSTRAINT fk_fm_note FOREIGN KEY(note) ' +
      'REFERENCES ??.??(note) ON UPDATE CASCADE) ENGINE=InnoDB', [reference.db, reference.parent]);
    await target.query("INSERT INTO fm_update_watch VALUES (1,'更新')");
    expect((await target.query('SELECT REFERENCED_TABLE_SCHEMA AS db, REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE ' +
      "WHERE TABLE_SCHEMA=DATABASE() AND CONSTRAINT_NAME='fk_fm_note'"))[0]).toEqual([reference]);
    await source.query("UPDATE fm_update_src SET note='本次不可写入' WHERE id=1");
    await review.click();
    await expect(outcome).toContainText('外键「fk_fm_note」引用的目标字段');
    expect((await target.query('SELECT note FROM fm_update_watch'))[0]).toEqual([{ note: '更新' }]);
    expect((await target.query('SELECT id,note,local_note FROM fm_update_dst'))[0]).toEqual([{ id: 1, note: '更新', local_note: '保留' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await target?.end(); await source.end(); }
  await confirmOwnedDesktopExit(info);
});
