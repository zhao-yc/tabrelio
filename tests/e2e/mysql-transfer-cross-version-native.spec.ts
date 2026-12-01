import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import type { MysqlDataTransferConfiguration } from '../../src/shared/mysqlDataTransfer';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(process.env.DBARK_TRANSFER_CROSS_VERSION !== '1', '需要两套不同版本的独占回环数据库');

test('同系列跨版本建表及传输记录，核对编码、约束及回读结果', async ({}, info) => {
  test.setTimeout(150000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password,
    charset: 'utf8mb4_bin', supportBigNumbers: true, bigNumberStrings: true });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    const versions = await Promise.all([source, target].map(async connection =>
      (await connection.query<RowDataPacket[]>('SELECT VERSION() AS version'))[0][0].version as string));
    const series = versions.map(version => version.replace(/^5\.5\.5-/, '').split('.').slice(0, 2).join('.')).sort();
    expect(series).toEqual(dialect === 'mysql' ? ['8.0', '8.4'] : ['10.11', '11.4']);
    console.log('实库版本', versions.join(' → '));

    // 两端明确指定同一排序规则，避免不同版本的默认值影响字段映射。
    const ddl = 'CREATE TABLE version_orders (id BIGINT PRIMARY KEY, code VARCHAR(32) COLLATE utf8mb4_bin NOT NULL, ' +
      'balance DECIMAL(24,4) NOT NULL, label VARBINARY(8), details JSON) ENGINE=InnoDB';
    await source.query(ddl);
    await target.query(ddl);
    await source.query(`INSERT INTO version_orders VALUES (1,'仓库甲',9007199254740993.2500,X'00FF','{"paid":true}'),
      (2,'仓库乙',-1.0125,X'','{"paid":null}')`);
    await target.query(`INSERT INTO version_orders VALUES (9,'历史记录',8.2500,X'DEAD','{"paid":false}')`);
    const inspect = (connection: Awaited<ReturnType<typeof connect>>) => connection.query<RowDataPacket[]>(
      "SELECT id,code,CAST(balance AS CHAR) AS balance,HEX(label) AS bytes,JSON_UNQUOTE(JSON_EXTRACT(details,'$.paid')) AS paid FROM version_orders ORDER BY id")
      .then(([rows]) => rows);
    const originals = await inspect(source), history = await inspect(target);
    const profile = (port: number, database: string, index: number): NetworkConnectionProfile => ({ id: '', dialect, name: '版本 ' + versions[index],
      group: '', color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(ports[0], sourceDb, 0), profile(ports[1], targetDb, 1)]);
    const config = { source: { connectionId: ids[0], database: sourceDb }, target: { connectionId: ids[1], database: targetDb }, tables: ['version_orders'] };
    const transfer = (input: MysqlDataTransferConfiguration, apply = true) => page.evaluate(async ({ input, apply }) => {
      const preview = await window.dbark.invoke('mysql.dataTransfer.preview', { ...input, taskId: crypto.randomUUID() });
      try {
        const result = apply ? await window.dbark.invoke('mysql.dataTransfer.apply', { taskId: crypto.randomUUID(), previewId: preview.previewId,
          source: input.source, target: input.target, confirmation: input.target.database, acknowledge: true }) : null;
        return { preview, result };
      } finally { await window.dbark.invoke('mysql.dataTransfer.release', { previewId: preview.previewId }); }
    }, { input, apply });

    const appended = await transfer({ ...config, content: 'append' });
    expect(appended).toMatchObject({ preview: { sourceVersion: versions[0], targetVersion: versions[1] }, result: { status: 'completed' } });
    expect(await inspect(target)).toEqual([...originals, ...history]);
    for (const content of ['merge', 'updateExisting', 'insertMissing'] as const) {
      await target.query('UPDATE version_orders SET balance = 0 WHERE id = 1');
      await target.query('DELETE FROM version_orders WHERE id = 2');
      expect((await transfer({ ...config, content })).result).toMatchObject({ status: 'completed', tables: [{
        matchedRows: content === 'insertMissing' ? 0 : 1, insertedRows: content === 'updateExisting' ? 0 : 1 }] });
      expect(await inspect(target)).toEqual([
        content === 'insertMissing' ? { ...originals[0], balance: '0.0000' } : originals[0],
        ...(content === 'updateExisting' ? [] : [originals[1]]), ...history,
      ]);
    }

    const targetFilters = [{ table: 'version_orders', filterMode: 'all' as const, filters: [{ column: 'id', operator: '<' as const, value: '3' }] }];
    expect((await transfer({ ...config, content: 'replaceRange', targetFilters })).result).toMatchObject({ status: 'completed' });
    expect(await inspect(target)).toEqual([...originals, ...history]);
    expect((await transfer({ ...config, content: 'replace' })).result).toMatchObject({ status: 'completed' });
    expect(await inspect(target)).toEqual(originals);

    // 目标数据库默认编码不同，迁移仍沿用表和列的真实编码，且不同名的父表随批次绑定。
    await target.query('ALTER DATABASE ?? DEFAULT CHARACTER SET latin1 COLLATE latin1_swedish_ci', [targetDb]);
    await source.query('CREATE TABLE version_lines (id INT AUTO_INCREMENT PRIMARY KEY, order_id BIGINT NOT NULL, ' +
      'qty INT NOT NULL, doubled INT GENERATED ALWAYS AS (qty * 2) STORED, ' +
      "note VARCHAR(20) CHARACTER SET latin1 COLLATE latin1_general_ci DEFAULT 'café', " +
      'CONSTRAINT chk_qty CHECK (qty > 0), CONSTRAINT fk_version_order FOREIGN KEY (order_id) REFERENCES version_orders (id)' +
      ') ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin');
    await source.query('INSERT INTO version_lines (id,order_id,qty) VALUES (5,1,3)');
    await source.query('ALTER TABLE version_lines AUTO_INCREMENT = 50');
    const copies = { ...config, tables: ['version_lines', 'version_orders'], tableNames: [
      { source: 'version_lines', target: 'version_lines_copy' }, { source: 'version_orders', target: 'version_orders_copy' },
    ] };
    const structure = await transfer({ ...copies, content: 'schema' });
    expect(structure).toMatchObject({ preview: { sourceVersion: versions[0], targetVersion: versions[1] }, result: { status: 'completed' } });
    expect((await target.query('SELECT * FROM version_lines_copy'))[0]).toEqual([]);
    await target.query('DROP TABLE version_lines_copy,version_orders_copy');

    const copied = await transfer({ ...copies, content: 'all' });
    expect(copied.result).toMatchObject({ status: 'completed', tables: [{ name: 'version_orders_copy', rows: 2 }, { name: 'version_lines_copy', rows: 1 }] });
    expect((await target.query('SELECT id,order_id,qty,doubled,note FROM version_lines_copy'))[0]).toEqual([
      { id: 5, order_id: '1', qty: 3, doubled: 6, note: 'café' },
    ]);
    expect((await target.query<RowDataPacket[]>("SELECT TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='version_lines_copy'"))[0][0].collation).toBe('utf8mb4_bin');
    expect((await target.query<RowDataPacket[]>("SELECT COLLATION_NAME AS collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='version_lines_copy' AND COLUMN_NAME='note'"))[0][0].collation).toBe('latin1_general_ci');
    const copiedDdl = (await target.query<RowDataPacket[]>('SHOW CREATE TABLE version_lines_copy'))[0][0]['Create Table'];
    expect(copiedDdl).toContain('`version_orders_copy`');
    expect(copiedDdl).toContain('AUTO_INCREMENT=50');
    await expect(target.query('INSERT INTO version_lines_copy (order_id,qty) VALUES (1,0)')).rejects.toThrow();
    await expect(target.query('INSERT INTO version_lines_copy (order_id,qty) VALUES (999,1)')).rejects.toThrow();

    await source.query('CREATE SQL SECURITY INVOKER VIEW version_view AS SELECT id FROM version_orders WHERE id=1');
    await target.query('CREATE VIEW version_view AS SELECT id FROM version_orders WHERE id=2');
    const definer = await target.query("SELECT DEFINER AS owner FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='version_view'");
    expect((await transfer({ ...config, content: 'syncViews', tables: [], views: ['version_view'] })).result).toMatchObject({ status: 'completed' });
    expect((await target.query('SELECT id FROM version_view'))[0]).toEqual([{ id: '1' }]);
    expect((await target.query("SELECT DEFINER AS owner FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='version_view'"))[0]).toEqual(definer[0]);
    await source.query('CREATE VIEW version_nested AS SELECT v.id FROM version_view AS v');
    const viewCopy = await transfer({ ...config, content: 'schema', tables: [], views: ['version_nested', 'version_view'], tableNames: [
      { source: 'version_view', target: 'version_view_copy' }, { source: 'version_nested', target: 'version_nested_copy' },
    ] });
    expect(viewCopy.result).toMatchObject({ status: 'completed', tables: [{ name: 'version_view_copy' }, { name: 'version_nested_copy' }] });
    expect((await target.query('SELECT id FROM version_nested_copy'))[0]).toEqual([{ id: '1' }]);
    if (dialect === 'mariadb' && versions[1].startsWith('10.11.')) {
      // MariaDB 11.4 可编译此函数，10.11 应在创建缺失视图之前报告明确的不兼容。
      await source.query(`CREATE VIEW version_new_builtin AS SELECT id,JSON_SCHEMA_VALID('{"type":"object"}',details) AS valid_schema FROM version_orders`);
      await expect(transfer({ ...config, content: 'schema', tables: [], views: ['version_new_builtin'] }, false))
        .rejects.toThrow('目标服务器无法编译视图「version_new_builtin」');
      expect((await target.query("SHOW TABLES LIKE 'version_new_builtin'"))[0]).toEqual([]);
    }
    await source.query('CREATE TRIGGER version_balance BEFORE INSERT ON version_orders FOR EACH ROW SET NEW.balance = NEW.balance + 1');
    const triggerCopy: MysqlDataTransferConfiguration = { ...config, content: 'schema', includeTriggers: true,
      tableNames: [{ source: 'version_orders', target: 'version_trigger_copy' }] };
    await expect(transfer(triggerCopy, false)).rejects.toThrow('目标库默认排序规则与源触发器保存环境不同');
    expect((await target.query("SHOW TABLES LIKE 'version_trigger_copy'"))[0]).toEqual([]);
    await target.query('ALTER DATABASE ?? DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin', [targetDb]);
    expect((await transfer(triggerCopy)).result).toMatchObject({ status: 'completed', triggers: [{ name: 'version_balance', status: 'verified' }] });
    await target.query("INSERT INTO version_trigger_copy (id,code,balance) VALUES (1,'触发器',2.3750)");
    expect((await target.query('SELECT CAST(balance AS CHAR) AS balance FROM version_trigger_copy'))[0]).toEqual([{ balance: '3.3750' }]);

    if (dialect === 'mysql' && versions[0].startsWith('8.0.')) {
      // 旧版可用的非唯一父索引不能在目标 8.4 上创建，整批在预览时停止。
      await source.query('CREATE TABLE weak_parent (id INT PRIMARY KEY, code INT NOT NULL, KEY ix_code(code)) ENGINE=InnoDB');
      await source.query('CREATE TABLE weak_child (id INT PRIMARY KEY, parent_code INT, ' +
        'CONSTRAINT fk_weak FOREIGN KEY (parent_code) REFERENCES weak_parent (code)) ENGINE=InnoDB');
      await expect(transfer({ ...config, content: 'schema', tables: ['weak_parent', 'weak_child'] }, false))
        .rejects.toThrow('找不到目标版本可用的父键');
      expect((await target.query("SHOW TABLES LIKE 'weak_%'"))[0]).toEqual([]);
    }

    await target.query('ALTER TABLE version_orders ADD UNIQUE INDEX uq_version_code (code)');
    await target.query('CREATE TABLE version_child (id INT PRIMARY KEY, ref VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin, ' +
      'CONSTRAINT fk_version_child FOREIGN KEY (ref) REFERENCES version_orders (code) ON UPDATE CASCADE ON DELETE CASCADE) ENGINE=InnoDB');
    await target.query("INSERT INTO version_child VALUES (1,'仓库甲')");
    await expect(transfer({ ...config, content: 'merge' }, false)).rejects.toThrow('合并会更新外键「fk_version_child」引用的目标字段');
    await expect(transfer({ ...config, content: 'replace' }, false)).rejects.toThrow('被批次外的表');
    expect(await inspect(target)).toEqual(originals);
    expect((await target.query('SELECT id,ref FROM version_child'))[0]).toEqual([{ id: 1, ref: '仓库甲' }]);
    await target.query('ALTER TABLE version_orders MODIFY balance DECIMAL(24,3) NOT NULL');
    const beforeMismatch = await inspect(target);
    await expect(transfer({ ...config, content: 'append' }, false)).rejects.toThrow('类型或字符编码不同');
    expect(await inspect(target)).toEqual(beforeMismatch);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
