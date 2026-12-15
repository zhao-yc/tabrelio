import { randomUUID } from 'node:crypto';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { tableCopyMetadataKey } from '../../src/shared/tableCopySource';
import { tableFilteredDeleteConfirmation, tableFilteredDeleteText, type TableFilteredDeleteApplyInput,
  type TableFilteredDeletePreviewInput, type TableFilteredDeletePreviewOutput } from '../../src/shared/tableFilteredDelete';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';

test.skip(process.env.DBARK_MYSQL_FILTERED_DELETE_NATIVE !== '1', '仅运行隔离的 MySQL 筛选删除实库验收');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

test('筛选删除核对跨库外键、在约束冲突时回滚并保留未选记录', async ({}, info) => {
  const owner = process.env.DBARK_COMPARE_USER ?? '', password = process.env.DBARK_COMPARE_PASSWORD ?? '';
  const port = Number(process.env.DBARK_COMPARE_MYSQL_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || info.config.workers !== 1 || info.retry ||
      !/^tabrelio_cmp_[a-f0-9]{12}$/.test(owner) || !/^[a-f0-9]{64}$/.test(password) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535 ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('只允许隔离源码和回环测试库');
  const database = `${owner}_a`, attachments = `${owner}_b`, user = `${owner}_writer`;
  const profile = { id: '', dialect: 'mysql' as const, name: '隔离筛选删除', group: '', color: '#123456',
    host: '127.0.0.1', port, database, user, password, rememberPassword: false };
  const { page } = ownedDesktopResources(info);
  const connect = () => mysql.createConnection({ host: profile.host, port, database, user, password });
  const sql = await connect();
  const locker = await connect();
  try {
    const [facts] = await sql.query<RowDataPacket[]>('SELECT VERSION() AS version, @@version_compile_os AS compileOs, @@lower_case_table_names AS nameMode');
    const mac = Number(facts[0].nameMode) === 2;
    expect(facts).toEqual([mac ? { version: '8.4.13', compileOs: 'macos15', nameMode: 2 }
      : { version: '8.4.11', compileOs: 'Linux', nameMode: 0 }]);
    const table = mac ? 'Filter_Parent' : 'filter_parent', parent = `${database}.${table}`;
    const reference = mac ? parent.toUpperCase() : parent;
    const restrict = `${attachments}.restrict_child`, cascade = `${attachments}.cascade_child`;
    await sql.query(`CREATE TABLE ${parent} (id INT PRIMARY KEY, note VARCHAR(40)) ENGINE=InnoDB`);
    await sql.query(`INSERT INTO ${parent} VALUES (1,'保留'),(2,'选中'),(3,'有引用')`);
    await sql.query(`CREATE TABLE ${restrict} (id INT PRIMARY KEY, parent_id INT,
      FOREIGN KEY (parent_id) REFERENCES ${reference}(id) ON DELETE RESTRICT) ENGINE=InnoDB`);
    await sql.query(`INSERT INTO ${restrict} VALUES (31,3)`);

    // 采用与产品同样的零行写入锁验证普通外键迁移，确认父表锁存续到原事务结束。
    const migration = `CREATE TABLE ${attachments}.lock_child (parent_id INT,
      FOREIGN KEY (parent_id) REFERENCES ${reference}(id) ON DELETE RESTRICT) ENGINE=InnoDB`;
    await sql.query('SET SESSION lock_wait_timeout=2');
    await locker.beginTransaction();
    try {
      await locker.query(`DELETE FROM ${parent} WHERE 0`);
      await expect(sql.query(migration)).rejects.toMatchObject({ code: 'ER_LOCK_WAIT_TIMEOUT' });
    } finally { await locker.rollback(); }
    await sql.query(migration);

    const connectionId = await page.evaluate(async value => (await window.dbark.invoke('connections.save', value)).id, profile);
    const status = await page.evaluate(id => window.dbark.invoke('connections.open', { id }), connectionId);
    expect(status.version).toBe(facts[0].version);
    const target = { connectionId, database, table };
    const metadata = await page.evaluate(value => window.dbark.invoke('metadata.table', value), target);
    const preview = (operator: '=' | '>=', value: string) => page.evaluate(input => window.dbark.invoke('table.filteredDelete.preview', input), {
      ...target, taskId: randomUUID(), metadataKey: tableCopyMetadataKey(metadata),
      filters: [{ column: 'id', operator, value }], sort: [{ column: 'id', direction: 'ASC' }],
    } satisfies TableFilteredDeletePreviewInput);
    const apply = (plan: TableFilteredDeletePreviewOutput) => page.evaluate(input => window.dbark.invoke('table.filteredDelete.apply', input), {
      connectionId, taskId: randomUUID(), previewToken: plan.previewToken, acknowledged: true,
      confirmation: tableFilteredDeleteConfirmation(plan),
    } satisfies TableFilteredDeleteApplyInput);
    const rows = async (relation: string) => (await sql.query<RowDataPacket[]>(`SELECT * FROM ${relation} ORDER BY id`))[0];
    const original = await rows(parent);
    const blocked = await preview('>=', '2');
    expect(blocked.rows).toBe(2);
    await expect(apply(blocked)).rejects.toThrow(/foreign key|外键/i);
    expect(await rows(parent)).toEqual(original);
    expect(await rows(restrict)).toEqual([{ id: 31, parent_id: 3 }]);

    const allowed = await preview('=', '2');
    expect(allowed.rows).toBe(1);
    expect(await apply(allowed)).toMatchObject({ rows: 1, outcome: 'committed', commitAcknowledged: true });
    const remaining = original.filter(row => row.id !== 2);
    expect(await rows(parent)).toEqual(remaining);

    const outdated = await preview('=', '1');
    await sql.query(`CREATE TABLE ${cascade} (id INT PRIMARY KEY, parent_id INT,
      FOREIGN KEY (parent_id) REFERENCES ${reference}(id) ON DELETE CASCADE) ENGINE=InnoDB`);
    await sql.query(`INSERT INTO ${cascade} VALUES (11,1)`);
    await expect(apply(outdated)).rejects.toThrow(tableFilteredDeleteText.dependencies);
    await expect(preview('=', '1')).rejects.toThrow(tableFilteredDeleteText.dependencies);
    expect(await rows(parent)).toEqual(remaining);
    expect(await rows(cascade)).toEqual([{ id: 11, parent_id: 1 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await Promise.allSettled([sql.end(), locker.end()]); }
});
