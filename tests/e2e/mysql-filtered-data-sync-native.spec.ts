import { randomUUID } from 'node:crypto';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataCompareZh as text } from '../../src/shared/mysqlDataCompare';
import { postgresDataSyncZh as sync } from '../../src/shared/postgresDataCompare';
import { dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import type { MysqlBatchSyncPreviewInput } from '../../src/shared/mysqlBatchSync';

test.skip(process.env.DBARK_MYSQL_DATA_SYNC_NATIVE !== '1', '仅运行隔离 MySQL／MariaDB 数据同步');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

function fixture(info: Parameters<typeof ownedDesktopResources>[0]) {
  const owner = process.env.DBARK_COMPARE_USER ?? '', password = process.env.DBARK_COMPARE_PASSWORD ?? '';
  const ports = [process.env.DBARK_COMPARE_MYSQL_PORT, process.env.DBARK_COMPARE_MARIA_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      !/^tabrelio_cmp_[a-f0-9]{12}$/.test(owner) || !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] ||
      ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535) ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('只允许隔离源码和双端回环实库');
  const database = owner + '_a', overflow = owner + '_b', user = owner + '_writer';
  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user, password, charset: 'utf8mb4_bin' });
  const profiles: NetworkConnectionProfile[] = (['mysql', 'mariadb'] as const).map((dialect, index) => ({
    id: '', dialect, name: dialect, group: '', color: '#123456', host: '127.0.0.1', port: ports[index], database, user, password, rememberPassword: false,
  }));
  return { ports, database, overflow, connect, profiles };
}

test('MySQL 和 MariaDB 多表预览跨库和跨实例复用读取快照', async ({}, info) => {
  const { ports, database, overflow, connect, profiles } = fixture(info);
  const { page } = ownedDesktopResources(info);
  const clients = await Promise.all(ports.map(connect));
  const locks = await Promise.all(ports.map(connect));
  try {
    const ids = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const profile of profiles) ids.push((await window.dbark.invoke('connections.save', profile)).id);
      return ids;
    }, profiles);
    for (const [sourceIndex, targetIndex] of [[0, 0], [1, 1], [0, 1]]) {
      const source = clients[sourceIndex], target = clients[targetIndex], locker = locks[sourceIndex];
      const tag = `snapshot_${sourceIndex}_${targetIndex}`;
      const names = ['a', 'b'].map(name => ({ source: `${tag}_src_${name}`, target: `${tag}_dst_${name}` }));
      for (const pair of names) {
        const from = `${database}.${pair.source}`, to = `${overflow}.${pair.target}`;
        await source.query(`CREATE TABLE ${from} (id INT PRIMARY KEY, note VARCHAR(32)) ENGINE=InnoDB`);
        await source.query(`INSERT INTO ${from} VALUES (1,'来源旧值')`);
        await target.query(`CREATE TABLE ${to} (id INT PRIMARY KEY, note VARCHAR(32)) ENGINE=InnoDB`);
        await target.query(`INSERT INTO ${to} VALUES (1,'目标旧值')`);
      }
      const fromB = `${database}.${names[1].source}`, toB = `${overflow}.${names[1].target}`;
      const request: MysqlBatchSyncPreviewInput = {
        source: { connectionId: ids[sourceIndex], database }, target: { connectionId: ids[targetIndex], database: overflow },
        pairs: names, actions: ['update'], taskId: randomUUID(),
      };
      await locker.query(`LOCK TABLES ${fromB} WRITE`);
      const pending = page.evaluate(input => window.dbark.invoke('mysql.compareData.batchPreview', input), request);
      void pending.catch(() => undefined);
      try {
        await expect.poll(async () => (await source.query<RowDataPacket[]>('SHOW FULL PROCESSLIST'))[0]
          .some(row => /lock/i.test(String(row.State)) && String(row.Info).includes(names[1].source))).toBe(true);
        await locker.query(`UPDATE ${fromB} SET note='来源新值'`);
        await target.query(`UPDATE ${toB} SET note='目标新值'`);
      } finally { await locker.query('UNLOCK TABLES'); }
      const plan = await pending;
      expect(plan?.counts).toEqual({ insert: 0, update: 2, delete: 0 });
      expect(plan?.tables[1].rows[0].cells).toEqual([
        { sourceColumn: 'note', targetColumn: 'note', source: '来源旧值', target: '目标旧值' },
      ]);
      const latest = await page.evaluate(input => window.dbark.invoke('mysql.compareData.batchPreview', input), { ...request, taskId: randomUUID() });
      expect(latest?.tables[1].rows[0].cells).toEqual([
        { sourceColumn: 'note', targetColumn: 'note', source: '来源新值', target: '目标新值' },
      ]);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await Promise.allSettled([...clients, ...locks].map(connection => connection.end())); }
});

test('MySQL 和 MariaDB 多表同步按外键插入、改绑及删除，阻止表外引用副作用', async ({}, info) => {
  const { ports, database, overflow, connect, profiles } = fixture(info);
  const { page } = ownedDesktopResources(info);
  const clients = await Promise.all(ports.map(connect));
  try {
    const ids = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const profile of profiles) ids.push((await window.dbark.invoke('connections.save', profile)).id);
      return ids;
    }, profiles);
    for (const [sourceIndex, targetIndex] of [[0, 1], [1, 0]]) {
      const source = clients[sourceIndex], target = clients[targetIndex];
      const [settings] = await target.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS nameMode');
      const preservesCase = Number(settings[0].nameMode) === 2;
      const pairs = [{ source: 'fk_source_child', target: 'a_sync_child' },
        { source: 'fk_source_parent', target: preservesCase ? 'z_Sync_Parent' : 'z_sync_parent' }];
      const fromChild = `${database}.${pairs[0].source}`, fromParent = `${database}.${pairs[1].source}`;
      const toChild = `${database}.${pairs[0].target}`, toParent = `${database}.${pairs[1].target}`;
      // 目录可保留 REFERENCES 的拼写，外键实际指向保留原名的同一父表。
      const alias = preservesCase ? toParent.toUpperCase() : toParent;
      const parentFields = 'zone INT, id INT, code VARCHAR(32) NOT NULL UNIQUE, note VARCHAR(32), PRIMARY KEY(zone,id)';
      const childFields = 'id INT PRIMARY KEY, zone INT NOT NULL, parent INT NOT NULL';
      await source.query(`CREATE TABLE ${fromParent}(${parentFields}) ENGINE=InnoDB`);
      await source.query(`CREATE TABLE ${fromChild}(${childFields}) ENGINE=InnoDB`);
      await target.query(`CREATE TABLE ${toParent}(${parentFields}) ENGINE=InnoDB`);
      await target.query(`CREATE TABLE ${toChild}(${childFields}, CONSTRAINT follows_parent
        FOREIGN KEY (zone,parent) REFERENCES ${alias}(zone,id) ON DELETE RESTRICT) ENGINE=InnoDB`);
      await source.query(`INSERT INTO ${fromParent} VALUES (1,3,'new','new'),(1,4,'keep','keep')`);
      await source.query(`INSERT INTO ${fromChild} VALUES (10,1,3),(30,1,3),(40,1,4)`);
      await target.query(`INSERT INTO ${toParent} VALUES (1,1,'old','old'),(1,2,'remove','remove'),(1,4,'keep','keep')`);
      await target.query(`INSERT INTO ${toChild} VALUES (10,1,1),(20,1,2),(40,1,4)`);

      const preview = async (actions: MysqlBatchSyncPreviewInput['actions'], selected = pairs) => {
        const plan = await page.evaluate(input => window.dbark.invoke('mysql.compareData.batchPreview', input), {
          source: { connectionId: ids[sourceIndex], database }, target: { connectionId: ids[targetIndex], database },
          actions, pairs: selected, taskId: randomUUID(),
        });
        if (!plan) throw Error('缺少外键同步预览');
        return plan;
      };
      const apply = (plan: Awaited<ReturnType<typeof preview>>) =>
        page.evaluate(input => window.dbark.invoke('mysql.compareData.batchApply', input),
          { taskId: randomUUID(), previewId: plan.previewId, confirmation: plan.confirmation });
      const snapshot = async () => [
        (await target.query<RowDataPacket[]>(`SELECT id, code, note FROM ${toParent} ORDER BY id`))[0],
        (await target.query<RowDataPacket[]>(`SELECT id, parent FROM ${toChild} ORDER BY id`))[0],
      ];
      const full = await preview(['insert', 'update', 'delete']);
      expect(full.counts).toEqual({ insert: 2, update: 1, delete: 3 });
      const receipt = await apply(full);
      expect(receipt, receipt.message).toMatchObject({ outcome: 'committed', affected: 6 });
      const committed = await snapshot();
      expect(committed).toEqual([
        [{ id: 3, code: 'new', note: 'new' }, { id: 4, code: 'keep', note: 'keep' }],
        [{ id: 10, parent: 3 }, { id: 30, parent: 3 }, { id: 40, parent: 4 }],
      ]);

      const restrict = `${overflow}.outside_restrict`, cascade = `${overflow}.outside_cascade`;
      await target.query(`CREATE TABLE ${restrict}(zone INT, parent INT, FOREIGN KEY(zone,parent) REFERENCES ${alias}(zone,id)) ENGINE=InnoDB`);
      await target.query(`INSERT INTO ${restrict} VALUES(1,3)`);
      await source.query(`DELETE FROM ${fromChild} WHERE parent=3`);
      await source.query(`DELETE FROM ${fromParent} WHERE id=3`);
      expect(await apply(await preview(['delete'])))
        .toMatchObject({ outcome: 'rolledBack', message: expect.stringContaining('目标外键约束冲突') });
      expect(await snapshot()).toEqual(committed);

      await target.query(`CREATE TABLE ${cascade}(code VARCHAR(32), FOREIGN KEY(code) REFERENCES ${alias}(code)
        ON UPDATE CASCADE ON DELETE SET NULL) ENGINE=InnoDB`);
      await target.query(`INSERT INTO ${cascade} VALUES('keep')`);
      await source.query(`UPDATE ${fromParent} SET note='note only' WHERE id=4`);
      expect(await apply(await preview(['update'], [pairs[1]]))).toMatchObject({ outcome: 'committed', affected: 1 });
      const prior = await snapshot();
      await source.query(`UPDATE ${fromParent} SET code='changed' WHERE id=4`);
      expect(await apply(await preview(['update'], [pairs[1]])))
        .toMatchObject({ outcome: 'notSent', message: expect.stringContaining('可能通过外键改写未选记录') });
      expect(await snapshot()).toEqual(prior);
      expect((await target.query<RowDataPacket[]>(`SELECT code FROM ${cascade}`))[0]).toEqual([{ code: 'keep' }]);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await Promise.allSettled(clients.map(connection => connection.end())); }
});

test('按任一侧命中的键同步筛选差异，保留范围外行和未映射值', async ({}, info) => {
  const { ports, database, overflow, connect, profiles } = fixture(info);
  const left = await connect(ports[0]);
  const right = await connect(ports[1]);
  const locker = await connect(ports[1]);
  const { page } = ownedDesktopResources(info);
  try {
    const versions = await Promise.all([left, right].map(async client => (await client.query<RowDataPacket[]>('SELECT VERSION() AS version'))[0][0].version));
    expect(versions[0]).toMatch(/^(?:5\.7|8\.(?:0|4))\./);
    expect(versions[1]).toMatch(/^(10\.11|11\.4)\..*MariaDB/);
    console.log('实库版本', versions.join(' / '));
    const rows = async (client: typeof left) => (await client.query<RowDataPacket[]>(
      'SELECT CAST(id AS CHAR) AS id,note,HEX(raw) AS bytes,conflict_value AS spare FROM ' + database + '.ledger WHERE id<1000 ORDER BY id'))[0];
    for (const client of [left, right]) await client.query('DELETE FROM ' + database + '.ledger');
    await left.query('INSERT INTO ' + database + '.ledger (id,note,raw,conflict_value) VALUES ' +
      "(1,'命中-左',X'00FF',NULL),(2,'左未中',X'AA',NULL),(3,'命中-仅左',NULL,NULL),(5,'范围外-左',NULL,NULL),(7,'范围外-仅左',NULL,NULL)");
    await right.query('INSERT INTO ' + database + '.ledger (id,note,raw,conflict_value) VALUES ' +
      "(1,'右未中',X'FF00',NULL),(2,'命中-右',X'BB',NULL),(4,'命中-仅右',NULL,NULL),(5,'范围外-右',NULL,NULL),(6,'范围外-仅右',NULL,NULL)");
    for (const client of [left, right]) for (let start = 1000; start <= 11000; start += 500) {
      const values = Array.from({ length: Math.min(500, 11001 - start) }, (_, index) => '(' + (start + index) + ", '范围外批量')");
      await client.query('INSERT INTO ' + database + '.ledger (id,note) VALUES ' + values.join(','));
    }
    const precision = database + '.precision_keys';
    for (const [client, charset] of [[left, 'utf8mb4'], [right, 'latin1']] as const) {
      await client.query(`CREATE TABLE ${precision} (id BIGINT UNSIGNED, code VARCHAR(24) CHARACTER SET ${charset} COLLATE ${charset}_bin,
        amount DECIMAL(38,18), bits BIT(64), elapsed TIME(3), moment DATETIME(3), raw VARBINARY(8), note VARCHAR(32),
        PRIMARY KEY (id,code,amount,bits,elapsed,moment,raw)) ENGINE=InnoDB`);
      const key = "18446744073709551615, 'café', 9007199254740993.000000000000000001, CAST(18446744073709551615 AS UNSIGNED), '-27:00:01.120', '2026-09-01 01:00:00.000', X'00FF'";
      await client.query(`INSERT INTO ${precision} VALUES (${key}, '${client === left ? 'match left' : 'outside right'}')`);
    }
    await left.query(`INSERT INTO ${precision} VALUES (18446744073709551614,'🙂',1,0,'00:00:00','2026-09-01 01:00:00',X'01','match left')`);
    await right.query(`INSERT INTO ${precision} VALUES (18446744073709551614,'résumé',1,0,'00:00:00','2026-09-01 01:00:00',X'01','match right')`);
    await page.evaluate(async profiles => {
      for (const profile of profiles) await window.dbark.invoke('connections.save', profile);
    }, profiles);
    await page.reload();
    const own = () => { if (ownedDesktopResources(info).page !== page) throw Error('测试窗口归属已变化'); };
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true }, own)).click();
    const modal = page.getByRole('dialog', { name: text.title, exact: true });
    const choose = async (side: string, connection: string, db: string, table: string) => {
      await modal.getByLabel(side + text.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + text.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + text.table, { exact: true }).selectOption(table);
    };
    const run = modal.getByRole('button', { name: text.run, exact: true });
    const preview = modal.getByRole('button', { name: sync.preview, exact: true });
    const column = modal.getByLabel(text.filterColumn, { exact: true });
    const filter = modal.getByLabel(text.filterValue, { exact: true });
    const commit = async (target = '`' + database + '`.`ledger`') => {
      await modal.getByLabel(sync.confirm, { exact: true }).fill(target);
      await modal.getByRole('button', { name: sync.apply, exact: true }).click();
    };
    const markAll = async (count: number) => {
      const choices = modal.getByRole('checkbox', { name: new RegExp('^' + sync.select) });
      await expect(choices).toHaveCount(count);
      for (const checkbox of await choices.all()) await checkbox.check();
    };
    await choose(text.source, 'mysql', database, 'ledger');
    await choose(text.target, 'mariadb', database, 'ledger');
    await column.fill('note');
    await filter.fill('命中');
    const originalLeft = await rows(left);
    const processes = async (client: typeof left) => (await client.query<RowDataPacket[]>('SHOW FULL PROCESSLIST'))[0];
    const knownLeft = new Set((await processes(left)).map(row => row.Id));
    const knownRight = new Set((await processes(right)).map(row => row.Id));
    const newSessions = async () => [(await processes(left)).filter(row => !knownLeft.has(row.Id)),
      (await processes(right)).filter(row => !knownRight.has(row.Id))];
    for (const cancel of [true, false]) {
      await locker.query('LOCK TABLES ' + database + '.ledger WRITE');
      try {
        await run.click();
        await expect.poll(async () => {
          const [a, b] = await newSessions();
          return a.some(row => row.Command === 'Sleep') && b.some(row => /lock/i.test(String(row.State)) && String(row.Info).includes('ledger'));
        }).toBe(true);
        if (cancel) {
          await modal.getByRole('button', { name: text.cancel, exact: true }).click();
          await expect(modal.getByRole('alert')).toContainText(text.cancelled);
          await expect.poll(newSessions).toEqual([[], []]);
        } else {
          await left.query('UPDATE ' + database + ".ledger SET note='快照建立后修改' WHERE id=2");
        }
      } finally { await locker.query('UNLOCK TABLES'); }
    }
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(modal.getByRole('status').filter({ hasText: text.key })).toContainText('左侧行数 3 · 右侧行数 3 · 相同 0 · 仅左侧 1 · 仅右侧 1 · 字段值不同 2');
    await markAll(4);
    await preview.click();
    await expect(modal.getByRole('group', { name: sync.preview, exact: true })).toContainText('插入 1 · 更新 2 · 删除 1');
    await commit();
    await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
    expect(await rows(right)).toEqual([
      { id: '1', note: '命中-左', bytes: '00FF', spare: null }, { id: '2', note: '左未中', bytes: 'AA', spare: null },
      { id: '3', note: '命中-仅左', bytes: null, spare: null }, { id: '5', note: '范围外-右', bytes: null, spare: null },
      { id: '6', note: '范围外-仅右', bytes: null, spare: null },
    ]);
    expect(await rows(left)).toEqual(originalLeft.map(row => row.id === '2' ? { ...row, note: '快照建立后修改' } : row));
    for (const client of [left, right]) expect(Number((await client.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS total FROM ' + database + ".ledger WHERE id>=1000 AND note='范围外批量'"))[0][0].total)).toBe(10001);
    await left.query('UPDATE ' + database + ".ledger SET note='左未中' WHERE id=2");

    // 换向使用映射规则。只在右侧命中的行也必须在左侧找到同键原值，且映射外字段保留。
    await right.query('UPDATE ' + database + ".ledger SET note='范围外-新原值',conflict_value=17 WHERE id=1");
    await left.query('UPDATE ' + database + '.ledger SET conflict_value=42 WHERE id=1');
    await choose(text.source, 'mariadb', database, 'ledger');
    await choose(text.target, 'mysql', database, 'ledger');
    await modal.getByText(mapping.title, { exact: true }).click();
    for (const name of ['id', 'note']) {
      await modal.getByLabel(mapping.source, { exact: true }).selectOption(name);
      await modal.getByLabel(mapping.target, { exact: true }).selectOption(name);
      await modal.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await modal.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    await run.click();
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(modal.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await markAll(1);
    await preview.click();
    await right.query('UPDATE ' + database + ".ledger SET note='预览之后变化' WHERE id=1");
    await commit();
    await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
    expect((await rows(left))[0]).toEqual({ id: '1', note: '范围外-新原值', bytes: '00FF', spare: 42 });
    expect((await rows(right))[0]).toEqual({ id: '1', note: '预览之后变化', bytes: '00FF', spare: 17 });

    await choose(text.source, 'mysql', overflow, 'overflow_rows');
    await choose(text.target, 'mariadb', overflow, 'overflow_rows');
    await right.query('UPDATE ' + overflow + ".overflow_rows SET note='超限目标值' WHERE id=10001");
    await column.fill('id');
    await filter.fill('10001');
    await run.click();
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(modal.getByRole('status').filter({ hasText: text.key })).toContainText('左侧行数 1 · 右侧行数 1 · 相同 0 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await markAll(1);
    await preview.click();
    await expect(modal.getByRole('group', { name: sync.preview, exact: true })).toContainText('插入 0 · 更新 1 · 删除 0');
    await commit('`' + overflow + '`.`overflow_rows`');
    await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
    expect((await right.query<RowDataPacket[]>('SELECT note FROM ' + overflow + '.overflow_rows WHERE id=10001'))[0])
      .toEqual((await left.query<RowDataPacket[]>('SELECT note FROM ' + overflow + '.overflow_rows WHERE id=10001'))[0]);

    await choose(text.source, 'mysql', database, 'precision_keys');
    await choose(text.target, 'mariadb', database, 'precision_keys');
    await column.fill('note');
    await filter.fill('match');
    await run.click();
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(modal.getByRole('status').filter({ hasText: text.key })).toContainText('左侧行数 2 · 右侧行数 2 · 相同 0 · 仅左侧 1 · 仅右侧 1 · 字段值不同 1');
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await Promise.allSettled([left.end(), right.end(), locker.end()]); }
});
