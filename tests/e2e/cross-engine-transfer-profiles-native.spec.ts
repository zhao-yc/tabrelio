import type { TestInfo } from '@playwright/test';
import { Client } from 'pg';
import { tableMenu } from './sidebar-table-tools-fixture';
import mysql from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { crossEngineDataCompareMenu, crossEngineStructureMenu, mysqlPostgresTransferTitle, postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresTableTransferZh as replacementText } from '../../src/shared/postgresTableTransfer';
import { crossEngineStructureProfilesZh as structureProfiles, crossEngineStructureZh as structure } from '../../src/renderer/locales/crossEngineStructure.zh-CN';
import { crossEngineTransferProfilesZh as profiles, postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { roundTripCompareProfile } from './compare-profile-file-fixture';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 PostgreSQL 和 MySQL／MariaDB 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

/** 两个原生场景共用独占回环校验。建好各自的表后才将临时连接交给对应的测试窗口。 */
function isolatedCase(info: TestInfo) {
  const pgDb = process.env.DBARK_TRANSFER_DATABASE ?? '', mysqlDb = pgDb + '_target';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
  const pgPort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), mysqlPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
    info.config.workers !== 1 || info.retry || !/^tabrelio_xfer_[a-f0-9]{12}$/.test(pgDb) || !/^[a-f0-9]{64}$/.test(password) ||
    (dialect !== 'mysql' && dialect !== 'mariadb') || pgPort === mysqlPort ||
    [pgPort, mysqlPort].some(port => !Number.isInteger(port) || port < 1025 || port > 65535)) throw Error('需要本轮独占回环数据库');
  const { page, application } = ownedDesktopResources(info);
  const login = { host: '127.0.0.1', user: pgDb, password };
  const pg = new Client({ ...login, database: pgDb, port: pgPort });
  const openNetwork = () => mysql.createConnection({ ...login, database: mysqlDb, port: mysqlPort, charset: 'utf8mb4_bin' });
  const bind = async () => {
    const logins: ConnectionProfile[] = [
      { ...login, database: pgDb, port: pgPort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
      { ...login, database: mysqlDb, port: mysqlPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
    ];
    return page.evaluate(async connections => {
      const saved: string[] = [];
      for (const connection of connections) saved.push((await window.dbark.invoke('connections.save', connection)).id);
      return saved;
    }, logins);
  };
  return { page, application, pgDb, mysqlDb, pg, openNetwork, bind };
}

test('从对象树双向打开 PostgreSQL 与 MySQL 或 MariaDB 表对并预览，不提交写入', async ({}, info) => {
  test.setTimeout(120000);
  const { page, pgDb, mysqlDb, pg, openNetwork, bind } = isolatedCase(info);
  let network: Awaited<ReturnType<typeof mysql.createConnection>> | undefined;
  try {
    await pg.connect();
    network = await openNetwork();
    await pg.query("CREATE TABLE public.tree_pg(id int PRIMARY KEY, memo varchar(32)); INSERT INTO public.tree_pg VALUES(1,'甲')");
    await network.query('CREATE TABLE tree_mysql(id int PRIMARY KEY, memo varchar(32)) ENGINE=InnoDB');
    await network.query("INSERT INTO tree_mysql VALUES(2,'乙')");
    const [pgId, networkId] = await bind();
    await page.reload();
    const pgTable = '"public"."tree_pg"', networkTable = 'tree_mysql';
    const postgres = await tableMenu(page, pgId, pgDb, pgTable);
    const mysqlSide = await tableMenu(page, networkId, mysqlDb, networkTable);
    await postgres.action('setSource');
    for (const reverse of [false, true]) {
      if (reverse) await mysqlSide.action('changeSource');
      const target = reverse ? postgres : mysqlSide;
      const transfer = reverse ? mysqlPostgresTransferTitle : postgresMysqlTransferTitle;
      const name = reverse ? pgTable : networkTable;
      const from = reverse ? networkTable : pgTable;
      const checked = async (title: string, continued = false) => {
        const dialog = page.getByRole('dialog', { name: title, exact: true });
        await expect(dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }))
          .toHaveValue(continued ? '' : from);
        await expect(dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }))
          .toHaveValue(continued ? '' : name);
        // 从比较继续时，“新增表对”的两个下拉框会重置。实际传输的是下方重新核验过的清单。
        await expect(dialog.locator('details > summary').filter({ hasText: from + ' → ' + name })).toHaveCount(1);
        await expect(dialog.getByRole('button', { name: text.remove + ' ' + name, exact: true })).toHaveCount(1);
        return dialog;
      };
      await target.action('compareData');
      const data = await checked(crossEngineDataCompareMenu);
      const compare = data.getByRole('button', { name: text.compareData, exact: true });
      const counts = data.getByRole('region', { name: text.comparisonTitle, exact: true }).getByRole('row').nth(1).getByRole('cell');
      // 不设键时按整行核对。明确选择 id 后才有按键匹配的更新计数。
      await compare.click();
      await expect(counts).toHaveText(['0', '1', '1', text.openDifferences]);
      await data.getByText(text.compareKey, { exact: true }).click();
      await data.getByRole('checkbox', { name: 'id → id', exact: true }).check();
      await compare.click();
      await expect(counts).toHaveText(['0', '1', '1', '0', text.openDifferences]);
      await data.getByRole('button', { name: text.continueComparisonTransfer, exact: true }).click();
      const continued = await checked(transfer, true);
      await expect(continued.getByText(text.comparisonTransferDraft(1, 0, 0), { exact: true })).toBeVisible();
      await continued.getByRole('button', { name: text.close, exact: true }).click();
      await target.action('compareStructure');
      const schema = await checked(crossEngineStructureMenu);
      await schema.getByRole('button', { name: structure.compare, exact: true }).click();
      await expect(schema.getByRole('region', { name: structure.title, exact: true })).toContainText(name);
      await schema.getByRole('button', { name: text.close, exact: true }).click();
      await target.action('transferData');
      const draft = await checked(transfer);
      await draft.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(draft.getByRole('region', { name: text.previewTitle, exact: true })).toContainText(text.totalRows(1));
      await draft.getByRole('button', { name: text.close, exact: true }).click();
    }
    expect((await pg.query('SELECT * FROM public.tree_pg')).rows).toEqual([{ id: 1, memo: '甲' }]);
    expect((await network.query('SELECT * FROM tree_mysql'))[0]).toEqual([{ id: 2, memo: '乙' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await network?.end(); await pg.end(); }
  await confirmOwnedDesktopExit(info);
});

test('重开窗口恢复双向核对和传输方案，目标筛选或键失效时保留原确认', async ({}, info) => {
  test.setTimeout(180000);
  const { page, application, pgDb, mysqlDb, pg, openNetwork, bind } = isolatedCase(info);
  let network: Awaited<ReturnType<typeof mysql.createConnection>> | undefined;
  try {
    await pg.connect();
    network = await openNetwork();
    await pg.query(`CREATE TABLE public.profile_pg_src (id int PRIMARY KEY, ref text, incoming_note text, region text, tag text);
      INSERT INTO public.profile_pg_src VALUES (10,'A','已归档','东区','照合'),(11,'B','应过滤','西区','照合');
      CREATE TABLE public.profile_pg_dst (id int PRIMARY KEY, memo text);
      INSERT INTO public.profile_pg_dst VALUES (1,'待回写');
      CREATE SCHEMA profile_archive;`);
    await network.query(`CREATE TABLE profile_mysql_dst (id int PRIMARY KEY, job_code varchar(30) NOT NULL, memo varchar(40),
      tag varchar(30), phase varchar(30) DEFAULT '活动', UNIQUE KEY profile_business (job_code)) ENGINE=InnoDB`);
    await network.query("INSERT INTO profile_mysql_dst VALUES (100,'A','原值','照合','活动'),(200,'B','应保留','照合','备用')");
    await network.query('CREATE TABLE profile_mysql_src (id int PRIMARY KEY, note varchar(40)) ENGINE=InnoDB');
    await network.query("INSERT INTO profile_mysql_src VALUES (1,'已回写'),(2,'不补入')");
    const ids = await bind();
    const open = async () => {
      await page.reload();
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
    };
    await open();
    const forward = page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true });
    const reverse = page.getByRole('dialog', { name: mysqlPostgresTransferTitle, exact: true });
    await forward.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await forward.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await forward.getByLabel(text.source + endpoint.database, { exact: true }).selectOption(pgDb);
    await forward.getByLabel(text.target + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await forward.getByLabel(text.source + endpoint.table, { exact: true }).selectOption('"public"."profile_pg_src"');
    await forward.getByLabel(text.target + endpoint.table, { exact: true }).selectOption('profile_mysql_dst');
    await forward.getByLabel(text.targetMode, { exact: true }).selectOption('merge');
    await forward.getByRole('button', { name: text.add, exact: true }).click();
    await forward.getByLabel(`profile_mysql_dst ref ${text.targetField}`, { exact: true }).selectOption('job_code');
    await forward.getByLabel(`profile_mysql_dst incoming_note ${text.targetField}`, { exact: true }).selectOption('memo');
    await forward.getByLabel(`profile_mysql_dst ${text.key}`, { exact: true }).selectOption('profile_business');
    const putRule = async (panel: typeof forward, label: string, column: string, value: string) => {
      const heading = panel.getByText(label, { exact: true });
      await heading.click();
      const rules = heading.locator('..').locator('form.filter-rule-form');
      await rules.getByLabel(zh.table.text009).selectOption(column);
      await rules.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await rules.getByLabel(zh.table.text011).fill(value);
      await rules.locator('button[type="submit"]').click();
    };
    await putRule(forward, text.filter, 'region', '东区');
    await putRule(forward, text.compareTargetFilter, 'phase', '活动');
    await forward.getByText(text.compareKey, { exact: true }).click();
    await forward.getByRole('checkbox', { name: 'ref → job_code', exact: true }).check();
    await forward.getByRole('checkbox', { name: 'tag → tag', exact: true }).check();

    const forwardProfiles = forward.locator('details').filter({ has: page.getByText(profiles.title, { exact: true }) });
    const reverseProfiles = reverse.locator('details').filter({ has: page.getByText(profiles.title, { exact: true }) });
    const save = async (panel: typeof forwardProfiles, name: string) => {
      const heading = panel.getByText(profiles.title, { exact: true });
      if (!await panel.getByLabel(profiles.select, { exact: true }).isVisible()) await heading.click();
      await panel.getByLabel(profiles.name, { exact: true }).fill(name);
      await panel.getByRole('button', { name: profiles.add, exact: true }).click();
      await expect(panel.getByText(profiles.saved, { exact: true })).toBeVisible();
    };
    await save(forwardProfiles, '东区归档');
    await forward.getByLabel(text.direction).selectOption('reverse');
    await reverse.getByLabel(text.mysqlSource + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await reverse.getByLabel(text.postgresTarget + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await reverse.getByLabel(text.mysqlSource + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await reverse.getByLabel(text.postgresTarget + endpoint.database, { exact: true }).selectOption(pgDb);
    await reverse.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption('profile_mysql_src');
    await reverse.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption('"public"."profile_pg_dst"');
    await reverse.getByLabel(text.targetMode, { exact: true }).selectOption('update-existing');
    await reverse.getByRole('button', { name: text.add, exact: true }).click();
    await reverse.getByLabel(`"public"."profile_pg_dst" note ${text.targetField}`, { exact: true }).selectOption('memo');
    await putRule(reverse, text.compareTargetFilter, 'memo', '待回写');
    await reverse.getByText(text.compareKey, { exact: true }).click();
    await reverse.getByRole('checkbox', { name: 'id → id', exact: true }).check();
    await reverse.getByLabel(text.targetMode, { exact: true }).selectOption('create');
    await reverse.getByLabel(text.targetSchema, { exact: true }).selectOption('profile_archive');
    await reverse.getByLabel(text.targetTableName, { exact: true }).fill('profile_shape');
    await reverse.getByRole('button', { name: text.add, exact: true }).click();
    const removeShape = reverse.getByRole('button', { name: text.remove + ' "profile_archive"."profile_shape"', exact: true });
    await expect(removeShape).toBeVisible();
    const shape = reverse.locator('details').filter({ has: page.getByRole('button', { name: text.remove + ' "profile_archive"."profile_shape"', exact: true }) });
    await putRule(shape, text.filter, 'note', '已回写');
    await reverse.getByLabel(text.targetTableName, { exact: true }).fill('profile_shape_second');
    await reverse.getByRole('button', { name: text.add, exact: true }).click();
    const newTableMode = (table: string) => reverse.getByLabel(`"profile_archive"."${table}" ${text.targetMode}`, { exact: true });
    await reverse.getByLabel(text.batchWriteMode, { exact: true }).selectOption('create-structure');
    await reverse.getByRole('button', { name: text.applyBatchWriteMode(2), exact: true }).click();
    await expect(newTableMode('profile_shape')).toHaveValue('create-structure');
    await expect(newTableMode('profile_shape_second')).toHaveValue('create-structure');
    await newTableMode('profile_shape').selectOption('create');
    await shape.getByText(text.filter, { exact: true }).click();
    await expect(shape.getByText('已回写', { exact: false })).toBeVisible();
    await newTableMode('profile_shape').selectOption('create-structure');
    await save(reverseProfiles, '月末回写');

    await open();
    await forward.getByText(profiles.title, { exact: true }).click();
    const load = async (panel: typeof forwardProfiles, name: string) => {
      await panel.getByLabel(profiles.select, { exact: true }).selectOption(name);
      await panel.getByRole('button', { name: profiles.apply, exact: true }).click();
    };
    await load(forwardProfiles, '东区归档');
    await expect(forward.getByLabel(`profile_mysql_dst ${text.key}`, { exact: true })).toHaveValue('profile_business');
    await expect(forward.getByLabel(`profile_mysql_dst incoming_note ${text.targetField}`, { exact: true })).toHaveValue('memo');
    const preview = (dialog: typeof forward) => dialog.getByRole('button', { name: text.previewTransfer, exact: true });
    const apply = (dialog: typeof forward) => dialog.getByRole('button', { name: text.applyTransfer, exact: true });
    const compare = async (dialog: typeof forward, counts: string[]) => {
      await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await expect(comparison.getByRole('row').nth(1).getByRole('cell')).toHaveText([...counts, text.openDifferences]);
    };
    await expect(apply(forward)).toHaveCount(0);
    await compare(forward, ['0', '0', '0', '1']);
    await expect(forward.getByText(text.selectedCompareKey(['job_code', 'tag']), { exact: true }).first()).toBeVisible();
    await preview(forward).click();
    await expect(forward.getByText(text.sourceRows(1), { exact: true })).toBeVisible();
    const forwardMode = forward.getByLabel('profile_mysql_dst ' + text.targetMode, { exact: true });
    await forwardMode.selectOption('replace');
    await expect(apply(forward)).toHaveCount(0);
    await preview(forward).click();
    await expect(forward.getByRole('alert')).toContainText(text.chooseReplacement);
    const replacementScope = forward.getByLabel(replacementText.targetScope, { exact: true });
    await replacementScope.selectOption('filtered');
    await forward.getByRole('button', { name: text.compareTarget, exact: true }).click();
    await expect(forward.getByRole('alert')).toContainText(text.enableTargetFilter);
    await expect(forward.getByRole('region', { name: text.comparisonTitle, exact: true })).toHaveCount(0);
    await replacementScope.selectOption('all');
    await compare(forward, ['0', '0', '1', '1']);
    await forwardMode.selectOption('merge');
    await forwardMode.selectOption('replace');
    await expect(replacementScope).toHaveValue('');
    await forwardMode.selectOption('merge');
    await expect(forward.getByLabel(`profile_mysql_dst ${text.key}`, { exact: true })).toHaveValue('profile_business');
    await compare(forward, ['0', '0', '0', '1']);

    await load(forwardProfiles, '月末回写');
    await expect(reverse.getByLabel(`"public"."profile_pg_dst" note ${text.targetField}`, { exact: true })).toHaveValue('memo');
    await compare(reverse, ['0', '1', '0', '1']);
    await expect(apply(reverse)).toHaveCount(0);
    expect((await network.query('SELECT id,memo FROM profile_mysql_dst ORDER BY id'))[0]).toEqual([
      { id: 100, memo: '原值' }, { id: 200, memo: '应保留' },
    ]);

    await load(reverseProfiles, '东区归档');
    await expect(forward.getByLabel(`profile_mysql_dst ${text.key}`, { exact: true })).toHaveValue('profile_business');
    await preview(forward).click();
    await apply(forward).click();
    await expect(forward.getByRole('status').filter({ hasText: text.committed })).toContainText(text.written(1));
    expect((await network.query('SELECT id,memo FROM profile_mysql_dst ORDER BY id'))[0]).toEqual([
      { id: 100, memo: '已归档' }, { id: 200, memo: '应保留' },
    ]);

    await load(forwardProfiles, '月末回写');
    await expect(removeShape).toBeVisible();
    await preview(reverse).click();
    await expect(apply(reverse)).toBeVisible();
    await network.query('ALTER TABLE profile_mysql_dst DROP COLUMN phase');
    await load(reverseProfiles, '东区归档');
    await expect(reverseProfiles.getByRole('alert')).toContainText('已缺少筛选字段「phase」');
    await expect(apply(reverse)).toBeVisible();
    await network.query("ALTER TABLE profile_mysql_dst ADD COLUMN phase varchar(30) DEFAULT '活动'");
    await network.query('ALTER TABLE profile_mysql_dst DROP INDEX profile_business, ADD UNIQUE KEY changed_key (job_code)');
    await load(reverseProfiles, '东区归档');
    await expect(reverseProfiles.getByRole('alert')).toContainText('匹配键「profile_business」已缺失或定义已变化');
    await expect(reverseProfiles.getByRole('button', { name: profiles.reload, exact: true })).toBeVisible();
    await expect(apply(reverse)).toBeVisible();
    await apply(reverse).click();
    await expect(reverse.getByRole('status').filter({ hasText: text.committed })).toContainText(text.created(2, 1));
    expect((await pg.query('SELECT id,memo FROM public.profile_pg_dst ORDER BY id')).rows).toEqual([{ id: 1, memo: '已回写' }]);
    expect((await pg.query('SELECT count(*) FROM profile_archive.profile_shape')).rows).toEqual([{ count: '0' }]);
    expect((await pg.query('SELECT count(*) FROM profile_archive.profile_shape_second')).rows).toEqual([{ count: '0' }]);

    await network.query('CREATE TABLE profile_mysql_structure (item_id BIGINT PRIMARY KEY, old_note VARCHAR(30), extra VARCHAR(15)) ENGINE=InnoDB');
    await network.query("INSERT INTO profile_mysql_structure VALUES (9,'来源值','不复制')");
    await pg.query(`CREATE TABLE public.profile_pg_structure (id bigint PRIMARY KEY, memo varchar(30));
      INSERT INTO public.profile_pg_structure VALUES (7,'保留原值')`);
    const openStructure = async () => {
      await page.reload();
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: crossEngineStructureMenu, exact: true })).click();
    };
    await openStructure();
    const dialog = page.getByRole('dialog', { name: crossEngineStructureMenu, exact: true });
    const compareStructure = dialog.getByRole('button', { name: structure.compare, exact: true });
    const results = dialog.getByRole('region', { name: structure.title, exact: true });
    await expect(compareStructure).toBeDisabled();
    await expect(dialog.getByLabel(text.targetMode, { exact: true })).toHaveCount(0);
    await dialog.getByLabel(structure.direction, { exact: true }).selectOption('reverse');
    await dialog.getByLabel(text.mysqlSource + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await dialog.getByLabel(text.postgresTarget + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel(text.mysqlSource + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await dialog.getByLabel(text.postgresTarget + endpoint.database, { exact: true }).selectOption(pgDb);
    await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption('profile_mysql_structure');
    await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption('"public"."profile_pg_structure"');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    const field = (name: string) => dialog.getByLabel('"public"."profile_pg_structure" ' + name + ' ' + text.targetField, { exact: true });
    await field('item_id').selectOption('id');
    await field('old_note').selectOption('memo');
    await dialog.getByLabel(structure.pairType, { exact: true }).selectOption('create-structure');
    await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption('profile_archive');
    await dialog.getByLabel(text.targetTableName, { exact: true }).fill('profile_structure_empty');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await expect(dialog.getByText(/profile_mysql_structure →.*profile_structure_empty/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: text.compareTarget, exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: text.previewTransfer, exact: true })).toHaveCount(0);

    const structurePanel = dialog.locator('details').filter({ has: page.getByText(structureProfiles.title, { exact: true }) });
    await structurePanel.getByText(structureProfiles.title, { exact: true }).click();
    await structurePanel.getByLabel(structureProfiles.name, { exact: true }).fill('跨库结构巡检');
    await structurePanel.getByRole('button', { name: structureProfiles.add, exact: true }).click();
    await expect(structurePanel.getByText(structureProfiles.saved, { exact: true })).toBeVisible();
    const structureFile = await roundTripCompareProfile(structurePanel, application, info, {
      filename: '跨库结构比较方案.json', savedName: '跨库结构巡检', importedName: '重新绑定的巡检', sourceId: ids[1], targetId: ids[0],
    });
    expect(structureFile.profile.configuration).toMatchObject({
      family: 'cross-engine', direction: 'mysql-to-postgres',
      tables: [{ fields: [{ source: 'item_id', target: 'id' }, { source: 'old_note', target: 'memo' }] }, { create: true }],
    });
    await openStructure();
    await structurePanel.getByText(structureProfiles.title, { exact: true }).click();
    await load(structurePanel, '重新绑定的巡检');
    await expect(field('old_note')).toHaveValue('memo');
    await expect(dialog.getByLabel(structure.direction, { exact: true })).toHaveValue('reverse');
    await compareStructure.click();
    await expect(results.getByText(structure.reverseSkippedCreations(1), { exact: true })).toBeVisible();
    await results.getByRole('button', { name: structure.reverseCompare, exact: true }).click();
    await expect(results.getByRole('button', { name: structure.recompare, exact: true })).toBeVisible();
    await results.getByRole('button', { name: structure.recompare, exact: true }).click();
    await expect(results.getByText(structure.reverseSkippedCreations(1), { exact: true })).toBeVisible();
    const category = results.getByLabel(structure.differenceCategory, { exact: true });
    const selectChanges = results.getByRole('button', { name: structure.selectMatchedChanges, exact: true });
    await category.selectOption('columns');
    await selectChanges.click();
    await category.selectOption('create');
    await selectChanges.click();
    await results.getByRole('button', { name: structure.previewBatchSql, exact: true }).click();
    const sql = results.getByRole('region', { name: structure.batchSqlTitle, exact: true });
    await expect(sql).toContainText('ADD COLUMN "extra"');
    await expect(sql).toContainText('CREATE TABLE "profile_archive"."profile_structure_empty"');
    await expect(sql.getByRole('button', { name: structure.applyBatch, exact: true })).toBeDisabled();
    await sql.getByLabel(structure.confirmBatchDatabase, { exact: true }).fill(pgDb);
    await sql.getByRole('button', { name: structure.applyBatch, exact: true }).click();
    await expect(dialog.getByText(structure.batchVerified(2), { exact: true })).toBeVisible();
    expect((await pg.query('SELECT id,memo,extra FROM public.profile_pg_structure')).rows).toEqual([{ id: '7', memo: '保留原值', extra: null }]);
    expect((await pg.query('SELECT count(*) FROM profile_archive.profile_structure_empty')).rows).toEqual([{ count: '0' }]);

    await load(structurePanel, '重新绑定的巡检');
    const reuse = dialog.getByRole('group', { name: profiles.reuseTitle, exact: true });
    await expect(reuse).toContainText('"profile_archive"."profile_structure_empty"');
    await expect(reuse).toContainText(profiles.reuseCompare);
    await expect(compareStructure).toBeDisabled();
    await reuse.getByRole('button', { name: profiles.reuseCancel, exact: true }).click();
    await expect(field('old_note')).toHaveValue('memo');
    await load(structurePanel, '重新绑定的巡检');
    await reuse.getByRole('button', { name: profiles.reuseApply, exact: true }).click();
    await expect(dialog.getByText(profiles.reuseReady(1), { exact: true })).toBeVisible();
    await compareStructure.click();
    const reusedTable = results.getByRole('row').filter({ has: page.getByRole('button', {
      name: `${structure.selectTable} "profile_archive"."profile_structure_empty"`, exact: true,
    }) });
    await expect(reusedTable).toBeVisible();
    await expect(reusedTable).not.toContainText(structure.targetMissing);

    await pg.query(`CREATE TABLE public.profile_mysql_forward (id int PRIMARY KEY, other varchar(16));
      CREATE TABLE profile_archive.profile_mysql_forward (id int PRIMARY KEY, stage varchar(16));
      INSERT INTO profile_archive.profile_mysql_forward VALUES (13,'不复制')`);
    await network.query('CREATE TABLE profile_mysql_forward (id INT PRIMARY KEY) ENGINE=InnoDB');
    await network.query('INSERT INTO profile_mysql_forward VALUES (17)');
    const scopedCatalogue = await page.evaluate(async ({ connectionId, database }) => {
      const source = { connectionId, database };
      return { schemas: await window.dbark.invoke('postgres.structureCompare.schemas', source),
        objects: await window.dbark.invoke('postgres.structureCompare.catalogue', { ...source, schema: 'profile_archive' }) };
    }, { connectionId: ids[0], database: pgDb });
    expect(scopedCatalogue.schemas).toEqual(expect.arrayContaining([{ name: 'public', canCreate: true }, { name: 'profile_archive', canCreate: true }]));
    expect(scopedCatalogue.schemas.some(item => item.name === 'information_schema')).toBe(false);
    expect(scopedCatalogue.objects.map(item => item.name)).toContain('"profile_archive"."profile_mysql_forward"');
    expect(scopedCatalogue.objects.every(item => item.name.startsWith('"profile_archive".'))).toBe(true);
    await openStructure();
    await dialog.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await dialog.getByLabel(text.source + endpoint.database, { exact: true }).selectOption(pgDb);
    await dialog.getByLabel(text.target + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await dialog.getByRole('button', { name: text.suggestPairs, exact: true }).click();
    const forwardPairs = dialog.getByRole('group', { name: text.suggestedPairs, exact: true });
    await expect(forwardPairs.getByRole('checkbox', { name: /profile_mysql_forward/ })).toHaveCount(0);
    await forwardPairs.getByLabel(text.suggestionSourceSchema, { exact: true }).selectOption('profile_archive');
    await forwardPairs.getByRole('checkbox', { name: '"profile_archive"."profile_mysql_forward" → profile_mysql_forward', exact: true }).check();
    await forwardPairs.getByRole('button', { name: text.addSuggestedPairs(1), exact: true }).click();
    await compareStructure.click();
    await results.getByLabel(structure.differenceCategory, { exact: true }).selectOption('columns');
    await results.getByRole('button', { name: structure.selectMatchedChanges, exact: true }).click();
    await results.getByText(structure.addMissing, { exact: true }).click();
    await results.getByRole('button', { name: structure.previewAddition, exact: true }).click();
    await expect(results.locator('pre')).toContainText('ADD COLUMN `stage`');
    await results.getByLabel(structure.confirmTarget, { exact: true }).fill(mysqlDb + '.profile_mysql_forward');
    await results.getByRole('button', { name: structure.applyAddition, exact: true }).click();
    await expect(dialog.getByText(structure.added(1), { exact: true })).toBeVisible();
    expect((await network.query('SELECT id,stage FROM profile_mysql_forward'))[0]).toEqual([{ id: 17, stage: null }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await network?.end(); await pg.end(); }
  await confirmOwnedDesktopExit(info);
});
