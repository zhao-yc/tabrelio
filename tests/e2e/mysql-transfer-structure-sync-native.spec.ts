import { readFile, writeFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { schemaCompareZh as structure } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { schemaCompareBatchZh as batchText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { selectScriptPath } from './structure-script-fixture';
import { structureScriptExportZh as scriptText } from '../../src/shared/structureScriptExport';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('跨实例传输多表并对另一个目标表应用选中结构差异', async ({}, info) => {
  test.setTimeout(120000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const sourcePort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), targetPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      sourcePort === targetPort || [sourcePort, targetPort].some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占测试实例');
  const profile = (name: string, port: number): NetworkConnectionProfile => ({
    id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, user: database, database, password, rememberPassword: false,
  });
  const observer = await mysql.createConnection({ host: '127.0.0.1', port: targetPort, user: database, database, password,
    supportBigNumbers: true, bigNumberStrings: true });
  const runScript = async (sql: string) => {
    const connection = await mysql.createConnection({ host: '127.0.0.1', port: targetPort, user: database, password,
      charset: 'utf8mb4_bin', multipleStatements: true });
    try { await connection.query(sql); } finally { await connection.end(); }
  };
  const nextComment = "仓库管理员的 '备注'\n路径 C:\\记录";
  try {
    const source = await mysql.createConnection({ host: '127.0.0.1', port: sourcePort, user: database, database, password });
    try {
      await source.query('CREATE TABLE transfer_bulk (seq INT NOT NULL, payload VARBINARY(800) NOT NULL) ENGINE=InnoDB');
      const digits = '(' + Array.from({ length: 10 }, (_, i) => 'SELECT ' + i + ' AS d').join(' UNION ALL ') + ')';
      await source.query('INSERT INTO transfer_bulk SELECT FLOOR(n / 2), UNHEX(REPEAT(\'00FF\',400)) FROM (' +
        'SELECT a.d+10*b.d+100*c.d+1000*d.d+10000*e.d AS n FROM ' + digits + ' a CROSS JOIN ' + digits +
        ' b CROSS JOIN ' + digits + ' c CROSS JOIN ' + digits + ' d CROSS JOIN (SELECT 0 AS d UNION ALL SELECT 1) e) x WHERE n < 12000');
      await source.query('CREATE TABLE transfer_oversize (id INT PRIMARY KEY, payload LONGBLOB) ENGINE=InnoDB');
      await source.query("INSERT INTO transfer_oversize VALUES (1, REPEAT('x', 600000))");
      await source.query('CREATE TABLE catalogue_missing (id INT PRIMARY KEY) ENGINE=InnoDB');
      await source.query('INSERT INTO catalogue_missing VALUES (1)');
      await source.query('CREATE TABLE catalogue_late (id INT PRIMARY KEY) ENGINE=InnoDB');
      await source.query('CREATE TABLE catalogue_blocked (id INT PRIMARY KEY) ENGINE=InnoDB');
      for (const table of ['batch_alpha', 'batch_beta'])
        await source.query('CREATE TABLE ' + table + ' (id INT PRIMARY KEY, added INT DEFAULT 17) ENGINE=InnoDB');
      await source.query('CREATE TABLE nullability_sync (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, `required` INT NOT NULL DEFAULT 42, ' +
        '`optional` INT DEFAULT NULL, payload VARBINARY(8)) ENGINE=InnoDB');
      await source.query('CREATE TABLE capacity_sync (id INT PRIMARY KEY, title VARCHAR(90), payload VARBINARY(18), ' +
        'quantity BIGINT UNSIGNED, amount DECIMAL(25,6), KEY ix_capacity(title,quantity), UNIQUE KEY uq_capacity(payload)) ENGINE=InnoDB');
      await source.query('CREATE TABLE capacity_key_limit (id INT PRIMARY KEY, title VARCHAR(2000)) ENGINE=InnoDB');
      await source.query('CREATE TABLE column_order_sync (title VARCHAR(20), missing INT, bonus INT DEFAULT 17, id INT NOT NULL AUTO_INCREMENT, ' +
        'body VARBINARY(8), qty INT, PRIMARY KEY(id), KEY ix_title_body(title, body)) ENGINE=InnoDB');
      await source.query("CREATE TABLE index_sync_parent (id INT PRIMARY KEY, code INT NOT NULL, UNIQUE KEY uq_code(code) COMMENT '来源') ENGINE=InnoDB");
      await source.query('CREATE TABLE index_sync_child (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, code INT NOT NULL, label VARCHAR(30), ' +
        'KEY ix_sync(code,label DESC), CONSTRAINT fk_index_sync FOREIGN KEY(code) REFERENCES index_sync_parent(code)) ENGINE=InnoDB');
      await source.query('CREATE TABLE index_auto_child (id INT PRIMARY KEY, code INT NOT NULL, label VARCHAR(30), ' +
        'KEY ix_switch(code,label), CONSTRAINT fk_index_auto FOREIGN KEY(code) REFERENCES index_sync_parent(code)) ENGINE=InnoDB');
      await source.query('CREATE TABLE index_guard_parent (id INT PRIMARY KEY, code INT NOT NULL) ENGINE=InnoDB');
      await source.query('CREATE TABLE index_duplicates (id INT PRIMARY KEY, code INT, UNIQUE KEY ix_duplicate(code)) ENGINE=InnoDB');
      await source.query('CREATE TABLE comment_sync (id INT PRIMARY KEY, flag INT DEFAULT 17, label VARCHAR(30) DEFAULT \'初值\') ENGINE=InnoDB');
      await source.query('ALTER TABLE comment_sync COMMENT = ?', [nextComment]);
      await source.query('CREATE TABLE comment_clear (id INT PRIMARY KEY) ENGINE=InnoDB ROW_FORMAT=DYNAMIC');
      await source.query('CREATE TABLE check_sync (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, amount INT, bonus INT DEFAULT 7, ' +
        'CONSTRAINT ck_min CHECK(amount >= 4), CONSTRAINT ck_bonus CHECK(bonus > 0)) ENGINE=InnoDB');
      if (dialect === 'mysql')
        await source.query('CREATE TABLE check_enable (id INT PRIMARY KEY, amount INT, CONSTRAINT ck_enabled CHECK(amount > 0) NOT ENFORCED) ENGINE=InnoDB');
      await source.query('CREATE TABLE column_drop_sync (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, bonus INT DEFAULT 7, ' +
        'payload VARBINARY(8), KEY ix_survivor(payload)) ENGINE=InnoDB');
      await source.query('CREATE TABLE fk_switch_parent (region INT, code INT, PRIMARY KEY(region,code)) ENGINE=InnoDB');
      await source.query('CREATE TABLE fk_switch_child (id INT PRIMARY KEY, legacy INT, region INT, code INT, stage_flag INT DEFAULT 7, ' +
        'KEY ix_legacy(legacy), KEY ix_pair(region,code), CONSTRAINT fk_switch_ref FOREIGN KEY(region,code) ' +
        'REFERENCES fk_switch_parent(region,code) ON DELETE SET NULL ON UPDATE CASCADE) ENGINE=InnoDB');
    } finally { await source.end(); }
    await observer.query('CREATE VIEW catalogue_blocked AS SELECT 10 AS id');
    await observer.query('CREATE TABLE catalogue_target_only (id INT PRIMARY KEY) ENGINE=InnoDB');
    for (const table of ['batch_alpha', 'batch_beta']) {
      await observer.query('CREATE TABLE ' + table + ' (id INT PRIMARY KEY) ENGINE=InnoDB');
      await observer.query('INSERT INTO ' + table + ' VALUES (1)');
    }
    await observer.query('CREATE TABLE nullability_sync (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, `required` INT DEFAULT NULL, ' +
      '`optional` INT NOT NULL DEFAULT 11, payload VARBINARY(8)) ENGINE=InnoDB');
    await observer.query("SET SESSION sql_mode = CONCAT_WS(',', NULLIF(@@SESSION.sql_mode,''), 'NO_AUTO_VALUE_ON_ZERO')");
    await observer.query("INSERT INTO nullability_sync VALUES (0,NULL,9,X'00FF'),(5,81,12,X'FF00')");
    await observer.query('CREATE TABLE capacity_sync (id INT PRIMARY KEY, title VARCHAR(16), payload VARBINARY(4), ' +
      'quantity INT UNSIGNED, amount DECIMAL(16,4), KEY ix_capacity(title,quantity), UNIQUE KEY uq_capacity(payload)) ENGINE=InnoDB');
    await observer.query("INSERT INTO capacity_sync VALUES (1,'中文🚢 ',X'00FF',4294967295,-999999999999.0001)");
    await observer.query('CREATE TABLE capacity_key_limit (id INT PRIMARY KEY, title VARCHAR(30), UNIQUE KEY uq_title(title), KEY ix_title(title)) ENGINE=InnoDB');
    await observer.query("INSERT INTO capacity_key_limit VALUES (1,'原始数据')");
    await observer.query('CREATE TABLE column_order_sync (id INT NOT NULL AUTO_INCREMENT, extra_a INT, qty INT, extra_b INT, ' +
      'body VARBINARY(8), title VARCHAR(20), PRIMARY KEY(id), KEY ix_title_body(title, body)) ENGINE=InnoDB');
    await observer.query("INSERT INTO column_order_sync VALUES (0,1,2,3,X'00FF','中文🚢 '),(5,4,5,6,X'FF00','保留')");
    await observer.query('ALTER TABLE column_order_sync AUTO_INCREMENT = 900');
    await observer.query('CREATE TABLE index_sync_parent (id INT PRIMARY KEY, code INT NOT NULL, UNIQUE KEY uq_code(code)) ENGINE=InnoDB');
    await observer.query('CREATE TABLE index_sync_child (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, code INT NOT NULL, label VARCHAR(30), ' +
      'KEY ix_sync(code), KEY ix_obsolete(label), CONSTRAINT fk_index_sync FOREIGN KEY(code) REFERENCES index_sync_parent(code)) ENGINE=InnoDB');
    await observer.query('INSERT INTO index_sync_parent VALUES (1,8)');
    await observer.query("INSERT INTO index_sync_child VALUES (0,8,'甲'),(9,8,'乙')");
    await observer.query('CREATE TABLE index_auto_child (id INT PRIMARY KEY, code INT NOT NULL, label VARCHAR(30), ' +
      'KEY ix_switch(label), CONSTRAINT fk_index_auto FOREIGN KEY(code) REFERENCES index_sync_parent(code)) ENGINE=InnoDB');
    await observer.query('CREATE TABLE index_guard_parent (id INT PRIMARY KEY, code INT NOT NULL, UNIQUE KEY uq_guard(code)) ENGINE=InnoDB');
    await observer.query('CREATE TABLE index_guard_child (id INT PRIMARY KEY, code INT NOT NULL, KEY (code), ' +
      'CONSTRAINT fk_index_guard FOREIGN KEY(code) REFERENCES index_guard_parent(code)) ENGINE=InnoDB');
    await observer.query('CREATE TABLE index_duplicates (id INT PRIMARY KEY, code INT, KEY ix_duplicate(code)) ENGINE=InnoDB');
    await observer.query('INSERT INTO index_duplicates VALUES (1,8),(2,8)');
    await observer.query("CREATE TABLE comment_sync (id INT PRIMARY KEY) ENGINE=InnoDB COMMENT='原表备注'");
    await observer.query('INSERT INTO comment_sync VALUES (1)');
    await observer.query("CREATE TABLE comment_clear (id INT PRIMARY KEY) ENGINE=InnoDB ROW_FORMAT=COMPACT COMMENT='待清空'");
    await observer.query('INSERT INTO comment_clear VALUES (3)');
    await observer.query('CREATE TABLE check_sync (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, amount INT, ' +
      'CONSTRAINT ck_min CHECK(amount >= 0), CONSTRAINT ck_retired CHECK(amount < 100)) ENGINE=InnoDB');
    await observer.query('INSERT INTO check_sync VALUES (0,2),(5,8),(6,NULL)');
    if (dialect === 'mysql') await observer.query('CREATE TABLE check_enable (id INT PRIMARY KEY, amount INT, CONSTRAINT ck_enabled CHECK(amount > 0)) ENGINE=InnoDB');
    await observer.query('CREATE TABLE column_drop_sync (id INT NOT NULL AUTO_INCREMENT PRIMARY KEY, extra INT, payload VARBINARY(8), ' +
      'UNIQUE KEY uq_drop_extra(extra), KEY ix_drop_extra(extra,payload), KEY ix_survivor(payload), ' +
      'CONSTRAINT fk_drop_extra FOREIGN KEY(extra) REFERENCES index_sync_parent(code), CONSTRAINT ck_drop_extra CHECK(extra >= 0)) ENGINE=InnoDB');
    await observer.query("INSERT INTO column_drop_sync VALUES (0,8,X'00FF'),(5,NULL,X'FF00')");
    const referencingTable = '`' + database + '_copy`.`column_drop_ref`';
    await observer.query('CREATE TABLE ' + referencingTable + ' (id INT PRIMARY KEY, ref INT, CONSTRAINT fk_keep_extra ' +
      'FOREIGN KEY(ref) REFERENCES `' + database + '`.`column_drop_sync`(extra)) ENGINE=InnoDB');
    await observer.query('INSERT INTO ' + referencingTable + ' VALUES (1,8)');
    await observer.query('CREATE TABLE fk_switch_parent (region INT, code INT, PRIMARY KEY(region,code)) ENGINE=InnoDB');
    await observer.query('CREATE TABLE fk_switch_old (id INT PRIMARY KEY) ENGINE=InnoDB');
    await observer.query('INSERT INTO fk_switch_parent VALUES (7,1)');
    await observer.query('INSERT INTO fk_switch_old VALUES (10),(20)');
    await observer.query('CREATE TABLE fk_switch_child (id INT PRIMARY KEY, legacy INT, region INT, code INT, ' +
      'KEY ix_legacy(legacy), KEY ix_pair(region,code), CONSTRAINT fk_switch_ref FOREIGN KEY(legacy) REFERENCES fk_switch_old(id)) ENGINE=InnoDB');
    await observer.query('INSERT INTO fk_switch_child VALUES (1,10,7,1),(2,20,7,2),(3,NULL,7,NULL)');

    const ids = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const profile of profiles) ids.push((await window.dbark.invoke('connections.save', profile)).id);
      return ids;
    }, [profile('传输源实例', sourcePort), profile('传输目标实例', targetPort)]);
    await page.reload();
    const toolbar = page.locator('.navigation-toolbar');
    const open = async (name: string) => (await navigationMenuItem(toolbar, { name, exact: true })).click();
    await open(mysqlDataTransferTitle);
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    for (const name of ['transfer_numbers', 'transfer_text', 'transfer_bulk'])
      await dialog.getByRole('checkbox', { name, exact: true }).check();
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    await review.click();
    const confirm = dialog.getByRole('textbox', { name: transfer.targetHint, exact: true });
    await expect(confirm).toBeVisible();
    expect((await observer.query("SHOW TABLES LIKE 'transfer_%'"))[0]).toEqual([]);
    await confirm.fill(database + '_wrong');
    await dialog.getByRole('checkbox', { name: transfer.acknowledge, exact: true }).check();
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    await expect(apply).toBeDisabled();
    await confirm.fill(database);
    await apply.click();
    // 数据量跨过旧上限，等真实执行终态，再对照失败回执与目标库。
    await expect(review).toBeEnabled({ timeout: 30000 });
    expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
    await expect(dialog.getByRole('status')).toContainText(transfer.completed);
    await expect(dialog.getByRole('status')).toContainText('已提交 2 行');
    await expect(dialog.getByRole('status')).toContainText('已提交 12000 行');
    const [numbers] = await observer.query('SELECT id, amount, HEX(payload) AS payload FROM transfer_numbers ORDER BY id');
    expect(numbers).toEqual([{ id: '0', amount: '9007199254740993.2500', payload: '00FF' }, { id: '2', amount: '-1.0100', payload: '' }]);
    const [strings] = await observer.query('SELECT id, label FROM transfer_text ORDER BY id');
    expect(strings).toEqual([{ id: '1', label: '中文🚢' }, { id: '2', label: null }]);
    const [bulk] = await observer.query('SELECT CAST(COUNT(*) AS CHAR) AS records, CAST(COUNT(DISTINCT seq) AS CHAR) AS distinctRecords, ' +
      "CAST(SUM(OCTET_LENGTH(payload)) AS CHAR) AS bytes, CAST(SUM(payload=UNHEX(REPEAT('00FF',400))) AS CHAR) AS exactPayloads FROM transfer_bulk");
    expect(bulk).toEqual([{ records: '12000', distinctRecords: '6000', bytes: '9600000', exactPayloads: '12000' }]);
    await dialog.screenshot({ path: info.outputPath('多表数据传输.png') });
    await review.click();
    await expect(dialog.getByText(/目标库已有同名表或视图/)).toBeVisible();
    await expect(apply).toBeDisabled();
    for (const name of ['transfer_numbers', 'transfer_text', 'transfer_bulk'])
      await dialog.getByRole('checkbox', { name, exact: true }).uncheck();
    await dialog.getByRole('checkbox', { name: 'transfer_schema', exact: true }).check();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('schema');
    await review.click();
    await confirm.fill(database);
    await dialog.getByRole('checkbox', { name: transfer.acknowledge, exact: true }).check();
    await apply.click();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed);
    expect((await observer.query('SELECT id FROM transfer_schema'))[0]).toEqual([]);
    await dialog.getByRole('checkbox', { name: 'transfer_schema', exact: true }).uncheck();
    await dialog.getByRole('checkbox', { name: 'transfer_oversize', exact: true }).check();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('all');
    await review.click();
    await expect(dialog.getByRole('alert')).toContainText('超过本次数据传输的行数或字节上限');
    await expect(confirm).toHaveCount(0);
    await expect(apply).toBeDisabled();
    expect((await observer.query("SHOW TABLES LIKE 'transfer_oversize'"))[0]).toEqual([]);
    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();

    await open(uiCommandLabels['schema-compare']);
    const comparison = page.getByRole('dialog', { name: structure.title, exact: true });
    for (const [i, side] of [structure.source, structure.target].entries()) {
      await comparison.getByLabel(side + ' ' + structure.connection, { exact: true }).selectOption(ids[i]);
      await expect(comparison.getByLabel(side + ' ' + structure.database, { exact: true })).toHaveValue(database);
      await comparison.getByRole('button', { name: side + ' ' + structure.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + structure.chooseDatabase, { exact: true }).selectOption(database);
      await comparison.getByRole('button', { name: side + ' ' + structure.readTables, exact: true }).click();
      await comparison.getByLabel(side + ' ' + structure.chooseTable, { exact: true }).selectOption('sync_subject');
      await expect(comparison.getByLabel(side + ' ' + structure.table, { exact: true })).toHaveValue('sync_subject');
    }
    await comparison.screenshot({ path: info.outputPath('结构比较目录选表.png') });
    await comparison.getByRole('button', { name: batchText.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    const readCatalogues = async () => {
      const load = batch.getByRole('button', { name: batchText.load, exact: true });
      await load.click();
      await expect(load).toBeEnabled();
      expect(await batch.getByRole('alert').allTextContents()).toEqual([]);
    };
    await readCatalogues();
    const filter = batch.getByRole('searchbox', { name: batchText.filter, exact: true });
    await filter.fill('sync_subject');
    await batch.getByRole('button', { name: batchText.pairSame, exact: true }).click();
    await filter.fill('');
    await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption('transfer_numbers');
    await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption('transfer_numbers');
    await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    const syncRow = batch.getByRole('row').filter({ hasText: 'sync_subject' });
    const transferRow = batch.getByRole('row').filter({ hasText: 'transfer_numbers' });
    const runBatch = batch.getByRole('button', { name: batchText.run, exact: true });
    await runBatch.click();
    await expect(batch.getByRole('status')).toHaveText(batchText.finished);
    await expect(syncRow).toContainText(batchText.summaryCounts(2, 0, 0, 0));
    await expect(transferRow).toContainText(batchText.same);
    await batch.screenshot({ path: info.outputPath('多表结构比较.png') });
    await syncRow.getByRole('button', { name: batchText.inspect, exact: true }).click();
    await expect(comparison.getByLabel('目标表 表名', { exact: true })).toBeDisabled();
    const compare = comparison.getByRole('button', { name: structure.start, exact: true });
    const preview = comparison.getByRole('button', { name: structure.preview, exact: true });
    const confirmed = comparison.getByRole('textbox', { name: structure.syncTarget, exact: true });
    const applyStructure = comparison.getByRole('button', { name: structure.sync, exact: true });
    const choose = async () => {
      await compare.click();
      await comparison.getByRole('checkbox', { name: '选择 字段 label', exact: true }).check();
      await comparison.getByRole('checkbox', { name: '选择 主键 / 索引 ix_label', exact: true }).check();
      await preview.click();
      await confirmed.fill(database + '.sync_subject');
      await comparison.getByRole('checkbox', { name: structure.syncRisk, exact: true }).check();
    };
    await choose();
    const single = comparison.getByRole('group', { name: structure.sync, exact: true });
    const singleExport = single.getByRole('button', { name: scriptText.exportSql, exact: true });
    const singleName = '表结构同步.sql', singlePath = await selectScriptPath(info, singleName, true);
    await writeFile(singlePath, '原文件', 'utf8');
    await singleExport.click();
    await expect(singleExport).toBeEnabled();
    expect(await readFile(singlePath, 'utf8')).toBe('原文件');
    await singleExport.click();
    await expect(single.getByRole('status')).toHaveText(scriptText.exportedSql(singleName));
    const singleSql = await readFile(singlePath, 'utf8');
    expect(singleSql).toContain(await single.locator('textarea').inputValue());
    expect(singleSql).toContain(`USE \`${database}\`;`);
    expect(singleSql.includes('check_constraint_checks')).toBe(dialect === 'mariadb');
    expect((await observer.query("SHOW COLUMNS FROM sync_subject LIKE 'label'"))[0]).toEqual([]);
    await runScript(singleSql);
    expect((await observer.query('SELECT id, label FROM sync_subject'))[0]).toEqual([{ id: '1', label: 'default' }]);
    await observer.query('ALTER TABLE sync_subject DROP INDEX ix_label, DROP COLUMN label');
    await choose();
    expect((await observer.query("SHOW COLUMNS FROM sync_subject LIKE 'label'"))[0]).toEqual([]);
    await observer.query('ALTER TABLE sync_subject COMMENT = \'模拟外部变更\'');
    await applyStructure.click();
    await expect(comparison.getByText(/表定义已变化/)).toBeVisible();
    expect((await observer.query("SHOW COLUMNS FROM sync_subject LIKE 'label'"))[0]).toEqual([]);

    await observer.query("ALTER TABLE sync_subject COMMENT = ''");
    await choose();
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(2), { exact: true })).toBeVisible();
    expect((await observer.query('SELECT id, label FROM sync_subject'))[0]).toEqual([{ id: '1', label: 'default' }]);
    expect((await observer.query("SHOW INDEX FROM sync_subject WHERE Key_name = 'ix_label'"))[0]).toHaveLength(1);
    expect(pageErrors).toEqual([]);
    await comparison.screenshot({ path: info.outputPath('结构同步回执.png') });
    await comparison.getByRole('button', { name: batchText.back, exact: true }).click();
    await expect(syncRow).toContainText(batchText.stale);
    await expect(transferRow).toContainText(batchText.same);
    await runBatch.click();
    await expect(batch.getByRole('status')).toHaveText(batchText.finished);
    await expect(syncRow).toContainText(batchText.same);

    const catalogue = batch.locator('.schema-compare-catalogue-differences');
    const category = catalogue.getByLabel(batchText.catalogueCategory);
    const readDifferences = async () => { await catalogue.locator('summary').click(); };
    await readDifferences();
    await category.selectOption('targetOnly');
    await expect(catalogue.getByText('catalogue_target_only', { exact: true })).toBeVisible();
    await category.selectOption('conflicts');
    await catalogue.getByRole('checkbox', { name: 'catalogue_blocked', exact: true }).check();
    await expect(catalogue.getByRole('alert')).toHaveText(batchText.creationTargetUnavailable('catalogue_blocked'));
    await expect(catalogue.getByRole('button', { name: batchText.create, exact: true })).toBeDisabled();
    await catalogue.getByRole('button', { name: batchText.removeCreation('catalogue_blocked'), exact: true }).click();
    await category.selectOption('sourceOnly');
    await expect(catalogue.getByRole('checkbox', { name: 'catalogue_blocked' })).toHaveCount(0);
    await catalogue.getByRole('checkbox', { name: 'catalogue_late' }).check();
    await catalogue.getByRole('checkbox', { name: 'catalogue_missing' }).check();
    await catalogue.screenshot({ path: info.outputPath('表目录缺失与冲突.png') });

    const creation = page.getByRole('dialog', { name: batchText.createTitle, exact: true });
    const creationConfirm = creation.getByRole('textbox', { name: transfer.targetHint, exact: true });
    const createButton = creation.getByRole('button', { name: transfer.apply, exact: true });
    const createPreview = async () => {
      await catalogue.getByRole('button', { name: batchText.create, exact: true }).click();
      await expect(creation.getByRole('combobox', { name: transfer.mode, exact: true })).toHaveValue('schema');
      await expect(creation.getByLabel(transfer.tableModeFor('catalogue_missing'), { exact: true })).toHaveValue('');
      await creation.getByRole('button', { name: transfer.preview, exact: true }).click();
      await expect(creationConfirm).toBeVisible();
      await creation.getByRole('checkbox', { name: transfer.acknowledge, exact: true }).check();
      await creationConfirm.fill(database + '_wrong');
      await expect(createButton).toBeDisabled();
      await creationConfirm.fill(database);
    };
    await createPreview();
    expect((await observer.query("SHOW TABLES LIKE 'catalogue_missing'"))[0]).toEqual([]);
    await observer.query('CREATE VIEW catalogue_late AS SELECT 20 AS id');
    await createButton.click();
    await expect(creation.getByText(/目标库已有同名表或视图/)).toBeVisible();
    expect((await observer.query("SHOW TABLES LIKE 'catalogue_missing'"))[0]).toEqual([]);
    expect((await observer.query('SELECT CAST(id AS CHAR) AS id FROM catalogue_late'))[0]).toEqual([{ id: '20' }]);
    await creation.getByRole('button', { name: batchText.back, exact: true }).click();
    await expect(batch.getByRole('status')).toHaveText(batchText.reloadAfterCreate);
    await expect(runBatch).toBeDisabled();
    await readCatalogues();
    await readDifferences();
    await expect(catalogue.getByRole('alert')).toHaveText(batchText.creationTargetUnavailable('catalogue_late'));
    await catalogue.getByRole('button', { name: batchText.removeCreation('catalogue_late'), exact: true }).click();
    await catalogue.getByRole('checkbox', { name: 'catalogue_missing' }).check();
    await createPreview();
    await createButton.click();
    await expect(creation.getByRole('status')).toContainText(transfer.completed);
    expect((await observer.query('SELECT id FROM catalogue_missing'))[0]).toEqual([]);
    await creation.getByRole('button', { name: batchText.back, exact: true }).click();
    await readCatalogues();
    await readDifferences();
    await expect(catalogue.getByRole('checkbox', { name: 'catalogue_missing' })).toHaveCount(0);
    expect(await syncRow.count()).toBe(1);
    expect(await transferRow.count()).toBe(1);

    await filter.fill('batch_');
    await batch.getByRole('button', { name: batchText.pairSame, exact: true }).click();
    const stageBatch = async () => {
      for (const table of ['batch_alpha', 'batch_beta']) {
        await batch.getByRole('row').filter({ hasText: table }).getByRole('button', { name: batchText.inspect, exact: true }).click();
        await compare.click();
        await comparison.getByRole('checkbox', { name: '选择 字段 added', exact: true }).check();
        await preview.click();
        await comparison.getByRole('button', { name: batchText.stage, exact: true }).click();
      }
    };
    const applyBatch = batch.getByRole('button', { name: batchText.batchApply, exact: true });
    const confirmBatch = async () => {
      await expect(applyBatch).toHaveCount(0);
      await batch.getByRole('button', { name: batchText.batchPlan, exact: true }).click();
      const confirmation = batch.getByRole('textbox', { name: batchText.batchConfirm, exact: true });
      await batch.getByRole('checkbox', { name: batchText.batchRisk, exact: true }).check();
      await confirmation.fill(database + '_wrong');
      await expect(applyBatch).toBeDisabled();
      await confirmation.fill(database);
    };
    const batchReceipt = batch.getByRole('region', { name: batchText.batchReceipt });
    await stageBatch();
    await expect(batch.getByText(`ALTER TABLE \`${database}\`.\`batch_alpha\` ADD COLUMN \`added\``, { exact: false })).toBeVisible();
    await confirmBatch();
    await batch.getByRole('group', { name: batchText.batchTitle }).screenshot({ path: info.outputPath('批量结构同步清单.png') });
    await observer.query("ALTER TABLE batch_beta COMMENT = '预览后变更'");
    await applyBatch.click();
    await expect(batchReceipt).toContainText(batchText.batchIncomplete);
    await expect(batchReceipt).toContainText(`${database}.batch_beta · ${batchText['not-sent']}`);
    await expect(batchReceipt).toContainText('表定义已变化');
    expect((await observer.query("SHOW COLUMNS FROM batch_alpha LIKE 'added'"))[0]).toEqual([]);
    await observer.query("ALTER TABLE batch_beta COMMENT = ''");
    await stageBatch();
    await confirmBatch();
    await applyBatch.click();
    await expect(batchReceipt).toContainText(batchText.batchDone);
    for (const table of ['batch_alpha', 'batch_beta'])
      expect((await observer.query('SELECT id, added FROM ' + table))[0]).toEqual([{ id: 1, added: 17 }]);
    await batchReceipt.screenshot({ path: info.outputPath('批量结构同步回执.png') });

    for (const table of ['batch_alpha', 'batch_beta']) await observer.query('ALTER TABLE ' + table + ' DROP COLUMN added');
    await stageBatch();
    await confirmBatch();
    const batchReview = batch.getByRole('group', { name: batchText.batchTitle });
    const batchName = '批量结构同步.sql', batchPath = await selectScriptPath(info, batchName);
    await batchReview.getByRole('button', { name: scriptText.exportSql, exact: true }).click();
    await expect(batchReview.getByRole('status')).toHaveText(scriptText.exportedSql(batchName));
    const batchSql = await readFile(batchPath, 'utf8');
    const reviewed = await batchReview.locator('pre').allInnerTexts();
    expect(reviewed).toHaveLength(2);
    expect(batchSql).toContain(reviewed.join('\n\n'));
    expect((await observer.query("SHOW COLUMNS FROM batch_alpha LIKE 'added'"))[0]).toEqual([]);
    await observer.query('ALTER TABLE batch_beta ADD COLUMN added INT DEFAULT 99');
    await expect(runScript(batchSql)).rejects.toThrow(/Duplicate column name/i);
    expect((await observer.query('SELECT added FROM batch_alpha'))[0]).toEqual([{ added: 17 }]);
    expect((await observer.query('SELECT added FROM batch_beta'))[0]).toEqual([{ added: 99 }]);

    await batch.getByRole('button', { name: batchText.single, exact: true }).click();
    for (const [i, side] of [structure.source, structure.target].entries()) {
      await comparison.getByLabel(side + ' ' + structure.connection, { exact: true }).selectOption(ids[i]);
      await comparison.getByLabel(side + ' ' + structure.table, { exact: true }).fill('nullability_sync');
    }
    const chooseColumns = async (table: string, names: string[]) => {
      await compare.click();
      for (const column of names)
        await comparison.getByRole('checkbox', { name: '选择 字段 ' + column, exact: true }).check();
      await preview.click();
      await confirmed.fill(database + '.' + table);
      await comparison.getByRole('checkbox', { name: structure.syncRisk, exact: true }).check();
    };
    const nullability = async () => (await observer.query(
      "SELECT COLUMN_NAME AS name, IS_NULLABLE AS allowsNull FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'nullability_sync' " +
      "AND COLUMN_NAME IN ('required','optional') ORDER BY COLUMN_NAME"))[0];
    const readRows = async () => (await observer.query('SELECT id, `required`, `optional`, HEX(payload) AS payload FROM nullability_sync ORDER BY id'))[0];
    await chooseColumns('nullability_sync', ['required', 'optional']);
    await expect(comparison.getByText(/ALGORITHM=COPY,\s*LOCK=SHARED/).first()).toBeVisible();
    await applyStructure.click();
    await expect(comparison.getByRole('alert')).toContainText('目标字段「required」存在 NULL');
    expect(await nullability()).toEqual([{ name: 'optional', allowsNull: 'NO' }, { name: 'required', allowsNull: 'YES' }]);
    expect(await readRows()).toEqual([{ id: 0, required: null, optional: 9, payload: '00FF' }, { id: 5, required: 81, optional: 12, payload: 'FF00' }]);

    await observer.query('UPDATE nullability_sync SET `required` = 80 WHERE id = 0');
    await chooseColumns('nullability_sync', ['required', 'optional']);
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(2), { exact: true })).toBeVisible();
    expect(await nullability()).toEqual([{ name: 'optional', allowsNull: 'YES' }, { name: 'required', allowsNull: 'NO' }]);
    expect(await readRows()).toEqual([{ id: 0, required: 80, optional: 9, payload: '00FF' }, { id: 5, required: 81, optional: 12, payload: 'FF00' }]);
    await observer.query('INSERT INTO nullability_sync (`optional`) VALUES (NULL)');
    expect((await observer.query('SELECT id, `required`, `optional` FROM nullability_sync WHERE id > 5'))[0]).toEqual([{ id: 6, required: 42, optional: null }]);
    await comparison.screenshot({ path: info.outputPath('字段可空性同步回执.png') });

    const setTables = async (name: string) => {
      for (const side of [structure.source, structure.target])
        await comparison.getByLabel(side + ' ' + structure.table, { exact: true }).fill(name);
    };
    const indexState = async (table: string) => (await observer.query('SELECT INDEX_NAME AS name, INDEX_TYPE AS method, COLUMN_NAME AS columnName, SUB_PART AS prefix ' +
      'FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY INDEX_NAME, SEQ_IN_INDEX', [table]))[0];
    const originalIndexes = await indexState('capacity_sync');
    await setTables('capacity_sync');
    await chooseColumns('capacity_sync', ['title', 'payload', 'quantity', 'amount']);
    await expect(comparison.getByText(/ALGORITHM=COPY,\s*LOCK=SHARED/).first()).toBeVisible();
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(4), { exact: true })).toBeVisible();
    const readCapacity = async () => (await observer.query('SELECT id,title,HEX(payload) AS payload,quantity,amount FROM capacity_sync ORDER BY id'))[0];
    expect(await readCapacity()).toEqual([{ id: 1, title: '中文🚢 ', payload: '00FF', quantity: '4294967295', amount: '-999999999999.000100' }]);
    expect(await indexState('capacity_sync')).toEqual(originalIndexes);
    await observer.query("INSERT INTO capacity_sync VALUES (2,REPEAT('字',40),X'0000FF112233',18446744073709551615,9007199254740993.001001)");
    expect(await readCapacity()).toEqual([
      { id: 1, title: '中文🚢 ', payload: '00FF', quantity: '4294967295', amount: '-999999999999.000100' },
      { id: 2, title: '字'.repeat(40), payload: '0000FF112233', quantity: '18446744073709551615', amount: '9007199254740993.001001' },
    ]);
    await comparison.screenshot({ path: info.outputPath('字段扩容同步回执.png') });

    const limitedIndexes = await indexState('capacity_key_limit');
    await setTables('capacity_key_limit');
    await chooseColumns('capacity_key_limit', ['title']);
    await applyStructure.click();
    await expect(comparison.getByRole('alert')).toContainText('超过目标键长度上限，未发送 ALTER');
    expect(await indexState('capacity_key_limit')).toEqual(limitedIndexes);
    expect((await observer.query("SELECT CAST(CHARACTER_MAXIMUM_LENGTH AS CHAR) AS width FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='capacity_key_limit' AND COLUMN_NAME='title'"))[0]).toEqual([{ width: '30' }]);

    const originalOrderIndexes = await indexState('column_order_sync');
    await setTables('column_order_sync');
    await chooseColumns('column_order_sync', ['id', 'title', 'bonus']);
    await comparison.getByText(structure.columnOrder, { exact: true }).click();
    await expect(comparison.getByText('"title" → "bonus" → "id" → "extra_a" → "qty" → "extra_b" → "body"', { exact: true })).toBeVisible();
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(3), { exact: true })).toBeVisible();
    expect((await observer.query("SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='column_order_sync' ORDER BY ORDINAL_POSITION"))[0])
      .toEqual(['title', 'bonus', 'id', 'extra_a', 'qty', 'extra_b', 'body'].map(name => ({ name })));
    expect((await observer.query('SELECT title,bonus,id,extra_a,qty,extra_b,HEX(body) AS body FROM column_order_sync ORDER BY id'))[0]).toEqual([
      { title: '中文🚢 ', bonus: 17, id: 0, extra_a: 1, qty: 2, extra_b: 3, body: '00FF' },
      { title: '保留', bonus: 17, id: 5, extra_a: 4, qty: 5, extra_b: 6, body: 'FF00' },
    ]);
    expect(await indexState('column_order_sync')).toEqual(originalOrderIndexes);
    await observer.query('INSERT INTO column_order_sync (qty) VALUES (9)');
    expect((await observer.query('SELECT id FROM column_order_sync WHERE qty = 9'))[0]).toEqual([{ id: 900 }]);
    await comparison.screenshot({ path: info.outputPath('字段顺序同步回执.png') });

    const chooseIndexes = async (table: string, names: string[]) => {
      await setTables(table);
      await compare.click();
      for (const name of names) await comparison.getByRole('checkbox', { name: '选择 主键 / 索引 ' + name, exact: true }).check();
      await preview.click();
      await confirmed.fill(database + '.' + table);
      await comparison.getByRole('checkbox', { name: structure.syncRisk, exact: true }).check();
      await expect(comparison.getByText(structure.syncIndexChangeRisk, { exact: true })).toBeVisible();
    };
    await chooseIndexes('index_sync_child', ['ix_sync', 'ix_obsolete']);
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(2), { exact: true })).toBeVisible();
    expect((await observer.query("SELECT COLUMN_NAME AS name, COLLATION AS direction FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='index_sync_child' AND INDEX_NAME='ix_sync' ORDER BY SEQ_IN_INDEX"))[0])
      .toEqual([{ name: 'code', direction: 'A' }, { name: 'label', direction: 'D' }]);
    expect((await observer.query("SHOW INDEX FROM index_sync_child WHERE Key_name='ix_obsolete'"))[0]).toEqual([]);
    expect((await observer.query('SELECT id,code,label FROM index_sync_child ORDER BY id'))[0])
      .toEqual([{ id: 0, code: 8, label: '甲' }, { id: 9, code: 8, label: '乙' }]);

    await chooseIndexes('index_sync_parent', ['uq_code']);
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(1), { exact: true })).toBeVisible();
    expect((await observer.query("SELECT INDEX_COMMENT AS note FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='index_sync_parent' AND INDEX_NAME='uq_code'"))[0]).toEqual([{ note: '来源' }]);
    await expect(observer.query("INSERT INTO index_sync_child (code,label) VALUES(55,'孤立记录')")).rejects.toHaveProperty('code', 'ER_NO_REFERENCED_ROW_2');
    await comparison.screenshot({ path: info.outputPath('索引重建回执.png') });

    const originalAuto = await indexState('index_auto_child');
    await chooseIndexes('index_auto_child', ['ix_switch']);
    await applyStructure.click();
    await expect(comparison.getByRole('alert')).toContainText('未选支持索引被自动移除，未发送 ALTER');
    expect(await indexState('index_auto_child')).toEqual(originalAuto);
    await chooseIndexes('index_auto_child', ['ix_switch', 'fk_index_auto']);
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(2), { exact: true })).toBeVisible();
    expect((await observer.query("SHOW INDEX FROM index_auto_child WHERE Key_name='fk_index_auto'"))[0]).toEqual([]);
    await expect(observer.query("INSERT INTO index_auto_child VALUES(1,55,'孤立记录')")).rejects.toHaveProperty('code', 'ER_NO_REFERENCED_ROW_2');

    const originalGuard = await indexState('index_guard_parent');
    await chooseIndexes('index_guard_parent', ['uq_guard']);
    await applyStructure.click();
    await expect(comparison.getByRole('alert')).toContainText('入向外键「fk_index_guard」将失去完整父键索引');
    expect(await indexState('index_guard_parent')).toEqual(originalGuard);

    const originalDuplicates = await indexState('index_duplicates');
    await chooseIndexes('index_duplicates', ['ix_duplicate']);
    await applyStructure.click();
    await expect(comparison.getByText('目标数据有重复的键值，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect(await indexState('index_duplicates')).toEqual(originalDuplicates);
    expect((await observer.query('SELECT id,code FROM index_duplicates ORDER BY id'))[0]).toEqual([{ id: 1, code: 8 }, { id: 2, code: 8 }]);

    const tableNote = async (table: string) => (await observer.query('SELECT TABLE_COMMENT AS comment, ROW_FORMAT AS rowFormat ' +
      'FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?', [table]))[0];
    const commentChoice = comparison.getByRole('checkbox', { name: '选择 ' + structure.categories.tableOptions + ' COMMENT', exact: true });
    const confirmationFor = async (table: string) => {
      await preview.click();
      await confirmed.fill(database + '.' + table);
      await comparison.getByRole('checkbox', { name: structure.syncRisk, exact: true }).check();
    };
    await setTables('comment_sync');
    const originalNote = await tableNote('comment_sync');
    await chooseColumns('comment_sync', ['flag']);
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(1), { exact: true })).toBeVisible();
    expect(await tableNote('comment_sync')).toEqual(originalNote);
    expect((await observer.query('SELECT id,flag FROM comment_sync'))[0]).toEqual([{ id: 1, flag: 17 }]);

    await compare.click();
    await comparison.getByRole('checkbox', { name: '选择 字段 label', exact: true }).check();
    await commentChoice.check();
    await confirmationFor('comment_sync');
    const commentSql = await comparison.getByRole('textbox', { name: structure.syncSql, exact: true }).inputValue();
    expect(commentSql).toContain('ADD COLUMN `label`');
    expect(commentSql).toContain("COMMENT = '仓库管理员的 ''备注''");
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(2), { exact: true })).toBeVisible();
    expect(await tableNote('comment_sync')).toEqual([{ comment: nextComment, rowFormat: 'Dynamic' }]);
    expect((await observer.query('SELECT id,flag,label FROM comment_sync'))[0]).toEqual([{ id: 1, flag: 17, label: '初值' }]);
    await comparison.screenshot({ path: info.outputPath('表备注同步回执.png') });

    await setTables('comment_clear');
    await compare.click();
    await commentChoice.check();
    await confirmationFor('comment_clear');
    expect(await comparison.getByRole('textbox', { name: structure.syncSql, exact: true }).inputValue()).toContain("COMMENT = '';");
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(1), { exact: true })).toBeVisible();
    expect(await tableNote('comment_clear')).toEqual([{ comment: '', rowFormat: 'Compact' }]);
    expect((await observer.query('SELECT id FROM comment_clear'))[0]).toEqual([{ id: 3 }]);

    const checkNames = async (table: string) => (await observer.query("SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS " +
      "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND CONSTRAINT_TYPE='CHECK' ORDER BY CONSTRAINT_NAME", [table]))[0];
    const chooseChecks = async (table: string, names: string[], field?: string) => {
      await compare.click();
      for (const name of names) await comparison.getByRole('checkbox', { name: '选择 检查约束 ' + name, exact: true }).check();
      if (field) await comparison.getByRole('checkbox', { name: '选择 字段 ' + field, exact: true }).check();
      await confirmationFor(table);
      await expect(comparison.getByText(structure.syncCheckChangeRisk, { exact: true })).toBeVisible();
    };
    await setTables('check_sync');
    await chooseChecks('check_sync', ['ck_min', 'ck_bonus', 'ck_retired'], 'bonus');
    const checkSql = await comparison.getByRole('textbox', { name: structure.syncSql, exact: true }).inputValue();
    expect(checkSql).toContain('ADD COLUMN `bonus`');
    expect(checkSql).toContain((dialect === 'mysql' ? 'DROP CHECK ' : 'DROP CONSTRAINT ') + '`ck_min`, ADD CONSTRAINT `ck_min`');
    await applyStructure.click();
    await expect(comparison.getByText('目标数据不满足检查约束，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect(await checkNames('check_sync')).toEqual([{ name: 'ck_min' }, { name: 'ck_retired' }]);
    expect((await observer.query("SHOW COLUMNS FROM check_sync LIKE 'bonus'"))[0]).toEqual([]);
    expect((await observer.query('SELECT id,amount FROM check_sync ORDER BY id'))[0])
      .toEqual([{ id: 0, amount: 2 }, { id: 5, amount: 8 }, { id: 6, amount: null }]);

    await observer.query('UPDATE check_sync SET amount=5 WHERE id=0');
    await chooseChecks('check_sync', ['ck_min', 'ck_bonus', 'ck_retired'], 'bonus');
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(4), { exact: true })).toBeVisible();
    expect(await checkNames('check_sync')).toEqual([{ name: 'ck_bonus' }, { name: 'ck_min' }]);
    expect((await observer.query('SELECT id,amount,bonus FROM check_sync ORDER BY id'))[0])
      .toEqual([{ id: 0, amount: 5, bonus: 7 }, { id: 5, amount: 8, bonus: 7 }, { id: 6, amount: null, bonus: 7 }]);
    await expect(observer.query('INSERT INTO check_sync (amount) VALUES (3)')).rejects.toHaveProperty('errno', dialect === 'mysql' ? 3819 : 4025);
    await comparison.screenshot({ path: info.outputPath('检查约束同步回执.png') });

    if (dialect === 'mysql') {
      await setTables('check_enable');
      await chooseChecks('check_enable', ['ck_enabled']);
      await applyStructure.click();
      await expect(comparison.getByText(structure.syncSuccess(1), { exact: true })).toBeVisible();
      expect((await observer.query("SELECT ENFORCED AS value FROM information_schema.TABLE_CONSTRAINTS " +
        "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='check_enable' AND CONSTRAINT_NAME='ck_enabled'"))[0]).toEqual([{ value: 'NO' }]);
      await observer.query('INSERT INTO check_enable VALUES (1, -1)');
    }

    await setTables('column_drop_sync');
    await compare.click();
    await comparison.getByRole('checkbox', { name: '选择 字段 extra', exact: true }).check();
    await preview.click();
    await expect(comparison.getByText(/字段仍被索引「ix_drop_extra」/).first()).toBeVisible();
    await expect(comparison.getByText(/字段仍用于检查约束「ck_drop_extra」/).first()).toBeVisible();
    await expect(applyStructure).toHaveCount(0);
    const chooseColumnDrop = async () => {
      await compare.click();
      for (const name of ['字段 extra', '字段 bonus', '主键 / 索引 uq_drop_extra', '主键 / 索引 ix_drop_extra',
        '外键 fk_drop_extra', '检查约束 ck_drop_extra'])
        await comparison.getByRole('checkbox', { name: '选择 ' + name, exact: true }).check();
      await confirmationFor('column_drop_sync');
      await expect(comparison.getByText(structure.syncDropColumnRisk, { exact: true })).toBeVisible();
    };
    const originalColumns = (await observer.query('SHOW CREATE TABLE column_drop_sync'))[0];
    await chooseColumnDrop();
    await applyStructure.click();
    await expect(comparison.getByRole('alert')).toContainText('仍被入向外键「fk_keep_extra」引用');
    expect((await observer.query('SHOW CREATE TABLE column_drop_sync'))[0]).toEqual(originalColumns);
    await observer.query('ALTER TABLE ' + referencingTable + ' DROP FOREIGN KEY fk_keep_extra');
    await chooseColumnDrop();
    await observer.query('CREATE TRIGGER trigger_keep_extra BEFORE INSERT ON column_drop_sync FOR EACH ROW SET NEW.extra = 8');
    await applyStructure.click();
    await expect(comparison.getByRole('alert')).toContainText('目标表含触发器');
    expect((await observer.query('SHOW CREATE TABLE column_drop_sync'))[0]).toEqual(originalColumns);
    await observer.query('DROP TRIGGER trigger_keep_extra');
    await chooseColumnDrop();
    await expect(comparison.getByRole('textbox', { name: structure.syncSql, exact: true })).toHaveValue(/DROP COLUMN `extra`/);
    await applyStructure.click();
    await expect(comparison.getByText(structure.syncSuccess(6), { exact: true })).toBeVisible();
    expect(await checkNames('column_drop_sync')).toEqual([]);
    expect((await observer.query('SELECT id,bonus,HEX(payload) AS payload FROM column_drop_sync ORDER BY id'))[0])
      .toEqual([{ id: 0, bonus: 7, payload: '00FF' }, { id: 5, bonus: 7, payload: 'FF00' }]);
    expect(await indexState('column_drop_sync')).toEqual([
      { name: 'ix_survivor', method: 'BTREE', columnName: 'payload', prefix: null },
      { name: 'PRIMARY', method: 'BTREE', columnName: 'id', prefix: null },
    ]);
    await comparison.screenshot({ path: info.outputPath('删除字段同步回执.png') });

    await setTables('fk_switch_child');
    const chooseForeignKeySwap = async () => {
      await compare.click();
      await comparison.getByRole('checkbox', { name: '选择 外键 fk_switch_ref', exact: true }).check();
      await comparison.getByRole('checkbox', { name: '选择 字段 stage_flag', exact: true }).check();
      await confirmationFor('fk_switch_child');
      await expect(comparison.getByText(structure.syncReplaceForeignKeyRisk, { exact: true })).toBeVisible();
    };
    await chooseForeignKeySwap();
    const swapSql = await comparison.getByRole('textbox', { name: structure.syncSql, exact: true }).inputValue();
    expect(swapSql.match(/^ALTER TABLE /gm)).toHaveLength(2);
    expect(swapSql).toMatch(/DROP FOREIGN KEY `fk_switch_ref`,\s*ADD CONSTRAINT `tabrelio_fk_[a-f0-9]{32}`/);
    const originalForeignKey = (await observer.query('SHOW CREATE TABLE fk_switch_child'))[0];
    const originalChildRows = (await observer.query('SELECT * FROM fk_switch_child ORDER BY id'))[0];
    await applyStructure.click();
    await expect(comparison.getByText('目标数据未通过外键检查，服务器已拒绝第一条 ALTER，原外键定义保留。', { exact: true })).toBeVisible();
    expect((await observer.query('SHOW CREATE TABLE fk_switch_child'))[0]).toEqual(originalForeignKey);
    expect((await observer.query('SELECT * FROM fk_switch_child ORDER BY id'))[0]).toEqual(originalChildRows);
    await observer.query('INSERT INTO fk_switch_parent VALUES (7,2)');
    await observer.query('ALTER TABLE fk_switch_parent DROP PRIMARY KEY');

    await comparison.getByRole('button', { name: batchText.open, exact: true }).click();
    await readCatalogues();
    await filter.fill('fk_switch_');
    await batch.getByRole('button', { name: batchText.pairSame, exact: true }).click();
    for (const [table, labels] of [
      ['fk_switch_child', ['外键 fk_switch_ref', '字段 stage_flag']],
      ['fk_switch_parent', ['主键 / 索引 PRIMARY']],
    ] as const) {
      await batch.getByRole('row').filter({ hasText: table }).getByRole('button', { name: batchText.inspect, exact: true }).click();
      await compare.click();
      for (const label of labels) await comparison.getByRole('checkbox', { name: '选择 ' + label, exact: true }).check();
      await preview.click();
      await comparison.getByRole('button', { name: batchText.stage, exact: true }).click();
    }
    await expect(batch.getByText(structure.syncReplaceForeignKeyRisk, { exact: true })).toBeVisible();
    await confirmBatch();
    await expect(batch.getByText(batchText.dependency('fk_switch_parent', 'fk_switch_child', 'fk_switch_ref'), { exact: true })).toBeVisible();
    await applyBatch.click();
    await expect(batchReceipt).toContainText(batchText.batchDone);
    await expect(batchReceipt).toContainText(`${database}.fk_switch_child · ${batchText.verified}`);
    expect((await observer.query('SELECT id,legacy,region,code,stage_flag FROM fk_switch_child ORDER BY id'))[0]).toEqual([
      { id: 1, legacy: 10, region: 7, code: 1, stage_flag: 7 },
      { id: 2, legacy: 20, region: 7, code: 2, stage_flag: 7 },
      { id: 3, legacy: null, region: 7, code: null, stage_flag: 7 },
    ]);
    expect((await observer.query("SELECT CONSTRAINT_NAME AS name, REFERENCED_TABLE_NAME AS parent FROM information_schema.REFERENTIAL_CONSTRAINTS " +
      "WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='fk_switch_child'"))[0]).toEqual([{ name: 'fk_switch_ref', parent: 'fk_switch_parent' }]);
    await expect(observer.query('INSERT INTO fk_switch_child(id,region,code) VALUES (4,7,4)')).rejects.toHaveProperty('errno', 1452);
    await observer.query('UPDATE fk_switch_parent SET code=10 WHERE region=7 AND code=1');
    await observer.query('DELETE FROM fk_switch_parent WHERE region=7 AND code=2');
    expect((await observer.query('SELECT id,region,code FROM fk_switch_child ORDER BY id'))[0]).toEqual([
      { id: 1, region: 7, code: 10 }, { id: 2, region: null, code: null }, { id: 3, region: 7, code: null },
    ]);
    await batchReceipt.screenshot({ path: info.outputPath('同名外键同步回执.png') });
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await observer.end(); }
});
