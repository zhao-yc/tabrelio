import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle, type MysqlDataTransferConfiguration } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('选择目标复合唯一键传输，两端主键独立且保留 NULL 键原行', async ({}, info) => {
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
    await source.query('CREATE TABLE incoming_job (id INT PRIMARY KEY, customer INT, ticket VARCHAR(30) COLLATE utf8mb4_general_ci, ' +
      'amount DECIMAL(24,4)) ENGINE=InnoDB');
    await target.query('CREATE TABLE job_live (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, client INT, ref VARCHAR(30) COLLATE utf8mb4_general_ci, ' +
      'qty DECIMAL(24,4), prefix_token VARCHAR(30), UNIQUE KEY uq_record (ref,client), UNIQUE KEY uq_prefix (prefix_token(3))) ENGINE=InnoDB');
    await source.query("INSERT INTO incoming_job VALUES (1,7,'任务甲',9007199254740993.2500),(2,7,'任务乙',2.1250)");
    await target.query("INSERT INTO job_live VALUES (100,7,'任务甲',1,NULL),(200,NULL,'任务甲',8,NULL),(201,NULL,'任务甲',9,NULL)");
    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({ id: '', dialect, name, group: '',
      color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(ports[0], sourceDb, '唯一键来源'), profile(ports[1], targetDb, '唯一键目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'incoming_job', exact: true }).check();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('merge');
    await dialog.getByLabel(transfer.targetTable, { exact: true }).fill('job_live');
    const loadFields = dialog.getByRole('button', { name: transfer.loadFields, exact: true });
    const saveMapping = dialog.getByRole('button', { name: transfer.saveMapping, exact: true });
    const key = dialog.getByRole('combobox', { name: transfer.matchKey, exact: true });
    await loadFields.click();
    await expect(key.getByRole('option', { name: /uq_prefix/ })).toHaveCount(0);
    await key.selectOption({ label: transfer.matchKeySummary('uq_record', ['ref', 'client']) });
    await saveMapping.click();
    await expect(dialog.getByRole('alert')).toContainText(transfer.unmappedMatchKey);
    for (const [name, preferred] of [['customer', 'client'], ['ticket', 'ref'], ['amount', 'qty']]) {
      await dialog.getByRole('combobox', { name: transfer.mappingTarget(name), exact: true }).selectOption(preferred);
    }
    await saveMapping.click();
    await expect(dialog.getByText(transfer.matchKeySummary('uq_record', ['ref', 'client']), { exact: true })).toBeVisible();
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    const state = async () => (await target!.query('SELECT id,client,ref,CAST(qty AS CHAR) AS qty FROM job_live ORDER BY id'))[0];
    await review.click();
    await expect(dialog.getByText(transfer.mergeCount(transfer.tablePair('incoming_job', 'job_live'), ['ref', 'client'], 1, 1, 2, 'uq_record'), { exact: true })).toBeVisible();
    await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
    await dialog.getByRole('checkbox', { name: transfer.mergeAcknowledge, exact: true }).check();
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText(transfer.mergeReceipt(1, 1));
    const merged = [
      { id: 2, client: 7, ref: '任务乙', qty: '2.1250' },
      { id: 100, client: 7, ref: '任务甲', qty: '9007199254740993.2500' },
      { id: 200, client: null, ref: '任务甲', qty: '8.0000' },
      { id: 201, client: null, ref: '任务甲', qty: '9.0000' },
    ];
    expect(await state()).toEqual(merged);

    await target.query('ALTER TABLE job_live DROP INDEX uq_record, ADD UNIQUE INDEX uq_record(client,ref)');
    await review.click();
    await expect(dialog.getByRole('alert')).toContainText('匹配键已变化');
    await loadFields.click();
    await expect(key).toHaveValue('stale');
    await key.selectOption({ label: transfer.matchKeySummary('uq_record', ['client', 'ref']) });
    await saveMapping.click();
    await review.click();
    await expect(dialog.getByText(transfer.mergeCount(transfer.tablePair('incoming_job', 'job_live'), ['client', 'ref'], 2, 0, 2, 'uq_record'), { exact: true })).toBeVisible();
    expect(await state()).toEqual(merged);
    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();

    await source.query('CREATE TABLE without_pk (code VARCHAR(30), n INT) ENGINE=InnoDB');
    await target.query('CREATE TABLE without_pk (code VARCHAR(30), n INT, UNIQUE KEY uq_code(code)) ENGINE=InnoDB');
    await source.query("INSERT INTO without_pk VALUES ('木',7),('木',9),(NULL,12),('火',6)");
    await target.query("INSERT INTO without_pk VALUES ('木',1),(NULL,4),(NULL,4)");
    const scoped: MysqlDataTransferConfiguration = {
      content: 'updateExisting', tables: ['without_pk'], source: { connectionId: ids[0], database: sourceDb },
      target: { connectionId: ids[1], database: targetDb },
      mappings: [{ table: 'without_pk', fields: [{ source: 'code', target: 'code' }, { source: 'n', target: 'n' }],
        matchKey: { name: 'uq_code', columns: ['code'] } }],
    };
    const run = (input: MysqlDataTransferConfiguration) => page.evaluate(async config => {
      const preview = await window.dbark.invoke('mysql.dataTransfer.preview', { ...config, taskId: crypto.randomUUID() });
      try {
        return await window.dbark.invoke('mysql.dataTransfer.apply', { taskId: crypto.randomUUID(), previewId: preview.previewId,
          source: config.source, target: config.target, confirmation: config.target.database, acknowledge: true });
      } finally { await window.dbark.invoke('mysql.dataTransfer.release', { previewId: preview.previewId }); }
    }, input);
    const nonNull: MysqlDataTransferConfiguration = { ...scoped, sourceFilters: [
      { table: 'without_pk', filterMode: 'all', filters: [{ column: 'code', operator: 'IS NOT NULL' }] },
    ] };
    await expect(run(nonNull)).rejects.toThrow('含重复匹配键');
    await source.query("DELETE FROM without_pk WHERE code='木' AND n=9");
    await expect(run(scoped)).rejects.toThrow('匹配键含 NULL');
    expect(await run(nonNull)).toMatchObject({ status: 'completed', tables: [{ matchedRows: 1, insertedRows: 0, skippedSourceRows: 1 }] });
    expect(await run({ ...nonNull, content: 'insertMissing' })).toMatchObject({ status: 'completed', tables: [{ matchedRows: 0, insertedRows: 1, skippedSourceRows: 1 }] });
    expect((await target.query('SELECT code,n FROM without_pk ORDER BY n'))[0]).toEqual([
      { code: null, n: 4 }, { code: null, n: 4 }, { code: '火', n: 6 }, { code: '木', n: 7 },
    ]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
