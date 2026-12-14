import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_TRANSFER_CROSS_FAMILY !== '1', '需要 MySQL 和 MariaDB 的独占回环实例');

test('跨系列表级 CHECK 增删、替换和启用，失败时保留原表', async ({}, info) => {
  test.setTimeout(90000);
  const user = process.env.DBARK_TRANSFER_DATABASE ?? '', dest = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_SOURCE_DIALECT;
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(user) || dest !== user + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const databases = [user, dest], dialects = [dialect, dialect === 'mysql' ? 'mariadb' : 'mysql'] as const;
  const connect = (index: number) => mysql.createConnection({ host: '127.0.0.1', port: ports[index], user,
    database: databases[index], password, charset: 'utf8mb4_bin' });
  const source = await connect(0);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(1);
    const versions = await Promise.all([source, target].map(async connection =>
      (await connection.query<(RowDataPacket & { version: string })[]>('SELECT VERSION() AS version'))[0][0].version));
    for (const [index, version] of versions.entries())
      expect(version).toMatch(dialects[index] === 'mysql' ? /^8\.(?:0|4)\./ : /^(?:5\.5\.5-)?(?:10\.11|11\.4)\..*MariaDB/);
    console.log('实库版本', versions.join(' → '));

    const checkTable = 'CREATE TABLE check_sync (id INT PRIMARY KEY, amount DECIMAL(22,4), ' +
      'code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin, ';
    const denied = '拒绝\\队', retained = '确认\\行';
    await source.query(checkTable + 'stage_flag INT NOT NULL DEFAULT 7, ' +
      'CONSTRAINT ck_amount CHECK (amount >= 4), CONSTRAINT ck_code CHECK (code <> ?), ' +
      'CONSTRAINT ck_length CHECK (CHAR_LENGTH(code) >= 2), CONSTRAINT ck_flag CHECK (stage_flag > 0)) ENGINE=InnoDB', [denied]);
    await target.query(checkTable + 'CONSTRAINT ck_amount CHECK (amount >= 0), ' +
      'CONSTRAINT ck_retired CHECK (amount < 100)) ENGINE=InnoDB');
    await target.query('INSERT INTO check_sync VALUES (1,2,?),(2,NULL,NULL)', [retained]);

    const enforcementTable = 'CREATE TABLE check_enable (id INT PRIMARY KEY, qty INT';
    const enforcement = ', CONSTRAINT ck_enforcement CHECK (qty > 0)';
    const mysqlTarget = dialects[1] === 'mysql';
    await source.query(enforcementTable + enforcement + (mysqlTarget ? '' : ' NOT ENFORCED') + ') ENGINE=InnoDB');
    await target.query(enforcementTable + (mysqlTarget ? enforcement + ' NOT ENFORCED' : '') + ') ENGINE=InnoDB');
    await target.query('INSERT INTO check_enable VALUES (1,-1)');

    const profile = (index: number): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name: '检查约束同步 ' + dialects[index], group: '', color: '#123456',
      host: '127.0.0.1', port: ports[index], database: databases[index], user, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(0), profile(1)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true });
    const sides = [text.source, text.target];
    for (const [index, side] of sides.entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(databases[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
    }
    const compare = comparison.getByRole('button', { name: text.start, exact: true });
    const select = async (table: string) => {
      for (const side of sides) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(table);
      await compare.click();
    };
    const choose = (category: keyof typeof text.categories, name: string) =>
      comparison.getByRole('checkbox', { name: '选择 ' + text.categories[category] + ' ' + name, exact: true }).check();
    const preview = comparison.getByRole('button', { name: text.preview, exact: true });
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const confirm = async (table: string) => {
      await preview.click();
      await comparison.getByLabel(text.syncTarget, { exact: true }).fill(dest + '.' + table);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const rejection = '目标数据不满足检查约束，服务器已拒绝整条 ALTER。';
    const checkError = mysqlTarget ? 3819 : 4025;
    const observer = target;
    const readCreate = async (table: 'check_sync' | 'check_enable') =>
      (await observer.query('SHOW CREATE TABLE ' + table))[0];
    const checkNames = async () => (await observer.query("SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='check_sync' AND CONSTRAINT_TYPE='CHECK' ORDER BY CONSTRAINT_NAME"))[0];
    const chooseSync = async () => {
      await select('check_sync');
      await choose('columns', 'stage_flag');
      for (const name of ['ck_amount', 'ck_code', 'ck_flag', 'ck_length', 'ck_retired']) await choose('checks', name);
      return confirm('check_sync');
    };
    const checkSql = await chooseSync();
    expect(checkSql.match(/^ALTER TABLE /gm)).toHaveLength(1);
    expect(checkSql).toContain((mysqlTarget ? 'DROP CHECK ' : 'DROP CONSTRAINT ') + '`ck_amount`, ADD CONSTRAINT `ck_amount`');
    expect(checkSql).toContain('ADD COLUMN `stage_flag`');
    const syncBefore = await readCreate('check_sync');
    await apply.click();
    await expect(comparison.getByText(rejection, { exact: true })).toBeVisible();
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.structureSyncReceipt?.tables.some(table => table.table === 'check_sync' && table.stage === 'rejected')))
      .toMatchObject({ kind: 'schema.compareApply', status: 'failed', structureSyncReceipt: {
        mode: 'single', outcome: 'incomplete', tables: [{ table: 'check_sync', stage: 'rejected', verified: 0, selected: 6 }],
      } });
    expect(await readCreate('check_sync')).toEqual(syncBefore);
    expect((await target.query('SELECT * FROM check_sync ORDER BY id'))[0]).toEqual([
      { id: 1, amount: '2.0000', code: retained }, { id: 2, amount: null, code: null },
    ]);

    await target.query('UPDATE check_sync SET amount=5 WHERE id=1');
    await chooseSync();
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(6), { exact: true })).toBeVisible();
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.structureSyncReceipt?.outcome === 'verified')).toMatchObject({ status: 'completed', structureSyncReceipt: {
      mode: 'single', target: { table: 'check_sync', database: dest }, tables: [{ stage: 'verified', verified: 6, selected: 6 }],
    } });
    expect(await checkNames()).toEqual(['ck_amount', 'ck_code', 'ck_flag', 'ck_length'].map(name => ({ name })));
    expect((await target.query('SELECT * FROM check_sync ORDER BY id'))[0]).toEqual([
      { id: 1, amount: '5.0000', code: retained, stage_flag: 7 }, { id: 2, amount: null, code: null, stage_flag: 7 },
    ]);
    await expect(target.query('UPDATE check_sync SET amount=3 WHERE id=1')).rejects.toHaveProperty('errno', checkError);
    await expect(target.query('UPDATE check_sync SET code=? WHERE id=1', [denied])).rejects.toHaveProperty('errno', checkError);
    await expect(target.query('UPDATE check_sync SET code=? WHERE id=1', ['甲'])).rejects.toHaveProperty('errno', checkError);
    await expect(target.query('UPDATE check_sync SET stage_flag=0 WHERE id=1')).rejects.toHaveProperty('errno', checkError);
    await target.query('UPDATE check_sync SET amount=101 WHERE id=1');

    const chooseEnforcement = async () => {
      await select('check_enable');
      await choose('checks', 'ck_enforcement');
    };
    await chooseEnforcement();
    if (mysqlTarget) {
      expect(await confirm('check_enable')).toContain('ALTER CHECK `ck_enforcement` ENFORCED');
      const before = await readCreate('check_enable');
      await apply.click();
      await expect(comparison.getByText(rejection, { exact: true })).toBeVisible();
      expect(await readCreate('check_enable')).toEqual(before);
      expect((await target.query('SELECT qty FROM check_enable'))[0]).toEqual([{ qty: -1 }]);

      await target.query('UPDATE check_enable SET qty=1');
      await chooseEnforcement();
      await confirm('check_enable');
      await apply.click();
      await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
      expect((await target.query("SELECT ENFORCED AS enforced FROM information_schema.TABLE_CONSTRAINTS " +
        "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='check_enable' AND CONSTRAINT_NAME='ck_enforcement'"))[0])
        .toEqual([{ enforced: 'YES' }]);
      await expect(target.query('UPDATE check_enable SET qty=-1')).rejects.toHaveProperty('errno', checkError);
    } else {
      await preview.click();
      await expect(comparison.getByText(/目标不支持所选生效状态/).first()).toBeVisible();
      await expect(apply).toHaveCount(0);
      expect((await target.query('SELECT qty FROM check_enable'))[0]).toEqual([{ qty: -1 }]);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
