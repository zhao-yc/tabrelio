import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferProfilesZh as profilesText, mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { dataCompareBatchZh as comparison } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
const targetDatabase = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
test.skip(!targetDatabase, '需要独占的数据追加目标库');

test('向现有同名表追加，保留原记录并在冲突时回滚整批', async ({}, info) => {
  test.setTimeout(75000);
  const sourceDatabase = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const sourcePort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), targetPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDatabase) ||
      targetDatabase !== sourceDatabase + '_copy' || !/^[a-f0-9]{64}$/.test(password) || sourcePort === targetPort ||
      [sourcePort, targetPort].some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDatabase,
    database, password, supportBigNumbers: true, bigNumberStrings: true });
  const observer = await connect(targetPort, targetDatabase);
  try {
    const exact = 'CREATE TABLE append_exact (id BIGINT PRIMARY KEY, amount DECIMAL(30,4), payload VARBINARY(8)) ENGINE=InnoDB';
    const source = await connect(sourcePort, sourceDatabase);
    try {
      for (const connection of [source, observer]) {
        await connection.query(exact);
        await connection.query('CREATE TABLE append_dups (payload VARBINARY(8)) ENGINE=InnoDB');
        await connection.query('CREATE TABLE append_rollback (id INT PRIMARY KEY) ENGINE=InnoDB');
        await connection.query('CREATE TABLE append_conflict (id INT PRIMARY KEY) ENGINE=InnoDB');
        await connection.query('CREATE TABLE append_triggered (id INT PRIMARY KEY) ENGINE=InnoDB');
        await connection.query('CREATE TABLE append_cycle_a (id INT PRIMARY KEY, peer INT NOT NULL, KEY(peer)) ENGINE=InnoDB');
        await connection.query('CREATE TABLE append_cycle_b (id INT PRIMARY KEY, peer INT NOT NULL, KEY(peer)) ENGINE=InnoDB');
        const first = connection === source ? 1 : 21, second = first + 1;
        await connection.query('INSERT INTO append_cycle_a VALUES (?,?)', [first, second]);
        await connection.query('INSERT INTO append_cycle_b VALUES (?,?)', [second, first]);
        await connection.query('ALTER TABLE append_cycle_a ADD CONSTRAINT fk_append_a FOREIGN KEY(peer) REFERENCES append_cycle_b(id)');
        await connection.query('ALTER TABLE append_cycle_b ADD CONSTRAINT fk_append_b FOREIGN KEY(peer) REFERENCES append_cycle_a(id)');
      }
      await source.query("INSERT INTO append_exact VALUES (9007199254740995,-9007199254740993.2500,X'FF00')");
      await source.query("INSERT INTO append_dups VALUES (X'AB'),(X'AB'),(NULL)");
      await source.query('INSERT INTO append_rollback VALUES (5)');
      await source.query('INSERT INTO append_conflict VALUES (9)');
      await source.query('INSERT INTO append_triggered VALUES (8)');
      await source.query('CREATE TABLE append_mismatch (id INT PRIMARY KEY) ENGINE=InnoDB');
      await source.query('CREATE TABLE append_requires (id INT PRIMARY KEY) ENGINE=InnoDB');
      await source.query('CREATE TABLE append_map_parent (label VARCHAR(20), id INT PRIMARY KEY) ENGINE=InnoDB');
      await source.query('CREATE TABLE append_map_child (id BIGINT PRIMARY KEY, legacy_amount DECIMAL(30,4), source_bytes VARBINARY(8), ' +
        'parent_id INT NOT NULL, retired INT) ENGINE=InnoDB');
      await source.query("INSERT INTO append_map_parent VALUES ('来源父表', 7)");
      await source.query("INSERT INTO append_map_child VALUES (9007199254740997,-9007199254740995.5000,X'00FE',7,13)");
    } finally { await source.end(); }
    const original = "INSERT INTO append_exact VALUES (7,7.2500,X'00FF')";
    await observer.query(original);
    await observer.query("INSERT INTO append_dups VALUES (X'AB'),(X'BC')");
    await observer.query('INSERT INTO append_rollback VALUES (1)');
    await observer.query('INSERT INTO append_conflict VALUES (9)');
    await observer.query('CREATE TABLE append_mismatch (id BIGINT PRIMARY KEY) ENGINE=InnoDB');
    await observer.query('CREATE TABLE append_requires (id INT PRIMARY KEY, required_col INT NOT NULL) ENGINE=InnoDB');
    await observer.query('CREATE TABLE append_dest_parent (id INT PRIMARY KEY, label VARCHAR(20)) ENGINE=InnoDB');
    await observer.query('CREATE TABLE append_dest_child (payload VARBINARY(8), stamp INT NOT NULL DEFAULT 37, parent_id INT NOT NULL, ' +
      'amount DECIMAL(30,4), id BIGINT PRIMARY KEY, CONSTRAINT fk_map_actual FOREIGN KEY (parent_id) REFERENCES append_dest_parent(id)) ENGINE=InnoDB');
    await observer.query("INSERT INTO append_dest_parent VALUES (1,'保留父表')");
    await observer.query("INSERT INTO append_dest_child VALUES (X'F0',99,1,4.25,1)");
    const createTrigger = () => observer.query('CREATE TRIGGER append_target_trigger BEFORE INSERT ON append_triggered FOR EACH ROW SET NEW.id = 99');
    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({
      id: '', host: '127.0.0.1', dialect, port, name, database, user: sourceDatabase, password, rememberPassword: false, group: '', color: '#123456',
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
      return result;
    }, [profile(sourcePort, sourceDatabase, '追加来源'), profile(targetPort, targetDatabase, '追加目标')]);
    await page.reload();
    const open = async () => (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    await open();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('append');
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const alert = dialog.getByRole('alert'), confirm = dialog.getByRole('textbox', { name: transfer.targetHint, exact: true });
    const select = async (...names: string[]) => {
      await dialog.getByRole('button', { name: transfer.clearSelection, exact: true }).click();
      for (const name of names) await dialog.getByRole('checkbox', { name, exact: true }).check();
    };
    const submit = async () => {
      await confirm.fill(targetDatabase);
      await dialog.getByRole('checkbox', { name: transfer.appendAcknowledge, exact: true }).check();
      await dialog.getByRole('button', { name: transfer.apply, exact: true }).click();
    };
    await dialog.getByRole('checkbox', { name: 'append_mismatch', exact: true }).check();
    await review.click();
    await expect(alert).toContainText('追加目标表的定义与源表不一致');

    await select('append_triggered');
    await review.click();
    await expect(confirm).toBeVisible();
    await createTrigger();
    await submit();
    await expect(alert).toContainText('追加目标表含触发器');
    expect((await observer.query('SELECT id FROM append_triggered'))[0]).toEqual([]);
    await observer.query('DROP TRIGGER append_target_trigger');

    await select('append_exact', 'append_dups');
    await review.click();
    await expect(confirm).toBeVisible();
    await observer.query('DROP TABLE append_exact');
    await observer.query(exact);
    await observer.query(original);
    await submit();
    await expect(alert).toContainText('追加目标表已重建');
    expect((await observer.query('SELECT id FROM append_exact'))[0]).toEqual([{ id: '7' }]);

    await review.click();
    await expect(confirm).toBeVisible();
    await dialog.getByText(profilesText.title, { exact: true }).click();
    const saved = dialog.getByRole('combobox', { name: profilesText.select, exact: true });
    const applyProfile = dialog.getByRole('button', { name: profilesText.apply, exact: true });
    await dialog.getByRole('textbox', { name: profilesText.name, exact: true }).fill('库存追加');
    await dialog.getByRole('button', { name: profilesText.add, exact: true }).click();
    await expect(saved).toHaveValue('库存追加');
    await confirm.fill(targetDatabase);
    await dialog.getByRole('checkbox', { name: transfer.appendAcknowledge, exact: true }).check();
    await expect(dialog.getByRole('button', { name: transfer.apply, exact: true })).toBeEnabled();
    await applyProfile.click();
    await expect(dialog.getByText(profilesText.applied, { exact: true })).toBeVisible();
    await expect(confirm).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: transfer.apply, exact: true })).toBeDisabled();
    expect((await observer.query('SELECT id FROM append_exact'))[0]).toEqual([{ id: '7' }]);

    await review.click();
    await expect(confirm).toBeVisible();
    await dialog.getByText(transfer.appendSql, { exact: true }).click();
    const template = await dialog.locator('pre').innerText();
    expect(template).toContain('INSERT INTO `' + targetDatabase + '`.`append_exact` (`id`, `amount`, `payload`) VALUES (?, ?, UNHEX(?))');
    expect(template).not.toContain('CREATE TABLE');
    await submit();
    const receipt = dialog.getByRole('status');
    await expect(receipt).toContainText(transfer.completed, { timeout: 18000 });
    expect((await observer.query('SELECT id,amount,HEX(payload) AS value FROM append_exact ORDER BY id'))[0]).toEqual([
      { id: '7', amount: '7.2500', value: '00FF' }, { id: '9007199254740995', amount: '-9007199254740993.2500', value: 'FF00' },
    ]);
    expect((await observer.query('SELECT HEX(payload) AS value FROM append_dups ORDER BY payload'))[0]).toEqual(
      [{ value: null }, { value: 'AB' }, { value: 'AB' }, { value: 'AB' }, { value: 'BC' }]);
    await receipt.screenshot({ path: info.outputPath('追加现有表回执.png') });

    await select('append_rollback', 'append_conflict');
    await review.click();
    await submit();
    await expect(receipt).toContainText('ER_DUP_ENTRY');
    await expect(dialog.getByRole('button', { name: comparison.openFromTransfer, exact: true })).toHaveCount(0);
    expect((await observer.query('SELECT id FROM append_rollback'))[0]).toEqual([{ id: 1 }]);
    expect((await observer.query('SELECT id FROM append_conflict'))[0]).toEqual([{ id: 9 }]);

    await select('append_cycle_b', 'append_cycle_a');
    await review.click();
    await expect(dialog.getByText(transfer.verifyForeignKeysBeforeCommit, { exact: true })).toBeVisible();
    await expect(dialog.getByText(transfer.deferredSteps, { exact: true })).toHaveCount(0);
    await submit();
    await expect(receipt).toContainText(transfer.completed, { timeout: 18000 });
    expect((await observer.query('SELECT id,peer FROM append_cycle_a ORDER BY id'))[0]).toEqual([{ id: 1, peer: 2 }, { id: 21, peer: 22 }]);
    expect((await observer.query('SELECT id,peer FROM append_cycle_b ORDER BY id'))[0]).toEqual([{ id: 2, peer: 1 }, { id: 22, peer: 21 }]);

    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();
    await open();
    await dialog.getByText(profilesText.title, { exact: true }).click();
    await saved.selectOption('库存追加');
    await applyProfile.click();
    await expect(dialog.getByText(profilesText.applied, { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('源端 连接', { exact: true })).toHaveValue(ids[0]);
    await expect(dialog.getByLabel('目标端 连接', { exact: true })).toHaveValue(ids[1]);
    await expect(dialog.getByRole('combobox', { name: transfer.mode, exact: true })).toHaveValue('append');
    for (const name of ['append_exact', 'append_dups']) await expect(dialog.getByRole('checkbox', { name, exact: true })).toBeChecked();
    await expect(dialog.getByRole('button', { name: transfer.apply, exact: true })).toBeDisabled();
    await dialog.screenshot({ path: info.outputPath('传输方案重新载入.png') });

    await select('append_rollback');
    const catalogueEditor = await connect(sourcePort, sourceDatabase);
    try {
      await catalogueEditor.query('RENAME TABLE append_dups TO temporary_source_table');
      try {
        await applyProfile.click();
        await expect(alert).toContainText(profilesText.missingTables(['append_dups']));
        await expect(dialog.getByRole('checkbox', { name: 'append_rollback', exact: true })).toBeChecked();
        await expect(dialog.getByRole('checkbox', { name: 'append_exact', exact: true })).not.toBeChecked();
      } finally { await catalogueEditor.query('RENAME TABLE temporary_source_table TO append_dups'); }
    } finally { await catalogueEditor.end(); }

    await select('append_requires');
    await review.click();
    await expect(alert).toContainText('目标字段「required_col」没有默认值，必须映射');
    await select('append_map_child', 'append_map_parent');
    const mapTable = dialog.getByRole('combobox', { name: transfer.mappingTable, exact: true });
    const targetName = dialog.getByLabel(transfer.targetTable, { exact: true });
    await dialog.getByRole('button', { name: transfer.loadTargets, exact: true }).click();
    await expect(dialog.locator('datalist option[value="append_dest_parent"]')).toHaveCount(1);
    await mapTable.selectOption('append_map_child');
    await targetName.fill('append_dest_child');
    await mapTable.selectOption('append_map_parent');
    await targetName.fill('append_dest_child');
    await review.click();
    await expect(alert).toContainText('本批的目标表名不能重复');
    await targetName.fill('append_dest_parent');
    await mapTable.selectOption('append_map_child');
    await review.click();
    await expect(alert).toContainText('找不到字段「legacy_amount」对应的目标字段');
    await dialog.getByRole('button', { name: transfer.loadFields, exact: true }).click();
    await dialog.getByRole('combobox', { name: transfer.mappingTarget('legacy_amount'), exact: true }).selectOption('amount');
    await dialog.getByRole('combobox', { name: transfer.mappingTarget('source_bytes'), exact: true }).selectOption('payload');
    await dialog.getByRole('button', { name: transfer.saveMapping, exact: true }).click();
    await dialog.getByRole('textbox', { name: profilesText.name, exact: true }).fill('字段映射追加');
    await dialog.getByRole('button', { name: profilesText.add, exact: true }).click();
    await expect(saved).toHaveValue('字段映射追加');
    await targetName.fill('');
    await applyProfile.click();
    await expect(dialog.getByText(transfer.mappingSaved, { exact: true })).toBeVisible();
    await expect(targetName).toHaveValue('append_dest_child');

    await review.click();
    await expect(confirm).toBeVisible();
    await dialog.getByText(transfer.showMapping, { exact: true }).click();
    await expect(dialog.getByText('legacy_amount → amount', { exact: true })).toBeVisible();
    await expect(dialog.getByText('retired → ' + transfer.skipField, { exact: true })).toBeVisible();
    await expect(dialog.getByText(transfer.defaultFields(['stamp']), { exact: true })).toBeVisible();
    await dialog.getByText(transfer.appendSql, { exact: true }).click();
    const mappedTemplate = await dialog.locator('pre').innerText();
    expect(mappedTemplate.indexOf('append_dest_parent')).toBeLessThan(mappedTemplate.indexOf('append_dest_child'));
    expect(mappedTemplate).toContain('`append_dest_child` (`id`, `amount`, `payload`, `parent_id`)');
    await submit();
    await expect(receipt).toContainText(transfer.completed, { timeout: 18000 });
    await expect(receipt).toContainText(transfer.tablePair('append_map_child', 'append_dest_child'));
    expect((await observer.query('SELECT id,label FROM append_dest_parent ORDER BY id'))[0]).toEqual([
      { id: 1, label: '保留父表' }, { id: 7, label: '来源父表' },
    ]);
    expect((await observer.query('SELECT id,amount,HEX(payload) AS payload,parent_id,stamp FROM append_dest_child ORDER BY id'))[0]).toEqual([
      { id: '1', amount: '4.2500', payload: 'F0', parent_id: 1, stamp: 99 },
      { id: '9007199254740997', amount: '-9007199254740995.5000', payload: '00FE', parent_id: 7, stamp: 37 },
    ]);
    await receipt.screenshot({ path: info.outputPath('字段映射追加回执.png') });
    await dialog.getByRole('button', { name: comparison.openFromTransfer, exact: true }).click();
    const compare = page.getByRole('dialog', { name: comparison.title, exact: true });
    const pair = compare.getByRole('row').filter({ has: page.getByRole('cell', { name: 'append_dest_child', exact: true }) });
    await expect(pair).toContainText('append_map_child');
    await expect(pair).toContainText(comparison.needsKey);
    await pair.getByRole('button', { name: comparison.customFields(4), exact: true }).click();
    const editor = compare.getByRole('region', { name: comparison.fieldEditor('append_map_child', 'append_dest_child') });
    await expect(editor.getByRole('row').filter({ hasText: 'legacy_amount' })).toContainText('amount');
    await expect(editor.getByText('retired', { exact: true })).toHaveCount(0);
    await editor.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    await compare.getByRole('button', { name: comparison.run, exact: true }).click();
    await expect(pair).toContainText(comparison.equal + ' 1');
    await expect(pair).toContainText(comparison.rightOnly + ' 1');
    await compare.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    await expect(receipt).toContainText(transfer.completed);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await observer.end(); }
});
