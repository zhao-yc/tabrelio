import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('同步 ENUM 与 SET 成员，按原始标签保留记录和索引', async ({}, info) => {
  test.setTimeout(115000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user: database, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0]);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1]);
    const commonMembers = Array.from({ length: 61 }, (_, i) => "'s" + String(i + 3).padStart(2, '0') + "'");
    const head = 'CREATE TABLE member_subject (id INT PRIMARY KEY, state ENUM(';
    const tail = ', UNIQUE KEY uq_state (state), KEY ix_flags (flags)) ENGINE=InnoDB';
    await source.query(head + "'live','','draft','retired','a,b','1','d''été','试运行') COLLATE utf8mb4_general_ci, flags SET(" +
      ["'write'", "'read'", "'review'", ...commonMembers].join(',') + "), legacy_probe ENUM('','known','fresh')" + tail);
    await target.query(head + "'draft','live','','Retired','1','a,b','d''été') COLLATE utf8mb4_general_ci, flags SET(" +
      ["'read'", "'write'", ...commonMembers, "'legacy'"].join(',') + "), legacy_probe ENUM('known','')" + tail);
    await target.query("INSERT INTO member_subject VALUES (1,'draft','read,write','known'),(2,'live','',''),(3,'',NULL,'')," +
      "(4,'1','s03',NULL),(5,'a,b','write','known'),(6,'d''été','read','known'),(7,NULL,NULL,NULL)");
    const profile = (port: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const profile of profiles) saved.push((await window.dbark.invoke('connections.save', profile)).id);
      return saved;
    }, [profile(ports[0], '候选值来源'), profile(ports[1], '候选值目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [index, side] of [text.source, text.target].entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(database);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('member_subject');
    }
    const compare = comparison.getByRole('button', { name: text.start, exact: true });
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const confirm = async () => {
      await compare.click();
      for (const name of ['state', 'flags', 'legacy_probe'])
        await comparison.getByRole('checkbox', { name: '选择 ' + text.categories.columns + ' ' + name, exact: true }).check();
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      await comparison.getByLabel(text.syncTarget, { exact: true }).fill(database + '.member_subject');
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      await expect(comparison.getByText(text.syncColumnMembersRisk, { exact: true })).toBeVisible();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const definition = async () => (await target!.query('SHOW CREATE TABLE member_subject'))[0];
    const records = async () => (await target!.query('SELECT id, CAST(state AS CHAR) AS label, state+0 AS ordinal, ' +
      'CAST(flags AS CHAR) AS flags, CAST(flags+0 AS CHAR) AS mask, legacy_probe+0 AS legacy FROM member_subject ORDER BY id'))[0];
    const original = await definition(), originalRows = await records();
    const [[{ mode }]] = await target.query<RowDataPacket[]>('SELECT @@SESSION.sql_mode AS mode');
    for (const { field, value, restore } of [
      { field: 'state', value: "'Retired'", restore: "'draft'" },
      { field: 'flags', value: "'read,legacy'", restore: "'read,write'" },
      { field: 'legacy_probe', value: '0', restore: "'known'" },
    ]) {
      await confirm();
      if (field === 'legacy_probe') await target.query("SET SESSION sql_mode=''");
      await target.query('UPDATE member_subject SET ' + field + '=' + value + ' WHERE id=1');
      if (field === 'legacy_probe') await target.query('SET SESSION sql_mode=?', [mode]);
      const before = await records();
      await apply.click();
      await expect(comparison.getByRole('alert')).toContainText('目标字段「' + field + '」仍有将移除的候选值或历史无效值');
      expect(await definition()).toEqual(original);
      expect(await records()).toEqual(before);
      await target.query('UPDATE member_subject SET ' + field + '=' + restore + ' WHERE id=1');
    }
    expect(await records()).toEqual(originalRows);
    expect(await confirm()).toContain('ALGORITHM=COPY,\n  LOCK=SHARED;');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(3), { exact: true })).toBeVisible();
    expect(await records()).toEqual([
      { id: 1, label: 'draft', ordinal: 3, flags: 'write,read', mask: '3', legacy: 2 },
      { id: 2, label: 'live', ordinal: 1, flags: '', mask: '0', legacy: 1 },
      { id: 3, label: '', ordinal: 2, flags: null, mask: null, legacy: 1 },
      { id: 4, label: '1', ordinal: 6, flags: 's03', mask: '8', legacy: null },
      { id: 5, label: 'a,b', ordinal: 5, flags: 'write', mask: '1', legacy: 2 },
      { id: 6, label: "d'été", ordinal: 7, flags: 'read', mask: '2', legacy: 2 },
      { id: 7, label: null, ordinal: null, flags: null, mask: null, legacy: null },
    ]);
    expect((await target.query("SELECT INDEX_NAME AS name, COLUMN_NAME AS field, NON_UNIQUE AS nonUnique FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='member_subject' ORDER BY INDEX_NAME"))[0]).toEqual([
      { name: 'ix_flags', field: 'flags', nonUnique: 1 }, { name: 'PRIMARY', field: 'id', nonUnique: 0 },
      { name: 'uq_state', field: 'state', nonUnique: 0 },
    ]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
