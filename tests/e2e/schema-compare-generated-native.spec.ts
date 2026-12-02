import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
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

test('新增生成链和索引，重算已有的虚拟列与存储列并保护目标数据', async ({}, info) => {
  test.setTimeout(105000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const destination = portableDefinitions ? process.env.DBARK_TRANSFER_FK_TARGET_DATABASE : database;
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      crossFamily && crossVersion || portableDefinitions && destination !== database + '_copy' ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');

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
      console.log('实库版本', versions.join(' → '));
    }
    const base = portableDefinitions ? 'code VARCHAR(25), suffix VARCHAR(25)' : 'payload JSON';
    const label = portableDefinitions ? 'CONCAT(code,suffix)' : "CONCAT(UPPER(JSON_UNQUOTE(JSON_EXTRACT(payload,'$.label'))),'归档')";
    const common = 'CREATE TABLE generated_chain (id INT PRIMARY KEY, amount INT, ' + base;
    const engine = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    await source.query(common + ', scale INT NOT NULL DEFAULT 3, ' +
      'computed INT AS (amount*scale) VIRTUAL, derived INT AS (computed+1) STORED, ' +
      'label VARCHAR(50) AS (' + label + ') VIRTUAL, KEY ix_label(label))' + engine);
    await target.query(common + ')' + engine);
    if (portableDefinitions) await target.execute('INSERT INTO generated_chain VALUES (1,5,?,?),(2,NULL,NULL,NULL)', ['仓库a🚢', '归档']);
    else await target.execute('INSERT INTO generated_chain VALUES (1,5,?),(2,NULL,NULL)', ['{"label":"仓库a🚢"}']);

    const targetType = portableDefinitions && dialects[1] === 'mariadb' ? 'INT(7)' : 'INT';
    const recompute = (v: string, s: string, type = 'INT') => "CREATE TABLE generated_recompute (id INT PRIMARY KEY, amount INT, raw VARBINARY(4), " +
      'v ' + type + ' AS (' + v + ') VIRTUAL, s ' + type + ' AS (' + s + ') STORED, downstream INT AS (s+1) STORED, UNIQUE KEY uk_v(v), ' +
      "CONSTRAINT ck_s CHECK (s >= 0)) ENGINE=InnoDB COMMENT='原有备注'";
    await source.query(recompute('amount % 10', 'v+100'));
    await target.query(recompute('amount*2', 'v+10', targetType));
    await target.query("INSERT INTO generated_recompute (id,amount,raw) VALUES (1,4,X'00FF'),(2,14,X'')");
    await source.query('CREATE TABLE generated_storage (id INT PRIMARY KEY, v INT AS (id+1) STORED) ENGINE=InnoDB');
    await target.query('CREATE TABLE generated_storage (id INT PRIMARY KEY, v INT AS (id+1) VIRTUAL) ENGINE=InnoDB');
    const columnComment = '输入\\来源';
    if (portableDefinitions) {
      await source.query('CREATE TABLE generated_layout (id INT PRIMARY KEY, qty INT, tag TINYINT, ' +
        'v INT AS (qty+1) STORED COMMENT ?)' + engine, [columnComment]);
      await target.query("CREATE TABLE generated_layout (id INT PRIMARY KEY, qty INT, v INT AS (qty+1) STORED COMMENT '原备注', tag TINYINT)" + engine);
      await target.query('INSERT INTO generated_layout (id,qty,tag) VALUES (1,7,3),(2,NULL,4)');
    }

    const profile = (index: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name, group: '', color: '#123456', host: '127.0.0.1', port: ports[index],
      database: databases[index], user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
      return result;
    }, [profile(0, '生成列来源'), profile(1, '生成列目标')]);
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
    const choice = (name: string, category = text.categories.columns) =>
      comparison.getByRole('checkbox', { name: '选择 ' + category + ' ' + name, exact: true });
    const preview = comparison.getByRole('button', { name: text.preview, exact: true });
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const selectTable = async (name: string) => {
      for (const side of sides) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(name);
      await compare.click();
    };
    const confirm = async (name: string) => {
      await comparison.getByLabel(text.syncTarget, { exact: true }).fill(databases[1] + '.' + name);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const catalog = async (connection: typeof source, table: string) => (await connection.query<(RowDataPacket & {
      name: string; extra: string; expression: string;
    })[]>(
      'SELECT COLUMN_NAME AS name, EXTRA AS extra, GENERATION_EXPRESSION AS expression FROM information_schema.COLUMNS ' +
      'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION', [table]))[0];
    const verifyCatalog = async (table: string) => {
      const facts = (await catalog(target!, table));
      const expected = await catalog(source, table);
      if (portableDefinitions) expect(facts.map(({ name, extra, expression }) => [name, extra, !!expression])).toEqual(
        expected.map(({ name, extra, expression }) => [name, extra, !!expression]));
      else expect(facts).toEqual(expected);
    };
    const existing = async () => (await target!.query('SELECT id, amount, HEX(raw) AS bytes, v, s, downstream FROM generated_recompute ORDER BY id'))[0];

    await selectTable('generated_chain');
    await choice('derived').check();
    await preview.click();
    await expect(comparison.getByText(/目标缺少生成列依赖「computed」/)).toBeVisible();
    await expect(apply).toHaveCount(0);
    await choice('computed').check();
    await preview.click();
    await expect(comparison.getByText(/目标缺少生成列依赖「scale」/).first()).toBeVisible();
    await choice('scale').check();
    await choice('label').check();
    await choice('ix_label', text.categories.indexes).check();
    await preview.click();
    const addSql = await confirm('generated_chain');
    expect(addSql.match(/ALTER TABLE/g)).toHaveLength(1);
    expect(addSql).toContain('ADD COLUMN `scale`');
    expect(addSql).toContain('ADD COLUMN `derived`');
    expect(addSql).toContain('ADD KEY `ix_label`');
    expect(addSql).toContain('ALGORITHM=COPY');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(5), { exact: true })).toBeVisible();
    await verifyCatalog('generated_chain');
    expect((await target.query('SELECT id,amount,scale,computed,derived,label FROM generated_chain ORDER BY id'))[0]).toEqual([
      { id: 1, amount: 5, scale: 3, computed: 15, derived: 16, label: portableDefinitions ? '仓库a🚢归档' : '仓库A🚢归档' },
      { id: 2, amount: null, scale: 3, computed: null, derived: null, label: null },
    ]);

    await selectTable('generated_recompute');
    const prepareRecompute = async () => {
      await choice('v').check();
      await choice('s').check();
      await preview.click();
      return confirm('generated_recompute');
    };
    const modifySql = await prepareRecompute();
    expect(modifySql).toContain('MODIFY COLUMN `v`');
    expect(modifySql).toContain('MODIFY COLUMN `s`');
    await target.query('ALTER TABLE generated_recompute MODIFY COLUMN v ' + targetType + ' AS (amount*3) VIRTUAL, ALGORITHM=COPY, LOCK=SHARED');
    const createBefore = (await target.query('SHOW CREATE TABLE generated_recompute'))[0];
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('已变化');
    const before = await existing();
    await compare.click();
    await prepareRecompute();
    await apply.click();
    await expect(comparison.getByText('目标数据有重复的键值，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect(await existing()).toEqual(before);
    expect((await target.query('SHOW CREATE TABLE generated_recompute'))[0]).toEqual(createBefore);
    await target.query('UPDATE generated_recompute SET amount=18 WHERE id=2');
    await compare.click();
    await prepareRecompute();
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(2), { exact: true })).toBeVisible();
    if (targetType === 'INT(7)') expect(JSON.stringify((await target.query('SHOW CREATE TABLE generated_recompute'))[0]))
      .toContain('`s` int(7) GENERATED ALWAYS AS');
    await verifyCatalog('generated_recompute');
    expect(await existing()).toEqual([
      { id: 1, amount: 4, bytes: '00FF', v: 4, s: 104, downstream: 105 },
      { id: 2, amount: 18, bytes: '', v: 8, s: 108, downstream: 109 },
    ]);

    if (portableDefinitions) {
      await selectTable('generated_layout');
      await choice('v').check();
      await preview.click();
      expect(await confirm('generated_layout')).toContain('AFTER `tag`');
      await apply.click();
      await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
      const [rows, fields] = await target.query('SELECT * FROM generated_layout ORDER BY id');
      expect(fields.map(field => field.name)).toEqual(['id', 'qty', 'tag', 'v']);
      expect(rows).toEqual([{ id: 1, qty: 7, tag: 3, v: 8 }, { id: 2, qty: null, tag: 4, v: null }]);
      expect((await target.query("SELECT COLUMN_COMMENT AS comment FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() " +
        "AND TABLE_NAME='generated_layout' AND COLUMN_NAME='v'"))[0]).toEqual([{ comment: columnComment }]);
    }

    await selectTable('generated_storage');
    await choice('v').check();
    await preview.click();
    await expect(comparison.getByText(/修改生成列须保留存储方式/)).toBeVisible();
    await expect(apply).toHaveCount(0);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
