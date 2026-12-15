import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle, type MysqlDataTransferPreviewInput } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('按精确条件传输部分新表记录、向已有表追加及替换', async ({}, info) => {
  test.setTimeout(115000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password,
    charset: 'utf8mb4_bin', supportBigNumbers: true, bigNumberStrings: true });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    const highId = '9007199254740993';
    await source.query('CREATE TABLE filtered_copy (id BIGINT UNSIGNED PRIMARY KEY, payload LONGBLOB) ENGINE=InnoDB');
    await source.query("INSERT INTO filtered_copy VALUES (9007199254740992,REPEAT('x',600000)),(9007199254740993,X'01FF')");
    await source.query('CREATE TABLE full_copy (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('INSERT INTO full_copy VALUES (71)');
    await source.query('CREATE TABLE incoming_src (id INT PRIMARY KEY, note VARCHAR(40), gate VARCHAR(40)) ENGINE=InnoDB');
    await target.query('CREATE TABLE incoming_out (id INT PRIMARY KEY, note VARCHAR(40)) ENGINE=InnoDB');
    await target.query("INSERT INTO incoming_out VALUES (9,'原有')");
    const textValue = "保留%'\\? 🚢 ";
    await source.query("INSERT INTO incoming_src VALUES (1,'字面匹配',?),(2,'跳过','其它'),(3,'空值',NULL)", [textValue]);
    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({ id: '', dialect, name, group: '',
      color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const item of profiles) result.push((await window.dbark.invoke('connections.save', item)).id);
      return result;
    }, [profile(ports[0], sourceDb, '筛选传输来源'), profile(ports[1], targetDb, '筛选传输目标')]);
    await page.reload();
    const endpoints = { source: { connectionId: ids[0], database: sourceDb }, target: { connectionId: ids[1], database: targetDb } };
    const previewTransfer = (request: Omit<MysqlDataTransferPreviewInput, 'taskId'>) =>
      page.evaluate(input => window.dbark.invoke('mysql.dataTransfer.preview', { ...input, taskId: crypto.randomUUID() }), request);
    const applyTransfer = (previewId: string) => page.evaluate(input => window.dbark.invoke('mysql.dataTransfer.apply', {
      ...input, taskId: crypto.randomUUID(), confirmation: input.target.database, acknowledge: true,
    }), { ...endpoints, previewId });
    const whole = await previewTransfer({ ...endpoints, content: 'all', tables: ['full_copy'],
      tableNames: [{ source: 'full_copy', target: 'whole_preview' }] });
    expect(whole.sourceSelection).toEqual([{ name: 'whole_preview', sourceName: 'full_copy', rows: 1, filtered: false }]);
    await source.query('UPDATE full_copy SET id=72 WHERE id=71');
    await expect(applyTransfer(whole.previewId)).rejects.toThrow('来源数据已变化，请重新预览');
    expect((await target.query("SHOW TABLES LIKE 'whole_preview'"))[0]).toEqual([]);
    await source.query('UPDATE full_copy SET id=71 WHERE id=72');

    const appendFull = await previewTransfer({ ...endpoints, content: 'append', tables: ['incoming_src'],
      tableNames: [{ source: 'incoming_src', target: 'incoming_out' }],
      mappings: [{ table: 'incoming_src', fields: [{ source: 'id', target: 'id' }, { source: 'note', target: 'note' }, { source: 'gate', target: null }] }],
    });
    expect(appendFull.sourceSelection?.[0]).toMatchObject({ rows: 3, filtered: false });
    await source.query("UPDATE incoming_src SET note='继续跳过' WHERE id=2");
    await expect(applyTransfer(appendFull.previewId)).rejects.toThrow('来源数据已变化，请重新预览');
    expect((await target.query('SELECT * FROM incoming_out'))[0]).toEqual([{ id: 9, note: '原有' }]);

    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    for (const name of ['filtered_copy', 'full_copy']) await dialog.getByRole('checkbox', { name, exact: true }).check();
    const filter = dialog.locator('details').filter({ has: page.getByText(transfer.sourceFilters, { exact: true }) });
    await filter.locator('summary').click();
    await filter.getByLabel(transfer.chooseFilterTable, { exact: true }).selectOption('filtered_copy');
    await filter.getByRole('button', { name: transfer.readFilterFields, exact: true }).click();
    const addId = async (value: string) => {
      await filter.getByLabel(zh.table.text009, { exact: true }).selectOption('id');
      await filter.getByLabel(zh.table.filterOperatorLabel, { exact: true }).selectOption('=');
      await filter.getByLabel(zh.table.text011, { exact: true }).fill(value);
      await filter.getByRole('button', { name: zh.table.text013, exact: true }).click();
    };
    await addId(highId);
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    const confirm = async (acknowledgement: string) => {
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
      await dialog.getByRole('checkbox', { name: acknowledgement, exact: true }).check();
    };
    const ready = async () => {
      await review.click();
      const scope = dialog.getByRole('region', { name: transfer.sourceSelection, exact: true });
      await expect(scope.getByText(transfer.sourceRowCount('filtered_copy', 1) + ' · ' + transfer.filteredRows, { exact: true })).toBeVisible();
      await expect(scope.getByText(transfer.sourceRowCount('full_copy', 1) + ' · ' + transfer.allSourceRows, { exact: true })).toBeVisible();
      await confirm(transfer.acknowledge);
    };
    const completed = () => dialog.getByRole('status').filter({ hasText: transfer.completed });
    await ready();
    await source.query('UPDATE filtered_copy SET payload=X\'02FF\' WHERE id=9007199254740993');
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('来源待传输记录已变化');
    expect((await target.query("SHOW TABLES LIKE 'filtered_copy'"))[0]).toEqual([]);
    expect((await target.query("SHOW TABLES LIKE 'full_copy'"))[0]).toEqual([]);
    await ready();
    await source.query("UPDATE filtered_copy SET payload=REPEAT('y',600000) WHERE id=9007199254740992");
    await apply.click();
    await expect(completed()).toBeVisible();
    expect((await target.query('SELECT id,HEX(payload) AS payload FROM filtered_copy'))[0]).toEqual([{ id: highId, payload: '02FF' }]);
    expect((await target.query('SELECT id FROM full_copy'))[0]).toEqual([{ id: 71 }]);

    await target.query("INSERT INTO filtered_copy VALUES (8,X'00')");
    await dialog.getByRole('checkbox', { name: 'full_copy', exact: true }).uncheck();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('replace');
    await filter.getByRole('button', { name: zh.common.clearAll, exact: true }).click();
    await addId('0');
    await review.click();
    await expect(dialog.getByText(transfer.emptyFilteredReplacement('filtered_copy'), { exact: true })).toBeVisible();
    await expect(apply).toBeDisabled();
    await filter.getByRole('button', { name: zh.common.clearAll, exact: true }).click();
    await addId(highId);
    await review.click();
    await expect(dialog.getByText(transfer.replaceCount('filtered_copy', 2, 1) + ' · ' + transfer.filteredRows, { exact: true })).toBeVisible();
    await confirm(transfer.replaceFilteredAcknowledge);
    await apply.click();
    await expect(completed()).toBeVisible();
    expect((await target.query('SELECT id,HEX(payload) AS payload FROM filtered_copy'))[0]).toEqual([{ id: highId, payload: '02FF' }]);
    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();

    // 筛选按完整源目录执行，条件列本身不向目标写入。
    const appendConfig: Omit<MysqlDataTransferPreviewInput, 'taskId'> = { source: { connectionId: ids[0], database: sourceDb },
      target: { connectionId: ids[1], database: targetDb }, tables: ['incoming_src'], content: 'append',
      tableNames: [{ source: 'incoming_src', target: 'incoming_out' }],
      mappings: [{ table: 'incoming_src', fields: [{ source: 'id', target: 'id' }, { source: 'note', target: 'note' }, { source: 'gate', target: null }] }],
      sourceFilters: [{ table: 'incoming_src', filterMode: 'any', filters: [
        { column: 'gate', operator: 'TEXT EQUALS', value: textValue }, { column: 'gate', operator: 'IS NULL' },
      ] }] };
    const runTransfer = (config: typeof appendConfig) => page.evaluate(async input => {
      const preview = await window.dbark.invoke('mysql.dataTransfer.preview', { ...input, taskId: crypto.randomUUID() });
      try {
        const result = await window.dbark.invoke('mysql.dataTransfer.apply', { taskId: crypto.randomUUID(), previewId: preview.previewId,
          source: input.source, target: input.target, confirmation: input.target.database, acknowledge: true });
        return { selection: preview.sourceSelection, status: result.status };
      } finally { await window.dbark.invoke('mysql.dataTransfer.release', { previewId: preview.previewId }); }
    }, config);
    const appended = await runTransfer(appendConfig);
    expect(appended).toEqual({ status: 'completed', selection: [{ name: 'incoming_out', sourceName: 'incoming_src', rows: 2, filtered: true }] });
    expect((await target.query('SELECT * FROM incoming_out ORDER BY id'))[0]).toEqual([{ id: 1, note: '字面匹配' }, { id: 3, note: '空值' }, { id: 9, note: '原有' }]);

    await source.query('CREATE TABLE filter_parent (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('CREATE TABLE filter_child (id INT PRIMARY KEY, parent_id INT NOT NULL, ' +
      'CONSTRAINT fk_filter_parent FOREIGN KEY(parent_id) REFERENCES filter_parent(id)) ENGINE=InnoDB');
    await source.query('INSERT INTO filter_parent VALUES (1),(2)');
    await source.query('INSERT INTO filter_child VALUES (1,1)');
    const orphaned = await runTransfer({ source: appendConfig.source, target: appendConfig.target, content: 'all', tables: ['filter_child', 'filter_parent'],
      sourceFilters: [{ table: 'filter_parent', filterMode: 'all', filters: [{ column: 'id', operator: '=', value: '2' }] }] });
    expect(orphaned.status).toBe('incomplete');
    expect((await target.query('SELECT id FROM filter_parent'))[0]).toEqual([]);
    expect((await target.query('SELECT id FROM filter_child'))[0]).toEqual([]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
