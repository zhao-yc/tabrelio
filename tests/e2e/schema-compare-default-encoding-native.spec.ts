import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { schemaCompareDefaultEncoding } from '../../src/shared/schemaCompare';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const crossFamily = process.env.DBARK_TRANSFER_CROSS_FAMILY === '1';
const dialect = crossFamily ? process.env.DBARK_TRANSFER_SOURCE_DIALECT : process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('同步表默认编码并保留原列字节，同批新增和修改字段使用明确的列编码', async ({}, info) => {
  test.setTimeout(90000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const destination = crossFamily ? process.env.DBARK_TRANSFER_FK_TARGET_DATABASE : database;
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      crossFamily && destination !== database + '_copy' ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const databases = [database, destination!];
  const dialects = [dialect, crossFamily ? dialect === 'mysql' ? 'mariadb' : 'mysql' : dialect] as const;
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
    const pinCollation = crossFamily ? 'utf8mb4_bin' : 'utf8mb4_unicode_ci';
    const sourceOnlyCollation = dialect === 'mysql' ? 'utf8mb4_0900_ai_ci' : 'utf8mb4_uca1400_ai_ci';
    const targetReplacement = dialects[1] === 'mariadb' ? 'utf8mb4_uca1400_nopad_ai_ci' : 'utf8mb4_0900_ai_ci';
    await source.query("CREATE TABLE encoding_default (id INT PRIMARY KEY, legacy VARCHAR(24) CHARACTER SET latin1 COLLATE latin1_bin, raw VARBINARY(4), " +
      "KEY ix_legacy (legacy)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci ROW_FORMAT=DYNAMIC");
    await target.query("CREATE TABLE encoding_default (id INT PRIMARY KEY, legacy VARCHAR(24), raw VARBINARY(4), KEY ix_legacy(legacy)) " +
      "ENGINE=InnoDB DEFAULT CHARSET=latin1 COLLATE=latin1_bin ROW_FORMAT=DYNAMIC COMMENT='DEFAULT CHARSET=latin1'");
    await target.execute('INSERT INTO encoding_default VALUES (1,?,?)', ['café', Buffer.from('00FF', 'hex')]);
    await source.query("CREATE TABLE encoding_combined (id INT PRIMARY KEY, tag VARCHAR(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin COMMENT '来源', " +
      "pin VARCHAR(24) CHARACTER SET utf8mb4 COLLATE " + pinCollation + " DEFAULT '新值', KEY ix_tag (tag)) " +
      "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='同步后的备注'");
    await target.query("CREATE TABLE encoding_combined (id INT PRIMARY KEY, tag VARCHAR(24), KEY ix_tag (tag)) " +
      "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin COMMENT='旧备注'");
    await target.execute('INSERT INTO encoding_combined VALUES (1,?)', ['仓库🚢']);
    if (crossFamily) {
      const create = 'CREATE TABLE encoding_mapped (id INT PRIMARY KEY, label VARCHAR(24) COLLATE utf8mb4_bin) ' +
        'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=';
      await source.query(create + sourceOnlyCollation);
      await target.query(create + 'utf8mb4_bin');
      await target.execute('INSERT INTO encoding_mapped VALUES (1,?)', ['字节🚢 ']);
    }
    const profile = (index: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name, group: '', color: '#123456', host: '127.0.0.1', port: ports[index],
      database: databases[index], user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const profile of profiles) result.push((await window.dbark.invoke('connections.save', profile)).id);
      return result;
    }, [profile(0, '编码来源'), profile(1, '编码目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true });
    const sides = [text.source, text.target];
    for (const [i, side] of sides.entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[i]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(databases[i]);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
    }
    const compare = comparison.getByRole('button', { name: text.start, exact: true });
    const choice = (category: string, name: string) => comparison.getByRole('checkbox', { name: '选择 ' + category + ' ' + name, exact: true });
    const encoding = choice(text.categories.tableOptions, schemaCompareDefaultEncoding);
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const selectTable = async (name: string) => {
      for (const side of sides) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(name);
    };
    const preview = async (name: string) => {
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      const confirmation = comparison.getByLabel(text.syncTarget, { exact: true });
      await expect(confirmation).toBeVisible();
      await confirmation.fill(databases[1] + '.' + name);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const tableInfo = async (table: string) => (await target!.query('SELECT TABLE_COLLATION AS collation, TABLE_COMMENT AS comment, ROW_FORMAT AS rowFormat ' +
      'FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?', [table]))[0];
    const columns = async (table: string) => (await target!.query('SELECT COLUMN_NAME AS name, CHARACTER_SET_NAME AS charset, COLLATION_NAME AS collation ' +
      'FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND CHARACTER_SET_NAME IS NOT NULL ORDER BY ORDINAL_POSITION', [table]))[0];

    await selectTable('encoding_default');
    await compare.click();
    await encoding.check();
    const standalone = await preview('encoding_default');
    expect(standalone).toContain('DEFAULT CHARACTER SET = utf8mb4 COLLATE = utf8mb4_general_ci');
    expect(standalone).toContain('ALGORITHM=INPLACE,\n  LOCK=NONE');
    await target.query('ALTER TABLE encoding_default ROW_FORMAT=COMPACT');
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('已变化');
    expect(await tableInfo('encoding_default')).toEqual([{ collation: 'latin1_bin', comment: 'DEFAULT CHARSET=latin1', rowFormat: 'Compact' }]);

    await compare.click();
    await encoding.check();
    await preview('encoding_default');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
    expect(await tableInfo('encoding_default')).toEqual([{ collation: 'utf8mb4_general_ci', comment: 'DEFAULT CHARSET=latin1', rowFormat: 'Compact' }]);
    expect(await columns('encoding_default')).toEqual([{ name: 'legacy', charset: 'latin1', collation: 'latin1_bin' }]);
    expect((await target.query('SELECT HEX(legacy) AS textBytes, HEX(raw) AS rawBytes FROM encoding_default'))[0]).toEqual([{ textBytes: '636166E9', rawBytes: '00FF' }]);
    await target.query('ALTER TABLE encoding_default ADD COLUMN future VARCHAR(10)');
    expect(await columns('encoding_default')).toEqual([{ name: 'legacy', charset: 'latin1', collation: 'latin1_bin' },
      { name: 'future', charset: 'utf8mb4', collation: 'utf8mb4_general_ci' }]);

    await selectTable('encoding_combined');
    await compare.click();
    for (const [category, name] of [[text.categories.tableOptions, schemaCompareDefaultEncoding], [text.categories.tableOptions, 'COMMENT'],
      [text.categories.columns, 'tag'], [text.categories.columns, 'pin']]) await choice(category, name).check();
    const combined = await preview('encoding_combined');
    expect(combined.match(/ALTER TABLE/g)).toHaveLength(1);
    expect(combined).toContain('MODIFY COLUMN `tag` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
    expect(combined.toLowerCase()).toContain('add column `pin` varchar(24) character set utf8mb4 collate ' + pinCollation);
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(4), { exact: true })).toBeVisible();
    expect(await tableInfo('encoding_combined')).toEqual([{ collation: 'utf8mb4_general_ci', comment: '同步后的备注', rowFormat: 'Dynamic' }]);
    expect(await columns('encoding_combined')).toEqual([{ name: 'tag', charset: 'utf8mb4', collation: 'utf8mb4_bin' },
      { name: 'pin', charset: 'utf8mb4', collation: pinCollation }]);
    expect((await target.query('SELECT id, tag, pin FROM encoding_combined'))[0]).toEqual([{ id: 1, tag: '仓库🚢', pin: '新值' }]);

    if (crossFamily) {
      await selectTable('encoding_mapped');
      await compare.click();
      await encoding.check();
      const replacement = comparison.getByRole('combobox', { name: text.targetDefaultCollation, exact: true });
      await expect(replacement).toContainText(sourceOnlyCollation);
      await expect(replacement.locator('option[value="' + sourceOnlyCollation + '"]')).toHaveCount(0);
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(comparison.getByText(/请选择目标服务器同字符集下的已核对排序规则/)).toBeVisible();
      await expect(apply).toHaveCount(0);
      await replacement.selectOption('utf8mb4_general_ci');
      expect(await preview('encoding_mapped')).toContain('COLLATE = utf8mb4_general_ci');
      await replacement.selectOption(targetReplacement);
      await expect(apply).toHaveCount(0);
      expect(await preview('encoding_mapped')).toContain('COLLATE = ' + targetReplacement);
      const bytes = (await target.query('SELECT HEX(label) AS bytes FROM encoding_mapped'))[0];
      await apply.click();
      await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
      expect(await tableInfo('encoding_mapped')).toEqual([{ collation: targetReplacement, comment: '', rowFormat: 'Dynamic' }]);
      expect((await target.query('SELECT HEX(label) AS bytes FROM encoding_mapped'))[0]).toEqual(bytes);
      await target.query('ALTER TABLE encoding_mapped ADD COLUMN future VARCHAR(10)');
      expect(await columns('encoding_mapped')).toEqual([{ name: 'label', charset: 'utf8mb4', collation: 'utf8mb4_bin' },
        { name: 'future', charset: 'utf8mb4', collation: targetReplacement }]);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
