import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { Locator } from '@playwright/test';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { mysqlSchemaCompareBatchProfilesZh as profileText, schemaCompareBatchZh as batchText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_MYSQL_SCHEMA_RENAME_NATIVE !== '1', '仅使用本轮跨引擎独占实例');

test('MySQL 与 MariaDB 同步异名字段、类型和所选属性，保留记录和索引', async ({}, info) => {
  test.setTimeout(120000);
  const e = process.env;
  const user = e.DBARK_TRANSFER_DATABASE ?? '', destination = e.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = e.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [e.DBARK_TRANSFER_SOURCE_PORT, e.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const dialect = e.DBARK_TRANSFER_SOURCE_DIALECT;
  if (e.DBARK_INTEGRATION_ENABLED !== '1' || e.DBARK_EXECUTABLE_PATH || e.DBARK_DEV_URL || e.DBARK_USER_DATA ||
      info.retry || info.config.workers !== 1 || dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(user) ||
      destination !== user + '_copy' || !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] ||
      ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535)) throw Error('需要本轮隔离回环实例');
  const dialects = [dialect, dialect === 'mysql' ? 'mariadb' : 'mysql'] as const;
  const { page } = ownedDesktopResources(info);
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, database, user, password });
  const source = await connect(ports[0], user);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    const right = target = await connect(ports[1], destination);
    const versions = await Promise.all([source, right].map(async connection => (await connection.query<RowDataPacket[]>('SELECT VERSION() AS version'))[0][0].version));
    for (const [index, version] of versions.entries()) expect(version).toMatch(dialects[index] === 'mysql' ? /^8\.4\./ : /^11\.4\..*MariaDB/);
    console.log(versions.join(' → '));
    const tables = ['rename_single', 'rename_bulk_a', 'rename_bulk_b', 'rename_bulk_metadata'];
    const typed = 'rename_typed';
    for (const table of tables) {
      await source.query('CREATE TABLE ?? (id INT PRIMARY KEY, new_code INT, UNIQUE KEY uq_code (new_code)) ENGINE=InnoDB', [table]);
      await right.query('CREATE TABLE ?? (id INT PRIMARY KEY, old_code INT NOT NULL DEFAULT 17 COMMENT ?, UNIQUE KEY uq_code (old_code)) ENGINE=InnoDB', [table, '保留原属性']);
      await right.query('INSERT INTO ?? VALUES (1, 23)', [table]);
    }
    await source.query('ALTER TABLE rename_bulk_a ADD CONSTRAINT fk_bulk_keep FOREIGN KEY (new_code) REFERENCES rename_bulk_b (new_code)');
    await right.query('ALTER TABLE rename_bulk_a ADD CONSTRAINT fk_bulk_keep FOREIGN KEY (old_code) REFERENCES rename_bulk_b (old_code)');
    await source.query('ALTER TABLE rename_bulk_b ADD CONSTRAINT fk_bulk_reverse FOREIGN KEY (new_code) REFERENCES rename_bulk_a (new_code)');
    await right.query('ALTER TABLE rename_bulk_b ADD CONSTRAINT fk_bulk_reverse FOREIGN KEY (old_code) REFERENCES rename_bulk_a (old_code)');
    for (const connection of [source, right]) await connection.query(
      'CREATE TABLE rename_bulk_link (id INT PRIMARY KEY, parent_code INT, KEY ix_parent (parent_code)) ENGINE=InnoDB');
    await source.query('ALTER TABLE rename_bulk_link ADD CONSTRAINT fk_bulk_add FOREIGN KEY (parent_code) REFERENCES rename_bulk_b (new_code)');
    await right.query('INSERT INTO rename_bulk_link VALUES (1,23)');
    await right.query('CREATE TABLE rename_child (id INT PRIMARY KEY, parent_code INT, CONSTRAINT fk_original FOREIGN KEY (parent_code) REFERENCES rename_single (old_code)) ENGINE=InnoDB');
    await right.query('INSERT INTO rename_child VALUES (1, 23)');
    await source.query('ALTER TABLE rename_single ADD COLUMN new_note VARCHAR(32) NOT NULL DEFAULT ? COMMENT ?', ["来源'\\值", '来源注释']);
    await right.query('ALTER TABLE rename_single ADD COLUMN old_note VARCHAR(32) DEFAULT ? COMMENT ?, ADD UNIQUE KEY uq_note (old_note)', ['目标默认值', '目标注释']);
    await source.query('ALTER TABLE rename_bulk_metadata ADD COLUMN new_rank INT NOT NULL DEFAULT 53 COMMENT ?', ['来源等级']);
    await right.query('ALTER TABLE rename_bulk_metadata ADD COLUMN old_rank SMALLINT NOT NULL DEFAULT 29 COMMENT ?', ['目标等级']);
    await source.query(`CREATE TABLE ${typed}(id INT PRIMARY KEY, new_label VARCHAR(8) DEFAULT '来源值',
      new_amount DECIMAL(8,1) NOT NULL DEFAULT 3.0) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await right.query(`CREATE TABLE ${typed}(id INT PRIMARY KEY, old_label VARCHAR(32) DEFAULT '目标值',
      old_amount DECIMAL(9,2) NOT NULL DEFAULT 9.25, UNIQUE KEY uq_label(old_label), KEY ix_amount(old_amount))
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await right.query(`INSERT INTO ${typed} VALUES (1,'留用数据',12.30)`);
    const profile = (index: number, database: string): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name: '改名 ' + dialects[index], group: '', color: '#123456', host: '127.0.0.1',
      port: ports[index], database, user, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const entry of profiles) ids.push((await window.dbark.invoke('connections.save', entry)).id);
      return ids;
    }, [profile(0, user), profile(1, destination)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    const button = (scope: Locator, name: string) => scope.getByRole('button', { name, exact: true });
    for (const [side, index] of [[text.source, 0], [text.target, 1]] as const) {
      await dialog.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await button(dialog, side + ' ' + text.readDatabases).click();
      await dialog.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(index ? destination : user);
      await button(dialog, side + ' ' + text.readTables).click();
      await dialog.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(tables[0]);
    }
    const pair = async (scope: Locator, name = 'code') => {
      await expect(scope.getByRole('group', { name: text.renameColumns, exact: true })).toBeVisible();
      await scope.getByLabel(text.renameSourceColumn, { exact: true }).selectOption('new_' + name);
      await scope.getByLabel(text.renameTargetColumn, { exact: true }).selectOption('old_' + name);
      await button(scope, text.addColumnPair).click();
    };
    const mysqlTarget = dialects[1] === 'mysql';
    const draft = async (kind: 'code' | 'note' | 'both') => {
      await button(dialog, text.start).click();
      if (kind !== 'note') await pair(dialog);
      if (kind !== 'code') {
        await pair(dialog, 'note');
        for (const attribute of ['default', 'nullable', 'comment'] as const)
          await dialog.getByRole('checkbox', { name: text.renameAttribute('new_note', attribute), exact: true }).check();
      }
      await button(dialog, text.preview).click();
    };
    const plan = async (kind: 'code' | 'note' | 'both' = mysqlTarget ? 'note' : 'both') => {
      await draft(kind);
      const sql = dialog.getByRole('textbox', { name: text.syncSql, exact: true });
      if (kind !== 'note') await expect(sql).toHaveValue(/RENAME COLUMN `old_code` TO `new_code`/);
      if (kind !== 'code') await expect(sql).toHaveValue(/CHANGE COLUMN `old_note` `new_note` varchar\(32\) NOT NULL(?: COLLATE utf8mb4_bin)? DEFAULT .+ COMMENT '来源注释',\n  ALGORITHM=INPLACE;/i);
      await dialog.getByLabel(text.syncTarget, { exact: true }).fill(destination + '.' + tables[0]);
      await dialog.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
    };
    if (mysqlTarget) {
      await draft('both');
      await expect(dialog.getByText(/MySQL 外键字段改名需独立执行/).first()).toBeVisible();
      await expect(button(dialog, text.sync)).toHaveCount(0);
      await expect(right.query('INSERT INTO rename_child VALUES (2,99)')).rejects.toMatchObject({ errno: 1452 });
      await plan('code');
      await button(dialog, text.sync).click();
      await expect(dialog.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
    }
    const codeName = mysqlTarget ? 'new_code' : 'old_code';
    await plan();
    await right.query("ALTER TABLE rename_single COMMENT='预览后变化'");
    await button(dialog, text.sync).click();
    await expect(dialog.getByRole('alert')).toContainText(/变化|重新比较/);
    expect((await right.query('SELECT ?? FROM rename_single', [codeName]))[0]).toEqual([{ [codeName]: 23 }]);
    await plan();
    await source.query('ALTER TABLE rename_single ALTER COLUMN new_note SET DEFAULT ?', ['预览后变化']);
    await button(dialog, text.sync).click();
    await expect(dialog.getByRole('alert')).toContainText('来源字段属性已变化');
    await source.query('ALTER TABLE rename_single ALTER COLUMN new_note SET DEFAULT ?', ["来源'\\值"]);
    await plan();
    await right.query('UPDATE rename_single SET old_note=NULL');
    await button(dialog, text.sync).click();
    await expect(dialog.getByRole('alert')).toContainText('old_note」存在 NULL');
    expect((await right.query('SELECT ??,old_note FROM rename_single', [codeName]))[0]).toEqual([{ [codeName]: 23, old_note: null }]);
    await right.query('UPDATE rename_single SET old_note=?', ['目标记录']);
    if (mysqlTarget) {
      await plan();
      await right.query('CREATE TABLE rename_late_child (note VARCHAR(32) COLLATE utf8mb4_bin, FOREIGN KEY (note) REFERENCES rename_single (old_note)) ENGINE=InnoDB');
      await button(dialog, text.sync).click();
      await expect(dialog.getByRole('alert')).toContainText('MySQL 外键字段改名需独立执行');
      await expect(right.query('INSERT INTO rename_late_child VALUES (?)', ['孤儿记录'])).rejects.toMatchObject({ errno: 1452 });
      await right.query('DROP TABLE rename_late_child');
    }
    await plan();
    await button(dialog, text.sync).click();
    await expect(dialog.getByText(text.syncSuccess(mysqlTarget ? 1 : 2), { exact: true })).toBeVisible();
    expect((await right.query('SELECT new_note FROM rename_single'))[0]).toEqual([{ new_note: '目标记录' }]);
    expect((await right.query("SELECT IS_NULLABLE AS nullable,COLUMN_COMMENT AS comment FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rename_single' AND COLUMN_NAME='new_note'"))[0])
      .toEqual([{ nullable: 'NO', comment: '来源注释' }]);
    expect((await right.query("SELECT REFERENCED_COLUMN_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND CONSTRAINT_NAME='fk_original'"))[0])
      .toEqual([{ parent: 'new_code' }]);
    await expect(right.query('INSERT INTO rename_child VALUES (2,99)')).rejects.toMatchObject({ errno: 1452 });

    for (const side of [text.source, text.target]) await dialog.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(typed);
    const typedPlan = async (replaceDefault: boolean) => {
      await button(dialog, text.start).click();
      await pair(dialog, 'label');
      await pair(dialog, 'amount');
      const defaultValue = dialog.getByRole('checkbox', { name: text.renameAttribute('new_amount', 'default'), exact: true });
      await expect(defaultValue).toHaveCount(0);
      for (const name of ['new_label', 'new_amount'])
        await dialog.getByRole('checkbox', { name: text.renameAttribute(name, 'type'), exact: true }).check();
      if (replaceDefault) await defaultValue.check();
      await button(dialog, text.preview).click();
      const sql = dialog.getByRole('textbox', { name: text.syncSql, exact: true });
      await expect(sql).toHaveValue(/CHANGE COLUMN `old_amount` `new_amount` DECIMAL\(8,1\)[\s\S]+ALGORITHM=COPY,\n  LOCK=SHARED;/i);
      await dialog.getByLabel(text.syncTarget, { exact: true }).fill(destination + '.' + typed);
      await dialog.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
    };
    await typedPlan(false);
    await button(dialog, text.sync).click();
    await expect(dialog.getByRole('alert')).toContainText('new_amount」的原默认值无法无损转换');
    await typedPlan(true);
    await right.query(`UPDATE ${typed} SET old_amount=12.34`);
    await button(dialog, text.sync).click();
    await expect(dialog.getByRole('alert')).toContainText('new_amount」存在无法无损存入新类型的值');
    expect((await right.query(`SELECT old_label,old_amount FROM ${typed}`))[0]).toEqual([{ old_label: '留用数据', old_amount: '12.34' }]);
    await right.query(`UPDATE ${typed} SET old_amount=12.30`);
    await typedPlan(true);
    await right.query(`CREATE TABLE typed_late_child(label VARCHAR(32) COLLATE utf8mb4_bin,
      CONSTRAINT fk_renamed_label FOREIGN KEY (label) REFERENCES ${typed}(old_label))
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await button(dialog, text.sync).click();
    await expect(dialog.getByRole('alert')).toContainText('本表配对字段仍有外键依赖');
    await expect(right.query("INSERT INTO typed_late_child VALUES ('无匹配父键')")).rejects.toMatchObject({ errno: 1452 });
    await right.query('DROP TABLE typed_late_child');
    await typedPlan(true);
    await button(dialog, text.sync).click();
    await expect(dialog.getByText(text.syncSuccess(2), { exact: true })).toBeVisible();
    await right.query(`INSERT INTO ${typed}(id) VALUES (2)`);
    expect((await right.query(`SELECT new_label,new_amount FROM ${typed} ORDER BY id`))[0])
      .toEqual([{ new_label: '留用数据', new_amount: '12.3' }, { new_label: '目标值', new_amount: '3.0' }]);
    expect((await right.query<RowDataPacket[]>(`SHOW INDEX FROM ${typed} WHERE Key_name='uq_label'`))[0])
      .toEqual([expect.objectContaining({ Column_name: 'new_label', Non_unique: 0 })]);

    await button(dialog, batchText.open).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    await button(batch, batchText.load).click();
    await batch.getByLabel(batchText.filter, { exact: true }).fill('rename_bulk_');
    await button(batch, batchText.pairSame).click();
    await button(batch, batchText.run).click();
    const label = batchText.reviewLabel(tables[1], tables[1]);
    const review = batch.getByRole('region', { name: label, exact: true });
    await review.getByRole('button', { name: new RegExp('^' + label) }).click();
    await pair(review);
    const row = (table: string) => batch.getByRole('row').filter({ has: page.getByRole('cell', { name: table, exact: true }) });
    await button(row(tables[2]), batchText.inspect).click();
    await button(dialog, text.start).click();
    await pair(dialog);
    await button(dialog, batchText.back).click();
    await button(row(tables[3]), batchText.inspect).click();
    await button(dialog, text.start).click();
    await pair(dialog, 'rank');
    for (const attribute of ['type', 'default'] as const)
      await dialog.getByRole('checkbox', { name: text.renameAttribute('new_rank', attribute), exact: true }).check();
    await button(dialog, batchText.back).click();
    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('月度重复改名');
    await button(profiles, profileText.add).click();
    await expect(profiles.getByLabel(profileText.select, { exact: true })).toHaveValue('月度重复改名');
    await button(batch, batchText.useSavedColumnPairs).click();
    await button(batch, batchText.batchPlan).click();
    const confirm = batch.getByLabel(batchText.batchConfirm, { exact: true });
    await confirm.fill(destination);
    await right.query('ALTER TABLE rename_bulk_b RENAME COLUMN old_code TO drifted_code');
    await button(profiles, profileText.apply).click();
    await expect(profiles.getByRole('alert')).toContainText(batchText.unavailableColumnPair(tables[2], 'new_code', 'old_code'));
    await expect(confirm).toHaveValue(destination);
    await right.query('ALTER TABLE rename_bulk_b RENAME COLUMN drifted_code TO old_code');
    await button(profiles, profileText.apply).click();
    await expect(profiles).toContainText(profileText.applied);
    await expect(confirm).toHaveCount(0);
    const sourceConnection = batch.getByLabel(batchText.source + ' ' + text.connection, { exact: true });
    await button(batch, batchText.swap).click();
    await expect(sourceConnection).toHaveValue(ids[1]);
    await button(batch, batchText.swap).click();
    await expect(sourceConnection).toHaveValue(ids[0]);
    await button(batch, batchText.run).click();
    const search = batch.getByLabel(batchText.reviewSearch, { exact: true });
    await search.fill(tables[1]);
    await button(batch, batchText.useSavedColumnPairs).click();
    await expect(button(batch, batchText.batchPlan)).toBeDisabled();
    await search.fill(tables[2]);
    await button(batch, batchText.useSavedColumnPairs).click();
    await search.fill(tables[3]);
    await button(batch, batchText.useSavedColumnPairs).click();
    const rankLabel = batchText.reviewLabel(tables[3], tables[3]);
    const rankReview = batch.getByRole('region', { name: rankLabel, exact: true });
    await button(rankReview, rankLabel + ' · ' + batchText.reviewSelected(1)).click();
    for (const attribute of ['type', 'default'] as const)
      await expect(rankReview.getByRole('checkbox', { name: text.renameAttribute('new_rank', attribute), exact: true })).toBeChecked();
    await search.fill('rename_bulk_link');
    const linkLabel = batchText.reviewLabel('rename_bulk_link', 'rename_bulk_link');
    const linkReview = batch.getByRole('region', { name: linkLabel, exact: true });
    await button(linkReview, linkLabel + ' · ' + batchText.reviewSelected(0)).click();
    await linkReview.getByRole('checkbox', { name: '选择 外键 fk_bulk_add', exact: true }).check();
    await button(batch, batchText.batchPlan).click();
    await expect(batch.getByText(batchText.renameReadbackAfterParent(tables[2], tables[1], 'fk_bulk_keep'), { exact: true })).toBeVisible();
    await expect(batch.getByText(batchText.renameDependency(tables[1], tables[2], 'fk_bulk_reverse'), { exact: true })).toBeVisible();
    await expect(batch.getByText(batchText.renameDependency(tables[2], 'rename_bulk_link', 'fk_bulk_add'), { exact: true })).toBeVisible();
    await confirm.fill(destination);
    await batch.getByRole('checkbox', { name: batchText.batchRisk, exact: true }).check();
    await button(batch, batchText.batchApply).click();
    await expect(batch.getByText(batchText.batchDone, { exact: true })).toBeVisible();
    await expect(batch.getByText(batchText.savedColumnPairs(1), { exact: false })).toHaveCount(0);
    expect((await right.query("SELECT CONSTRAINT_NAME AS name,COLUMN_NAME AS localColumn,REFERENCED_COLUMN_NAME AS parentColumn FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND CONSTRAINT_NAME IN ('fk_bulk_keep','fk_bulk_add','fk_bulk_reverse') ORDER BY CONSTRAINT_NAME"))[0])
      .toEqual([{ name: 'fk_bulk_add', localColumn: 'parent_code', parentColumn: 'new_code' },
        { name: 'fk_bulk_keep', localColumn: 'new_code', parentColumn: 'new_code' }, { name: 'fk_bulk_reverse', localColumn: 'new_code', parentColumn: 'new_code' }]);
    await expect(right.query('INSERT INTO rename_bulk_link VALUES (2,99)')).rejects.toMatchObject({ errno: 1452 });
    await expect(right.query('INSERT INTO rename_bulk_a (id,new_code) VALUES (3,99)')).rejects.toMatchObject({ errno: 1452 });
    await expect(right.query('INSERT INTO rename_bulk_b (id,new_code) VALUES (3,99)')).rejects.toMatchObject({ errno: 1452 });
    for (const table of [tables[0], tables[2], tables[1]]) {
      expect((await right.query('SELECT id,new_code FROM ??', [table]))[0]).toEqual([{ id: 1, new_code: 23 }]);
      const [indexes] = await right.query<RowDataPacket[]>("SHOW INDEX FROM ?? WHERE Key_name='uq_code'", [table]);
      expect(indexes).toEqual([expect.objectContaining({ Column_name: 'new_code', Non_unique: 0 })]);
      const [defaults] = await right.query<RowDataPacket[]>(`SELECT COLUMN_DEFAULT AS value FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME='new_code'`, [table]);
      expect(defaults).toEqual([{ value: '17' }]);
    }
    await right.query('INSERT INTO rename_single (id) VALUES (2)');
    expect((await right.query('SELECT new_note FROM rename_single WHERE id=2'))[0]).toEqual([{ new_note: "来源'\\值" }]);
    await right.query('INSERT INTO rename_bulk_metadata (id) VALUES (2)');
    expect((await right.query('SELECT new_rank FROM rename_bulk_metadata ORDER BY id'))[0]).toEqual([{ new_rank: 29 }, { new_rank: 53 }]);
    expect((await right.query("SELECT DATA_TYPE AS type,COLUMN_COMMENT AS comment FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='rename_bulk_metadata' AND COLUMN_NAME='new_rank'"))[0])
      .toEqual([{ type: 'int', comment: '目标等级' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    const visible = await page.getByRole('dialog').first().ariaSnapshot({ timeout: 2000 }).catch(() => '窗口已关闭');
    await info.attach('结构同步窗口', { body: visible.replaceAll(password, '已省略'), contentType: 'text/plain' });
    throw reason;
  }
  finally { await Promise.allSettled([source.end(), target?.end()]); }
});
