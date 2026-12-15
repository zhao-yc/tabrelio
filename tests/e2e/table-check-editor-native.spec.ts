import { randomUUID } from 'node:crypto';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { tableCheckMessages, type TableCheckChange, type TableCheckGetOutput, type TableCheckPreviewOutput } from '../../src/shared/tableChecks';
import { tableChecksZh as text } from '../../src/renderer/locales/tableChecks.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_CHECK_EDITOR_NATIVE !== '1', '仅运行隔离的 CHECK 编辑实库验收');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

for (const dialect of ['mysql', 'mariadb'] as const) {
  test(`${dialect} 编辑混合大小写表的 CHECK 约束并核验实际定义`, async ({}, info) => {
    const owner = process.env.DBARK_COMPARE_USER ?? '', password = process.env.DBARK_COMPARE_PASSWORD ?? '';
    const port = Number(dialect === 'mysql' ? process.env.DBARK_COMPARE_MYSQL_PORT : process.env.DBARK_COMPARE_MARIA_PORT);
    if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || info.config.workers !== 1 || info.retry ||
        !/^tabrelio_cmp_[a-f0-9]{12}$/.test(owner) || !/^[a-f0-9]{64}$/.test(password) ||
        !Number.isInteger(port) || port <= 1024 || port > 65535 ||
        ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('只允许隔离源码和回环测试库');

    const database = `${owner}_ScopeA`, otherDatabase = `${owner}_ScopeB`, user = `${owner}_writer`;
    const table = 'Check_Subject', subject = `${database}.${table}`, other = `${otherDatabase}.${table}`;
    const { page } = ownedDesktopResources(info);
    const sql = await mysql.createConnection({ host: '127.0.0.1', port, user, password });
    try {
      const [facts] = await sql.query<RowDataPacket[]>('SELECT VERSION() AS version, @@version_compile_os AS compileOs, @@lower_case_table_names AS nameMode');
      const native = facts[0].nameMode === 2;
      if (native) expect(facts[0]).toEqual(dialect === 'mysql' ? { version: '8.4.13', compileOs: 'macos15', nameMode: 2 }
        : { version: '11.4.14-MariaDB', compileOs: 'osx10.23', nameMode: 2 });
      else expect(facts[0]).toEqual(dialect === 'mysql' ? { version: '8.4.11', compileOs: 'Linux', nameMode: 0 }
        : { version: '11.4.13-MariaDB-ubu2404', compileOs: 'debian-linux-gnu', nameMode: 0 });

      for (const target of [subject, other]) {
        await sql.query(`CREATE TABLE ${target} (id INT PRIMARY KEY, amount INT NOT NULL, parent_id INT,
          KEY Ix_Amount(amount), CONSTRAINT Fk_Parent FOREIGN KEY (parent_id) REFERENCES ${target}(id),
          CONSTRAINT Ck_Id CHECK (id > 0)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC`);
      }
      await sql.query(`INSERT INTO ${subject} VALUES (1,3,NULL),(2,9,1)`);
      await sql.query(`INSERT INTO ${other} VALUES (1,-5,NULL)`);

      const ddl = async (target = subject) => (await sql.query<RowDataPacket[]>(`SHOW CREATE TABLE ${target}`))[0][0]['Create Table'];
      const rows = async (target = subject) => (await sql.query<RowDataPacket[]>(`SELECT id,amount,parent_id FROM ${target} ORDER BY id`))[0];
      const original = await ddl(), otherOriginal = await ddl(other), baseline = await rows(), otherBaseline = await rows(other);
      const tableId = async () => {
        const catalog = dialect === 'mysql' ? 'INNODB_TABLES' : 'INNODB_SYS_TABLES';
        const name = `${database}/${table}`;
        const [result] = await sql.query<RowDataPacket[]>(`SELECT CAST(TABLE_ID AS CHAR) AS id FROM information_schema.${catalog} WHERE BINARY NAME=BINARY ?`, [native ? name.toLowerCase() : name]);
        expect(result).toHaveLength(1);
        return String(result[0].id);
      };
      const originalId = await tableId();

      const connectionName = `隔离 CHECK ${dialect}`;
      const connectionId = await page.evaluate(async profile => (await window.dbark.invoke('connections.save', profile)).id,
        { id: '', dialect, name: connectionName, group: '', color: '#123456', host: '127.0.0.1', port, database, user, password, rememberPassword: false });
      const status = await page.evaluate(id => window.dbark.invoke('connections.open', { id }), connectionId);
      expect(status.version).toBe(facts[0].version);
      const read = () => page.evaluate(input => window.dbark.invoke('schema.tableChecks.get', input),
        { connectionId, database, table, taskId: randomUUID() });
      const plan = (snapshot: TableCheckGetOutput, change: TableCheckChange) => page.evaluate(input => window.dbark.invoke('schema.tableChecks.preview', input),
        { snapshotId: snapshot.snapshotId, change, taskId: randomUUID() });
      const apply = (preview: TableCheckPreviewOutput) => page.evaluate(input => window.dbark.invoke('schema.tableChecks.apply', input),
        { previewToken: preview.previewToken, databaseConfirmation: database, tableConfirmation: table,
          acknowledgements: preview.requiredAcknowledgements, taskId: randomUUID() });
      const check = (snapshot: TableCheckGetOutput, name: string) => {
        const value = snapshot.checks.find(item => item.name === name);
        if (!value) throw Error(`未读到检查约束 ${name}`);
        return value;
      };
      const applyVerified = async (preview: TableCheckPreviewOutput) => {
        const beforeId = await tableId();
        const result = await apply(preview);
        expect(result, JSON.stringify(result, null, 2)).toMatchObject({ definitionVerified: true, resourcesReleased: true });
        if (preview.change.op !== 'drop' && preview.change.enforced) expect(await tableId()).not.toBe(beforeId);
        else expect(await tableId()).toBe(beforeId);
      };

      const initial = await read();
      expect(initial, initial.reasons.join('\n')).toMatchObject({ writable: true, coverage: 'complete', allowsNotEnforced: dialect === 'mysql' });
      expect(check(initial, 'Ck_Id')).toMatchObject({ enforced: true, location: 'table' });

      // 正式窗口须能读取、预览、确认准确目标，并显示执行与读回均完成的结果。
      await page.reload();
      const connection = page.locator('.connection-node').filter({ has: page.getByRole('button', { name: connectionName, exact: true }) });
      const connectionLabel = connection.getByRole('button', { name: connectionName, exact: true });
      if (await connectionLabel.getAttribute('aria-expanded') !== 'true') await connectionLabel.click();
      await (await navigationMenuItem(connection.locator('.database-row'), { name: database, exact: true })).click();
      await connection.locator('.object-row').getByText(table, { exact: true }).click();
      const tablePage = page.locator('.table-tab:visible'), dialog = page.getByRole('dialog', { name: text.title, exact: true });
      await expect(tablePage.locator('.context-bar')).toContainText(table);
      await expect(tablePage.locator('.loading-overlay')).toHaveCount(0);
      await expect(tablePage.locator('.error-box')).toHaveCount(0);
      await (await navigationMenuItem(tablePage, { name: text.entry, exact: true })).click();
      await dialog.getByRole('button', { name: text.read, exact: true }).click();
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(text.name, { exact: true }).fill('Ck_Amount');
      await dialog.getByLabel(text.expression, { exact: true }).fill('`amount` >= 0');
      await dialog.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(dialog.getByRole('heading', { name: text.fixedSql, exact: true })).toBeVisible();
      expect(await ddl()).toBe(original);
      await dialog.getByLabel(text.databaseConfirmation, { exact: true }).fill(database);
      await dialog.getByLabel(text.tableConfirmation, { exact: true }).fill(table.toLowerCase());
      for (const label of [text.ackImplicit, text.ackWindow, text.ackRows]) await dialog.getByRole('checkbox', { name: label, exact: true }).check();
      const submit = dialog.getByRole('button', { name: text.apply, exact: true });
      await expect(submit).toBeDisabled();
      await dialog.getByLabel(text.tableConfirmation, { exact: true }).fill(table);
      await submit.click();
      const outcome = dialog.getByRole('status').filter({ hasText: /DDL 已完成/ });
      await expect(outcome).toHaveText(/DDL 已完成/);
      const afterSubmit = await ddl();
      expect(await tableId(), JSON.stringify({ original, afterSubmit })).not.toBe(originalId);
      expect(await outcome.textContent(), JSON.stringify({ original, afterSubmit })).toBe(text.verified);
      await dialog.getByRole('button', { name: text.close, exact: true }).click();
      await expect(dialog).toBeHidden();

      const violation = /violat|constraint.*fail/i;
      await expect(sql.query(`INSERT INTO ${subject} VALUES (3,-1,1)`)).rejects.toThrow(violation);
      const added = await read(), afterAdd = await ddl();
      const invalid = await plan(added, { op: 'replace', checkRef: check(added, 'Ck_Amount').checkRef, name: 'Ck_Too_High', expression: '`amount` > 10', enforced: true });
      await expect(apply(invalid)).rejects.toThrow(violation);
      expect(await ddl()).toBe(afterAdd);
      expect(await rows()).toEqual(baseline);

      const current = await read();
      await applyVerified(await plan(current, { op: 'replace', checkRef: check(current, 'Ck_Amount').checkRef, name: 'Ck_Amount_V2', expression: '`amount` >= 2', enforced: true }));
      await expect(sql.query(`INSERT INTO ${subject} VALUES (3,1,1)`)).rejects.toThrow(violation);
      const enforcement = async (enforced: boolean) => {
        const snapshot = await read();
        return plan(snapshot, { op: 'enforcement', checkRef: check(snapshot, 'Ck_Amount_V2').checkRef, enforced });
      };
      if (dialect === 'mysql') {
        await applyVerified(await enforcement(false));
        await sql.query(`INSERT INTO ${subject} VALUES (3,1,1)`);
        await expect(apply(await enforcement(true))).rejects.toThrow(violation);
        expect(check(await read(), 'Ck_Amount_V2').enforced).toBe(false);
        await sql.query(`DELETE FROM ${subject} WHERE id=3`);
        await applyVerified(await enforcement(true));
        await expect(sql.query(`INSERT INTO ${subject} VALUES (3,1,1)`)).rejects.toThrow(violation);
      } else {
        await expect(enforcement(false)).rejects.toThrow(tableCheckMessages.readonly);
      }

      const drop = async () => {
        const snapshot = await read();
        return plan(snapshot, { op: 'drop', checkRef: check(snapshot, 'Ck_Amount_V2').checkRef });
      };
      const stale = await plan(await read(), { op: 'add', name: 'Ck_Stale', expression: '`amount` < 90', enforced: true });
      await sql.query(`ALTER TABLE ${subject} ADD CONSTRAINT Ck_External CHECK (amount < 100)`);
      const externalDefinition = await ddl();
      await expect(apply(stale)).rejects.toThrow(/定义|目录|变化/);
      expect(await ddl()).toBe(externalDefinition);
      expect(check(await read(), 'Ck_Amount_V2').enforced).toBe(true);
      await applyVerified(await drop());
      await sql.query(`ALTER TABLE ${subject} ${dialect === 'mysql' ? 'DROP CHECK' : 'DROP CONSTRAINT'} Ck_External`);
      expect(await ddl()).toBe(original);
      expect(await ddl(other)).toBe(otherOriginal);
      expect(await rows()).toEqual(baseline);
      expect(await rows(other)).toEqual(otherBaseline);
      expect(pageErrors).toEqual([]);
      await confirmOwnedDesktopExit(info);
    } catch (error) { retainOwnedDesktopResources(info); throw error; }
    finally { await sql.end(); }
  });
}
