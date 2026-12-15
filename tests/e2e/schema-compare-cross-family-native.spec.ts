import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareDefaultEncoding } from '../../src/shared/schemaCompare';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveStructureReport } from './structure-report-fixture';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const crossFamily = process.env.DBARK_TRANSFER_CROSS_FAMILY === '1';
const crossVersion = process.env.DBARK_TRANSFER_CROSS_VERSION === '1';
test.skip(!crossFamily && !crossVersion, '需要跨系列或跨版本的两套独占回环实例');

test('跨版本或跨系列同步字段、索引和约束，核对原数据', async ({}, info) => {
  test.setTimeout(90000);
  const user = process.env.DBARK_TRANSFER_DATABASE ?? '', dest = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const dialect = crossFamily ? process.env.DBARK_TRANSFER_SOURCE_DIALECT : process.env.DBARK_TRANSFER_DIALECT;
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      crossFamily === crossVersion || dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(user) || dest !== user + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const dialects = [dialect, crossFamily ? dialect === 'mysql' ? 'mariadb' : 'mysql' : dialect] as const;
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], user);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], dest);
    const versions = await Promise.all([source, target].map(async connection =>
      (await connection.query<(RowDataPacket & { version: string })[]>('SELECT VERSION() AS version'))[0][0].version));
    for (const [index, version] of versions.entries())
      expect(version).toMatch(dialects[index] === 'mysql' ? /^8\.(?:0|4)\./ : /^(?:5\.5\.5-)?(?:10\.11|11\.4)\..*MariaDB/);
    if (crossVersion) expect(new Set(versions.map(version => version.replace(/^5\.5\.5-/, '').split('.').slice(0, 2).join('.'))).size).toBe(2);
    console.log('实库版本', versions.join(' → '));
    const setup = async (connection: typeof source, role: 'source' | 'target') => {
      const isSource = role === 'source';
      const mariaTarget = !isSource && dialects[1] === 'mariadb';
      const existing = 'code ' + (mariaTarget ? 'INT(4)' : 'INT') + ' NOT NULL COMMENT ?, ' +
        'threshold DECIMAL(24,4) NOT NULL DEFAULT ' + (isSource ? '9007199254740993.1250' : '1.2500') + ' COMMENT ?, ' +
        'marker VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT ?, ' +
        'required_code INT NOT NULL' + (isSource ? '' : ' DEFAULT 17') + ', ' +
        'kept_required INT ' + (isSource ? 'NOT NULL DEFAULT 31' : 'DEFAULT NULL') + ', ' +
        'kept_optional INT ' + (isSource ? 'DEFAULT NULL' : 'NOT NULL DEFAULT 19') + ', ';
      const fields = existing + (isSource ? 'label VARCHAR(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT ?, ' +
        'metric DECIMAL(24,4) DEFAULT 9007199254740993.2500, payload JSON, ' +
        'KEY ix_label (label(8)) COMMENT ?, UNIQUE KEY uq_code (code)' : 'keep_bytes VARBINARY(4) NOT NULL');
      await connection.query('CREATE TABLE portable_catalogue (id INT PRIMARY KEY, ' + fields + ') ENGINE=InnoDB ' +
        (isSource ? 'DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin' : 'DEFAULT CHARSET=latin1 COLLATE=latin1_bin') + ' COMMENT=?',
      isSource ? ['业务\\键', '阈值\\备注', null, '仓库\\甲', '标签\\索引', '新版\\备注'] : ['原键', '原阈值', '保留过往\\记录', '旧版']);
    };
    await setup(source, 'source');
    await setup(target, 'target');
    await target.query("INSERT INTO portable_catalogue (id,code,kept_required,keep_bytes) VALUES (1,42,7,X'00FF'),(2,42,8,X'BEEF')");
    await source.query('CREATE TABLE portable_child (id INT PRIMARY KEY, related_id INT NOT NULL) ENGINE=InnoDB');
    await target.query('CREATE TABLE portable_parent (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('CREATE TABLE portable_child (id INT PRIMARY KEY, related_id INT DEFAULT NULL, ' +
      'CONSTRAINT fk_portable_related FOREIGN KEY (related_id) REFERENCES portable_parent (id) ON DELETE SET NULL) ENGINE=InnoDB');
    const capacityHead = 'CREATE TABLE portable_capacity (id INT PRIMARY KEY, ';
    const capacityTail = ', KEY ix_wider (wider)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    await source.query(capacityHead + 'label VARCHAR(4), payload VARBINARY(2), signed_count SMALLINT, amount DECIMAL(24,2), ' +
      'capacity INT UNSIGNED, wider VARCHAR(48), from_decimal BIGINT UNSIGNED, to_decimal DECIMAL(22,2), ' +
      "state ENUM('live','draft','新品'), flags SET('write','read','review'), KEY ix_label (label(3)) COMMENT ?" + capacityTail, ['前缀\\备注']);
    await target.query(capacityHead + 'label VARCHAR(12), payload VARBINARY(6), signed_count INT, amount DECIMAL(32,8), ' +
      'capacity SMALLINT UNSIGNED, wider VARCHAR(16), from_decimal DECIMAL(24,4), to_decimal BIGINT UNSIGNED, ' +
      "state ENUM('draft','live','retired'), flags SET('read','write','legacy'), KEY ix_label (label(6))" + capacityTail);
    const decimalMaximum = dialects[1] === 'mysql' ? '9223372036854775807' : '18446744073709551615';
    await target.query("INSERT INTO portable_capacity VALUES (1,'甲🚢  ',X'00FF',-32768,12345678901234567890.12000000,65535,'保留'," +
      decimalMaximum + ".0000,18446744073709551615,'draft','read,write'), (2,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)");
    const [nameSettings] = await target.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS nameMode');
    const aliases = Number(nameSettings[0].nameMode) === 2;
    const dropTable = aliases ? 'Portable_Drop' : 'portable_drop';
    const dropHead = 'CREATE TABLE `' + dropTable + '` (id INT PRIMARY KEY AUTO_INCREMENT, ';
    await source.query(dropHead + 'payload VARBINARY(8), bonus INT NOT NULL DEFAULT 7, source_only POINT, ' +
      'KEY ix_changed (payload, id), KEY ix_keep (payload)) ENGINE=InnoDB');
    await target.query(dropHead + 'legacy INT NOT NULL, payload VARBINARY(8), UNIQUE KEY uq_legacy (legacy), ' +
      'KEY ix_changed (legacy, payload), KEY ix_keep (payload), KEY ix_obsolete (payload(1)), ' +
      'CONSTRAINT ck_legacy CHECK (legacy >= 0)) ENGINE=InnoDB AUTO_INCREMENT=100');
    await target.query("SET SESSION sql_mode = CONCAT_WS(',', @@SESSION.sql_mode, 'NO_AUTO_VALUE_ON_ZERO')");
    await target.query("INSERT INTO ?? VALUES (0,10,X'00FF'),(5,11,NULL)", [dropTable]);
    const referencing = '`' + user + '`.`portable_drop_ref`';
    const dropParent = { db: aliases ? dest.toUpperCase() : dest, table: aliases ? dropTable.toUpperCase() : dropTable };
    await target.query('CREATE TABLE ' + referencing + ' (id INT PRIMARY KEY, legacy INT NOT NULL, ' +
      'CONSTRAINT fk_portable_legacy FOREIGN KEY (legacy) REFERENCES ??.?? (legacy)) ENGINE=InnoDB', [dropParent.db, dropParent.table]);
    await target.query('INSERT INTO ' + referencing + ' VALUES (1,10)');
    expect((await target.query('SELECT REFERENCED_TABLE_SCHEMA AS db, REFERENCED_TABLE_NAME AS `table` FROM information_schema.KEY_COLUMN_USAGE ' +
      "WHERE TABLE_SCHEMA=? AND TABLE_NAME='portable_drop_ref' AND CONSTRAINT_NAME='fk_portable_legacy'", [user]))[0]).toEqual([dropParent]);
    await source.query('CREATE TABLE portable_order (qty INT DEFAULT 17, missing INT, label VARCHAR(16), bonus INT NOT NULL DEFAULT 9, ' +
      'id INT PRIMARY KEY AUTO_INCREMENT, payload VARBINARY(8), KEY ix_qty (qty, label)) ENGINE=InnoDB');
    const idType = dialects[1] === 'mariadb' ? 'INT(11)' : 'INT';
    const qtyType = dialects[1] === 'mariadb' ? 'INT(5)' : 'INT';
    await target.query('CREATE TABLE portable_order (id ' + idType + ' PRIMARY KEY AUTO_INCREMENT, label VARCHAR(16), qty ' + qtyType +
      ' DEFAULT 7, extra INT, payload VARBINARY(8), KEY ix_qty (qty, label)) ENGINE=InnoDB AUTO_INCREMENT=500');
    await target.query("INSERT INTO portable_order (id,label,qty,extra,payload) VALUES (0,'仓库🚢',2,99,X'00FF'),(5,NULL,NULL,NULL,X'')");
    const nextCollation = dialect === 'mysql' ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_unicode_ci';
    if (crossVersion) {
      for (const connection of [source, target]) await connection.query('CREATE TABLE portable_parent_key (id INT PRIMARY KEY) ENGINE=InnoDB');
      await source.query('CREATE TABLE portable_version (id INT PRIMARY KEY, parent_id INT, code VARCHAR(32), ' +
        'KEY ix_parent (parent_id), CONSTRAINT fk_portable_version FOREIGN KEY (parent_id) REFERENCES portable_parent_key (id), ' +
        'CONSTRAINT ck_portable_version CHECK (id >= 0)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=' + nextCollation);
      await target.query('CREATE TABLE portable_version (id INT PRIMARY KEY, parent_id INT, code VARCHAR(32), ' +
        'KEY ix_parent (parent_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin');
      await target.query("INSERT INTO portable_version VALUES (7,3,'保留🚢  ')");
    }
    const profile = (index: number, database: string): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name: '结构比较 ' + versions[index], group: '', color: '#123456',
      host: '127.0.0.1', port: ports[index], database, user, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const profile of profiles) result.push((await window.dbark.invoke('connections.save', profile)).id);
      return result;
    }, [profile(0, user), profile(1, dest)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [i, side] of [text.source, text.target].entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[i]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(i ? dest : user);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('portable_catalogue');
    }
    const compare = comparison.getByRole('button', { name: text.start, exact: true });
    const choice = (category: keyof typeof text.categories, name: string) =>
      comparison.getByRole('checkbox', { name: '选择 ' + text.categories[category] + ' ' + name, exact: true });
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const preview = async (table = 'portable_catalogue') => {
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      await comparison.getByLabel(text.syncTarget, { exact: true }).fill(dest + '.' + table);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const tableInfo = async () => (await target!.query('SELECT TABLE_COLLATION AS collation, TABLE_COMMENT AS comment FROM information_schema.TABLES ' +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_catalogue'"))[0];
    const before = (await target.query('SHOW CREATE TABLE portable_catalogue'))[0];
    await compare.click();
    const report = await saveStructureReport(comparison, info);
    expect(report).toMatchObject({ engine: 'mysql-family', scope: 'table',
      source: { version: versions[0], database: user, table: 'portable_catalogue' },
      target: { version: versions[1], database: dest, table: 'portable_catalogue' } });
    expect(report.differences).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'threshold', status: 'changed', source: { definition: expect.stringContaining('9007199254740993.1250'), ordinal: expect.any(Number) },
        target: { definition: expect.stringContaining('1.2500'), ordinal: expect.any(Number) } }),
      expect.objectContaining({ name: 'keep_bytes', status: 'removed' }),
    ]));
    expect(report.coverage?.same).toBeGreaterThan(0);
    expect((await target.query('SHOW CREATE TABLE portable_catalogue'))[0]).toEqual(before);
    await choice('columns', 'threshold').check();
    await choice('columns', 'metric').check();
    await choice('indexes', 'uq_code').check();
    const rejectedSql = await preview();
    expect(rejectedSql).toContain('ADD UNIQUE KEY `uq_code` (`code`)');
    await apply.click();
    await expect(comparison.getByText('目标数据有重复的键值，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect((await target.query('SHOW CREATE TABLE portable_catalogue'))[0]).toEqual(before);

    const selectAdditions = async () => {
      await compare.click();
      for (const name of ['code', 'threshold', 'marker', 'required_code', 'kept_required', 'kept_optional']) await choice('columns', name).check();
      await choice('columns', 'label').check();
      await choice('columns', 'metric').check();
      await choice('indexes', 'ix_label').check();
      await choice('tableOptions', 'COMMENT').check();
      return preview();
    };
    const sql = await selectAdditions();
    expect(sql.match(/ALTER TABLE/g)).toHaveLength(1);
    expect(sql).toContain('ADD COLUMN `label` VARCHAR(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL');
    expect(sql).toContain('ADD COLUMN `metric` DECIMAL(24,4) NULL DEFAULT 9007199254740993.2500');
    expect(sql).toContain('ADD KEY `ix_label` (`label`(8))');
    expect(sql).toContain('ALTER COLUMN `marker` SET DEFAULT NULL');
    expect(sql).toContain('ALTER COLUMN `required_code` DROP DEFAULT');
    expect(sql).toMatch(/MODIFY COLUMN `kept_required` int(?:\(11\))? NOT NULL DEFAULT 31/i);
    expect(sql).toMatch(/MODIFY COLUMN `kept_optional` int(?:\(11\))? NULL DEFAULT NULL/i);
    await target.query("ALTER TABLE portable_catalogue COMMENT='预览后更新'");
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('已变化');
    expect(await tableInfo()).toEqual([{ collation: 'latin1_bin', comment: '预览后更新' }]);
    expect((await target.query('SHOW CREATE TABLE portable_catalogue'))[0]).not.toEqual(before);

    expect(await selectAdditions()).toEqual(sql);
    const beforeNullCheck = (await target.query('SHOW CREATE TABLE portable_catalogue'))[0];
    await target.query('UPDATE portable_catalogue SET kept_required=NULL WHERE id=2');
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('目标字段「kept_required」存在 NULL');
    expect((await target.query('SHOW CREATE TABLE portable_catalogue'))[0]).toEqual(beforeNullCheck);
    expect((await target.query('SELECT kept_required AS value FROM portable_catalogue WHERE id=2'))[0]).toEqual([{ value: null }]);
    await target.query('UPDATE portable_catalogue SET kept_required=8 WHERE id=2');

    expect(await selectAdditions()).toEqual(sql);
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(10), { exact: true })).toBeVisible();
    expect(await tableInfo()).toEqual([{ collation: 'latin1_bin', comment: '新版\\备注' }]);
    expect((await target.query('SELECT id,label,CAST(metric AS CHAR) AS metric,code,HEX(keep_bytes) AS hex, ' +
      'CAST(threshold AS CHAR) AS threshold,marker,required_code,kept_required,kept_optional FROM portable_catalogue ORDER BY id'))[0]).toEqual([
      { id: 1, label: '仓库\\甲', metric: '9007199254740993.2500', code: 42, hex: '00FF', threshold: '1.2500', marker: '保留过往\\记录', required_code: 17, kept_required: 7, kept_optional: 19 },
      { id: 2, label: '仓库\\甲', metric: '9007199254740993.2500', code: 42, hex: 'BEEF', threshold: '1.2500', marker: '保留过往\\记录', required_code: 17, kept_required: 8, kept_optional: 19 },
    ]);
    await expect(target.query("INSERT INTO portable_catalogue (id,code,keep_bytes) VALUES (3,1,X'01')"))
      .rejects.toMatchObject({ code: 'ER_NO_DEFAULT_FOR_FIELD' });
    await target.query("INSERT INTO portable_catalogue (id,code,required_code,keep_bytes) VALUES (3,1,8,X'01')");
    expect((await target.query('SELECT CAST(threshold AS CHAR) AS threshold,marker,kept_required,kept_optional FROM portable_catalogue WHERE id=3'))[0])
      .toEqual([{ threshold: '9007199254740993.1250', marker: null, kept_required: 31, kept_optional: null }]);
    await expect(target.query('UPDATE portable_catalogue SET kept_required=NULL WHERE id=3')).rejects.toMatchObject({ code: 'ER_BAD_NULL_ERROR' });
    expect((await target.query('SELECT COLUMN_TYPE AS type, COLUMN_COMMENT AS comment FROM information_schema.COLUMNS ' +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_catalogue' AND COLUMN_NAME IN ('code','threshold') ORDER BY ORDINAL_POSITION"))[0])
      .toEqual([{ type: dialects[1] === 'mariadb' ? 'int(4)' : 'int', comment: '业务\\键' },
        { type: 'decimal(24,4)', comment: '阈值\\备注' }]);
    expect((await target.query("SELECT INDEX_NAME AS name,SUB_PART AS prefix,INDEX_COMMENT AS comment FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_catalogue' ORDER BY INDEX_NAME"))[0])
      .toEqual([{ name: 'ix_label', prefix: 8, comment: '标签\\索引' }, { name: 'PRIMARY', prefix: null, comment: '' }]);

    for (const side of [text.source, text.target]) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('portable_child');
    await compare.click();
    await choice('columns', 'related_id').check();
    await comparison.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(comparison.getByText(/目标外键「fk_portable_related」使用 SET NULL/)).toBeVisible();
    await expect(apply).toHaveCount(0);

    for (const side of [text.source, text.target]) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('portable_capacity');
    const prepareCapacity = async (withIndex: boolean) => {
      await compare.click();
      for (const name of ['label', 'payload', 'signed_count', 'amount', 'capacity', 'wider', 'from_decimal', 'to_decimal', 'state', 'flags'])
        await choice('columns', name).check();
      if (withIndex) await choice('indexes', 'ix_label').check();
      return preview('portable_capacity');
    };
    const capacityDefinition = (await target.query('SHOW CREATE TABLE portable_capacity'))[0];
    await prepareCapacity(false);
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('无法核对索引「ix_label」中的字段键长度');
    expect((await target.query('SHOW CREATE TABLE portable_capacity'))[0]).toEqual(capacityDefinition);
    for (const change of [
      { column: 'label', value: "'甲🚢   '", original: "'甲🚢  '", message: '存在无法无损存入新类型的值' },
      { column: 'amount', value: '12345678901234567890.12000100', original: '12345678901234567890.12000000', message: '存在无法无损存入新类型的值' },
      { column: 'state', value: "'retired'", original: "'draft'", message: '仍有将移除的候选值' },
      { column: 'flags', value: "'legacy'", original: "'read,write'", message: '仍有将移除的候选值' },
    ]) {
      await prepareCapacity(true);
      await target.query('UPDATE portable_capacity SET ' + change.column + '=' + change.value + ' WHERE id=1');
      const rowBefore = (await target.query('SELECT * FROM portable_capacity WHERE id=1'))[0];
      await apply.click();
      await expect(comparison.getByRole('alert')).toContainText('目标字段「' + change.column + '」' + change.message);
      expect((await target.query('SHOW CREATE TABLE portable_capacity'))[0]).toEqual(capacityDefinition);
      expect((await target.query('SELECT * FROM portable_capacity WHERE id=1'))[0]).toEqual(rowBefore);
      await target.query('UPDATE portable_capacity SET ' + change.column + '=' + change.original + ' WHERE id=1');
    }
    const capacitySql = await prepareCapacity(true);
    expect(capacitySql).toContain('DROP INDEX `ix_label`,\n  ADD KEY `ix_label` (`label`(3))');
    expect(capacitySql).toContain('ALGORITHM=COPY,\n  LOCK=SHARED;');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(11), { exact: true })).toBeVisible();
    expect((await target.query('SELECT id,HEX(label) AS label,HEX(payload) AS payload,signed_count,CAST(amount AS CHAR) AS amount,capacity,wider,' +
      'CAST(from_decimal AS CHAR) AS from_decimal,CAST(to_decimal AS CHAR) AS to_decimal,state,state+0 AS ordinal,flags ' +
      'FROM portable_capacity ORDER BY id'))[0]).toEqual([
      { id: 1, label: 'E794B2F09F9AA22020', payload: '00FF', signed_count: -32768, amount: '12345678901234567890.12', capacity: 65535,
        wider: '保留', from_decimal: decimalMaximum, to_decimal: '18446744073709551615.00', state: 'draft', ordinal: 2, flags: 'write,read' },
      { id: 2, label: null, payload: null, signed_count: null, amount: null, capacity: null, wider: null, from_decimal: null, to_decimal: null,
        state: null, ordinal: null, flags: null },
    ]);
    await target.query("INSERT INTO portable_capacity (id,capacity,wider) VALUES (3,200000,REPEAT('甲',40))");
    expect((await target.query('SELECT capacity,CHAR_LENGTH(wider) AS width FROM portable_capacity WHERE id=3'))[0]).toEqual([{ capacity: 200000, width: 40 }]);
    expect((await target.query("SELECT INDEX_NAME AS name,SUB_PART AS prefix,INDEX_COMMENT AS comment FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_capacity' ORDER BY INDEX_NAME"))[0])
      .toEqual([{ name: 'ix_label', prefix: 3, comment: '前缀\\备注' }, { name: 'ix_wider', prefix: null, comment: '' },
        { name: 'PRIMARY', prefix: null, comment: '' }]);

    for (const side of [text.source, text.target]) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(dropTable);
    await compare.click();
    await choice('indexes', 'ix_obsolete').check();
    expect(await preview(dropTable)).toContain('DROP INDEX `ix_obsolete`');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();

    const supportedDefinition = (await target.query('SHOW CREATE TABLE ??', [dropTable]))[0];
    await compare.click();
    await choice('indexes', 'uq_legacy').check();
    await choice('indexes', 'ix_changed').check();
    expect(await preview(dropTable)).toContain('DROP INDEX `uq_legacy`');
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('入向外键「fk_portable_legacy」将失去完整父键索引');
    expect((await target.query('SHOW CREATE TABLE ??', [dropTable]))[0]).toEqual(supportedDefinition);

    await compare.click();
    await choice('columns', 'legacy').check();
    await comparison.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(comparison.getByText(/字段仍被索引「ix_changed」/).first()).toBeVisible();
    await expect(comparison.getByText(/字段仍用于检查约束「ck_legacy」/).first()).toBeVisible();
    await expect(apply).toHaveCount(0);
    const dropDefinition = (await target.query('SHOW CREATE TABLE ??', [dropTable]))[0];
    const dropRows = (await target.query('SELECT * FROM ?? ORDER BY id', [dropTable]))[0];
    const prepareDrop = async () => {
      await compare.click();
      for (const name of ['legacy', 'bonus']) await choice('columns', name).check();
      for (const name of ['uq_legacy', 'ix_changed']) await choice('indexes', name).check();
      await choice('checks', 'ck_legacy').check();
      const sql = await preview(dropTable);
      await expect(comparison.getByText(text.syncDropColumnRisk, { exact: true })).toBeVisible();
      expect(sql.match(/ALTER TABLE/g)).toHaveLength(1);
      expect(sql).toContain('DROP COLUMN `legacy`');
      expect(sql).toContain('DROP INDEX `ix_changed`,\n  ADD KEY `ix_changed` (`payload`, `id`)');
    };
    await prepareDrop();
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('字段仍被入向外键「fk_portable_legacy」引用');
    expect((await target.query('SHOW CREATE TABLE ??', [dropTable]))[0]).toEqual(dropDefinition);
    expect((await target.query('SELECT * FROM ?? ORDER BY id', [dropTable]))[0]).toEqual(dropRows);
    expect((await target.query('SELECT id,legacy FROM ' + referencing))[0]).toEqual([{ id: 1, legacy: 10 }]);
    await target.query('ALTER TABLE ' + referencing + ' DROP FOREIGN KEY fk_portable_legacy');
    await prepareDrop();
    await target.query('CREATE TRIGGER portable_drop_guard BEFORE INSERT ON ?? FOR EACH ROW SET NEW.legacy = 8', [dropTable]);
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('目标表含触发器');
    expect((await target.query('SHOW CREATE TABLE ??', [dropTable]))[0]).toEqual(dropDefinition);
    expect((await target.query('SELECT * FROM ?? ORDER BY id', [dropTable]))[0]).toEqual(dropRows);
    await target.query('DROP TRIGGER portable_drop_guard');
    await prepareDrop();
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(5), { exact: true })).toBeVisible();
    expect((await target.query('SELECT id, HEX(payload) AS payload, bonus FROM ?? ORDER BY id', [dropTable]))[0])
      .toEqual([{ id: 0, payload: '00FF', bonus: 7 }, { id: 5, payload: null, bonus: 7 }]);
    expect((await target.query("SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() " +
      'AND BINARY TABLE_NAME = BINARY ? ORDER BY ORDINAL_POSITION', [dropTable]))[0]).toEqual([{ name: 'id' }, { name: 'payload' }, { name: 'bonus' }]);
    expect((await target.query("SELECT INDEX_NAME AS name,COLUMN_NAME AS columnName FROM information_schema.STATISTICS " +
      'WHERE TABLE_SCHEMA=DATABASE() AND BINARY TABLE_NAME = BINARY ? ORDER BY INDEX_NAME,SEQ_IN_INDEX', [dropTable]))[0]).toEqual([
      { name: 'ix_changed', columnName: 'payload' }, { name: 'ix_changed', columnName: 'id' },
      { name: 'ix_keep', columnName: 'payload' }, { name: 'PRIMARY', columnName: 'id' },
    ]);
    await target.query("INSERT INTO ?? (payload) VALUES (X'9A')", [dropTable]);
    expect((await target.query("SELECT id FROM ?? WHERE payload=X'9A'", [dropTable]))[0]).toEqual([{ id: 100 }]);

    for (const side of [text.source, text.target]) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('portable_order');
    const namesInOrder = async () => (await target!.query<RowDataPacket[]>("SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='portable_order' ORDER BY ORDINAL_POSITION"))[0].map(row => row.name);
    const beforeMove = await namesInOrder();
    const previewIdMove = async () => {
      await compare.click();
      await choice('columns', 'id').check();
      const sql = await preview('portable_order');
      expect(sql).toMatch(new RegExp('MODIFY COLUMN `id` ' + idType.replace(/[()]/g, '\\$&') + ' NOT NULL AUTO_INCREMENT AFTER `label`', 'i'));
      expect(sql).toContain('ALGORITHM=COPY,\n  LOCK=SHARED;');
    };
    await previewIdMove();
    await target.query("ALTER TABLE portable_order MODIFY COLUMN payload VARBINARY(8) COMMENT '预览后修改'");
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('已变化');
    expect(await namesInOrder()).toEqual(beforeMove);
    await previewIdMove();
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
    expect(await namesInOrder()).toEqual(['label', 'id', 'qty', 'extra', 'payload']);

    await compare.click();
    await choice('columns', 'qty').check();
    await choice('columns', 'bonus').check();
    const orderSql = await preview('portable_order');
    expect(orderSql).toMatch(new RegExp('MODIFY COLUMN `qty` ' + qtyType.replace(/[()]/g, '\\$&') + ' DEFAULT 17 FIRST', 'i'));
    expect(orderSql).toContain('ADD COLUMN `bonus` INT NOT NULL DEFAULT 9 AFTER `label`');
    await comparison.getByText(text.columnOrder, { exact: true }).click();
    await expect(comparison.getByText('"qty" → "label" → "bonus" → "id" → "extra" → "payload"', { exact: true })).toBeVisible();
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(2), { exact: true })).toBeVisible();
    expect(await namesInOrder()).toEqual(['qty', 'label', 'bonus', 'id', 'extra', 'payload']);
    expect((await target.query('SELECT id,qty,label,bonus,extra,HEX(payload) AS payload FROM portable_order ORDER BY id'))[0]).toEqual([
      { id: 0, qty: 2, label: '仓库🚢', bonus: 9, extra: 99, payload: '00FF' },
      { id: 5, qty: null, label: null, bonus: 9, extra: null, payload: '' },
    ]);
    expect((await target.query("SELECT COLUMN_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() " +
      "AND TABLE_NAME='portable_order' AND INDEX_NAME='ix_qty' ORDER BY SEQ_IN_INDEX"))[0]).toEqual([{ name: 'qty' }, { name: 'label' }]);
    await target.query("INSERT INTO portable_order (label) VALUES ('新增')");
    expect((await target.query("SELECT id,qty,bonus FROM portable_order WHERE label='新增'"))[0]).toEqual([{ id: 500, qty: 17, bonus: 9 }]);

    if (crossVersion) {
      for (const side of [text.source, text.target]) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('portable_version');
      const prepareVersion = async () => {
        await compare.click();
        await choice('tableOptions', schemaCompareDefaultEncoding).check();
        await choice('columns', 'code').check();
        await choice('checks', 'ck_portable_version').check();
        await choice('foreignKeys', 'fk_portable_version').check();
        const sql = await preview('portable_version');
        expect(sql).toContain('COLLATE = ' + nextCollation);
        expect(sql).toContain('COLLATE ' + nextCollation);
        expect(sql).toContain('REFERENCES `' + dest + '`.`portable_parent_key`');
        expect(sql).toContain('ADD CONSTRAINT `ck_portable_version` CHECK');
      };
      await prepareVersion();
      const original = (await target.query('SHOW CREATE TABLE portable_version'))[0];
      await apply.click();
      await expect(comparison.getByText('目标数据未通过外键检查，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
      expect((await target.query('SHOW CREATE TABLE portable_version'))[0]).toEqual(original);
      await target.query('INSERT INTO portable_parent_key VALUES (3)');
      await prepareVersion();
      await apply.click();
      await expect(comparison.getByText(text.syncSuccess(4), { exact: true })).toBeVisible();
      expect((await target.query('SELECT id,parent_id,code FROM portable_version'))[0]).toEqual([{ id: 7, parent_id: 3, code: '保留🚢  ' }]);
      expect((await target.query("SELECT COLLATION_NAME AS collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() " +
        "AND TABLE_NAME='portable_version' AND COLUMN_NAME='code'"))[0]).toEqual([{ collation: nextCollation }]);
      await expect(target.query('INSERT INTO portable_version (id,parent_id) VALUES (8,4)')).rejects.toHaveProperty('errno', 1452);
      await expect(target.query('INSERT INTO portable_version (id,parent_id) VALUES (-1,3)')).rejects.toHaveProperty('errno', dialect === 'mysql' ? 3819 : 4025);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
