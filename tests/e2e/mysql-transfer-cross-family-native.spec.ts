import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import type { MysqlDataTransferConfiguration } from '../../src/shared/mysqlDataTransfer';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_TRANSFER_CROSS_FAMILY !== '1', '需要 MySQL 和 MariaDB 的独占回环实例');

test('MySQL 与 MariaDB 迁移表、视图和附属触发器，核对实际查询、写入及回滚', async ({}, info) => {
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

    await target.query('ALTER TABLE cross_family_orders MODIFY qty INT UNSIGNED NOT NULL');
    await expect(transfer({ ...config, content: 'append' }, false)).rejects.toThrow('字段「qty」');
    await target.query('ALTER TABLE cross_family_orders MODIFY qty INT NOT NULL');
    await source.query('ALTER TABLE cross_family_orders ADD document JSON');
    await target.query('ALTER TABLE cross_family_orders ADD document JSON');
    await expect(transfer({ ...config, content: 'append' }, false)).rejects.toThrow('字段「document」');
    expect(await inspect(target)).toEqual(originals);

    // 源表默认编码必须显式延续，不能随目标库默认值变化。独立父表允许异名配对。
    await target.query('ALTER DATABASE ?? DEFAULT CHARACTER SET latin1 COLLATE latin1_swedish_ci', [targetDb]);
    await source.query('CREATE TABLE portable_external (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('CREATE TABLE portable_external_copy (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('INSERT INTO portable_external VALUES (42)');
    await target.query('INSERT INTO portable_external_copy VALUES (42)');
    const tableOptions = ' ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    await source.query('CREATE TABLE portable_parent (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, ' +
      "label VARCHAR(24) NOT NULL DEFAULT '仓库', short_code VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin," +
      'KEY ix_short(short_code))' + tableOptions + " COMMENT='父表'");
    await source.query('CREATE TABLE portable_child (id INT PRIMARY KEY, parent_id BIGINT UNSIGNED NOT NULL, external_id INT, ' +
      'qty SMALLINT NOT NULL DEFAULT 1, doubled SMALLINT GENERATED ALWAYS AS (qty * 2) STORED, detail VARBINARY(8) DEFAULT NULL, ' +
      "seen TIMESTAMP(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3), KEY ix_qty(qty) COMMENT '按数量', " +
      'CONSTRAINT portable_fk_parent FOREIGN KEY (parent_id) REFERENCES portable_parent (id) ON DELETE CASCADE, ' +
      'CONSTRAINT portable_fk_external FOREIGN KEY (external_id) REFERENCES portable_external (id) ON UPDATE CASCADE, ' +
      'CONSTRAINT portable_ck_positive CHECK (qty > 0))' + tableOptions);
    await source.query("INSERT INTO portable_parent (id,short_code) VALUES (6,'P01')");
    await source.query('ALTER TABLE portable_parent AUTO_INCREMENT = 60');
    await source.query("SET SESSION time_zone = '+00:00'");
    await source.query(`INSERT INTO portable_child (id,parent_id,external_id,qty,detail,seen)
      VALUES (1,6,42,3,X'00FF','2026-11-30 18:00:00.123')`);
    const copy = { ...config, tables: ['portable_child', 'portable_parent'], tableNames: [
      { source: 'portable_child', target: 'portable_child_copy' }, { source: 'portable_parent', target: 'portable_parent_copy' },
    ], parentMappings: [{
      source: { database: sourceDb, table: 'portable_external' }, target: { database: targetDb, table: 'portable_external_copy' },
    }] };
    const schema = await transfer({ ...copy, content: 'schema' }, false);
    expect(schema.preview.tables.map(item => item.name)).toEqual(['portable_parent_copy', 'portable_child_copy']);
    expect(schema.preview.tables[0].sql).toMatch(/COLLATE\s*=\s*utf8mb4_bin/);
    expect(schema.preview.tables[1].sql).toContain('ON DELETE CASCADE');
    expect((await target.query("SHOW TABLES LIKE 'portable_parent_copy'"))[0]).toEqual([]);
    expect((await transfer({ ...copy, content: 'schema' })).result).toMatchObject({ status: 'completed' });
    expect((await target.query('SELECT * FROM portable_child_copy'))[0]).toEqual([]);
    await target.query('DROP TABLE portable_child_copy, portable_parent_copy');

    expect((await transfer({ ...copy, content: 'all' })).result).toMatchObject({ status: 'completed', tables: [
      { name: 'portable_parent_copy', rows: 1 }, { name: 'portable_child_copy', rows: 1 },
    ] });
    expect((await target.query('SELECT id,label,short_code FROM portable_parent_copy'))[0]).toEqual([{ id: '6', label: '仓库', short_code: 'P01' }]);
    await target.query("SET SESSION time_zone = '+00:00'");
    expect((await target.query('SELECT id,parent_id,external_id,qty,doubled,HEX(detail) AS detail,CAST(seen AS CHAR) AS seen FROM portable_child_copy'))[0])
      .toEqual([{ id: 1, parent_id: '6', external_id: 42, qty: 3, doubled: 6, detail: '00FF', seen: '2026-11-30 18:00:00.123' }]);
    const added = (await target.query("INSERT INTO portable_parent_copy (short_code) VALUES ('P02')"))[0];
    expect(added).toMatchObject({ insertId: 60 });
    await expect(target.query('INSERT INTO portable_child_copy (id,parent_id,external_id,qty) VALUES (2,6,42,0)')).rejects.toThrow();
    await expect(target.query('INSERT INTO portable_child_copy (id,parent_id,external_id,qty) VALUES (2,6,100,2)')).rejects.toThrow();
    await target.query('UPDATE portable_external_copy SET id=43 WHERE id=42');
    expect((await target.query('SELECT external_id FROM portable_child_copy'))[0]).toEqual([{ external_id: 43 }]);
    await target.query('DELETE FROM portable_parent_copy WHERE id=6');
    expect((await target.query('SELECT * FROM portable_child_copy'))[0]).toEqual([]);

    // 循环父子表只能先建空表，再安装约束，最后在同一事务写入并复核两侧引用。
    await source.query('CREATE TABLE portable_left (id INT PRIMARY KEY, peer INT NOT NULL, KEY ix_peer(peer))' + tableOptions);
    await source.query('CREATE TABLE portable_right (id INT PRIMARY KEY, peer INT NOT NULL, KEY ix_peer(peer))' + tableOptions);
    await source.query('ALTER TABLE portable_left ADD CONSTRAINT fk_portable_left FOREIGN KEY (peer) REFERENCES portable_right(id)');
    await source.query('ALTER TABLE portable_right ADD CONSTRAINT fk_portable_right FOREIGN KEY (peer) REFERENCES portable_left(id)');
    await source.query('SET SESSION FOREIGN_KEY_CHECKS=0');
    try {
      await source.query('INSERT INTO portable_left VALUES (1,2)');
      await source.query('INSERT INTO portable_right VALUES (2,1)');
    } finally { await source.query('SET SESSION FOREIGN_KEY_CHECKS=1'); }
    const cycle = await transfer({ ...config, content: 'all', tables: ['portable_left', 'portable_right'] });
    expect(cycle.result?.status, cycle.result?.message).toBe('completed');
    expect(cycle).toMatchObject({ preview: { verifyForeignKeysBeforeCommit: true }, result: { status: 'completed', tables: [
      { name: 'portable_left', rows: 1, foreignKeys: 'verified' }, { name: 'portable_right', rows: 1, foreignKeys: 'verified' },
    ] } });
    expect(cycle.preview.foreignKeyStatements).toHaveLength(2);
    expect((await target.query('SELECT id,peer FROM portable_left'))[0]).toEqual([{ id: 1, peer: 2 }]);
    expect((await target.query('SELECT id,peer FROM portable_right'))[0]).toEqual([{ id: 2, peer: 1 }]);
    await expect(target.query('INSERT INTO portable_left VALUES (3,99)')).rejects.toThrow();

    const originalCollation = dialects[0] === 'mysql' ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_general_ci';
    const aliasAvailable = (await target.query<RowDataPacket[]>(
      "SELECT COLLATION_NAME FROM information_schema.COLLATIONS WHERE COLLATION_NAME='utf8mb4_0900_ai_ci'"))[0].length > 0;
    const chosenCollation = aliasAvailable ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_uca1400_ai_ci';
    const encoding = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=';
    await source.query('CREATE TABLE portable_text_parent (code VARCHAR(24) PRIMARY KEY)' + encoding + originalCollation);
    await target.query('CREATE TABLE portable_text_parent_copy (code VARCHAR(24) PRIMARY KEY)' + encoding + 'utf8mb4_bin');
    await source.query("INSERT INTO portable_text_parent VALUES ('仓库ABC')");
    await target.query("INSERT INTO portable_text_parent_copy VALUES ('仓库ABC')");
    await source.query('CREATE TABLE portable_text_child (id INT PRIMARY KEY, code VARCHAR(24), ' +
      "message VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin DEFAULT 'ok', " +
      'CONSTRAINT fk_portable_text_parent FOREIGN KEY (code) REFERENCES portable_text_parent(code) ON UPDATE CASCADE)' + encoding + originalCollation);
    await source.query("INSERT INTO portable_text_child VALUES (1,'仓库abc','ok')");
    const textCopy: MysqlDataTransferConfiguration = { ...config, content: 'all', tables: ['portable_text_child'],
      parentMappings: [{ source: { database: sourceDb, table: 'portable_text_parent' },
        target: { database: targetDb, table: 'portable_text_parent_copy' } }] };
    const choices = await transfer(textCopy, false);
    expect(choices.preview).toMatchObject({ collationSelectionRequired: true, tables: [] });
    expect(choices.preview.collationChoices).toEqual(expect.arrayContaining([
      { charset: 'utf8mb4', sources: [{ collation: originalCollation, required: true }], targets: expect.arrayContaining([chosenCollation]) },
      { charset: 'ascii', sources: [{ collation: 'ascii_bin', required: false }], targets: expect.arrayContaining(['ascii_bin']) },
    ]));
    await expect(transfer(textCopy)).rejects.toThrow('目标库确认已失效');
    expect((await target.query("SHOW TABLES LIKE 'portable_text_child'"))[0]).toEqual([]);
    const explicit = { ...textCopy, collationMappings: [{ charset: 'utf8mb4', sourceCollation: originalCollation, targetCollation: chosenCollation }] };
    await expect(transfer(explicit, false)).rejects.toThrow('引用字段类型或字符集与来源不一致');
    await target.query('ALTER TABLE portable_text_parent_copy CONVERT TO CHARACTER SET utf8mb4 COLLATE ' + chosenCollation);
    const mapped = await transfer(explicit);
    expect(mapped).toMatchObject({ preview: { collationMappings: explicit.collationMappings }, result: { status: 'completed' } });
    expect((await target.query('SELECT id,code,message FROM portable_text_child'))[0]).toEqual([{ id: 1, code: '仓库abc', message: 'ok' }]);
    expect((await target.query("SELECT TABLE_COLLATION AS collation FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_text_child'"))[0])
      .toEqual([{ collation: chosenCollation }]);
    expect((await target.query("SELECT COLUMN_NAME AS name,COLLATION_NAME AS collation FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_text_child' AND COLLATION_NAME IS NOT NULL ORDER BY ORDINAL_POSITION"))[0])
      .toEqual([{ name: 'code', collation: chosenCollation }, { name: 'message', collation: 'ascii_bin' }]);
    await target.query("UPDATE portable_text_parent_copy SET code='目标XYZ' WHERE code='仓库abc'");
    expect((await target.query('SELECT code FROM portable_text_child'))[0]).toEqual([{ code: '目标XYZ' }]);

    // 唯一索引碰撞时，前面已写入的普通表也必须回滚。
    await source.query('CREATE TABLE portable_plain (id INT PRIMARY KEY)' + tableOptions);
    await source.query('INSERT INTO portable_plain VALUES (1)');
    await source.query('CREATE TABLE portable_colliding (id INT PRIMARY KEY, code VARCHAR(20) UNIQUE)' + tableOptions);
    await source.query("INSERT INTO portable_colliding VALUES (1,'Case'),(2,'case')");
    const collision = await transfer({ ...config, content: 'all', tables: ['portable_plain', 'portable_colliding'],
      collationMappings: [{ charset: 'utf8mb4', sourceCollation: 'utf8mb4_bin', targetCollation: chosenCollation }] });
    expect(collision.result).toMatchObject({ status: 'incomplete', message: expect.stringContaining('已回滚') });
    expect((await target.query('SELECT id FROM portable_plain'))[0]).toEqual([]);
    expect((await target.query('SELECT id FROM portable_colliding'))[0]).toEqual([]);

    // 创建视图时同时映射表默认规则、连接规则和正文 COLLATE，并核对异名外部依赖。
    const archive = process.env.DBARK_TRANSFER_SOURCE_DEPENDENCY_DATABASE;
    expect(archive).toBe(sourceDb + '_archive');
    const viewBase = ' (id INT PRIMARY KEY, caption VARCHAR(24) NOT NULL)' + encoding;
    await source.query('CREATE TABLE portable_view_base' + viewBase + originalCollation);
    await source.query('CREATE TABLE ??.lookup' + viewBase + originalCollation, [archive]);
    await target.query('CREATE TABLE portable_lookup_copy' + viewBase + chosenCollation);
    await source.query("INSERT INTO portable_view_base VALUES (1,'可见'),(2,'')");
    await source.query("INSERT INTO ??.lookup VALUES (1,'来源')", [archive]);
    await target.query("INSERT INTO portable_lookup_copy VALUES (1,'目标')");
    await source.query('SET NAMES utf8mb4 COLLATE ' + originalCollation);
    await source.query('CREATE SQL SECURITY INVOKER VIEW portable_view_one AS SELECT v.id,v.caption FROM portable_view_base v ' +
      "WHERE v.caption COLLATE " + originalCollation + " <> ''");
    await source.query('CREATE VIEW portable_view_two AS SELECT q.id,q.caption, lookup.caption AS label FROM portable_view_one q ' +
      'JOIN ??.lookup ON q.id=lookup.id', [archive]);
    const views: MysqlDataTransferConfiguration = { ...config, content: 'all', tables: ['portable_view_base'],
      views: ['portable_view_two', 'portable_view_one'], tableNames: [
        { source: 'portable_view_base', target: 'portable_view_base_copy' }, { source: 'portable_view_one', target: 'portable_view_one_copy' },
        { source: 'portable_view_two', target: 'portable_view_two_copy' },
      ], collationMappings: explicit.collationMappings };
    expect((await transfer(views, false)).preview.viewDependencies).toEqual([{ source: { database: archive, table: 'lookup' } }]);
    const copiedViews = await transfer({ ...views, viewMappings: [
      { source: { database: archive!, table: 'lookup' }, target: { database: targetDb, table: 'portable_lookup_copy' } },
    ] });
    expect(copiedViews.result?.status, copiedViews.result?.message).toBe('completed');
    expect(copiedViews.result?.tables.map(table => table.name)).toEqual(['portable_view_base_copy', 'portable_view_one_copy', 'portable_view_two_copy']);
    expect((await target.query('SELECT * FROM portable_view_two_copy'))[0]).toEqual([{ id: 1, caption: '可见', label: '目标' }]);
    const [[createdView]] = await target.query<RowDataPacket[]>(
      "SELECT COLLATION_CONNECTION AS collation,SECURITY_TYPE AS security,VIEW_DEFINITION AS body FROM information_schema.VIEWS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_view_one_copy'");
    expect(createdView).toMatchObject({ collation: chosenCollation, security: 'INVOKER' });
    expect(createdView.body).toContain(chosenCollation);

    // 原地同步的已有输出须保持顺序与类型，目标原定义者和下游视图都应保留。
    await target.query('CREATE TABLE portable_view_base' + viewBase + chosenCollation);
    await target.query("INSERT INTO portable_view_base VALUES (1,'目标数据')");
    await target.query('SET NAMES utf8mb4 COLLATE ' + chosenCollation);
    await target.query('CREATE VIEW portable_view_archive AS SELECT id FROM portable_view_base');
    await target.query('CREATE VIEW portable_view_consumer AS SELECT id FROM portable_view_archive');
    await source.query('CREATE SQL SECURITY INVOKER VIEW portable_view_sync AS SELECT id,caption FROM portable_view_base');
    const sync: MysqlDataTransferConfiguration = { ...config, content: 'syncViews', tables: [], views: ['portable_view_sync'],
      tableNames: [{ source: 'portable_view_sync', target: 'portable_view_archive' }],
      collationMappings: explicit.collationMappings };
    expect((await transfer({ ...sync, collationMappings: undefined }, false)).preview)
      .toMatchObject({ collationSelectionRequired: true, tables: [] });
    const [definer] = await target.query("SELECT DEFINER AS owner FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_view_archive'");
    expect((await transfer(sync)).result).toMatchObject({ status: 'completed', tables: [{ name: 'portable_view_archive', sourceName: 'portable_view_sync', structure: 'updated' }] });
    expect((await target.query('SELECT * FROM portable_view_archive'))[0]).toEqual([{ id: 1, caption: '目标数据' }]);
    expect((await target.query('SELECT * FROM portable_view_consumer'))[0]).toEqual([{ id: 1 }]);
    expect((await target.query("SELECT DEFINER AS owner FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_view_archive'"))[0]).toEqual(definer);
    expect((await transfer(sync, false)).preview.comparedViews).toMatchObject([{ name: 'portable_view_archive', sourceName: 'portable_view_sync', same: true }]);
    await source.query('CREATE OR REPLACE VIEW portable_view_sync AS SELECT caption FROM portable_view_base');
    expect((await transfer(sync, false)).preview.comparedViews).toMatchObject([{ name: 'portable_view_archive', blocked: expect.stringContaining('已有输出列') }]);
    expect((await target.query('SELECT * FROM portable_view_archive'))[0]).toEqual([{ id: 1, caption: '目标数据' }]);

    await source.query('ALTER DATABASE ?? DEFAULT CHARACTER SET utf8mb4 COLLATE ' + originalCollation, [sourceDb]);
    await source.query("CREATE TABLE portable_trigger_base (id INT PRIMARY KEY, label VARCHAR(60) NOT NULL, " +
      "short_code VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'Ab')" + encoding + originalCollation);
    await source.query("INSERT INTO portable_trigger_base (id,label) VALUES (1,'历史')");
    const auditFields = '(id INT AUTO_INCREMENT PRIMARY KEY, record_id INT NOT NULL, verb VARCHAR(4) NOT NULL, label VARCHAR(60))';
    await source.query('CREATE TABLE ??.portable_audit ' + auditFields + encoding + originalCollation, [archive]);
    await target.query('CREATE TABLE portable_audit_copy ' + auditFields.replace('record_id INT ', 'record_id BIGINT ') + encoding + chosenCollation);
    const savedModes = [...new Set([...sessions[0].mode.split(','), 'NO_BACKSLASH_ESCAPES'])];
    await source.query('SET SESSION sql_mode = ?', [savedModes.join(',')]);
    await source.query(`CREATE TRIGGER z_portable_prefix BEFORE INSERT ON portable_trigger_base FOR EACH ROW
      BEGIN
        IF NEW.id < 0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '拒绝负编号'; END IF;
        SET NEW.label = CONCAT('前缀\\', NEW.label COLLATE ${originalCollation});
      END`);
    await source.query("CREATE TRIGGER a_portable_suffix BEFORE INSERT ON portable_trigger_base FOR EACH ROW FOLLOWS z_portable_prefix " +
      "BEGIN SET NEW.label = CONCAT(NEW.label, '-尾'); SET NEW.short_code=CONCAT(NEW.short_code COLLATE ascii_bin,'Z'); END");
    await source.query('CREATE TRIGGER portable_after_insert AFTER INSERT ON portable_trigger_base FOR EACH ROW ' +
      "INSERT INTO ??.portable_audit (record_id,verb,label) VALUES (NEW.id,'I',NEW.label)", [archive]);
    await source.query('CREATE TRIGGER portable_after_update AFTER UPDATE ON portable_trigger_base FOR EACH ROW ' +
      "UPDATE ??.portable_audit SET verb='U',label=NEW.label WHERE record_id=OLD.id", [archive]);
    await source.query('CREATE TRIGGER portable_after_delete AFTER DELETE ON portable_trigger_base FOR EACH ROW ' +
      "BEGIN DELETE FROM ??.portable_audit WHERE record_id=OLD.id; INSERT INTO ??.portable_audit (record_id,verb,label) VALUES (OLD.id,'D',OLD.label); END",
    [archive, archive]);
    const triggerCopy: MysqlDataTransferConfiguration = { ...config, content: 'all', tables: ['portable_trigger_base'], includeTriggers: true,
      tableNames: [{ source: 'portable_trigger_base', target: 'portable_trigger_copy' }], collationMappings: explicit.collationMappings };
    expect((await transfer(triggerCopy, false)).preview.triggerDependencies)
      .toEqual([{ source: { database: archive, table: 'portable_audit' } }]);
    const triggered = { ...triggerCopy, triggerMappings: [
      { source: { database: archive!, table: 'portable_audit' }, target: { database: targetDb, table: 'portable_audit_copy' } },
    ] };
    await expect(transfer(triggered, false)).rejects.toThrow('库排序规则须映射到目标库默认值');
    await target.query('ALTER DATABASE ?? DEFAULT CHARACTER SET utf8mb4 COLLATE ' + chosenCollation, [targetDb]);
    await expect(transfer(triggered, false)).rejects.toThrow('字段、索引或约束与来源不一致');
    expect((await target.query("SHOW TABLES LIKE 'portable_trigger_copy'"))[0]).toEqual([]);
    await target.query('ALTER TABLE portable_audit_copy MODIFY record_id INT NOT NULL');
    const schemaTriggers = await transfer({ ...triggered, content: 'schema' });
    expect(schemaTriggers.result?.status, schemaTriggers.result?.message).toBe('completed');
    expect(schemaTriggers.result?.triggers?.map(trigger => trigger.status)).toEqual(Array(5).fill('verified'));
    expect((await target.query('SELECT id FROM portable_trigger_copy'))[0]).toEqual([]);
    await target.query('DROP TABLE portable_trigger_copy');
    const appliedTriggers = await transfer(triggered);
    expect(appliedTriggers.result?.status, appliedTriggers.result?.message).toBe('completed');
    expect(appliedTriggers.result?.triggers).toHaveLength(5);
    expect(appliedTriggers.result?.triggers?.every(trigger => trigger.status === 'verified')).toBe(true);
    const scoped = appliedTriggers.preview.triggerStatements?.filter(trigger => ['z_portable_prefix', 'a_portable_suffix'].includes(trigger.name));
    expect(scoped?.map(trigger => trigger.name)).toEqual(['z_portable_prefix', 'a_portable_suffix']);
    expect(scoped?.[0]).toMatchObject({ collation: chosenCollation, databaseCollation: chosenCollation });
    expect(scoped?.[0]?.sql).toContain('COLLATE ' + chosenCollation);
    expect(scoped?.[0]?.mode.split(',').sort()).toEqual(savedModes.filter(flag => dialects[1] !== 'mysql' || flag !== 'NO_AUTO_CREATE_USER').sort());
    expect((await target.query('SELECT * FROM portable_trigger_copy'))[0]).toEqual([{ id: 1, label: '历史', short_code: 'Ab' }]);
    expect((await target.query('SELECT * FROM portable_audit_copy'))[0]).toEqual([]);
    await expect(target.query("INSERT INTO portable_trigger_copy (id,label) VALUES (-1,'测试')")).rejects.toThrow('拒绝负编号');
    await target.query("INSERT INTO portable_trigger_copy (id,label) VALUES (2,'新记录')");
    expect((await target.query('SELECT short_code FROM portable_trigger_copy WHERE id=2'))[0]).toEqual([{ short_code: 'AbZ' }]);
    expect((await target.query('SELECT record_id,verb,label FROM portable_audit_copy'))[0])
      .toEqual([{ record_id: 2, verb: 'I', label: '前缀\\新记录-尾' }]);
    await target.query("UPDATE portable_trigger_copy SET label='已更新' WHERE id=2");
    expect((await target.query('SELECT record_id,verb,label FROM portable_audit_copy'))[0])
      .toEqual([{ record_id: 2, verb: 'U', label: '已更新' }]);
    await target.query('DELETE FROM portable_trigger_copy WHERE id=2');
    expect((await target.query('SELECT record_id,verb,label FROM portable_audit_copy'))[0])
      .toEqual([{ record_id: 2, verb: 'D', label: '已更新' }]);

    if (dialects[0] === 'mariadb') {
      await source.query('CREATE TABLE portable_mode_incompatible (id INT PRIMARY KEY)' + encoding + originalCollation);
      await source.query('SET SESSION sql_mode = ?', [[...savedModes, 'EMPTY_STRING_IS_NULL'].join(',')]);
      await source.query('CREATE TRIGGER portable_mode_trigger BEFORE INSERT ON portable_mode_incompatible FOR EACH ROW SET NEW.id = NEW.id');
      await expect(transfer({ ...triggerCopy, content: 'schema', tables: ['portable_mode_incompatible'], tableNames: undefined }, false))
        .rejects.toThrow('目标不能还原触发器「portable_mode_trigger」保存的 SQL 模式');
      expect((await target.query("SHOW TABLES LIKE 'portable_mode_incompatible'"))[0]).toEqual([]);
    }

    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
