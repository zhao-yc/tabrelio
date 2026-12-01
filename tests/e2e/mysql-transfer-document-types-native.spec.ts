import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('创建、追加及替换保留 BIT 位值和 JSON，无法保真的值在写入前拦截', async ({}, info) => {
  test.setTimeout(85000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占测试实例');

  const profile = (port: number, name: string): NetworkConnectionProfile => ({
    id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, user: database, database, password, rememberPassword: false,
  });
  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user: database, database, password });
  const source = await connect(ports[0]);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1]);
    const exact = (connection: typeof source) => connection.query('SELECT id, CAST(CAST(one_bit AS UNSIGNED) AS CHAR) AS oneBit, ' +
      'CAST(CAST(nine_bits AS UNSIGNED) AS CHAR) AS nineBits, CAST(CAST(wide_bits AS UNSIGNED) AS CHAR) AS wideBits, ' +
      'CAST(payload AS CHAR CHARACTER SET utf8mb4) AS jsonText, payload IS NULL AS sqlNull, ' +
      'CAST(CAST(flags AS UNSIGNED) AS CHAR) AS setBits FROM document_rows ORDER BY id');
    const members = Array.from({ length: 64 }, (_, i) => `'flag${i + 1}'`).join(',');
    await source.query('CREATE TABLE document_rows (id INT PRIMARY KEY, one_bit BIT(1), nine_bits BIT(9), wide_bits BIT(64), ' +
      'payload JSON, flags SET(' + members + ')) ENGINE=InnoDB');
    await source.query(`INSERT INTO document_rows VALUES (1,b'1',b'111111111',b'${'1'.repeat(64)}',?,'flag64'), ` +
      `(2,b'0',b'0',b'1${'0'.repeat(63)}',NULL,'flag1'), (3,NULL,NULL,NULL,'null',NULL), (4,b'0',b'0',b'0','1.0','')`,
    ['{"n":[null,true,{"id":18446744073709551615,"text":"中文🚢\\n\\\""}],"empty":{},"arr":[]}']);
    await source.query("UPDATE document_rows SET payload=JSON_SET(payload, '$.tag', '字节') WHERE id=1");
    const [values] = await exact(source);
    expect(values).toEqual([
      { id: 1, oneBit: '1', nineBits: '511', wideBits: '18446744073709551615', jsonText: expect.stringContaining('18446744073709551615'), sqlNull: 0, setBits: '9223372036854775808' },
      { id: 2, oneBit: '0', nineBits: '0', wideBits: '9223372036854775808', jsonText: null, sqlNull: 1, setBits: '1' },
      { id: 3, oneBit: null, nineBits: null, wideBits: null, jsonText: 'null', sqlNull: 0, setBits: null },
      { id: 4, oneBit: '0', nineBits: '0', wideBits: '0', jsonText: '1.0', sqlNull: 0, setBits: '0' },
    ]);
    await source.query('CREATE TABLE document_unsafe (id INT PRIMARY KEY, payload JSON) ENGINE=InnoDB');
    if (dialect === 'mysql') {
      await source.query("INSERT INTO document_unsafe VALUES (1,JSON_ARRAY(JSON_OBJECT('date',CAST('2026-01-01' AS DATE))))");
    } else {
      await source.query('SET SESSION check_constraint_checks = OFF');
      await source.query('INSERT INTO document_unsafe VALUES (1,?)', ['{']);
      await source.query('SET SESSION check_constraint_checks = ON');
      await source.query('CREATE TABLE document_alias (id INT PRIMARY KEY, payload JSON) ENGINE=InnoDB');
      await target.query('CREATE TABLE document_alias (id INT PRIMARY KEY, payload LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin) ENGINE=InnoDB');
    }

    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
      return result;
    }, [profile(ports[0], '字段传输来源'), profile(ports[1], '字段传输目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    const select = async (name: string) => {
      const table = dialog.getByRole('checkbox', { name, exact: true });
      await expect(table).toBeVisible();
      const clear = dialog.getByRole('button', { name: transfer.clearSelection, exact: true });
      if (await clear.isEnabled()) await clear.click();
      await table.check();
    };
    const mode = dialog.getByRole('combobox', { name: transfer.mode, exact: true });
    const preview = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const receipt = dialog.getByRole('status');
    const submit = async (acknowledgement: string) => {
      await preview.click();
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(database);
      await dialog.getByRole('checkbox', { name: acknowledgement, exact: true }).check();
      await dialog.getByRole('button', { name: transfer.apply, exact: true }).click();
    };
    await select('document_rows');
    await submit(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect((await exact(target))[0]).toEqual(values);
    await expect(target.query('INSERT INTO document_rows (id, payload) VALUES (90,?)', ['{'])).rejects.toHaveProperty('errno', dialect === 'mysql' ? 3140 : 4025);

    await target.query('DELETE FROM document_rows');
    await target.query("INSERT INTO document_rows VALUES (9,b'1',b'1',b'1','{}','flag1,flag64')");
    await mode.selectOption('append');
    await submit(transfer.appendAcknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect((await exact(target))[0]).toEqual([...(values as unknown[]),
      { id: 9, oneBit: '1', nineBits: '1', wideBits: '1', jsonText: '{}', sqlNull: 0, setBits: '9223372036854775809' }]);

    if (dialect === 'mariadb') {
      await select('document_alias');
      await preview.click();
      await expect(dialog.getByRole('alert')).toContainText('类型或字符编码不同');
      await select('document_rows');
    }
    await mode.selectOption('replace');
    await submit(transfer.replaceAcknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect((await exact(target))[0]).toEqual(values);

    await mode.selectOption('all');
    await select('document_unsafe');
    await submit(transfer.acknowledge);
    const alert = dialog.getByRole('alert');
    await expect(alert).toContainText(dialect === 'mysql' ? '含无法通过文本保真的 MySQL JSON 原生值' : '含无效 JSON');
    expect((await target.query("SHOW TABLES LIKE 'document_unsafe'"))[0]).toEqual([]);
    if (dialect === 'mysql') {
      await source.query('UPDATE document_unsafe SET payload = JSON_ARRAY(CAST(1 AS UNSIGNED))');
      await submit(transfer.acknowledge);
      await expect(alert).toContainText('含无法通过文本保真的 MySQL JSON 原生值');
      expect((await target.query("SHOW TABLES LIKE 'document_unsafe'"))[0]).toEqual([]);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
