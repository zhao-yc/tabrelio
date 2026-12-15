import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
const targetDatabase = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
test.skip(!targetDatabase, '需要独占的数据传输目标库');

test('逐表确认替换量，拦截数据和外键变更，写入失败时保留原数据', async ({}, info) => {
  test.setTimeout(90000);
  const sourceDatabase = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const sourcePort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), targetPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDatabase) ||
      targetDatabase !== sourceDatabase + '_copy' || !/^[a-f0-9]{64}$/.test(password) || sourcePort === targetPort ||
      [sourcePort, targetPort].some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDatabase, database, password });
  const observer = await connect(targetPort, targetDatabase);
  try {
    const source = await connect(sourcePort, sourceDatabase);
    try {
      const [settings] = await observer.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS nameMode');
      const nameMode = Number(settings[0].nameMode), aliases = nameMode === 1 || nameMode === 2;
      const mappedTable = nameMode === 2 ? 'Replace_Map_Live' : 'replace_map_live';
      const referenceDatabase = aliases ? targetDatabase.toUpperCase() : targetDatabase;
      for (const connection of [source, observer]) {
        await connection.query('CREATE TABLE replace_rows (id INT PRIMARY KEY, amount INT, payload VARBINARY(8)) ENGINE=InnoDB');
        await connection.query('CREATE TABLE replace_empty (id INT PRIMARY KEY) ENGINE=InnoDB');
        await connection.query('CREATE TABLE replace_parent (id INT PRIMARY KEY) ENGINE=InnoDB');
        await connection.query('CREATE TABLE replace_child (id INT PRIMARY KEY, parent_id INT NOT NULL, ' +
          'CONSTRAINT fk_replace_parent FOREIGN KEY (parent_id) REFERENCES replace_parent(id)) ENGINE=InnoDB');
        const parent = connection === source ? 8 : 7;
        await connection.query('INSERT INTO replace_parent VALUES (?)', [parent]);
        await connection.query('INSERT INTO replace_child VALUES (?,?)', [parent, parent]);
        await connection.query('CREATE TABLE replace_cycle_a (id INT PRIMARY KEY, peer INT NOT NULL, KEY(peer)) ENGINE=InnoDB');
        await connection.query('CREATE TABLE replace_cycle_b (id INT PRIMARY KEY, peer INT NOT NULL, KEY(peer)) ENGINE=InnoDB');
        const first = connection === source ? 1 : 21;
        await connection.query('INSERT INTO replace_cycle_a VALUES (?,?)', [first, first + 1]);
        await connection.query('INSERT INTO replace_cycle_b VALUES (?,?)', [first + 1, first]);
        const cycleParent = connection === observer && aliases ? 'REPLACE_CYCLE_B' : 'replace_cycle_b';
        await connection.query('ALTER TABLE replace_cycle_a ADD CONSTRAINT fk_replace_a FOREIGN KEY(peer) REFERENCES ??(id)', [cycleParent]);
        await connection.query('ALTER TABLE replace_cycle_b ADD CONSTRAINT fk_replace_b FOREIGN KEY(peer) REFERENCES replace_cycle_a(id)');
      }
      await source.query("INSERT INTO replace_rows VALUES (3,20,X'00FF')");
      await observer.query("INSERT INTO replace_rows VALUES (1,10,X'ABAB'),(2,11,X'CDCD')");
      await observer.query('INSERT INTO replace_empty VALUES (7)');
      // 原生身份核验需要 PROCESS。此同库场景使用已授予该权限的目标测试实例。
      await observer.query('CREATE TABLE replace_map (id INT PRIMARY KEY, old_payload VARBINARY(8), retired INT) ENGINE=InnoDB');
      await observer.query("INSERT INTO replace_map VALUES (5,X'00F0',8)");
      await observer.query('CREATE TABLE ?? (note INT NOT NULL DEFAULT 17, payload VARBINARY(8), id INT PRIMARY KEY) ENGINE=InnoDB', [mappedTable]);
      await observer.query("INSERT INTO ?? VALUES (99,X'ABBA',1)", [mappedTable]);
      const originalRows = [{ id: 1, amount: 10, payload: 'ABAB' }, { id: 2, amount: 11, payload: 'CDCD' }];
      const readRows = async () => (await observer.query('SELECT id,amount,HEX(payload) AS payload FROM replace_rows ORDER BY id'))[0];
      const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({
        id: '', host: '127.0.0.1', dialect, port, name, database, user: sourceDatabase, password, rememberPassword: false, group: '', color: '#123456',
      });
      const ids = await page.evaluate(async profiles => {
        const result: string[] = [];
        for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
        return result;
      }, [profile(sourcePort, sourceDatabase, '替换来源'), profile(targetPort, targetDatabase, '替换目标'),
        profile(targetPort, targetDatabase, '目标同库别名')]);
      await page.reload();
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
      const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
      await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
      await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
      await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
      await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('replace');
      const alert = dialog.getByRole('alert'), confirm = dialog.getByRole('textbox', { name: transfer.targetHint, exact: true });
      const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
      const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
      const ack = dialog.getByRole('checkbox', { name: transfer.replaceAcknowledge, exact: true });
      const preview = async () => {
        await review.click();
        await expect(confirm).toBeVisible({ timeout: 20000 });
        await expect(apply).toBeDisabled();
      };
      const select = async (...names: string[]) => {
        const clear = dialog.getByRole('button', { name: transfer.clearSelection, exact: true });
        if (await clear.isEnabled()) await clear.click();
        for (const name of names) await dialog.getByRole('checkbox', { name, exact: true }).check();
      };
      const submit = async () => {
        await confirm.fill(targetDatabase);
        await expect(apply).toBeDisabled();
        await ack.check();
        await apply.click();
      };
      const receipt = dialog.getByRole('status');
      await select('replace_rows', 'replace_empty');
      await preview();
      await expect(dialog.getByText(transfer.replaceCount('replace_rows', 2, 1), { exact: true })).toBeVisible();
      await expect(dialog.getByText(transfer.replaceCount('replace_empty', 1, 0), { exact: true })).toBeVisible();
      await dialog.getByText(transfer.replaceSql, { exact: true }).click();
      const sql = await dialog.locator('pre').innerText();
      expect(sql).toMatch(/^DELETE FROM /);
      expect(sql).toContain('INSERT INTO `' + targetDatabase + '`.`replace_rows`');
      await source.query('UPDATE replace_rows SET amount = 21 WHERE id = 3');
      await submit();
      await expect(alert).toContainText('来源数据已变化');
      expect(await readRows()).toEqual(originalRows);

      await preview();
      await observer.query('UPDATE replace_rows SET amount = 12 WHERE id = 1');
      await submit();
      await expect(alert).toContainText('目标原有数据已变化');
      expect(await readRows()).toEqual([{ ...originalRows[0], amount: 12 }, originalRows[1]]);
      await observer.query('UPDATE replace_rows SET amount = 10 WHERE id = 1');

      await preview();
      await observer.query('CREATE TABLE replace_outside (id INT PRIMARY KEY, FOREIGN KEY(id) REFERENCES ??.??(id) ON DELETE CASCADE) ENGINE=InnoDB',
        [referenceDatabase, aliases ? 'REPLACE_ROWS' : 'replace_rows']);
      await observer.query('INSERT INTO replace_outside VALUES (1)');
      expect((await observer.query('SELECT REFERENCED_TABLE_SCHEMA AS db, REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE ' +
        "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='replace_outside' AND REFERENCED_TABLE_NAME IS NOT NULL"))[0]).toEqual([
        { db: nameMode === 1 ? targetDatabase : referenceDatabase, parent: nameMode === 2 ? 'REPLACE_ROWS' : 'replace_rows' },
      ]);
      await submit();
      await expect(alert).toContainText('被批次外的表 ' + targetDatabase + '.replace_outside 引用');
      expect(await readRows()).toEqual(originalRows);
      expect((await observer.query('SELECT id FROM replace_outside'))[0]).toEqual([{ id: 1 }]);
      await review.click();
      await expect(alert).toContainText('被批次外的表');
      await expect(confirm).toHaveCount(0);
      await observer.query('DROP TABLE replace_outside');

      await select('replace_rows', 'replace_child');
      await preview();
      await submit();
      await expect(receipt).toContainText('ER_NO_REFERENCED_ROW_2', { timeout: 20000 });
      // 子表回写需要目标中不存在的父值，前面两张表的删除必须一并回滚。
      expect(await readRows()).toEqual(originalRows);
      expect((await observer.query('SELECT id,parent_id FROM replace_child'))[0]).toEqual([{ id: 7, parent_id: 7 }]);
      expect((await observer.query('SELECT id FROM replace_parent'))[0]).toEqual([{ id: 7 }]);

      await select('replace_rows', 'replace_empty');
      await preview();
      await submit();
      await expect(receipt).toContainText(transfer.completed, { timeout: 20000 });
      await expect(receipt.getByText(/replace_rows.*已移除 2 行.*已提交 1 行/)).toBeVisible();
      expect(await readRows()).toEqual([{ id: 3, amount: 21, payload: '00FF' }]);
      expect((await observer.query('SELECT id FROM replace_empty'))[0]).toEqual([]);
      await receipt.screenshot({ path: info.outputPath('替换现有表回执.png') });

      await select('replace_cycle_b', 'replace_cycle_a');
      await preview();
      await expect(dialog.getByText(transfer.verifyForeignKeysBeforeCommit, { exact: true })).toBeVisible();
      await submit();
      await expect(receipt).toContainText(transfer.completed, { timeout: 20000 });
      expect((await observer.query('SELECT id,peer FROM replace_cycle_a'))[0]).toEqual([{ id: 1, peer: 2 }]);
      expect((await observer.query('SELECT id,peer FROM replace_cycle_b'))[0]).toEqual([{ id: 2, peer: 1 }]);
      await expect(observer.query('INSERT INTO replace_cycle_b VALUES (3,99)')).rejects.toHaveProperty('code', 'ER_NO_REFERENCED_ROW_2');

      await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[1]);
      await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
      await select('replace_map');
      await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[2]);
      await review.click();
      await expect(alert).toContainText('无法区分源表与目标表');
      await expect(confirm).toHaveCount(0);
      await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
      await review.click();
      await expect(alert).toContainText('同库传输时，每张源表都须指定不同名称的目标表');
      await dialog.getByLabel(transfer.targetTable, { exact: true }).fill(mappedTable);
      await dialog.getByRole('button', { name: transfer.loadFields, exact: true }).click();
      await dialog.getByRole('combobox', { name: transfer.mappingTarget('old_payload'), exact: true }).selectOption('payload');
      await dialog.getByRole('button', { name: transfer.saveMapping, exact: true }).click();
      const readMappedRows = async () => (await observer.query('SELECT id,note,HEX(payload) AS payload FROM ??', [mappedTable]))[0];
      await preview();
      await observer.query('CREATE TABLE replace_map_watch (id INT PRIMARY KEY, FOREIGN KEY(id) REFERENCES ??(id)) ENGINE=InnoDB', [mappedTable]);
      await observer.query('INSERT INTO replace_map_watch VALUES (1)');
      await submit();
      await expect(alert).toContainText(`替换目标表 ${mappedTable} 被批次外的表`);
      expect(await readMappedRows()).toEqual([{ id: 1, note: 99, payload: 'ABBA' }]);
      await observer.query('DROP TABLE replace_map_watch');

      await preview();
      await observer.query('UPDATE ?? SET note=98 WHERE id=1', [mappedTable]);
      await submit();
      await expect(alert).toContainText('目标原有数据已变化');
      expect(await readMappedRows()).toEqual([{ id: 1, note: 98, payload: 'ABBA' }]);

      await preview();
      await submit();
      await expect(receipt).toContainText(transfer.completed, { timeout: 20000 });
      await expect(receipt.getByText(new RegExp(`replace_map → ${mappedTable}.*已移除 1 行.*已提交 1 行`))).toBeVisible();
      expect(await readMappedRows()).toEqual([{ id: 5, note: 17, payload: '00F0' }]);
      expect((await observer.query('SELECT id,retired,HEX(old_payload) AS payload FROM replace_map'))[0]).toEqual([{ id: 5, retired: 8, payload: '00F0' }]);
      await receipt.screenshot({ path: info.outputPath('字段映射替换回执.png') });
      expect(pageErrors).toEqual([]);
      await confirmOwnedDesktopExit(info);
    } finally { await source.end(); }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await observer.end(); }
});
