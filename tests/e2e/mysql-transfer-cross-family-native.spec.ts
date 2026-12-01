import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import type { MysqlDataTransferConfiguration } from '../../src/shared/mysqlDataTransfer';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_TRANSFER_CROSS_FAMILY !== '1', '需要 MySQL 和 MariaDB 的独占回环实例');

test('MySQL 与 MariaDB 写入已有表，核对六种写入模式、字段兼容性及约束回滚', async ({}, info) => {
  test.setTimeout(150000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const sourceDialect = process.env.DBARK_TRANSFER_SOURCE_DIALECT;
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_DEV_URL ||
      sourceDialect !== 'mysql' && sourceDialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const dialects = [sourceDialect, sourceDialect === 'mysql' ? 'mariadb' : 'mysql'] as const;
  const connect = (port: number, database: string) => mysql.createConnection({
    host: '127.0.0.1', port, user: sourceDb, database, password, charset: 'utf8mb4_bin', supportBigNumbers: true, bigNumberStrings: true,
  });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    const sessions = await Promise.all([source, target].map(async connection =>
      (await connection.query<(RowDataPacket & { version: string; mode: string })[]>('SELECT VERSION() AS version, @@SESSION.sql_mode AS mode'))[0][0]));
    for (const [index, session] of sessions.entries())
      expect(session.version).toMatch(dialects[index] === 'mysql' ? /^8\.(?:0|4)\./ : /^(?:5\.5\.5-)?(?:10\.11|11\.4)\..*MariaDB/);
    expect(sessions[0].mode).not.toBe(sessions[1].mode);
    console.log('实库版本', sessions.map(session => session.version).join(' → '));

    const ddl = (collation: string) => 'CREATE TABLE cross_family_orders (id BIGINT UNSIGNED PRIMARY KEY, ' +
      "code VARCHAR(32) NOT NULL, qty INT NOT NULL, amount DECIMAL(24,4) NOT NULL, label VARBINARY(8), " +
      "state ENUM('待处理','已确认'), flags SET('A','B'), bits BIT(64), seen DATETIME(3), ratio DOUBLE, " +
      'UNIQUE KEY uq_code(code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=' + collation;
    const collation = (dialect: string) => dialect === 'mysql' ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_bin';
    await source.query(ddl(collation(dialects[0])));
    await target.query(ddl(collation(dialects[1])));
    await source.query(`INSERT INTO cross_family_orders VALUES
      (1,'仓库甲🚢',7,9007199254740993.2500,X'00FF','已确认','A,B',18446744073709551615,'2026-11-30 18:00:00.123',0.125),
      (2,'仓库乙',1,-1.0125,X'','待处理','',0,NULL,-0.03125)`);
    await target.query(`INSERT INTO cross_family_orders VALUES (9,'原有记录',3,8.2500,X'DEAD',NULL,NULL,NULL,NULL,NULL)`);
    const inspect = (connection: Awaited<ReturnType<typeof connect>>) => connection.query<RowDataPacket[]>(
      'SELECT CAST(id AS CHAR) AS id,code,qty,CAST(amount AS CHAR) AS amount,HEX(label) AS bytes,state,flags,' +
      'CAST(bits + 0 AS CHAR) AS bits,CAST(seen AS CHAR) AS seen,ratio FROM cross_family_orders ORDER BY cross_family_orders.id')
      .then(([rows]) => rows);
    const originals = await inspect(source), history = await inspect(target);
    const profile = (port: number, database: string, index: number): NetworkConnectionProfile => ({ id: '',
      dialect: dialects[index], name: '独占数据库 ' + sessions[index].version, group: '', color: '#123456',
      host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(ports[0], sourceDb, 0), profile(ports[1], targetDb, 1)]);
    const config = { source: { connectionId: ids[0], database: sourceDb }, target: { connectionId: ids[1], database: targetDb }, tables: ['cross_family_orders'] };
    const transfer = (input: MysqlDataTransferConfiguration, apply = true) => page.evaluate(async ({ input, apply }) => {
      const preview = await window.dbark.invoke('mysql.dataTransfer.preview', { ...input, taskId: crypto.randomUUID() });
      try {
        const result = apply ? await window.dbark.invoke('mysql.dataTransfer.apply', { taskId: crypto.randomUUID(), previewId: preview.previewId,
          source: input.source, target: input.target, confirmation: input.target.database, acknowledge: true }) : null;
        return { preview, result };
      } finally { await window.dbark.invoke('mysql.dataTransfer.release', { previewId: preview.previewId }); }
    }, { input, apply });

    expect(await transfer({ ...config, content: 'append' })).toMatchObject({
      preview: { sourceVersion: sessions[0].version, targetVersion: sessions[1].version }, result: { status: 'completed' },
    });
    expect(await inspect(target)).toEqual([...originals, ...history]);
    for (const content of ['merge', 'updateExisting', 'insertMissing'] as const) {
      await target.query('UPDATE cross_family_orders SET id = 3, qty = 0 WHERE code = ?', [originals[0].code]);
      await target.query('DELETE FROM cross_family_orders WHERE id = 2');
      const fields = ['id', 'code', 'qty', 'amount', 'label', 'state', 'flags', 'bits', 'seen', 'ratio'].map(name => ({ source: name, target: name }));
      const mappings = [{ table: 'cross_family_orders', fields, matchKey: { name: 'uq_code', columns: ['code'] } }];
      expect((await transfer({ ...config, content, mappings })).result).toMatchObject({ status: 'completed', tables: [{
        matchedRows: content === 'insertMissing' ? 0 : 1, insertedRows: content === 'updateExisting' ? 0 : 1 }] });
      expect(await inspect(target)).toEqual([
        ...(content === 'updateExisting' ? [] : [originals[1]]),
        { ...originals[0], id: '3', ...(content === 'insertMissing' ? { qty: 0 } : {}) }, ...history,
      ]);
    }

    const range = [{ table: 'cross_family_orders', filterMode: 'all' as const, filters: [{ column: 'id', operator: '<' as const, value: '4' }] }];
    expect((await transfer({ ...config, content: 'replaceRange', sourceFilters: range, targetFilters: range })).result).toMatchObject({ status: 'completed' });
    expect(await inspect(target)).toEqual([...originals, ...history]);
    // 目标约束拒绝新值时，已执行的删除也须回滚。
    await target.query('ALTER TABLE cross_family_orders ADD CONSTRAINT qty_limit CHECK (qty < 8)');
    await source.query('UPDATE cross_family_orders SET qty = 8 WHERE id = 1');
    const rejected = await transfer({ ...config, content: 'replaceRange', sourceFilters: range, targetFilters: range });
    expect(rejected.result).toMatchObject({ status: 'incomplete', message: expect.stringContaining('已回滚') });
    expect(await inspect(target)).toEqual([...originals, ...history]);
    await source.query('UPDATE cross_family_orders SET qty = 7 WHERE id = 1');
    expect((await transfer({ ...config, content: 'replace' })).result).toMatchObject({ status: 'completed' });
    expect(await inspect(target)).toEqual(originals);

    await expect(transfer({ ...config, content: 'schema' }, false)).rejects.toThrow('仅支持写入已有 InnoDB 表');
    await target.query('ALTER TABLE cross_family_orders MODIFY qty INT UNSIGNED NOT NULL');
    await expect(transfer({ ...config, content: 'append' }, false)).rejects.toThrow('字段「qty」');
    await target.query('ALTER TABLE cross_family_orders MODIFY qty INT NOT NULL');
    await source.query('ALTER TABLE cross_family_orders ADD document JSON');
    await target.query('ALTER TABLE cross_family_orders ADD document JSON');
    await expect(transfer({ ...config, content: 'append' }, false)).rejects.toThrow('字段「document」');
    expect(await inspect(target)).toEqual(originals);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
