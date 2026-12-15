import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const crossFamily = process.env.DBARK_TRANSFER_CROSS_FAMILY === '1';
const dialect = crossFamily ? process.env.DBARK_TRANSFER_SOURCE_DIALECT : process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('同步字段字符集与排序规则，核对文本、索引、CHECK 和跨库外键', async ({}, info) => {
  test.setTimeout(145000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const related = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE;
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      related !== database + '_copy' || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const databases = [database, crossFamily ? related : database];
  const dialects = [dialect, crossFamily ? dialect === 'mysql' ? 'mariadb' : 'mysql' : dialect] as const;
  const childDatabase = crossFamily ? database : related;
  const connect = (index: number) => mysql.createConnection({ host: '127.0.0.1', port: ports[index],
    user: database, database: databases[index], password, charset: 'utf8mb4_bin' });
  const source = await connect(0);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(1);
    if (crossFamily) {
      const versions = await Promise.all([source, target].map(async connection =>
        (await connection.query<(RowDataPacket & { version: string })[]>('SELECT VERSION() AS version'))[0][0].version));
      for (const [index, version] of versions.entries())
        expect(version).toMatch(dialects[index] === 'mysql' ? /^8\.(?:0|4)\./ : /^(?:5\.5\.5-)?(?:10\.11|11\.4)\..*MariaDB/);
      console.log('实库版本', versions.join(' → '));
    }
    const table = (code: string, body: string, rowFormat: string) => 'CREATE TABLE collation_values (id INT PRIMARY KEY, tenant INT NOT NULL, ' +
      "code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE " + code + " DEFAULT 'p' COMMENT '原列', " +
      'body TEXT CHARACTER SET latin1 COLLATE ' + body + ', keep_text VARCHAR(20), ' +
      "folded INT AS (code = 'A') STORED, UNIQUE KEY uk_code(tenant,code), KEY ix_body(body(10)), KEY ix_folded(folded)) " +
      'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=' + code + ' ROW_FORMAT=' + rowFormat + " COMMENT='原表'";
    await source.query(table('utf8mb4_general_ci', 'latin1_swedish_ci', 'DYNAMIC'));
    await target.query(table('utf8mb4_bin', 'latin1_bin', 'COMPACT'));
    await target.execute('INSERT INTO collation_values (id,tenant,code,body,keep_text) VALUES (1,1,?,?,?),(2,1,?,?,?),(3,2,?,?,?)',
      ['a', 'café  ', '原值🚢', 'A', 'À', '大写', '文🚢 ', null, '末尾 ']);
    const plain = (name: string, collation: string, rest = '') => 'CREATE TABLE ' + name +
      ' (code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE ' + collation + ' PRIMARY KEY' + rest +
      ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    for (const [connection, collation] of [[source, 'utf8mb4_general_ci'], [target, 'utf8mb4_bin']] as const) {
      await connection.query(plain('collation_check', collation, ", CONSTRAINT ck_code CHECK (code <> 'A')"));
      await connection.query(plain('collation_parent', collation));
    }
    await target.query("INSERT INTO collation_check VALUES ('a')");
    await target.query("INSERT INTO collation_parent VALUES ('p')");
    const [nameSettings] = await target.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS nameMode');
    const aliases = Number(nameSettings[0].nameMode) === 2;
    const parent = { db: aliases ? databases[1].toUpperCase() : databases[1], table: aliases ? 'COLLATION_PARENT' : 'collation_parent' };
    await target.query('CREATE TABLE ?? . collation_child (id INT PRIMARY KEY, code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin, ' +
      'KEY(code), CONSTRAINT fk_column_collation FOREIGN KEY(code) REFERENCES ??.??(code)) ENGINE=InnoDB', [childDatabase, parent.db, parent.table]);
    await target.query("INSERT INTO ?? . collation_child VALUES (1,'p')", [childDatabase]);
    expect((await target.query('SELECT REFERENCED_TABLE_SCHEMA AS db, REFERENCED_TABLE_NAME AS `table` FROM information_schema.KEY_COLUMN_USAGE ' +
      "WHERE TABLE_SCHEMA=? AND TABLE_NAME='collation_child' AND CONSTRAINT_NAME='fk_column_collation'", [childDatabase]))[0]).toEqual([parent]);
    const charsetValues = (code: string, body: string) => 'CREATE TABLE charset_values (id INT PRIMARY KEY, ' +
      "code VARCHAR(40) COLLATE " + code + " DEFAULT 'café', body TINYTEXT COLLATE " + body + ', kept VARBINARY(8), ' +
      'KEY ix_body(body(10))) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    await source.query(charsetValues('latin1_bin', 'utf8mb4_bin'));
    await target.query(charsetValues('utf8mb4_bin', 'latin1_bin'));
    await target.execute('INSERT INTO charset_values VALUES (1,?,?,?),(2,NULL,NULL,?)', ['café  ', 'é'.repeat(128), Buffer.from('00FF20', 'hex'), Buffer.alloc(0)]);
    const charsetKey = (collation: string, prefix: string) => 'CREATE TABLE charset_key (id INT PRIMARY KEY, ' +
      'code VARCHAR(240) COLLATE ' + collation + ', KEY ix_code(code' + prefix + ')) ' +
      'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin ROW_FORMAT=COMPACT';
    await source.query(charsetKey('utf8mb4_bin', '(96)'));
    await target.query(charsetKey('latin1_bin', ''));
    await target.query("INSERT INTO charset_key VALUES (1,'déjà  ')");
    await source.query('CREATE TABLE charset_unicode (id INT PRIMARY KEY, code VARCHAR(40) COLLATE utf8mb4_bin) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin');
    await target.query('CREATE TABLE charset_unicode (id INT PRIMARY KEY, code VARCHAR(40) COLLATE utf8mb3_bin) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin');
    await target.query("INSERT INTO charset_unicode VALUES (1,'旧编码é  ')");
    const sourceOnlyCollation = dialect === 'mysql' ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_uca1400_ai_ci';
    const targetReplacement = dialects[1] === 'mariadb' ? 'utf8mb4_uca1400_nopad_ai_ci' : 'utf8mb4_0900_ai_ci';
    if (crossFamily) {
      const mapped = (collation: string) => 'CREATE TABLE collation_mapped (id INT PRIMARY KEY, ' +
        'code VARCHAR(32) COLLATE ' + collation + ', kept VARBINARY(8)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
      await source.query(mapped(sourceOnlyCollation));
      await target.query(mapped('utf8mb4_bin'));
      await target.execute('INSERT INTO collation_mapped VALUES (1,?,?)', ['原字节🚢 ', Buffer.from('00FF20', 'hex')]);
    }

    const profile = (index: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name, group: '', color: '#123456', host: '127.0.0.1', port: ports[index],
      database: databases[index], user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
      return result;
    }, [profile(0, '列排序规则来源'), profile(1, '列排序规则目标')]);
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
    const choice = (name: string) => comparison.getByRole('checkbox', { name: '选择 ' + text.categories.columns + ' ' + name, exact: true });
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const select = async (name: string) => {
      for (const side of sides) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(name);
      await compare.click();
    };
    const preview = async (tableName: string, columns: string[]) => {
      for (const column of columns) await choice(column).check();
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      const confirmation = comparison.getByLabel(text.syncTarget, { exact: true });
      await expect(confirmation).toBeVisible();
      await confirmation.fill(databases[1] + '.' + tableName);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const bytes = async () => (await target!.query(
      'SELECT id,HEX(code) AS code, HEX(body) AS body, HEX(keep_text) AS kept FROM collation_values ORDER BY id'))[0];
    const encodings = async (name: string) => (await target!.query(
      'SELECT COLUMN_NAME AS name,COLLATION_NAME AS collation FROM information_schema.COLUMNS ' +
      'WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLLATION_NAME IS NOT NULL ORDER BY ORDINAL_POSITION', [name]))[0];

    await select('collation_values');
    const sql = await preview('collation_values', ['code', 'body']);
    expect(sql.match(/ALTER TABLE/g)).toHaveLength(1);
    expect(sql).toContain('CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci');
    expect(sql).toContain('CHARACTER SET latin1 COLLATE latin1_swedish_ci');
    expect(sql).toContain('ALGORITHM=COPY');
    const initial = await bytes();
    await apply.click();
    await expect(comparison.getByText('目标数据有重复的键值，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect(await bytes()).toEqual(initial);
    expect(await encodings('collation_values')).toEqual([{ name: 'code', collation: 'utf8mb4_bin' },
      { name: 'body', collation: 'latin1_bin' }, { name: 'keep_text', collation: 'utf8mb4_bin' }]);

    await target.query("UPDATE collation_values SET code='b' WHERE id=2");
    const corrected = await bytes();
    await compare.click();
    await preview('collation_values', ['code', 'body']);
    await target.query("ALTER TABLE collation_values COMMENT='外部更新'");
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('已变化');
    await compare.click();
    await preview('collation_values', ['code', 'body']);
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(2), { exact: true })).toBeVisible();
    expect(await bytes()).toEqual(corrected);
    expect(await encodings('collation_values')).toEqual([{ name: 'code', collation: 'utf8mb4_general_ci' },
      { name: 'body', collation: 'latin1_swedish_ci' }, { name: 'keep_text', collation: 'utf8mb4_bin' }]);
    expect((await target.query('SELECT id,folded FROM collation_values ORDER BY id'))[0]).toEqual([
      { id: 1, folded: 1 }, { id: 2, folded: 0 }, { id: 3, folded: 0 },
    ]);
    expect((await target.query("SELECT TABLE_COLLATION AS collation, ROW_FORMAT AS rowFormat,TABLE_COMMENT AS comment " +
      "FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='collation_values'"))[0]).toEqual([
      { collation: 'utf8mb4_bin', rowFormat: 'Compact', comment: '外部更新' },
    ]);

    await select('collation_check');
    await preview('collation_check', ['code']);
    await apply.click();
    await expect(comparison.getByText('目标数据不满足检查约束，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect(await encodings('collation_check')).toEqual([{ name: 'code', collation: 'utf8mb4_bin' }]);
    expect((await target.query('SELECT code FROM collation_check'))[0]).toEqual([{ code: 'a' }]);

    await select('collation_parent');
    await preview('collation_parent', ['code']);
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('入向外键「fk_column_collation」受字段排序规则变更影响');
    expect(await encodings('collation_parent')).toEqual([{ name: 'code', collation: 'utf8mb4_bin' }]);
    expect((await target.query('SELECT code FROM ?? . collation_child', [childDatabase]))[0]).toEqual([{ code: 'p' }]);

    await select('charset_values');
    const conversions = await preview('charset_values', ['code', 'body']);
    expect(conversions).toContain('CHARACTER SET latin1 COLLATE latin1_bin');
    expect(conversions).toContain('CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
    // 预览后的新增值也必须在执行时的锁内被发现。
    await target.query("UPDATE charset_values SET code='🚢' WHERE id=1");
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('目标字段「code」含无法在新字符集中无损存放的值');
    expect(await encodings('charset_values')).toEqual([{ name: 'code', collation: 'utf8mb4_bin' }, { name: 'body', collation: 'latin1_bin' }]);
    expect((await target.query('SELECT HEX(code) AS code FROM charset_values WHERE id=1'))[0]).toEqual([{ code: 'F09F9AA2' }]);
    await target.query("UPDATE charset_values SET code='café  ' WHERE id=1");
    await compare.click();
    await preview('charset_values', ['code', 'body']);
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('目标字段「body」含无法在新字符集中无损存放的值');
    expect((await target.query('SELECT OCTET_LENGTH(body) AS bytes FROM charset_values WHERE id=1'))[0]).toEqual([{ bytes: 128 }]);
    await target.execute('UPDATE charset_values SET body=? WHERE id=1', ['é'.repeat(127)]);
    await compare.click();
    await preview('charset_values', ['code', 'body']);
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(2), { exact: true })).toBeVisible();
    await target.query('INSERT INTO charset_values(id) VALUES (3)');
    expect(await encodings('charset_values')).toEqual([{ name: 'code', collation: 'latin1_bin' }, { name: 'body', collation: 'utf8mb4_bin' }]);
    expect((await target.query('SELECT id,HEX(code) AS code,HEX(body) AS body,HEX(kept) AS kept FROM charset_values ORDER BY id'))[0]).toEqual([
      { id: 1, code: '636166E92020', body: 'C3A9'.repeat(127), kept: '00FF20' },
      { id: 2, code: null, body: null, kept: '' },
      { id: 3, code: '636166E9', body: null, kept: null },
    ]);

    await select('charset_key');
    await preview('charset_key', ['code']);
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('索引「ix_code」超过目标键长度上限');
    expect(await encodings('charset_key')).toEqual([{ name: 'code', collation: 'latin1_bin' }]);
    await compare.click();
    await comparison.getByRole('checkbox', { name: '选择 ' + text.categories.indexes + ' ix_code', exact: true }).check();
    const withIndex = await preview('charset_key', ['code']);
    expect(withIndex).toContain('DROP INDEX `ix_code`');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(2), { exact: true })).toBeVisible();
    expect((await target.query('SELECT HEX(code) AS code FROM charset_key'))[0]).toEqual([{ code: '64C3A96AC3A02020' }]);
    expect((await target.query("SELECT SUB_PART AS prefix FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='charset_key' AND INDEX_NAME='ix_code'"))[0]).toEqual([{ prefix: 96 }]);

    await select('charset_unicode');
    await preview('charset_unicode', ['code']);
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
    expect(await encodings('charset_unicode')).toEqual([{ name: 'code', collation: 'utf8mb4_bin' }]);
    await target.query("INSERT INTO charset_unicode VALUES (2,'🚢')");
    expect((await target.query('SELECT code FROM charset_unicode ORDER BY id'))[0]).toEqual([{ code: '旧编码é  ' }, { code: '🚢' }]);

    if (crossFamily) {
      await select('collation_mapped');
      await choice('code').check();
      const mapping = comparison.getByRole('combobox', { name: text.targetColumnCollation('code'), exact: true });
      await expect(mapping).toContainText(sourceOnlyCollation);
      await expect(mapping.locator('option[value="' + sourceOnlyCollation + '"]')).toHaveCount(0);
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(comparison.getByText(/请选择目标服务器同字符集下的已核对排序规则/)).toBeVisible();
      await expect(apply).toHaveCount(0);
      await mapping.selectOption('utf8mb4_general_ci');
      expect(await preview('collation_mapped', ['code'])).toContain('COLLATE utf8mb4_general_ci');
      await mapping.selectOption(targetReplacement);
      await expect(apply).toHaveCount(0);
      expect(await preview('collation_mapped', ['code'])).toContain('COLLATE ' + targetReplacement);
      const before = (await target.query('SELECT HEX(code) AS code, HEX(kept) AS kept FROM collation_mapped'))[0];
      await apply.click();
      await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
      expect(await encodings('collation_mapped')).toEqual([{ name: 'code', collation: targetReplacement }]);
      expect((await target.query('SELECT HEX(code) AS code, HEX(kept) AS kept FROM collation_mapped'))[0]).toEqual(before);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
