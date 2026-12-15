import { createConnection, type RowDataPacket } from 'mysql2/promise';
import { mysqlDataCompareZh as endpoint } from '../../src/shared/mysqlDataCompare';
import { fileImportConflictZh as conflicts } from '../../src/renderer/locales/fileImportConflict.zh-CN';
import { postgresRecordTransferZh as transfer } from '../../src/renderer/locales/postgresRecordTransfer.zh-CN';
import { importMappingZh as mappingText } from '../../src/renderer/locales/importMapping.zh-CN';
import { resultInsertZh as insert } from '../../src/renderer/locales/resultInsert.zh-CN';
import { tableCheckedExportZh as checked } from '../../src/renderer/locales/tableCheckedExport.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_RESULT_INSERT_MATCH_NATIVE !== '1', '需要独占 MySQL 或 MariaDB 目标库及匹配键专项夹具');

test('从收集区按唯一键写入已有表，精确匹配大整数并保留原事务语义', async ({}, info) => {
  const driver = process.env.DBARK_CHECKED_CLIPBOARD_DIALECT, database = process.env.DBARK_CHECKED_CLIPBOARD_DATABASE ?? '';
  const password = process.env.DBARK_CHECKED_CLIPBOARD_PASSWORD ?? '', port = Number(process.env.DBARK_CHECKED_CLIPBOARD_PORT);
  if ((driver !== 'mysql' && driver !== 'mariadb') || process.env.DBARK_INTEGRATION_ENABLED !== '1' || !/^tabrelio_cb_[a-f0-9]{12}$/.test(database) ||
      !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535 || info.retry || info.config.workers !== 1 ||
      process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA || process.env.DBARK_EXECUTABLE_PATH) throw Error('需要本轮独占回环实库和隔离窗口');
  const dialect: 'mysql' | 'mariadb' = driver;
  const credentials = { host: '127.0.0.1', database, user: database, password, port };
  type BrowserFixture = { credentials: typeof credentials; dialect: typeof dialect; profileName: string };
  const operator = await createConnection(credentials), profileName = '按键传输专项';
  const previousId = '9007199254740992', existingId = '9007199254740993', nextId = '18446744073709551614', newId = '18446744073709551615';
  const seeds = [[previousId, '邻近低位', '保持', '原列'], [existingId, '原有键', '原记录', '需保留'], [nextId, '邻近高位', '保持', '原列']];
  const entries = [[existingId, '新的键值', '匹配更新', '源列'], [newId, '新记录键', '首次新增', '源列'], [newId, '新记录键', '最后一次', '源列']];
  const targets = ['skip_rows', 'merge_rows', 'update_rows', 'rollback_rows'] as const;
  try {
    await operator.query(`CREATE TABLE source_rows (position INT PRIMARY KEY, id BIGINT UNSIGNED NOT NULL,
      tag VARCHAR(30) NOT NULL, note TEXT NOT NULL, kept VARCHAR(20) NOT NULL) ENGINE=InnoDB`);
    for (const [index, row] of entries.entries()) await operator.execute('INSERT INTO source_rows VALUES (?,?,?,?,?)', [index + 1, ...row]);
    for (const target of targets) {
      for (const row of seeds) await operator.execute('INSERT INTO `' + target + '` VALUES (?,?,?,?)', row);
    }
    // 其它唯一键冲突应失败，而选择的主键匹配不能回退到这个次级唯一键。
    await operator.execute('INSERT INTO rollback_rows VALUES (?,?,?,?)', ['1', '新记录键', '次级键冲突', '保持']);
    const read = async (target: typeof targets[number]) => (await operator.query<RowDataPacket[]>(
      'SELECT CAST(id AS CHAR) AS id, tag, note, kept FROM `' + target + '` AS `r` ORDER BY `r`.`id`'))[0];
    const baseline = new Map(await Promise.all(targets.map(async target => [target, await read(target)] as const)));

    await page.evaluate(async ({ credentials, dialect, profileName }: BrowserFixture) => {
      const connection = await window.dbark.invoke('connections.save', { ...credentials, dialect, id: '', name: profileName,
        group: '', color: '#123456', rememberPassword: false });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 50, activeTabId: 'match-source', tabs: [{ id: 'match-source',
        kind: 'table', title: '按键传输来源', connectionId: connection.id, database: credentials.database, table: 'source_rows' }] });
    }, { credentials, dialect, profileName } as const);
    await page.reload();
    const grid = page.locator('.table-tab:visible').getByRole('grid');
    await grid.getByRole('checkbox', { name: 'Select All', exact: true }).check();
    const group = page.getByRole('group', { name: checked.region, exact: true });
    await group.getByRole('button', { name: checked.collect, exact: true }).click();
    await expect(group.getByRole('status')).toHaveText(checked.summary(1, 3));
    const picker = page.getByRole('dialog', { name: transfer.targetPicker.collectedTitle, exact: true });
    const dialog = page.getByRole('dialog', { name: insert.stagedTitle, exact: true });
    const action = (name: string) => dialog.getByRole('button', { name, exact: true });
    async function prepare(target: typeof targets[number], mode: 'skip-existing' | 'upsert' | 'update-existing') {
      await group.getByRole('button', { name: checked.chooseTransfer, exact: true }).click();
      await picker.getByLabel(transfer.targetPicker.dialect, { exact: true }).selectOption(dialect);
      await picker.getByLabel(transfer.targetPicker.target + endpoint.connection, { exact: true }).selectOption({ label: profileName });
      await picker.getByLabel(transfer.targetPicker.target + endpoint.database, { exact: true }).selectOption(database);
      await picker.getByLabel(transfer.targetPicker.target + endpoint.table, { exact: true }).selectOption(target);
      await picker.getByRole('button', { name: transfer.targetPicker.append, exact: true }).click();
      await action(insert.metadata).click();
      if (mode === 'skip-existing') {
        const actions = dialog.getByRole('group', { name: mappingText.actions, exact: true });
        await actions.getByRole('button', { name: mappingText.position, exact: true }).click();
        await expect(dialog.getByLabel(insert.mappingColumn('position'), { exact: true })).toHaveValue('id');
        await actions.getByRole('button', { name: mappingText.clear, exact: true }).click();
        await expect(dialog.getByLabel(insert.mappingColumn('position'), { exact: true })).toHaveValue('');
        await actions.getByRole('button', { name: mappingText.name, exact: true }).click();
        await expect(dialog.getByLabel(insert.mappingColumn('id'), { exact: true })).toHaveValue('id');
      }
      await dialog.getByLabel(insert.timeZone, { exact: true }).fill('+00:00');
      if (mode === 'update-existing') await dialog.getByLabel(insert.mappingColumn('kept'), { exact: true }).selectOption('');
      await dialog.getByLabel(conflicts.mode, { exact: true }).selectOption(mode);
      await expect(action(insert.preview)).toBeDisabled();
      await dialog.getByLabel(conflicts.key, { exact: true }).selectOption('PRIMARY');
      await action(insert.preview).click();
      const sample = dialog.getByLabel(insert.matchSql, { exact: true });
      await expect(sample).toContainText('FOR UPDATE');
      await expect(sample).toContainText('AS DECIMAL(20,0)');
      if (mode === 'update-existing') await expect(sample).not.toContainText('INSERT INTO');
      if (mode === 'skip-existing') await expect(sample).not.toContainText('UPDATE `');
      expect(await read(target)).toEqual(baseline.get(target));
      await expect(action(insert.matchApply)).toBeDisabled();
      await dialog.getByLabel(insert.confirmation, { exact: true }).fill(database + '.' + target);
      await dialog.getByLabel(insert.matchAcknowledge, { exact: true }).check();
      await action(insert.matchApply).click();
    }
    await prepare('skip_rows', 'skip-existing');
    await expect(dialog.getByRole('status')).toContainText('新增 1 行，匹配更新 0 行，跳过已有 2 行');
    expect(await read('skip_rows')).toEqual([...baseline.get('skip_rows')!, { id: newId, tag: '新记录键', note: '首次新增', kept: '源列' }]);
    await action(insert.close).click();

    await prepare('merge_rows', 'upsert');
    await expect(dialog.getByRole('status')).toContainText('新增 1 行，匹配更新 2 行');
    expect(await read('merge_rows')).toEqual([baseline.get('merge_rows')![0], { id: existingId, tag: '新的键值', note: '匹配更新', kept: '源列' },
      baseline.get('merge_rows')![2], { id: newId, tag: '新记录键', note: '最后一次', kept: '源列' }]);
    await action(insert.close).click();

    await prepare('update_rows', 'update-existing');
    await expect(dialog.getByRole('status')).toContainText('新增 0 行，匹配更新 1 行，跳过已有 0 行，跳过未匹配 2 行');
    expect(await read('update_rows')).toEqual([baseline.get('update_rows')![0], { id: existingId, tag: '新的键值', note: '匹配更新', kept: '需保留' }, baseline.get('update_rows')![2]]);
    await action(insert.close).click();

    await prepare('rollback_rows', 'upsert');
    await expect(dialog.getByRole('alert')).toContainText(insert.rolledBack);
    expect(await read('rollback_rows')).toEqual(baseline.get('rollback_rows'));
    await action(insert.close).click();
    await expect(group.getByRole('status')).toHaveText(checked.summary(1, 3));
    await page.reload();
    await (await navigationMenuItem(page, { name: zh.common.taskCenter, exact: true })).click();
    const tasks = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true }).locator('.task-card');
    const receipt = (table: string) => tasks.filter({ hasText: `${profileName} / ${database}.${table}` });
    await expect(receipt('skip_rows')).toContainText('新增 1 行，匹配更新 0 行，跳过已有 2 行，跳过未匹配 0 行');
    await expect(receipt('merge_rows')).toContainText('新增 1 行，匹配更新 2 行，跳过已有 0 行，跳过未匹配 0 行');
    await expect(receipt('update_rows')).toContainText('新增 0 行，匹配更新 1 行，跳过已有 0 行，跳过未匹配 2 行');
    await expect(receipt('rollback_rows')).toContainText('写入已回滚');
    await expect(receipt('rollback_rows')).not.toContainText('次级键冲突');
    await expect(tasks.filter({ hasText: insert.receiptTitle })).toHaveCount(4);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await operator.end(); }
});
