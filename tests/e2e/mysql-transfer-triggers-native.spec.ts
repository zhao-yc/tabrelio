import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('触发器在数据提交后安装，并能绑定目标实例的既有审计表', async ({}, info) => {
  test.setTimeout(110000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const sourceAuditDb = process.env.DBARK_TRANSFER_SOURCE_DEPENDENCY_DATABASE ?? sourceDb;
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      ![sourceDb, sourceDb + '_archive'].includes(sourceAuditDb) || !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] ||
      ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    await source.query('CREATE TABLE trigger_ledger (id INT PRIMARY KEY, label VARCHAR(100)) ENGINE=InnoDB');
    await source.query('CREATE TABLE trigger_audit_log (id INT PRIMARY KEY, label VARCHAR(100)) ENGINE=InnoDB');
    await source.query("CREATE TRIGGER z_first BEFORE INSERT ON trigger_ledger FOR EACH ROW SET NEW.label = CONCAT(NEW.label, '甲')");
    await source.query("CREATE TRIGGER a_second BEFORE INSERT ON trigger_ledger FOR EACH ROW FOLLOWS z_first SET NEW.label = CONCAT(NEW.label, '乙')");
    await source.query('SET SESSION sql_mode = CONCAT(@@SESSION.sql_mode, ",NO_BACKSLASH_ESCAPES")');
    await source.query("CREATE TRIGGER audit_insert AFTER INSERT ON trigger_ledger FOR EACH ROW BEGIN IF NEW.id > 0 THEN " +
      'INSERT INTO ' + sourceDb + ".trigger_audit_log (id,label) VALUES (NEW.id,CONCAT(NEW.label,'\\审计')); END IF; END");
    await source.query('CREATE TRIGGER audit_update AFTER UPDATE ON trigger_ledger FOR EACH ROW UPDATE trigger_audit_log SET label = NEW.label WHERE id = NEW.id');
    await source.query("INSERT INTO trigger_ledger VALUES (1,'历史')");
    await target.query('CREATE TABLE trigger_name_holder (id INT PRIMARY KEY) ENGINE=InnoDB');

    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({ id: '', dialect, name, group: '', color: '#123456',
      host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const item of profiles) result.push((await window.dbark.invoke('connections.save', item)).id);
      return result;
    }, [profile(ports[0], sourceDb, '触发器来源'), profile(ports[1], targetDb, '触发器目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'trigger_ledger', exact: true }).check();
    await dialog.getByRole('checkbox', { name: transfer.includeTriggers, exact: true }).check();
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    await review.click();
    await expect(dialog.getByText(transfer.triggerMappingMissing, { exact: true })).toBeVisible();
    await dialog.getByRole('checkbox', { name: 'trigger_audit_log', exact: true }).check();
    for (const [name, alias] of [['trigger_ledger', 'with_trigger_ledger'], ['trigger_audit_log', 'with_trigger_audit']]) {
      await dialog.getByRole('combobox', { name: transfer.mappingTable, exact: true }).selectOption(name);
      await dialog.getByLabel(transfer.targetTable, { exact: true }).fill(alias);
    }
    const confirm = async (database = targetDb) => {
      await review.click();
      const confirmation = dialog.getByLabel(transfer.targetHint, { exact: true });
      await expect.poll(async () => await confirmation.isVisible() ? '预览可确认' : (await dialog.getByRole('alert').allTextContents()).join('；'),
        { timeout: 8000 }).toBe('预览可确认');
      await confirmation.fill(database);
      await dialog.getByRole('checkbox', { name: transfer.acknowledge, exact: true }).check();
    };
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    await confirm();
    await target.query('CREATE TRIGGER z_first BEFORE INSERT ON trigger_name_holder FOR EACH ROW SET NEW.id = NEW.id');
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('目标库已有同名触发器');
    expect((await target.query("SHOW TABLES LIKE 'with_trigger_ledger'"))[0]).toEqual([]);
    await target.query('DROP TRIGGER z_first');

    await confirm();
    await source.query('CREATE TRIGGER audit_delete AFTER DELETE ON trigger_ledger FOR EACH ROW DELETE FROM trigger_audit_log WHERE id = OLD.id');
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('来源触发器已变化');
    expect((await target.query("SHOW TABLES LIKE 'with_trigger_ledger'"))[0]).toEqual([]);

    await confirm();
    await dialog.getByText(transfer.triggerSteps, { exact: true }).click();
    await expect(dialog.getByText(transfer.triggerConsequences, { exact: true })).toBeVisible();
    const sql = await dialog.locator('pre:visible').allTextContents();
    expect(sql.some(value => value.includes(`\`${targetDb}\`.\`with_trigger_audit\``) && value.includes('\\审计'))).toBe(true);
    expect(sql.findIndex(value => value.includes('z_first'))).toBeLessThan(sql.findIndex(value => value.includes('a_second')));
    await apply.click();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed);
    for (const name of ['z_first', 'a_second', 'audit_insert', 'audit_update', 'audit_delete'])
      await expect(dialog.getByRole('status').getByText(`with_trigger_ledger · ${name} · ${transfer.triggerReceipt.verified}`, { exact: true })).toBeVisible();
    expect((await target.query('SELECT id,label FROM with_trigger_ledger ORDER BY id'))[0]).toEqual([{ id: 1, label: '历史甲乙' }]);
    expect((await target.query('SELECT id,label FROM with_trigger_audit ORDER BY id'))[0]).toEqual([{ id: 1, label: '历史甲乙\\审计' }]);
    await target.query("INSERT INTO with_trigger_ledger VALUES (2,'新增')");
    expect((await target.query('SELECT id,label FROM with_trigger_ledger ORDER BY id'))[0]).toEqual([{ id: 1, label: '历史甲乙' }, { id: 2, label: '新增甲乙' }]);
    expect((await target.query('SELECT id,label FROM with_trigger_audit ORDER BY id'))[0]).toEqual([
      { id: 1, label: '历史甲乙\\审计' }, { id: 2, label: '新增甲乙\\审计' },
    ]);
    await target.query("UPDATE with_trigger_ledger SET label='变更' WHERE id=2");
    expect((await target.query('SELECT label FROM with_trigger_audit WHERE id=2'))[0]).toEqual([{ label: '变更' }]);
    await target.query('DELETE FROM with_trigger_ledger WHERE id=2');
    expect((await target.query('SELECT id FROM with_trigger_audit'))[0]).toEqual([{ id: 1 }]);
    expect((await target.query("SELECT TRIGGER_NAME AS name,ACTION_ORDER AS position,DEFINER=CURRENT_USER() AS owner FROM information_schema.TRIGGERS " +
      "WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE='with_trigger_ledger' AND ACTION_TIMING='BEFORE' ORDER BY ACTION_ORDER"))[0])
      .toEqual([{ name: 'z_first', position: 1, owner: 1 }, { name: 'a_second', position: 2, owner: 1 }]);

    await dialog.getByLabel('目标端 数据库', { exact: true }).fill(sourceDb);
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('schema');
    await confirm(sourceDb);
    await apply.click();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed);
    expect((await target.query('SELECT id FROM ?? . trigger_ledger', [sourceDb]))[0]).toEqual([]);
    expect((await target.query('SELECT id FROM ?? . trigger_audit_log', [sourceDb]))[0]).toEqual([]);
    await target.query("INSERT INTO ?? . trigger_ledger VALUES (3,'补建')", [sourceDb]);
    expect((await target.query('SELECT id,label FROM ?? . trigger_audit_log', [sourceDb]))[0]).toEqual([{ id: 3, label: '补建甲乙\\审计' }]);

    await source.query('CREATE TABLE order_feed (id INT PRIMARY KEY, label VARCHAR(100)) ENGINE=InnoDB');
    await source.query('CREATE TABLE ?? . audit_inbox (id INT PRIMARY KEY, label VARCHAR(100)) ENGINE=InnoDB', [sourceAuditDb]);
    await source.query('CREATE TRIGGER audit_feed AFTER INSERT ON order_feed FOR EACH ROW INSERT INTO ?? . audit_inbox VALUES (NEW.id,NEW.label)', [sourceAuditDb]);
    await source.query("INSERT INTO order_feed VALUES (8,'历史数据')");
    await target.query("CREATE TABLE ?? . audit_archive (id INT PRIMARY KEY, label VARCHAR(100) COMMENT '目标已有注释') ENGINE=InnoDB", [sourceDb]);
    await target.query("INSERT INTO ?? . audit_archive VALUES (77,'目标原记录')", [sourceDb]);
    await dialog.getByLabel('目标端 数据库', { exact: true }).fill(targetDb);
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('all');
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'order_feed', exact: true }).check();
    await review.click();
    await expect(dialog.getByText(transfer.triggerMappingMissing, { exact: true })).toBeVisible();
    await expect(apply).toBeDisabled();
    const dependency = sourceAuditDb + '.audit_inbox';
    await dialog.getByLabel(transfer.parentTargetLabel(transfer.triggerTargetDatabase, dependency), { exact: true }).fill(sourceDb);
    await dialog.getByLabel(transfer.parentTargetLabel(transfer.triggerTargetTable, dependency), { exact: true }).fill('audit_archive');
    await target.query('ALTER TABLE ?? . audit_archive MODIFY label VARCHAR(101)', [sourceDb]);
    await review.click();
    await expect(dialog.getByRole('alert')).toContainText('的字段、索引或约束与来源不一致');
    await target.query('ALTER TABLE ?? . audit_archive MODIFY label VARCHAR(100)', [sourceDb]);
    await confirm();
    await target.query('RENAME TABLE ?? . audit_archive TO ?? . audit_previous', [sourceDb, sourceDb]);
    await target.query('CREATE TABLE ?? . audit_archive LIKE ?? . audit_previous', [sourceDb, sourceDb]);
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('依赖表已变化');
    expect((await target.query("SHOW TABLES LIKE 'order_feed'"))[0]).toEqual([]);
    await target.query('DROP TABLE ?? . audit_archive', [sourceDb]);
    await target.query('RENAME TABLE ?? . audit_previous TO ?? . audit_archive', [sourceDb, sourceDb]);
    await confirm();
    await dialog.getByText(transfer.triggerSteps, { exact: true }).click();
    await expect(dialog.locator('pre:visible')).toContainText('`' + sourceDb + '`.`audit_archive`');
    await apply.click();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed);
    expect((await target.query('SELECT * FROM ?? . audit_archive', [sourceDb]))[0]).toEqual([{ id: 77, label: '目标原记录' }]);
    await target.query("INSERT INTO order_feed VALUES (9,'迁移后记录')");
    expect((await target.query('SELECT * FROM ?? . audit_archive ORDER BY id', [sourceDb]))[0]).toEqual([
      { id: 9, label: '迁移后记录' }, { id: 77, label: '目标原记录' },
    ]);
    expect((await source.query('SELECT id FROM ?? . audit_inbox', [sourceAuditDb]))[0]).toEqual([{ id: 8 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
