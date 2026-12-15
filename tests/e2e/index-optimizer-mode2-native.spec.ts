import { randomUUID } from 'node:crypto';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { TableIndexGetOutput, TableIndexPreviewOutput } from '../../src/shared/tableIndexTasks';
import { indexPatchZh as text } from '../../src/renderer/locales/indexPatches.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_INDEX_OPTIMIZER_MODE2_NATIVE !== '1', '仅运行隔离的索引优化器实库验收');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

for (const dialect of ['mysql', 'mariadb'] as const) {
  test(`${dialect} 切换优化器参与状态并保留物理索引、聚簇角色和约束`, async ({}, info) => {
    const owner = process.env.DBARK_COMPARE_USER ?? '', password = process.env.DBARK_COMPARE_PASSWORD ?? '';
    const port = Number(dialect === 'mysql' ? process.env.DBARK_COMPARE_MYSQL_PORT : process.env.DBARK_COMPARE_MARIA_PORT);
    if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || info.config.workers !== 1 || info.retry ||
        !/^tabrelio_cmp_[a-f0-9]{12}$/.test(owner) || !/^[a-f0-9]{64}$/.test(password) ||
        !Number.isInteger(port) || port <= 1024 || port > 65535 ||
        ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('只允许隔离源码和回环测试库');
    const database = `${owner}_ScopeA`, otherDatabase = `${owner}_ScopeB`, user = `${owner}_writer`;
    const { page } = ownedDesktopResources(info);
    const sql = await mysql.createConnection({ host: '127.0.0.1', port, user, password });
    try {
      const [facts] = await sql.query<RowDataPacket[]>('SELECT VERSION() AS version, @@version_compile_os AS compileOs, @@lower_case_table_names AS nameMode');
      const native = facts[0].nameMode === 2;
      if (native) expect(facts[0]).toEqual(dialect === 'mysql' ? { version: '8.4.13', compileOs: 'macos15', nameMode: 2 }
        : { version: '11.4.14-MariaDB', compileOs: 'osx10.23', nameMode: 2 });
      else expect(facts[0].nameMode).toBe(0);
      const table = 'Optimizer_Child', parent = `${otherDatabase}.Optimizer_Parent`, implicitTable = 'Implicit_Table', lookupIndex = 'Ix_Lookup';
      const child = `${database}.${table}`, implicit = `${database}.${implicitTable}`;
      const alias = (name: string) => native ? name.toUpperCase() : name;
      await sql.query(`CREATE TABLE ${parent} (id INT PRIMARY KEY) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`CREATE TABLE ${child} (id INT PRIMARY KEY, parent_id INT NOT NULL, code INT NOT NULL, self_id INT, label VARCHAR(48) NOT NULL,
        KEY ${lookupIndex}(label), UNIQUE KEY uq_code(code), KEY ix_fk(parent_id), KEY ix_self(self_id),
        CONSTRAINT fk_parent FOREIGN KEY (parent_id) REFERENCES ${alias(parent)}(id),
        CONSTRAINT fk_self FOREIGN KEY (self_id) REFERENCES ${alias(child)}(id)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`CREATE TABLE ${implicit} (cluster_id INT NOT NULL, code INT NOT NULL,
        UNIQUE KEY uq_cluster(cluster_id), UNIQUE KEY uq_secondary(code)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      await sql.query(`INSERT INTO ${parent} VALUES (1)`);
      await sql.query(`INSERT INTO ${child} VALUES (11,1,21,NULL,'甲'),(12,1,22,11,'乙')`);
      await sql.query(`INSERT INTO ${implicit} VALUES (1,11),(2,22)`);

      const physical = async (name: string) => {
        const tableCatalog = dialect === 'mysql' ? 'INNODB_TABLES' : 'INNODB_SYS_TABLES';
        const indexCatalog = dialect === 'mysql' ? 'INNODB_INDEXES' : 'INNODB_SYS_INDEXES';
        const nativeName = `${database}/${name}`;
        return (await sql.query<RowDataPacket[]>(`SELECT CAST(t.TABLE_ID AS CHAR) AS tableId, CAST(i.INDEX_ID AS CHAR) AS indexId,
          i.NAME AS name, i.TYPE AS type FROM information_schema.${tableCatalog} t JOIN information_schema.${indexCatalog} i USING (TABLE_ID)
          WHERE BINARY t.NAME=BINARY ? ORDER BY i.INDEX_ID`, [native ? nativeName.toLowerCase() : nativeName]))[0];
      };
      const indexState = async () => (await sql.query<RowDataPacket[]>(`SELECT INDEX_NAME AS name, ${dialect === 'mysql' ? 'IS_VISIBLE' : 'IGNORED'} AS state
        FROM information_schema.STATISTICS WHERE BINARY TABLE_SCHEMA=BINARY ? AND BINARY TABLE_NAME=BINARY ? ORDER BY INDEX_NAME`, [database, table]))[0];
      const rawDefinition = async () => (await sql.query<RowDataPacket[]>(`SHOW CREATE TABLE ${child}`))[0][0]['Create Table'];
      const lookupPossible = async () => (await sql.query<RowDataPacket[]>(`EXPLAIN SELECT id FROM ${child} WHERE label='甲'`))[0][0].possible_keys;
      const originalPhysical = await physical(table), originalImplicit = await physical(implicitTable), originalDefinition = await rawDefinition();
      expect(originalPhysical).toHaveLength(5);
      expect(originalImplicit.filter(index => (Number(index.type) & 1) === 1).map(index => index.name)).toEqual(['uq_cluster']);
      expect(await lookupPossible()).toContain(lookupIndex);

      const connectionName = `隔离优化器 ${dialect}`;
      const connectionId = await page.evaluate(async profile => (await window.dbark.invoke('connections.save', profile)).id,
        { id: '', dialect, name: connectionName, group: '', color: '#123456', host: '127.0.0.1', port, database, user, password, rememberPassword: false });
      const status = await page.evaluate(id => window.dbark.invoke('connections.open', { id }), connectionId);
      expect(status.version).toBe(facts[0].version);
      const read = (name = table) => page.evaluate(input => window.dbark.invoke('schema.indexes.get', input),
        { connectionId, database, table: name, taskId: randomUUID(), includeOptimizerFacts: true });
      const index = (snapshot: TableIndexGetOutput, name: string) => snapshot.indexes.find(value => value.name === name)!;
      const plan = (snapshot: TableIndexGetOutput, name: string, optimizerVisible: boolean) => page.evaluate(input => window.dbark.invoke('schema.indexes.preview', input),
        { snapshotId: snapshot.snapshotId, taskId: randomUUID(), patches: [{ op: 'alter' as const, indexRef: index(snapshot, name).indexRef, changes: { optimizerVisible } }] });
      const apply = (preview: TableIndexPreviewOutput) => page.evaluate(input => window.dbark.invoke('schema.indexes.apply', input),
        { taskId: randomUUID(), previewToken: preview.previewToken, acknowledgements: preview.requiredAcknowledgements });
      const initial = await read();
      expect(initial, initial.warnings.join('\n')).toMatchObject({ incomingCoverage: { kind: 'complete' } });
      expect(index(initial, lookupIndex).optimizer).toMatchObject({ visible: true, access: { allowed: true } });
      await expect(plan(initial, 'PRIMARY', false)).rejects.toThrow(/聚簇/);
      const implicitSnapshot = await read(implicitTable);
      await expect(plan(implicitSnapshot, 'uq_cluster', false)).rejects.toThrow(/聚簇/);
      const implicitDefinition = async () => (await sql.query<RowDataPacket[]>(`SHOW CREATE TABLE ${implicit}`))[0][0]['Create Table'];
      const implicitBefore = await implicitDefinition();
      const implicitResult = await apply(await plan(implicitSnapshot, 'uq_secondary', false));
      expect(implicitResult, JSON.stringify({ before: implicitBefore, after: await implicitDefinition(), result: implicitResult }, null, 2))
        .toMatchObject({ definitionVerified: true });
      expect(await physical(implicitTable)).toEqual(originalImplicit);

      await page.reload();
      const connection = page.locator('.connection-node').filter({ has: page.getByRole('button', { name: connectionName, exact: true }) });
      const connectionLabel = connection.getByRole('button', { name: connectionName, exact: true });
      if (await connectionLabel.getAttribute('aria-expanded') !== 'true') await connectionLabel.click();
      await (await navigationMenuItem(connection.locator('.database-row'), { name: database, exact: true })).click();
      await connection.locator('.object-row').getByText(table, { exact: true }).click();
      const tablePage = page.locator('.table-tab:visible'), dialog = page.getByRole('dialog', { name: text.title, exact: true });
      await expect(tablePage.locator('.context-bar')).toContainText(table);
      const toggleLookup = async (visible: boolean) => {
        await expect(tablePage.locator('.loading-overlay')).toHaveCount(0);
        await (await navigationMenuItem(tablePage, { name: text.title, exact: true })).click();
        await dialog.getByRole('button', { name: text.optimizerEntryNamed.replace('{0}', lookupIndex), exact: true }).click();
        await dialog.getByRole('checkbox', { name: text.optimizerToggle, exact: true }).setChecked(visible);
        await dialog.getByRole('button', { name: text.rowSave, exact: true }).click();
        await dialog.getByRole('button', { name: text.preview, exact: true }).click();
        await expect(dialog.getByRole('heading', { name: text.fixedSql, exact: true })).toBeVisible();
        for (const label of [text.ackImplicit, text.ackWindow, text.ackOptimizer]) await dialog.getByRole('checkbox', { name: label, exact: true }).check();
        await dialog.getByRole('button', { name: text.apply, exact: true }).click();
        await expect(dialog.getByRole('status')).toHaveText(text.succeeded);
        await dialog.getByRole('button', { name: text.close, exact: true }).click();
        await expect(dialog).toBeHidden();
      };
      await toggleLookup(false);
      expect(String(await lookupPossible())).not.toContain(lookupIndex);
      expect((await indexState()).find(row => row.name === lookupIndex)?.state).toBe(dialect === 'mysql' ? 'NO' : 'YES');
      await toggleLookup(true);
      expect(await lookupPossible()).toContain(lookupIndex);
      expect(await rawDefinition()).toBe(originalDefinition);

      for (const name of ['ix_fk', 'uq_code']) {
        expect(await apply(await plan(await read(), name, false))).toMatchObject({ definitionVerified: true });
      }
      await expect(sql.query(`INSERT INTO ${child} VALUES (13,999,23,NULL,'越界引用')`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
      await expect(sql.query(`INSERT INTO ${child} VALUES (13,1,21,NULL,'重复唯一键')`)).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
      for (const name of ['ix_fk', 'uq_code']) {
        expect(await apply(await plan(await read(), name, true))).toMatchObject({ definitionVerified: true });
      }
      expect(await rawDefinition()).toBe(originalDefinition);
      expect(await physical(table)).toEqual(originalPhysical);
      const stale = await plan(await read(), lookupIndex, false);
      await sql.query(`ALTER TABLE ${child} COMMENT='外部维护注释'`);
      await expect(apply(stale)).rejects.toThrow(/定义|目录|变化/);
      expect((await indexState()).find(row => row.name === lookupIndex)?.state).toBe(dialect === 'mysql' ? 'YES' : 'NO');
      expect((await sql.query<RowDataPacket[]>(`SELECT id,parent_id,code,self_id,label FROM ${child} ORDER BY id`))[0])
        .toEqual([{ id: 11, parent_id: 1, code: 21, self_id: null, label: '甲' }, { id: 12, parent_id: 1, code: 22, self_id: 11, label: '乙' }]);
      expect(pageErrors).toEqual([]);
      await confirmOwnedDesktopExit(info);
    } catch (error) { retainOwnedDesktopResources(info); throw error; }
    finally { await sql.end(); }
  });
}
