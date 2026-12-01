import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('按生成列定义建表，写入普通字段，生成值不一致时回滚追加和替换', async ({}, info) => {
  test.setTimeout(85000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占测试实例');

  const profile = (port: number, name: string): NetworkConnectionProfile => ({
    id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: database, password, rememberPassword: false,
  });
  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user: database, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0]);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1]);
    const data = async (connection: typeof source) => (await connection.execute<RowDataPacket[]>(
      'SELECT id,amount,computed,label,folded,ratio FROM generated_rows ORDER BY id'))[0];
    const structure = async (connection: typeof source, name: string) => {
      const [ddl] = (await connection.query<RowDataPacket[]>('SHOW CREATE TABLE ??', [name]))[0];
      const [catalog] = await connection.execute<RowDataPacket[]>('SELECT COLUMN_NAME, COLUMN_TYPE, EXTRA, GENERATION_EXPRESSION, ' +
        'CHARACTER_SET_NAME, COLLATION_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION', [database, name]);
      return { ddl: String(ddl['Create Table']).replaceAll(' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin', ' COLLATE utf8mb4_bin'), catalog };
    };
    await source.query("CREATE TABLE generated_rows (id INT PRIMARY KEY, amount DECIMAL(15,4) NOT NULL, payload JSON, " +
      "computed DECIMAL(17,4) AS (amount*2) STORED, label VARCHAR(64) AS (JSON_UNQUOTE(JSON_EXTRACT(payload,'$.label'))) VIRTUAL, " +
      "folded VARCHAR(64) AS (UPPER(CONCAT(COALESCE(label,''),'中文','a''b'))) VIRTUAL, ratio DOUBLE AS (amount/16) VIRTUAL, " +
      "KEY ix_computed(computed), KEY ix_folded(folded)) ENGINE=InnoDB");
    await source.execute('INSERT INTO generated_rows (id,amount,payload) VALUES (1,?,?),(2,0,NULL)', ['12345.4321', '{"label":"仓库🚢"}']);
    const expected = await data(source);
    expect(expected).toEqual([
      { id: 1, amount: '12345.4321', computed: '24690.8642', label: '仓库🚢', folded: "仓库🚢中文A'B", ratio: 771.58950625 },
      { id: 2, amount: '0.0000', computed: '0.0000', label: null, folded: "中文A'B", ratio: 0 },
    ]);
    await source.query('CREATE TABLE generated_schema LIKE generated_rows');
    await source.query('INSERT INTO generated_schema (id,amount) VALUES (1,1)');
    const unsafe = dialect === 'mariadb' ? 'id INT PRIMARY KEY, nonce VARCHAR(64) AS (UUID()) VIRTUAL'
      : "id INT PRIMARY KEY, label VARCHAR(64) AS (CONCAT(id,'🚢')) VIRTUAL";
    await source.query('CREATE TABLE generated_unsafe (' + unsafe + ') ENGINE=InnoDB');

    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
      return result;
    }, [profile(ports[0], '生成列来源'), profile(ports[1], '生成列目标')]);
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
    const confirm = async (acknowledgement: string) => {
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(database);
      await dialog.getByRole('checkbox', { name: acknowledgement, exact: true }).check();
      await dialog.getByRole('button', { name: transfer.apply, exact: true }).click();
    };
    const submit = async (acknowledgement: string) => { await preview.click(); await confirm(acknowledgement); };

    await mode.selectOption('schema');
    await select('generated_schema');
    await submit(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await structure(target, 'generated_schema')).toEqual(await structure(source, 'generated_schema'));
    expect((await target.query('SELECT id FROM generated_schema'))[0]).toEqual([]);

    await mode.selectOption('all');
    await select('generated_rows');
    await submit(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await structure(target, 'generated_rows')).toEqual(await structure(source, 'generated_rows'));
    expect(await data(target)).toEqual(expected);

    await target.query('DELETE FROM generated_rows');
    await target.query('INSERT INTO generated_rows (id,amount) VALUES (9,512)');
    await target.query('ALTER TABLE generated_rows MODIFY COLUMN ratio DOUBLE AS (amount/8) VIRTUAL');
    const different = await data(target);
    await mode.selectOption('append');
    await preview.click();
    await dialog.getByText(transfer.showMapping, { exact: true }).click();
    await expect(dialog.getByText(transfer.generatedFields(['computed', 'label', 'folded', 'ratio']), { exact: true })).toBeVisible();
    await dialog.getByText(transfer.appendSql, { exact: true }).click();
    await expect(dialog.locator('pre')).toContainText('(`id`, `amount`, `payload`) VALUES (?, ?, ?)');
    await confirm(transfer.appendAcknowledge);
    await expect(receipt).toContainText('整批追加已回滚');
    expect(await data(target)).toEqual(different);

    await mode.selectOption('replace');
    await submit(transfer.replaceAcknowledge);
    await expect(receipt).toContainText('整批替换已回滚');
    expect(await data(target)).toEqual(different);
    await target.query('ALTER TABLE generated_rows MODIFY COLUMN ratio DOUBLE AS (amount/16) VIRTUAL');
    const present = await data(target);

    await mode.selectOption('append');
    await dialog.getByRole('button', { name: transfer.loadFields, exact: true }).click();
    const generatedField = dialog.getByLabel(transfer.mappingTarget('ratio'), { exact: true });
    await expect(generatedField.getByRole('option', { name: /ratio.*生成列，仅校验/ })).toBeAttached();
    await dialog.getByRole('button', { name: transfer.saveMapping, exact: true }).click();
    await submit(transfer.appendAcknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await data(target)).toEqual([...expected, ...present]);
    await mode.selectOption('replace');
    await submit(transfer.replaceAcknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await data(target)).toEqual(expected);

    await mode.selectOption('all');
    await select('generated_unsafe');
    await preview.click();
    await expect(dialog.getByRole('alert')).toContainText(dialect === 'mariadb' ? '无法验证可重复计算' : '生成列目录与完整定义不一致');
    expect((await target.query("SHOW TABLES LIKE 'generated_unsafe'"))[0]).toEqual([]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
