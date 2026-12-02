import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { schemaCompareDefaultEncoding, schemaCompareRowFormat } from '../../src/shared/schemaCompare';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const crossFamily = process.env.DBARK_TRANSFER_CROSS_FAMILY === '1';
const crossVersion = process.env.DBARK_TRANSFER_CROSS_VERSION === '1';
const portableDefinitions = crossFamily || crossVersion;
const dialect = crossFamily ? process.env.DBARK_TRANSFER_SOURCE_DIALECT : process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('同步实际 InnoDB 行格式和压缩块，按最终索引及行容量校验目标', async ({}, info) => {
  test.setTimeout(115000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const destination = portableDefinitions ? process.env.DBARK_TRANSFER_FK_TARGET_DATABASE : database;
  const compressionPreflight = process.env.DBARK_SCHEMA_COMPRESSION_PREFLIGHT;
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      crossFamily && crossVersion || portableDefinitions && destination !== database + '_copy' ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  if (compressionPreflight && (!crossFamily || !['catalog-permission', 'mariadb-read-only'].includes(compressionPreflight) ||
      compressionPreflight === 'mariadb-read-only' && dialect !== 'mysql')) throw Error('压缩预检用例需要对应的独占目标实例');
  const databases = [database, destination!];
  const dialects = [dialect, crossFamily ? dialect === 'mysql' ? 'mariadb' : 'mysql' : dialect] as const;
  const connect = (index: number) => mysql.createConnection({ host: '127.0.0.1', port: ports[index], user: database,
    database: databases[index], password, charset: 'utf8mb4_bin' });
  const source = await connect(0);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(1);
    if (portableDefinitions) {
      const versions = await Promise.all([source, target].map(async connection =>
        (await connection.query<(RowDataPacket & { version: string })[]>('SELECT VERSION() AS version'))[0][0].version));
      for (const [index, version] of versions.entries())
        expect(version).toMatch(dialects[index] === 'mysql' ? /^8\.(?:0|4)\./ : /^(?:5\.5\.5-)?(?:10\.11|11\.4)\..*MariaDB/);
      if (crossVersion) expect(new Set(versions.map(version => version.replace(/^5\.5\.5-/, '').split('.').slice(0, 2).join('.'))).size).toBe(2);
      console.log('实库版本', versions.join(' → '), compressionPreflight ?? '');
    }
    if (dialects[1] === 'mysql') await target.query('SET SESSION information_schema_stats_expiry = 0');
    await target.query("SET SESSION sql_mode = CONCAT_WS(',', @@SESSION.sql_mode, 'NO_AUTO_VALUE_ON_ZERO')");
    const shape = ' (id INT AUTO_INCREMENT PRIMARY KEY, label VARCHAR(48), payload BLOB, ' +
      'label_length INT AS (CHAR_LENGTH(label)) STORED, KEY ix_label(label), ' +
      'CONSTRAINT ck_label CHECK (CHAR_LENGTH(label) <= 48)) ENGINE=InnoDB AUTO_INCREMENT=900';
    await source.query('CREATE TABLE rf_switch' + shape + " ROW_FORMAT=COMPRESSED COMMENT='来源备注'");
    await target.query('CREATE TABLE rf_switch' + shape + " COMMENT='目标备注'");
    await target.execute('INSERT INTO rf_switch (id,label,payload) VALUES (0,?,?),(2,NULL,NULL)', ['原文🚢  ', Buffer.from('00AAFF21', 'hex')]);
    await source.query('CREATE TABLE rf_limit (id INT PRIMARY KEY, label VARCHAR(300), KEY ix_label (label(120))) ENGINE=InnoDB ROW_FORMAT=COMPACT');
    await target.query('CREATE TABLE rf_limit (id INT PRIMARY KEY, label VARCHAR(300), KEY ix_label (label)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC');
    await target.query("INSERT INTO rf_limit VALUES (1,'长索引')");
    await source.query('CREATE TABLE rf_mixed (id INT PRIMARY KEY, label VARCHAR(20) COLLATE utf8mb4_bin, tag VARCHAR(20)' +
      (portableDefinitions ? ' COLLATE utf8mb4_bin' : '') + " DEFAULT '新值') " +
      'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci ROW_FORMAT=REDUNDANT');
    await target.query('CREATE TABLE rf_mixed (id INT PRIMARY KEY, label VARCHAR(20)) ENGINE=InnoDB ROW_FORMAT=DYNAMIC');
    await target.query("INSERT INTO rf_mixed VALUES (1,'原文🚢')");
    const textFields = Array.from({ length: 12 }, (_, i) => 'part' + i);
    await source.query('CREATE TABLE rf_row_size (id INT PRIMARY KEY) ENGINE=InnoDB ROW_FORMAT=COMPACT');
    await target.query('CREATE TABLE rf_row_size (id INT PRIMARY KEY, ' +
      textFields.map(name => name + ' TEXT').join(', ') + ') ENGINE=InnoDB ROW_FORMAT=DYNAMIC');
    await target.query('INSERT INTO rf_row_size VALUES (1, ' + textFields.map(() => "REPEAT('测试',700)").join(', ') + ')');

    const profile = (index: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name, group: '', color: '#123456', host: '127.0.0.1', port: ports[index],
      database: databases[index], user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const profile of profiles) result.push((await window.dbark.invoke('connections.save', profile)).id);
      return result;
    }, [profile(0, '行格式来源'), profile(1, '行格式目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true }), sides = [text.source, text.target];
    for (const [i, side] of sides.entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[i]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(databases[i]);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
    }
    const compare = comparison.getByRole('button', { name: text.start, exact: true });
    const choose = (name: string, category = text.categories.tableOptions) =>
      comparison.getByRole('checkbox', { name: '选择 ' + category + ' ' + name, exact: true }).check();
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const select = async (name: string) => {
      for (const side of sides) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(name);
      await compare.click();
    };
    const preview = async (table: string) => {
      await choose(schemaCompareRowFormat);
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      const confirmation = comparison.getByLabel(text.syncTarget, { exact: true });
      await expect(confirmation).toBeVisible();
      await confirmation.fill(databases[1] + '.' + table);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const success = (count: number) => expect(comparison.getByText(text.syncSuccess(count), { exact: true })).toBeVisible();
    const physical = async (name: string) => (await target!.query(
      'SELECT ROW_FORMAT AS format, ZIP_PAGE_SIZE AS sizeBytes FROM information_schema.' +
      (dialects[1] === 'mysql' ? 'INNODB_TABLES' : 'INNODB_SYS_TABLES') + ' WHERE NAME=?', [databases[1] + '/' + name]))[0];
    const values = async () => (await target!.query('SELECT id,HEX(label) AS label,HEX(payload) AS payload,label_length FROM rf_switch ORDER BY id'))[0];
    const original = await values();
    await select('rf_switch');
    expect(await preview('rf_switch')).toContain('ROW_FORMAT = COMPRESSED, KEY_BLOCK_SIZE = 8');
    if (compressionPreflight) {
      const createBefore = (await target.query('SHOW CREATE TABLE rf_switch'))[0];
      await apply.click();
      const reason = compressionPreflight === 'catalog-permission' ? '无法读取目标 InnoDB 原生压缩目录，未发送 ALTER' :
        '目标 MariaDB 的压缩表只读或写入能力无法核对，未发送 ALTER';
      await expect(comparison.getByRole('alert')).toContainText(reason);
      expect((await target.query('SHOW CREATE TABLE rf_switch'))[0]).toEqual(createBefore);
      expect(await values()).toEqual(original);
      expect(pageErrors).toEqual([]);
      await confirmOwnedDesktopExit(info);
      return;
    }
    await target.query("ALTER TABLE rf_switch COMMENT='外部备注'");
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('已变化');
    expect(await physical('rf_switch')).toEqual([{ format: 'Dynamic', sizeBytes: 0 }]);
    await compare.click();
    await preview('rf_switch');
    await apply.click();
    await success(1);
    expect(await physical('rf_switch')).toEqual([{ format: 'Compressed', sizeBytes: 8192 }]);

    await source.query('ALTER TABLE rf_switch ROW_FORMAT=COMPRESSED, KEY_BLOCK_SIZE=4');
    await compare.click();
    expect(await preview('rf_switch')).toContain('ROW_FORMAT = COMPRESSED, KEY_BLOCK_SIZE = 4');
    await apply.click();
    await success(1);
    expect(await physical('rf_switch')).toEqual([{ format: 'Compressed', sizeBytes: 4096 }]);

    await source.query('ALTER TABLE rf_switch ROW_FORMAT=DEFAULT, KEY_BLOCK_SIZE=0');
    await compare.click();
    expect(await preview('rf_switch')).toContain('ROW_FORMAT = DYNAMIC, KEY_BLOCK_SIZE = 0');
    await apply.click();
    await success(1);
    expect(await physical('rf_switch')).toEqual([{ format: 'Dynamic', sizeBytes: 0 }]);
    expect(await values()).toEqual(original);
    expect((await target.query("SELECT TABLE_COMMENT AS comment, CAST(AUTO_INCREMENT AS CHAR) AS counter FROM information_schema.TABLES " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rf_switch'"))[0]).toEqual([{ comment: '外部备注', counter: '900' }]);

    await select('rf_limit');
    await preview('rf_limit');
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('索引「ix_label」超过目标行格式的键长度上限');
    expect(await physical('rf_limit')).toEqual([{ format: 'Dynamic', sizeBytes: 0 }]);
    await compare.click();
    await choose('ix_label', text.categories.indexes);
    const combined = await preview('rf_limit');
    expect(combined).toContain('DROP INDEX `ix_label`');
    expect(combined).toContain('ROW_FORMAT = COMPACT');
    await apply.click();
    await success(2);
    expect(await physical('rf_limit')).toEqual([{ format: 'Compact', sizeBytes: 0 }]);
    expect((await target.query("SELECT SUB_PART AS prefix FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rf_limit' AND INDEX_NAME='ix_label'"))[0]).toEqual([{ prefix: 120 }]);
    expect((await target.query('SELECT label FROM rf_limit'))[0]).toEqual([{ label: '长索引' }]);

    await select('rf_mixed');
    await choose(schemaCompareDefaultEncoding);
    await choose('tag', text.categories.columns);
    expect(await preview('rf_mixed')).toContain('ALGORITHM=COPY');
    await apply.click();
    await success(3);
    expect(await physical('rf_mixed')).toEqual([{ format: 'Redundant', sizeBytes: 0 }]);
    expect((await target.query('SELECT label,tag FROM rf_mixed'))[0]).toEqual([{ label: '原文🚢', tag: '新值' }]);

    await select('rf_row_size');
    await preview('rf_row_size');
    await apply.click();
    await expect(comparison.getByText('所选行格式无法容纳目标表的记录或索引，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect(await physical('rf_row_size')).toEqual([{ format: 'Dynamic', sizeBytes: 0 }]);
    expect((await target.query('SELECT id, CHAR_LENGTH(part11) AS amount FROM rf_row_size'))[0]).toEqual([{ id: 1, amount: 1400 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
