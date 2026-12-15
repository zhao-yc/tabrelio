import { randomUUID } from 'node:crypto';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { IndexPatch } from '../../src/shared/tableIndexPatches';
import type { TableIndexGetOutput, TableIndexPreviewOutput } from '../../src/shared/tableIndexTasks';
import { indexPatchZh as text } from '../../src/renderer/locales/indexPatches.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_INDEX_EDITOR_NATIVE !== '1', '仅运行隔离的 BTREE 索引编辑实库验收');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

for (const dialect of ['mysql', 'mariadb'] as const) {
  test(`${dialect} 索引编辑保留跨库和自引用外键并核验实际键定义`, async ({}, info) => {
    const owner = process.env.DBARK_COMPARE_USER ?? '', password = process.env.DBARK_COMPARE_PASSWORD ?? '';
    const port = Number(dialect === 'mysql' ? process.env.DBARK_COMPARE_MYSQL_PORT : process.env.DBARK_COMPARE_MARIA_PORT);
    if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || info.config.workers !== 1 || info.retry ||
        !/^tabrelio_cmp_[a-f0-9]{12}$/.test(owner) || !/^[a-f0-9]{64}$/.test(password) ||
        !Number.isInteger(port) || port <= 1024 || port > 65535 ||
        ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('只允许隔离源码和回环测试库');
    const database = `${owner}_a`, otherDatabase = `${owner}_b`, user = `${owner}_writer`;
    const { page } = ownedDesktopResources(info);
    const sql = await mysql.createConnection({ host: '127.0.0.1', port, user, password });
    try {
      const [facts] = await sql.query<RowDataPacket[]>('SELECT VERSION() AS version, @@version_compile_os AS compileOs, @@lower_case_table_names AS nameMode');
      const native = facts[0].nameMode === 2;
      if (native) expect(facts[0]).toEqual(dialect === 'mysql' ? { version: '8.4.13', compileOs: 'macos15', nameMode: 2 }
        : { version: '11.4.14-MariaDB', compileOs: 'osx10.23', nameMode: 2 });
      else expect(facts[0].nameMode).toBe(0);
      const table = native ? 'Index_Target' : 'index_target', relation = `${database}.${table}`;
      const alias = native ? relation.toUpperCase() : relation;
      const child = `${otherDatabase}.referencing_child`, later = `${otherDatabase}.later_child`, keyTable = `${database}.key_table`;
      await sql.query(`CREATE TABLE ${relation} (id INT NOT NULL PRIMARY KEY, ref_code INT NOT NULL, other_code INT NOT NULL, self_id INT,
        label VARCHAR(64) NOT NULL, UNIQUE KEY uq_ref(ref_code), UNIQUE KEY uq_other(other_code), KEY ix_self(self_id), KEY ix_label(label),
        CONSTRAINT fk_self FOREIGN KEY (self_id) REFERENCES ${alias}(id)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`CREATE TABLE ${child} (id INT PRIMARY KEY, parent_code INT, KEY ix_child(parent_code),
        CONSTRAINT fk_child FOREIGN KEY (parent_code) REFERENCES ${alias}(ref_code)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`CREATE TABLE ${keyTable} (id INT NOT NULL PRIMARY KEY, alternate INT NOT NULL) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`INSERT INTO ${relation} VALUES (1,21,31,NULL,'第一条'),(2,22,32,1,'第二条')`);
      await sql.query(`INSERT INTO ${child} VALUES (6,21)`);
      await sql.query(`INSERT INTO ${keyTable} VALUES (1,80),(2,90)`);

      const name = `隔离索引 ${dialect}`;
      const connectionId = await page.evaluate(async profile => (await window.dbark.invoke('connections.save', profile)).id,
        { id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user, password, rememberPassword: false });
      const status = await page.evaluate(id => window.dbark.invoke('connections.open', { id }), connectionId);
      expect(status.version).toBe(facts[0].version);
      const read = (targetTable = table, targetDatabase = database) => page.evaluate(input => window.dbark.invoke('schema.indexes.get', input),
        { connectionId, database: targetDatabase, table: targetTable, taskId: randomUUID() });
      const plan = (snapshot: TableIndexGetOutput, patches: IndexPatch[]) => page.evaluate(input => window.dbark.invoke('schema.indexes.preview', input),
        { snapshotId: snapshot.snapshotId, patches, taskId: randomUUID() });
      const apply = (preview: TableIndexPreviewOutput) => page.evaluate(input => window.dbark.invoke('schema.indexes.apply', input),
        { previewToken: preview.previewToken, acknowledgements: preview.requiredAcknowledgements, taskId: randomUUID() });
      const release = (snapshot: TableIndexGetOutput) => page.evaluate(snapshotId => window.dbark.invoke('schema.indexes.release', { snapshotId }), snapshot.snapshotId);
      const index = (snapshot: TableIndexGetOutput, indexName: string) => snapshot.indexes.find(value => value.name === indexName)!;
      const columnRef = (snapshot: TableIndexGetOutput, column: string) => snapshot.columns.find(value => value.name === column)!.columnRef;
      const actual = async (object = relation) => (await sql.query<RowDataPacket[]>(`SHOW INDEX FROM ${object}`))[0];
      const initial = await read();
      expect(initial, initial.warnings.join('\n')).toMatchObject({ writable: true, incomingCoverage: { kind: 'complete' } });
      for (const protectedIndex of ['PRIMARY', 'uq_ref', 'ix_self']) {
        expect(index(initial, protectedIndex).access.drop.allowed).toBe(false);
        await expect(plan(initial, [{ op: 'drop', indexRef: index(initial, protectedIndex).indexRef }])).rejects.toThrow(/外键/);
      }
      await release(initial);
      const childSnapshot = await read('referencing_child', otherDatabase);
      await expect(plan(childSnapshot, [{ op: 'drop', indexRef: index(childSnapshot, 'ix_child').indexRef }])).rejects.toThrow(/外键/);
      await release(childSnapshot);

      await page.reload();
      const connection = page.locator('.connection-node').filter({ has: page.getByRole('button', { name, exact: true }) });
      const connectionLabel = connection.getByRole('button', { name, exact: true });
      if (await connectionLabel.getAttribute('aria-expanded') !== 'true') await connectionLabel.click();
      await (await navigationMenuItem(connection.locator('.database-row'), { name: database, exact: true })).click();
      await connection.locator('.object-row').getByText(table, { exact: true }).click();
      const tablePage = page.locator('.table-tab:visible');
      await expect(tablePage.locator('.context-bar')).toContainText(table);
      await expect(tablePage.locator('.loading-overlay')).toHaveCount(0);
      await expect(tablePage.locator(':scope > .error-box')).toHaveCount(0);
      await (await navigationMenuItem(tablePage, { name: text.title, exact: true })).click();
      const dialog = page.getByRole('dialog', { name: text.title, exact: true });
      await (await navigationMenuItem(dialog, { name: '编辑索引差异 ix_label', exact: true })).click();
      await dialog.getByRole('textbox', { name: text.name, exact: true }).fill('ix_renamed');
      await (await navigationMenuItem(dialog, { name: text.rowSave, exact: true })).click();
      await (await navigationMenuItem(dialog, { name: text.preview, exact: true })).click();
      await expect(dialog.getByRole('heading', { name: text.fixedSql, exact: true })).toBeVisible();
      expect((await actual()).some(row => row.Key_name === 'ix_label')).toBe(true);
      for (const checkbox of await dialog.getByRole('checkbox').all()) await checkbox.check();
      await (await navigationMenuItem(dialog, { name: text.apply, exact: true })).click();
      await expect(dialog.getByRole('status')).toContainText(text.succeeded);
      await (await navigationMenuItem(dialog, { name: text.close, exact: true })).click();

      const addition = await read();
      const add = await plan(addition, [{ op: 'add', clientKey: randomUUID(), definition: { name: 'ix_compound', kind: 'ordinary', method: 'BTREE', comment: '原注释', keyParts: [
        { columnRef: columnRef(addition, 'label'), prefixLength: 6, direction: 'asc' }, { columnRef: columnRef(addition, 'id'), direction: 'desc' },
      ] } }]);
      expect(await apply(add)).toMatchObject({ ddlCompleted: true, definitionVerified: true });
      expect((await actual()).filter(row => row.Key_name === 'ix_compound').map(row => [row.Column_name, row.Sub_part, row.Collation])).toEqual([['label', 6, 'A'], ['id', null, 'D']]);
      const rebuild = await read();
      expect(await apply(await plan(rebuild, [{ op: 'alter', indexRef: index(rebuild, 'ix_compound').indexRef, changes: { comment: '新注释' } }])))
        .toMatchObject({ definitionVerified: true });
      expect((await actual()).find(row => row.Key_name === 'ix_compound')?.Index_comment).toBe('新注释');
      const remove = await read();
      expect(await apply(await plan(remove, [{ op: 'drop', indexRef: index(remove, 'ix_compound').indexRef }]))).toMatchObject({ definitionVerified: true });
      expect((await actual()).some(row => row.Key_name === 'ix_compound')).toBe(false);

      const stale = await read();
      const oldPreview = await plan(stale, [{ op: 'drop', indexRef: index(stale, 'uq_other').indexRef }]);
      await sql.query(`CREATE TABLE ${later} (id INT PRIMARY KEY, parent_code INT, CONSTRAINT fk_later FOREIGN KEY (parent_code)
        REFERENCES ${alias}(other_code)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`INSERT INTO ${later} VALUES (7,31)`);
      await expect(apply(oldPreview)).rejects.toThrow(/目录|依赖/);
      expect((await actual()).some(row => row.Key_name === 'uq_other')).toBe(true);

      const primary = await read('key_table');
      expect(await apply(await plan(primary, [{ op: 'alter', indexRef: index(primary, 'PRIMARY').indexRef,
        changes: { keyParts: [{ columnRef: columnRef(primary, 'alternate'), direction: 'asc' }] } }]))).toMatchObject({ definitionVerified: true });
      expect((await actual(keyTable)).filter(row => row.Key_name === 'PRIMARY').map(row => row.Column_name)).toEqual(['alternate']);
      expect((await sql.query<RowDataPacket[]>(`SELECT id,ref_code,other_code,self_id FROM ${relation} ORDER BY id`))[0])
        .toEqual([{ id: 1, ref_code: 21, other_code: 31, self_id: null }, { id: 2, ref_code: 22, other_code: 32, self_id: 1 }]);
      expect(pageErrors).toEqual([]);
      await confirmOwnedDesktopExit(info);
    } catch (error) { retainOwnedDesktopResources(info); throw error; }
    finally { await sql.end(); }
  });
}
