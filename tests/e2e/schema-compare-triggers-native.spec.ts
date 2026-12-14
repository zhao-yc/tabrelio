import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { schemaCompareResultsZh as results } from '../../src/renderer/locales/schemaCompareResults.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_STRUCTURE_COMPARE_TRIGGERS !== '1', '需要隔离回环实例和单独的只读账号');

test('比较并同步已有表触发器，核对锁内增删替换和失效预览', async ({}, info) => {
  test.setTimeout(120000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const dialect = process.env.DBARK_TRANSFER_DIALECT, password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_DEV_URL || process.env.DBARK_EXECUTABLE_PATH ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' || !/^[a-f0-9]{64}$/.test(password) ||
      dialect !== 'mysql' && dialect !== 'mariadb' || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const databases = [sourceDb, targetDb], dialects = [dialect, dialect === 'mysql' ? 'mariadb' : 'mysql'] as const;
  const connect = (index: number) => mysql.createConnection({ host: '127.0.0.1', port: ports[index], database: databases[index],
    user: sourceDb, password, charset: 'utf8mb4_bin' });
  const source = await connect(0);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(1);
    for (const connection of [source, target]) await connection.query("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'");
    await source.query('CREATE TABLE subject (id INT PRIMARY KEY, value INT, source_only INT) ENGINE=InnoDB');
    await target.query('CREATE TABLE subject_copy (id INT PRIMARY KEY, value INT) ENGINE=InnoDB');
    await source.query('CREATE TABLE audit (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('CREATE TABLE audit_copy (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('CREATE TRIGGER audit_write AFTER INSERT ON subject FOR EACH ROW INSERT INTO ??.audit VALUES (NEW.id)', [sourceDb]);
    await target.query('CREATE TRIGGER audit_write AFTER INSERT ON subject_copy FOR EACH ROW INSERT INTO audit_copy VALUES (NEW.id)');
    await source.query('CREATE TRIGGER first_step BEFORE UPDATE ON subject FOR EACH ROW SET NEW.value = NEW.value + 1');
    await source.query('CREATE TRIGGER second_step BEFORE UPDATE ON subject FOR EACH ROW SET NEW.value = NEW.value + 2');
    await target.query('CREATE TRIGGER second_step BEFORE UPDATE ON subject_copy FOR EACH ROW SET NEW.value = NEW.value + 3');
    await target.query('CREATE TRIGGER first_step BEFORE UPDATE ON subject_copy FOR EACH ROW SET NEW.value = NEW.value + 1');
    await source.query('CREATE TRIGGER source_rule BEFORE INSERT ON subject FOR EACH ROW SET NEW.value = 7');
    await target.query('CREATE TRIGGER target_rule BEFORE INSERT ON subject_copy FOR EACH ROW SET NEW.value = 9');
    for (const [connection, table] of [[source, 'subject'], [target, 'subject_copy']] as const) await connection.query(
      'CREATE TRIGGER opaque_read AFTER DELETE ON ?? FOR EACH ROW BEGIN DECLARE copied INT; SELECT OLD.id INTO copied; END', [table]);
    for (const connection of [source, target]) {
      await connection.query('CREATE TABLE sync_subject (id INT AUTO_INCREMENT PRIMARY KEY) ENGINE=InnoDB');
      await connection.query('CREATE TABLE sync_audit (id INT PRIMARY KEY) ENGINE=InnoDB');
      await connection.query('CREATE TRIGGER sync_anchor AFTER INSERT ON sync_subject FOR EACH ROW INSERT INTO sync_audit VALUES (NEW.id + 1)');
    }
    await source.query('CREATE TRIGGER sync_first AFTER INSERT ON sync_subject FOR EACH ROW PRECEDES sync_anchor INSERT INTO sync_audit VALUES (NEW.id)');
    await source.query('CREATE TRIGGER sync_last AFTER INSERT ON sync_subject FOR EACH ROW FOLLOWS sync_anchor INSERT INTO sync_audit VALUES (NEW.id + 2)');

    const profile = (index: number, limited = false): NetworkConnectionProfile => ({ id: '', dialect: dialects[index],
      name: limited ? '仅可读字段' : '触发器比较 ' + dialects[index], group: '', color: '#123456', host: '127.0.0.1', port: ports[index],
      database: databases[index], user: limited ? sourceDb + '_blind' : sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const profile of profiles) saved.push((await window.dbark.invoke('connections.save', profile)).id);
      return saved;
    }, [profile(0), profile(1), profile(1, true)]);
    await page.reload();
    const report = await page.evaluate(async ({ ids, databases }) => {
      const source = { connectionId: ids[0], database: databases[0], table: 'subject' };
      const compared = async (connectionId: string) => {
        const result = await window.dbark.invoke('schema.compare', { taskId: crypto.randomUUID(), source,
          target: { connectionId, database: databases[1], table: 'subject_copy' },
          parentPairs: [{ source: 'subject', target: 'subject_copy' }, { source: 'audit', target: 'audit_copy' }] });
        await window.dbark.invoke('schema.compareRelease', { snapshotId: result.snapshotId });
        return result.rows;
      };
      return { privileged: await compared(ids[1]), limited: await compared(ids[2]) };
    }, { ids, databases });
    const trigger = (name: string) => report.privileged.find(row => row.category === 'triggers' && row.name === name);
    expect(trigger('audit_write')).toMatchObject({ status: 'same', target: { rawSql: expect.stringContaining('audit_copy') } });
    expect(trigger('first_step')).toMatchObject({ status: 'changed', changedProperties: ['trigger.order'] });
    expect(trigger('second_step')).toMatchObject({ status: 'changed', changedProperties: ['trigger.order', 'trigger.body'] });
    expect(trigger('source_rule')?.status).toBe('added');
    expect(trigger('target_rule')?.status).toBe('removed');
    expect(trigger('opaque_read')).toMatchObject({ status: 'unknown', source: { rawSql: expect.stringContaining('SELECT OLD.id INTO copied') } });
    expect(report.limited.find(row => row.category === 'columns' && row.name === 'source_only')?.status).toBe('added');
    expect(report.limited.filter(row => row.category === 'triggers').map(row => row.status)).toEqual(Array(5).fill('unknown'));

    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [index, side] of [text.source, text.target].entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(databases[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(index ? 'subject_copy' : 'subject');
    }
    await comparison.getByRole('button', { name: text.start, exact: true }).click();
    await comparison.getByLabel(results.category, { exact: true }).selectOption('triggers');
    const added = comparison.getByRole('row').filter({ hasText: 'source_rule' });
    await expect(added).toContainText(text.statuses.added);
    await expect(added.getByRole('checkbox')).toBeEnabled();
    await expect(comparison.getByRole('row').filter({ hasText: 'second_step' }).getByRole('checkbox')).toBeEnabled();
    await added.getByRole('button', { name: results.expand, exact: true }).click();
    await expect(added).toContainText('SET NEW.value = 7');
    await expect(added).toContainText('触发顺序 1');
    expect((await target.query('SELECT id FROM subject_copy'))[0]).toEqual([]);

    for (const side of [text.source, text.target])
      await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('sync_subject');
    const sync = comparison.getByRole('button', { name: text.sync, exact: true });
    const preview = async () => {
      await comparison.getByRole('button', { name: text.start, exact: true }).click();
      for (const name of ['sync_first', 'sync_last']) await comparison.getByRole('checkbox', { name: '选择 触发器 ' + name, exact: true }).check();
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(comparison.getByRole('textbox', { name: text.triggerSyncSql, exact: true })).toHaveValue(/PRECEDES `sync_anchor`/);
      await comparison.getByLabel(text.syncTarget, { exact: true }).fill(targetDb + '.sync_subject');
      await comparison.getByRole('checkbox', { name: text.triggerSyncRisk, exact: true }).check();
    };
    const triggerOrder = async () => (await target!.query('SELECT TRIGGER_NAME AS name FROM information_schema.TRIGGERS ' +
      "WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE = 'sync_subject' ORDER BY ACTION_ORDER"))[0];
    await preview();
    await source.query('DROP TRIGGER sync_last');
    await source.query('CREATE TRIGGER sync_last AFTER INSERT ON sync_subject FOR EACH ROW FOLLOWS sync_anchor INSERT INTO sync_audit VALUES (NEW.id + 3)');
    await sync.click();
    await expect(comparison.getByRole('alert')).toContainText('触发器目录已变化');
    expect(await triggerOrder()).toEqual([{ name: 'sync_anchor' }]);

    await preview();
    await target.query('ALTER TABLE sync_audit ADD COLUMN changed INT');
    await sync.click();
    await expect(comparison.getByRole('alert')).toContainText('依赖表');
    expect(await triggerOrder()).toEqual([{ name: 'sync_anchor' }]);

    await target.query('ALTER TABLE sync_audit DROP COLUMN changed');
    await preview();
    // 两端普通写入推进自增计数时，触发器定义和预览的表结构仍一致。
    await source.query('INSERT INTO sync_subject VALUES (50)');
    await target.query('INSERT INTO sync_subject VALUES (50)');
    await sync.click();
    await expect.poll(async () => (await comparison.getByRole('alert').allTextContents()).join('') ||
      (await comparison.getByRole('status').allTextContents()).join('')).toContain(text.syncSuccess(2));
    expect(await triggerOrder()).toEqual([{ name: 'sync_first' }, { name: 'sync_anchor' }, { name: 'sync_last' }]);
    await target.query('INSERT INTO sync_subject VALUES (100)');
    expect((await target.query('SELECT id FROM sync_audit ORDER BY id'))[0]).toEqual([{ id: 51 }, { id: 100 }, { id: 101 }, { id: 103 }]);

    await source.query('DROP TRIGGER sync_last');
    await source.query('DROP TRIGGER sync_anchor');
    await source.query('CREATE TRIGGER sync_anchor AFTER INSERT ON sync_subject FOR EACH ROW PRECEDES sync_first INSERT INTO sync_audit VALUES (NEW.id + 8)');
    await source.query('CREATE TRIGGER sync_extra AFTER INSERT ON sync_subject FOR EACH ROW FOLLOWS sync_first INSERT INTO sync_audit VALUES (NEW.id + 5)');
    await comparison.getByRole('button', { name: text.start, exact: true }).click();
    for (const name of ['sync_anchor', 'sync_last', 'sync_extra']) await comparison.getByRole('checkbox', { name: '选择 触发器 ' + name, exact: true }).check();
    await comparison.getByRole('button', { name: text.preview, exact: true }).click();
    const sql = comparison.getByRole('textbox', { name: text.triggerSyncSql, exact: true });
    await expect(sql).toHaveValue(/DROP TRIGGER[^\n]+`sync_last`/);
    await expect(sql).toHaveValue(dialects[1] === 'mariadb' ? /CREATE OR REPLACE TRIGGER[^\n]+`sync_anchor`/ : /DROP TRIGGER[^\n]+`sync_anchor`/);
    await expect(sql).toHaveValue(/PRECEDES `sync_first`/);
    await comparison.getByLabel(text.syncTarget, { exact: true }).fill(targetDb + '.sync_subject');
    await comparison.getByRole('checkbox', { name: text.triggerChangeRisk, exact: true }).check();
    await sync.click();
    await expect.poll(async () => (await comparison.getByRole('alert').allTextContents()).join('') ||
      (await comparison.getByRole('status').allTextContents()).join('')).toContain(text.syncSuccess(3));
    expect(await triggerOrder()).toEqual([{ name: 'sync_anchor' }, { name: 'sync_first' }, { name: 'sync_extra' }]);
    await target.query('INSERT INTO sync_subject VALUES (200)');
    expect((await target.query('SELECT id FROM sync_audit WHERE id >= 200 ORDER BY id'))[0]).toEqual([{ id: 200 }, { id: 205 }, { id: 208 }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await target?.end(); await source.end(); }
  await confirmOwnedDesktopExit(info);
});
