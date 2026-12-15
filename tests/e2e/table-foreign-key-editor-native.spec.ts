import { randomUUID } from 'node:crypto';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { ForeignKeyPatch } from '../../src/shared/tableForeignKeyPatches';
import type { TableForeignKeyPreviewOutput } from '../../src/shared/tableForeignKeyTasks';
import { foreignKeyPatchZh as text } from '../../src/renderer/locales/foreignKeyPatches.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_FOREIGN_KEY_EDITOR_NATIVE !== '1', '仅运行隔离的外键编辑实库验收');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

for (const dialect of ['mysql', 'mariadb'] as const) {
  test(`${dialect} 外键编辑核对父表别名、名称冲突及增改删后的实际定义`, async ({}, info) => {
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
      const table = native ? 'Child_Table' : 'child_table', parent = native ? 'Parent_Table' : 'parent_table';
      const otherParent = native ? 'Other_Parent' : 'other_parent', child = `${database}.${table}`;
      const alias = (value: string) => native ? value.toUpperCase() : value;
      await sql.query(`CREATE TABLE ${otherDatabase}.${parent} (id INT PRIMARY KEY) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`CREATE TABLE ${otherDatabase}.${otherParent} (id INT PRIMARY KEY) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`CREATE TABLE ${child} (id INT PRIMARY KEY, parent_id INT, self_id INT, KEY by_parent(parent_id), KEY by_self(self_id),
        CONSTRAINT fk_old FOREIGN KEY(parent_id) REFERENCES ${alias(`${otherDatabase}.${parent}`)}(id),
        CONSTRAINT fk_self FOREIGN KEY(self_id) REFERENCES ${alias(child)}(id)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`CREATE TABLE ${database}.reserved (id INT PRIMARY KEY, parent_id INT,
        CONSTRAINT FK_RESERVED_EDITOR FOREIGN KEY(parent_id) REFERENCES ${alias(child)}(id)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      for (const name of [parent, otherParent]) await sql.query(`INSERT INTO ${otherDatabase}.${name} VALUES (1)`);
      await sql.query(`INSERT INTO ${child} VALUES (5,1,NULL),(6,1,5)`);
      await sql.query(`INSERT INTO ${database}.reserved VALUES (7,5)`);

      const name = `隔离外键 ${dialect}`;
      const connectionId = await page.evaluate(async profile => (await window.dbark.invoke('connections.save', profile)).id,
        { id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user, password, rememberPassword: false });
      const status = await page.evaluate(id => window.dbark.invoke('connections.open', { id }), connectionId);
      expect(status.version).toBe(facts[0].version);
      const target = { connectionId, database, table };
      const read = (parentTargets: { database: string; table: string }[] = []) => page.evaluate(input => window.dbark.invoke('schema.foreignKeys.get', input),
        { ...target, taskId: randomUUID(), parentTargets });
      const plan = (snapshotId: string, patches: ForeignKeyPatch[]) => page.evaluate(input => window.dbark.invoke('schema.foreignKeys.preview', input),
        { snapshotId, patches, taskId: randomUUID() });
      const apply = (preview: TableForeignKeyPreviewOutput) => page.evaluate(input => window.dbark.invoke('schema.foreignKeys.apply', input),
        { previewToken: preview.previewToken, acknowledgements: preview.requiredAcknowledgements, taskId: randomUUID() });
      const actual = async () => (await sql.query<RowDataPacket[]>(`SELECT CONSTRAINT_NAME AS name, UPDATE_RULE AS onUpdate, DELETE_RULE AS onDelete
        FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=? AND TABLE_NAME=? ORDER BY CONSTRAINT_NAME`, [database, table]))[0];

      const initial = await read([{ database: alias(otherDatabase), table: alias(parent) }]);
      expect(initial, initial.warnings.join('\n')).toMatchObject({ writable: true, incomingCoverage: { kind: 'complete' }, namespaceCoverage: 'complete' });
      expect(initial.parents.map(item => item.target)).toHaveLength(2);
      const oldAction = dialect === 'mysql' ? 'NO ACTION' : 'RESTRICT';
      const old = initial.foreignKeys.find(value => value.name === 'fk_old')!;
      expect(old).toMatchObject({ parentTarget: { database: otherDatabase, table: parent }, onUpdate: oldAction, onDelete: oldAction });
      expect(initial.foreignKeys.find(value => value.name === 'fk_self')?.parentTarget).toEqual({ database, table });
      const before = await actual();
      await expect(plan(initial.snapshotId, [{ op: 'alter', foreignKeyRef: old.foreignKeyRef, changes: { name: 'fk_reserved_editor' } }]))
        .rejects.toThrow(/名称.*可用/);
      expect(await actual()).toEqual(before);
      await page.evaluate(snapshotId => window.dbark.invoke('schema.foreignKeys.release', { snapshotId }), initial.snapshotId);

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
      await (await navigationMenuItem(dialog, { name: '编辑外键差异 fk_old', exact: true })).click();
      await dialog.getByRole('textbox', { name: text.name, exact: true }).fill('fk_renamed');
      await dialog.getByRole('combobox', { name: text.onUpdate, exact: true }).selectOption('CASCADE');
      await dialog.getByRole('combobox', { name: text.onDelete, exact: true }).selectOption('SET NULL');
      await (await navigationMenuItem(dialog, { name: text.rowSave, exact: true })).click();
      await (await navigationMenuItem(dialog, { name: text.preview, exact: true })).click();
      await expect(dialog.getByRole('heading', { name: text.fixedSql, exact: true })).toBeVisible();
      expect(await actual()).toEqual(before);
      for (const checkbox of await dialog.getByRole('checkbox').all()) await checkbox.check();
      await (await navigationMenuItem(dialog, { name: text.apply, exact: true })).click();
      await expect(dialog.getByRole('status')).toContainText(text.succeeded);
      await (await navigationMenuItem(dialog, { name: text.close, exact: true })).click();

      const addition = await read([{ database: alias(otherDatabase), table: alias(otherParent) }]);
      const parentView = addition.parents.find(value => value.target.table === otherParent)!;
      const childColumnRef = addition.columns.find(value => value.name === 'parent_id')!.columnRef;
      const parentColumnRef = parentView.columns.find(value => value.name === 'id')!.columnRef;
      const extra = await plan(addition.snapshotId, [{ op: 'add', clientKey: randomUUID(), definition: {
        name: 'fk_additional', parentRef: parentView.parentRef, pairs: [{ childColumnRef, parentColumnRef }], onUpdate: 'CASCADE', onDelete: 'RESTRICT',
      } }]);
      expect(await apply(extra)).toMatchObject({ ddlCompleted: true, definitionVerified: true });
      const latest = await read();
      const remove = await plan(latest.snapshotId, [{ op: 'drop', foreignKeyRef: latest.foreignKeys.find(value => value.name === 'fk_additional')!.foreignKeyRef }]);
      expect(await apply(remove)).toMatchObject({ ddlCompleted: true, definitionVerified: true });
      expect(await actual()).toEqual([{ name: 'fk_renamed', onUpdate: 'CASCADE', onDelete: 'SET NULL' },
        { name: 'fk_self', onUpdate: oldAction, onDelete: oldAction }]);
      expect((await sql.query<RowDataPacket[]>(`SELECT id,parent_id,self_id FROM ${child} ORDER BY id`))[0])
        .toEqual([{ id: 5, parent_id: 1, self_id: null }, { id: 6, parent_id: 1, self_id: 5 }]);
      expect((await sql.query<RowDataPacket[]>(`SELECT * FROM ${database}.reserved`))[0]).toEqual([{ id: 7, parent_id: 5 }]);
      expect(pageErrors).toEqual([]);
      await confirmOwnedDesktopExit(info);
    } catch (error) { retainOwnedDesktopResources(info); throw error; }
    finally { await sql.end(); }
  });
}
