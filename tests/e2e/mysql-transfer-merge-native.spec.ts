import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle, type MysqlDataTransferConfiguration } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('按复合主键合并已存在表，复核源和目标并保护整批事务', async ({}, info) => {
  test.setTimeout(115000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password,
    charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    await source.query('CREATE TABLE merge_incoming (site BINARY(2), seq BIGINT UNSIGNED, name VARCHAR(40), ' +
      'amount DECIMAL(24,4), payload VARBINARY(16), PRIMARY KEY (site,seq)) ENGINE=InnoDB');
    await target.query('CREATE TABLE merge_live (seq BIGINT UNSIGNED, area BINARY(2), name VARCHAR(40), amount DECIMAL(24,4), ' +
      "payload VARBINARY(16), note VARCHAR(32) NOT NULL DEFAULT '目标默认', " +
      'seen TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (seq,area), UNIQUE KEY uq_name(name)) ENGINE=InnoDB');
    await source.query("INSERT INTO merge_incoming VALUES (X'00FF',9007199254740992,'已匹配一',9007199254740993.2500,X'00FF')," +
      "(X'00FF',9007199254740993,'已匹配二',-1.4321,NULL),(X'00FF',9007199254740994,'新增',3.0000,X'FE'),(X'0100',9007199254740999,'过滤掉',4,NULL)");
    await target.query("INSERT INTO merge_live VALUES (9007199254740992,X'00FF','旧一',0,X'12','保留一','2026-01-01 10:20:30.123456')," +
      "(9007199254740993,X'00FF','旧二',1,NULL,'保留二','2026-01-02 10:20:30.123456')," +
      "(9007199254740995,X'2222','目标独有',2,X'AA','保留三','2026-01-03 10:20:30.123456')");
    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({ id: '', dialect, name, group: '',
      color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(ports[0], sourceDb, '主键合并来源'), profile(ports[1], targetDb, '主键合并目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'merge_incoming', exact: true }).check();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('merge');
    await dialog.getByLabel(transfer.targetTable, { exact: true }).fill('merge_live');
    await dialog.getByRole('button', { name: transfer.loadFields, exact: true }).click();
    await dialog.getByRole('combobox', { name: transfer.mappingTarget('site'), exact: true }).selectOption('area');
    await dialog.getByRole('button', { name: transfer.saveMapping, exact: true }).click();
    const filters = dialog.locator('details').filter({ has: page.getByText(transfer.sourceFilters, { exact: true }) });
    await filters.locator('summary').click();
    await filters.getByRole('button', { name: transfer.readFilterFields, exact: true }).click();
    await filters.getByLabel(zh.table.text009, { exact: true }).selectOption('seq');
    await filters.getByLabel(zh.table.filterOperatorLabel, { exact: true }).selectOption('<');
    await filters.getByLabel(zh.table.text011, { exact: true }).fill('9007199254740999');
    await filters.getByRole('button', { name: zh.table.text013, exact: true }).click();
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    const ready = async () => {
      await dialog.getByRole('button', { name: transfer.preview, exact: true }).click();
      await expect(dialog.getByText(transfer.mergeCount(transfer.tablePair('merge_incoming', 'merge_live'),
        ['area', 'seq'], 2, 1, 1), { exact: false })).toBeVisible();
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
      await dialog.getByRole('checkbox', { name: transfer.mergeAcknowledge, exact: true }).check();
    };
    await ready();
    await target.query("UPDATE merge_live SET note='预览后更新', seen=seen WHERE seq=9007199254740992");
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('目标数据或主键配对已变化');
    await ready();
    await source.query('UPDATE merge_incoming SET amount=-1.4322 WHERE seq=9007199254740993');
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('来源待传输记录已变化');
    await ready();
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText(transfer.mergeReceipt(2, 1));
    const values = (await target.query('SELECT CAST(seq AS CHAR) AS seq, HEX(area) AS area, name, CAST(amount AS CHAR) AS amount, ' +
      'HEX(payload) AS payload, note, CAST(seen AS CHAR) AS seen FROM merge_live ORDER BY seq'))[0];
    expect(values).toEqual([
      { seq: '9007199254740992', area: '00FF', name: '已匹配一', amount: '9007199254740993.2500', payload: '00FF', note: '预览后更新', seen: '2026-01-01 10:20:30.123456' },
      { seq: '9007199254740993', area: '00FF', name: '已匹配二', amount: '-1.4322', payload: null, note: '保留二', seen: '2026-01-02 10:20:30.123456' },
      { seq: '9007199254740994', area: '00FF', name: '新增', amount: '3.0000', payload: 'FE', note: '目标默认', seen: expect.any(String) },
      { seq: '9007199254740995', area: '2222', name: '目标独有', amount: '2.0000', payload: 'AA', note: '保留三', seen: '2026-01-03 10:20:30.123456' },
    ]);
    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();

    for (const connection of [source, target]) for (const table of ['merge_a', 'merge_b'])
      await connection.query('CREATE TABLE ' + table + ' (id INT PRIMARY KEY, n INT NOT NULL UNIQUE) ENGINE=InnoDB');
    await source.query('INSERT INTO merge_a VALUES (1,7),(3,9)');
    await source.query('INSERT INTO merge_b VALUES (2,9)');
    await target.query('INSERT INTO merge_a VALUES (1,1)');
    await target.query('INSERT INTO merge_b VALUES (1,9)');
    const config: MysqlDataTransferConfiguration = { content: 'merge', tables: ['merge_a', 'merge_b'],
      source: { connectionId: ids[0], database: sourceDb }, target: { connectionId: ids[1], database: targetDb } };
    const run = (configuration: MysqlDataTransferConfiguration) => page.evaluate(async input => {
      const preview = await window.dbark.invoke('mysql.dataTransfer.preview', { ...input, taskId: crypto.randomUUID() });
      try {
        return await window.dbark.invoke('mysql.dataTransfer.apply', { taskId: crypto.randomUUID(), previewId: preview.previewId,
          source: input.source, target: input.target, confirmation: input.target.database, acknowledge: true });
      } finally { await window.dbark.invoke('mysql.dataTransfer.release', { previewId: preview.previewId }); }
    }, configuration);
    const result = await run(config);
    expect(result).toMatchObject({ status: 'incomplete', message: expect.stringContaining('整批合并已回滚') });
    expect((await target.query('SELECT * FROM merge_a ORDER BY id'))[0]).toEqual([{ id: 1, n: 1 }]);
    expect((await target.query('SELECT * FROM merge_b ORDER BY id'))[0]).toEqual([{ id: 1, n: 9 }]);

    for (const connection of [source, target]) {
      await connection.query('CREATE TABLE merge_clock (stamp TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ' +
        'ON UPDATE CURRENT_TIMESTAMP(6) PRIMARY KEY, n INT) ENGINE=InnoDB');
      await connection.query('CREATE TABLE merge_text_key (tag VARCHAR(20) COLLATE utf8mb4_general_ci PRIMARY KEY, n INT) ENGINE=InnoDB');
      await connection.query('CREATE TABLE merge_alt_parent (id INT PRIMARY KEY, code INT NOT NULL UNIQUE) ENGINE=InnoDB');
    }
    const stamp = '2026-01-01 12:30:45.123456';
    await target.query('ALTER TABLE merge_clock ADD COLUMN required_note VARCHAR(20) NOT NULL');
    await source.query('INSERT INTO merge_clock VALUES (?,7)', [stamp]);
    await target.query("INSERT INTO merge_clock VALUES (?,1,'保留必填值')", [stamp]);
    expect(await run({ ...config, tables: ['merge_clock'] })).toMatchObject({ status: 'completed',
      tables: [{ name: 'merge_clock', matchedRows: 1, insertedRows: 0 }] });
    const clockRows = async () => (await target!.query('SELECT CAST(stamp AS CHAR) AS stamp,n,required_note FROM merge_clock'))[0];
    expect(await clockRows()).toEqual([{ stamp, n: 7, required_note: '保留必填值' }]);
    await source.query("INSERT INTO merge_clock VALUES ('2026-01-02 12:30:45.123456',9)");
    await expect(run({ ...config, tables: ['merge_clock'] })).rejects.toThrow('目标字段「required_note」没有默认值');
    expect(await clockRows()).toEqual([{ stamp, n: 7, required_note: '保留必填值' }]);

    await source.query("INSERT INTO merge_text_key VALUES ('ABC',7)");
    await target.query("INSERT INTO merge_text_key VALUES ('abc',1)");
    expect(await run({ ...config, tables: ['merge_text_key'] })).toMatchObject({ status: 'incomplete', message: expect.stringContaining('整批合并已回滚') });
    expect((await target.query('SELECT * FROM merge_text_key'))[0]).toEqual([{ tag: 'abc', n: 1 }]);

    const [settings] = await target.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS nameMode');
    const aliases = Number(settings[0].nameMode) === 2;
    const reference = { db: aliases ? targetDb.toUpperCase() : targetDb, parent: aliases ? 'MERGE_ALT_PARENT' : 'merge_alt_parent' };
    await target.query('CREATE TABLE merge_alt_child (id INT PRIMARY KEY, code INT, CONSTRAINT fk_merge_alt FOREIGN KEY (code) ' +
      'REFERENCES ??.?? (code) ON UPDATE CASCADE) ENGINE=InnoDB', [reference.db, reference.parent]);
    await source.query('INSERT INTO merge_alt_parent VALUES (1,7)');
    await target.query('INSERT INTO merge_alt_parent VALUES (1,1)');
    await target.query('INSERT INTO merge_alt_child VALUES (2,1)');
    expect((await target.query('SELECT REFERENCED_TABLE_SCHEMA AS db, REFERENCED_TABLE_NAME AS parent ' +
      "FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND CONSTRAINT_NAME='fk_merge_alt'"))[0]).toEqual([reference]);
    await expect(run({ ...config, tables: ['merge_alt_parent'] })).rejects.toThrow('外键「fk_merge_alt」引用的目标字段');
    expect((await target.query('SELECT * FROM merge_alt_child'))[0]).toEqual([{ id: 2, code: 1 }]);
    expect((await target.query('SELECT * FROM merge_alt_parent'))[0]).toEqual([{ id: 1, code: 1 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
