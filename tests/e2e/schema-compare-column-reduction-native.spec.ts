import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('无损缩小字段容量及转换精确数值，保留索引和存量数据', async ({}, info) => {
  test.setTimeout(115000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user: database, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0]);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1]);
    const start = 'CREATE TABLE capacity_subject (id INT NOT NULL PRIMARY KEY, ';
    const tail = ', KEY ix_counts (signed_count, unsigned_count)) ENGINE=InnoDB';
    await source.query(start + 'label VARCHAR(4), payload VARBINARY(2), signed_count SMALLINT, unsigned_count INT UNSIGNED, ' +
      'amount DECIMAL(24,2), KEY ix_label (label(3))' + tail);
    await target.query(start + 'label VARCHAR(12), payload VARBINARY(6), signed_count INT, unsigned_count BIGINT UNSIGNED, ' +
      'amount DECIMAL(32,8), KEY ix_label (label(6))' + tail);
    await target.execute('INSERT INTO capacity_subject VALUES (1, ?, X\'00FF\', -32768, 4294967295, 12345678901234567890.12000000),' +
      '(2, NULL, NULL, 32767, 0, NULL)', ['甲🚢  ']);
    await source.query('CREATE TABLE exact_numbers (id INT PRIMARY KEY, signed_to_unsigned BIGINT UNSIGNED, unsigned_to_signed BIGINT, ' +
      'decimal_to_int BIGINT UNSIGNED, unsigned_decimal_to_int BIGINT UNSIGNED, int_to_decimal DECIMAL(22,2), ' +
      'decimal_sign DECIMAL(8,2), decimal_unsigned DECIMAL(8,2) UNSIGNED, ' +
      'KEY ix_number (unsigned_to_signed, int_to_decimal)) ENGINE=InnoDB');
    await target.query('CREATE TABLE exact_numbers (id INT PRIMARY KEY, signed_to_unsigned BIGINT, unsigned_to_signed BIGINT UNSIGNED, ' +
      'decimal_to_int DECIMAL(24,4), unsigned_decimal_to_int DECIMAL(24,4) UNSIGNED, int_to_decimal BIGINT UNSIGNED, ' +
      'decimal_sign DECIMAL(8,2) UNSIGNED, decimal_unsigned DECIMAL(8,2), ' +
      'KEY ix_number (unsigned_to_signed, int_to_decimal)) ENGINE=InnoDB');
    const decimalMaximum = dialect === 'mysql' ? '9223372036854775807' : '18446744073709551615';
    await target.query('INSERT INTO exact_numbers VALUES (1, 9223372036854775807, 9223372036854775807, ' +
      decimalMaximum + '.0000, 18446744073709551615.0000, 18446744073709551615, 999999.99, 0.01), (2, NULL, NULL, NULL, NULL, NULL, NULL, NULL)');
    const profile = (port: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const profile of profiles) saved.push((await window.dbark.invoke('connections.save', profile)).id);
      return saved;
    }, [profile(ports[0], '容量来源'), profile(ports[1], '容量目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true });
    const tableFields = [text.source, text.target].map(side => comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }));
    for (const [index, side] of [text.source, text.target].entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(database);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('capacity_subject');
    }
    const compare = comparison.getByRole('button', { name: text.start, exact: true });
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const choose = (name: string, category = text.categories.columns) =>
      comparison.getByRole('checkbox', { name: '选择 ' + category + ' ' + name, exact: true }).check();
    const confirm = async (columns: string[], indexes: string[] = [], table = 'capacity_subject') => {
      await compare.click();
      for (const name of columns) await choose(name);
      for (const name of indexes) await choose(name, text.categories.indexes);
      await comparison.getByRole('button', { name: text.preview, exact: true }).click();
      await comparison.getByLabel(text.syncTarget, { exact: true }).fill(database + '.' + table);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      const risk = table === 'exact_numbers' ? text.syncNumericConversionRisk : text.syncReduceCapacityRisk;
      await expect(comparison.getByText(risk, { exact: true })).toBeVisible();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const definition = async () => (await target!.query('SHOW CREATE TABLE capacity_subject'))[0];
    const read = async () => (await target!.query('SELECT id, HEX(label) AS label, HEX(payload) AS payload, signed_count, ' +
      'CAST(unsigned_count AS CHAR) AS unsigned_count, CAST(amount AS CHAR) AS amount FROM capacity_subject ORDER BY id'))[0];
    const original = await definition(), originalRows = await read();
    await confirm(['label']);
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('无法核对索引「ix_label」中的字段键长度');
    expect(await definition()).toEqual(original);
    const fields = ['label', 'payload', 'signed_count', 'unsigned_count', 'amount'];
    const incompatible = [
      { field: 'label', value: "'甲🚢   '", restore: "'甲🚢  '" },
      { field: 'payload', value: "X'00FF00'", restore: "X'00FF'" },
      { field: 'signed_count', value: '-32769', restore: '-32768' },
      { field: 'unsigned_count', value: '4294967296', restore: '4294967295' },
      { field: 'amount', value: '10000000000000000000000.12000000', restore: '12345678901234567890.12000000' },
      { field: 'amount', value: '12345678901234567890.12000100', restore: '12345678901234567890.12000000' },
    ];
    for (const { field, value, restore } of incompatible) {
      await confirm(fields, ['ix_label']);
      // 预览完成后才写入超界值，执行必须重新检查目标表中的实际数据。
      await target.query('UPDATE capacity_subject SET ' + field + '=' + value + ' WHERE id=1');
      const before = await read();
      await apply.click();
      await expect(comparison.getByRole('alert')).toContainText('目标字段「' + field + '」存在无法无损存入新类型的值');
      expect(await definition()).toEqual(original);
      expect(await read()).toEqual(before);
      await target.query('UPDATE capacity_subject SET ' + field + '=' + restore + ' WHERE id=1');
    }
    expect(await read()).toEqual(originalRows);
    const sql = await confirm(fields, ['ix_label']);
    expect(sql).toContain('DROP INDEX `ix_label`');
    expect(sql).toContain('ALGORITHM=COPY,\n  LOCK=SHARED;');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(6), { exact: true })).toBeVisible();
    expect(await read()).toEqual([
      { id: 1, label: 'E794B2F09F9AA22020', payload: '00FF', signed_count: -32768, unsigned_count: '4294967295', amount: '12345678901234567890.12' },
      { id: 2, label: null, payload: null, signed_count: 32767, unsigned_count: '0', amount: null },
    ]);
    expect((await target.query("SELECT INDEX_NAME AS name, COLUMN_NAME AS field, SUB_PART AS prefix FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='capacity_subject' ORDER BY INDEX_NAME, SEQ_IN_INDEX"))[0]).toEqual([
      { name: 'ix_counts', field: 'signed_count', prefix: null }, { name: 'ix_counts', field: 'unsigned_count', prefix: null },
      { name: 'ix_label', field: 'label', prefix: 3 }, { name: 'PRIMARY', field: 'id', prefix: null },
    ]);

    for (const field of tableFields) await field.selectOption('exact_numbers');
    const numericFields = ['signed_to_unsigned', 'unsigned_to_signed', 'decimal_to_int', 'unsigned_decimal_to_int', 'int_to_decimal',
      'decimal_sign', 'decimal_unsigned'];
    const numericDefinition = async () => (await target!.query('SHOW CREATE TABLE exact_numbers'))[0];
    const readNumbers = async () => (await target!.query('SELECT id, ' + numericFields.map(name => 'CAST(' + name + ' AS CHAR) AS ' + name).join(', ') +
      ' FROM exact_numbers ORDER BY id'))[0];
    const beforeNumeric = await numericDefinition();
    for (const { field, value, restore } of [
      { field: 'signed_to_unsigned', value: '-1', restore: '9223372036854775807' },
      { field: 'unsigned_to_signed', value: '9223372036854775808', restore: '9223372036854775807' },
      { field: 'decimal_to_int', value: (BigInt(decimalMaximum) + 1n) + '.0000', restore: decimalMaximum + '.0000' },
      { field: 'unsigned_decimal_to_int', value: '18446744073709551614.9999', restore: '18446744073709551615.0000' },
      { field: 'decimal_unsigned', value: '-0.01', restore: '0.01' },
    ]) {
      await confirm(numericFields, [], 'exact_numbers');
      await target.query('UPDATE exact_numbers SET ' + field + '=' + value + ' WHERE id=1');
      const before = await readNumbers();
      await apply.click();
      await expect(comparison.getByRole('alert')).toContainText('目标字段「' + field + '」存在无法无损存入新类型的值');
      expect(await numericDefinition()).toEqual(beforeNumeric);
      expect(await readNumbers()).toEqual(before);
      await target.query('UPDATE exact_numbers SET ' + field + '=' + restore + ' WHERE id=1');
    }
    await confirm(numericFields, [], 'exact_numbers');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(7), { exact: true })).toBeVisible();
    expect(await readNumbers()).toEqual([
      { id: 1, signed_to_unsigned: '9223372036854775807', unsigned_to_signed: '9223372036854775807',
        decimal_to_int: decimalMaximum, unsigned_decimal_to_int: '18446744073709551615', int_to_decimal: '18446744073709551615.00',
        decimal_sign: '999999.99', decimal_unsigned: '0.01' },
      { id: 2, signed_to_unsigned: null, unsigned_to_signed: null, decimal_to_int: null, unsigned_decimal_to_int: null, int_to_decimal: null,
        decimal_sign: null, decimal_unsigned: null },
    ]);
    expect((await target.query("SELECT COLUMN_NAME AS field FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND " +
      "TABLE_NAME='exact_numbers' AND INDEX_NAME='ix_number' ORDER BY SEQ_IN_INDEX"))[0]).toEqual([
      { field: 'unsigned_to_signed' }, { field: 'int_to_decimal' },
    ]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
