import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { Client } from 'pg';
import mysql from 'mysql2/promise';
import { postgresSyncKeyPredicate } from '../../src/engine/mysqlPostgresTransferKeyed';
import { mysqlPostgresColumn } from '../../src/engine/mysqlPostgresTransferRows';
import { schemaForeignKeyTemporaryName } from '../../src/engine/schemaCompareForeignKeys';
import type { Locator, TestInfo } from '@playwright/test';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { crossEngineCompareReportFormat, crossEngineCompareReportZh as reportText, type CrossEngineCompareReport } from '../../src/shared/crossEngineCompareReport';
import { crossEngineStructureReportFormat, crossEngineStructureReportZh as structureReportText,
  type CrossEngineStructureReport } from '../../src/shared/crossEngineStructureReport';
import { postgresDataCompareZh as endpoint, postgresDataSyncZh as sameSync } from '../../src/shared/postgresDataCompare';
import { mysqlDataCompareZh } from '../../src/shared/mysqlDataCompare';
import { dataSyncReceiptZh as syncReceiptText } from '../../src/shared/dataSyncReceipt';
import { dataTransferReceiptZh as transferReceiptText } from '../../src/shared/dataTransferReceipt';
import { dataSyncSqlReviewZh as sqlReviewText } from '../../src/shared/dataSyncSqlReview';
import { crossEngineDataCompareMenu, crossEngineStructureMenu, crossEngineSyncLimit, mysqlPostgresTransferTitle, postgresMysqlTransferMenu,
  postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresTableTransferZh as replacement } from '../../src/shared/postgresTableTransfer';
import { structureScriptExportZh as scriptText } from '../../src/shared/structureScriptExport';
import { structureSyncReceiptZh as receiptText } from '../../src/shared/structureSyncReceipt';
import { crossEngineDataCompareProfilesZh as compareProfiles, crossEngineTransferProfilesZh as profiles,
  postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { batchUpdateFieldsZh, dataCompareResultZh as reviewText } from '../../src/renderer/locales/dataCompareResult.zh-CN';
import { dataCompareBatchZh as batchCompareText } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { mysqlBatchSyncZh, postgresBatchSyncZh } from '../../src/renderer/locales/sqliteBatchSync.zh-CN';
import { crossEngineStructureZh as structureText } from '../../src/renderer/locales/crossEngineStructure.zh-CN';
import { tableFilterGroupsZh as filterGroups } from '../../src/renderer/locales/tableFilterGroups.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_CROSS_TRANSFER_REBIND_NATIVE !== '1', '需要两端各两套独占数据库');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

function fixture(info: TestInfo) {
  const name = process.env.DBARK_TRANSFER_DATABASE ?? '', mysqlDb = name + '_target';
  const pgAlt = name + '_alt', mysqlAlt = mysqlDb + '_alt';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
  const pgPort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), mysqlPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
      info.config.workers !== 1 || info.retry || !/^tabrelio_xfer_[a-f0-9]{12}$/.test(name) || !/^[a-f0-9]{64}$/.test(password) ||
      (dialect !== 'mysql' && dialect !== 'mariadb') || pgPort === mysqlPort ||
      [pgPort, mysqlPort].some(port => !Number.isInteger(port) || port < 1025 || port > 65535)) throw Error('需要本轮独占回环数据库');
  const { page } = ownedDesktopResources(info);
  const login = { host: '127.0.0.1', user: name, password };
  const pg = (database: string) => new Client({ ...login, port: pgPort, database });
  const network = (database: string, multipleStatements = false) => mysql.createConnection({ ...login, port: mysqlPort, database, charset: 'utf8mb4_bin', multipleStatements });
  const open = async (reverse = false, purpose: 'transfer' | 'structure' | 'data' = 'transfer') => {
    const profiles: ConnectionProfile[] = [
      { ...login, database: name, port: pgPort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
      { ...login, database: mysqlDb, port: mysqlPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
    ];
    const [pgId, mysqlId] = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const profile of profiles) ids.push((await window.dbark.invoke('connections.save', profile)).id);
      return ids;
    }, profiles);
    await page.reload();
    const menu = purpose === 'data' ? crossEngineDataCompareMenu : purpose === 'structure' ? crossEngineStructureMenu : postgresMysqlTransferMenu;
    const title = purpose === 'transfer' ? postgresMysqlTransferTitle : menu;
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: menu, exact: true })).click();
    if (reverse) await page.getByRole('dialog', { name: title, exact: true })
      .getByLabel(purpose === 'transfer' ? text.direction : structureText.direction).selectOption('reverse');
    const dialog = page.getByRole('dialog', { name: purpose === 'transfer' && reverse ? mysqlPostgresTransferTitle : title, exact: true });
    for (const [side, id, database] of reverse
      ? [[text.mysqlSource, mysqlId, mysqlDb], [text.postgresTarget, pgId, name]]
      : [[text.source, pgId, name], [text.target, mysqlId, mysqlDb]]) {
      await dialog.getByLabel(side + endpoint.connection, { exact: true }).selectOption(id);
      await dialog.getByLabel(side + endpoint.database, { exact: true }).selectOption(database);
    }
    return dialog;
  };
  return { page, name, mysqlDb, pgAlt, mysqlAlt, pg, network, open };
}

for (const reverse of [false, true]) {
  test(`同类数据比较仅更新选定字段 ${reverse ? 'MySQL族' : 'PostgreSQL'}`, async ({}, info) => {
    test.setTimeout(100000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const client = reverse ? await network(mysqlDb) : pg(name);
    const title = reverse ? mysqlDataCompareZh.title : endpoint.title;
    const columns = 'id INT PRIMARY KEY, qty INT, factor INT, total INT GENERATED ALWAYS AS (qty * factor) STORED, memo VARCHAR(30)' +
      (reverse ? ', stamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP' : '');
    const table = (side: string) => reverse ? 'same_fields_' + side : `"public"."same_fields_${side}"`;
    const query = (sql: string) => client instanceof Client ? client.query(sql) : client.query(sql);
    const read = async (side = 'right') => {
      const result = await query(`SELECT qty,factor,total,memo${reverse ? ',CAST(stamp AS CHAR) AS stamp' : ''} FROM ${table(side)}`);
      return Array.isArray(result) ? result[0] : result.rows;
    };
    try {
      if (client instanceof Client) await client.connect();
      for (const side of ['left', 'right', 'extra_left', 'extra_right']) {
        await query(`CREATE TABLE ${table(side)} (${columns})`);
        const source = side.endsWith('left'), stamp = reverse ? source ? ",'2023-04-01 00:00:00'" : ",'2023-01-01 00:00:00'" : '';
        const id = side.startsWith('extra') ? 2 : 1;
        await query(`INSERT INTO ${table(side)} (id,qty,factor,memo${reverse ? ',stamp' : ''})
          VALUES (${id},${source ? "20,3,'来源'" : "10,2,'目标'"}${stamp})`);
      }
      const cross = await open(false, 'data');
      await cross.getByRole('button', { name: text.close, exact: true }).click();
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: title, exact: true })).click();
      const modal = page.getByRole('dialog', { name: title, exact: true });
      const database = reverse ? mysqlDb : name;
      for (const [label, side] of [[endpoint.source, 'left'], [endpoint.target, 'right']]) {
        const connection = modal.getByLabel(label + endpoint.connection, { exact: true });
        await connection.selectOption({ label: reverse ? '隔离 ' + process.env.DBARK_TRANSFER_TARGET_DIALECT : '隔离 PostgreSQL' });
        await modal.getByLabel(label + endpoint.database, { exact: true }).selectOption(database);
        await modal.getByLabel(label + endpoint.table, { exact: true }).selectOption(table(side));
      }
      const makePreview = async (filtered = false) => {
        await modal.getByRole('button', { name: endpoint.run, exact: true }).click();
        if (filtered) {
          await modal.getByLabel(reviewText.changedField, { exact: true }).selectOption({ label: 'qty' });
          await modal.getByText(reviewText.valueFilter, { exact: true }).click();
          await modal.getByLabel(reviewText.valueField, { exact: true }).selectOption({ label: 'memo' });
          await modal.getByLabel(reviewText.valueSide, { exact: true }).selectOption('source');
          await modal.getByLabel(reviewText.valueQuery, { exact: true }).fill('预览后改动');
          await expect(modal.getByText(reviewText.matches(0), { exact: true })).toBeVisible();
          await modal.getByLabel(reviewText.valueSide, { exact: true }).selectOption('target');
          await expect(modal.getByText(reviewText.matches(1), { exact: true })).toBeVisible();
          await modal.getByRole('button', { name: reviewText.selectOnlyChangedField('qty'), exact: true }).click();
          await expect(modal.getByText(reviewText.matchingFieldSelected(1, 0, 0), { exact: true })).toBeVisible();
        } else {
          await modal.getByRole('checkbox', { name: new RegExp('^' + sameSync.select + ' ') }).check();
          await modal.getByRole('button', { name: endpoint.details, exact: true }).click();
          await expect(modal.getByRole('checkbox', { name: reviewText.updateField('total'), exact: true })).toHaveCount(0);
          for (const field of reverse ? ['factor', 'memo', 'stamp'] : ['factor', 'memo'])
            await modal.getByRole('checkbox', { name: reviewText.updateField(field), exact: true }).uncheck();
          await expect(modal.getByRole('checkbox', { name: reviewText.updateField('qty'), exact: true })).toBeDisabled();
        }
        await modal.getByRole('button', { name: sameSync.preview, exact: true }).click();
        await expect(modal.getByText(reviewText.updateFieldSummary(['qty']), { exact: true })).toBeVisible();
        await modal.getByLabel(sameSync.confirm, { exact: true }).fill(reverse ? `\`${database}\`.\`same_fields_right\`` : database + '.' + table('right'));
      };
      const apply = modal.getByRole('button', { name: sameSync.apply, exact: true });
      await makePreview();
      await query(`UPDATE ${table('right')} SET memo='预览后改动' WHERE id=1`);
      await apply.click();
      await expect(modal.getByRole('alert')).toContainText(reverse ? '右侧原值已变化' : '原记录已被修改、删除或替换');
      expect(await read()).toMatchObject([{ qty: 10, factor: 2, total: 20, memo: '预览后改动' }]);
      const before = await read() as { stamp?: string }[];
      await makePreview(true);
      const sqlFile = info.outputPath('同类字段同步.sql');
      await stubCrossEngineSqlSave(info, sqlFile, false, true);
      await modal.getByRole('button', { name: sqlReviewText.exportSql, exact: true }).click();
      await expect(modal.getByRole('status').filter({ hasText: sqlReviewText.exportedSql('同类字段同步.sql') })).toBeVisible();
      const sql = await readFile(sqlFile, 'utf8');
      expect(sql).toMatch(/SET ["`]qty["`] =/);
      expect(sql).not.toMatch(/SET .*["`](?:factor|memo)["`]\s*=/);
      await apply.click();
      await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
      expect(await read()).toEqual([{ qty: 20, factor: 2, total: 40, memo: '预览后改动', ...(reverse ? { stamp: before[0].stamp } : {}) }]);

      const batchText = reverse ? mysqlBatchSyncZh : postgresBatchSyncZh;
      await modal.getByRole('button', { name: batchCompareText.open, exact: true }).click();
      const overview = page.getByRole('dialog', { name: batchCompareText.title, exact: true });
      await overview.getByLabel(batchCompareText.source, { exact: true }).selectOption(table('extra_left'));
      await overview.getByLabel(batchCompareText.target, { exact: true }).selectOption(table('extra_right'));
      await overview.getByRole('button', { name: batchCompareText.add, exact: true }).click();
      const batchReview = overview.getByRole('group', { name: batchText.previewTitle, exact: true });
      const batchApply = overview.getByRole('button', { name: batchText.apply, exact: true });
      const prepareBatch = overview.getByRole('button', { name: batchText.preview, exact: true });
      const confirmation = reverse ? `\`${database}\`.\`same_fields_right\` 等 2 张表` : database + '.' + table('right') + ' 等 2 张表';
      const batchConfirm = overview.getByLabel(sameSync.confirm, { exact: true });
      const restrict = async (id: number, keep: string, skip: string[]) => {
        await batchReview.getByRole('button', { name: new RegExp('^' + batchText.details + ' "?' + id + '"?$') }).click();
        const detail = batchReview.getByRole('group', { name: batchText.detailHeading, exact: true });
        await expect(detail.getByRole('checkbox', { name: reviewText.updateField('total'), exact: true })).toHaveCount(0);
        await detail.getByRole('checkbox', { name: reviewText.updateField(keep), exact: true }).check();
        for (const field of skip) await detail.getByRole('checkbox', { name: reviewText.updateField(field), exact: true }).uncheck();
        await expect(detail.getByRole('checkbox', { name: reviewText.updateField(keep), exact: true })).toBeDisabled();
      };
      const selectBatchFields = async () => {
        await prepareBatch.click();
        await expect(batchReview).toContainText('更新 2');
        await batchReview.getByText(batchUpdateFieldsZh.batchCompareChooseUpdateFields, { exact: true }).click();
        await batchReview.getByLabel(batchUpdateFieldsZh.batchCompareAddUpdateField, { exact: true }).selectOption('memo');
        await batchReview.getByRole('button', { name: batchUpdateFieldsZh.batchCompareApplyUpdateFields(1), exact: true }).click();
        await expect(batchReview.getByText(batchUpdateFieldsZh.batchCompareRestrictedAdded(0, 2, 0), { exact: true })).toBeVisible();
        await restrict(1, 'memo', reverse ? ['factor', 'stamp'] : ['factor']);
        await restrict(2, 'qty', reverse ? ['factor', 'memo', 'stamp'] : ['factor', 'memo']);
        await batchConfirm.fill(confirmation);
      };
      await selectBatchFields();
      await query(`UPDATE ${table('extra_right')} SET factor=5 WHERE id=2`);
      await batchApply.click();
      await expect(overview.getByRole('alert')).toContainText(reverse ? '右侧原值已变化' : '原记录已被修改、删除或替换');
      expect(await read()).toMatchObject([{ qty: 20, factor: 2, total: 40, memo: '预览后改动' }]);
      expect(await read('extra_right')).toMatchObject([{ qty: 10, factor: 5, total: 50, memo: '目标' }]);

      await selectBatchFields();
      const batchFile = info.outputPath('多表所选字段.sql');
      await stubCrossEngineSqlSave(info, batchFile, false, true);
      await overview.getByRole('button', { name: sqlReviewText.exportSql, exact: true }).click();
      await expect(overview.getByRole('status').filter({ hasText: sqlReviewText.exportedSql('多表所选字段.sql') })).toBeVisible();
      const batchSql = await readFile(batchFile, 'utf8');
      expect(batchSql).toMatch(/UPDATE .*same_fields_right.* SET ["`]memo["`] =/);
      expect(batchSql).toMatch(/UPDATE .*same_fields_extra_right.* SET ["`]qty["`] =/);
      expect(batchSql).not.toMatch(/SET .*["`]factor["`]\s*=/);
      await batchApply.click();
      await expect(overview.getByRole('status').filter({ hasText: batchText.confirmed })).toBeVisible();
      expect(await read()).toMatchObject([{ qty: 20, factor: 2, total: 40, memo: '来源' }]);
      expect(await read('extra_right')).toMatchObject([{ qty: 20, factor: 5, total: 100, memo: '目标' }]);
      await expect(overview.getByRole('button', { name: batchText.previewRemaining, exact: true })).toBeEnabled();
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await client.end(); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库建表传输后保留筛选并核对已建表 ${reverse ? 'PostgreSQL' : 'InnoDB'}`, async ({}, info) => {
    test.setTimeout(150000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), prefix = reverse ? 'inspect_pg' : 'inspect_net';
    const source = prefix + '_source', shape = prefix + '_shape', copied = prefix + '_copy', empty = prefix + '_empty';
    const pgName = (table: string) => '"public"."' + table + '"';
    const sourceName = reverse ? (table: string) => table : pgName;
    const targetName = reverse ? pgName : (table: string) => table;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const sourceQuery = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetQuery = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const targetRows = async (sql: string) => reverse ? (await postgres.query(sql)).rows : (await mysql!.query(sql))[0];
      await sourceQuery(`CREATE TABLE ${sourceName(source)} (id INT PRIMARY KEY, incoming VARCHAR(32), allowed INT)`);
      await sourceQuery(`INSERT INTO ${sourceName(source)} VALUES (1,'已写入',1),(3,'范围外',0)`);
      await sourceQuery(`CREATE TABLE ${sourceName(shape)} (id INT PRIMARY KEY)`);
      const dialog = await open(reverse);
      const sourceSide = reverse ? text.mysqlSource : text.source;
      const directionTitle = reverse ? mysqlPostgresTransferTitle : postgresMysqlTransferTitle;
      const add = async (from: string, target: string, mode: 'create' | 'create-structure') => {
        await dialog.getByLabel(text.targetMode, { exact: true }).selectOption(mode);
        await dialog.getByLabel(sourceSide + endpoint.table, { exact: true }).selectOption(sourceName(from));
        if (reverse) await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
        await dialog.getByLabel(text.targetTableName, { exact: true }).fill(target);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
      };
      await add(source, copied, 'create');
      await dialog.getByLabel(`${targetName(copied)} incoming ${text.targetField}`, { exact: true }).fill('memo');
      await dialog.getByLabel(`${targetName(copied)} allowed ${text.targetField}`, { exact: true }).clear();
      const filter = dialog.getByText(text.filter, { exact: true });
      await filter.click();
      const form = filter.locator('..').locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('allowed');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill('1');
      await form.locator('button[type="submit"]').click();
      await add(shape, empty, 'create-structure');
      const compareTransferred = dialog.getByRole('button', { name: text.compareTransferred, exact: true });
      const dataResult = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const committed = dialog.getByRole('status').filter({ hasText: text.committed });
      const runTransfer = async () => {
        await dialog.getByRole('button', { name: text.previewTransfer, exact: true }).click();
        const apply = dialog.getByRole('button', { name: text.applyTransfer, exact: true });
        const alert = dialog.getByRole('alert');
        await expect(apply.or(alert).first()).toBeVisible({ timeout: 15000 });
        expect(await alert.allTextContents()).toEqual([]);
        await apply.click();
        await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toBeVisible({ timeout: 20000 });
      };
      await expect(compareTransferred).toHaveCount(0);
      await runTransfer();
      const mode = (table: string) => dialog.getByLabel(`${targetName(table)} ${text.targetMode}`, { exact: true });
      for (const table of [copied, empty]) {
        await expect(mode(table)).toHaveValue('reference');
        await expect(mode(table).locator('option:checked')).toHaveText(text.existingRead);
      }
      await expect(dialog.getByLabel(`${targetName(copied)} incoming ${text.targetField}`, { exact: true })).toHaveValue('memo');
      await expect(dialog.getByRole('button', { name: text.preview, exact: true })).toBeDisabled();
      // 核对失败时保留提交回执，恢复目标后可以用原范围重试。
      const moved = copied + '_moved';
      await targetQuery(`ALTER TABLE ${targetName(copied)} RENAME TO ${moved}`);
      await compareTransferred.click();
      await expect(dialog.getByRole('alert')).toBeVisible();
      await expect(committed).toBeVisible();
      await targetQuery(`ALTER TABLE ${targetName(moved)} RENAME TO ${copied}`);
      await compareTransferred.click();
      await expect(dataResult.getByRole('row').filter({ hasText: targetName(copied) }).getByRole('cell')).toHaveText(['1', '0', '0']);
      await expect(dataResult.getByRole('row').filter({ hasText: targetName(empty) })).toHaveCount(0);
      await expect(committed).toBeVisible();
      const compare = async () => {
        await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
        const result = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
        await expect(result.getByRole('row').filter({ hasText: targetName(copied) }).getByRole('cell')).toHaveText(['1', '0', '0']);
        await expect(result.getByRole('row').filter({ hasText: targetName(empty) }).getByRole('cell')).toHaveText(['0', '0', '0']);
      };
      await compare();
      const preset = '已建表核对 ' + prefix;
      const panel = dialog.locator('details').filter({ has: page.getByText(profiles.title, { exact: true }) });
      await panel.getByText(profiles.title, { exact: true }).click();
      await panel.getByLabel(profiles.name, { exact: true }).fill(preset);
      await panel.getByRole('button', { name: profiles.add, exact: true }).click();
      await expect(panel.getByText(profiles.saved, { exact: true })).toBeVisible();
      await page.reload();
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
      const reopened = page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true });
      await reopened.getByText(profiles.title, { exact: true }).click();
      await reopened.getByLabel(profiles.select, { exact: true }).selectOption(preset);
      await reopened.getByRole('button', { name: profiles.apply, exact: true }).click();
      await expect(page.getByRole('dialog', { name: directionTitle, exact: true })).toBeVisible();
      await expect(mode(copied)).toHaveValue('reference');
      await compare();

      await sourceQuery(`INSERT INTO ${sourceName(source)} VALUES (2,'继续写入',1)`);
      await dialog.getByLabel(text.batchWriteMode, { exact: true }).selectOption('skip-existing');
      await dialog.getByRole('button', { name: text.applyBatchWriteMode(2), exact: true }).click();
      await expect(mode(copied)).toHaveValue('skip-existing');
      await expect(mode(empty)).toHaveValue('skip-existing');
      await targetQuery(`INSERT INTO ${targetName(copied)} (id,memo) VALUES (99,'核对范围外')`);
      const targetFilter = dialog.getByText(text.compareTargetFilter, { exact: true }).first();
      await targetFilter.click();
      const targetForm = targetFilter.locator('..').locator('form.filter-rule-form');
      await targetForm.getByLabel(zh.table.text009).selectOption('id');
      await targetForm.getByLabel(zh.table.filterOperatorLabel).selectOption('<');
      await targetForm.getByLabel(zh.table.text011).fill('99');
      await targetForm.locator('button[type="submit"]').click();
      await runTransfer();
      await compareTransferred.click();
      await expect(dataResult.getByRole('row').filter({ hasText: targetName(copied) }).getByRole('cell')).toHaveText(['2', '0', '0']);
      await expect(dataResult.getByRole('row').filter({ hasText: targetName(empty) }).getByRole('cell')).toHaveText(['0', '0', '0']);
      expect(await targetRows(`SELECT id,memo FROM ${targetName(copied)} ORDER BY id`)).toEqual([
        { id: 1, memo: '已写入' }, { id: 2, memo: '继续写入' }, { id: 99, memo: '核对范围外' },
      ]);
      expect(await targetRows(`SELECT id FROM ${targetName(empty)}`)).toEqual([]);

      // 首次回执包含实际传输和仅建结构。重载工作台后重新绑定当前连接读取整表。
      await page.reload();
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
      const tasks = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true });
      const structureOnlyRow = page.locator('tr').filter({ hasText: targetName(empty) }).filter({ hasText: transferReceiptText.structures.created });
      const card = tasks.locator('article').filter({ has: structureOnlyRow });
      await card.getByText(transferReceiptText.detail, { exact: true }).click();
      await expect(card.getByRole('row').filter({ hasText: targetName(copied) })).toContainText(`${sourceName(source)} → ${targetName(copied)}`);
      await expect(card.getByRole('row').filter({ hasText: targetName(empty) })).toContainText(transferReceiptText.none);
      await card.getByRole('button', { name: transferReceiptText.review, exact: true }).click();
      const binding = page.getByRole('dialog', { name: transferReceiptText.review, exact: true });
      await binding.getByLabel(transferReceiptText.reviewSource, { exact: true }).selectOption({ index: 1 });
      await binding.getByLabel(transferReceiptText.reviewTarget, { exact: true }).selectOption({ index: 1 });
      await binding.getByRole('button', { name: transferReceiptText.openReview, exact: true }).click();
      const history = page.getByRole('dialog', { name: crossEngineDataCompareMenu, exact: true });
      const field = history.getByLabel(`${targetName(copied)} incoming ${text.targetField}`, { exact: true });
      await expect(field).toBeEnabled();
      await expect(history.getByText(`${sourceName(shape)} → ${targetName(empty)}`, { exact: true })).toHaveCount(0);
      await expect(field).toHaveValue('');
      await field.selectOption('memo');
      await history.getByText(text.compareKey, { exact: true }).click();
      await history.getByLabel(`${targetName(copied)} ${text.compareTargetKey}`, { exact: true }).selectOption({ index: 1 });
      await history.getByRole('button', { name: text.compareData, exact: true }).click();
      const historical = history.getByRole('region', { name: text.comparisonTitle, exact: true });
      const historicalTable = historical.getByRole('row').filter({ hasText: targetName(copied) });
      await expect(historicalTable.getByRole('cell')).toHaveText(['2', '1', '1', '0', text.openDifferences]);
      await expect(history.getByRole('button', { name: text.compareSyncPreview, exact: true })).toHaveCount(0);
      await expect(history.getByRole('button', { name: text.continueComparisonResultTransfer, exact: true })).toHaveCount(0);
      await historicalTable.getByRole('button', { name: text.openDifferences, exact: true }).click();
      await expect(history.getByRole('button', { name: reportText.saveTable, exact: true })).toBeVisible();
      const audit = await saveCrossEngineReport(history, historical.getByRole('button', { name: reportText.save, exact: true }), info, '历史跨库核对');
      expect(audit.tables[0]).toMatchObject({ source: sourceName(source), target: targetName(copied),
        keyColumns: [{ source: 'id', target: 'id' }], differences: [
          { side: 'source', source: ['3', '范围外'] }, { side: 'target', target: ['99', '核对范围外'] },
        ] });
      expect(audit.tables[0].filter).toBeUndefined();
      expect(audit.tables[0].targetFilter).toBeUndefined();
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库传输方案确认后沿用已建表及原筛选 ${reverse ? 'PostgreSQL' : 'InnoDB'}`, async ({}, info) => {
    test.setTimeout(150000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), prefix = reverse ? 'reuse_pg' : 'reuse_net';
    const source = prefix + '_source', target = prefix + '_target', reference = prefix + '_structure', pending = prefix + '_pending';
    const pgName = (table: string) => '"public"."' + table + '"';
    const targetName = reverse ? pgName : (table: string) => table;
    const sourceName = reverse ? source : pgName(source);
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const sourceQuery = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetQuery = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const targetRows = async (sql: string) => reverse ? (await postgres.query(sql)).rows : (await mysql!.query(sql))[0];
      await sourceQuery(`CREATE TABLE ${sourceName} (id INT PRIMARY KEY, incoming VARCHAR(32))`);
      await sourceQuery(`INSERT INTO ${sourceName} VALUES (1,'来源旧记录'),(2,'应同步'),(3,'应过滤')`);
      await targetQuery(`CREATE VIEW ${targetName(target)} AS SELECT 99 AS id, CAST(NULL AS CHAR(32)) AS memo`);
      await targetQuery(`CREATE TABLE ${targetName(reference)} (id INT PRIMARY KEY, memo VARCHAR(32))`);
      const dialog = await open(reverse);
      const sourceId = await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.connection, { exact: true }).inputValue();
      const targetId = await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.connection, { exact: true }).inputValue();
      const preset = '跨库阶段复用 ' + prefix;
      await page.evaluate(async ({ preset, reverse, sourceName, targetDatabase, sourceDatabase, sourceId, targetId, names }) => {
        const fields = [{ source: 'id', target: 'id' }, { source: 'incoming', target: 'memo' }];
        await window.dbark.invoke('crossEngineTransferProfiles.mutate', { kind: 'add', profile: { name: preset, configuration: {
          ...(reverse ? { direction: 'mysql-to-postgres' as const } : {}),
          source: { connectionId: sourceId, database: sourceDatabase }, target: { connectionId: targetId, database: targetDatabase },
          tables: [{ source: sourceName, target: names[0], fields, mode: 'create', filter: { mode: 'all', rules: [{ column: 'id', operator: '<=', value: '2' }] } },
            ...names.slice(1).map(target => ({ source: sourceName, target, fields, mode: 'create-structure' as const }))],
        } } });
      }, { preset, reverse, sourceName, sourceDatabase: reverse ? mysqlDb : name, targetDatabase: reverse ? name : mysqlDb,
        sourceId, targetId, names: [target, reference, pending].map(targetName) });
      const panel = dialog.locator('details').filter({ has: page.getByText(profiles.title, { exact: true }) });
      await panel.getByText(profiles.title, { exact: true }).click();
      await panel.getByLabel(profiles.select, { exact: true }).selectOption(preset);
      const load = panel.getByRole('button', { name: profiles.apply, exact: true });
      const reuse = dialog.getByRole('group', { name: profiles.reuseTitle, exact: true });
      await load.click();
      await expect(panel.getByRole('alert')).toBeVisible();
      await expect(reuse).toHaveCount(0);
      await targetQuery(`DROP VIEW ${targetName(target)}`);
      await targetQuery(`CREATE TABLE ${targetName(target)} (id INT PRIMARY KEY, memo VARCHAR(32))`);
      await targetQuery(`INSERT INTO ${targetName(target)} VALUES (1,'保留原值')`);

      await load.click();
      await expect(reuse).toContainText(targetName(target));
      await expect(reuse).toContainText(profiles.reuseReference);
      await expect(reuse).not.toContainText(targetName(pending));
      const accept = reuse.getByRole('button', { name: profiles.reuseApply, exact: true });
      await expect(accept).toBeDisabled();
      await reuse.getByLabel(profiles.reuseMode, { exact: true }).selectOption('skip-existing');
      await targetQuery(`CREATE TABLE ${targetName(pending)} (id INT PRIMARY KEY, memo VARCHAR(32))`);
      await accept.click();
      await expect(reuse.getByRole('alert')).toContainText(profiles.reuseChanged);
      await targetQuery(`DROP TABLE ${targetName(pending)}`);
      await accept.click();
      await expect(dialog.getByText(profiles.reuseReady(2), { exact: true })).toBeVisible();
      const mode = (table: string) => dialog.getByLabel(`${targetName(table)} ${text.targetMode}`, { exact: true });
      await expect(mode(target)).toHaveValue('skip-existing');
      await expect(mode(reference)).toHaveValue('reference');
      await expect(mode(pending)).toHaveValue('create-structure');
      await expect(dialog.getByLabel(`${targetName(target)} incoming ${text.targetField}`, { exact: true })).toHaveValue('memo');
      expect(await targetRows(`SELECT id,memo FROM ${targetName(target)}`)).toEqual([{ id: 1, memo: '保留原值' }]);
      await dialog.getByRole('button', { name: text.previewTransfer, exact: true }).click();
      const apply = dialog.getByRole('button', { name: text.applyTransfer, exact: true });
      const alert = dialog.getByRole('alert');
      await expect(apply.or(alert).first()).toBeVisible({ timeout: 12000 });
      expect(await alert.allTextContents()).toEqual([]);
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toBeVisible();
      expect(await targetRows(`SELECT id,memo FROM ${targetName(target)} ORDER BY id`)).toEqual([
        { id: 1, memo: '保留原值' }, { id: 2, memo: '应同步' },
      ]);
      expect(await targetRows(`SELECT id FROM ${targetName(reference)}`)).toEqual([]);
      expect(await targetRows(`SELECT id FROM ${targetName(pending)}`)).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库结构配对沿用到数据传输并先建空表 ${reverse ? 'PostgreSQL' : 'InnoDB'}`, async ({}, info) => {
    test.setTimeout(150000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), prefix = reverse ? 'handoff_pg' : 'handoff_net';
    const source = prefix + '_source', sourceNew = prefix + '_new', existing = prefix + '_existing', missing = prefix + '_missing';
    const parent = prefix + '_parent';
    const pgName = (table: string) => '"public"."' + table + '"';
    const targetName = reverse ? pgName : (table: string) => table;
    const sourceName = reverse ? (table: string) => table : pgName;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const sourceQuery = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetQuery = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const targetRows = async (sql: string) => reverse ? (await postgres.query(sql)).rows : (await mysql!.query(sql))[0];
      await sourceQuery(`CREATE TABLE ${sourceName(source)} (id INT PRIMARY KEY, incoming_note VARCHAR(32), shadow_value INT)`);
      await sourceQuery(`INSERT INTO ${sourceName(source)} VALUES (1,'异名字段',999)`);
      await sourceQuery(`CREATE TABLE ${sourceName(parent)} (id INT PRIMARY KEY)`);
      await sourceQuery(`INSERT INTO ${sourceName(parent)} VALUES (5)`);
      await targetQuery(`CREATE TABLE ${targetName(parent)} (id INT PRIMARY KEY)`);
      await targetQuery(`INSERT INTO ${targetName(parent)} VALUES (5),(6)`);
      await sourceQuery(`CREATE TABLE ${sourceName(sourceNew)} (id INT PRIMARY KEY, remark VARCHAR(32), parent_id INT NOT NULL,
        CONSTRAINT ${prefix}_parent_fk FOREIGN KEY (parent_id) REFERENCES ${sourceName(parent)}(id))`);
      await sourceQuery(`INSERT INTO ${sourceName(sourceNew)} VALUES (2,'留到数据传输',5),(3,'筛选排除',5)`);
      await targetQuery(`CREATE TABLE ${targetName(existing)} (id INT PRIMARY KEY, memo VARCHAR(32),
        generated_value INT GENERATED ALWAYS AS (id+1) STORED)`);
      await targetQuery(`INSERT INTO ${targetName(existing)} (id,memo) VALUES (7,'保留')`);

      const dialog = await open(reverse, 'structure');
      const sourceSide = reverse ? text.mysqlSource : text.source, targetSide = reverse ? text.postgresTarget : text.target;
      const sourceTable = dialog.getByLabel(sourceSide + endpoint.table, { exact: true });
      await sourceTable.selectOption(sourceName(source));
      await dialog.getByLabel(targetSide + endpoint.table, { exact: true }).selectOption(targetName(existing));
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const mapping = (field: string) => `${targetName(existing)} ${field} ${text.targetField}`;
      await dialog.getByLabel(mapping('incoming_note'), { exact: true }).selectOption('memo');
      await dialog.getByLabel(mapping('shadow_value'), { exact: true }).selectOption('generated_value');
      await dialog.getByLabel(structureText.pairType, { exact: true }).selectOption('create-structure');
      await sourceTable.selectOption(sourceName(sourceNew));
      if (reverse) await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
      await dialog.getByLabel(text.targetTableName, { exact: true }).fill(missing);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByRole('button', { name: text.includeParents, exact: true }).click();
      await expect(dialog.getByRole('status')).toContainText(text.parentsAdded(0, 1));

      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      await expect(result.getByRole('button', { name: `${structureText.selectTable} ${targetName(missing)}`, exact: true })).toBeVisible();
      await targetQuery(`CREATE TABLE ${targetName(missing)} (id INT PRIMARY KEY)`);
      await dialog.getByRole('button', { name: structureText.continueToTransfer, exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('已被占用');
      await expect(result).toBeVisible();
      await expect(dialog.getByLabel(mapping('shadow_value'), { exact: true })).toHaveValue('generated_value');
      await targetQuery(`DROP TABLE ${targetName(missing)}`);
      await dialog.getByRole('button', { name: structureText.continueToTransfer, exact: true }).click();

      const transfer = page.getByRole('dialog', { name: reverse ? mysqlPostgresTransferTitle : postgresMysqlTransferTitle, exact: true });
      await expect(transfer.getByRole('status')).toContainText(structureText.transferDraftReady(3, 1));
      await expect(transfer.getByLabel(mapping('incoming_note'), { exact: true })).toHaveValue('memo');
      await expect(transfer.getByLabel(mapping('shadow_value'), { exact: true })).toHaveValue('');
      const mode = (table: string) => transfer.getByLabel(`${targetName(table)} ${text.targetMode}`, { exact: true });
      await expect(mode(existing)).toHaveValue('append');
      await expect(mode(missing)).toHaveValue('create-structure');
      await expect(mode(parent)).toHaveValue('reference');
      await expect(transfer.getByRole('button', { name: text.applyTransfer, exact: true })).toHaveCount(0);
      expect(await targetRows(`SELECT id,memo FROM ${targetName(existing)}`)).toEqual([{ id: 7, memo: '保留' }]);

      await mode(missing).selectOption('create');
      const destination = transfer.locator('details').filter({ has: page.getByRole('button', { name: text.remove + ' ' + targetName(missing), exact: true }) });
      await destination.getByText(text.filter, { exact: true }).click();
      const filterForm = destination.locator('form.filter-rule-form');
      await filterForm.getByLabel(zh.table.text009).selectOption('id');
      await filterForm.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await filterForm.getByLabel(zh.table.text011).fill('2');
      await filterForm.locator('button[type="submit"]').click();
      await transfer.getByRole('button', { name: structureText.compare, exact: true }).click();
      await expect(transfer.getByText(structureText.creationRequiresTransfer, { exact: true })).toBeVisible();
      const compared = transfer.getByRole('region', { name: structureText.title, exact: true });
      await compared.getByRole('button', { name: `${structureText.selectTable} ${targetName(missing)}`, exact: true }).click();
      await compared.getByText(structureText.createMissing, { exact: true }).click();
      await compared.getByRole('checkbox', { name: structureText.createTable(missing), exact: true }).check();
      await compared.getByRole('button', { name: structureText.previewCreation, exact: true }).click();
      const apply = compared.getByRole('button', { name: structureText.applyCreation, exact: true });
      await expect(apply).toBeDisabled();
      await compared.getByLabel(structureText.confirmTarget, { exact: true }).fill(reverse ? name + '.public.' + missing : mysqlDb + '.' + missing);
      await apply.click();
      await expect(mode(missing)).toHaveValue('append');
      await expect(mode(parent)).toHaveValue('reference');
      expect(await targetRows(`SELECT * FROM ${targetName(missing)}`)).toEqual([]);
      await transfer.getByRole('button', { name: text.preview, exact: true }).click();
      await transfer.getByRole('button', { name: text.apply, exact: true }).click();
      await expect(transfer.getByRole('status').filter({ hasText: text.committed })).toContainText(text.totalRows(2));
      expect(await targetRows(`SELECT id,memo,generated_value FROM ${targetName(existing)} ORDER BY id`)).toEqual([
        { id: 1, memo: '异名字段', generated_value: 2 }, { id: 7, memo: '保留', generated_value: 8 },
      ]);
      expect(await targetRows(`SELECT id,remark,parent_id FROM ${targetName(missing)}`)).toEqual([{ id: 2, remark: '留到数据传输', parent_id: 5 }]);
      expect(await targetRows(`SELECT id FROM ${targetName(parent)} ORDER BY id`)).toEqual([{ id: 5 }, { id: 6 }]);
      await expect(targetQuery(`UPDATE ${targetName(missing)} SET parent_id = 99 WHERE id = 2`))
        .rejects.toMatchObject({ code: reverse ? '23503' : 'ER_NO_REFERENCED_ROW_2' });
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

test('跨库同步删除 PostgreSQL 独有字段前复核整批依赖', async ({}, info) => {
  test.setTimeout(150000);
  const { name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), tables = ['drop_first', 'drop_second'];
  const qualified = (table: string) => '"public"."' + table + '"';
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    for (const table of tables) {
      await mysql.query(`CREATE TABLE ${table} (id INT PRIMARY KEY, keep_value INT NOT NULL, incoming INT) ENGINE=InnoDB`);
      await postgres.query(`CREATE TABLE ${qualified(table)} (
        id INTEGER PRIMARY KEY, "old value" TEXT NOT NULL DEFAULT '旧值', keep_value INTEGER NOT NULL CHECK (keep_value > 0),
        indexed_value TEXT, guarded INTEGER, generated_value INTEGER GENERATED ALWAYS AS (guarded + 1) STORED, sequence_value SERIAL
      )`);
      await postgres.query(`CREATE INDEX ON ${qualified(table)} (indexed_value)`);
      await postgres.query(`INSERT INTO ${qualified(table)} (id, keep_value, indexed_value, guarded) VALUES (1, 7, '保留', 9)`);
    }
    const dialog = await open(true);
    for (const table of tables) {
      await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption(qualified(table));
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
    }
    const result = dialog.getByRole('region', { name: structureText.title, exact: true });
    const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
    const preview = async () => {
      await compare.click();
      await expect(result).toBeVisible();
      await result.getByText(structureText.syncFields, { exact: true }).click();
      const drop = result.getByRole('checkbox', { name: structureText.dropColumn('old value'), exact: true });
      await expect(drop).toBeVisible();
      for (const protectedField of ['indexed_value', 'guarded', 'generated_value', 'sequence_value']) {
        await expect(result.getByRole('checkbox', { name: structureText.dropColumn(protectedField), exact: true })).toHaveCount(0);
      }
      const select = result.getByRole('button', { name: structureText.selectMatchedChanges, exact: true });
      await select.click();
      await result.getByText(structureText.syncFields, { exact: true }).click();
      await expect(drop).not.toBeChecked();
      await result.getByLabel(structureText.differenceCategory).selectOption('drop-column');
      await select.click();
      await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
      const review = result.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
      await expect(review.locator('pre')).toHaveCount(2);
      await expect(review.locator('pre').first()).toContainText('DROP COLUMN "old value" RESTRICT');
      await review.getByLabel(structureText.confirmBatchDatabase).fill(name);
      const apply = review.getByRole('button', { name: structureText.applyBatch, exact: true });
      await expect(apply).toBeDisabled();
      await review.getByRole('checkbox', { name: structureText.confirmDropColumns, exact: true }).check();
      await expect(apply).toBeEnabled();
      return { review, apply };
    };
    const before = await preview();
    const script = info.outputPath('删除字段审阅.sql');
    await stubCrossEngineSqlSave(info, script);
    await before.review.getByRole('button', { name: structureText.exportReview, exact: true }).click();
    await expect(dialog.getByText(structureText.exportedReview('删除字段审阅.sql'), { exact: true })).toBeVisible();
    const exported = await readFile(script, 'utf8');
    expect(exported).toContain('DROP COLUMN "old value" RESTRICT');
    expect(exported.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);

    await postgres.query(`CREATE VIEW public.guard_drop AS SELECT "old value" FROM ${qualified(tables[1])}`);
    await before.apply.click();
    const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
    await expect(receipt.getByRole('alert')).toContainText('两端表结构已变化');
    for (const table of tables)
      expect((await postgres.query(`SELECT "old value" FROM ${qualified(table)}`)).rows).toEqual([{ 'old value': '旧值' }]);

    await postgres.query('DROP VIEW public.guard_drop');
    await (await preview()).apply.click();
    await expect(receipt.getByRole('status')).toContainText(structureText.batchVerified(2));
    await expect(receipt.getByText(structureText.droppedColumns(1), { exact: true })).toHaveCount(2);
    for (const table of tables) {
      expect((await postgres.query(`SELECT * FROM ${qualified(table)}`)).rows).toEqual([
        { id: 1, keep_value: 7, indexed_value: '保留', guarded: 9, generated_value: 10, sequence_value: 1, incoming: null },
      ]);
      const indexes = await postgres.query('SELECT indexname FROM pg_catalog.pg_indexes WHERE schemaname=$1 AND tablename=$2 ORDER BY indexname', ['public', table]);
      expect(indexes.rows.map(row => row.indexname)).toEqual([table + '_indexed_value_idx', table + '_pkey']);
      await expect(postgres.query(`UPDATE ${qualified(table)} SET keep_value = 0`)).rejects.toMatchObject({ code: '23514' });
    }

    await postgres.query(`ALTER TABLE ${qualified(tables[0])} ADD COLUMN "old value" TEXT DEFAULT '待清理'`);
    await compare.click();
    await result.locator('summary').filter({ hasText: structureText.syncFields }).click();
    await result.getByRole('checkbox', { name: structureText.dropColumn('old value'), exact: true }).check();
    await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
    const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
    await result.getByLabel(structureText.confirmTarget).fill(name + '.public.' + tables[0]);
    await expect(apply).toBeDisabled();
    await result.getByRole('checkbox', { name: structureText.confirmDropColumns, exact: true }).check();
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: structureText.droppedColumns(1) })).toBeVisible();
    await expect(postgres.query(`SELECT "old value" FROM ${qualified(tables[0])}`)).rejects.toMatchObject({ code: '42703' });
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

test('跨库即时删除 InnoDB 独有字段前复核整批依赖', async ({}, info) => {
  test.skip(process.env.DBARK_CROSS_TRANSFER_RENAME_NATIVE !== '1', '需要独占目标实例及完整视图目录权限');
  test.setTimeout(150000);
  const { name, mysqlDb, mysqlAlt, pg, network, open } = fixture(info);
  const postgres = pg(name), tables = ['instant_drop_a', 'instant_drop_b'];
  const maria = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb';
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await mysql.query('CREATE TABLE instant_drop_parent (id INT PRIMARY KEY) ENGINE=InnoDB');
    await mysql.query('INSERT INTO instant_drop_parent VALUES (7)');
    for (const table of tables) {
      await postgres.query(`CREATE TABLE public.${table} (id INT PRIMARY KEY, keep_value INT NOT NULL)`);
      await mysql.query(`CREATE TABLE ${table} (
        id INT PRIMARY KEY, \`old value\` VARCHAR(20) NOT NULL DEFAULT '待清理', old_extra INT DEFAULT 5,
        keep_value INT NOT NULL, parent_id INT NOT NULL, indexed_value INT, checked_value INT, base_value INT,
        generated_value INT GENERATED ALWAYS AS (base_value + 1) STORED,
        KEY retained_index (indexed_value),
        CONSTRAINT ${table}_fk FOREIGN KEY (parent_id) REFERENCES instant_drop_parent(id),
        CONSTRAINT ${table}_check CHECK (checked_value > 0)
      ) ENGINE=InnoDB`);
      await mysql.query(`INSERT INTO ${table} (id,keep_value,parent_id,indexed_value,checked_value,base_value) VALUES (1,9,7,11,13,15)`);
    }
    const identity = async () => (await mysql!.query(`SELECT NAME, CAST(TABLE_ID AS CHAR) AS id
      FROM information_schema.${maria ? 'INNODB_SYS_TABLES' : 'INNODB_TABLES'}
      WHERE NAME IN (?,?) ORDER BY NAME`, tables.map(table => mysqlDb + '/' + table)))[0];
    const before = await identity();
    const dialog = await open();
    for (const table of tables) {
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(`"public"."${table}"`);
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
    }
    const result = dialog.getByRole('region', { name: structureText.title, exact: true });
    const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
    const operations = result.locator('summary').filter({ hasText: new RegExp(`^(?:${structureText.syncFields}|${structureText.dropExtra})$`) });
    const preview = async () => {
      await compare.click();
      await operations.click();
      await expect(result.getByRole('checkbox', { name: structureText.dropColumn('old value'), exact: true })).not.toBeChecked();
      for (const field of ['parent_id', 'indexed_value', 'checked_value', 'base_value', 'generated_value'])
        await expect(result.getByRole('checkbox', { name: structureText.dropColumn(field), exact: true })).toHaveCount(0);
      await result.getByLabel(structureText.differenceCategory).selectOption('drop-column');
      await result.getByRole('button', { name: structureText.selectMatchedChanges, exact: true }).click();
      await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
      const review = result.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
      const sql = review.locator('pre');
      await expect(sql).toHaveCount(2);
      for (const statement of await sql.allTextContents())
        expect(statement).toContain('DROP COLUMN `old value`,\n  DROP COLUMN `old_extra`,\n  ALGORITHM=INSTANT');
      await review.getByLabel(structureText.confirmBatchDatabase).fill(mysqlDb);
      const apply = review.getByRole('button', { name: structureText.applyBatch, exact: true });
      await expect(apply).toBeDisabled();
      await review.getByRole('checkbox', { name: structureText.confirmDropColumns, exact: true }).check();
      return { review, apply };
    };
    const initial = await preview();
    const script = info.outputPath('InnoDB 即时删列审阅.sql');
    await stubCrossEngineSqlSave(info, script);
    await initial.review.getByRole('button', { name: structureText.exportReview, exact: true }).click();
    await expect(dialog.getByText(structureText.exportedReview('InnoDB 即时删列审阅.sql'), { exact: true })).toBeVisible();
    const exported = await readFile(script, 'utf8');
    expect(exported).toContain('DROP COLUMN `old value`');
    expect(exported.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
    await mysql.query(`CREATE VIEW \`${mysqlAlt}\`.instant_drop_guard AS SELECT \`old value\` FROM \`${mysqlDb}\`.${tables[1]}`);
    await initial.apply.click();
    const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
    await expect(receipt.getByRole('alert')).toContainText('目标表被视图引用');
    for (const table of tables) expect((await mysql.query(`SELECT \`old value\`,old_extra FROM ${table}`))[0])
      .toEqual([{ 'old value': '待清理', old_extra: 5 }]);
    await mysql.query(`DROP VIEW \`${mysqlAlt}\`.instant_drop_guard`);
    await (await preview()).apply.click();
    await expect(receipt.getByRole('status')).toContainText(structureText.batchVerified(2));
    await expect(receipt.getByText(structureText.droppedColumns(2), { exact: true })).toHaveCount(2);
    expect(await identity()).toEqual(before);
    for (const table of tables) {
      expect((await mysql.query(`SELECT * FROM ${table}`))[0]).toEqual([
        { id: 1, keep_value: 9, parent_id: 7, indexed_value: 11, checked_value: 13, base_value: 15, generated_value: 16 },
      ]);
      await expect(mysql.query(`UPDATE ${table} SET parent_id = 99`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
      await expect(mysql.query(`UPDATE ${table} SET checked_value = 0`)).rejects.toBeDefined();
    }
    await mysql.query(`ALTER TABLE ${tables[0]} ADD COLUMN \`old value\` INT DEFAULT 17, ALGORITHM=INSTANT`);
    await compare.click();
    await operations.click();
    await result.getByRole('checkbox', { name: structureText.dropColumn('old value'), exact: true }).check();
    await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
    const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
    await result.getByLabel(structureText.confirmTarget).fill(mysqlDb + '.' + tables[0]);
    await expect(apply).toBeDisabled();
    await result.getByRole('checkbox', { name: structureText.confirmDropColumns, exact: true }).check();
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: structureText.droppedColumns(1) })).toBeVisible();
    await expect(mysql.query(`SELECT \`old value\` FROM ${tables[0]}`)).rejects.toMatchObject({ code: 'ER_BAD_FIELD_ERROR' });
    expect(await identity()).toEqual(before);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

for (const postgresTarget of [false, true]) {
  test(`跨库删除目标独有普通索引并保留原表依赖 ${postgresTarget ? 'PostgreSQL' : 'InnoDB'}`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const prefix = postgresTarget ? 'index_cleanup_pg' : 'index_cleanup_net';
    const postgres = pg(name), tables = [prefix + '_a', prefix + '_b'];
    const qualified = (table: string) => '"public"."' + table + '"';
    const oldIndex = (table: string) => table + '_old';
    const keepIndex = (table: string) => table + '_keep';
    const protectedIndex = (table: string) => table + '_protected';
    const targetSql = (table: string) => postgresTarget ? qualified(table) : table;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      if (!postgresTarget) {
        await mysql.query('CREATE TABLE index_cleanup_parent (id INT PRIMARY KEY) ENGINE=InnoDB');
        await mysql.query('INSERT INTO index_cleanup_parent VALUES (7), (9)');
      }
      for (const table of tables) {
        const columns = 'id INT PRIMARY KEY, candidate_value INT NOT NULL, keep_value INT NOT NULL, protected_value INT NOT NULL';
        await mysql.query(`CREATE TABLE ${table} (${columns}${postgresTarget ? ', wanted INT' : ''},
          INDEX ${keepIndex(table)} (keep_value)) ENGINE=InnoDB`);
        await postgres.query(`CREATE TABLE ${qualified(table)} (${columns}${postgresTarget ? '' : ', wanted INTEGER'})`);
        await postgres.query(`CREATE INDEX ${keepIndex(table)} ON ${qualified(table)} (keep_value)`);
        if (postgresTarget) {
          await postgres.query(`CREATE INDEX ${oldIndex(table)} ON ${qualified(table)} (candidate_value)`);
          await postgres.query(`CREATE INDEX ${protectedIndex(table)} ON ${qualified(table)} (protected_value)`);
          await postgres.query(`ALTER TABLE ${qualified(table)} CLUSTER ON ${protectedIndex(table)}`);
          await postgres.query(`INSERT INTO ${qualified(table)} VALUES (1, 7, 11, 9)`);
        } else {
          await mysql.query(`ALTER TABLE ${table} ADD INDEX ${oldIndex(table)} (candidate_value),
            ADD INDEX ${protectedIndex(table)} (protected_value),
            ADD CONSTRAINT ${table}_fk FOREIGN KEY (protected_value) REFERENCES index_cleanup_parent(id)`);
          await mysql.query(`INSERT INTO ${table} VALUES (1, 7, 11, 9)`);
        }
      }
      const dialog = await open(postgresTarget);
      for (const table of tables) {
        await dialog.getByLabel((postgresTarget ? text.mysqlSource : text.source) + endpoint.table, { exact: true })
          .selectOption(postgresTarget ? table : qualified(table));
        await dialog.getByLabel((postgresTarget ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetSql(table));
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
      }
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const preview = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result).toBeVisible();
        const select = result.getByRole('button', { name: structureText.selectMatchedChanges, exact: true });
        await select.click();
        await result.locator('summary').filter({ hasText: structureText.syncFields }).click();
        await expect(result.getByRole('checkbox', { name: new RegExp('^' + structureText.dropIndex(oldIndex(tables[0]))) })).not.toBeChecked();
        for (const retained of [keepIndex(tables[0]), protectedIndex(tables[0])])
          await expect(result.getByRole('checkbox', { name: new RegExp('^' + structureText.dropIndex(retained)) })).toHaveCount(0);
        await result.getByLabel(structureText.differenceCategory).selectOption('drop-index');
        await select.click();
        await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
        const review = result.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
        await expect(review.locator('pre')).toHaveCount(2);
        await expect(review.locator('pre').first()).toContainText(postgresTarget ?
          `DROP INDEX "public"."${oldIndex(tables[0])}" RESTRICT` : `DROP INDEX \`${oldIndex(tables[0])}\``);
        await review.getByLabel(structureText.confirmBatchDatabase).fill(postgresTarget ? name : mysqlDb);
        const apply = review.getByRole('button', { name: structureText.applyBatch, exact: true });
        await expect(apply).toBeDisabled();
        await review.getByRole('checkbox', { name: structureText.confirmDropIndexes, exact: true }).check();
        return { review, apply };
      };
      const indexes = async (table: string) => postgresTarget ?
        (await postgres.query('SELECT indexname FROM pg_catalog.pg_indexes WHERE schemaname=$1 AND tablename=$2 ORDER BY indexname', ['public', table])).rows
          .map(row => row.indexname as string) :
        ((await mysql!.query('SELECT DISTINCT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY INDEX_NAME',
          [mysqlDb, table]))[0] as { INDEX_NAME: string }[]).map(row => row.INDEX_NAME);

      const first = await preview();
      const path = info.outputPath('删除索引审阅.sql');
      await stubCrossEngineSqlSave(info, path);
      await first.review.getByRole('button', { name: structureText.exportReview, exact: true }).click();
      await expect(dialog.getByText(structureText.exportedReview('删除索引审阅.sql'), { exact: true })).toBeVisible();
      const script = await readFile(path, 'utf8');
      expect(script).toContain('删除索引须在应用内锁定目标表');
      expect(script.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);

      if (postgresTarget) await postgres.query(`ALTER TABLE ${qualified(tables[1])} CLUSTER ON ${oldIndex(tables[1])}`);
      else await mysql.query(`ALTER TABLE ${tables[1]} ADD CONSTRAINT new_fk FOREIGN KEY (candidate_value) REFERENCES index_cleanup_parent(id)`);
      await first.apply.click();
      const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
      await expect(receipt.getByRole('alert')).toContainText('两端表结构已变化');
      for (const table of tables) expect(await indexes(table)).toContain(oldIndex(table));
      if (postgresTarget) await postgres.query(`ALTER TABLE ${qualified(tables[1])} CLUSTER ON ${protectedIndex(tables[1])}`);
      else await mysql.query(`ALTER TABLE ${tables[1]} DROP FOREIGN KEY new_fk`);
      await (await preview()).apply.click();
      await expect(receipt.getByRole('status')).toContainText(structureText.batchVerified(2));
      await expect(receipt.getByText(structureText.droppedIndexes(1), { exact: true })).toHaveCount(2);
      for (const table of tables) {
        expect((await indexes(table)).sort()).toEqual([keepIndex(table), protectedIndex(table), postgresTarget ? table + '_pkey' : 'PRIMARY'].sort());
        const query = `SELECT * FROM ${targetSql(table)} ORDER BY id`;
        expect(postgresTarget ? (await postgres.query(query)).rows : (await mysql.query(query))[0]).toEqual([
          { id: 1, candidate_value: 7, keep_value: 11, protected_value: 9, wanted: null },
        ]);
        if (!postgresTarget)
          await expect(mysql.query(`UPDATE ${table} SET protected_value=99`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
      }
      const table = tables[0];
      if (postgresTarget) await postgres.query(`CREATE INDEX ${oldIndex(table)} ON ${qualified(table)} (candidate_value)`);
      else await mysql.query(`ALTER TABLE ${table} ADD INDEX ${oldIndex(table)} (candidate_value)`);
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      await result.locator('summary').filter({ hasText: new RegExp(structureText.dropExtraIndexes + '|' + structureText.syncFields) }).click();
      await result.getByRole('checkbox', { name: new RegExp('^' + structureText.dropIndex(oldIndex(table))) }).check();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      await result.getByLabel(structureText.confirmTarget).fill(postgresTarget ? name + '.public.' + table : mysqlDb + '.' + table);
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      await expect(apply).toBeDisabled();
      await result.getByRole('checkbox', { name: structureText.confirmDropIndexes, exact: true }).check();
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: structureText.droppedIndexes(1) })).toBeVisible();
      expect(await indexes(table)).not.toContain(oldIndex(table));
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const postgresTarget of [false, true]) {
  test(`跨库删除目标独有外键及 CHECK 保留现有键和原值 ${postgresTarget ? 'PostgreSQL' : 'InnoDB'}`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const prefix = postgresTarget ? 'check_cleanup_pg' : 'check_cleanup_net';
    const parent = prefix + '_parent', tables = [prefix + '_a', prefix + '_b'];
    const postgres = pg(name);
    const qualified = (table: string) => '"public"."' + table + '"';
    const targetSql = (table: string) => postgresTarget ? qualified(table) : table;
    const oldCheck = (table: string) => table + '_old_chk';
    const oldForeign = (table: string) => table + '_old_fk';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    const change = (sql: string) => postgresTarget ? postgres.query(sql) : mysql!.query(sql);
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified(parent)} (id INT PRIMARY KEY)`);
      await mysql.query(`CREATE TABLE ${parent} (id INT PRIMARY KEY) ENGINE=InnoDB`);
      await change(`INSERT INTO ${targetSql(parent)} VALUES (7), (9)`);
      for (const table of tables) {
        const fields = 'id INT PRIMARY KEY, keep_parent INT NOT NULL, old_parent INT NOT NULL, score INT NOT NULL, legacy_score INT NOT NULL';
        const kept = (parentSql: string) => `CONSTRAINT ${table}_keep_fk FOREIGN KEY (keep_parent) REFERENCES ${parentSql}(id),
          CONSTRAINT ${table}_keep_chk CHECK (score > 0)`;
        const extra = (parentSql: string) => `, CONSTRAINT ${oldForeign(table)} FOREIGN KEY (old_parent) REFERENCES ${parentSql}(id) ON UPDATE CASCADE,
          CONSTRAINT ${oldCheck(table)} CHECK (legacy_score > 0)`;
        await postgres.query(`CREATE TABLE ${qualified(table)} (${fields}, ${kept(qualified(parent))}${postgresTarget ? extra(qualified(parent)) : ''})`);
        await postgres.query(`CREATE INDEX ${table}_keep_idx ON ${qualified(table)}(keep_parent)`);
        await postgres.query(`CREATE INDEX ${table}_old_idx ON ${qualified(table)}(old_parent)`);
        await mysql.query(`CREATE TABLE ${table} (${fields}, INDEX ${table}_keep_idx(keep_parent), INDEX ${table}_old_idx(old_parent),
          ${kept(parent)}${postgresTarget ? '' : extra(parent)}) ENGINE=InnoDB`);
        await change(`INSERT INTO ${targetSql(table)} VALUES (1, 7, 9, 3, 5)`);
      }

      const indexes = async (table: string) => postgresTarget ?
        (await postgres.query('SELECT indexname AS name FROM pg_catalog.pg_indexes WHERE schemaname=$1 AND tablename=$2 ORDER BY indexname', ['public', table])).rows :
        (await mysql!.query('SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY INDEX_NAME', [mysqlDb, table]))[0];
      const constraints = async (table: string) => {
        const rows = postgresTarget ? (await postgres.query(`SELECT c.conname AS name FROM pg_catalog.pg_constraint c
          WHERE c.conrelid=$1::regclass AND c.contype IN ('c','f') ORDER BY c.conname`, [qualified(table)])).rows :
          (await mysql!.query(`SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
            WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND CONSTRAINT_TYPE IN ('CHECK','FOREIGN KEY') ORDER BY CONSTRAINT_NAME`, [mysqlDb, table]))[0];
        return (rows as { name: string }[]).map(row => row.name);
      };
      const before = await Promise.all(tables.map(indexes));
      const dialog = await open(postgresTarget);
      for (const table of tables) {
        await dialog.getByLabel((postgresTarget ? text.mysqlSource : text.source) + endpoint.table, { exact: true })
          .selectOption(postgresTarget ? table : qualified(table));
        await dialog.getByLabel((postgresTarget ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetSql(table));
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
      }
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
      const preview = async () => {
        await compare.click();
        await expect(result).toBeVisible();
        const select = result.getByRole('button', { name: structureText.selectMatchedChanges, exact: true });
        await expect(select).toBeDisabled();
        await result.getByLabel(structureText.differenceCategory).selectOption('drop-constraint');
        await select.click();
        await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
        const review = result.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
        await expect(review.locator('pre')).toHaveCount(2);
        await expect(review.locator('pre').first()).toContainText(oldForeign(tables[0]));
        await expect(review.locator('pre').first()).toContainText(oldCheck(tables[0]));
        await expect(review.locator('pre').first()).not.toContainText(tables[0] + '_keep');
        await review.getByLabel(structureText.confirmBatchDatabase).fill(postgresTarget ? name : mysqlDb);
        const apply = review.getByRole('button', { name: structureText.applyBatch, exact: true });
        await expect(apply).toBeDisabled();
        await review.getByRole('checkbox', { name: structureText.confirmDropConstraints, exact: true }).check();
        return { apply, review };
      };
      const initial = await preview();
      const path = info.outputPath('删除约束审阅.sql');
      await stubCrossEngineSqlSave(info, path);
      await initial.review.getByRole('button', { name: structureText.exportReview, exact: true }).click();
      await expect(dialog.getByText(structureText.exportedReview('删除约束审阅.sql'), { exact: true })).toBeVisible();
      const script = await readFile(path, 'utf8');
      expect(script).toContain('删除约束须在应用内锁定目标表');
      expect(script.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);

      const dropCheck = postgresTarget || process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb' ? 'DROP CONSTRAINT' : 'DROP CHECK';
      await change(`ALTER TABLE ${targetSql(tables[1])} ${dropCheck} ${oldCheck(tables[1])}`);
      await change(`ALTER TABLE ${targetSql(tables[1])} ADD CONSTRAINT ${oldCheck(tables[1])} CHECK (legacy_score > 1)`);
      await initial.apply.click();
      const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
      await expect(receipt.getByRole('alert')).toContainText('两端表结构已变化');
      for (const table of tables) expect(await constraints(table)).toContain(oldForeign(table));

      await (await preview()).apply.click();
      await expect(receipt.getByRole('status')).toContainText(structureText.batchVerified(2));
      await expect(receipt.getByText(structureText.droppedForeignKeys(1), { exact: true })).toHaveCount(2);
      await expect(receipt.getByText(structureText.droppedChecks(1), { exact: true })).toHaveCount(2);
      expect(await Promise.all(tables.map(indexes))).toEqual(before);
      for (const table of tables) {
        expect(await constraints(table)).toEqual([table + '_keep_chk', table + '_keep_fk']);
        const sql = `SELECT * FROM ${targetSql(table)}`;
        expect(postgresTarget ? (await postgres.query(sql)).rows : (await mysql.query(sql))[0]).toEqual([
          { id: 1, keep_parent: 7, old_parent: 9, score: 3, legacy_score: 5 },
        ]);
        await change(`UPDATE ${targetSql(table)} SET old_parent=99, legacy_score=-1`);
        await expect(change(`UPDATE ${targetSql(table)} SET keep_parent=99`)).rejects.toBeDefined();
        await expect(change(`UPDATE ${targetSql(table)} SET score=0`)).rejects.toBeDefined();
      }

      const table = tables[0];
      await change(`ALTER TABLE ${targetSql(table)} ADD CONSTRAINT ${oldCheck(table)} CHECK (legacy_score > -10)`);
      await compare.click();
      await result.locator('summary').filter({ hasText: structureText.dropExtraConstraints }).click();
      await result.getByRole('checkbox', { name: new RegExp('^' + structureText.dropCheck(oldCheck(table))) }).check();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      await result.getByLabel(structureText.confirmTarget).fill(postgresTarget ? name + '.public.' + table : mysqlDb + '.' + table);
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      await expect(apply).toBeDisabled();
      await result.getByRole('checkbox', { name: structureText.confirmDropConstraints, exact: true }).check();
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: structureText.droppedChecks(1) })).toBeVisible();
      expect(await constraints(table)).toEqual([table + '_keep_chk', table + '_keep_fk']);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

test('跨库批量改名 PostgreSQL 配对字段保留记录及父子依赖并刷新传输清单', async ({}, info) => {
  test.setTimeout(150000);
  const { name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name);
  const parent = 'rename_pair_parent', child = 'rename_pair_child';
  const qualified = (table: string) => '"public"."' + table + '"';
  const parentSql = qualified(parent), childSql = qualified(child);
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await mysql.query(`CREATE TABLE ${parent} (
      id INT PRIMARY KEY, item_code INT NOT NULL DEFAULT 8, CONSTRAINT rename_code_key UNIQUE (item_code)
    ) ENGINE=InnoDB`);
    await mysql.query(`CREATE TABLE ${child} (id INT PRIMARY KEY, item_ref INT NOT NULL,
      CONSTRAINT rename_owner_fk FOREIGN KEY (item_ref) REFERENCES ${parent}(item_code)) ENGINE=InnoDB`);
    await postgres.query(`CREATE TABLE ${parentSql} (
      id INT PRIMARY KEY, old_code INTEGER NOT NULL DEFAULT 4, CONSTRAINT rename_code_key UNIQUE (old_code)
    )`);
    await postgres.query(`CREATE TABLE ${childSql} (id INT PRIMARY KEY, old_ref INTEGER NOT NULL CHECK (old_ref > 0),
      twice INTEGER GENERATED ALWAYS AS (old_ref * 2) STORED,
      CONSTRAINT rename_owner_fk FOREIGN KEY (old_ref) REFERENCES ${parentSql}(old_code))`);
    await postgres.query(`CREATE INDEX rename_ref_idx ON ${childSql} (old_ref)`);
    await postgres.query(`CREATE VIEW public.rename_pair_view AS SELECT id, old_ref FROM ${childSql}`);
    await postgres.query(`INSERT INTO ${parentSql} VALUES (1,7)`);
    await postgres.query(`INSERT INTO ${childSql}(id,old_ref) VALUES (10,7)`);
    const nativeIdentity = async () => (await postgres.query(`SELECT c.relname AS name, c.oid::text, pg_relation_filenode(c.oid)::text AS file
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=ANY($1) ORDER BY c.relname`,
    [[parent, child, 'rename_code_key', 'rename_ref_idx', 'rename_pair_view']])).rows;
    const before = await nativeIdentity();
    const dialog = await open(true);
    for (const [table, source, target] of [[parent, 'item_code', 'old_code'], [child, 'item_ref', 'old_ref']]) {
      await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption(qualified(table));
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${qualified(table)} ${source} ${text.targetField}`, { exact: true }).selectOption(target);
    }
    const matchKey = dialog.getByLabel(parentSql + ' ' + text.key, { exact: true });
    await dialog.getByLabel(parentSql + ' ' + text.targetMode, { exact: true }).selectOption('merge');
    await matchKey.selectOption('rename_code_key');
    await dialog.getByText(text.compareKey, { exact: true }).first().click();
    await dialog.getByRole('checkbox', { name: 'item_code → old_code', exact: true }).check();
    const filterHeading = dialog.getByText(text.compareTargetFilter, { exact: true }).first();
    await filterHeading.click();
    const filterForm = filterHeading.locator('..').locator('form.filter-rule-form');
    await filterForm.getByLabel(zh.table.text009).selectOption('old_code');
    await filterForm.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await filterForm.getByLabel(zh.table.text011).fill('7');
    await filterForm.locator('button[type="submit"]').click();

    const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
    const result = dialog.getByRole('region', { name: structureText.title, exact: true });
    const preview = async () => {
      await compare.click();
      await expect(result).toBeVisible();
      const select = result.getByRole('button', { name: structureText.selectMatchedChanges, exact: true });
      await select.click();
      await result.locator('summary').filter({ hasText: structureText.syncFields }).click();
      await expect(result.getByRole('checkbox', { name: structureText.renameColumn('old_code', 'item_code'), exact: true })).not.toBeChecked();
      await result.getByRole('button', { name: structureText.clearMatchedChanges, exact: true }).click();
      await result.getByLabel(structureText.differenceCategory).selectOption('columns');
      await select.click();
      await result.getByLabel(structureText.differenceCategory).selectOption('rename-column');
      await select.click();
      await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
      const review = result.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
      await expect(review.locator('pre').first()).toContainText('ALTER COLUMN "old_code" SET DEFAULT 8');
      await expect(review.locator('pre').last()).toContainText('RENAME COLUMN "old_ref" TO "item_ref"');
      await review.getByLabel(structureText.confirmBatchDatabase).fill(name);
      return review;
    };
    const initial = await preview();
    const script = info.outputPath('字段改名审阅.sql');
    await stubCrossEngineSqlSave(info, script);
    await initial.getByRole('button', { name: structureText.exportReview, exact: true }).click();
    await expect(dialog.getByText(structureText.exportedReview('字段改名审阅.sql'), { exact: true })).toBeVisible();
    const exported = await readFile(script, 'utf8');
    const defaultAt = exported.indexOf('ALTER COLUMN "old_code" SET DEFAULT 8');
    expect(defaultAt).toBeGreaterThanOrEqual(0);
    expect(exported.indexOf('RENAME COLUMN "old_code" TO "item_code"')).toBeGreaterThan(defaultAt);
    expect(exported.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);

    await postgres.query(`ALTER TABLE ${childSql} ADD COLUMN item_ref INTEGER`);
    await initial.getByRole('button', { name: structureText.applyBatch, exact: true }).click();
    const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
    await expect(receipt.getByRole('alert')).toContainText('两端表结构已变化');
    expect((await postgres.query(`SELECT old_code FROM ${parentSql}`)).rows).toEqual([{ old_code: 7 }]);
    await compare.click();
    await result.getByRole('button', { name: structureText.selectTable + ' ' + childSql, exact: true }).click();
    await expect(result.getByText('来源字段名已被目标字段或其它配对使用', { exact: true })).toBeVisible();
    await postgres.query(`ALTER TABLE ${childSql} DROP COLUMN item_ref`);

    await (await preview()).getByRole('button', { name: structureText.applyBatch, exact: true }).click();
    await expect(receipt.getByRole('status')).toContainText(structureText.batchVerified(2));
    await expect(receipt.getByText(structureText.renamedColumns(1), { exact: true })).toHaveCount(2);
    await expect(dialog.getByLabel(`${parentSql} item_code ${text.targetField}`, { exact: true })).toHaveValue('item_code');
    await expect(dialog.getByLabel(`${childSql} item_ref ${text.targetField}`, { exact: true })).toHaveValue('item_ref');
    await expect(matchKey).toHaveValue('rename_code_key');
    await expect(dialog.getByText(text.selectedCompareKey(['item_code']), { exact: true })).toBeVisible();
    await expect(filterHeading.locator('..')).toContainText('item_code');
    expect(await nativeIdentity()).toEqual(before);
    expect((await postgres.query(`SELECT item_code FROM ${parentSql}`)).rows).toEqual([{ item_code: 7 }]);
    expect((await postgres.query(`SELECT item_ref,twice FROM ${childSql}`)).rows).toEqual([{ item_ref: 7, twice: 14 }]);
    expect((await postgres.query('SELECT * FROM public.rename_pair_view')).rows).toEqual([{ id: 10, old_ref: 7 }]);
    await expect(postgres.query(`INSERT INTO ${childSql} (id,item_ref) VALUES (11,99)`)).rejects.toMatchObject({ code: '23503' });
    expect((await postgres.query(`INSERT INTO ${parentSql}(id) VALUES (2) RETURNING item_code`)).rows).toEqual([{ item_code: 8 }]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

test('反向单表结构改名刷新共用 PostgreSQL 来源的多个配对', async ({}, info) => {
  test.setTimeout(120000);
  const { name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), source = '"public"."rename_shared_source"', tables = ['rename_destination_a', 'rename_destination_b'];
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await postgres.query(`CREATE TABLE ${source} (id INTEGER PRIMARY KEY, old_qty INTEGER NOT NULL)`);
    await postgres.query(`INSERT INTO ${source} VALUES (1,7),(2,9)`);
    for (const table of tables) {
      await mysql.query(`CREATE TABLE ${table} (id INT PRIMARY KEY, quantity INT NOT NULL) ENGINE=InnoDB`);
      await mysql.query(`INSERT INTO ${table} VALUES (1,7),(2,8)`);
    }
    const dialog = await open();
    for (const table of tables) {
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(source);
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${table} old_qty ${text.targetField}`, { exact: true }).selectOption('quantity');
      const pair = dialog.getByLabel(`${table} old_qty ${text.targetField}`, { exact: true }).locator('xpath=ancestor::details[1]');
      await pair.getByText(text.compareKey, { exact: true }).click();
      await pair.getByRole('checkbox', { name: 'old_qty → quantity', exact: true }).check();
    }
    const headings = dialog.getByText(text.filter, { exact: true });
    for (let index = 0; index < tables.length; index++) {
      const heading = headings.nth(index);
      await heading.click();
      const form = heading.locator('..').locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('old_qty');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill('7');
      await form.locator('button[type="submit"]').click();
      const target = dialog.getByText(text.compareTargetFilter, { exact: true }).nth(index);
      await target.click();
      const targetForm = target.locator('..').locator('form.filter-rule-form');
      await targetForm.getByLabel(zh.table.text009).selectOption('quantity');
      await targetForm.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await targetForm.getByLabel(zh.table.text011).fill('7');
      await targetForm.locator('button[type="submit"]').click();
    }
    await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
    const data = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
    await data.getByRole('button', { name: text.compareStructureFromData, exact: true }).click();
    const result = dialog.getByRole('region', { name: structureText.title, exact: true });
    await result.getByLabel(structureText.reverseCompareScope).selectOption('0');
    await result.getByRole('button', { name: structureText.reverseCompare, exact: true }).click();
    await expect(result.getByText(`${tables[0]} → ${source}`, { exact: true })).toBeVisible();
    await result.locator('summary').filter({ hasText: structureText.renameColumns }).click();
    await result.getByRole('checkbox', { name: structureText.renameColumn('old_qty', 'quantity'), exact: true }).check();
    await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
    await result.getByLabel(structureText.confirmTarget).fill(name + '.public.rename_shared_source');
    await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
    await expect(dialog.getByRole('status').filter({ hasText: structureText.renamedColumns(1) })).toBeVisible();
    for (const [index, table] of tables.entries()) {
      await expect(dialog.getByLabel(`${table} quantity ${text.targetField}`, { exact: true })).toHaveValue('quantity');
      await expect(headings.nth(index).locator('..')).toContainText('quantity');
    }
    const recompare = dialog.getByRole('button', { name: structureText.compareAfterSync, exact: true });
    await postgres.query(`ALTER TABLE ${source} RENAME TO rename_shared_source_moved`);
    await recompare.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('status').filter({ hasText: structureText.renamedColumns(1) })).toBeVisible();
    await postgres.query('ALTER TABLE public.rename_shared_source_moved RENAME TO rename_shared_source');
    await recompare.click();
    const afterRename: CrossEngineStructureReport = JSON.parse(await saveCrossEngineReportFile(dialog,
      result.getByRole('button', { name: structureReportText.save, exact: true }), info, '反向改名后重比', structureReportText, 1));
    expect(afterRename.tables[0]).toMatchObject({ source: tables[0], target: source });
    expect(afterRename.tables[0].columns).toEqual([]);
    await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
    const renamed = result.getByRole('table', { name: structureText.columnDifferences }).getByRole('row').filter({ hasText: 'quantity' });
    await expect(renamed.getByRole('cell').nth(2).getByText('quantity', { exact: true })).toBeVisible();
    await expect(renamed.getByRole('cell').last()).toHaveText(structureText.same);
    const compareData = dialog.getByRole('button', { name: text.compareDataAfterStructure, exact: true });
    await compareData.click();
    const afterData: CrossEngineCompareReport = JSON.parse(await saveCrossEngineReportFile(dialog,
      data.getByRole('button', { name: reportText.save, exact: true }), info, '反向改名后数据核对', reportText, 2));
    expect(afterData.tables.map(table => table.target)).toEqual(tables);
    for (const table of afterData.tables) {
      expect(table).toMatchObject({ source, equal: 1, sourceOnly: 0, targetOnly: 0,
        keyColumns: [{ source: 'quantity', target: 'quantity' }],
        filter: { rules: [{ column: 'quantity', value: '7' }] },
        targetFilter: { rules: [{ column: 'quantity', value: '7' }] } });
    }
    await expect(dialog.getByRole('status').filter({ hasText: structureText.renamedColumns(1) })).toBeVisible();
    expect((await postgres.query(`SELECT quantity FROM ${source} ORDER BY id`)).rows).toEqual([{ quantity: 7 }, { quantity: 9 }]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

test('跨库批量结构同步后从回执沿用数据配对和双侧筛选', async ({}, info) => {
  test.setTimeout(120000);
  const { name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), tables = ['structure_data_first', 'structure_data_second'];
  const pgTable = (table: string) => `"public"."${table}"`;
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    for (const table of tables) {
      await postgres.query(`CREATE TABLE ${pgTable(table)} (id INT PRIMARY KEY, pg_code INT);
        COMMENT ON TABLE ${pgTable(table)} IS '回执核对';
        INSERT INTO ${pgTable(table)} VALUES (1,7),(2,11)`);
      await mysql.query(`CREATE TABLE ${table} (id INT PRIMARY KEY, net_code INT) ENGINE=InnoDB`);
      await mysql.query(`INSERT INTO ${table} VALUES (1,8),(3,12)`);
    }
    const dialog = await open(false, 'data');
    for (const table of tables) {
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(pgTable(table));
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${table} pg_code ${text.targetField}`, { exact: true }).selectOption('net_code');
      const pair = dialog.getByLabel(`${table} pg_code ${text.targetField}`, { exact: true }).locator('xpath=ancestor::details[1]');
      await pair.getByText(text.compareKey, { exact: true }).click();
      await pair.getByRole('checkbox', { name: 'id → id', exact: true }).check();
    }
    for (const label of [text.filter, text.compareTargetFilter]) {
      const heading = dialog.getByText(label, { exact: true }).first();
      await heading.click();
      const form = heading.locator('..').locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('id');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill('1');
      await form.locator('button[type="submit"]').click();
    }
    const data = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
    await dialog.getByRole('button', { name: text.compareData, exact: true }).click();
    await data.getByRole('button', { name: text.openDifferences, exact: true }).first().click();
    const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
    await details.getByRole('checkbox', { name: text.compareSyncRow(1), exact: true }).check();
    await data.getByRole('button', { name: text.compareStructureFromData, exact: true }).click();
    const structure = dialog.getByRole('region', { name: structureText.title, exact: true });
    await structure.getByLabel(structureText.differenceCategory, { exact: true }).selectOption('comments');
    await structure.getByRole('button', { name: structureText.selectMatchedChanges, exact: true }).click();
    await structure.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
    await structure.getByLabel(structureText.confirmBatchDatabase, { exact: true }).fill(mysqlDb);
    await structure.getByRole('button', { name: structureText.applyBatch, exact: true }).click();
    const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
    await expect(receipt.getByRole('status')).toContainText(structureText.batchVerified(2));
    await dialog.getByRole('button', { name: text.compareDataAfterStructure, exact: true }).click();
    const report: CrossEngineCompareReport = JSON.parse(await saveCrossEngineReportFile(dialog,
      data.getByRole('button', { name: reportText.save, exact: true }), info, '批量结构同步后核对', reportText, 2));
    expect(report.tables).toEqual([
      expect.objectContaining({ source: pgTable(tables[0]), target: tables[0], sourceOnly: 0, targetOnly: 0, changed: 1,
        filter: expect.objectContaining({ rules: [{ column: 'id', operator: '=', value: '1' }] }),
        targetFilter: expect.objectContaining({ rules: [{ column: 'id', operator: '=', value: '1' }] }) }),
      expect.objectContaining({ source: pgTable(tables[1]), target: tables[1], sourceOnly: 1, targetOnly: 1, changed: 1 }),
    ]);
    await expect(data.getByText(text.compareSyncSelected(0, crossEngineSyncLimit), { exact: true })).toBeVisible();
    await expect(receipt.getByRole('status')).toContainText(structureText.batchVerified(2));
    const [comments] = await mysql.query(`SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES
      WHERE TABLE_SCHEMA=? AND TABLE_NAME IN (?,?) ORDER BY TABLE_NAME`, [mysqlDb, ...tables]);
    expect(comments).toEqual([{ comment: '回执核对' }, { comment: '回执核对' }]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

test('跨库同步 InnoDB 字段顺序并保留异名映射和外键', async ({}, info) => {
  test.skip(process.env.DBARK_CROSS_TRANSFER_RENAME_NATIVE !== '1', '需要独占目标实例及完整视图目录权限');
  test.setTimeout(150000);
  const { name, mysqlDb, mysqlAlt, pg, network, open } = fixture(info);
  const postgres = pg(name), parent = 'network_order_parent', child = 'network_order_child';
  const maria = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb';
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await postgres.query(`CREATE TABLE public.${parent} (id INT PRIMARY KEY, item_code INT NOT NULL UNIQUE, memo VARCHAR(20));
      CREATE TABLE public.${child} (id INT PRIMARY KEY, parent_code INT NOT NULL REFERENCES public.${parent}(item_code), payload VARCHAR(20))`);
    await mysql.query(`CREATE TABLE ${parent} (
      legacy_memo VARCHAR(20) DEFAULT '本地默认' COMMENT '保留备注', local_value INT DEFAULT 5, id INT PRIMARY KEY,
      legacy_code INT NOT NULL, UNIQUE KEY order_parent_key(legacy_code)
    ) ENGINE=InnoDB`);
    await mysql.query(`CREATE TABLE ${child} (
      payload VARCHAR(20), id INT PRIMARY KEY, legacy_ref INT NOT NULL,
      CONSTRAINT order_child_fk FOREIGN KEY (legacy_ref) REFERENCES ${parent}(legacy_code)
    ) ENGINE=InnoDB`);
    await mysql.query(`INSERT INTO ${parent}(id,legacy_code,legacy_memo) VALUES (1,7,'保留数据')`);
    await mysql.query(`INSERT INTO ${child}(id,legacy_ref,payload) VALUES (2,7,'保留子表')`);
    const order = async (table: string) => ((await mysql!.query(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY ORDINAL_POSITION`, [mysqlDb, table]))[0] as { name: string }[]).map(row => row.name);
    const initialOrder = await Promise.all([order(parent), order(child)]);
    const identity = () => mysql!.query(`SELECT NAME, CAST(TABLE_ID AS CHAR) AS id
      FROM information_schema.${maria ? 'INNODB_SYS_TABLES' : 'INNODB_TABLES'} WHERE NAME IN (?,?) ORDER BY NAME`,
    [mysqlDb + '/' + parent, mysqlDb + '/' + child]).then(([rows]) => rows);
    const originalIdentity = await identity();
    const dialog = await open();
    for (const [table, fields] of [[parent, [['memo', 'legacy_memo'], ['item_code', 'legacy_code']]], [child, [['parent_code', 'legacy_ref']]]] as const) {
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(`"public"."${table}"`);
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      for (const [from, to] of fields) await dialog.getByLabel(`${table} ${from} ${text.targetField}`, { exact: true }).selectOption(to);
    }
    const result = dialog.getByRole('region', { name: structureText.title, exact: true });
    const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
    const category = result.getByLabel(structureText.differenceCategory, { exact: true });
    const algorithm = 'ALGORITHM=' + (maria ? 'INSTANT' : 'INPLACE');
    const preview = async () => {
      await compare.click();
      await category.selectOption('reorder-columns');
      await result.getByRole('button', { name: structureText.selectMatchedChanges, exact: true }).click();
      await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
      const review = result.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
      await expect(review.locator('pre')).toHaveCount(2);
      for (const sql of await review.locator('pre').allTextContents()) expect(sql).toContain(algorithm);
      await review.getByLabel(structureText.confirmBatchDatabase).fill(mysqlDb);
      return review;
    };
    const initial = await preview();
    const path = info.outputPath('字段顺序审阅.sql');
    await stubCrossEngineSqlSave(info, path);
    await initial.getByRole('button', { name: structureText.exportReview, exact: true }).click();
    await expect(dialog.getByText(structureText.exportedReview('字段顺序审阅.sql'), { exact: true })).toBeVisible();
    const script = await readFile(path, 'utf8');
    expect(script).toContain(algorithm);
    expect(script.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);

    await mysql.query(`CREATE VIEW \`${mysqlAlt}\`.network_order_guard AS SELECT * FROM \`${mysqlDb}\`.${child}`);
    await initial.getByRole('button', { name: structureText.applyBatch, exact: true }).click();
    const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
    await expect(receipt.getByRole('alert')).toContainText('目标表被视图引用');
    expect(await Promise.all([order(parent), order(child)])).toEqual(initialOrder);
    await mysql.query(`DROP VIEW \`${mysqlAlt}\`.network_order_guard`);

    await (await preview()).getByRole('button', { name: structureText.applyBatch, exact: true }).click();
    const status = receipt.getByRole('status');
    await expect(status.or(receipt.getByRole('alert')).first()).toBeVisible();
    expect(await receipt.getByRole('alert').allTextContents()).toEqual([]);
    await expect(status).toContainText(structureText.batchVerified(2));
    await expect(receipt.getByText(structureText.reorderedColumns, { exact: true })).toHaveCount(2);
    expect(await order(parent)).toEqual(['id', 'local_value', 'legacy_code', 'legacy_memo']);
    expect(await order(child)).toEqual(['id', 'legacy_ref', 'payload']);
    if (maria) expect(await identity()).toEqual(originalIdentity);
    expect((await mysql.query(`SELECT * FROM ${parent}`))[0]).toEqual([{ id: 1, local_value: 5, legacy_code: 7, legacy_memo: '保留数据' }]);
    await mysql.query(`INSERT INTO ${parent}(id,legacy_code) VALUES (3,10)`);
    expect((await mysql.query(`SELECT legacy_memo FROM ${parent} WHERE id=3`))[0]).toEqual([{ legacy_memo: '本地默认' }]);
    await expect(mysql.query(`INSERT INTO ${child}(id,legacy_ref) VALUES (3,99)`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    await expect(mysql.query(`DELETE FROM ${parent} WHERE legacy_code=7`)).rejects.toMatchObject({ code: 'ER_ROW_IS_REFERENCED_2' });

    await mysql.query(`ALTER TABLE ${child} MODIFY COLUMN payload VARCHAR(20) FIRST`);
    await compare.click();
    await result.getByRole('button', { name: structureText.selectTable + ' ' + child, exact: true }).click();
    await result.locator('summary').filter({ hasText: new RegExp(`^(?:${structureText.syncFields}|${structureText.reorderColumns})$`) }).click();
    await result.getByRole('checkbox', { name: structureText.reorderColumns, exact: true }).check();
    await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
    const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
    await expect(apply).toBeDisabled();
    await result.getByLabel(structureText.confirmTarget).fill(mysqlDb + '.' + child);
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: structureText.reorderedColumns })).toBeVisible();
    expect(await order(child)).toEqual(['id', 'legacy_ref', 'payload']);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

test('跨库改名 InnoDB 配对列时保留入向外键并在视图出现后拦截', async ({}, info) => {
  test.skip(process.env.DBARK_CROSS_TRANSFER_RENAME_NATIVE !== '1', '需要独占目标实例及完整视图目录权限');
  test.setTimeout(150000);
  const { name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), parent = 'network_rename_parent', child = 'network_rename_child';
  const qualified = (table: string) => '"public"."' + table + '"';
  const maria = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb';
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await postgres.query(`CREATE TABLE ${qualified(parent)} (
      id INT PRIMARY KEY, item_code INT NOT NULL UNIQUE, item_note TEXT, quantity INT NOT NULL
    )`);
    await postgres.query(`CREATE TABLE ${qualified(child)} (
      id INT PRIMARY KEY, item_ref INT NOT NULL REFERENCES ${qualified(parent)}(item_code)
    )`);
    await mysql.query(`CREATE TABLE ${parent} (
      id INT PRIMARY KEY, legacy_code INT NOT NULL, legacy_note TEXT, manual_qty INT NOT NULL,
      UNIQUE INDEX network_code_key (legacy_code)
    ) ENGINE=InnoDB`);
    await mysql.query(`CREATE TABLE ${child} (
      id INT PRIMARY KEY, legacy_ref INT NOT NULL, INDEX network_ref_key (legacy_ref),
      CONSTRAINT network_owner_fk FOREIGN KEY (legacy_ref) REFERENCES ${parent}(legacy_code)
    ) ENGINE=InnoDB`);
    await mysql.query(`INSERT INTO ${parent} VALUES (1, 7, '保留', 19)`);
    await mysql.query(`INSERT INTO ${child} VALUES (10, 7)`);
    const identity = async () => (await mysql!.query(`SELECT NAME, CAST(TABLE_ID AS CHAR) AS id
      FROM information_schema.${maria ? 'INNODB_SYS_TABLES' : 'INNODB_TABLES'}
      WHERE NAME IN (?,?) ORDER BY NAME`, [mysqlDb + '/' + parent, mysqlDb + '/' + child]))[0];
    const before = await identity();
    const dialog = await open();
    for (const [table, fields] of [[parent, [['item_code', 'legacy_code'], ['item_note', 'legacy_note'], ['quantity', 'manual_qty']]],
      [child, [['item_ref', 'legacy_ref']]]] as const) {
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(qualified(table));
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      for (const [current, previous] of fields)
        await dialog.getByLabel(`${table} ${current} ${text.targetField}`, { exact: true }).selectOption(previous);
    }
    const result = dialog.getByRole('region', { name: structureText.title, exact: true });
    const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
    const preview = async () => {
      await compare.click();
      await expect(result).toBeVisible();
      await result.getByLabel(structureText.differenceCategory).selectOption('rename-column');
      await result.getByRole('searchbox', { name: structureText.searchOperations }).fill('legacy_');
      await result.getByRole('button', { name: structureText.selectMatchedChanges, exact: true }).click();
      await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
      const review = result.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
      await expect(review.locator('pre').last()).toContainText('RENAME COLUMN `legacy_code` TO `item_code`,');
      await expect(review.locator('pre').last()).toContainText('RENAME COLUMN `legacy_note` TO `item_note`,');
      await expect(review.locator('pre').last()).toContainText('RENAME COLUMN `legacy_ref` TO `item_ref`,');
      await review.getByLabel(structureText.confirmBatchDatabase).fill(mysqlDb);
      return review;
    };

    const initial = await preview();
    const path = info.outputPath('InnoDB 改名审阅.sql');
    await stubCrossEngineSqlSave(info, path);
    await initial.getByRole('button', { name: structureText.exportReview, exact: true }).click();
    await expect(dialog.getByText(structureText.exportedReview('InnoDB 改名审阅.sql'), { exact: true })).toBeVisible();
    const script = await readFile(path, 'utf8');
    expect(script).toContain('RENAME COLUMN `legacy_ref` TO `item_ref`');
    expect(script.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
    await mysql.query(`CREATE VIEW network_rename_guard AS SELECT legacy_code FROM ${parent}`);
    await initial.getByRole('button', { name: structureText.applyBatch, exact: true }).click();
    const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
    await expect(receipt.getByRole('alert')).toContainText('目标表被视图引用');
    expect((await mysql.query('SELECT legacy_code FROM network_rename_guard'))[0]).toEqual([{ legacy_code: 7 }]);
    expect((await mysql.query(`SELECT legacy_ref FROM ${child}`))[0]).toEqual([{ legacy_ref: 7 }]);
    await mysql.query('DROP VIEW network_rename_guard');
    await (await preview()).getByRole('button', { name: structureText.applyBatch, exact: true }).click();
    await expect(receipt.getByRole('status')).toContainText(structureText.batchVerified(2));
    await expect(receipt.getByText(structureText.renamedColumns(2), { exact: true })).toBeVisible();
    await expect(receipt.getByText(structureText.renamedColumns(1), { exact: true })).toBeVisible();
    await expect(dialog.getByLabel(`${parent} item_code ${text.targetField}`, { exact: true })).toHaveValue('item_code');
    await expect(dialog.getByLabel(`${child} item_ref ${text.targetField}`, { exact: true })).toHaveValue('item_ref');
    expect(await identity()).toEqual(before);
    expect((await mysql.query(`SELECT item_code,item_note,manual_qty FROM ${parent}`))[0]).toEqual([{ item_code: 7, item_note: '保留', manual_qty: 19 }]);
    expect((await mysql.query(`SELECT item_ref FROM ${child}`))[0]).toEqual([{ item_ref: 7 }]);
    await expect(mysql.query(`INSERT INTO ${child} VALUES (11,99)`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });

    await compare.click();
    await result.locator('summary').filter({ hasText: structureText.renameColumns }).click();
    await result.getByRole('checkbox', { name: structureText.renameColumn('manual_qty', 'quantity'), exact: true }).check();
    await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
    await result.getByLabel(structureText.confirmTarget).fill(mysqlDb + '.' + parent);
    await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
    await expect(dialog.getByRole('status').filter({ hasText: structureText.renamedColumns(1) })).toBeVisible();
    await expect(dialog.getByLabel(`${parent} quantity ${text.targetField}`, { exact: true })).toHaveValue('quantity');
    expect((await mysql.query(`SELECT quantity FROM ${parent}`))[0]).toEqual([{ quantity: 19 }]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

for (const direction of ['文本 → PostgreSQL', 'MariaDB → PostgreSQL', 'PostgreSQL → MariaDB'] as const) {
  test(`跨库 UUID 匹配键 ${direction} 可核对、写入并复查待删除项`, async ({}, info) => {
    const textSource = direction === '文本 → PostgreSQL', reverse = direction !== 'PostgreSQL → MariaDB';
    test.skip(!textSource && process.env.DBARK_TRANSFER_TARGET_DIALECT !== 'mariadb', '需要 MariaDB 原生 UUID');
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = textSource ? 'uuid_text_transfer' : reverse ? 'uuid_native_reverse' : 'uuid_native_forward';
    const postgres = pg(name), qualified = `"public"."${table}"`;
    const copyNative = reverse && !textSource;
    const [updated, inserted, deleted, defaultId] = [
      'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'd0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    ];
    const compact = (uuid: string) => uuid.replaceAll('-', '').toUpperCase();
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified} (id uuid PRIMARY KEY, note varchar(40)${copyNative ? ', generated_id uuid' : ''})`);
      await mysql.query(`CREATE TABLE ${table} (id ${textSource ? 'VARCHAR(42)' : 'UUID'} DEFAULT ${reverse ? `'${defaultId}'` : 'uuid()'} PRIMARY KEY,
        note VARCHAR(40)${copyNative ? ', generated_id UUID DEFAULT uuid()' : ''}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
      const pgInsert = (id: string, note: string) => postgres.query(`INSERT INTO ${qualified}(id, note) VALUES ($1,$2)`, [id, note]);
      const mysqlInsert = (id: string, note: string) => mysql!.query(`INSERT INTO ${table}(id, note) VALUES (?,?)`, [id, note]);
      const readTarget = async () => reverse ? (await postgres.query(`SELECT id::text, note FROM ${qualified} ORDER BY note`)).rows :
        (await mysql!.query(`SELECT CAST(id AS CHAR) AS id, note FROM ${table} ORDER BY note`))[0];
      const writeSource = reverse ? mysqlInsert : pgInsert, writeTarget = reverse ? pgInsert : mysqlInsert;
      await writeSource(textSource ? `{${updated.toUpperCase()}}` : updated, '更新');
      await writeSource(textSource ? compact(inserted) : inserted, '新增');
      await writeTarget(updated, '旧值');
      await writeTarget(deleted, '仅目标有');
      const before = await readTarget();

      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : qualified);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(reverse ? qualified : table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByText(text.compareKey, { exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).check();
      const compare = dialog.getByRole('button', { name: text.compareTarget, exact: true });
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const selected = details.getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr').getByRole('checkbox');
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
      const previewSync = async () => {
        await compare.click();
        const differences = comparison.getByRole('button', { name: text.openDifferences, exact: true });
        await expect(differences).toBeVisible({ timeout: 15000 });
        await differences.click();
        for (const side of ['changed', 'source', 'target']) {
          await details.getByLabel(text.differenceSide).selectOption(side);
          await expect(selected).toHaveCount(1);
          await selected.check();
        }
        await comparison.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
        await expect(preview).toContainText(text.keyCounts({ inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }), { timeout: 15000 });
        await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(reverse ? name : mysqlDb);
      };

      if (textSource) {
        await mysqlInsert('非法 UUID', '无效');
        await compare.click();
        await expect(dialog.getByRole('alert')).toContainText('无法完整写入目标字段', { timeout: 15000 });
        expect(await readTarget()).toEqual(before);
        await mysql.query(`DELETE FROM ${table} WHERE id = ?`, ['非法 UUID']);
      }
      await previewSync();
      const appeared = textSource ? compact(deleted) : deleted;
      await writeSource(appeared, '来源已有');
      await apply.click();
      await expect(dialog.getByRole('alert')).toContainText('待删除记录的匹配键已出现在来源', { timeout: 15000 });
      expect(await readTarget()).toEqual(before);
      if (reverse) await mysql.query(`DELETE FROM ${table} WHERE id = ?`, [appeared]);
      else await postgres.query(`DELETE FROM ${qualified} WHERE id = $1`, [appeared]);

      await previewSync();
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.compareSyncWritten(2, 1), { timeout: 15000 });
      const written = await readTarget();
      expect(written).toHaveLength(2);
      expect(written).toEqual(expect.arrayContaining([{ id: updated, note: '更新' }, { id: inserted, note: '新增' }]));

      if (copyNative) {
        const [sourceRows] = await mysql.query(`SELECT CAST(id AS CHAR) AS id, CAST(generated_id AS CHAR) AS generated_id
          FROM ${table} ORDER BY BINARY CAST(id AS CHAR)`);
        const copy = await open(true);
        await copy.getByLabel(text.targetMode, { exact: true }).selectOption('create');
        await copy.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption(table);
        await copy.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
        await copy.getByLabel(text.targetTableName, { exact: true }).fill('uuid_copy');
        await copy.getByRole('button', { name: text.add, exact: true }).click();
        await copy.getByRole('button', { name: text.previewTransfer, exact: true }).click();
        await copy.getByRole('button', { name: text.applyTransfer, exact: true }).click();
        await expect(copy.getByRole('status').filter({ hasText: text.created(1, 2) })).toBeVisible({ timeout: 15000 });
        expect((await postgres.query('SELECT id::text, pg_typeof(id)::text AS type FROM public.uuid_copy ORDER BY id')).rows)
          .toEqual([{ id: updated, type: 'uuid' }, { id: inserted, type: 'uuid' }]);
        expect((await postgres.query('SELECT id::text, generated_id::text FROM public.uuid_copy ORDER BY id')).rows).toEqual(sourceRows);
        expect((await postgres.query("INSERT INTO public.uuid_copy(note) VALUES ('使用来源默认值') RETURNING id::text, generated_id")).rows)
          .toEqual([{ id: defaultId, generated_id: null }]);
      }
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const mode of ['native-forward', 'native-reverse', 'text-forward'] as const) {
  test(`跨库 UUID 结构同步 ${mode} 可同步常量默认值、补列和唯一键`, async ({}, info) => {
    const reverse = mode === 'native-reverse', textTarget = mode === 'text-forward';
    test.skip(!textTarget && process.env.DBARK_TRANSFER_TARGET_DIALECT !== 'mariadb', '需要 MariaDB 原生 UUID');
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = 'sync_uuid_' + mode.replace('-', '_'), pgTable = `"public"."${table}"`, target = reverse ? pgTable : table;
    const indexName = table + '_ref_unique';
    const postgres = pg(name), mysqlType = textTarget ? 'VARCHAR(36)' : 'UUID';
    const [beforeDefault, newDefault, addedDefault, invalidNative] = [
      'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      'c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'd0eebc99-9c0b-8ef8-0b6d-6bb9bd380a11',
    ];
    const sourceDefault = reverse ? newDefault.replace(/^(.{2})(.{2})/, '$1-$2-') : newDefault;
    const copyDefault = reverse ? `X'${addedDefault.replaceAll('-', '')}'` : `'${addedDefault}'`;
    const columns = (type: string, source: boolean) => `row_id int PRIMARY KEY,
      reference_id ${type} NOT NULL DEFAULT '${source ? sourceDefault : beforeDefault}',
      retired_id ${type}${source ? '' : ` DEFAULT '${beforeDefault}'`}${source ?
        `, copy_id ${type} NOT NULL DEFAULT ${copyDefault}, CONSTRAINT ${indexName} UNIQUE (reference_id)` : ''}`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${pgTable} (${columns('uuid', !reverse)})`);
      await mysql.query(`CREATE TABLE ${table} (${columns(mysqlType, reverse)}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await targetSql(`INSERT INTO ${target}(row_id) VALUES (1)`);
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
      const alert = dialog.getByRole('alert');
      const preview = async () => {
        await compare.click();
        await expect(result.or(alert).first()).toBeVisible({ timeout: 15000 });
        expect(await alert.allTextContents()).toEqual([]);
        const reference = result.getByRole('table', { name: structureText.columnDifferences, exact: true })
          .getByRole('row').filter({ hasText: 'reference_id' });
        await expect(reference).toContainText(structureText.columnChanges.default);
        await expect(reference).not.toContainText(structureText.columnChanges.type);
        await result.getByText(structureText.syncFields, { exact: true }).click();
        await result.getByRole('checkbox', { name: /^reference_id.*设置默认值$/ }).check();
        await result.getByRole('checkbox', { name: /^retired_id.*清除默认值$/ }).check();
        await result.getByRole('checkbox', { name: 'copy_id', exact: true }).check();
        await result.getByRole('checkbox', { name: new RegExp(`^${indexName}.*新增唯一键`) }).check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      if (mode === 'native-forward') {
        const definition = async () => (await mysql!.query(`SHOW CREATE TABLE ${table}`))[0];
        const before = await definition();
        await postgres.query(`ALTER TABLE ${pgTable} ALTER COLUMN reference_id SET DEFAULT '${invalidNative}'::uuid`);
        await preview();
        await apply.click();
        await expect(alert).toContainText(/UUID 默认值|ER_TRUNCATED_WRONG_VALUE/, { timeout: 15000 });
        expect(await definition()).toEqual(before);
        await postgres.query(`ALTER TABLE ${pgTable} ALTER COLUMN reference_id SET DEFAULT '${newDefault}'::uuid`);
      }
      await preview();
      await expect(result.locator('pre')).toContainText(newDefault);
      await expect(result.locator('pre')).toContainText(reverse ? /ADD COLUMN "copy_id" uuid/ : /ADD COLUMN `copy_id` VARCHAR\(36\)/i);
      await apply.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.defaultsChanged(2) });
      await expect(status.or(alert).first()).toBeVisible({ timeout: 15000 });
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.added(1));
      await expect(status).toContainText(structureText.addedKeys(1));
      await targetSql(`INSERT INTO ${target}(row_id) VALUES (2)`);
      const current = reverse ? (await postgres.query(`SELECT row_id, reference_id::text, retired_id::text, copy_id::text FROM ${target} ORDER BY row_id`)).rows :
        (await mysql.query(`SELECT row_id, CAST(reference_id AS CHAR) AS reference_id, CAST(retired_id AS CHAR) AS retired_id,
          CAST(copy_id AS CHAR) AS copy_id FROM ${target} ORDER BY row_id`))[0];
      expect(current).toEqual([
        { row_id: 1, reference_id: beforeDefault, retired_id: beforeDefault, copy_id: addedDefault },
        { row_id: 2, reference_id: newDefault, retired_id: null, copy_id: addedDefault },
      ]);
      await expect(targetSql(`INSERT INTO ${target}(row_id,reference_id) VALUES (3,'${newDefault}')`))
        .rejects.toMatchObject({ code: reverse ? '23505' : 'ER_DUP_ENTRY' });
      await compare.click();
      await expect(result).toBeVisible({ timeout: 15000 });
      await expect(result.getByRole('checkbox', { name: /设置默认值|清除默认值|新增唯一键/ })).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库枚举结构同步 ${reverse ? 'MySQL → PostgreSQL' : 'PostgreSQL → MySQL'} 保留成员顺序与默认值`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'enum_structure_reverse' : 'enum_structure_forward', pgTable = `"public"."${table}"`;
    const state = 'public.' + table + '_state', orderedType = 'public.' + table + '_ordered', extraType = 'public.' + table + '_extra';
    const members = "'待办', '1', '', '😀'", extra = "'重试', '🚀'";
    const reordered = "'1', '待办', '', '😀'";
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TYPE ${state} AS ENUM (${members});
        CREATE TYPE ${orderedType} AS ENUM (${reverse ? reordered : members});
        CREATE TYPE ${extraType} AS ENUM (${extra});
        CREATE TABLE ${pgTable} (
          row_id int PRIMARY KEY, state ${state} NOT NULL DEFAULT '${reverse ? '1' : '😀'}',
          ordered ${orderedType} DEFAULT '${reverse ? '1' : '待办'}',
          cleared ${state} ${reverse ? "DEFAULT '1'" : ''}${reverse ? '' :
            `, new_state ${extraType} NOT NULL DEFAULT '🚀', next_state ${extraType} DEFAULT '重试'`});
        ${reverse ? '' : `COMMENT ON COLUMN ${pgTable}.state IS '同步后的备注';`}`);
      await mysql.query(`CREATE TABLE ${table} (
        row_id int PRIMARY KEY, state ENUM(${members}) COLLATE utf8mb4_general_ci NOT NULL DEFAULT '${reverse ? '😀' : '1'}'
          ${reverse ? "COMMENT '同步后的备注'" : ''},
        ordered ENUM(${reverse ? members : reordered}) DEFAULT '${reverse ? '待办' : '1'}',
        cleared ENUM(${members}) ${reverse ? '' : "DEFAULT '1'"}${reverse ?
          `, new_state ENUM(${extra}) NOT NULL DEFAULT '🚀', next_state ENUM(${extra}) DEFAULT '重试'` : ''})
        ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
      const target = reverse ? pgTable : table;
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await targetSql(`INSERT INTO ${target}(row_id) VALUES (1)`);
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
      const alert = dialog.getByRole('alert');
      await compare.click();
      await expect(result.or(alert).first()).toBeVisible({ timeout: 15000 });
      expect(await alert.allTextContents()).toEqual([]);
      const differences = result.getByRole('table', { name: structureText.columnDifferences, exact: true });
      await expect(differences.getByRole('row').filter({ hasText: /^ordered/ })).toContainText(structureText.columnChanges.type);
      await result.getByText(structureText.syncFields, { exact: true }).click();
      await expect(result.getByRole('checkbox', { name: /^ordered.*按来源顺序同步枚举成员/ })).toBeVisible();
      await result.getByRole('checkbox', { name: /^state.*设置默认值$/ }).check();
      await result.getByRole('checkbox', { name: /^state.*更新字段备注$/ }).check();
      await result.getByRole('checkbox', { name: /^cleared.*清除默认值$/ }).check();
      for (const field of ['new_state', 'next_state']) await result.getByRole('checkbox', { name: field, exact: true }).check();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      const sql = await result.locator('pre').textContent();
      expect(sql).toContain('🚀');
      if (reverse) expect(sql?.match(/CREATE TYPE/g)).toHaveLength(1);
      await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.defaultsChanged(2) });
      await expect(status.or(alert).first()).toBeVisible({ timeout: 15000 });
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.added(2));
      await targetSql(`INSERT INTO ${target}(row_id) VALUES (2)`);
      const selected = ['state', 'ordered', 'cleared', 'new_state', 'next_state'].map(column => reverse ?
        `${column}::text AS ${column}` : `CAST(${column} AS CHAR CHARACTER SET utf8mb4) AS ${column}`).join(', ');
      const read = await targetSql(`SELECT row_id, ${selected} FROM ${target} ORDER BY row_id`);
      const ordered = '1';
      expect('rows' in read ? read.rows : read[0]).toEqual([
        { row_id: 1, state: '1', ordered, cleared: '1', new_state: '🚀', next_state: '重试' },
        { row_id: 2, state: '😀', ordered, cleared: null, new_state: '🚀', next_state: '重试' },
      ]);
      if (reverse) expect((await postgres.query(`SELECT pg_typeof(new_state) = pg_typeof(next_state) AS shared FROM ${pgTable} LIMIT 1`)).rows)
        .toEqual([{ shared: true }]);
      await compare.click();
      await expect(result.getByRole('checkbox', { name: /设置默认值|清除默认值|更新字段备注/ })).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库追加枚举成员 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留旧成员和列绑定`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = 'append_enum_' + (reverse ? 'pg' : 'net'), pgTable = `"public"."${table}"`;
    const old = "'待办','完成'", extended = old + ",'复验🚀'", ordered = "'完成','待办','复验🚀'";
    const oldType = 'public.' + table + '_old', newType = 'public.' + table + '_new', orderedType = 'public.' + table + '_ordered';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TYPE ${oldType} AS ENUM (${old}); CREATE TYPE ${newType} AS ENUM (${extended});
        CREATE TYPE ${orderedType} AS ENUM (${ordered});
        CREATE TABLE ${pgTable} (id INT PRIMARY KEY, progress ${reverse ? oldType : newType} NOT NULL DEFAULT '${reverse ? '完成' : '待办'}',
          stable ${oldType} DEFAULT '待办', ordered ${reverse ? oldType : orderedType});`);
      await mysql.query(`CREATE TABLE ${table} (id INT PRIMARY KEY, state ENUM(${reverse ? extended : old}) NOT NULL DEFAULT '${reverse ? '待办' : '完成'}',
        stable ENUM(${old}) DEFAULT '待办', ordered ENUM(${reverse ? ordered : old})${reverse ? '' : ', INDEX state_usage(state)'})
        ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
      const target = reverse ? pgTable : table, field = reverse ? 'progress' : 'state', sourceField = reverse ? 'state' : 'progress';
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await targetSql(`INSERT INTO ${target} (id,${field}) VALUES (1,'待办'),(2,'完成')`);
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${target} ${sourceField} ${text.targetField}`, { exact: true }).selectOption(field);
      const result = dialog.getByRole('region', { name: structureText.title, exact: true }), alert = dialog.getByRole('alert');
      const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
      const preview = async () => {
        await compare.click();
        await expect(compare).toBeEnabled();
        const heading = result.getByText(structureText.syncEnums, { exact: true }).or(result.getByText(structureText.syncFields, { exact: true })).first();
        if (await heading.locator('..').getAttribute('open') === null) await heading.click();
        const append = result.getByRole('checkbox', { name: new RegExp(`${sourceField} → ${field}.*追加枚举成员.*复验🚀`) });
        await expect(result.getByRole('checkbox', { name: /^ordered.*追加枚举成员/ })).toHaveCount(0);
        await append.check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        await expect(result.locator('pre')).toContainText(reverse ? 'USING (' : 'ALGORITHM=COPY');
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      await preview();
      const file = info.outputPath('追加枚举审阅.sql');
      await stubCrossEngineSqlSave(info, file);
      await result.getByRole('button', { name: structureText.exportReview, exact: true }).click();
      await expect(dialog.getByText(structureText.exportedReview('追加枚举审阅.sql'), { exact: true })).toBeVisible();
      const contents = await readFile(file, 'utf8');
      expect(contents).toContain('同步枚举成员须在应用内持锁');
      expect(contents).toContain('复验🚀');
      expect(contents.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      if (!reverse) {
        const original = (await mysql.query(`SHOW CREATE TABLE ${table}`))[0];
        // 非严格写入留下的序号 0 必须在复制表之前被发现。
        await mysql.query(`INSERT IGNORE INTO ${table} (id,state) VALUES (9,'不存在')`);
        await apply.click();
        await expect(alert).toContainText('存在无法无损存入新类型的值');
        expect((await mysql.query(`SHOW CREATE TABLE ${table}`))[0]).toEqual(original);
        await mysql.query(`DELETE FROM ${table} WHERE id=9`);
        await preview();
      }
      await apply.click();
      const success = dialog.getByRole('status').filter({ hasText: structureText.enumMembersChanged(1) });
      await expect(success.or(alert).first()).toBeVisible({ timeout: 15000 });
      expect(await alert.allTextContents()).toEqual([]);
      await targetSql(`INSERT INTO ${target} (id) VALUES (3)`);
      await targetSql(`INSERT INTO ${target} (id,${field}) VALUES (4,'复验🚀')`);
      const cast = reverse ? `${field}::text` : `CAST(${field} AS CHAR CHARACTER SET utf8mb4)`;
      const read = await targetSql(`SELECT id, ${cast} AS value FROM ${target} ORDER BY id`);
      expect('rows' in read ? read.rows : read[0]).toEqual([
        { id: 1, value: '待办' }, { id: 2, value: '完成' }, { id: 3, value: '完成' }, { id: 4, value: '复验🚀' },
      ]);
      if (reverse) {
        const types = await postgres.query(`SELECT pg_typeof(progress)=pg_typeof(stable) AS shared,
          enum_range(NULL::${oldType})::text AS old FROM ${pgTable} LIMIT 1`);
        expect(types.rows).toEqual([{ shared: false, old: '{待办,完成}' }]);
      } else {
        const ordinals = await mysql.query(`SELECT state + 0 AS ordinal FROM ${table} ORDER BY id`);
        expect(ordinals[0]).toEqual([{ ordinal: 1 }, { ordinal: 2 }, { ordinal: 2 }, { ordinal: 3 }]);
        expect(JSON.stringify((await mysql.query(`SHOW CREATE TABLE ${table}`))[0])).toContain('state_usage');
      }
      await compare.click();
      await expect(result.getByRole('checkbox', { name: /追加枚举成员/ })).toHaveCount(0);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库对齐枚举成员 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 核对存量标签和默认值`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = 'align_enum_' + (reverse ? 'pg' : 'net'), pgTable = `"public"."${table}"`;
    const before = "'退役','待办','','1','完成'", after = "'完成','增量🚀','','待办','1'";
    const pgState = 'public.' + table + '_state', pgFallback = 'public.' + table + '_fallback';
    const pgDefault = reverse ? '退役' : '完成', mysqlDefault = reverse ? '完成' : '退役';
    const primary = table + '_pk', unique = table + '_state_key', ordinary = table + '_order', standalone = table + '_lookup';
    const active = table + '_active', unlabeled = table + '_unlabeled', memberPredicate = table + '_member_filter';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TYPE ${pgState} AS ENUM (${reverse ? before : after});
        CREATE TYPE ${pgFallback} AS ENUM (${reverse ? "'第一','第二'" : "'第二','第一'"});
        CREATE TABLE ${pgTable} (id INT, state ${pgState} DEFAULT '${pgDefault}',
          fallback ${pgFallback} NOT NULL DEFAULT '${reverse ? '第一' : '第二'}',
          CONSTRAINT ${primary} PRIMARY KEY (${reverse ? 'id,fallback' : 'id'})${reverse ? `,
          CONSTRAINT ${unique} UNIQUE (state), guarded ${pgState} UNIQUE, tag ${pgState}, "deleted at" TIMESTAMP` : ''});
        ${reverse ? `CREATE INDEX ${ordinary} ON ${pgTable} (state DESC NULLS LAST) INCLUDE (id);
          CREATE UNIQUE INDEX ${standalone} ON ${pgTable} (id,state);
          CREATE INDEX ${active} ON ${pgTable} (state) WHERE "deleted at" IS NULL;
          CREATE UNIQUE INDEX ${unlabeled} ON ${pgTable} (id) WHERE state IS NULL AND "deleted at" IS NULL;
          CREATE INDEX ${memberPredicate} ON ${pgTable} (id) WHERE tag = '待办';
          CREATE TABLE "public"."${table}_child" (value ${pgState} REFERENCES ${pgTable}(guarded));` : ''}`);
      await mysql.query(`CREATE TABLE ${table} (id INT, state ENUM(${reverse ? after : before}) DEFAULT '${mysqlDefault}',
        fallback ENUM(${reverse ? "'第二','第一'" : "'第一','第二'"}) NOT NULL,
        PRIMARY KEY (${reverse ? 'id,fallback' : 'id'})${reverse ? `, guarded ENUM(${after}), tag ENUM(${after}), \`deleted at\` DATETIME(6)` : ', INDEX state_usage(state)'})
        ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
      const target = reverse ? pgTable : table;
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const rowsOf = async (sql: string) => {
        const read = await targetSql(sql);
        return 'rows' in read ? read.rows : read[0];
      };
      const definition = () => rowsOf(reverse ? `SELECT pg_typeof(state)::text AS state, pg_typeof(fallback)::text AS fallback FROM ${target} LIMIT 1` :
        `SHOW CREATE TABLE ${target}`);
      const pgIndexes = async () => (await postgres.query(`SELECT ci.relname AS name, pg_get_indexdef(ix.indexrelid) AS definition,
        pg_get_constraintdef(co.oid) AS constraint_definition FROM pg_index ix JOIN pg_class ci ON ci.oid=ix.indexrelid
        LEFT JOIN pg_constraint co ON co.conindid=ix.indexrelid AND co.conrelid=ix.indrelid
        WHERE ix.indrelid=$1::regclass ORDER BY name`, [pgTable])).rows;
      await targetSql(`INSERT INTO ${target} (id,state) VALUES (1,'待办'),(2,'1'),(3,''),(4,NULL)`);
      const original = await definition();
      const originalIndexes = reverse ? await pgIndexes() : undefined;
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true }), alert = dialog.getByRole('alert');
      const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
      const preview = async () => {
        await compare.click();
        await expect(compare).toBeEnabled();
        const heading = result.getByText(structureText.syncEnums, { exact: true }).or(result.getByText(structureText.syncFields, { exact: true })).first();
        if (await heading.locator('..').getAttribute('open') === null) await heading.click();
        const state = result.getByRole('checkbox', { name: /^state.*按来源顺序同步枚举成员/ });
        await expect(state).toHaveAccessibleName(/完成.*增量🚀.*待办.*默认值设为 "完成"/);
        await state.check();
        await result.getByRole('checkbox', { name: /^fallback.*按来源顺序同步枚举成员/ }).check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        if (reverse) {
          await expect(result.getByRole('checkbox', { name: /^guarded.*同步枚举成员/ })).toHaveCount(0);
          await expect(result.getByRole('checkbox', { name: /^tag.*同步枚举成员/ })).toHaveCount(0);
          const notice = result.getByText(structureText.enumRebuildIndexes, { exact: false });
          for (const index of [primary, unique, ordinary, standalone, active, unlabeled]) await expect(notice).toContainText(index);
          await expect(notice).not.toContainText(`${table}_guarded_key`);
          await expect(notice).not.toContainText(memberPredicate);
        }
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      await preview();
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      if (reverse) {
        const file = info.outputPath('枚举索引重建审阅.sql');
        await stubCrossEngineSqlSave(info, file);
        await result.getByRole('button', { name: structureText.exportReview, exact: true }).click();
        await expect(dialog.getByText(structureText.exportedReview('枚举索引重建审阅.sql'), { exact: true })).toBeVisible();
        const contents = await readFile(file, 'utf8');
        expect(contents).toMatch(new RegExp('重建 .+ 的索引 .+' + ordinary));
        expect(contents).toMatch(new RegExp('重建 .+ 的索引 .+' + unlabeled));
        await postgres.query(`CREATE INDEX enum_late_partial ON ${pgTable} (state) WHERE state IS NOT NULL`);
        await apply.click();
        await expect(alert).toContainText('两端表结构已变化');
        expect(await definition()).toEqual(original);
        await postgres.query('DROP INDEX public.enum_late_partial');
        await preview();
      }
      // 预览后新增使用待删除成员的记录。即使同批另一个字段可变更，也必须先拒绝整批。
      await targetSql(`INSERT INTO ${target} (id,state) VALUES (9,'退役')`);
      await apply.click();
      await expect(alert).toContainText('仍含将移除的枚举成员或历史无效值');
      expect(await definition()).toEqual(original);
      await targetSql(`DELETE FROM ${target} WHERE id=9`);
      await preview();
      await apply.click();
      const success = dialog.getByRole('status').filter({ hasText: structureText.enumMembersChanged(2) });
      await expect(success.or(alert).first()).toBeVisible({ timeout: 15000 });
      expect(await alert.allTextContents()).toEqual([]);
      await expect(success).toContainText(structureText.defaultsChanged(1));
      await targetSql(`INSERT INTO ${target} (id) VALUES (5)`);
      await targetSql(`INSERT INTO ${target} (id,state) VALUES (6,'增量🚀')`);
      const value = reverse ? 'state::text' : 'CAST(state AS CHAR CHARACTER SET utf8mb4)';
      const fallback = reverse ? 'fallback::text' : 'CAST(fallback AS CHAR CHARACTER SET utf8mb4)';
      expect(await rowsOf(`SELECT id,${value} AS value,${fallback} AS fallback FROM ${target} ORDER BY id`)).toEqual([
        { id: 1, value: '待办', fallback: '第一' }, { id: 2, value: '1', fallback: '第一' }, { id: 3, value: '', fallback: '第一' },
        { id: 4, value: null, fallback: '第一' }, { id: 5, value: '完成', fallback: '第一' }, { id: 6, value: '增量🚀', fallback: '第一' },
      ]);
      expect(await rowsOf(`SELECT id FROM ${target} WHERE state IS NOT NULL ORDER BY state`))
        .toEqual([5, 6, 3, 1, 2].map(id => ({ id })));
      if (reverse) {
        expect(await pgIndexes()).toEqual(originalIndexes);
        await expect(postgres.query(`INSERT INTO ${target} (id,state) VALUES (10,'完成')`)).rejects.toMatchObject({ code: '23505', constraint: unique });
        await expect(postgres.query(`INSERT INTO ${target} (id,state) VALUES (1,NULL)`)).rejects.toMatchObject({ code: '23505', constraint: primary });
        await expect(postgres.query(`INSERT INTO ${target} (id,state,fallback) VALUES (4,NULL,'第二')`))
          .rejects.toMatchObject({ code: '23505', constraint: unlabeled });
        const excluded = await postgres.query(`INSERT INTO ${target} (id,state,fallback,"deleted at")
          VALUES (4,NULL,'第二',TIMESTAMP '2026-01-01') RETURNING id`);
        expect(excluded.rows).toEqual([{ id: 4 }]);
      } else expect(JSON.stringify(await definition())).toContain('state_usage');
      await compare.click();
      await expect(compare).toBeEnabled();
      await expect(result.getByRole('checkbox', { name: /按来源顺序同步枚举成员/ })).toHaveCount(0);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库新增存储生成列 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 重绑引用并重算目标存量`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'generated_network_pg' : 'generated_pg_network';
    const pgTable = `"public"."${table}"`;
    const source = `id INT PRIMARY KEY, qty INT, price DECIMAL(8,2), charge DECIMAL(6,2) DEFAULT 1.25,
      subtotal DECIMAL(14,2) GENERATED ALWAYS AS (qty * price + charge) STORED,
      rounded DECIMAL(14,0) GENERATED ALWAYS AS (qty * price + charge) STORED,
      quotient DECIMAL(14,2) GENERATED ALWAYS AS (price / 2) STORED`;
    const target = 'id INT PRIMARY KEY, units INT, price DECIMAL(8,2)';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${pgTable} (${reverse ? target : source})`);
      await mysql.query(`CREATE TABLE ${table} (${reverse ? source : target}) ENGINE=InnoDB`);
      const targetName = reverse ? pgTable : table;
      const targetQuery = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const values = async () => {
        const read = await targetQuery(`SELECT id,subtotal FROM ${targetName} ORDER BY id`);
        return 'rows' in read ? read.rows : read[0];
      };
      await targetQuery(`INSERT INTO ${targetName} VALUES (1,3,12.50),(2,NULL,25.00)`);
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} qty ${text.targetField}`, { exact: true }).selectOption('units');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
      const preview = async () => {
        await compare.click();
        await expect(compare).toBeEnabled();
        const heading = result.getByText(structureText.addMissing, { exact: true }).or(result.getByText(structureText.syncFields, { exact: true })).first();
        if (await heading.locator('..').getAttribute('open') === null) await heading.click();
        await result.getByRole('checkbox', { name: /^subtotal.*新增存储生成列/ }).check();
        await expect(result.getByRole('checkbox', { name: 'charge', exact: true })).toBeChecked();
        await expect(result.getByRole('checkbox', { name: /^rounded/ })).toHaveCount(0);
        await expect(result.getByRole('checkbox', { name: /^quotient/ })).toHaveCount(0);
        await result.getByRole('button', { name: structureText.previewAddition, exact: true }).or(
          result.getByRole('button', { name: structureText.previewSync, exact: true })).click();
        await expect(result.locator('pre')).toContainText(/GENERATED ALWAYS AS .*units.*price.*charge.*STORED/);
        if (!reverse) await expect(result.locator('pre')).toContainText('ALGORITHM=COPY');
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const apply = result.getByRole('button', { name: structureText.applyAddition, exact: true }).or(
        result.getByRole('button', { name: structureText.applySync, exact: true }));
      const alert = dialog.getByRole('alert');
      await preview();
      await targetQuery(`ALTER TABLE ${targetName} ADD COLUMN late INT`);
      await apply.click();
      await expect(alert).toContainText('两端表结构已变化');
      await targetQuery(`ALTER TABLE ${targetName} DROP COLUMN late`);
      if (reverse) {
        await postgres.query(`UPDATE ${targetName} SET price='NaN' WHERE id=1`);
        await preview();
        await apply.click();
        await expect(alert).toContainText('生成列引用的目标字段含 NaN');
        await postgres.query(`UPDATE ${targetName} SET price=12.50 WHERE id=1`);
      }
      await preview();
      await apply.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.added(2) });
      await expect(status.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toBeVisible();
      expect(await values()).toEqual([{ id: 1, subtotal: '38.75' }, { id: 2, subtotal: null }]);
      await targetQuery(`UPDATE ${targetName} SET units=4 WHERE id=1`);
      expect(await values()).toEqual([{ id: 1, subtotal: '51.25' }, { id: 2, subtotal: null }]);
      await compare.click();
      await expect(compare).toBeEnabled();
      await expect(result.getByRole('row', { name: /subtotal/ })).toHaveCount(0);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库替换存储生成列表达式 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 重算并复核存量`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'pg_replace_formula' : 'net_replace_formula', pgTable = `"public"."${table}"`;
    const unique = table + '_total_key', blocked = table + '_guard';
    const source = `id INT PRIMARY KEY, qty INT, price DECIMAL(8,2), charge DECIMAL(6,2),
      total DECIMAL(14,2) GENERATED ALWAYS AS (qty * price) STORED,
      protected_total DECIMAL(14,2) GENERATED ALWAYS AS (qty * price + 0.50) STORED`;
    const target = `id INT PRIMARY KEY, units INT, price DECIMAL(8,2), charge DECIMAL(6,2),
      total DECIMAL(14,2) GENERATED ALWAYS AS (units * price + charge) STORED,
      protected_total DECIMAL(14,2) GENERATED ALWAYS AS (units * price + charge) STORED`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${pgTable} (${reverse ? target : source})`);
      await mysql.query(`CREATE TABLE ${table} (${reverse ? source : target}) ENGINE=InnoDB`);
      const targetName = reverse ? pgTable : table;
      const write = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const values = async () => {
        const read = await write(`SELECT id,total,protected_total FROM ${targetName} ORDER BY id`);
        return 'rows' in read ? read.rows : read[0];
      };
      if (reverse) {
        await postgres.query(`CREATE UNIQUE INDEX ${unique} ON ${pgTable}(total);
          COMMENT ON COLUMN ${pgTable}.total IS '目标备注';
          ALTER TABLE ${pgTable} ADD CONSTRAINT ${blocked} CHECK (protected_total >= 0)`);
      } else {
        await mysql.query(`ALTER TABLE ${table} MODIFY total DECIMAL(14,2)
          GENERATED ALWAYS AS (units * price + charge) STORED COMMENT '目标备注', ADD INDEX ${blocked}(protected_total)`);
      }
      const readIndex = async () => (await postgres.query(`SELECT pg_get_indexdef('public.${unique}'::regclass) AS definition`)).rows;
      const originalIndex = reverse ? await readIndex() : undefined;
      await write(`INSERT INTO ${targetName}(id,units,price,charge) VALUES (1,3,4,1),(2,2,6,2),(3,NULL,6,2)`);
      const original = await values();
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} qty ${text.targetField}`, { exact: true }).selectOption('units');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true }), alert = dialog.getByRole('alert');
      const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      const preview = async () => {
        await compare.click();
        await expect(compare).toBeEnabled();
        const heading = result.getByText(structureText.syncGeneration, { exact: true }).or(result.getByText(structureText.syncFields, { exact: true })).first();
        if (await heading.locator('..').getAttribute('open') === null) await heading.click();
        await expect(result.getByRole('checkbox', { name: /^protected_total.*替换存储生成列表达式/ })).toHaveCount(0);
        await result.getByRole('checkbox', { name: /^total.*替换存储生成列表达式/ }).check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        await expect(result.getByText(structureText.currentGeneration('total'), { exact: false })).toContainText('charge');
        await expect(result.getByText(structureText.nextGeneration('total'), { exact: false })).toContainText('units');
        await expect(result.locator('pre')).toContainText(reverse ? 'SET EXPRESSION AS' : 'ALGORITHM=COPY');
        if (reverse) await expect(result.getByText(structureText.enumRebuildIndexes, { exact: false })).toContainText(unique);
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      await preview();
      if (reverse) {
        await apply.click();
        await expect(alert).toContainText('替换生成列表达式会产生重复键值');
        expect(await values()).toEqual(original);
        expect(await readIndex()).toEqual(originalIndex);
        await write(`UPDATE ${targetName} SET price=5 WHERE id=2`);
        await preview();
        const file = info.outputPath('生成列公式审阅.sql');
        await stubCrossEngineSqlSave(info, file);
        await result.getByRole('button', { name: structureText.exportReview, exact: true }).click();
        await expect(dialog.getByText(structureText.exportedReview('生成列公式审阅.sql'), { exact: true })).toBeVisible();
        const script = await readFile(file, 'utf8');
        expect(script).toContain('替换生成列表达式会重算目标存量记录');
        expect(script).toContain(unique);
      } else {
        await write(`CREATE INDEX late_formula ON ${targetName}(total)`);
        await apply.click();
        await expect(alert).toContainText('两端表结构已变化');
        expect(await values()).toEqual(original);
        await write(`DROP INDEX late_formula ON ${targetName}`);
        await preview();
      }
      await apply.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.changedGenerations(1) });
      await expect(status.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toBeVisible();
      expect(await values()).toEqual([
        { id: 1, total: '12.00', protected_total: '13.00' },
        { id: 2, total: reverse ? '10.00' : '12.00', protected_total: reverse ? '12.00' : '14.00' },
        { id: 3, total: null, protected_total: null },
      ]);
      if (reverse) expect(await readIndex()).toEqual(originalIndex);
      await write(`UPDATE ${targetName} SET units=5 WHERE id=1`);
      expect(await values()).toContainEqual({ id: 1, total: '20.00', protected_total: '21.00' });
      await compare.click();
      await expect(compare).toBeEnabled();
      await expect(result.getByRole('checkbox', { name: /^total.*替换存储生成列表达式/ })).toHaveCount(0);
      await expect(result.getByRole('row', { name: /目标备注/ })).toBeVisible();
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

test('跨库 ENUM 匹配键按目标成员序号同步，按标签核对和复查删除', async ({}, info) => {
  test.setTimeout(120000);
  const { name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), table = 'enum_forward_sync', pgTable = `"public"."${table}"`;
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await postgres.query(`CREATE TYPE public.enum_forward_state AS ENUM ('待办', '1', '完成', '');
      CREATE TABLE ${pgTable} (state public.enum_forward_state PRIMARY KEY, note varchar(40));
      INSERT INTO ${pgTable} VALUES ('待办','更新'),('1','新增')`);
    await mysql.query(`CREATE TABLE ${table} (state ENUM('完成','','1','待办') PRIMARY KEY, note VARCHAR(40))
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await mysql.query(`INSERT INTO ${table} VALUES ('待办','旧值'),('完成','仅目标有')`);
    const readTarget = async () => (await mysql!.query(`SELECT state, state+0 AS ordinal, note FROM ${table} ORDER BY state`))[0];
    const before = await readTarget();
    const dialog = await open();
    await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(pgTable);
    await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(table);
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await dialog.getByText(text.compareKey, { exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'state → state', exact: true }).check();
    const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
    const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
    const rows = details.getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr');
    const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
    const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
    const previewSync = async () => {
      await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
      await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click({ timeout: 15000 });
      for (const [side, label] of [['changed', '待办'], ['source', '1'], ['target', '完成']]) {
        await details.getByLabel(text.differenceSide).selectOption(side);
        await expect(rows).toHaveCount(1);
        await expect(rows.getByRole('cell').nth(2)).toHaveText(label);
        await rows.getByRole('checkbox').check();
      }
      await comparison.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
      await expect(preview).toContainText(text.keyCounts({ inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }), { timeout: 15000 });
      await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(mysqlDb);
    };
    await previewSync();
    await postgres.query(`INSERT INTO ${pgTable} VALUES ('完成','来源新记录')`);
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('待删除记录的匹配键已出现在来源', { timeout: 15000 });
    expect(await readTarget()).toEqual(before);
    await postgres.query(`DELETE FROM ${pgTable} WHERE state='完成'`);
    await previewSync();
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.compareSyncWritten(2, 1), { timeout: 15000 });
    expect(await readTarget()).toEqual([{ state: '1', ordinal: 3, note: '新增' }, { state: '待办', ordinal: 4, note: '更新' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

test('MySQL 枚举反向匹配 PostgreSQL 按标签同步并拒绝错误序号', async ({}, info) => {
  test.setTimeout(120000);
  const { name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), table = 'enum_reverse_sync', pgTable = `"public"."${table}"`;
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await postgres.query(`CREATE TYPE public.enum_reverse_state AS ENUM ('完成', '😀', '', '1');
      CREATE TABLE ${pgTable} (state public.enum_reverse_state PRIMARY KEY, note varchar(40));
      INSERT INTO ${pgTable} VALUES ('1','旧值'),('完成','仅目标有'),('','相同')`);
    await mysql.query(`CREATE TABLE ${table} (state ENUM('', '1', '😀', '完成', '仅来源') PRIMARY KEY, note VARCHAR(40))
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await mysql.query(`INSERT INTO ${table} VALUES ('1','更新'),('😀','新增'),('','相同')`);
    const readTarget = async () => (await postgres.query(`SELECT state::text, note FROM ${pgTable} AS rules ORDER BY rules.state`)).rows;
    const before = await readTarget();
    const dialog = await open(true);
    await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption(table);
    await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption(pgTable);
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await dialog.getByText(text.compareKey, { exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'state → state', exact: true }).check();
    const compare = dialog.getByRole('button', { name: text.compareTarget, exact: true });
    const alert = dialog.getByRole('alert');
    await mysql.query(`INSERT IGNORE INTO ${table} VALUES ('不合法','序号零')`);
    expect((await mysql.query(`SELECT state+0 AS ordinal FROM ${table} WHERE state+0 = 0`))[0]).toEqual([{ ordinal: 0 }]);
    await compare.click();
    await expect(alert).toContainText('错误序号 0', { timeout: 15000 });
    await mysql.query(`DELETE FROM ${table} WHERE state+0 = 0`);
    await mysql.query(`INSERT INTO ${table} VALUES ('仅来源','成员缺失')`);
    await compare.click();
    await expect(alert).toContainText('目标枚举未声明的成员', { timeout: 15000 });
    expect(await readTarget()).toEqual(before);
    await mysql.query(`DELETE FROM ${table} WHERE state = '仅来源'`);
    const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
    const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
    const rows = details.getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr');
    const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
    const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
    const previewSync = async () => {
      await compare.click();
      await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click({ timeout: 15000 });
      for (const [side, label] of [['changed', '1'], ['source', '😀'], ['target', '完成']]) {
        await details.getByLabel(text.differenceSide).selectOption(side);
        await expect(rows).toHaveCount(1);
        await expect(rows.getByRole('cell').nth(2)).toHaveText(label);
        await rows.getByRole('checkbox').check();
      }
      await comparison.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
      await expect.poll(async () => await preview.isVisible() ? await preview.innerText() : (await alert.allTextContents()).join('；'),
        { timeout: 15000 }).toContain(text.keyCounts({ inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }));
      await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(name);
    };
    await previewSync();
    await mysql.query(`INSERT INTO ${table} VALUES ('完成','来源新记录')`);
    await apply.click();
    await expect(alert).toContainText('待删除记录的匹配键已出现在来源', { timeout: 15000 });
    expect(await readTarget()).toEqual(before);
    await mysql.query(`DELETE FROM ${table} WHERE state = '完成'`);
    await previewSync();
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.compareSyncWritten(2, 1), { timeout: 15000 });
    expect(await readTarget()).toEqual([{ state: '😀', note: '新增' }, { state: '', note: '相同' }, { state: '1', note: '更新' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

for (const reverse of [false, true]) {
  test(`只读比较${reverse ? ' MySQL／MariaDB → PostgreSQL' : ' PostgreSQL → MySQL／MariaDB'} 的配对表结构和键列`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'structure_compare_reverse' : 'structure_compare_forward', qualified = `"public"."${table}"`;
    const unique = table + '_note_id', partial = table + '_partial_note';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified} (id bigint, account varchar(12), note varchar(12) NOT NULL,
        pg_only interval, PRIMARY KEY (id, account), CONSTRAINT ${unique} UNIQUE (note, id))`);
      await postgres.query(`CREATE UNIQUE INDEX ${partial} ON ${qualified}(note) WHERE account = '部分'`);
      await postgres.query(`COMMENT ON TABLE ${qualified} IS 'PG表备注'`);
      await postgres.query(`COMMENT ON COLUMN ${qualified}.note IS 'PG字段备注'`);
      await postgres.query(`INSERT INTO ${qualified} VALUES (7,'A','原值',interval '2 days')`);
      await mysql.query(`CREATE TABLE ${table} (account VARCHAR(12), ref BIGINT, note VARCHAR(8) NULL COMMENT 'MY字段备注',
        my_only ENUM('甲','乙'), PRIMARY KEY (ref, account), UNIQUE KEY my_note_ref (note, ref),
        UNIQUE KEY my_note_prefix (note(2))) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin COMMENT='MY表备注'`);
      await mysql.query(`INSERT INTO ${table} VALUES ('A',7,'原值','甲')`);
      const before = async () => [
        (await postgres.query(`SELECT id, account, note, pg_only::text FROM ${qualified}`)).rows,
        (await mysql!.query(`SELECT * FROM ${table}`))[0],
      ];
      const previous = await before();
      const dialog = await open(reverse), target = reverse ? qualified : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : qualified);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${target} ${reverse ? 'ref' : 'id'} ${text.targetField}`, { exact: true }).selectOption(reverse ? 'id' : 'ref');
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();

      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      await expect(result.getByText(`PG表备注`, { exact: false })).toBeVisible();
      await expect(result.getByText(`MY表备注`, { exact: false })).toBeVisible();
      const columnTable = result.getByRole('table', { name: structureText.columnDifferences, exact: true });
      const note = columnTable.getByRole('row').filter({ hasText: 'PG字段备注' });
      await expect(note).toContainText('MY字段备注');
      await expect(note).toContainText(reverse ? 'note character varying(8)' : 'note VARCHAR(12)');
      await expect(note).toContainText(structureText.columnChanges.type);
      await expect(note).toContainText(structureText.columnChanges.nullable);
      await expect(note).toContainText(structureText.columnChanges.comment);
      await expect(columnTable.getByRole('row').filter({ hasText: reverse ? 'my_only' : 'pg_only' })).toContainText(structureText.columnChanges['unsupported-type']);
      await expect(columnTable.getByRole('row').filter({ hasText: reverse ? 'pg_only' : 'my_only' })).toContainText(structureText.columnChanges['target-only']);
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      const keys = result.getByRole('table', { name: structureText.keyDifferences, exact: true });
      const primary = keys.getByRole('row').filter({ has: page.getByRole('cell', { name: structureText.primary, exact: true }) });
      await expect(primary).toContainText('id、account');
      await expect(primary).toContainText('ref、account');
      await expect(primary).toContainText(structureText.keyStatus.same);
      await expect(keys.getByRole('row').filter({ hasText: unique })).toContainText('my_note_ref');
      await expect(keys.getByRole('row').filter({ hasText: partial })).toContainText(structureText.keyStatus.manual);
      await expect(keys.getByRole('row').filter({ hasText: 'my_note_prefix' })).toContainText(structureText.keyStatus.manual);
      expect(await before()).toEqual(previous);
      await result.getByRole('button', { name: structureText.close, exact: true }).click();
      await expect(result).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库结构换向 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 在反向目标单表和批量同步`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const prefix = reverse ? 'reverse_structure_my' : 'reverse_structure_pg';
    const tables = [prefix + '_a', prefix + '_b', prefix + '_c'];
    const template = prefix + '_template', vacant = prefix + '_vacant';
    const pgName = (table: string) => `"public"."${table}"`;
    const originalTarget = (table: string) => reverse ? pgName(table) : table;
    const formSource = (table: string) => reverse ? table : pgName(table);
    const postgres = pg(name);
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const source = 'id int PRIMARY KEY, quantity int NOT NULL DEFAULT 2';
      const target = 'local_id int PRIMARY KEY, quantity int NOT NULL DEFAULT 8, extra int DEFAULT 7';
      for (const table of tables) {
        await postgres.query(`CREATE TABLE ${pgName(table)} (${reverse ? target : source}); INSERT INTO ${pgName(table)} VALUES (1, 3)`);
        await mysql.query(`CREATE TABLE ${table} (${reverse ? source : target}) ENGINE=InnoDB`);
        await mysql.query(`INSERT INTO ${table} (${reverse ? 'id' : 'local_id'},quantity) VALUES (1,3)`);
      }
      if (reverse) await mysql.query(`CREATE TABLE ${template} (id int PRIMARY KEY) ENGINE=InnoDB`);
      else await postgres.query(`CREATE TABLE ${pgName(template)} (id int PRIMARY KEY)`);
      const dialog = await open(reverse);
      const sourcePicker = dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true });
      const targetPicker = dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true });
      const add = dialog.getByRole('button', { name: text.add, exact: true });
      for (const table of tables) {
        await sourcePicker.selectOption(formSource(table));
        await targetPicker.selectOption(originalTarget(table));
        await add.click();
        await dialog.getByLabel(`${originalTarget(table)} id ${text.targetField}`, { exact: true }).selectOption('local_id');
      }
      await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('create-structure');
      await sourcePicker.selectOption(formSource(template));
      if (reverse) await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
      await dialog.getByLabel(text.targetTableName, { exact: true }).fill(vacant);
      await add.click();
      const compare = () => dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const reverseButton = result.getByRole('button', { name: structureText.reverseCompare, exact: true });
      const reverseRange = result.getByRole('combobox', { name: structureText.reverseCompareScope, exact: true });
      const restore = result.getByRole('button', { name: structureText.originalCompare, exact: true });
      const assertSkipped = async () => {
        await expect(result.getByText(structureText.reverseSkippedCreations(1), { exact: true })).toBeVisible();
        await expect(reverseRange.getByRole('option')).toHaveCount(tables.length + 1);
        await expect(reverseRange.getByRole('option').filter({ hasText: vacant })).toHaveCount(0);
      };
      await compare();
      await assertSkipped();
      const saveReport = result.getByRole('button', { name: structureReportText.save, exact: true });
      const all: CrossEngineStructureReport = JSON.parse(await saveCrossEngineReportFile(dialog, saveReport, info,
        '全部表结构差异', structureReportText, 4, true));
      expect(all).toMatchObject({ format: crossEngineStructureReportFormat, version: 1,
        source: { database: reverse ? mysqlDb : name }, target: { database: reverse ? name : mysqlDb } });
      expect(all.tables.map(table => table.target)).toEqual([...tables.map(originalTarget), reverse ? pgName(vacant) : vacant]);
      expect(all.tables[3].creation?.notes).toBeDefined();
      expect(all.tables[0].columns.find(column => column.source?.name === 'quantity')).toMatchObject({
        source: { defaultValue: { value: '2' } }, target: { defaultValue: { value: '8' } }, changes: ['default'],
      });
      expect(all.tables.every(table => !('plan' in table))).toBe(true);
      await result.getByRole('button', { name: `${structureText.selectTable} ${originalTarget(tables[1])}`, exact: true }).click();
      const one: CrossEngineStructureReport = JSON.parse(await saveCrossEngineReportFile(dialog,
        result.getByRole('button', { name: structureReportText.saveTable, exact: true }), info, '当前表结构差异', structureReportText, 1));
      expect(one.tables).toEqual([all.tables[1]]);
      expect(one.comparedAt).toBe(all.comparedAt);
      await reverseRange.selectOption('0');
      await reverseButton.click();
      await expect(restore).toBeVisible();
      await expect(result.getByText(`${originalTarget(tables[0])} → ${formSource(tables[0])}`, { exact: true })).toBeVisible();
      const switched: CrossEngineStructureReport = JSON.parse(await saveCrossEngineReportFile(dialog, saveReport, info,
        '换向结构差异', structureReportText, 1));
      expect(switched).toMatchObject({ source: all.target, target: all.source,
        tables: [{ source: originalTarget(tables[0]), target: formSource(tables[0]) }] });
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      const mapping = result.getByRole('table', { name: structureText.columnDifferences }).getByRole('row').filter({ hasText: 'local_id' });
      await expect(mapping.getByRole('cell').nth(2).getByText('id', { exact: true })).toBeVisible();
      await restore.click();
      await assertSkipped();

      await reverseRange.selectOption('0');
      await reverseButton.click();
      await expect(restore).toBeVisible();
      await result.getByText(structureText.syncFields, { exact: true }).click();
      await result.getByRole('checkbox', { name: 'extra', exact: true }).check();
      await result.getByRole('checkbox', { name: /^quantity.*设置默认值$/ }).check();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      await expect(result.locator('pre')).toContainText(reverse ? `ALTER TABLE \`${mysqlDb}\`.\`${tables[0]}\`` : `ALTER TABLE ONLY ${pgName(tables[0])}`);
      await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(
        reverse ? `${mysqlDb}.${tables[0]}` : `${name}.public.${tables[0]}`);
      await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: structureText.added(1) })).toContainText(structureText.defaultsChanged(1));
      await expect(dialog.getByLabel(`${originalTarget(tables[0])} extra ${text.targetField}`, { exact: true })).toHaveValue('extra');
      const compareReceipt = dialog.getByRole('button', { name: structureText.compareAfterSync, exact: true });
      await compareReceipt.click();
      const afterSingle: CrossEngineStructureReport = JSON.parse(await saveCrossEngineReportFile(dialog, saveReport, info,
        '单表回执重比', structureReportText, 1));
      expect(afterSingle).toMatchObject({ source: all.target, target: all.source,
        tables: [{ source: originalTarget(tables[0]), target: formSource(tables[0]) }] });
      expect(afterSingle.tables[0].columns.map(column => column.source?.name)).toEqual(['local_id']);
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      const added = result.getByRole('table', { name: structureText.columnDifferences }).getByRole('row').filter({ hasText: 'extra' });
      await expect(added.getByRole('cell').nth(2).getByText('extra', { exact: true })).toBeVisible();
      await expect(added.getByRole('cell').last()).toHaveText(structureText.same);
      await expect(dialog.getByRole('status').filter({ hasText: structureText.added(1) })).toContainText(structureText.defaultsChanged(1));

      await compare();
      await reverseRange.selectOption('');
      await reverseButton.click();
      await expect(restore).toBeVisible();
      await result.getByRole('combobox', { name: structureText.differenceCategory }).selectOption('columns');
      await result.getByRole('button', { name: structureText.selectMatchedChanges }).click();
      await result.getByRole('button', { name: structureText.previewBatchSql }).click();
      const batch = result.getByRole('region', { name: structureText.batchSqlTitle });
      await expect(batch).toContainText(structureText.batchSqlScope(2, reverse));
      await batch.getByRole('textbox', { name: structureText.confirmBatchDatabase }).fill(reverse ? mysqlDb : name);
      await batch.getByRole('button', { name: structureText.applyBatch }).click();
      const batchStatus = dialog.getByRole('region', { name: structureText.batchReceipt }).getByRole('status');
      await expect(batchStatus).toHaveText(structureText.batchVerified(2));
      await compareReceipt.click();
      const afterBatch: CrossEngineStructureReport = JSON.parse(await saveCrossEngineReportFile(dialog, saveReport, info,
        '批量回执重比', structureReportText, 3));
      expect(afterBatch.tables.map(table => [table.source, table.target])).toEqual(tables.map(table => [originalTarget(table), formSource(table)]));
      await expect(batchStatus).toHaveText(structureText.batchVerified(2));
      await expect(result.getByRole('button', { name: structureText.previewBatchSql, exact: true })).toHaveCount(0);
      for (const table of tables) {
        await expect(dialog.getByLabel(`${originalTarget(table)} extra ${text.targetField}`, { exact: true })).toHaveValue('extra');
        const write = `INSERT INTO ${formSource(table)}(id) VALUES (2)`;
        const read = `SELECT id,quantity,extra FROM ${formSource(table)} ORDER BY id`;
        if (reverse) await mysql.query(write); else await postgres.query(write);
        expect(reverse ? (await mysql.query(read))[0] : (await postgres.query(read)).rows)
          .toEqual([{ id: 1, quantity: 3, extra: 7 }, { id: 2, quantity: 8, extra: 7 }]);
      }
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`同步缺失字段 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 应用常量默认值并拒绝旧计划`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'add_columns_reverse' : 'add_columns_forward', qualified = `"public"."${table}"`;
    const comment = "中文 '备注' \\ 原文";
    const defaultText = "中文 '默认' \\ 内容";
    const common = `added_number int, unselected text, with_default bigint NOT NULL DEFAULT -9223372036854775808,
      exact_amount decimal(22,6) NOT NULL DEFAULT 1234567890123456.123456, required_value int NOT NULL`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified} (id int PRIMARY KEY, ${reverse ? 'kept varchar(20)' :
        `added_note varchar(20), ${common}, quote_default varchar(40) DEFAULT $$${defaultText}$$,
        status_flag boolean NOT NULL DEFAULT false, dynamic_default timestamp DEFAULT CURRENT_TIMESTAMP`})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${reverse ?
        `added_note varchar(20) COMMENT ?, ${common}, quote_default varchar(40) DEFAULT ?,
        status_flag int NOT NULL DEFAULT 0, dynamic_default timestamp NULL DEFAULT CURRENT_TIMESTAMP` :
        'kept varchar(20)'}) ENGINE=InnoDB`, reverse ? [comment, defaultText] : []);
      if (reverse) {
        await postgres.query(`INSERT INTO ${qualified} VALUES (7,'保留')`);
        await mysql.query(`INSERT INTO ${table} (id,added_note,added_number,with_default,required_value) VALUES (7,'来源',23,5,2)`);
      } else {
        await mysql.query(`INSERT INTO ${table} VALUES (7,'保留')`);
        await postgres.query(`INSERT INTO ${qualified} (id,added_note,added_number,with_default,required_value) VALUES (7,'来源',23,5,2)`);
        await postgres.query(`COMMENT ON COLUMN ${qualified}.added_note IS $$${comment}$$`);
      }
      const dialog = await open(reverse), target = reverse ? qualified : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : qualified);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: structureText.title, exact: true });
      const confirm = comparison.getByRole('button', { name: structureText.applyAddition, exact: true });
      const preview = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(comparison.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
        await expect(comparison).toBeVisible();
        await comparison.getByText(structureText.addMissing, { exact: true }).click();
        await expect(comparison.getByRole('checkbox', { name: 'required_value', exact: true })).toHaveCount(0);
        await expect(comparison.getByRole('checkbox', { name: 'dynamic_default', exact: true })).toHaveCount(0);
        for (const field of ['added_number', 'added_note', 'with_default', 'exact_amount', 'quote_default', 'status_flag']) {
          await comparison.getByRole('checkbox', { name: field, exact: true }).check();
        }
        await comparison.getByRole('button', { name: structureText.previewAddition, exact: true }).click();
        await expect(comparison.locator('pre')).toContainText(/ADD COLUMN .*added_note[\s\S]+ADD COLUMN .*added_number/);
        await expect(comparison.locator('pre')).toContainText('NOT NULL DEFAULT -9223372036854775808');
        await expect(comparison.locator('pre')).toContainText('NOT NULL DEFAULT 1234567890123456.123456');
        await expect(confirm).toBeDisabled();
        await comparison.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      await preview();
      if (reverse) await postgres.query(`ALTER TABLE ${qualified} ADD COLUMN drift integer`);
      else await mysql.query(`ALTER TABLE ${table} ADD COLUMN drift integer`);
      await confirm.click();
      await expect(dialog.getByText('两端表结构已变化或目标名称有误，请重新比较后确认', { exact: false })).toBeVisible();
      const readAdded = async () => reverse
        ? (await postgres.query(`SELECT column_name AS name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name LIKE 'added_%'`, [table])).rows
        : (await mysql!.query(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME LIKE 'added_%'`, [mysqlDb, table]))[0];
      expect(await readAdded()).toHaveLength(0);
      await preview();
      await confirm.click();
      await expect(dialog.getByRole('status').filter({ hasText: structureText.added(6) })).toBeVisible();
      if (reverse) await postgres.query(`INSERT INTO ${qualified} (id,kept) VALUES (8,'新行')`);
      else await mysql.query(`INSERT INTO ${table} (id,kept) VALUES (8,'新行')`);
      const selections = 'id, kept, added_note, added_number, quote_default, status_flag';
      const rows = reverse
        ? (await postgres.query(`SELECT ${selections}, with_default::text, exact_amount::text FROM ${qualified} ORDER BY id`)).rows
        : (await mysql.query(`SELECT ${selections}, CAST(with_default AS CHAR) AS with_default, CAST(exact_amount AS CHAR) AS exact_amount
          FROM ${table} ORDER BY id`))[0];
      expect(rows).toEqual([[7, '保留'], [8, '新行']].map(([id, kept]) => ({ id, kept, added_note: null, added_number: null,
        quote_default: defaultText, status_flag: 0, with_default: '-9223372036854775808', exact_amount: '1234567890123456.123456' })));
      const remarks = reverse ? (await postgres.query(`SELECT col_description(a.attrelid,a.attnum) AS comment FROM pg_attribute a WHERE a.attrelid=$1::regclass AND a.attname='added_note'`, [qualified])).rows :
        (await mysql.query(`SELECT COLUMN_COMMENT AS comment FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME='added_note'`, [mysqlDb, table]))[0];
      expect(remarks).toEqual([{ comment }]);
      await expect(dialog.getByLabel(`${target} added_note ${text.targetField}`, { exact: true })).toHaveValue('added_note');
      if (reverse) await postgres.query(`ALTER TABLE ${qualified} ALTER COLUMN with_default SET DEFAULT -42`);
      else await mysql.query(`ALTER TABLE ${table} ALTER COLUMN with_default SET DEFAULT -42`);
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      await comparison.getByText(structureText.syncFields, { exact: true }).click();
      await expect(comparison.getByRole('checkbox', { name: 'unselected', exact: true })).toBeVisible();
      await expect(comparison.getByRole('checkbox', { name: 'added_note', exact: true })).toHaveCount(0);
      const columns = comparison.getByRole('table', { name: structureText.columnDifferences, exact: true });
      await expect(columns.getByRole('row').filter({ hasText: 'with_default' })).toContainText(structureText.columnChanges.default);
      await expect(columns.getByRole('row').filter({ hasText: 'exact_amount' })).not.toContainText(structureText.columnChanges.default);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`同步已有异名字段默认值 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留旧值与列定义`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = reverse ? 'sync_defaults_reverse' : 'sync_defaults_forward', pgTable = `"public"."${table}"`;
    const postgres = pg(name), newTitle = "café 'tag' \\ next", sourceTitle = reverse ? newTitle : '汉字';
    const sourceColumns = 'amount decimal(10,2) NOT NULL DEFAULT -5.25, clears int, needs_value int NOT NULL, wrong_type int DEFAULT 1, new_note varchar(10)';
    const targetColumns = 'amount decimal(10,2) NOT NULL DEFAULT 9.5, clears int DEFAULT 11, needs_value int NOT NULL DEFAULT 13, wrong_type bigint DEFAULT 8';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const pgColumns = reverse ? `local_title varchar(40) NOT NULL DEFAULT 'old', ${targetColumns}` :
        `title varchar(40) DEFAULT $$${sourceTitle}$$, ${sourceColumns}`;
      const mysqlColumns = reverse ? `title varchar(40) DEFAULT ?, ${sourceColumns}` :
        `local_title varchar(40) CHARACTER SET latin1 NOT NULL DEFAULT 'old', ${targetColumns}`;
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${pgColumns})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${mysqlColumns}) ENGINE=InnoDB`, reverse ? [sourceTitle] : []);
      if (reverse) await postgres.query(`INSERT INTO ${pgTable} VALUES (1,'existing',10,23,18,88)`);
      else await mysql.query(`INSERT INTO ${table} VALUES (1,'existing',10,23,18,88)`);
      const dialog = await open(reverse), targetName = reverse ? pgTable : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} title ${text.targetField}`, { exact: true }).selectOption('local_title');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const preview = async (amount = '-5.25') => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
        await result.getByText(structureText.syncFields, { exact: true }).click();
        await result.getByRole('checkbox', { name: /^title → local_title.*设置默认值$/ }).check();
        await result.getByRole('checkbox', { name: /^amount.*设置默认值$/ }).check();
        await result.getByRole('checkbox', { name: /^clears.*清除默认值$/ }).check();
        await result.getByRole('checkbox', { name: /^needs_value.*清除默认值$/ }).check();
        await result.getByRole('checkbox', { name: 'new_note', exact: true }).check();
        await expect(result.getByRole('checkbox', { name: /wrong_type/ })).toHaveCount(0);
        await result.getByRole('button', { name: structureText.previewSync }).click();
        await expect(result.locator('pre')).toContainText(/ALTER COLUMN .*local_title.*SET DEFAULT/);
        await expect(result.locator('pre')).toContainText(/ALTER COLUMN .*amount.*SET DEFAULT/);
        await expect(result.locator('pre')).toContainText('SET DEFAULT ' + amount);
        await expect(result.locator('pre')).toContainText(reverse ? /ALTER COLUMN .*clears.*DROP DEFAULT/ : /ALTER COLUMN .*clears.*SET DEFAULT NULL/);
        await expect(result.locator('pre')).toContainText(/ALTER COLUMN .*needs_value.*DROP DEFAULT/);
        await expect(result.locator('pre')).toContainText(/ADD COLUMN .*new_note/);
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const insertTarget = (id: number) => reverse
        ? postgres.query(`INSERT INTO ${pgTable}(id) VALUES ($1)`, [id])
        : mysql!.query(`INSERT INTO ${table}(id) VALUES (?)`, [id]);

      await preview();
      if (reverse) await mysql.query(`ALTER TABLE ${table} ALTER COLUMN amount SET DEFAULT -8.75`);
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText(reverse ?
        '两端表结构已变化' : '字段「local_title」的字符集无法完整保留该默认值');
      await insertTarget(2);
      if (!reverse) await postgres.query(`ALTER TABLE ${pgTable} ALTER COLUMN title SET DEFAULT $$${newTitle}$$`);

      await preview(reverse ? '-8.75' : '-5.25');
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.defaultsChanged(4) });
      await expect(status).toContainText(structureText.added(1));
      await expect(insertTarget(3)).rejects.toMatchObject({ code: reverse ? '23502' : 'ER_NO_DEFAULT_FOR_FIELD' });
      if (reverse) await postgres.query(`INSERT INTO ${pgTable}(id,needs_value) VALUES (3,24)`);
      else await mysql.query(`INSERT INTO ${table}(id,needs_value) VALUES (3,24)`);
      const columns = 'id,local_title,amount,clears,needs_value,wrong_type,new_note';
      const rows = reverse ? (await postgres.query(`SELECT ${columns} FROM ${pgTable} ORDER BY id`)).rows :
        (await mysql.query(`SELECT ${columns} FROM ${table} ORDER BY id`))[0];
      expect((rows as Record<string, unknown>[]).map(row => ({ ...row, wrong_type: Number(row.wrong_type) }))).toEqual([
        { id: 1, local_title: 'existing', amount: '10.00', clears: 23, needs_value: 18, wrong_type: 88, new_note: null },
        { id: 2, local_title: 'old', amount: '9.50', clears: 11, needs_value: 13, wrong_type: 8, new_note: null },
        { id: 3, local_title: newTitle, amount: reverse ? '-8.75' : '-5.25', clears: null, needs_value: 24, wrong_type: 8, new_note: null },
      ]);
      const nullable = reverse ? (await postgres.query(
        "SELECT is_nullable AS nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='local_title'", [table])).rows :
        (await mysql.query("SELECT IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME='local_title'", [mysqlDb, table]))[0];
      expect(nullable).toEqual([{ nullable: 'NO' }]);
      await expect(dialog.getByLabel(`${targetName} new_note ${text.targetField}`, { exact: true })).toHaveValue('new_note');
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库常量时间默认值 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 同步和新建表保留微秒`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = reverse ? 'time_literal_reverse' : 'time_literal_forward';
    const pgTable = `"public"."${table}"`, target = reverse ? pgTable : table, copyName = table + '_copy';
    const copyTable = reverse ? `"public"."${copyName}"` : copyName;
    const postgres = pg(name), day = '2028-02-29', local = '2028-02-29 07:08:09.123456';
    const zoned = '2028-02-29 07:08:09.654321', utc = '2028-02-29 01:38:09.654321', old = '2020-01-01';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query("SET TIME ZONE 'Asia/Kolkata'");
      await mysql.query("SET SESSION time_zone = '+05:30'");
      const targetColumns = `business_day date DEFAULT '${old}', captured LOCALTYPE, cleared_day date DEFAULT '${old}'`;
      const sourceColumns = `business_day date DEFAULT '${day}', captured LOCALTYPE DEFAULT '${local}', cleared_day date,
        event_at INSTANTTYPE NOT NULL DEFAULT 'INSTANTVALUE'`;
      const pgColumns = (reverse ? targetColumns : sourceColumns).replace('LOCALTYPE', 'timestamp(6) without time zone')
        .replace('INSTANTTYPE', 'timestamp(6) with time zone').replace('INSTANTVALUE', zoned + '+05:30');
      const mysqlColumns = (reverse ? sourceColumns : targetColumns).replace('LOCALTYPE', 'DATETIME(6)')
        .replace('INSTANTTYPE', 'TIMESTAMP(6)').replace('INSTANTVALUE', zoned);
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${pgColumns})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${mysqlColumns}) ENGINE=InnoDB`);
      if (reverse) await mysql.query(`ALTER TABLE ${table} MODIFY captured DATETIME(6) DEFAULT '${local}' COMMENT '采集时间'`);
      else await postgres.query(`COMMENT ON COLUMN ${pgTable}.captured IS '采集时间'`);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await targetSql(`INSERT INTO ${target}(id) VALUES (1)`);
      if (reverse) await mysql.query(`INSERT INTO ${table}(id) VALUES (10)`);
      else await postgres.query(`INSERT INTO ${pgTable}(id) VALUES (10)`);
      const sourceName = reverse ? text.mysqlSource : text.source, targetName = reverse ? text.postgresTarget : text.target;
      const dialog = await open(reverse);
      await dialog.getByLabel(sourceName + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel(targetName + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const alert = dialog.getByRole('alert');
      await expect(result.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await result.getByText(structureText.syncFields, { exact: true }).click();
      for (const field of [/^business_day.*设置默认值$/, /^captured.*设置默认值$/, /^captured.*更新字段备注$/, /^cleared_day.*清除默认值$/, /^event_at$/])
        await result.getByRole('checkbox', { name: field }).check();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      await expect(result.locator('pre')).toContainText(utc);
      await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.defaultsChanged(3) });
      await expect(status.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.added(1));
      await targetSql(`INSERT INTO ${target}(id) VALUES (2)`);
      const read = async (name: string) => {
        const rows = await targetSql(`SELECT id, ${reverse ?
          "business_day::text, to_char(captured, 'YYYY-MM-DD HH24:MI:SS.US') AS captured, cleared_day::text, to_char(event_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US') AS event_at" :
          "CAST(business_day AS CHAR) AS business_day, DATE_FORMAT(captured,'%Y-%m-%d %H:%i:%s.%f') AS captured, CAST(cleared_day AS CHAR) AS cleared_day, DATE_FORMAT(event_at,'%Y-%m-%d %H:%i:%s.%f') AS event_at"}
          FROM ${name} ORDER BY id`);
        return 'rows' in rows ? rows.rows : rows[0];
      };
      const expected = { business_day: day, captured: local, cleared_day: null, event_at: utc };
      expect(await read(target)).toEqual([
        { id: 1, business_day: old, captured: null, cleared_day: old, event_at: utc },
        { id: 2, ...expected },
      ]);
      const copy = await open(reverse);
      await copy.getByLabel(text.targetMode, { exact: true }).selectOption('create');
      await copy.getByLabel(sourceName + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      if (reverse) await copy.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
      await copy.getByLabel(text.targetTableName, { exact: true }).fill(copyName);
      await copy.getByRole('button', { name: text.add, exact: true }).click();
      await copy.getByRole('button', { name: text.previewTransfer, exact: true }).click();
      const copying = copy.getByRole('button', { name: text.applyTransfer, exact: true });
      await copying.click();
      const committed = copy.getByRole('status').filter({ hasText: text.created(1, 1) });
      await expect(committed.or(copy.getByRole('alert')).first()).toBeVisible();
      expect(await copy.getByRole('alert').allTextContents()).toEqual([]);
      await targetSql(`INSERT INTO ${copyTable}(id) VALUES (11)`);
      expect(await read(copyTable)).toEqual([{ id: 10, ...expected }, { id: 11, ...expected }]);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库原生 JSON 和 jsonb ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保真传输与按键同步`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const maria = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb';
    const table = reverse ? 'native_json_reverse' : 'native_json_forward', pgTable = `"public"."${table}"`;
    const source = reverse ? table : pgTable, target = reverse ? pgTable : table, copyName = table + '_copy';
    const copyTable = reverse ? `"public"."${copyName}"` : copyName;
    const sourcePicker = (reverse ? text.mysqlSource : text.source) + endpoint.table;
    const postgres = pg(name);
    const original = '{"z":18446744073709551615,"a":[9007199254740993,null,0.125],"s":"😀"}';
    const raw = maria ? '{ "x":9007199254740993, "tag":"中文", "tag":"原文" }' : '{ "x":9007199254740993, "tag":"中文" }';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${pgTable}(id int PRIMARY KEY, doc jsonb, raw_doc json${reverse ? '' : ', extra_doc jsonb'})`);
      await mysql.query(`CREATE TABLE ${table}(id int PRIMARY KEY, doc JSON, raw_doc JSON${reverse ? ', extra_doc JSON' : ''}) ENGINE=InnoDB`);
      const addSource = async (id: number, doc: string | null, textValue: string) => {
        if (reverse) await mysql!.execute(`INSERT INTO ${source}(id,doc,raw_doc) VALUES (?,?,?)`, [id, doc, textValue]);
        else await postgres.query(`INSERT INTO ${source}(id,doc,raw_doc) VALUES ($1,$2,$3)`, [id, doc, textValue]);
      };
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const existing = async () => {
        const dialog = await open(reverse);
        await dialog.getByLabel(sourcePicker, { exact: true }).selectOption(source);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        return dialog;
      };
      await addSource(1, original, raw);
      await addSource(2, null, 'null');
      const reject = async (doc: string, rawValue: string, error: string) => {
        await addSource(9, doc, rawValue);
        const dialog = await existing();
        await dialog.getByRole('button', { name: text.preview, exact: true }).click();
        await expect(dialog.getByRole('alert')).toContainText(error);
        await expect(dialog.getByRole('button', { name: text.apply, exact: true })).toHaveCount(0);
        if (reverse) await mysql!.query(`DELETE FROM ${source} WHERE id=9`);
        else await postgres.query(`DELETE FROM ${source} WHERE id=9`);
      };
      if (reverse) {
        await reject('{"nul":"\\u0000"}', 'null', 'Unicode');
        if (maria) {
          await reject('{"x":1,"\\u0078":2}', 'null', '重复');
          await reject('{"outside":1e200000}', 'null', '无法保存所选 jsonb 文档');
        }
      } else if (!maria) {
        await reject('null', '{"x":1,"\\u0078":2}', '重复');
        await reject('{"number":0.123456789012345678901}', 'null', '丢失精度或改变');
      }

      const copy = await open(reverse);
      await copy.getByLabel(text.targetMode, { exact: true }).selectOption('create');
      await copy.getByLabel(sourcePicker, { exact: true }).selectOption(source);
      if (reverse) await copy.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
      await copy.getByLabel(text.targetTableName, { exact: true }).fill(copyName);
      await copy.getByRole('button', { name: text.add, exact: true }).click();
      await copy.getByRole('button', { name: text.previewTransfer, exact: true }).click();
      await copy.getByRole('button', { name: text.applyTransfer, exact: true }).click();
      await expect(copy.getByRole('status').filter({ hasText: text.created(1, 2) }).or(copy.getByRole('alert')).first()).toBeVisible();
      expect(await copy.getByRole('alert').allTextContents()).toEqual([]);
      const read = async (relation: string) => {
        const readValue = reverse ? "doc->>'z' AS large, doc->'a'->>0 AS first, doc->>'s' AS emoji, raw_doc::text AS raw_value" :
          "JSON_UNQUOTE(JSON_EXTRACT(doc,'$.z')) AS large, JSON_UNQUOTE(JSON_EXTRACT(doc,'$.a[0]')) AS first, JSON_UNQUOTE(JSON_EXTRACT(doc,'$.s')) AS emoji, CAST(raw_doc AS CHAR) AS raw_value";
        const rows = await targetSql(`SELECT id, ${readValue} FROM ${relation} ORDER BY id`);
        return ('rows' in rows ? rows.rows : rows[0]) as { id: number; large: string | null; first: string | null; emoji: string | null; raw_value: string }[];
      };
      const first = { id: 1, large: '18446744073709551615', first: '9007199254740993', emoji: '😀' };
      expect(await read(copyTable)).toMatchObject([first, { id: 2, large: null, first: null, raw_value: 'null' }]);
      if (!reverse || maria) expect((await read(copyTable))[0].raw_value).toBe(raw);
      if (!reverse) {
        const [definition] = await mysql.query(`SHOW CREATE TABLE ${copyName}`);
        expect((definition as Record<string, string>[])[0]['Create Table']).toMatch(maria ? /json_valid\(`doc`\)/i : /`doc` json/i);
      }

      const dialog = await existing();
      const alert = dialog.getByRole('alert');
      await dialog.getByRole('button', { name: text.preview, exact: true }).click();
      await dialog.getByRole('button', { name: text.apply, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      const structure = dialog.getByRole('region', { name: structureText.title, exact: true });
      await structure.getByText(structureText.addMissing, { exact: true }).click();
      await structure.getByRole('checkbox', { name: 'extra_doc', exact: true }).check();
      await structure.getByRole('button', { name: structureText.previewAddition, exact: true }).click();
      await structure.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      await structure.getByRole('button', { name: structureText.applyAddition, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: structureText.added(1) }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);

      await targetSql(`UPDATE ${target} SET doc='{}' WHERE id=1`);
      await dialog.getByText(text.compareKey, { exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).check();
      await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click();
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const rows = details.getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr');
      await expect(rows).toHaveCount(1);
      await rows.getByRole('checkbox').check();
      await comparison.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
      await expect(dialog.getByRole('region', { name: text.compareSyncPreview, exact: true })).toContainText(
        text.keyCounts({ inserted: 0, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }));
      await dialog.getByRole('button', { name: text.compareSyncApply, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.written(1) }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      expect(await read(target)).toMatchObject([first, { id: 2, large: null, first: null, raw_value: 'null' }]);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库 JSON 常量默认值 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 随建表和结构补建迁移`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const maria = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb';
    const pgName = (table: string) => `"public"."${table}"`;
    const table = 'json_default_source', source = reverse ? table : pgName(table);
    const postgres = pg(name);
    const raw = reverse && !maria ? '{ "x":9007199254740993 }' : '{ "x":1, "x":9007199254740993 }';
    const doc = '{ "n":9007199254740993, "s":"a\'😀\\\\b" }';
    const pgLiteral = (value: string) => "'" + value.replaceAll("'", "''") + "'";
    const nativeLiteral = (value: string) => '(CONVERT(0x' + Buffer.from(value, 'utf8').toString('hex') + ' USING utf8mb4))';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const badPrecision = !reverse && !maria;
      if (reverse) {
        await mysql.query(`CREATE TABLE ${source}(id int PRIMARY KEY, doc JSON NOT NULL DEFAULT ${nativeLiteral(doc)},
          raw_doc JSON DEFAULT ${nativeLiteral(raw)}, empty_doc JSON DEFAULT (JSON_ARRAY()), null_doc JSON DEFAULT ${nativeLiteral('null')},
          manual_doc JSON DEFAULT (JSON_OBJECT('tracked',1)), uncertain_doc JSON DEFAULT ('{"q":"?"}')) ENGINE=InnoDB`);
        await mysql.query(`INSERT INTO ${source}(id) VALUES (1)`);
      } else {
        await postgres.query('SET standard_conforming_strings = on');
        await postgres.query(`CREATE TABLE ${source}(id int PRIMARY KEY, doc jsonb NOT NULL DEFAULT ${pgLiteral(doc)}::jsonb,
          raw_doc json DEFAULT ${pgLiteral(raw)}::json, empty_doc jsonb DEFAULT '[]'::jsonb, null_doc jsonb DEFAULT 'null'::jsonb,
          manual_doc jsonb DEFAULT jsonb_build_object('tracked',1), uncertain_doc jsonb)`);
        await postgres.query(`INSERT INTO ${source}(id) VALUES (1)`);
        if (badPrecision) await postgres.query(`ALTER TABLE ${source} ALTER doc SET DEFAULT '{"n":0.123456789012345678901}'::jsonb`);
      }
      for (const structureOnly of [false, true]) {
        const targetName = structureOnly ? 'json_default_structure' : 'json_default_copy';
        const target = reverse ? pgName(targetName) : targetName;
        const dialog = await open(reverse);
        const alert = dialog.getByRole('alert');
        await dialog.getByLabel(text.targetMode, { exact: true }).selectOption(structureOnly ? 'create-structure' : 'create');
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
        if (reverse) await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
        await dialog.getByLabel(text.targetTableName, { exact: true }).fill(targetName);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        if (structureOnly) {
          await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
          const result = dialog.getByRole('region', { name: structureText.title, exact: true });
          await result.getByText(structureText.createMissing, { exact: true }).click();
          await result.getByRole('checkbox', { name: structureText.createTable(targetName), exact: true }).check();
          await result.getByRole('button', { name: structureText.previewCreation, exact: true }).click();
          await result.getByRole('textbox', { name: structureText.confirmTarget, exact: true }).fill(
            reverse ? `${name}.public.${targetName}` : `${mysqlDb}.${targetName}`);
          await result.getByRole('button', { name: structureText.applyCreation, exact: true }).click();
          await expect(dialog.getByRole('status').filter({ hasText: structureText.created }).or(alert).first()).toBeVisible();
          expect(await alert.allTextContents()).toEqual([]);
        } else {
          const preview = dialog.getByRole('button', { name: text.previewTransfer, exact: true });
          const apply = dialog.getByRole('button', { name: text.applyTransfer, exact: true });
          if (badPrecision) {
            await preview.click();
            await expect(alert).toContainText('丢失精度或改变');
            await expect(apply).toHaveCount(0);
            const [rows] = await mysql.query('SHOW TABLES LIKE ?', [targetName]);
            expect(rows).toEqual([]);
            await postgres.query(`ALTER TABLE ${source} ALTER doc SET DEFAULT ${pgLiteral(doc)}::jsonb`);
          }
          await preview.click();
          await apply.click();
          await expect(dialog.getByRole('status').filter({ hasText: text.created(1, 1) }).or(alert).first()).toBeVisible();
          expect(await alert.allTextContents()).toEqual([]);
        }
        const read = async () => reverse ? (await postgres.query(`SELECT id, doc::text, raw_doc::text, empty_doc::text, null_doc::text,
          manual_doc::text, uncertain_doc::text FROM ${target} ORDER BY id`)).rows : (await mysql!.query(`SELECT id, CAST(doc AS CHAR) AS doc,
          CAST(raw_doc AS CHAR) AS raw_doc, CAST(empty_doc AS CHAR) AS empty_doc, CAST(null_doc AS CHAR) AS null_doc,
          CAST(manual_doc AS CHAR) AS manual_doc, CAST(uncertain_doc AS CHAR) AS uncertain_doc FROM ${target} ORDER BY id`))[0] as Record<string, string | number | null>[];
        expect(await read()).toHaveLength(structureOnly ? 0 : 1);
        if (reverse) await postgres.query(`INSERT INTO ${target}(id) VALUES (9)`);
        else await mysql.query(`INSERT INTO ${target}(id) VALUES (9)`);
        const after = (await read()).at(-1)!;
        expect(after).toMatchObject({ id: 9, empty_doc: '[]', null_doc: 'null', manual_doc: null, uncertain_doc: null });
        expect(after.doc).toContain('9007199254740993');
        expect(after.doc).toContain('😀');
        if (!reverse || maria) expect(after.raw_doc).toBe(raw);
      }
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库同步已有 JSON 默认值 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 设置、清除和补列`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const maria = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb';
    const table = reverse ? 'json_default_existing_reverse' : 'json_default_existing_forward', qualified = `"public"."${table}"`;
    const source = reverse ? table : qualified, target = reverse ? qualified : table;
    const document = '{ "n":9007199254740993, "s":"引号\'😀" }';
    const raw = reverse && !maria ? '{ "k":9007199254740993 }' : '{ "k":1, "k":9007199254740993 }';
    const pgValue = (text: string) => "'" + text.replaceAll("'", "''") + "'";
    const mysqlValue = (text: string) => `(CONVERT(0x${Buffer.from(text).toString('hex')} USING utf8mb4))`;
    const incompatible = !reverse && !maria || reverse && maria;
    const postgres = pg(name);
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified}(id int PRIMARY KEY,
        doc jsonb ${reverse ? "DEFAULT '{}'" : `NOT NULL DEFAULT ${pgValue(document)}`},
        clear_doc jsonb ${reverse ? "DEFAULT 'null'" : ''},
        raw_doc json ${reverse ? "DEFAULT '{}'" : `DEFAULT ${pgValue(raw)}`},
        reject_doc ${reverse ? 'jsonb' : 'json'} ${!reverse && incompatible ? `DEFAULT ${pgValue(raw)}` : ''}, reject_long_doc jsonb
        ${reverse ? '' : ", extra_doc jsonb NOT NULL DEFAULT 'null'"})`);
      const mysqlRawType = !reverse && !maria ? 'LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin' : 'JSON';
      await mysql.query(`CREATE TABLE ${table}(id int PRIMARY KEY,
        doc JSON ${reverse ? `NOT NULL DEFAULT ${mysqlValue(document)}` : `DEFAULT ${mysqlValue('{}')}`},
        clear_doc JSON ${reverse ? '' : `DEFAULT ${mysqlValue('null')}`},
        raw_doc ${mysqlRawType} DEFAULT ${mysqlValue(reverse ? raw : '{}')} ${reverse ? "COMMENT '保留原文'" : ''},
        reject_doc JSON ${reverse && incompatible ? `DEFAULT ${mysqlValue('{"n":1e200000}')}` : ''},
        reject_long_doc JSON ${reverse && maria ? `DEFAULT ${mysqlValue('{"n":1e5000}')}` : ''}
        ${reverse ? `, extra_doc JSON NOT NULL DEFAULT ${mysqlValue('null')}` : ''}) ENGINE=InnoDB`);
      if (!reverse) await postgres.query(`COMMENT ON COLUMN ${qualified}.raw_doc IS '保留原文'`);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await targetSql(`INSERT INTO ${target}(id,doc,clear_doc,raw_doc) VALUES (1,'{"old":7}','[]','{}')`);
      const dialog = await open(reverse);
      const alert = dialog.getByRole('alert');
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
      await compare.click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      await result.getByText(structureText.syncFields, { exact: true }).click();
      await result.getByRole('checkbox', { name: `doc · ${structureText.setDefault}`, exact: true }).check();
      await result.getByRole('checkbox', { name: `doc · ${structureText.requireValue}`, exact: true }).check();
      await result.getByRole('checkbox', { name: `clear_doc · ${structureText.dropDefault}`, exact: true }).check();
      await result.getByRole('checkbox', { name: `raw_doc · ${structureText.setDefault}`, exact: true }).check();
      await result.getByRole('checkbox', { name: `raw_doc · ${structureText.setColumnComment}`, exact: true }).check();
      await result.getByRole('checkbox', { name: 'extra_doc', exact: true }).check();
      if (incompatible) {
        await expect(result.getByRole('row').filter({ hasText: 'reject_doc' })).toContainText('目标无法无损保存该 JSON 默认值');
        await expect(result.getByRole('checkbox', { name: /reject_doc/ })).toHaveCount(0);
      }
      if (reverse && maria) {
        await expect(result.getByRole('row').filter({ hasText: 'reject_long_doc' })).toContainText('目标无法无损保存该 JSON 默认值');
        await expect(result.getByRole('checkbox', { name: /reject_long_doc/ })).toHaveCount(0);
      }
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      if (!reverse) await expect(result.locator('pre')).toContainText('ALGORITHM=COPY');
      await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? `${name}.public.${table}` : `${mysqlDb}.${table}`);
      await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: structureText.defaultsChanged(3) }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);

      await targetSql(`INSERT INTO ${target}(id) VALUES (2)`);
      const read = await targetSql(reverse ? `SELECT id, doc::text, clear_doc::text, raw_doc::text, extra_doc::text FROM ${target} ORDER BY id` :
        `SELECT id, CAST(doc AS CHAR) AS doc, CAST(clear_doc AS CHAR) AS clear_doc, CAST(raw_doc AS CHAR) AS raw_doc,
          CAST(extra_doc AS CHAR) AS extra_doc FROM ${target} ORDER BY id`);
      const rows = ('rows' in read ? read.rows : read[0]) as Record<string, string | number | null>[];
      expect(rows).toMatchObject([{ id: 1, clear_doc: '[]', raw_doc: '{}', extra_doc: 'null' }, { id: 2, clear_doc: null, extra_doc: 'null' }]);
      expect(rows[0].doc).toContain('7');
      expect(rows[1].doc).toContain('9007199254740993');
      expect(rows[1].doc).toContain('😀');
      if (!reverse || maria) expect(rows[1].raw_doc).toBe(raw);
      await compare.click();
      // 回读后的默认值、可空性及新增列已经与来源对齐。
      await expect(result.getByRole('checkbox', { name: /^(doc |clear_doc |raw_doc |extra_doc$)/ })).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库文本与原生 JSON ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 预检、追加及按键同步`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const maria = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb';
    const table = 'json_text_' + (reverse ? 'reverse' : 'forward'), qualified = `"public"."${table}"`;
    const source = reverse ? table : qualified, target = reverse ? qualified : table;
    const postgres = pg(name);
    const native = '{ "n":9007199254740993, "emoji":"😀" }';
    const raw = reverse || maria ? '{ "key":"原文", "key":9007199254740993 }' : native;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified}(id int PRIMARY KEY, doc ${reverse ? 'jsonb' : 'text'},
        native_doc ${reverse ? 'text' : 'json'}, raw_doc ${reverse ? 'json' : 'varchar(200)'})`);
      await mysql.query(`CREATE TABLE ${table}(id int PRIMARY KEY, doc ${reverse ? 'TEXT' : 'JSON'},
        native_doc ${reverse ? 'JSON' : 'LONGTEXT'}, raw_doc ${reverse ? 'VARCHAR(200)' : 'JSON'}) ENGINE=InnoDB`);
      const insert = (id: number, doc: string | null, rawDoc: string | null) => reverse ?
        mysql!.execute(`INSERT INTO ${source} VALUES (?,?,?,?)`, [id, doc, rawDoc === null ? null : native, rawDoc]) :
        postgres.query(`INSERT INTO ${source} VALUES ($1,$2,$3,$4)`, [id, doc, rawDoc === null ? null : native, rawDoc]);
      const readTarget = async () => (reverse ?
        (await postgres.query(`SELECT id, doc::text, native_doc, raw_doc::text FROM ${target} ORDER BY id`)).rows :
        (await mysql!.query(`SELECT id, CAST(doc AS CHAR) AS doc, native_doc, CAST(raw_doc AS CHAR) AS raw_doc FROM ${target} ORDER BY id`))[0]) as
        { id: number; doc: string | null; native_doc: string | null; raw_doc: string | null }[];
      await insert(1, native, raw);
      await insert(2, null, null);
      await insert(3, 'null', 'null');
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const alert = dialog.getByRole('alert');
      const preview = dialog.getByRole('button', { name: text.preview, exact: true });
      const apply = dialog.getByRole('button', { name: text.apply, exact: true });
      const reject = async (doc: string, rawDoc: string, message: string) => {
        await insert(9, doc, rawDoc);
        await preview.click();
        await expect(alert).toContainText(message);
        await expect(apply).toHaveCount(0);
        expect(await readTarget()).toEqual([]);
        if (reverse) await mysql!.query(`DELETE FROM ${source} WHERE id=9`);
        else await postgres.query(`DELETE FROM ${source} WHERE id=9`);
      };
      await reject('{"broken":', 'null', 'JSON');
      await reject('null', '{"broken":', 'JSON');
      if (reverse || !maria) await reject('{"x":1,"x":2}', 'null', '重复');
      if (!reverse && !maria) await reject('{"n":0.123456789012345678901}', 'null', '丢失精度或改变');
      await preview.click();
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      const before = await readTarget();
      expect(before[0].doc).toContain('9007199254740993');
      expect(before[0].doc).toContain('😀');
      const [mysqlText] = await mysql.query(`SELECT CAST(native_doc AS CHAR) AS value FROM ${table} WHERE id=1`);
      expect(before[0].native_doc).toBe(reverse ? (mysqlText as { value: string }[])[0].value : native);
      if (reverse || maria) expect(before[0].raw_doc).toBe(raw);
      expect(before.slice(1)).toMatchObject([{ id: 2, doc: null, raw_doc: null }, { id: 3, doc: 'null', raw_doc: 'null' }]);

      if (reverse) await postgres.query(`UPDATE ${target} SET doc='{}' WHERE id=1`);
      else await mysql.query(`UPDATE ${target} SET doc='{}' WHERE id=1`);
      await dialog.getByText(text.compareKey, { exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).check();
      await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click();
      const rows = dialog.getByRole('region', { name: text.differenceDetails, exact: true })
        .getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr');
      await expect(rows).toHaveCount(1);
      await rows.getByRole('checkbox').check();
      await comparison.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
      await expect(dialog.getByRole('region', { name: text.compareSyncPreview, exact: true })).toContainText(
        text.keyCounts({ inserted: 0, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }));
      await dialog.getByRole('button', { name: text.compareSyncApply, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.written(1) }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      expect(await readTarget()).toEqual(before);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库 TIME 和 interval ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留时长、默认值与匹配键`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = reverse ? 'time_duration_reverse' : 'time_duration_forward';
    const pgTable = `"public"."${table}"`, target = reverse ? pgTable : table, copyName = table + '_copy';
    const copyTable = reverse ? `"public"."${copyName}"` : copyName;
    const postgres = pg(name), time = '09:12:13.123456', span = '-33:10:22.654321', pause = '-02:10:03';
    const firstSpan = '-35:12:07.987654';
    const limit = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb' ? '838:59:59.999999' : '838:59:59.000000';
    const source = reverse ? table : pgTable;
    const sourceLabel = (reverse ? text.mysqlSource : text.source) + endpoint.table;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query("SET IntervalStyle = 'postgres'");
      const oldDefaults = "moment TIME(6) NOT NULL DEFAULT '00:00:00', elapsed INTERVAL(6) NOT NULL UNIQUE";
      const newDefaults = `moment TIME(6) NOT NULL DEFAULT '${time}', elapsed INTERVAL(6) NOT NULL DEFAULT '${span}' UNIQUE,
        break_span INTERVAL(0) DEFAULT '${pause}'`;
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${reverse ? oldDefaults : newDefaults})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${(reverse ? newDefaults : oldDefaults).replaceAll('INTERVAL(', 'TIME(')}) ENGINE=InnoDB`);
      const sourceSql = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await sourceSql(`INSERT INTO ${source}(id,moment,elapsed) VALUES
        (1, '${time}', '${firstSpan}'), (2, '24:00:00', '${limit}'),
        (3, '${reverse ? '-01:02:03.123456' : '01:02:03.123456'}', '${reverse ? '48:05:00' : '1 day'}')`);
      const existing = async () => {
        const dialog = await open(reverse);
        await dialog.getByLabel(sourceLabel, { exact: true }).selectOption(source);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        return dialog;
      };
      const blocked = await existing();
      await blocked.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(blocked.getByRole('alert')).toContainText(reverse ? '来源字段「moment」' : '来源字段「elapsed」');
      await expect(blocked.getByRole('button', { name: text.apply, exact: true })).toHaveCount(0);
      if (!reverse && process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mysql') {
        await sourceSql(`UPDATE ${source} SET elapsed=INTERVAL '838:59:59.000001' WHERE id=3`);
        const bounded = await existing();
        await bounded.getByRole('button', { name: text.preview, exact: true }).click();
        await expect(bounded.getByRole('alert')).toContainText('来源字段「elapsed」');
      }
      if (!reverse) await sourceSql(`DELETE FROM ${source} WHERE id=3`);

      const copy = await open(reverse);
      await copy.getByLabel(text.targetMode, { exact: true }).selectOption('create');
      await copy.getByLabel(sourceLabel, { exact: true }).selectOption(source);
      if (reverse) await copy.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
      await copy.getByLabel(text.targetTableName, { exact: true }).fill(copyName);
      await copy.getByRole('button', { name: text.add, exact: true }).click();
      await copy.getByRole('button', { name: text.previewTransfer, exact: true }).click();
      await copy.getByRole('button', { name: text.applyTransfer, exact: true }).click();
      const copied = copy.getByRole('status').filter({ hasText: text.created(1, reverse ? 3 : 2) });
      await expect(copied.or(copy.getByRole('alert')).first()).toBeVisible();
      expect(await copy.getByRole('alert').allTextContents()).toEqual([]);
      const read = async (relation: string) => {
        const selection = ['moment', 'elapsed', 'break_span'].map(column => reverse ?
          `${column}::text AS ${column}` : `CAST(${column} AS CHAR) AS ${column}`).join(', ');
        const result = await targetSql(`SELECT id,${selection} FROM ${relation} ORDER BY id`);
        return 'rows' in result ? result.rows : result[0];
      };
      const expected = [
        { id: 1, moment: time, elapsed: firstSpan, break_span: pause },
        { id: 2, moment: reverse ? '24:00:00' : '24:00:00.000000',
          elapsed: reverse ? limit.replace(/\.0+$/, '') : limit, break_span: pause },
      ];
      await targetSql(`INSERT INTO ${copyTable}(id) VALUES (10)`);
      expect(await read(copyTable)).toEqual([...expected,
        ...(reverse ? [{ id: 3, moment: '-01:02:03.123456', elapsed: '48:05:00', break_span: pause }] : []),
        { id: 10, moment: time, elapsed: span, break_span: pause },
      ]);
      if (reverse) await sourceSql(`DELETE FROM ${source} WHERE id=3`);

      const dialog = await existing();
      const alert = dialog.getByRole('alert');
      await dialog.getByRole('button', { name: text.preview, exact: true }).click();
      await dialog.getByRole('button', { name: text.apply, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);

      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      await expect(result.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await result.getByText(structureText.syncFields, { exact: true }).click();
      for (const field of [/^moment.*设置默认值$/, /^elapsed.*设置默认值$/, /^break_span$/])
        await result.getByRole('checkbox', { name: field }).check();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
      const synced = dialog.getByRole('status').filter({ hasText: structureText.defaultsChanged(2) });
      await expect(synced.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(synced).toContainText(structureText.added(1));
      expect(await read(target)).toEqual(expected);

      await targetSql(`INSERT INTO ${target}(id,moment,elapsed) VALUES (4,'04:00:00','-24:00:00.777777')`);
      await dialog.getByText(text.compareKey, { exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'elapsed → elapsed', exact: true }).check();
      await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click();
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      await details.getByLabel(text.differenceSide).selectOption('target');
      const rows = details.getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr');
      await expect(rows).toHaveCount(1);
      await rows.getByRole('checkbox').check();
      await comparison.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(reverse ? name : mysqlDb);
      await dialog.getByRole('button', { name: text.compareSyncApply, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.compareSyncWritten(0, 1) }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      expect(await read(target)).toEqual(expected);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库同步时间精度 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 核对存量和默认值`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = reverse ? 'time_precision_reverse' : 'time_precision_forward', pgTable = `"public"."${table}"`;
    const postgres = pg(name), target = reverse ? pgTable : table;
    const time = '2028-02-29 07:08:09.';
    const columns = (postgres: boolean, source: boolean) => {
      const ordinary = (precision: number) => postgres ? `timestamp(${precision}) without time zone` : `DATETIME(${precision})`;
      const precision = source ? 6 : 3;
      const clock = postgres ? `timestamp(${precision}) with time zone` : reverse ? `TIMESTAMP(${precision}) NULL` : `DATETIME(${precision})`;
      return `id int PRIMARY KEY,
        shrink_at ${ordinary(source ? 3 : 6)} DEFAULT '${time}${source ? '222' : '123456'}',
        grow_clock ${clock} DEFAULT CURRENT_TIMESTAMP(${precision}),
        grow_const ${ordinary(precision)} DEFAULT '${time}${source ? '654321' : '654'}',
        keep_at ${ordinary(source ? 3 : 6)} DEFAULT '${time}${source ? '666' : '444000'}'`;
    };
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query("SET TIME ZONE 'UTC'");
      await mysql.query("SET SESSION time_zone = '+00:00'");
      await postgres.query(`CREATE TABLE ${pgTable} (${columns(true, !reverse)})`);
      await mysql.query(`CREATE TABLE ${table} (${columns(false, reverse)}) ENGINE=InnoDB`);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const read = async (sql: string) => {
        const result = await targetSql(sql);
        return 'rows' in result ? result.rows : result[0];
      };
      await targetSql(`CREATE INDEX ${table}_index ON ${target}(grow_const)`);
      await targetSql(`INSERT INTO ${target}(id, shrink_at, grow_clock) VALUES (1, '${time}987654', '${time}333')`);
      const precision = () => read(reverse ?
        `SELECT column_name AS name, datetime_precision::int AS digits FROM information_schema.columns
          WHERE table_schema='public' AND table_name='${table}' AND datetime_precision IS NOT NULL ORDER BY ordinal_position` :
        `SELECT column_name AS name, CAST(datetime_precision AS UNSIGNED) AS digits FROM information_schema.columns
          WHERE table_schema='${mysqlDb}' AND table_name='${table}' AND datetime_precision IS NOT NULL ORDER BY ordinal_position`);
      const value = (field: string) => reverse ? `to_char(${field}, 'YYYY-MM-DD HH24:MI:SS.US')` : `DATE_FORMAT(${field},'%Y-%m-%d %H:%i:%s.%f')`;
      const readRows = () => read(`SELECT id, ${['shrink_at', 'grow_clock', 'grow_const', 'keep_at']
        .map(column => value(column) + ' AS ' + column).join(', ')} FROM ${target} ORDER BY id`);
      const nativeClockDefault = async () => {
        const rows = await read(`SELECT column_default AS default_expression FROM information_schema.columns WHERE
          table_schema='${reverse ? 'public' : mysqlDb}' AND table_name='${table}' AND column_name='grow_clock'`) as { default_expression: string }[];
        return rows[0].default_expression;
      };

      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const alert = dialog.getByRole('alert');
      const preview = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(alert).first()).toBeVisible();
        expect(await alert.allTextContents()).toEqual([]);
        await result.getByText(structureText.syncFields, { exact: true }).click();
        for (const field of [/^shrink_at.*缩容至.*并同步来源默认值$/, /^grow_clock.*扩容至.*并同步来源默认值$/, /^keep_at.*缩容至/])
          await result.getByRole('checkbox', { name: field }).check();
        await result.getByRole('checkbox', { name: /^grow_const.*设置默认值.*需一并扩容/ }).check();
        await expect(result.getByRole('checkbox', { name: /^grow_const.*扩容至/ })).toBeChecked();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        const sql = result.locator('pre');
        await expect(sql).toContainText(reverse ? /ALTER COLUMN "grow_clock" TYPE timestamptz\(6\)/ : /MODIFY COLUMN `grow_clock` DATETIME\(6\)/i);
        await expect(sql).toContainText(reverse ? /SET DEFAULT pg_catalog\.statement_timestamp\(\)/ : /DEFAULT \(UTC_TIMESTAMP\(6\)\)/i);
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      const original = await precision(), originalRows = await readRows(), originalClock = await nativeClockDefault();
      await preview();
      await apply.click();
      await expect(alert).toContainText('目标字段「shrink_at」存在无法无损存入新类型的值');
      expect(await precision()).toEqual(original);
      expect(await readRows()).toEqual(originalRows);
      expect(await nativeClockDefault()).toBe(originalClock);

      await targetSql(`UPDATE ${target} SET shrink_at='${time}987000' WHERE id=1`);
      await preview();
      await apply.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.narrowed(2) });
      await expect(status.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.widened(2));
      await expect(status).toContainText(structureText.defaultsChanged(3));
      expect(await precision()).toEqual([
        { name: 'shrink_at', digits: 3 }, { name: 'grow_clock', digits: 6 }, { name: 'grow_const', digits: 6 }, { name: 'keep_at', digits: 3 },
      ]);
      expect(await nativeClockDefault()).toMatch(reverse ? /statement_timestamp\(\)/ : /utc_timestamp\(6\)/i);
      await targetSql(`INSERT INTO ${target}(id) VALUES (2)`);
      expect(await readRows()).toEqual([
        { id: 1, shrink_at: time + '987000', grow_clock: time + '333000', grow_const: time + '654000', keep_at: time + '444000' },
        { id: 2, shrink_at: time + '222000', grow_clock: expect.stringMatching(/\.\d{6}$/), grow_const: time + '654321', keep_at: time + '444000' },
      ]);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库同步时间默认值 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保持本地及 UTC 时钟`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = reverse ? 'time_defaults_reverse' : 'time_defaults_forward', pgTable = `"public"."${table}"`;
    const postgres = pg(name), target = reverse ? pgTable : table;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${reverse ?
        'captured timestamp(3) without time zone NOT NULL, zulu timestamp(3) without time zone, instant timestamp(3) with time zone' :
        'local_time timestamp(3) without time zone DEFAULT LOCALTIMESTAMP(3), zulu timestamp(3) with time zone DEFAULT now()'})`);
      if (!reverse) await postgres.query(`COMMENT ON COLUMN ${pgTable}.local_time IS '采集时间'`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${reverse ?
        "local_time DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '采集时间', zulu DATETIME(3) DEFAULT (UTC_TIMESTAMP(3)), instant TIMESTAMP(3) NULL DEFAULT CURRENT_TIMESTAMP(3)" :
        'captured DATETIME(3) NOT NULL, zulu DATETIME(3)'}) ENGINE=InnoDB`);
      const execute = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await execute(`INSERT INTO ${target}(id,captured,zulu) VALUES (1,'2020-01-01 12:00:00.000','2020-01-01 06:30:00.000')`);
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${target} local_time ${text.targetField}`, { exact: true }).selectOption('captured');
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      await result.getByText(structureText.syncFields, { exact: true }).click();
      await result.getByRole('checkbox', { name: /^local_time → captured.*设置默认值$/ }).check();
      await result.getByRole('checkbox', { name: /^local_time → captured.*允许 NULL$/ }).check();
      await result.getByRole('checkbox', { name: /^local_time → captured.*更新字段备注$/ }).check();
      await result.getByRole('checkbox', { name: /^zulu.*设置默认值$/ }).check();
      if (reverse) await result.getByRole('checkbox', { name: /^instant.*设置默认值$/ }).check();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      await expect(result.locator('pre')).toContainText(reverse ? /SET DEFAULT pg_catalog\.timezone\('UTC', pg_catalog\.statement_timestamp\(\)\)/ :
        /MODIFY COLUMN `zulu` datetime\(3\).*DEFAULT \(UTC_TIMESTAMP\(3\)\)/i);
      await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.defaultsChanged(reverse ? 3 : 2) });
      await expect(status.or(dialog.getByRole('alert')).first()).toBeVisible();
      expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.changedColumnComments(1));
      await execute(reverse ? "SET TIME ZONE 'Asia/Kolkata'" : "SET SESSION time_zone='+05:30'");
      await execute(`INSERT INTO ${target}(id) VALUES (2)`);
      const elapsed = reverse ? (await postgres.query(`SELECT id, EXTRACT(EPOCH FROM (captured-zulu))::int AS elapsed,
        (instant=zulu AT TIME ZONE 'UTC') AS same_instant FROM ${target} ORDER BY id`)).rows :
        (await mysql.query(`SELECT id,TIMESTAMPDIFF(SECOND,zulu,captured) AS elapsed FROM ${target} ORDER BY id`))[0];
      expect(elapsed).toEqual(reverse ? [{ id: 1, elapsed: 19800, same_instant: null }, { id: 2, elapsed: 19800, same_instant: true }] :
        [{ id: 1, elapsed: 19800 }, { id: 2, elapsed: 19800 }]);
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      await expect(result.getByRole('checkbox', { name: /设置默认值/ })).toHaveCount(0);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`同步已有字段可空性 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 先拒绝存量 NULL，再合并补列与默认值`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'sync_nullable_reverse' : 'sync_nullable_forward', pgTable = `"public"."${table}"`;
    const source = "source_code varchar(24) NOT NULL DEFAULT 'new', loosen int DEFAULT 9, wide int NOT NULL DEFAULT 0, fresh int";
    const target = 'loosen int NOT NULL DEFAULT 9, wide bigint';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const pgColumns = reverse ? `local_code varchar(24) COLLATE "C" DEFAULT NULL, ${target}` : source;
      const mysqlColumns = reverse ? source :
        `local_code varchar(24) CHARACTER SET latin1 COLLATE latin1_general_ci DEFAULT NULL COMMENT 'keep', ${target}`;
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${pgColumns})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${mysqlColumns}) ENGINE=InnoDB`);
      if (reverse) {
        await postgres.query(`COMMENT ON COLUMN ${pgTable}.local_code IS 'keep'`);
        await postgres.query(`INSERT INTO ${pgTable} VALUES (1,NULL,4,NULL),(2,'old',5,8)`);
      } else await mysql.query(`INSERT INTO ${table} VALUES (1,NULL,4,NULL),(2,'old',5,8)`);

      const dialog = await open(reverse), targetName = reverse ? pgTable : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} source_code ${text.targetField}`, { exact: true }).selectOption('local_code');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const preview = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
        await result.getByText(structureText.syncFields, { exact: true }).click();
        await result.getByRole('checkbox', { name: /^source_code → local_code.*设为非空$/ }).check();
        await result.getByRole('checkbox', { name: /^source_code → local_code.*设置默认值$/ }).check();
        await result.getByRole('checkbox', { name: /^loosen.*允许 NULL$/ }).check();
        await result.getByRole('checkbox', { name: 'fresh', exact: true }).check();
        await expect(result.getByRole('checkbox', { name: /wide/ })).toHaveCount(0);
        await result.getByRole('button', { name: structureText.previewSync }).click();
        const sql = result.locator('pre');
        await expect(sql).toContainText(reverse ? /ALTER COLUMN "local_code" SET NOT NULL/ : /MODIFY COLUMN .*local_code.*NOT NULL\s+DEFAULT 'new'/);
        await expect(sql).toContainText(reverse ? /ALTER COLUMN "local_code" SET DEFAULT/ : /ALGORITHM=INPLACE/);
        if (!reverse) await expect(sql).not.toContainText(/ALTER COLUMN .*local_code.*SET DEFAULT/);
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const columns = async () => reverse ? (await postgres.query(
        "SELECT column_name AS name,is_nullable AS nullable,collation_name AS collation FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows :
        (await mysql!.query("SELECT COLUMN_NAME AS name,IS_NULLABLE AS nullable,COLLATION_NAME AS collation FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY ORDINAL_POSITION", [mysqlDb, table]))[0];
      const before = await columns();
      await preview();
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('目标字段「local_code」仍含 NULL');
      expect(await columns()).toEqual(before);
      if (reverse) await postgres.query(`UPDATE ${pgTable} SET local_code='fixed' WHERE id=1`);
      else await mysql.query(`UPDATE ${table} SET local_code='fixed' WHERE id=1`);

      await preview();
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.nullabilityChanged(2) });
      await expect(status).toContainText(structureText.added(1));
      await expect(status).toContainText(structureText.defaultsChanged(1));
      if (reverse) {
        await postgres.query(`INSERT INTO ${pgTable}(id,loosen) VALUES (3,NULL)`);
        await expect(postgres.query(`INSERT INTO ${pgTable}(id,local_code) VALUES (4,NULL)`)).rejects.toMatchObject({ code: '23502' });
      } else {
        await mysql.query(`INSERT INTO ${table}(id,loosen) VALUES (3,NULL)`);
        await expect(mysql.query(`INSERT INTO ${table}(id,local_code) VALUES (4,NULL)`)).rejects.toMatchObject({ code: 'ER_BAD_NULL_ERROR' });
      }
      const rows = reverse ? (await postgres.query(`SELECT id,local_code,loosen,CAST(wide AS int) AS wide,fresh FROM ${pgTable} ORDER BY id`)).rows :
        (await mysql.query(`SELECT id,local_code,loosen,CAST(wide AS SIGNED) AS wide,fresh FROM ${table} ORDER BY id`))[0];
      expect(rows).toEqual([
        { id: 1, local_code: 'fixed', loosen: 4, wide: null, fresh: null },
        { id: 2, local_code: 'old', loosen: 5, wide: 8, fresh: null },
        { id: 3, local_code: 'new', loosen: null, wide: null, fresh: null },
      ]);
      expect(await columns()).toEqual([
        { name: 'id', nullable: 'NO', collation: null },
        { name: 'local_code', nullable: 'NO', collation: reverse ? 'C' : 'latin1_general_ci' },
        { name: 'loosen', nullable: 'YES', collation: null },
        { name: 'wide', nullable: 'YES', collation: null },
        { name: 'fresh', nullable: 'YES', collation: null },
      ]);
      const remark = reverse ? (await postgres.query(`SELECT col_description($1::regclass,2) AS comment`, [pgTable])).rows :
        (await mysql.query("SELECT COLUMN_COMMENT AS comment FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME='local_code'", [mysqlDb, table]))[0];
      expect(remark).toEqual([{ comment: 'keep' }]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库字段扩容 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留原值、编码和默认值`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'widen_reverse' : 'widen_forward', pgTable = `"public"."${table}"`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const source = "source_code varchar(90) DEFAULT 'new', amount decimal(12,4), quantity bigint, " +
        'late_amount decimal(12,4) NOT NULL DEFAULT 12345678.1234, ' +
        `narrow varchar(3), rounding decimal(14,1), indexed_cap varchar(${reverse ? 48 : 280}), fresh int`;
      const target = "amount decimal(8,2) DEFAULT 2.12, quantity int NOT NULL DEFAULT 7, narrow varchar(15), " +
        'rounding decimal(7,3), indexed_cap varchar(48), late_amount decimal(8,2) DEFAULT 2.12';
      const pgColumns = reverse ? `local_code varchar(20) COLLATE "C" NOT NULL DEFAULT '旧', ${target}, UNIQUE (local_code)` : source;
      const mysqlColumns = reverse ? source : "local_code varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '旧' COMMENT 'keep', " +
        target + ', UNIQUE KEY keep_index (indexed_cap), UNIQUE KEY keep_local_code (local_code)';
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${pgColumns})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${mysqlColumns}) ENGINE=InnoDB ROW_FORMAT=COMPACT`);
      if (reverse) {
        await postgres.query(`COMMENT ON COLUMN ${pgTable}.local_code IS 'keep'`);
        await postgres.query(`INSERT INTO ${pgTable}(id,local_code,amount,quantity) VALUES (1,'雪',-123456.78,-2147483648)`);
      } else await mysql.query(`INSERT INTO ${table}(id,local_code,amount,quantity) VALUES (1,'雪',-123456.78,-2147483648)`);

      const dialog = await open(reverse), targetName = reverse ? pgTable : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} source_code ${text.targetField}`, { exact: true }).selectOption('local_code');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const preview = async (fields: RegExp[]) => {
        const compare = dialog.getByRole('button', { name: structureText.compare, exact: true });
        await compare.click();
        await expect(compare).toBeEnabled();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
        const heading = result.getByText(structureText.syncFields, { exact: true });
        const panel = heading.locator('..');
        if (await panel.getAttribute('open') === null) await heading.click();
        // 刷新会保留有效勾选。各预览场景只选择自己需要验证的字段。
        for (const option of await panel.getByRole('checkbox').all()) if (await option.isChecked()) await option.uncheck();
        await expect(result.getByRole('checkbox', { name: /^(narrow|rounding).*缩容至/ })).toHaveCount(2);
        for (const field of fields) await result.getByRole('checkbox', { name: field }).check();
        await result.getByRole('button', { name: structureText.previewSync }).click();
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const fields = [/^source_code → local_code.*扩容至/i, /^amount.*扩容至/i, /^quantity.*扩容至/i, /^fresh$/];
      if (!reverse) {
        await preview([/^indexed_cap.*扩容至/i, /^fresh$/]);
        await confirm.click();
        await expect(dialog.getByRole('alert')).toContainText('索引「keep_index」超过目标键长度上限');
        const [unmodified] = await mysql.query(`SHOW CREATE TABLE ${table}`);
        expect(JSON.stringify(unmodified)).not.toContain('fresh');
        expect(JSON.stringify(unmodified)).toContain('varchar(48)');
      }
      await preview([/^source_code → local_code.*设置默认值/]);
      await expect(result.getByRole('checkbox', { name: /^source_code → local_code.*扩容至/ })).not.toBeChecked();
      await expect(result.locator('pre')).toContainText(reverse ? `ALTER COLUMN "local_code" SET DEFAULT E'new'` : "ALTER COLUMN `local_code` SET DEFAULT 'new'");
      await preview(fields);
      await expect(result.locator('pre')).toContainText(reverse ? /TYPE varchar\(90\) COLLATE pg_catalog\."C"/ : /ALGORITHM=COPY/);
      if (reverse) await postgres.query(`COMMENT ON TABLE ${pgTable} IS 'changed'`);
      else await mysql.query(`ALTER TABLE ${table} COMMENT='changed'`);
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('两端表结构已变化');

      await preview(fields);
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.widened(3) });
      await expect(status).toContainText(structureText.added(1));
      const long = '雪'.repeat(45);
      if (reverse) {
        await postgres.query(`INSERT INTO ${pgTable}(id) VALUES (2)`);
        await postgres.query(`INSERT INTO ${pgTable}(id,local_code,amount,quantity) VALUES (3,$1,12345678.1234,9223372036854775807)`, [long]);
        await expect(postgres.query(`INSERT INTO ${pgTable}(id,local_code) VALUES (4,NULL)`)).rejects.toMatchObject({ code: '23502' });
        await expect(postgres.query(`INSERT INTO ${pgTable}(id,local_code) VALUES (4,$1)`, [long])).rejects.toMatchObject({ code: '23505' });
      } else {
        await mysql.query(`INSERT INTO ${table}(id) VALUES (2)`);
        await mysql.query(`INSERT INTO ${table}(id,local_code,amount,quantity) VALUES (3,?,12345678.1234,9223372036854775807)`, [long]);
        await expect(mysql.query(`INSERT INTO ${table}(id,local_code) VALUES (4,NULL)`)).rejects.toMatchObject({ code: 'ER_BAD_NULL_ERROR' });
        await expect(mysql.query(`INSERT INTO ${table}(id,local_code) VALUES (4,?)`, [long])).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
      }
      const rows = reverse ? (await postgres.query(`SELECT id,local_code,amount::text AS amount,quantity::text AS quantity,fresh FROM ${pgTable} ORDER BY id`)).rows :
        (await mysql.query(`SELECT id,local_code,CAST(amount AS CHAR) AS amount,CAST(quantity AS CHAR) AS quantity,fresh FROM ${table} ORDER BY id`))[0];
      expect(rows).toEqual([
        { id: 1, local_code: '雪', amount: '-123456.7800', quantity: '-2147483648', fresh: null },
        { id: 2, local_code: '旧', amount: '2.1200', quantity: '7', fresh: null },
        { id: 3, local_code: long, amount: '12345678.1234', quantity: '9223372036854775807', fresh: null },
      ]);
      const metadata = reverse ? (await postgres.query(`SELECT collation_name AS collation,col_description($1::regclass,2) AS remark
        FROM information_schema.columns WHERE table_schema='public' AND table_name=$2 AND column_name='local_code'`, [pgTable, table])).rows :
        (await mysql.query(`SELECT COLLATION_NAME AS collation,COLUMN_COMMENT AS remark FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME='local_code'`, [mysqlDb, table]))[0];
      expect(metadata).toEqual([{ collation: reverse ? 'C' : 'utf8mb4_bin', remark: 'keep' }]);

      const targetSql = reverse ? pgTable : table;
      const change = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await change(`UPDATE ${targetSql} SET late_amount=NULL WHERE id=1`);
      const required = /^late_amount.*设置默认值.*需一并扩容/, notNull = /^late_amount.*设为非空/;
      await preview([notNull]);
      await expect(result.getByRole('checkbox', { name: /^late_amount.*扩容至/ })).not.toBeChecked();
      await preview([required, notNull]);
      await expect(result.getByRole('checkbox', { name: /^late_amount.*扩容至/ })).toBeChecked();
      const sql = await result.locator('pre').innerText();
      if (reverse) {
        expect(sql).toMatch(/ALTER COLUMN "late_amount" TYPE[\s\S]*ALTER COLUMN "late_amount" SET DEFAULT 12345678\.1234/);
      } else {
        expect(sql).toMatch(/MODIFY COLUMN `late_amount` DECIMAL\(12,4\) NOT NULL DEFAULT 12345678\.1234/i);
        expect(sql.match(/MODIFY COLUMN `late_amount`/g)).toHaveLength(1);
      }
      await confirm.click();
      const alert = dialog.getByRole('alert');
      await expect(alert).toContainText('目标字段「late_amount」仍含 NULL');
      await change(`INSERT INTO ${targetSql}(id,local_code) VALUES (5,'同列旧默认值')`);
      const lateDefaults = async () => {
        const cast = reverse ? 'late_amount::text' : 'CAST(late_amount AS CHAR)';
        const read = await change(`SELECT id,${cast} AS amount FROM ${targetSql} WHERE id IN (5,6) ORDER BY id`);
        return Array.isArray(read) ? read[0] : read.rows;
      };
      expect(await lateDefaults()).toEqual([{ id: 5, amount: '2.12' }]);
      await change(`UPDATE ${targetSql} SET late_amount=-1.23 WHERE id=1`);
      await preview([required, notNull]);
      await confirm.click();
      const combined = dialog.getByRole('status').filter({ hasText: structureText.widened(1) });
      await expect(combined.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(combined).toContainText(structureText.defaultsChanged(1));
      await change(`INSERT INTO ${targetSql}(id,local_code) VALUES (6,'同列新默认值')`);
      expect(await lateDefaults()).toEqual([{ id: 5, amount: '2.1200' }, { id: 6, amount: '12345678.1234' }]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库字段缩容 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 在目标锁内验证字符、整数和小数`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'narrow_reverse' : 'narrow_forward', pgTable = `"public"."${table}"`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const source = "source_code varchar(3), quantity smallint, amount decimal(7,2), guarded varchar(2), replace_code varchar(2) DEFAULT '雪🍀'";
      const target = "quantity bigint DEFAULT 11, amount decimal(10,4) DEFAULT -12.5000, guarded varchar(8) DEFAULT 'long', replace_code varchar(8) DEFAULT 'wide'";
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${reverse ? `local_code varchar(14) COLLATE "C" DEFAULT '雪🍀', ${target}` : source})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${reverse ? source : `local_code varchar(14) COLLATE utf8mb4_bin DEFAULT '雪🍀', ${target}`})
        ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      if (reverse) await mysql.query(`ALTER TABLE ${table} MODIFY COLUMN replace_code varchar(2) DEFAULT '雪🍀' COMMENT '来源备注'`);
      else await postgres.query(`COMMENT ON COLUMN ${pgTable}.replace_code IS '来源备注'`);
      const targetSql = reverse ? pgTable : table;
      const change = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      if (!reverse) {
        const [probe] = await mysql.query(`SELECT HEX(DEFAULT(\`${table}\`.\`local_code\`)) AS hex_value
          FROM (SELECT 1 AS probe) tabrelio_default_probe LEFT JOIN \`${table}\` ON 0`);
        expect(probe).toEqual([{ hex_value: 'E99BAAF09F8D80' }]);
        await mysql.query(`INSERT INTO ${table}(id) VALUES (99)`);
        const [defaults] = await mysql.query(`SELECT HEX(local_code) AS hex_value FROM ${table} WHERE id=99`);
        await info.attach('缩容前原生默认值', { body: JSON.stringify({ defaults, definition: (await mysql.query(`SHOW CREATE TABLE ${table}`))[0] }),
          contentType: 'application/json' });
        expect(defaults).toEqual([{ hex_value: 'E99BAAF09F8D80' }]);
        await mysql.query(`DELETE FROM ${table} WHERE id=99`);
      }
      await change(`INSERT INTO ${targetSql}(id,local_code,quantity,amount) VALUES (1,'雪🍀x ',32768,99999.0001)`);
      if (reverse) await postgres.query(`INSERT INTO ${pgTable}(id,local_code,amount) VALUES (3,'甲','NaN')`);
      const inspect = async () => reverse ? (await postgres.query(`SELECT column_name, character_maximum_length AS length, numeric_precision AS capacity_precision,
        numeric_scale AS capacity_scale, collation_name AS collation FROM information_schema.columns WHERE table_schema='public' AND table_name=$1
        ORDER BY ordinal_position`, [table])).rows : (await mysql!.query(`SELECT COLUMN_NAME AS column_name, CHARACTER_MAXIMUM_LENGTH AS length,
        NUMERIC_PRECISION AS capacity_precision, NUMERIC_SCALE AS capacity_scale, COLLATION_NAME AS collation FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY ORDINAL_POSITION`, [mysqlDb, table]))[0];
      const original = await inspect();
      const dialog = await open(reverse), targetName = reverse ? pgTable : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} source_code ${text.targetField}`, { exact: true }).selectOption('local_code');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const compare = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
      };
      const preview = async () => {
        await compare();
        await result.getByText(structureText.syncFields, { exact: true }).click();
        await expect(result.getByRole('checkbox', { name: /^guarded.*缩容至.*并清除默认值/ })).toBeVisible();
        await expect(result.getByRole('checkbox', { name: /^replace_code.*缩容至.*并同步来源默认值/ })).toBeVisible();
        for (const field of [/^source_code → local_code.*缩容至/, /^quantity.*缩容至/, /^amount.*缩容至/]) {
          const option = result.getByRole('checkbox', { name: field });
          if (!await option.count()) {
            await info.attach('缩容候选', { body: await result.ariaSnapshot(), contentType: 'text/plain' });
            if (!reverse) await info.attach('目标原生定义', { body: JSON.stringify((await mysql!.query(`SHOW CREATE TABLE ${table}`))[0]), contentType: 'application/json' });
          }
          await expect(option).toBeVisible();
          await option.check();
        }
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const reject = async (column: string) => {
        await confirm.click();
        await expect(dialog.getByRole('alert')).toContainText(`目标字段「${column}」存在无法无损存入新类型的值`);
        expect(await inspect()).toEqual(original);
      };
      await preview();
      if (!reverse && process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb')
        await expect(result.locator('pre')).toContainText(/DEFAULT X'e99baaf09f8d80'/i);
      const script = info.outputPath('缩容审阅.sql');
      await stubCrossEngineSqlSave(info, script);
      await result.getByRole('button', { name: structureText.exportReview, exact: true }).click();
      await expect(dialog.getByText(structureText.exportedReview('缩容审阅.sql'), { exact: true })).toBeVisible();
      const review = await readFile(script, 'utf8');
      expect(review).toContain('缩容须在应用内锁定目标表并实时核对原值');
      expect(review).toContain('ALTER TABLE');
      expect(review.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
      await reject('local_code');
      await change(`UPDATE ${targetSql} SET local_code='雪🍀x' WHERE id=1`);
      await preview();
      await reject('quantity');
      await change(`UPDATE ${targetSql} SET quantity=-32768 WHERE id=1`);
      await preview();
      await reject('amount');
      await change(`UPDATE ${targetSql} SET amount=-100000 WHERE id=1`);
      await preview();
      await reject('amount');
      await change(`UPDATE ${targetSql} SET amount=-99999.9900 WHERE id=1`);
      await preview();
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.narrowed(3) });
      const alert = dialog.getByRole('alert');
      await expect(status.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await change(`INSERT INTO ${targetSql}(id) VALUES (2)`);
      const cast = reverse ? 'amount::text' : 'CAST(amount AS CHAR)';
      const read = await change(`SELECT id,local_code,quantity,${cast} AS amount,guarded FROM ${targetSql} ORDER BY id`);
      const rows = Array.isArray(read) ? read[0] : read.rows;
      expect(rows).toEqual([
        { id: 1, local_code: '雪🍀x', quantity: -32768, amount: '-99999.99', guarded: 'long' },
        { id: 2, local_code: '雪🍀', quantity: 11, amount: '-12.50', guarded: 'long' },
        ...(reverse ? [{ id: 3, local_code: '甲', quantity: 11, amount: 'NaN', guarded: 'long' }] : []),
      ]);
      expect(await inspect()).toEqual(expect.arrayContaining([
        expect.objectContaining({ column_name: 'local_code', length: 3, collation: reverse ? 'C' : 'utf8mb4_bin' }),
        expect.objectContaining({ column_name: 'amount', capacity_precision: 7, capacity_scale: 2 }),
        expect.objectContaining({ column_name: 'guarded', length: 8 }),
      ]));
      const pairedPreview = async () => {
        await compare();
        await result.getByText(structureText.syncFields, { exact: true }).click();
        await result.getByRole('checkbox', { name: /^guarded.*缩容至.*并清除默认值/ }).check();
        await result.getByRole('checkbox', { name: /^replace_code.*缩容至.*并同步来源默认值/ }).check();
        await result.getByRole('checkbox', { name: /^replace_code.*更新字段备注/ }).check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      await pairedPreview();
      const sql = await result.locator('pre').innerText();
      if (reverse) {
        expect(sql).toMatch(/ALTER COLUMN "replace_code" DROP DEFAULT[\s\S]*ALTER COLUMN "replace_code" TYPE[\s\S]*ALTER COLUMN "replace_code" SET DEFAULT/);
      } else {
        expect(sql).toMatch(/MODIFY COLUMN `guarded` VARCHAR\(2\)[^,\n]*DEFAULT NULL/i);
        expect(sql).toMatch(/MODIFY COLUMN `replace_code` VARCHAR\(2\)[^,\n]*DEFAULT '雪🍀'[^,\n]*COMMENT '来源备注'/i);
        expect(sql.match(/MODIFY COLUMN `replace_code`/g)).toHaveLength(1);
      }
      const beforePaired = await inspect();
      await confirm.click();
      await expect(alert).toContainText('目标字段「guarded」存在无法无损存入新类型的值');
      expect(await inspect()).toEqual(beforePaired);
      await change(`INSERT INTO ${targetSql}(id) VALUES (4)`);
      const readDefaults = async (id: number) => {
        const query = await change(`SELECT guarded,replace_code FROM ${targetSql} WHERE id=${id}`);
        return Array.isArray(query) ? query[0] : query.rows;
      };
      expect(await readDefaults(4)).toEqual([{ guarded: 'long', replace_code: 'wide' }]);
      await change(`UPDATE ${targetSql} SET guarded='短', replace_code='旧'`);
      await pairedPreview();
      await confirm.click();
      const both = dialog.getByRole('status').filter({ hasText: structureText.narrowed(2) });
      await expect(both.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(both).toContainText(structureText.defaultsChanged(2));
      await change(`INSERT INTO ${targetSql}(id) VALUES (5)`);
      expect(await readDefaults(5)).toEqual([{ guarded: null, replace_code: '雪🍀' }]);
      expect(await readDefaults(4)).toEqual([{ guarded: '短', replace_code: '旧' }]);
      expect(await inspect()).toEqual(expect.arrayContaining([
        expect.objectContaining({ column_name: 'guarded', length: 2 }),
        expect.objectContaining({ column_name: 'replace_code', length: 2 }),
      ]));
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库精确数值类型转换 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留 64 位整数、默认值和索引`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = reverse ? 'numeric_reverse' : 'numeric_forward', pgTable = `"public"."${table}"`;
    const index = table + '_quantity_idx';
    const postgres = pg(name);
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const source = 'quantity bigint DEFAULT 9, amount decimal(20,2)';
      const target = 'quantity decimal(24,3) DEFAULT 9.125, amount bigint DEFAULT -11';
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${reverse ? target : source})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${reverse ? source : target}) ENGINE=InnoDB`);
      await postgres.query(`CREATE INDEX ${index} ON ${pgTable}(quantity)`);
      await mysql.query(`CREATE INDEX ${index} ON ${table}(quantity)`);
      const targetTable = reverse ? pgTable : table;
      const change = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const originalTypes = async () => reverse ?
        (await postgres.query(`SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=$1
          AND column_name IN ('amount','quantity') ORDER BY column_name`, [table])).rows :
        (await mysql!.query(`SELECT DATA_TYPE AS data_type FROM information_schema.columns WHERE table_schema=? AND table_name=?
          AND column_name IN ('amount','quantity') ORDER BY column_name`, [mysqlDb, table]))[0];
      await change(`INSERT INTO ${targetTable}(id,quantity,amount) VALUES
        (1,9223372036854775806.125,9007199254740993),(2,-9223372036854775808,NULL),(3,NULL,-9007199254740993)`);
      const before = await originalTypes();
      const dialog = await open(reverse), result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const alert = dialog.getByRole('alert');
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetTable);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const preview = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(alert).first()).toBeVisible();
        expect(await alert.allTextContents()).toEqual([]);
        await result.getByText(structureText.syncNumericTypes, { exact: true }).or(result.getByText(structureText.syncFields, { exact: true })).click();
        await result.getByRole('checkbox', { name: /^quantity.*数值类型转换为.*并同步来源默认值/ }).check();
        await result.getByRole('checkbox', { name: /^amount.*数值类型转换为/ }).check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const reject = async (field: string) => {
        await confirm.click();
        await expect(alert).toContainText(`目标字段「${field}」存在无法无损存入新类型的值`);
        expect(await originalTypes()).toEqual(before);
      };
      await preview();
      const script = info.outputPath('数值类型转换审阅.sql');
      await stubCrossEngineSqlSave(info, script);
      await result.getByRole('button', { name: structureText.exportReview, exact: true }).click();
      await expect(dialog.getByText(structureText.exportedReview('数值类型转换审阅.sql'), { exact: true })).toBeVisible();
      const review = await readFile(script, 'utf8');
      expect(review).toContain('数值类型转换须在应用内锁定目标表并实时核对原值');
      expect(review.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
      await reject('quantity');
      if (reverse) {
        await postgres.query(`UPDATE ${pgTable} SET quantity='NaN' WHERE id=1`);
        await preview();
        await reject('quantity');
      }
      await change(`UPDATE ${targetTable} SET quantity=9223372036854775808 WHERE id=1`);
      await preview();
      await reject('quantity');
      await change(`UPDATE ${targetTable} SET quantity=9223372036854775807, amount=9223372036854775807 WHERE id=1`);
      await preview();
      await reject('amount');
      await change(`UPDATE ${targetTable} SET amount=9007199254740993 WHERE id=1`);
      await preview();
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.converted(2) });
      await expect(status.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await change(`INSERT INTO ${targetTable}(id) VALUES (4)`);
      const cast = (field: string) => reverse ? field + '::text' : 'CAST(' + field + ' AS CHAR)';
      const values = await change(`SELECT id,${cast('quantity')} AS quantity,${cast('amount')} AS amount FROM ${targetTable} ORDER BY id`);
      expect(Array.isArray(values) ? values[0] : values.rows).toEqual([
        { id: 1, quantity: '9223372036854775807', amount: '9007199254740993.00' },
        { id: 2, quantity: '-9223372036854775808', amount: null },
        { id: 3, quantity: null, amount: '-9007199254740993.00' },
        { id: 4, quantity: '9', amount: '-11.00' },
      ]);
      const indexes = reverse ? (await postgres.query(`SELECT indexname AS name FROM pg_indexes WHERE schemaname='public' AND tablename=$1`, [table])).rows :
        (await mysql.query(`SELECT INDEX_NAME AS name FROM information_schema.statistics WHERE table_schema=? AND table_name=?`, [mysqlDb, table]))[0];
      expect(indexes).toContainEqual({ name: index });
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库备注同步 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 单独更新表备注并合并已有字段差异`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'remarks_reverse' : 'remarks_forward', pgTable = `"public"."${table}"`;
    const next = "同步 '备注' \\ 路径\n原文", before = '旧备注';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const source = "source_code varchar(24) NOT NULL DEFAULT 'new', wide_code varchar(90), cleared int, stable int";
      const target = 'wide_code varchar(20), cleared int, stable int';
      const pgColumns = reverse ? `local_code varchar(24) COLLATE "C" DEFAULT 'old', ${target}` : source;
      const myColumns = reverse ? source : `local_code varchar(24) COLLATE utf8mb4_bin DEFAULT 'old', ${target}`;
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, ${pgColumns}, unrelated interval)`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, ${myColumns}, unrelated date) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      const pgRemark = (column: string | undefined, value: string) => postgres.query(`COMMENT ON ${column ? 'COLUMN ' + pgTable + '.' + column : 'TABLE ' + pgTable} IS ${value ? '$$' + value + '$$' : 'NULL'}`);
      const myDefinitions: Record<string, string> = { source_code: "varchar(24) NOT NULL DEFAULT 'new'",
        local_code: "varchar(24) COLLATE utf8mb4_bin DEFAULT 'old'", wide_code: `varchar(${reverse ? 90 : 20})`,
        cleared: 'int', stable: 'int', unrelated: 'date' };
      const myRemark = (column: string | undefined, value: string) => mysql!.query(`ALTER TABLE ${table} ${column ?
        `MODIFY COLUMN ${column} ${myDefinitions[column]} COMMENT ?` : 'COMMENT=?'}`, [value]);
      const markSource = reverse ? myRemark : pgRemark, markTarget = reverse ? pgRemark : myRemark;
      await markSource(undefined, next);
      await markTarget(undefined, before);
      for (const field of ['source_code', 'wide_code', 'stable', 'unrelated']) await markSource(field, next);
      for (const field of ['local_code', 'wide_code', 'cleared', 'stable', 'unrelated']) await markTarget(field, before);
      if (reverse) await postgres.query(`INSERT INTO ${pgTable}(id,local_code,wide_code,cleared,stable) VALUES (1,'kept','雪',7,8)`);
      else await mysql.query(`INSERT INTO ${table}(id,local_code,wide_code,cleared,stable) VALUES (1,'kept','雪',7,8)`);

      const notes = async () => {
        const tableComment = reverse ? (await postgres.query(`SELECT obj_description($1::regclass) AS comment`, [pgTable])).rows :
          (await mysql!.query(`SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME=?`, [mysqlDb, table]))[0];
        const columnComments = reverse ? (await postgres.query(`SELECT attname AS name, coalesce(col_description(attrelid,attnum),'') AS comment
          FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>1 ORDER BY attname`, [pgTable])).rows :
          (await mysql!.query(`SELECT COLUMN_NAME AS name, COLUMN_COMMENT AS comment FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND ORDINAL_POSITION>1 ORDER BY COLUMN_NAME`, [mysqlDb, table]))[0];
        return { tableComment, columnComments };
      };
      const dialog = await open(reverse), targetName = reverse ? pgTable : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} source_code ${text.targetField}`, { exact: true }).selectOption('local_code');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const preview = async (fields: (string | RegExp)[]) => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
        await result.getByText(structureText.syncFields, { exact: true }).click();
        for (const field of fields) await result.getByRole('checkbox', { name: field, exact: typeof field === 'string' }).check();
        await result.getByRole('button', { name: structureText.previewSync }).click();
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const sql = result.locator('pre');
      const status = dialog.getByRole('status').filter({ hasText: structureText.changedTableComment });
      const original = await notes();
      await preview([structureText.setTableComment]);
      await markSource(undefined, '预览后改动');
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('两端表结构已变化');
      expect(await notes()).toEqual(original);

      await markSource(undefined, next);
      await preview([structureText.setTableComment]);
      await expect(sql).toContainText(reverse ? 'COMMENT ON TABLE' : 'ALGORITHM=INPLACE');
      await expect(sql).not.toContainText(/MODIFY COLUMN|ALTER COLUMN|COMMENT ON COLUMN/);
      if (reverse) await expect(sql).not.toContainText('ALTER TABLE');
      await confirm.click();
      await expect(status).toBeVisible();
      expect(await notes()).toEqual({ ...original, tableComment: [{ comment: next }] });

      await markSource(undefined, '');
      await preview([structureText.clearTableComment, /^source_code → local_code.*更新字段备注$/, /^source_code → local_code.*设为非空$/,
        /^source_code → local_code.*设置默认值$/, /^wide_code.*更新字段备注$/, /^wide_code.*扩容至/, /^cleared.*清除字段备注$/,
        /^unrelated.*更新字段备注$/]);
      if (reverse) {
        await expect(sql).toContainText('IS NULL');
        await expect(sql).toContainText('ALTER COLUMN "local_code" SET DEFAULT');
      } else {
        await expect(sql).toContainText('ALGORITHM=COPY');
        expect((await sql.innerText()).match(/MODIFY COLUMN `local_code`/g)).toHaveLength(1);
        expect((await sql.innerText()).match(/MODIFY COLUMN `wide_code`/g)).toHaveLength(1);
      }
      await confirm.click();
      await expect(status).toContainText(structureText.changedColumnComments(4));
      await expect(status).toContainText(structureText.defaultsChanged(1));
      await expect(status).toContainText(structureText.nullabilityChanged(1));
      await expect(status).toContainText(structureText.widened(1));
      expect(await notes()).toEqual({ tableComment: [{ comment: reverse ? null : '' }], columnComments: [
        { name: 'cleared', comment: '' }, { name: 'local_code', comment: next }, { name: 'stable', comment: before },
        { name: 'unrelated', comment: next }, { name: 'wide_code', comment: next },
      ] });
      const long = '长'.repeat(40);
      if (reverse) await postgres.query(`INSERT INTO ${pgTable}(id,wide_code) VALUES (2,$1)`, [long]);
      else await mysql.query(`INSERT INTO ${table}(id,wide_code) VALUES (2,?)`, [long]);
      const fields = 'id,local_code,wide_code,cleared,stable';
      const data = reverse ? (await postgres.query(`SELECT ${fields} FROM ${pgTable} ORDER BY id`)).rows :
        (await mysql.query(`SELECT ${fields} FROM ${table} ORDER BY id`))[0];
      expect(data).toEqual([{ id: 1, local_code: 'kept', wide_code: '雪', cleared: 7, stable: 8 },
        { id: 2, local_code: 'new', wide_code: long, cleared: null, stable: null }]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库补建缺失键 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 检查存量值并合并依赖字段`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'keys_reverse' : 'keys_forward', pgTable = `"public"."${table}"`;
    const targetKey = reverse ? table + '_pkey' : 'PRIMARY';
    const sourceKey = reverse ? 'PRIMARY' : table + '_pkey';
    const emailKey = table + '_email_key', slotKey = table + '_slot_group_key', occupied = table + '_occupied';
    const standalone = table + '_standalone', protectedKey = table + '_protected', dependent = table + '_child';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const source = 'source_id bigint PRIMARY KEY, email varchar(40), group_code int NOT NULL, slot int, tag varchar(12), ' +
        `other_code int, guard_code int, CONSTRAINT ${emailKey} UNIQUE (email), CONSTRAINT ${slotKey} UNIQUE (slot,group_code), ` +
        `CONSTRAINT ${occupied} UNIQUE (tag), CONSTRAINT ${standalone} UNIQUE (group_code,other_code), CONSTRAINT ${protectedKey} UNIQUE (other_code)`;
      const target = 'local_id bigint NULL, email varchar(20), group_code int NOT NULL, tag varchar(12), other_code int, guard_code int, ' +
        `CONSTRAINT ${occupied} UNIQUE (other_code), CONSTRAINT ${protectedKey} UNIQUE (guard_code)`;
      await postgres.query(`CREATE TABLE ${pgTable} (${reverse ? target : source})`);
      await mysql.query(`CREATE TABLE ${table} (${reverse ? source : target}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
      let hasDependent = false;
      const addDependent = async () => {
        if (reverse) await postgres.query(`CREATE TABLE public.${dependent}(guard_code int REFERENCES ${pgTable}(guard_code))`);
        else await mysql!.query(`CREATE TABLE ${dependent}(guard_code int, FOREIGN KEY (guard_code) REFERENCES ${table}(guard_code)) ENGINE=InnoDB`);
        hasDependent = true;
      };
      if (reverse) {
        await postgres.query(`CREATE UNIQUE INDEX ${standalone} ON ${pgTable}(tag,other_code)`);
        await mysql.query(`ALTER TABLE ${table} ADD UNIQUE INDEX special_key (tag(2))`);
        await postgres.query(`CREATE INDEX keep_lookup ON ${pgTable}(group_code)`);
        await postgres.query(`CREATE TABLE public.occupied_relation(id int)`);
        await postgres.query(`CREATE INDEX ${emailKey} ON public.occupied_relation(id)`);
        await postgres.query(`INSERT INTO ${pgTable}(local_id,email,group_code,tag,other_code) VALUES (NULL,'same',10,'a',101),(2,'same',20,'b',102)`);
      } else {
        await mysql.query(`ALTER TABLE ${table} ADD UNIQUE INDEX ${standalone}(tag,other_code)`);
        await postgres.query(`CREATE UNIQUE INDEX special_key ON ${pgTable} (tag varchar_pattern_ops)`);
        await mysql.query(`ALTER TABLE ${table} ADD INDEX keep_lookup (group_code)`);
        await mysql.query(`INSERT INTO ${table}(local_id,email,group_code,tag,other_code) VALUES (NULL,'Same',10,'a',101),(2,'same',20,'b',102)`);
      }
      const indexes = async () => reverse ? (await postgres.query(`SELECT indexname AS name FROM pg_indexes
        WHERE schemaname='public' AND tablename=$1 ORDER BY indexname`, [table])).rows.map(row => row.name) :
        ((await mysql!.query(`SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY INDEX_NAME`, [mysqlDb, table]))[0] as { name: string }[]).map(row => row.name);
      const emailLength = async () => reverse ? (await postgres.query(`SELECT character_maximum_length AS length FROM information_schema.columns
        WHERE table_schema='public' AND table_name=$1 AND column_name='email'`, [table])).rows :
        (await mysql!.query(`SELECT CHARACTER_MAXIMUM_LENGTH AS length FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME='email'`, [mysqlDb, table]))[0];

      const dialog = await open(reverse), targetName = reverse ? pgTable : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} source_id ${text.targetField}`, { exact: true }).selectOption('local_id');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const goCompare = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
      };
      const pk = result.getByRole('checkbox', { name: new RegExp(`^${sourceKey}.*新增主键.*local_id`) });
      const email = result.getByRole('checkbox', { name: new RegExp(`^${emailKey}.*新增唯一键.*email`) });
      const slot = result.getByRole('checkbox', { name: new RegExp(`^${slotKey}.*新增唯一键.*slot、group_code`) });
      const addedColumn = result.getByRole('checkbox', { name: 'slot', exact: true });
      const widenedEmail = result.getByRole('checkbox', { name: /^email.*扩容至/i });
      const sql = result.locator('pre');
      const preview = async (fields: Locator[]) => {
        await goCompare();
        const heading = result.getByText(structureText.syncFields, { exact: true }).or(result.getByText(structureText.syncKeys, { exact: true }));
        if (!await heading.isVisible()) await info.attach('结构候选', { body: await result.ariaSnapshot(), contentType: 'text/plain' });
        await heading.click();
        await expect(result.getByRole('checkbox', { name: /^special_key/ })).toHaveCount(0);
        if (hasDependent) await expect(result.getByRole('checkbox', { name: new RegExp(`^${protectedKey}`) })).toHaveCount(0);
        for (const key of fields) {
          if (!await key.count()) await info.attach('结构候选', { body: await result.ariaSnapshot(), contentType: 'text/plain' });
          await expect(key).toBeVisible();
          await key.check();
        }
        if (fields.includes(slot)) {
          await expect(addedColumn).toBeChecked();
          await addedColumn.uncheck();
          await expect(slot).not.toBeChecked();
          await slot.check();
        }
        if (fields.includes(email)) await expect(widenedEmail).toBeChecked();
        await result.getByRole('button', { name: structureText.previewSync }).click();
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const before = await indexes();
      await preview([pk]);
      await expect(sql).toContainText(reverse ? /PRIMARY KEY \("local_id"\)/ : /ALGORITHM=INPLACE/);
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('目标字段「local_id」仍含 NULL');
      expect(await indexes()).toEqual(before);

      if (!reverse && process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb') {
        await addDependent();
        await preview([email, slot]);
        await confirm.click();
        await expect(dialog.getByRole('alert')).toContainText('MariaDB 拒绝重建被外键引用的目标表');
        expect(await indexes()).toEqual(before);
        expect(await emailLength()).toEqual([{ length: 20 }]);
        await mysql.query(`DROP TABLE ${dependent}`);
        hasDependent = false;
      }
      await preview([email, slot]);
      await expect(sql).toContainText(/ADD COLUMN .*slot/);
      await expect(sql).toContainText(reverse ? /ADD CONSTRAINT "tabrelio_[a-f0-9]+" UNIQUE \("email"\)/ : 'ADD UNIQUE INDEX `' + emailKey + '` (`email`)');
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('目标数据存在重复键值');
      expect(await indexes()).toEqual(before);
      expect(await emailLength()).toEqual([{ length: 20 }]);

      if (reverse) {
        await postgres.query(`UPDATE ${pgTable} SET local_id=1 WHERE local_id IS NULL`);
        await postgres.query(`UPDATE ${pgTable} SET email='fresh' WHERE local_id=2`);
      } else {
        await mysql.query(`UPDATE ${table} SET local_id=1 WHERE local_id IS NULL`);
        await mysql.query(`UPDATE ${table} SET email='fresh' WHERE local_id=2`);
      }
      await preview([pk, email, slot]);
      await expect(sql).toContainText(reverse ? /ADD CONSTRAINT .* PRIMARY KEY/ : /ALGORITHM=COPY/);
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.addedKeys(3) });
      await expect(status).toContainText(structureText.added(1));
      await expect(status).toContainText(structureText.widened(1));
      expect(await indexes()).toEqual(expect.arrayContaining([...before, targetKey, slotKey, reverse ? expect.stringMatching(/^tabrelio_[a-f0-9]+$/) : emailKey]));
      expect(await emailLength()).toEqual([{ length: 40 }]);
      if (reverse) {
        await postgres.query(`INSERT INTO ${pgTable}(local_id,email,group_code,slot) VALUES (3,NULL,10,4),(4,NULL,10,NULL)`);
        await expect(postgres.query(`INSERT INTO ${pgTable}(local_id,email,group_code) VALUES (5,'fresh',11)`)).rejects.toMatchObject({ code: '23505' });
        await expect(postgres.query(`INSERT INTO ${pgTable}(local_id,group_code,slot) VALUES (5,10,4)`)).rejects.toMatchObject({ code: '23505' });
      } else {
        await mysql.query(`INSERT INTO ${table}(local_id,email,group_code,slot) VALUES (3,NULL,10,4),(4,NULL,10,NULL)`);
        await expect(mysql.query(`INSERT INTO ${table}(local_id,email,group_code) VALUES (5,'FRESH',11)`)).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
        await expect(mysql.query(`INSERT INTO ${table}(local_id,group_code,slot) VALUES (5,10,4)`)).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
      }
      await goCompare();
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      const keys = result.getByRole('table', { name: structureText.keyDifferences, exact: true });
      await expect(keys.getByRole('row').filter({ hasText: slotKey })).toContainText(structureText.keyStatus.same);
      await expect(keys.getByRole('row').filter({ hasText: 'special_key' })).toContainText(structureText.keyStatus.manual);
      await expect(keys.getByRole('row').filter({ hasText: occupied })).toContainText(structureText.keyStatus.different);
      const shape = async (key: string) => reverse ? (await postgres.query(`SELECT i.indisunique AS "unique", c.contype AS constraint_kind,
        pg_catalog.pg_get_indexdef(i.indexrelid) AS definition FROM pg_catalog.pg_index i
        JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid LEFT JOIN pg_catalog.pg_constraint c ON c.conindid=i.indexrelid AND c.contype='u'
        WHERE i.indrelid=$1::regclass AND idx.relname=$2`, [pgTable, key])).rows :
        (await mysql!.query(`SELECT COLUMN_NAME AS column_name, NON_UNIQUE AS non_unique FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=? ORDER BY SEQ_IN_INDEX`, [mysqlDb, table, key]))[0];
      const replace = result.getByRole('checkbox', { name: new RegExp(`^${occupied}.*${structureText.replaceUnique}.*tag`) });
      const replaceStandalone = result.getByRole('checkbox', { name: new RegExp(`^${standalone}.*${structureText.replaceUnique}.*group_code`) });
      const keyShapes = async () => [await shape(occupied), await shape(standalone), await shape(protectedKey)];
      const original = await keyShapes();
      const targetSql = reverse ? pgTable : table;
      const mutate = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await mutate(`UPDATE ${targetSql} SET tag='a' WHERE local_id=2`);
      await preview([replace, replaceStandalone]);
      await expect(sql).toContainText(reverse ? `DROP CONSTRAINT "${occupied}" RESTRICT` : `DROP INDEX \`${occupied}\``);
      await expect(sql).toContainText(reverse ? `CREATE UNIQUE INDEX "${standalone}"` : `ADD UNIQUE INDEX \`${standalone}\``);
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('目标数据存在重复键值');
      expect(await keyShapes()).toEqual(original);
      await mutate(`UPDATE ${targetSql} SET tag='b' WHERE local_id=2`);
      await addDependent();
      await preview([replace, replaceStandalone]);
      await confirm.click();
      await expect(dialog.getByText(structureText.replacedUniqueKeys(2), { exact: true })).toBeVisible();
      if (reverse) {
        expect(await shape(occupied)).toMatchObject([{ unique: true, constraint_kind: 'u', definition: expect.stringContaining('(tag)') }]);
        expect(await shape(standalone)).toMatchObject([{ unique: true, constraint_kind: null, definition: expect.stringContaining('(group_code, other_code)') }]);
      } else {
        expect(await shape(occupied)).toMatchObject([{ non_unique: 0, column_name: 'tag' }]);
        expect(await shape(standalone)).toMatchObject([{ non_unique: 0, column_name: 'group_code' }, { non_unique: 0, column_name: 'other_code' }]);
      }
      expect(await shape(protectedKey)).toEqual(original[2]);
      await expect(mutate(`INSERT INTO ${targetSql}(local_id,group_code,tag,other_code) VALUES (6,17,'a',101)`))
        .rejects.toMatchObject({ code: reverse ? '23505' : 'ER_DUP_ENTRY' });
      await mutate(`INSERT INTO ${targetSql}(local_id,group_code,tag,other_code) VALUES (7,17,'unique',101)`);
      await goCompare();
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      await expect(keys.getByRole('row').filter({ hasText: occupied })).toContainText(structureText.keyStatus.same);
      await expect(keys.getByRole('row').filter({ hasText: standalone })).toContainText(structureText.keyStatus.same);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库重建主键 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留旧键依赖并校验新键`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'rekey_reverse' : 'rekey_forward', pgTable = `"public"."${table}"`;
    const child = table + '_child', keep = table + '_lookup', constraint = table + '_legacy_pk';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const source = 'old_id int NOT NULL, tenant_id int NOT NULL, record_id int NOT NULL, PRIMARY KEY (tenant_id,record_id)';
      const target = 'tenant_id int NOT NULL, record_id int NULL';
      await postgres.query(`CREATE TABLE ${pgTable} (${reverse ? `old_id int GENERATED BY DEFAULT AS IDENTITY,
        ${target}, CONSTRAINT "${constraint}" PRIMARY KEY (old_id)` : source})`);
      await mysql.query(`CREATE TABLE ${table} (${reverse ? source : `old_id int NOT NULL AUTO_INCREMENT,
        ${target}, PRIMARY KEY (old_id), INDEX ${keep} (old_id)`}) ENGINE=InnoDB`);
      if (reverse) await postgres.query(`CREATE INDEX "${keep}" ON ${pgTable}(old_id)`);
      const targetSql = reverse ? pgTable : table;
      const mutate = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await mutate(`INSERT INTO ${targetSql}(old_id,tenant_id,record_id) VALUES (1,10,101),(2,10,NULL),(3,10,101)`);
      const readPrimary = async () => reverse ? (await postgres.query(`SELECT conname AS name, pg_catalog.pg_get_constraintdef(oid) AS definition
        FROM pg_catalog.pg_constraint WHERE conrelid=$1::regclass AND contype='p'`, [pgTable])).rows :
        (await mysql!.query(`SELECT INDEX_NAME AS name,COLUMN_NAME AS column_name FROM information_schema.STATISTICS
          WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME='PRIMARY' ORDER BY SEQ_IN_INDEX`, [mysqlDb, table]))[0];
      const before = await readPrimary();
      const dialog = await open(reverse), targetName = reverse ? pgTable : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const rekey = result.getByRole('checkbox', { name: new RegExp(`${structureText.replacePrimary}.*tenant_id、record_id`) });
      const compare = async () => {
        const action = dialog.getByRole('button', { name: structureText.compare, exact: true });
        await action.click();
        // 刷新期间仍显示旧差异，等新结果就绪后再打开预览选项。
        await expect(action).toBeEnabled();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
      };
      const preview = async () => {
        await compare();
        const heading = result.getByText(structureText.syncFields, { exact: true }).or(result.getByText(structureText.syncKeys, { exact: true }));
        if (await heading.locator('..').getAttribute('open') === null) await heading.click();
        await rekey.check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        const sql = result.locator('pre');
        if (reverse) {
          await expect(sql).toContainText(`DROP CONSTRAINT "${constraint}" RESTRICT,`);
          await expect(sql).toContainText(`ADD CONSTRAINT "${constraint}" PRIMARY KEY ("tenant_id", "record_id")`);
        } else {
          await expect(sql).toContainText(/DROP PRIMARY KEY,[\s\S]+ADD PRIMARY KEY \(`tenant_id`, `record_id`\)/);
          await expect(sql).toContainText('ALGORITHM=INPLACE');
        }
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const alert = dialog.getByRole('alert');
      await preview();
      await confirm.click();
      await expect(alert).toContainText('目标字段「record_id」仍含 NULL');
      expect(await readPrimary()).toEqual(before);
      await mutate(`UPDATE ${targetSql} SET record_id=102 WHERE old_id=2`);
      await preview();
      await confirm.click();
      await expect(alert).toContainText('目标数据存在重复键值');
      expect(await readPrimary()).toEqual(before);
      await mutate(`UPDATE ${targetSql} SET record_id=103 WHERE old_id=3`);

      await preview();
      await mutate(`CREATE TABLE ${child} (ref int, FOREIGN KEY (ref) REFERENCES ${targetSql}(old_id))`);
      await mutate(`INSERT INTO ${child} VALUES (1)`);
      await confirm.click();
      await expect(alert).toContainText('两端表结构已变化');
      expect(await readPrimary()).toEqual(before);
      await compare();
      const diffs = result.getByRole('table', { name: structureText.keyDifferences });
      await expect(diffs.getByRole('row').filter({ hasText: structureText.primary })).toContainText(
        structureText.keyUnavailable[reverse ? 'definition' : 'dependencies']);
      await mutate(`DROP TABLE ${child}`);

      await preview();
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.replacedPrimaryKey });
      await expect(status.or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.nullabilityChanged(1));
      expect(await readPrimary()).toEqual(reverse ? [{ name: constraint, definition: 'PRIMARY KEY (tenant_id, record_id)' }] :
        [{ name: 'PRIMARY', column_name: 'tenant_id' }, { name: 'PRIMARY', column_name: 'record_id' }]);
      await expect(mutate(`INSERT INTO ${targetSql}(tenant_id,record_id) VALUES (10,101)`))
        .rejects.toMatchObject({ code: reverse ? '23505' : 'ER_DUP_ENTRY' });
      await mutate(`INSERT INTO ${targetSql}(tenant_id,record_id) VALUES (11,101)`);
      const assigned = `SELECT old_id FROM ${targetSql} WHERE tenant_id=11 AND record_id=101`;
      const generated = reverse ? (await postgres.query(assigned)).rows : (await mysql.query(assigned))[0];
      expect(generated).toEqual([{ old_id: expect.any(Number) }]);
      await mutate(`INSERT INTO ${targetSql}(old_id,tenant_id,record_id) VALUES (1,11,102)`);
      await compare();
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      await expect(diffs.getByRole('row').filter({ hasText: structureText.primary })).toContainText(structureText.keyStatus.same);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库普通索引 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 按键列顺序补建并重建`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'idx_reverse' : 'idx_forward', pgTable = `"public"."${table}"`;
    const extra = table + '_extra_idx', sort = table + '_sort_idx', guard = table + '_guard_idx', special = table + '_special_idx';
    const source = 'source_id int PRIMARY KEY, title varchar(24), priority int, fresh int, guarded int';
    const target = 'local_id int PRIMARY KEY, label varchar(12), priority int, guarded int';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${pgTable} (${reverse ? target : source})`);
      await mysql.query(`CREATE TABLE ${table} (${reverse ? source : target}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
      const defineExtra = async (desc: boolean, replace: boolean) => {
        const order = desc ? 'DESC' : 'ASC';
        if (reverse) await mysql!.query(`ALTER TABLE ${table} ${replace ? `DROP INDEX ${extra}, ` : ''}ADD INDEX ${extra} (priority ${order},fresh ASC)`);
        else {
          if (replace) await postgres.query(`DROP INDEX public.${extra}`);
          await postgres.query(`CREATE INDEX ${extra} ON ${pgTable} (priority ${order} NULLS FIRST,fresh ASC NULLS LAST)`);
        }
      };
      await defineExtra(true, false);
      if (reverse) {
        await mysql.query(`ALTER TABLE ${table} ADD INDEX ${sort}(title DESC,source_id ASC), ADD INDEX ${guard}(guarded DESC), ADD INDEX ${special}(title(3))`);
        await postgres.query(`CREATE INDEX ${sort} ON ${pgTable}(label ASC,local_id ASC)`);
        await postgres.query(`CREATE INDEX ${guard} ON ${pgTable}(guarded ASC)`);
        await postgres.query(`COMMENT ON INDEX public.${guard} IS '保留旧索引注释'`);
        await postgres.query(`INSERT INTO ${pgTable} VALUES (1,'甲',NULL,7),(2,'乙',3,8)`);
      } else {
        await postgres.query(`CREATE INDEX ${sort} ON ${pgTable}(title DESC,source_id ASC)`);
        await postgres.query(`CREATE INDEX ${guard} ON ${pgTable}(guarded DESC)`);
        await postgres.query(`CREATE INDEX ${special} ON ${pgTable}(title varchar_pattern_ops)`);
        await mysql.query(`ALTER TABLE ${table} ADD INDEX ${sort}(label ASC,local_id ASC), ADD INDEX ${guard}(guarded ASC) COMMENT '保留旧索引注释'`);
        await mysql.query(`INSERT INTO ${table} VALUES (1,'甲',NULL,7),(2,'乙',3,8)`);
      }

      const readIndexes = async () => reverse ? (await postgres.query(`SELECT indexname, indexdef FROM pg_indexes
        WHERE schemaname='public' AND tablename=$1 ORDER BY indexname`, [table])).rows :
        (await mysql!.query(`SELECT INDEX_NAME AS name, SEQ_IN_INDEX AS position, COLUMN_NAME AS column_name, COLLATION AS direction, INDEX_COMMENT AS remark
          FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY INDEX_NAME,SEQ_IN_INDEX`, [mysqlDb, table]))[0];
      const before = await readIndexes();
      const dialog = await open(reverse), targetName = reverse ? pgTable : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${targetName} source_id ${text.targetField}`, { exact: true }).selectOption('local_id');
      await dialog.getByLabel(`${targetName} title ${text.targetField}`, { exact: true }).selectOption('label');
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const differences = result.getByRole('table', { name: structureText.keyDifferences });
      const goCompare = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
      };
      const sql = result.locator('pre');
      const preview = async () => {
        await goCompare();
        if (!reverse) await expect(differences.getByRole('row').filter({ hasText: extra })).toContainText(structureText.nativeNullOrder);
        await expect(differences.getByRole('row').filter({ hasText: guard })).toContainText(structureText.keyUnavailable.definition);
        await expect(differences.getByRole('row').filter({ hasText: special })).toContainText(structureText.keyStatus.manual);
        await result.getByText(structureText.syncFields, { exact: true }).click();
        await expect(result.getByRole('checkbox', { name: new RegExp(`^(${guard}|${special})`) })).toHaveCount(0);
        await result.getByRole('checkbox', { name: new RegExp(`^${extra}.*新增索引.*priority DESC、fresh ASC`) }).check();
        await result.getByRole('checkbox', { name: new RegExp(`^${sort}.*重建索引.*label DESC、local_id ASC`) }).check();
        await expect(result.getByRole('checkbox', { name: 'fresh', exact: true })).toBeChecked();
        await expect(result.getByRole('checkbox', { name: /^title → label.*扩容至/ })).toBeChecked();
        await result.getByRole('button', { name: structureText.previewSync }).click();
        if (reverse) {
          await expect(sql).toContainText(/DROP INDEX "public"\."idx_reverse_sort_idx" RESTRICT[\s\S]+ALTER TABLE ONLY[\s\S]+CREATE INDEX/);
          await expect(sql).toContainText('"priority" DESC NULLS LAST, "fresh" ASC NULLS FIRST');
        } else {
          await expect(sql).toContainText(/DROP INDEX `idx_forward_sort_idx`[\s\S]+ADD INDEX `idx_forward_sort_idx` \(`label` DESC, `local_id` ASC\)/);
          await expect(sql).toContainText('ALGORITHM=COPY');
        }
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      await preview();
      await defineExtra(false, true);
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('两端表结构已变化');
      expect(await readIndexes()).toEqual(before);

      await defineExtra(true, true);
      await preview();
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.addedIndexes(1) });
      const alert = dialog.getByRole('alert');
      await expect(status.or(alert).first()).toBeVisible();
      if (await alert.count()) await info.attach('索引回读', { body: JSON.stringify({ before, after: await readIndexes() }), contentType: 'application/json' });
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.replacedIndexes(1));
      await expect(status).toContainText(structureText.added(1));
      await expect(status).toContainText(structureText.widened(1));
      const cols = 'local_id,label,priority,guarded,fresh';
      const rows = reverse ? (await postgres.query(`SELECT ${cols} FROM ${pgTable} ORDER BY local_id`)).rows :
        (await mysql.query(`SELECT ${cols} FROM ${table} ORDER BY local_id`))[0];
      expect(rows).toEqual([{ local_id: 1, label: '甲', priority: null, guarded: 7, fresh: null },
        { local_id: 2, label: '乙', priority: 3, guarded: 8, fresh: null }]);
      const indexes = await readIndexes();
      if (reverse) expect(indexes).toEqual(expect.arrayContaining([
        expect.objectContaining({ indexname: extra, indexdef: expect.stringMatching(/priority DESC NULLS LAST, fresh NULLS FIRST/) }),
        expect.objectContaining({ indexname: sort, indexdef: expect.stringMatching(/label DESC NULLS LAST, local_id NULLS FIRST/) }),
        expect.objectContaining({ indexname: guard, indexdef: expect.stringMatching(/\(guarded\)$/) }),
      ]));
      else expect(indexes).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: extra, column_name: 'priority', direction: 'D' }),
        expect.objectContaining({ name: extra, column_name: 'fresh', direction: 'A' }),
        expect.objectContaining({ name: sort, column_name: 'label', direction: 'D' }),
        expect.objectContaining({ name: sort, column_name: 'local_id', direction: 'A' }),
        expect.objectContaining({ name: guard, column_name: 'guarded', direction: 'A', remark: '保留旧索引注释' }),
      ]));
      await goCompare();
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      await expect(differences.getByRole('row').filter({ hasText: extra })).toContainText(structureText.keyStatus.same);
      await expect(differences.getByRole('row').filter({ hasText: sort })).toContainText(structureText.keyStatus.same);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库补建 CHECK ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 沿用映射并核验已有记录`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'check_reverse' : 'check_forward';
    const pgTable = `"public"."${table}"`, target = reverse ? pgTable : table;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const sourceDefinition = 'id int, qty decimal(10,2), flag int, ' +
        'CONSTRAINT range_ok CHECK (qty BETWEEN 0.25 AND 99.75 AND flag IS NULL),' +
        'CONSTRAINT arithmetic_rule CHECK (qty + 1 > 0)';
      const targetDefinition = 'id int, stock decimal(10,2), CONSTRAINT local_id_ok CHECK (id > 0)';
      await postgres.query(`CREATE TABLE ${pgTable} (${reverse ? targetDefinition : sourceDefinition})`);
      await mysql.query(`CREATE TABLE ${table} (${reverse ? sourceDefinition : targetDefinition}) ENGINE=InnoDB`);
      const execute = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await execute(`INSERT INTO ${target} (id, stock) VALUES (1, -1.00)`);
      const constraintNames = async () => reverse ? (await postgres.query(`SELECT conname AS name FROM pg_constraint
        WHERE conrelid=$1::regclass AND contype='c' ORDER BY conname`, [pgTable])).rows.map(row => row.name) :
        (await mysql!.query<mysql.RowDataPacket[]>(`SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
          WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND CONSTRAINT_TYPE='CHECK' ORDER BY CONSTRAINT_NAME`, [mysqlDb, table]))[0].map(row => row.name);
      const flagColumn = async () => reverse ? (await postgres.query(`SELECT column_name FROM information_schema.columns
        WHERE table_schema='public' AND table_name=$1 AND column_name='flag'`, [table])).rowCount :
        (await mysql!.query<mysql.RowDataPacket[]>(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME='flag'`, [mysqlDb, table]))[0].length;
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${target} qty ${text.targetField}`, { exact: true }).selectOption('stock');
      const result = dialog.getByRole('region', { name: structureText.title });
      const checks = result.getByRole('table', { name: structureText.checkDifferences });
      const compare = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(checks).toBeVisible();
        await expect(checks.getByRole('row').filter({ hasText: 'arithmetic_rule' })).toContainText(structureText.checkStatus.manual);
      };
      const preview = async () => {
        await compare();
        await result.getByText(structureText.syncFields, { exact: true }).click();
        await result.getByRole('checkbox', { name: /^range_ok.*新增 CHECK/ }).check();
        await expect(result.getByRole('checkbox', { name: 'flag', exact: true })).toBeChecked();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        const sql = result.locator('pre'), stock = reverse ? '"stock"' : '`stock`';
        await expect(sql).toContainText(stock + ' >= 0.25');
        await expect(sql).toContainText(stock + ' <= 99.75');
        if (!reverse) await expect(sql).toContainText('ALGORITHM=COPY');
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      await preview();
      await apply.click();
      await expect(dialog.getByRole('alert')).toContainText('违反 CHECK 约束');
      expect(await constraintNames()).toEqual(['local_id_ok']);
      expect(await flagColumn()).toBe(0);
      await execute(`UPDATE ${target} SET stock=0.25 WHERE id=1`);

      await preview();
      await apply.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.addedChecks(1) });
      await expect(status.or(dialog.getByRole('alert')).first()).toBeVisible();
      expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.added(1));
      expect(await constraintNames()).toEqual(['local_id_ok', reverse ? 'range_ok' : expect.stringMatching(/^tabrelio_[0-9a-f]{28}$/)]);
      expect(await flagColumn()).toBe(1);
      await execute(`INSERT INTO ${target} (id, stock) VALUES (2, 99.75), (3, NULL)`);
      await expect(execute(`INSERT INTO ${target} (id, stock) VALUES (4, 99.76)`)).rejects.toThrow();
      await expect(execute(`UPDATE ${target} SET flag=1 WHERE id=1`)).rejects.toThrow();
      await expect(execute(`INSERT INTO ${target} (id, stock) VALUES (0, 50)`)).rejects.toThrow();
      await compare();
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      await expect(checks.getByRole('row').filter({ hasText: 'range_ok' })).toContainText(structureText.checkStatus.same);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库同步数值清单 CHECK ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留精度和 NULL 语义`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = reverse ? 'check_members_reverse' : 'check_members_forward';
    const pgTable = `"public"."${table}"`, target = reverse ? pgTable : table;
    const postgres = pg(name), allowed = table + '_allow', blocked = table + '_deny', optional = table + '_optional', manual = table + '_manual';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const exclusion = reverse ? 'NOT (denied_code IN (4, 11, NULL))' : 'denied_code NOT IN (4, 11, NULL)';
      if (reverse) await mysql.query("SET SESSION sql_mode=CONCAT_WS(',',NULLIF(@@SESSION.sql_mode,''),'HIGH_NOT_PRECEDENCE')");
      const from = `id int PRIMARY KEY, qty DECIMAL(14,4), state_code BIGINT, denied_code INT, note_code INT,
        CONSTRAINT ${allowed} CHECK (qty IN (12.5000, -1.75, 0.25, 12.5) AND state_code IN (9007199254740993, 7)),
        CONSTRAINT ${blocked} CHECK (${exclusion}),
        CONSTRAINT ${optional} CHECK (note_code IN (1, NULL)), CONSTRAINT ${manual} CHECK (qty IN (qty, qty + 1))`;
      const to = `id int PRIMARY KEY, amount DECIMAL(14,4), status_code BIGINT, blocked_code INT, note_code INT,
        CONSTRAINT ${optional} CHECK (note_code IN (NULL, 1, 1))`;
      await postgres.query(`CREATE TABLE ${pgTable} (${reverse ? to : from})`);
      await mysql.query(`CREATE TABLE ${table} (${reverse ? from : to}) ENGINE=InnoDB`);
      if (reverse) {
        await mysql.query(`INSERT INTO ${table} VALUES (99,0.25,7,8,99)`);
        await expect(mysql.query(`INSERT INTO ${table} VALUES (100,0.25,7,4,99)`)).rejects.toThrow();
      }
      const execute = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const names = async () => reverse ? (await postgres.query(`SELECT conname AS name FROM pg_constraint
        WHERE conrelid=$1::regclass AND contype='c' ORDER BY conname`, [pgTable])).rows.map(row => row.name) :
        (await mysql!.query<mysql.RowDataPacket[]>(`SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
          WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND CONSTRAINT_TYPE='CHECK' ORDER BY CONSTRAINT_NAME`, [mysqlDb, table]))[0].map(row => row.name);
      await execute(`INSERT INTO ${target} VALUES (1, 5, 7, 0, 99)`);

      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      for (const [left, right] of [['qty', 'amount'], ['state_code', 'status_code'], ['denied_code', 'blocked_code']])
        await dialog.getByLabel(`${target} ${left} ${text.targetField}`, { exact: true }).selectOption(right);
      const result = dialog.getByRole('region', { name: structureText.title });
      const checks = result.getByRole('table', { name: structureText.checkDifferences });
      const alert = dialog.getByRole('alert');
      const compare = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(checks.or(alert).first()).toBeVisible({ timeout: 15000 });
        expect(await alert.allTextContents()).toEqual([]);
        await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
        await expect(checks.getByRole('row').filter({ hasText: optional })).toContainText(structureText.checkStatus.same);
        await expect(checks.getByRole('row').filter({ hasText: manual })).toContainText(structureText.checkStatus.manual);
      };
      const preview = async () => {
        await compare();
        await result.getByText(structureText.syncChecks, { exact: true }).click();
        for (const constraint of [allowed, blocked])
          await result.getByRole('checkbox', { name: new RegExp(`^${constraint}.*新增 CHECK`) }).check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        const sql = result.locator('pre');
        await expect(sql).toContainText('IN (-1.75, 0.25, 12.5)');
        await expect(sql).toContainText('IN (7, 9007199254740993)');
        await expect(sql).toContainText('NOT IN (11, 4, NULL)');
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      await preview();
      await apply.click();
      await expect(alert).toContainText('违反 CHECK 约束', { timeout: 15000 });
      expect(await names()).toEqual([optional]);
      await execute(`UPDATE ${target} SET amount=0.25 WHERE id=1`);

      await preview();
      await apply.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.addedChecks(2) });
      await expect(status.or(alert).first()).toBeVisible({ timeout: 15000 });
      expect(await alert.allTextContents()).toEqual([]);
      expect(await names()).toHaveLength(3);
      await execute(`INSERT INTO ${target} VALUES (2,-1.75,9007199254740993,8,99),(3,NULL,NULL,NULL,NULL)`);
      await expect(execute(`INSERT INTO ${target} VALUES (4,-1.75,9007199254740992,8,99)`)).rejects.toThrow();
      await expect(execute(`INSERT INTO ${target} VALUES (4,0.25,7,4,99)`)).rejects.toThrow();
      await compare();
      for (const constraint of [allowed, blocked])
        await expect(checks.getByRole('row').filter({ hasText: constraint })).toContainText(structureText.checkStatus.same);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库同步文本清单 CHECK ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留大小写和末尾空格`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const table = reverse ? 'check_text_reverse' : 'check_text_forward';
    const pgTable = `"public"."${table}"`, target = reverse ? pgTable : table;
    const postgres = pg(name), allowed = table + '_allow', denied = table + '_deny', manual = table + '_manual';
    const noPad = process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mariadb' ? 'utf8mb4_nopad_bin' : 'utf8mb4_0900_bin';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const checksSql = `, CONSTRAINT ${allowed} CHECK (state IN ('open', 'é','O''Reilly','')),
        CONSTRAINT ${denied} CHECK (remark NOT IN ('blocked', 'hidden', NULL))`;
      await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, state varchar(40), remark text, unsupported varchar(40)
        ${reverse ? '' : checksSql})`);
      await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, state varchar(40) COLLATE utf8mb4_bin,
        remark ${reverse ? 'text' : 'longtext'} COLLATE ${reverse ? noPad : 'utf8mb4_bin'}, unsupported varchar(40) COLLATE utf8mb4_general_ci
        ${reverse ? checksSql + `, CONSTRAINT ${manual} CHECK (unsupported IN ('closed', 'open'))` : ''})
        ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      const execute = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const sourceExecute = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      await sourceExecute(`INSERT INTO ${reverse ? table : pgTable} VALUES (1,'é','blocked ',NULL)`);
      await expect(sourceExecute(`INSERT INTO ${reverse ? table : pgTable} VALUES (2,'Open',NULL,NULL)`)).rejects.toThrow();

      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title });
      const checks = result.getByRole('table', { name: structureText.checkDifferences });
      const alert = dialog.getByRole('alert');
      const compare = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(alert).first()).toBeVisible({ timeout: 15000 });
        expect(await alert.allTextContents()).toEqual([]);
        await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
        await expect(checks).toBeVisible();
        if (reverse) await expect(checks.getByRole('row').filter({ hasText: manual })).toContainText(structureText.checkStatus.manual);
      };
      await compare();
      await result.getByText(structureText.syncChecks, { exact: true }).click();
      for (const constraint of [allowed, denied])
        await result.getByRole('checkbox', { name: new RegExp(`^${constraint}.*新增 CHECK`) }).check();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      await expect(result.locator('pre')).toContainText(reverse ? 'pg_catalog.rtrim("state")' : 'CAST(`state` AS BINARY)');
      await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.addedChecks(2) });
      await expect(status.or(alert).first()).toBeVisible({ timeout: 15000 });
      expect(await alert.allTextContents()).toEqual([]);
      await execute(`INSERT INTO ${target} VALUES (1,'é','blocked ',NULL),(2,'O''Reilly',NULL,NULL),(3,'',NULL,NULL),(4,NULL,NULL,NULL)`);
      await expect(execute(`INSERT INTO ${target} VALUES (5,'Open',NULL,NULL)`)).rejects.toThrow();
      await expect(execute(`INSERT INTO ${target} VALUES (5,'e\u0301',NULL,NULL)`)).rejects.toThrow();
      await expect(execute(`INSERT INTO ${target} VALUES (5,'open','blocked',NULL)`)).rejects.toThrow();
      if (reverse) await execute(`INSERT INTO ${target} VALUES (5,'open ',NULL,NULL)`);
      else await expect(execute(`INSERT INTO ${target} VALUES (5,'open ',NULL,NULL)`)).rejects.toThrow();
      await compare();
      for (const constraint of [allowed, denied])
        await expect(checks.getByRole('row').filter({ hasText: constraint })).toContainText(structureText.checkStatus.same);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库同步已有 CHECK ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 核对替换与原位生效`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
    const postgres = pg(name), table = reverse ? 'check_drift_reverse' : 'check_drift_forward';
    const pgTable = `"public"."${table}"`, target = reverse ? pgTable : table;
    const limit = table + '_limit', present = table + '_present', manual = table + '_manual';
    const activate = reverse || dialect === 'mysql';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const sourceDefinition = `id int, qty decimal(10,2), CONSTRAINT ${limit} CHECK(qty BETWEEN 0.25 AND 99.75),
        CONSTRAINT ${present} CHECK(qty IS NOT NULL), CONSTRAINT ${manual} CHECK(qty < 1000)`;
      const targetDefinition = `id int, stock decimal(10,2), CONSTRAINT ${limit} CHECK(stock >= -10.00),
        CONSTRAINT ${manual} CHECK(stock + 1 < 1001)`;
      await postgres.query(`CREATE TABLE ${pgTable} (${reverse ? targetDefinition : sourceDefinition})`);
      await mysql.query(`CREATE TABLE ${table} (${reverse ? sourceDefinition : targetDefinition}) ENGINE=InnoDB`);
      const execute = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await execute(`INSERT INTO ${target} VALUES (1, -1.00)`);
      if (activate) await execute(`INSERT INTO ${target} VALUES (2, NULL)`);
      await execute(`ALTER TABLE ${target} ADD CONSTRAINT ${present} CHECK (stock IS NOT NULL)` +
        (reverse ? ' NOT VALID' : activate ? ' NOT ENFORCED' : ''));
      if (reverse) await postgres.query(`COMMENT ON CONSTRAINT ${limit} ON ${pgTable} IS '保留目标备注'`);
      const pgChecks = () => postgres.query(`SELECT oid::text AS oid, conname AS name, convalidated AS valid,
        pg_get_constraintdef(oid) AS definition, obj_description(oid, 'pg_constraint') AS comment
        FROM pg_constraint WHERE conrelid=$1::regclass AND contype='c' ORDER BY conname`, [pgTable]).then(result => result.rows);
      const definition = async () => reverse ? await pgChecks() : (await mysql!.query<mysql.RowDataPacket[]>(`SHOW CREATE TABLE ${table}`))[0][0]['Create Table'];
      const before = await definition();
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgTable);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${target} qty ${text.targetField}`, { exact: true }).selectOption('stock');
      const result = dialog.getByRole('region', { name: structureText.title });
      const checks = result.getByRole('table', { name: structureText.checkDifferences });
      const compare = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(checks).toBeVisible();
        await expect(checks.getByRole('row').filter({ hasText: manual })).toContainText(structureText.checkUnavailable.definition);
      };
      const preview = async (replace: boolean, activateSelected: boolean) => {
        await compare();
        await result.getByText(structureText.syncChecks, { exact: true }).click();
        if (replace) {
          const operation = result.getByRole('checkbox', { name: new RegExp(`^${limit}.*替换现有 CHECK`) });
          await expect(operation).toBeVisible();
          await operation.check();
        }
        if (activateSelected) await result.getByRole('checkbox',
          { name: new RegExp(`^${present}.*${structureText.checkActions[reverse ? 'validate' : 'enable']}`) }).check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        const sql = result.locator('pre');
        if (replace) await expect(sql).toContainText(dialect === 'mysql' && !reverse ? 'DROP CHECK' : 'DROP CONSTRAINT');
        if (activateSelected) await expect(sql).toContainText(reverse ? `VALIDATE CONSTRAINT "${present}"` : `ALTER CHECK \`${present}\` ENFORCED`);
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + table : mysqlDb + '.' + table);
      };
      const submit = result.getByRole('button', { name: structureText.applySync, exact: true });
      const alert = dialog.getByRole('alert');
      await preview(true, false);
      await submit.click();
      await expect(alert).toContainText('违反 CHECK 约束');
      expect(await definition()).toEqual(before);
      if (activate) {
        await preview(false, true);
        await submit.click();
        await expect(alert).toContainText('违反 CHECK 约束');
        expect(await definition()).toEqual(before);
      }
      await execute(`UPDATE ${target} SET stock=0.25 WHERE id=1`);
      if (activate) await execute(`UPDATE ${target} SET stock=50 WHERE id=2`);

      await preview(true, activate);
      await submit.click();
      await expect(dialog.getByRole('status').filter({ hasText: structureText.changedChecks(activate ? 2 : 1) }).or(alert).first()).toBeVisible();
      expect(await alert.allTextContents()).toEqual([]);
      const violation = reverse ? { code: '23514' } : { errno: dialect === 'mysql' ? 3819 : 4025 };
      await expect(execute(`INSERT INTO ${target} VALUES (3,-0.01)`)).rejects.toMatchObject(violation);
      await expect(execute(`INSERT INTO ${target} VALUES (3,NULL)`)).rejects.toMatchObject(violation);
      if (reverse) {
        const actual = await pgChecks();
        const previous = Array.isArray(before) ? before.find(check => check.name === present) : undefined;
        expect(actual.find(check => check.name === present)).toMatchObject({ valid: true, oid: previous?.oid });
        expect(actual.find(check => check.name === limit)).toMatchObject({ comment: '保留目标备注' });
      }
      await compare();
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      for (const cause of [limit, present])
        await expect(checks.getByRole('row').filter({ hasText: cause })).toContainText(structureText.checkStatus.same);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库缺失外键 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 沿用父子表映射并拒绝孤儿记录`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), child = reverse ? 'foreign_reverse' : 'foreign_forward';
    const pgSchema = reverse ? 'mapped_fk' : 'origin_fk', parent = child + '_parent', outside = child + '_outside';
    const fk = child + '_owner_fk', self = child + '_manager_fk', unseen = child + '_outside_fk';
    const pgChild = `"public"."${child}"`, pgParent = `"${pgSchema}"."${parent}_pg"`, pgOutside = `"${pgSchema}"."${outside}"`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE SCHEMA "${pgSchema}"`);
      const sourceParent = 'origin_id bigint NOT NULL, origin_tenant int NOT NULL, PRIMARY KEY (origin_id,origin_tenant)';
      const targetParent = 'parent_id bigint NOT NULL, zone_id int NOT NULL, PRIMARY KEY (parent_id,zone_id)';
      await postgres.query(`CREATE TABLE ${pgParent} (${reverse ? targetParent : sourceParent})`);
      await mysql.query(`CREATE TABLE ${parent} (${reverse ? sourceParent : targetParent}) ENGINE=InnoDB`);
      const childFields = 'source_id int PRIMARY KEY, owner_ref bigint, owner_tenant int, manager_ref int, extra_ref int';
      const targetFields = 'local_id int PRIMARY KEY, account_id bigint, account_zone int, extra_ref int';
      const constraints = (parentName: string, childName: string, outsideName: string) =>
        `CONSTRAINT ${fk} FOREIGN KEY (owner_ref,owner_tenant) REFERENCES ${parentName}(origin_id,origin_tenant) ON UPDATE CASCADE ON DELETE RESTRICT,
         CONSTRAINT ${self} FOREIGN KEY (manager_ref) REFERENCES ${childName}(source_id) ON DELETE SET NULL,
         CONSTRAINT ${unseen} FOREIGN KEY (extra_ref) REFERENCES ${outsideName}(id)`;
      if (reverse) {
        await mysql.query(`CREATE TABLE ${outside} (id int PRIMARY KEY) ENGINE=InnoDB`);
        await mysql.query(`CREATE TABLE ${child} (${childFields}, ${constraints(parent, child, outside)}) ENGINE=InnoDB`);
        await postgres.query(`CREATE TABLE ${pgChild} (${targetFields})`);
        await postgres.query(`INSERT INTO ${pgParent} VALUES (1,11)`);
        await postgres.query(`INSERT INTO ${pgChild}(local_id,account_id,account_zone) VALUES (1,99,11)`);
      } else {
        await postgres.query(`CREATE TABLE ${pgOutside} (id int PRIMARY KEY)`);
        await postgres.query(`CREATE TABLE ${pgChild} (${childFields}, ${constraints(pgParent, pgChild, pgOutside)})`);
        await mysql.query(`CREATE TABLE ${child} (${targetFields}) ENGINE=InnoDB`);
        await mysql.query(`INSERT INTO ${parent} VALUES (1,11)`);
        await mysql.query(`INSERT INTO ${child}(local_id,account_id,account_zone) VALUES (1,99,11)`);
      }
      const foreignNames = async () => reverse ? (await postgres.query(`SELECT conname AS name FROM pg_constraint
        WHERE conrelid=$1::regclass AND contype='f' ORDER BY conname`, [pgChild])).rows :
        (await mysql!.query(`SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS
        WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND CONSTRAINT_TYPE='FOREIGN KEY' ORDER BY CONSTRAINT_NAME`, [mysqlDb, child]))[0];
      const managerColumn = async () => reverse ? (await postgres.query(`SELECT column_name AS name FROM information_schema.columns
        WHERE table_schema='public' AND table_name=$1 AND column_name='manager_ref'`, [child])).rows :
        (await mysql!.query(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME='manager_ref'`, [mysqlDb, child]))[0];
      const dialog = await open(reverse);
      const targetChild = reverse ? pgChild : child, targetParentName = reverse ? pgParent : parent;
      const addPair = async (sourceTable: string, targetTable: string, mappings: [string, string][]) => {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(sourceTable);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetTable);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        for (const [origin, mapped] of mappings)
          await dialog.getByLabel(`${targetTable} ${origin} ${text.targetField}`, { exact: true }).selectOption(mapped);
      };
      await addPair(reverse ? child : pgChild, targetChild, [['source_id','local_id'], ['owner_ref','account_id'], ['owner_tenant','account_zone']]);
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const foreign = result.getByRole('table', { name: structureText.foreignDifferences });
      const compare = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.or(dialog.getByRole('alert')).first()).toBeVisible();
        expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
      };
      await compare();
      await expect(foreign.getByRole('row').filter({ hasText: fk })).toContainText(structureText.foreignUnavailable.parent);
      await addPair(reverse ? parent : pgParent, targetParentName, [['origin_id','parent_id'], ['origin_tenant','zone_id']]);

      const confirm = result.getByRole('button', { name: structureText.applySync, exact: true });
      const preview = async () => {
        await compare();
        await expect(foreign.getByRole('row').filter({ hasText: unseen })).toContainText(structureText.foreignUnavailable.parent);
        await result.getByText(structureText.syncFields, { exact: true }).click();
        await result.getByRole('checkbox', { name: new RegExp(`^${fk}.*新增外键`) }).check();
        await result.getByRole('checkbox', { name: new RegExp(`^${self}.*新增外键`) }).check();
        await expect(result.getByRole('checkbox', { name: 'manager_ref', exact: true })).toBeChecked();
        // InnoDB 的子索引可以与外键同名。这里只检查缺少父表配对的外键操作。
        await expect(result.getByRole('checkbox', { name: new RegExp(`^${unseen}.*${structureText.addForeignKey}`) })).toHaveCount(0);
        await result.getByRole('button', { name: structureText.previewSync }).click();
        const sql = result.locator('pre');
        await expect(sql).toContainText(reverse ? `REFERENCES ${pgParent} ("parent_id", "zone_id")` :
          `REFERENCES \`${mysqlDb}\`.\`${parent}\` (\`parent_id\`, \`zone_id\`)`);
        await expect(sql).toContainText('ON DELETE SET NULL');
        if (!reverse) {
          await expect(sql).toContainText('ALGORITHM=COPY');
          await expect(sql).toContainText(/ADD INDEX `tabrelio_fk_/);
        }
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(reverse ? name + '.public.' + child : mysqlDb + '.' + child);
      };
      await preview();
      if (reverse) await postgres.query(`COMMENT ON TABLE ${pgParent} IS '预览后变更'`);
      else await mysql.query(`ALTER TABLE ${parent} COMMENT='预览后变更'`);
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('两端表结构已变化');
      expect(await foreignNames()).toEqual([]);

      await preview();
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText('找不到父记录');
      expect(await foreignNames()).toEqual([]);
      expect(await managerColumn()).toEqual([]);
      if (reverse) await postgres.query(`UPDATE ${pgChild} SET account_id=1 WHERE local_id=1`);
      else await mysql.query(`UPDATE ${child} SET account_id=1 WHERE local_id=1`);

      await preview();
      await confirm.click();
      const status = dialog.getByRole('status').filter({ hasText: structureText.addedForeignKeys(2) });
      const alert = dialog.getByRole('alert');
      await expect(status.or(alert).first()).toBeVisible();
      if (await alert.count()) await info.attach('外键回读', { body: JSON.stringify(await foreignNames()), contentType: 'application/json' });
      expect(await alert.allTextContents()).toEqual([]);
      await expect(status).toContainText(structureText.added(1));
      expect(await foreignNames()).toEqual([self,fk].sort().map(key => ({ name: key })));

      if (reverse) {
        await postgres.query(`UPDATE ${pgParent} SET parent_id=3 WHERE parent_id=1`);
        await postgres.query(`INSERT INTO ${pgChild}(local_id) VALUES (2); UPDATE ${pgChild} SET manager_ref=2 WHERE local_id=1; DELETE FROM ${pgChild} WHERE local_id=2`);
        await expect(postgres.query(`INSERT INTO ${pgChild}(local_id,account_id,account_zone) VALUES (4,99,11)`)).rejects.toMatchObject({ code: '23503' });
        // PostgreSQL 18 为 RESTRICT 单独返回 23001，旧版仍使用通用的外键错误码。
        const version = (await postgres.query("SELECT current_setting('server_version_num')::integer AS version")).rows[0].version;
        await expect(postgres.query(`DELETE FROM ${pgParent} WHERE parent_id=3`)).rejects.toMatchObject({
          code: version >= 180000 ? '23001' : '23503', constraint: fk,
        });
      } else {
        await mysql.query(`UPDATE ${parent} SET parent_id=3 WHERE parent_id=1`);
        await mysql.query(`INSERT INTO ${child}(local_id) VALUES (2)`);
        await mysql.query(`UPDATE ${child} SET manager_ref=2 WHERE local_id=1`);
        await mysql.query(`DELETE FROM ${child} WHERE local_id=2`);
        await expect(mysql.query(`INSERT INTO ${child}(local_id,account_id,account_zone) VALUES (4,99,11)`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
        await expect(mysql.query(`DELETE FROM ${parent} WHERE parent_id=3`)).rejects.toMatchObject({ code: 'ER_ROW_IS_REFERENCED_2' });
      }
      const fields = 'local_id,CAST(account_id AS CHAR) AS account_id,account_zone,manager_ref';
      const rows = reverse ? (await postgres.query(`SELECT local_id,account_id::text AS account_id,account_zone,manager_ref FROM ${pgChild}`)).rows :
        (await mysql.query(`SELECT ${fields} FROM ${child}`))[0];
      expect(rows).toEqual([{ local_id: 1, account_id: '3', account_zone: 11, manager_ref: null }]);
      await compare();
      await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
      await expect(foreign.getByRole('row').filter({ hasText: fk })).toContainText(structureText.foreignStatus.same);
      await expect(foreign.getByRole('row').filter({ hasText: self })).toContainText(structureText.foreignStatus.same);
      if (reverse) {
        const original = fk + '_existing';
        await postgres.query(`ALTER TABLE ${pgChild} DROP CONSTRAINT "${fk}";
          UPDATE ${pgChild} SET account_id=99 WHERE local_id=1;
          ALTER TABLE ${pgChild} ADD CONSTRAINT "${original}" FOREIGN KEY (account_id,account_zone)
          REFERENCES ${pgParent}(parent_id,zone_id) ON UPDATE CASCADE ON DELETE RESTRICT NOT VALID;
          COMMENT ON CONSTRAINT "${original}" ON ${pgChild} IS '原目标外键备注'`);
        const readConstraint = async () => (await postgres.query(`SELECT oid::text, conindid::text, confrelid::text,
          confdeltype, confupdtype, convalidated,
          pg_catalog.obj_description(oid, 'pg_constraint') AS comment
          FROM pg_catalog.pg_constraint WHERE conrelid=$1::regclass AND conname=$2`, [pgChild, original])).rows[0];
        const before = await readConstraint();
        expect(before).toMatchObject({ convalidated: false, comment: '原目标外键备注' });
        const previewValidation = async () => {
          await compare();
          await expect(foreign.getByRole('row').filter({ hasText: original })).toContainText(structureText.foreignNotValidated);
          await result.getByText(structureText.syncFields, { exact: true }).click();
          await result.getByRole('checkbox', { name: new RegExp(`${original}.*${structureText.validateForeignKey}`) }).check();
          await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
          await expect(result.locator('pre')).toHaveText(`ALTER TABLE ONLY ${pgChild}\n  VALIDATE CONSTRAINT "${original}";`);
          await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(name + '.public.' + child);
        };
        await previewValidation();
        await confirm.click();
        await expect(dialog.getByRole('alert')).toContainText('找不到父记录');
        expect(await readConstraint()).toEqual(before);
        await postgres.query(`UPDATE ${pgChild} SET account_id=3 WHERE local_id=1`);
        await previewValidation();
        await confirm.click();
        await expect(dialog.getByText(structureText.validatedForeignKeys(1), { exact: true })).toBeVisible();
        expect(await readConstraint()).toEqual({ ...before, convalidated: true });
        await compare();
        await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
        await expect(foreign.getByRole('row').filter({ hasText: original })).toContainText(structureText.foreignStatus.same);

        await mysql.query(`ALTER TABLE ${child} DROP FOREIGN KEY ${fk}`);
        await mysql.query(`ALTER TABLE ${child} ADD CONSTRAINT ${fk} FOREIGN KEY (owner_ref,owner_tenant)
          REFERENCES ${parent}(origin_id,origin_tenant) ON UPDATE RESTRICT ON DELETE SET NULL`);
        const previewActions = async () => {
          await compare();
          await expect(foreign.getByRole('row').filter({ hasText: original })).toContainText(structureText.foreignStatus.different);
          await result.getByText(structureText.syncFields, { exact: true }).click();
          await result.getByRole('checkbox', { name: new RegExp(`${original}.*${structureText.replaceForeignActions}`) }).check();
          await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
          await expect(result.locator('pre')).toContainText(`DROP CONSTRAINT "${original}" RESTRICT, ADD CONSTRAINT "${original}"`);
          await expect(result.locator('pre')).toContainText('ON DELETE SET NULL ON UPDATE RESTRICT');
          await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(name + '.public.' + child);
        };
        await previewActions();
        await postgres.query(`COMMENT ON CONSTRAINT "${original}" ON ${pgChild} IS '预览后改写的备注'`);
        await confirm.click();
        await expect(dialog.getByRole('alert')).toContainText('两端表结构已变化');
        const originalActions = await readConstraint();
        expect(originalActions).toMatchObject({ oid: before.oid, confdeltype: 'r', confupdtype: 'c', comment: '预览后改写的备注' });
        await previewActions();
        await confirm.click();
        await expect(dialog.getByText(structureText.replacedForeignKeys(1), { exact: true })).toBeVisible();
        const changed = await readConstraint();
        expect(changed.oid).not.toBe(before.oid);
        expect(changed).toEqual({ ...originalActions, oid: changed.oid, confdeltype: 'n', confupdtype: 'r' });
        await compare();
        await result.getByRole('checkbox', { name: structureText.onlyDifferences, exact: true }).uncheck();
        await expect(foreign.getByRole('row').filter({ hasText: original })).toContainText(structureText.foreignStatus.same);
        await expect(postgres.query(`UPDATE ${pgParent} SET parent_id=4 WHERE parent_id=3`)).rejects.toMatchObject({ code: expect.stringMatching(/^(23001|23503)$/) });
        await postgres.query(`DELETE FROM ${pgParent} WHERE parent_id=3`);
        expect((await postgres.query(`SELECT account_id,account_zone FROM ${pgChild} WHERE local_id=1`)).rows)
          .toEqual([{ account_id: null, account_zone: null }]);
      }
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`刷新跨库结构比较 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 按最新计划恢复勾选`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), suffix = reverse ? 'reverse' : 'forward';
    const names = [`refresh_ddl_a_${suffix}`, `refresh_ddl_b_${suffix}`];
    const temporary = `refresh_ddl_tmp_${suffix}`;
    const pgName = (table: string) => `"public"."${table}"`;
    const targetName = reverse ? pgName : (table: string) => table;
    const targets = names.map(targetName);
    let networkTarget: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect();
      const mysql = networkTarget = await network(mysqlDb);
      for (const table of names) {
        await postgres.query(`CREATE TABLE ${pgName(table)} (id int PRIMARY KEY, quantity int NOT NULL DEFAULT ${reverse ? 8 : 2})`);
        await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, quantity int NOT NULL DEFAULT ${reverse ? 2 : 8}) ENGINE=InnoDB`);
      }
      const dialog = await open(reverse, 'structure');
      for (const [index, table] of names.entries()) {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : pgName(table));
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targets[index]);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
      }
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const refresh = result.getByRole('button', { name: structureText.refreshComparison, exact: true });
      const reviewBatch = result.getByRole('button', { name: structureText.previewBatchSql, exact: true });
      const batchConfirm = result.getByRole('textbox', { name: structureText.confirmBatchDatabase, exact: true });
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      await result.getByRole('button', { name: structureText.selectMatchedChanges, exact: true }).click();
      await expect(result.getByText(structureText.bulkSelected(2, 0), { exact: true })).toBeVisible();
      await reviewBatch.click();
      await batchConfirm.fill(reverse ? name : mysqlDb);
      await expect(result.getByRole('button', { name: structureText.applyBatch, exact: true })).toBeEnabled();
      await refresh.click();
      await expect(dialog.getByText(structureText.recompared(2, 0), { exact: true })).toBeVisible();
      await expect(batchConfirm).toHaveCount(0);
      await reviewBatch.click();
      await expect(batchConfirm).toHaveValue('');

      const writeTarget = (sql: string) => reverse ? postgres.query(sql) : mysql.query(sql);
      await writeTarget(`ALTER TABLE ${targets[1]} RENAME TO ${temporary}`);
      await refresh.click();
      await expect(result.getByText(structureText.refreshRequired, { exact: true })).toBeVisible();
      await expect(reviewBatch).toBeDisabled();
      await expect(result.getByRole('button', { name: structureReportText.save, exact: true })).toBeDisabled();

      await writeTarget(`ALTER TABLE ${targetName(temporary)} RENAME TO ${names[1]}`);
      await writeTarget(`ALTER TABLE ${targets[1]} ALTER COLUMN quantity SET DEFAULT 9`);
      await refresh.click();
      await expect(dialog.getByText(structureText.recompared(1, 1), { exact: true })).toBeVisible();
      await expect(reviewBatch).toHaveCount(0);
      await result.getByRole('button', { name: `${structureText.selectTable} ${targets[1]}`, exact: true }).click();
      const defaultChoice = result.getByRole('checkbox', { name: new RegExp(`^quantity .*${structureText.setDefault}`) });
      await result.getByText(structureText.syncDefaults, { exact: true }).click();
      await expect(defaultChoice).not.toBeChecked();
      await result.getByRole('button', { name: `${structureText.selectTable} ${targets[0]}`, exact: true }).click();
      await result.getByText(structureText.syncDefaults, { exact: true }).click();
      await expect(defaultChoice).toBeChecked();
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      await result.getByRole('textbox', { name: structureText.confirmTarget, exact: true })
        .fill(reverse ? `${name}.public.${names[0]}` : `${mysqlDb}.${names[0]}`);
      await result.getByRole('button', { name: structureText.applySync, exact: true }).click();
      await expect(dialog.getByText(structureText.defaultsChanged(1), { exact: true })).toBeVisible();
      for (const [index, table] of targets.entries()) {
        await writeTarget(`INSERT INTO ${table}(id) VALUES (1)`);
        const rows = reverse ? (await postgres.query(`SELECT quantity FROM ${table}`)).rows : (await mysql.query(`SELECT quantity FROM ${table}`))[0];
        expect(rows).toEqual([{ quantity: index ? 9 : 2 }]);
      }
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), networkTarget?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库批量结构同步 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 复核整批并保留原生终态`, async ({}, info) => {
    test.setTimeout(140000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), suffix = reverse ? 'reverse' : 'forward';
    const names = ['parent', 'child', 'tail'].map(role => `batch_ddl_${role}_${suffix}`);
    const qualified = names.map(table => `"public"."${table}"`);
    const unique = `batch_code_${suffix}`, foreign = `batch_owner_${suffix}`;
    const displayed = reverse ? qualified : names, db = reverse ? name : mysqlDb;
    let networkTarget: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect();
      const mysql = networkTarget = await network(mysqlDb);
      const create = (table: string, parent: string, child: boolean, source: boolean) => `CREATE TABLE ${table}(id int PRIMARY KEY` +
        (child ? ',parent_id int,code int NOT NULL' : '') + (source ? ',extra int DEFAULT 42' : '') +
        (source && child ? `,CONSTRAINT ${unique} UNIQUE(code),CONSTRAINT ${foreign} FOREIGN KEY(parent_id) REFERENCES ${parent}(id)` : '') + ')';
      for (const [index, table] of names.entries()) {
        await postgres.query(create(qualified[index], qualified[0], index === 1, !reverse));
        await mysql.query(create(table, names[0], index === 1, reverse) + ' ENGINE=InnoDB');
      }
      const writeTarget = (sql: string) => reverse ? postgres.query(sql) : mysql.query(sql);
      await writeTarget(`INSERT INTO ${displayed[0]}(id) VALUES (1)`);
      await writeTarget(`INSERT INTO ${displayed[1]}(id,parent_id,code) VALUES (1,1,7),(2,1,7)`);
      await writeTarget(`INSERT INTO ${displayed[2]}(id) VALUES (1)`);
      const dialog = await open(reverse);
      for (const [index, table] of names.entries()) {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : qualified[index]);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(displayed[index]);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
      }
      const compare = dialog.getByRole('region', { name: structureText.title, exact: true });
      const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
      const selectTable = (table: string) => compare.getByRole('button', { name: `${structureText.selectTable} ${table}`, exact: true });
      const preview = async (indexes: number[]) => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(compare).toBeVisible();
        for (const index of indexes) {
          await selectTable(displayed[index]).click();
          await compare.getByText(index === 1 ? structureText.syncFields : structureText.addMissing, { exact: true }).click();
          await compare.getByRole('checkbox', { name: 'extra', exact: true }).check();
          if (index === 1) {
            await compare.getByRole('checkbox', { name: new RegExp(`^${unique}.*${structureText.addUnique}`) }).check();
            await compare.getByRole('checkbox', { name: new RegExp(`^${foreign}.*${structureText.addForeignKey}`) }).check();
          }
        }
        await compare.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
        const confirmation = compare.getByRole('textbox', { name: structureText.confirmBatchDatabase, exact: true });
        const apply = compare.getByRole('button', { name: structureText.applyBatch, exact: true });
        await confirmation.fill(db + '_错误');
        await expect(apply).toBeDisabled();
        await confirmation.fill(db);
        await expect(apply).toBeEnabled();
        return apply;
      };
      const nativeExtras = async () => {
        const sql = 'SELECT table_name AS name FROM information_schema.columns WHERE table_schema=' +
          (reverse ? '$1' : '?') + " AND column_name='extra' ORDER BY table_name";
        const rows = reverse ? (await postgres.query(sql, ['public'])).rows : (await mysql.query(sql, [mysqlDb]))[0] as { name: string }[];
        return rows.map(row => row.name).filter(table => names.includes(table)).sort();
      };
      const stored = () => page.evaluate(() => window.dbark.invoke('tasks.list', {}).then(tasks => tasks
        .filter(task => task.kind === 'mysql.dataTransfer.crossApplyStructureBatch').map(task => task.structureSyncReceipt)));
      const shown = async () => (await receipt.getByRole('row').allTextContents()).slice(1).map((line, index) => line.slice(displayed[index].length));

      const stale = await preview([0,1,2]);
      if (reverse) await mysql.query(`ALTER TABLE ${names[2]} COMMENT='过期'`);
      else await postgres.query(`COMMENT ON TABLE ${qualified[2]} IS '过期'`);
      await stale.click();
      await expect(receipt.getByRole('alert')).toContainText('两端表结构已变化');
      expect(await shown()).toEqual(Array(3).fill(receiptText.stages['not-sent']));
      expect(await nativeExtras()).toEqual([]);
      if (reverse) await mysql.query(`ALTER TABLE ${names[2]} COMMENT=''`);
      else await postgres.query(`COMMENT ON TABLE ${qualified[2]} IS NULL`);

      await (await preview([0,1,2])).click();
      await expect(receipt.getByRole('alert')).toContainText('目标数据存在重复键值');
      const partial = reverse ? ['rolled-back', 'rolled-back', 'rolled-back'] as const : ['verified', 'rejected', 'not-sent'] as const;
      expect(await shown()).toEqual(partial.map(stage => receiptText.stages[stage]));
      expect(await nativeExtras()).toEqual(reverse ? [] : [names[0]]);
      await expect.poll(async () => (await stored()).find(task => task?.outcome === (reverse ? 'rolled-back' : 'incomplete'))
        ?.tables.map(table => table.stage)).toEqual(partial);
      await dialog.getByRole('button', { name: structureText.compareAfterSync, exact: true }).click();
      const afterPartial: CrossEngineStructureReport = JSON.parse(await saveCrossEngineReportFile(dialog,
        compare.getByRole('button', { name: structureReportText.save, exact: true }), info, '中止后原范围重比', structureReportText, 3));
      expect(afterPartial.tables.map(table => table.target)).toEqual(displayed);
      for (const [index, table] of afterPartial.tables.entries()) {
        const extra = table.columns.find(column => column.source?.name === 'extra');
        if (index === 0 && !reverse) expect(extra).toBeUndefined();
        else expect(extra).toMatchObject({ changes: ['source-only'] });
      }
      expect(await shown()).toEqual(partial.map(stage => receiptText.stages[stage]));

      await writeTarget(`UPDATE ${displayed[1]} SET code=8 WHERE id=2`);
      await (await preview(reverse ? [0,1,2] : [1,2])).click();
      await expect(receipt.getByRole('status')).toHaveText(structureText.batchVerified(reverse ? 3 : 2));
      expect(await nativeExtras()).toEqual([...names].sort());
      if (reverse) await expect(postgres.query(`INSERT INTO ${qualified[1]}(id,parent_id,code) VALUES (3,9,10)`)).rejects.toMatchObject({ code: '23503', constraint: foreign });
      else await expect(mysql.query(`INSERT INTO ${names[1]}(id,parent_id,code) VALUES (3,9,10)`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
      await expect.poll(async () => (await stored()).find(task => task?.outcome === 'verified')?.tables.map(table => table.stage))
        .toEqual(Array(reverse ? 3 : 2).fill('verified'));
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), networkTarget?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`另存跨库同步 SQL ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 保留多表选择并拒绝陈旧预览`, async ({}, info) => {
    test.setTimeout(120000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), suffix = reverse ? 'reverse' : 'forward';
    const parent = `script_parent_${suffix}`, child = `script_child_${suffix}`, fk = `script_owner_${suffix}`;
    const pgParent = `"public"."${parent}"`, pgChild = `"public"."${child}"`;
    const field = (name: string) => `, ${name} varchar(24) DEFAULT '待处理'`;
    const foreign = (parentName: string) => `, CONSTRAINT ${fk} FOREIGN KEY (parent_id) REFERENCES ${parentName}(id)`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb, true);
      await postgres.query(`CREATE TABLE ${pgParent}(id int PRIMARY KEY${reverse ? '' : field('parent_note')})`);
      await mysql.query(`CREATE TABLE ${parent}(id int PRIMARY KEY${reverse ? field('parent_note') : ''}) ENGINE=InnoDB`);
      await postgres.query(`CREATE TABLE ${pgChild}(id int PRIMARY KEY, parent_id int${reverse ? '' : field('child_note') + foreign(pgParent)})`);
      await mysql.query(`CREATE TABLE ${child}(id int PRIMARY KEY, parent_id int${reverse ? field('child_note') + foreign(parent) : ''}) ENGINE=InnoDB`);
      if (reverse) await postgres.query(`INSERT INTO ${pgParent}(id) VALUES (1); INSERT INTO ${pgChild}(id,parent_id) VALUES (1,1)`);
      else await mysql.query(`INSERT INTO ${parent}(id) VALUES (1); INSERT INTO ${child}(id,parent_id) VALUES (1,1)`);

      const dialog = await open(reverse);
      for (const [my, pg] of [[parent, pgParent], [child, pgChild]]) {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? my : pg);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(reverse ? pg : my);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
      }
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      const result = dialog.getByRole('region', { name: structureText.title, exact: true });
      await expect(result).toBeVisible();
      await result.getByText(structureText.addMissing, { exact: true }).click();
      await result.getByRole('checkbox', { name: 'parent_note', exact: true }).check();
      await result.getByRole('button', { name: structureText.previewAddition, exact: true }).click();
      const saveSingle = result.getByRole('button', { name: scriptText.exportSql, exact: true });
      const singleFile = info.outputPath('single.sql');
      await stubCrossEngineSqlSave(info, singleFile, true);
      await saveSingle.click();
      await expect(saveSingle).toBeEnabled();
      await expect(access(singleFile)).rejects.toMatchObject({ code: 'ENOENT' });
      await stubCrossEngineSqlSave(info, singleFile);
      await saveSingle.click();
      await expect(dialog.getByRole('status')).toContainText(scriptText.exportedSql('single.sql'));
      const single = await readFile(singleFile, 'utf8');
      expect(single).toContain('parent_note');
      expect(single).not.toContain('child_note');

      await result.getByRole('button', { name: `${structureText.selectTable} ${reverse ? pgChild : child}`, exact: true }).click();
      await result.getByText(structureText.syncFields, { exact: true }).click();
      await result.getByRole('checkbox', { name: 'child_note', exact: true }).check();
      await result.getByRole('checkbox', { name: new RegExp(`^${fk}.*${structureText.addForeignKey}`) }).check();
      await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
      const batch = result.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
      const previews = await batch.locator('pre').allTextContents();
      expect(previews).toHaveLength(2);
      expect(previews[0]).toContain('parent_note');
      expect(previews[1]).toContain('child_note');
      expect(previews[1]).toContain('FOREIGN KEY');
      const saveBatch = batch.getByRole('button', { name: structureText.exportBatchSql, exact: true });
      const batchFile = info.outputPath('batch.sql');
      await stubCrossEngineSqlSave(info, batchFile);
      await saveBatch.click();
      await expect(dialog.getByRole('status')).toContainText(scriptText.exportedSql('batch.sql'));
      const script = await readFile(batchFile, 'utf8');
      expect(script).toContain(previews[0]);
      expect(script).toContain(previews[1]);
      expect(script.indexOf(previews[0])).toBeLessThan(script.indexOf(previews[1]));
      if (reverse) await expect(postgres.query(`SELECT child_note FROM ${pgChild}`)).rejects.toMatchObject({ code: '42703' });
      else await expect(mysql.query(`SELECT child_note FROM ${child}`)).rejects.toMatchObject({ code: 'ER_BAD_FIELD_ERROR' });

      // 只改父表目录。子表外键的导出能力必须携带这条父表配对，旧预览不能覆盖文件。
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      const staleFile = info.outputPath('stale.sql'), original = '-- 原来的审阅文件\n';
      await writeFile(staleFile, original, 'utf8');
      if (reverse) await mysql.query(`ALTER TABLE ${parent} COMMENT='预览后修改'`);
      else await postgres.query(`COMMENT ON TABLE ${pgParent} IS '预览后修改'`);
      await stubCrossEngineSqlSave(info, staleFile);
      await saveSingle.click();
      await expect(dialog.getByRole('alert')).toContainText('两端表结构已变化');
      expect(await readFile(staleFile, 'utf8')).toBe(original);

      if (reverse) {
        await postgres.query(script);
        expect((await postgres.query(`SELECT child_note FROM ${pgChild}`)).rows).toEqual([{ child_note: '待处理' }]);
        await expect(postgres.query(`INSERT INTO ${pgChild}(id,parent_id) VALUES (2,9)`)).rejects.toMatchObject({ code: '23503', constraint: fk });
      } else {
        await mysql.query(script);
        expect((await mysql.query(`SELECT child_note FROM ${child}`))[0]).toEqual([{ child_note: '待处理' }]);
        await expect(mysql.query(`INSERT INTO ${child}(id,parent_id) VALUES (2,9)`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
      }
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

/** 仅指定原生另存对话框的结果，目录复核和脚本写入沿用正式 IPC。 */
async function stubCrossEngineSqlSave(info: TestInfo, filePath: string, canceled = false, dataReview = false) {
  await mkdir(info.outputDir, { recursive: true });
  await ownedDesktopResources(info).application.evaluate(({ dialog, BrowserWindow }, input) => {
    const original = dialog.showSaveDialog;
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.SaveDialogOptions;
      if (!(args[0] instanceof BrowserWindow) || options.title !== input.title ||
          options.defaultPath !== input.defaultPath || !options.filters?.some(filter => filter.extensions.includes('sql')))
        throw Error('非本例跨库 SQL 保存对话框');
      dialog.showSaveDialog = original;
      return input.canceled ? { canceled: true, filePath: '' } : { canceled: false, filePath: input.filePath };
    }) as typeof original;
  }, { filePath, canceled, title: dataReview ? sqlReviewText.exportSql : '另存跨库结构同步 SQL',
    defaultPath: dataReview ? '数据同步审阅.sql' : '结构同步.sql' });
}

test('跨库同步 InnoDB 外键动作并恢复原名，验证单表和批量切换', async ({}, info) => {
  test.setTimeout(175000);
  const { page, name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), parent = 'swap_parent', primary = 'swap_child', secondary = 'swap_other';
  const pairs = [
    { source: '"public"."origin_child"', target: primary, pgKey: 'child_fk', original: 'child_fk' },
    { source: '"public"."origin_other"', target: secondary, pgKey: 'other_pg_fk', original: 'other_mysql_fk' },
  ];
  const first = pairs[0], temporary = schemaForeignKeyTemporaryName({ database: mysqlDb, table: primary }, first.original);
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await postgres.query('CREATE TABLE public.origin_parent (origin_id int, region int, PRIMARY KEY (origin_id, region))');
    await mysql.query('CREATE TABLE swap_parent (pid INT, zone INT, PRIMARY KEY(pid, zone)) ENGINE=InnoDB');
    await mysql.query('INSERT INTO swap_parent VALUES (1, 4)');
    const sourceForeign = (key: string, deleting: string) => 'CONSTRAINT ' + key +
      ' FOREIGN KEY(ref_id,ref_zone) REFERENCES public.origin_parent(origin_id,region) ON UPDATE CASCADE ON DELETE ' + deleting;
    for (const pair of pairs) {
      await postgres.query('CREATE TABLE ' + pair.source + ' (id int PRIMARY KEY, ref_id int, ref_zone int, note int, ' +
        sourceForeign(pair.pgKey, 'SET NULL') + ')');
      await mysql.query('CREATE TABLE ' + pair.target + ' (id INT PRIMARY KEY, local_id INT, local_zone INT, note INT,' +
        ' KEY local_ref (local_id,local_zone), KEY keep_note (note), CONSTRAINT ' + pair.original +
        ' FOREIGN KEY(local_id,local_zone) REFERENCES swap_parent(pid,zone) ON UPDATE RESTRICT ON DELETE RESTRICT) ENGINE=InnoDB');
      await mysql.query('INSERT INTO ' + pair.target + ' VALUES (1,1,4,20)');
    }
    const readKeys = async (table: string) => (await mysql!.query('SELECT CONSTRAINT_NAME AS name, UPDATE_RULE AS updated, DELETE_RULE AS deleted ' +
      'FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=? AND TABLE_NAME=? ORDER BY CONSTRAINT_NAME', [mysqlDb, table]))[0];
    const readIndexes = async () => (await mysql!.query('SELECT INDEX_NAME AS name, COLUMN_NAME AS columnName ' +
      'FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY INDEX_NAME, SEQ_IN_INDEX', [mysqlDb, primary]))[0];
    const readRows = async (table: string) => (await mysql!.query('SELECT * FROM ' + table + ' ORDER BY id'))[0];
    const savedIndexes = await readIndexes(), savedRows = await readRows(primary);
    const original = [{ name: first.original, updated: 'RESTRICT', deleted: 'RESTRICT' }];
    expect(await readKeys(primary)).toEqual(original);
    const dialog = await open(false, 'structure'), result = dialog.getByRole('region', { name: structureText.title, exact: true });
    for (const pair of [...pairs, { source: '"public"."origin_parent"', target: parent }]) {
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(pair.source);
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(pair.target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const fields = pair.target === parent ? [['origin_id', 'pid'], ['region', 'zone']] : [['ref_id', 'local_id'], ['ref_zone', 'local_zone']];
      for (const [source, target] of fields)
        await dialog.getByLabel(pair.target + ' ' + source + ' ' + text.targetField, { exact: true }).selectOption(target);
    }
    const selectTable = (table: string) => result.getByRole('button', { name: structureText.selectTable + ' ' + table, exact: true });
    const compare = async () => {
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      await expect(selectTable(primary)).toBeVisible();
    };
    const select = async (pair: typeof first) => {
      await selectTable(pair.target).click();
      const operation = result.locator('label').filter({ hasText: new RegExp('^' + pair.pgKey + '.*' + structureText.replaceForeignActions) });
      await expect(operation, await result.innerText()).toHaveCount(1);
      await operation.locator('xpath=ancestor::details[1]').locator('summary').click();
      await operation.getByRole('checkbox').check();
    };
    const preview = async () => {
      await compare();
      await select(first);
      await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
      for (const key of [first.original, temporary]) await expect(result.locator('pre')).toContainText('DROP FOREIGN KEY \u0060' + key + '\u0060');
      await result.getByRole('textbox', { name: structureText.confirmTarget }).fill(mysqlDb + '.' + primary);
    };
    const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
    await preview();
    const reviewFile = info.outputPath('外键动作审阅.sql');
    await stubCrossEngineSqlSave(info, reviewFile);
    await result.getByRole('button', { name: structureText.exportReview, exact: true }).click();
    await expect(dialog.getByText(structureText.exportedReview('外键动作审阅.sql'), { exact: true })).toBeVisible();
    const review = await readFile(reviewFile, 'utf8');
    expect(review.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
    expect(review).toContain('切换须在应用内持锁');
    expect(await readKeys(primary)).toEqual(original);

    // 占用尚未发送的临时名。确认时必须拒绝整张表的预览，保留旧规则。
    await mysql.query('CREATE TABLE swap_collision (pid INT, zone INT, CONSTRAINT ' + temporary +
      ' FOREIGN KEY(pid,zone) REFERENCES swap_parent(pid,zone)) ENGINE=InnoDB');
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('两端表结构已变化');
    expect(await readKeys(primary)).toEqual(original);
    await mysql.query('DROP TABLE swap_collision');

    // 独占目标的坏记录用于验证第一条 ALTER 拒绝时整张表保留原外键。
    await mysql.query('SET SESSION foreign_key_checks=0');
    try { await mysql.query('INSERT INTO swap_child VALUES (2,99,4,21)'); }
    finally { await mysql.query('SET SESSION foreign_key_checks=1'); }
    await preview();
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('找不到父记录');
    expect(await readKeys(primary)).toEqual(original);
    expect(await readIndexes()).toEqual(savedIndexes);
    await mysql.query('DELETE FROM swap_child WHERE id=2');

    await preview();
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: structureText.replacedForeignKeys(1) })).toBeVisible();
    expect(await readKeys(primary)).toEqual([{ name: first.original, updated: 'CASCADE', deleted: 'SET NULL' }]);
    expect(await readIndexes()).toEqual(savedIndexes);
    expect(await readRows(primary)).toEqual(savedRows);

    await postgres.query('ALTER TABLE ' + first.source + ' DROP CONSTRAINT ' + first.pgKey + ', ADD ' + sourceForeign(first.pgKey, 'CASCADE'));
    await compare();
    for (const pair of pairs) await select(pair);
    await result.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
    const batch = result.getByRole('region', { name: structureText.batchSqlTitle });
    await expect(batch.locator('pre')).toHaveCount(2);
    await batch.getByRole('textbox', { name: structureText.confirmBatchDatabase }).fill(mysqlDb);
    await batch.getByRole('button', { name: structureText.applyBatch, exact: true }).click();
    await expect(dialog.getByRole('region', { name: structureText.batchReceipt }).getByRole('status')).toHaveText(structureText.batchVerified(2));
    expect(await readKeys(primary)).toEqual([{ name: first.original, updated: 'CASCADE', deleted: 'CASCADE' }]);
    expect(await readKeys(secondary)).toEqual([{ name: pairs[1].original, updated: 'CASCADE', deleted: 'SET NULL' }]);
    await expect.poll(() => page.evaluate(() => window.dbark.invoke('tasks.list', {}).then(tasks =>
      tasks.find(task => task.structureSyncReceipt?.outcome === 'verified' && task.kind === 'mysql.dataTransfer.crossApplyStructureBatch')
        ?.structureSyncReceipt?.tables.map(table => [table.table, table.stage, table.verified])))).toEqual([
          [primary, 'verified', 1], [secondary, 'verified', 1],
        ]);
    await expect(mysql.query('INSERT INTO swap_other VALUES (2,99,4,10)')).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    await mysql.query('UPDATE swap_parent SET pid=3 WHERE pid=1 AND zone=4');
    for (const { target } of pairs) expect(await readRows(target)).toEqual([{ id: 1, local_id: 3, local_zone: 4, note: 20 }]);
    await mysql.query('DELETE FROM swap_parent WHERE pid=3 AND zone=4');
    expect(await readRows(primary)).toEqual([]);
    expect(await readRows(secondary)).toEqual([{ id: 1, local_id: null, local_zone: null, note: 20 }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

for (const reverse of [false, true]) {
  test(`跨库改换外键引用到${reverse ? ' PostgreSQL' : ' InnoDB'}，复核旧父表及有序新引用`, async ({}, info) => {
    test.setTimeout(150000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), suffix = reverse ? 'reverse' : 'forward', fk = 'rewire_owner_' + suffix;
    const pgSchema = 'rewire_parents_' + suffix, pgChild = 'pg_owner_' + suffix;
    const pgTables = ['"public"."' + pgChild + '"', '"' + pgSchema + '"."pg_new"', '"' + pgSchema + '"."pg_old"'];
    const myTables = ['my_owner_' + suffix, 'my_new_' + suffix, 'my_old_' + suffix];
    const source = reverse ? myTables : pgTables, target = reverse ? pgTables : myTables;
    const columns = (prefix: string) => [prefix + '_old_a', prefix + '_old_b', prefix + '_new_a', prefix + '_new_b'];
    const [oldA, oldB, newA, newB] = columns(reverse ? 'pg' : 'my');
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query('CREATE SCHEMA ' + pgSchema);
      const create = async (pgSide: boolean) => {
        const native = pgSide ? pgTables : myTables, prefix = pgSide ? 'pg' : 'my';
        const sourceSide = pgSide !== reverse;
        const send = (sql: string) => pgSide ? postgres.query(sql) : mysql!.query(sql);
        const engine = pgSide ? '' : ' ENGINE=InnoDB';
        const [oa, ob, na, nb] = columns(prefix);
        await send(`CREATE TABLE ${native[1]} (${prefix}_a int, ${prefix}_b int, PRIMARY KEY(${prefix}_b,${prefix}_a))${engine}`);
        await send(`CREATE TABLE ${native[2]} (${prefix}_a int, ${prefix}_b int, PRIMARY KEY(${prefix}_a,${prefix}_b))${engine}`);
        const relation = sourceSide ? `(${nb},${na}) REFERENCES ${native[1]}(${prefix}_b,${prefix}_a) ON DELETE SET NULL ON UPDATE CASCADE` :
          `(${oa},${ob}) REFERENCES ${native[2]}(${prefix}_a,${prefix}_b) ON DELETE RESTRICT ON UPDATE RESTRICT`;
        await send(`CREATE TABLE ${native[0]} (id int PRIMARY KEY, ${oa} int,${ob} int,${na} int,${nb} int,
          CONSTRAINT ${fk} FOREIGN KEY ${relation})${engine}`);
        if (sourceSide) return;
        if (pgSide) await send(`COMMENT ON CONSTRAINT ${fk} ON ${native[0]} IS '保留原备注'`);
        await send(`INSERT INTO ${native[1]} VALUES (2,8)`);
        await send(`INSERT INTO ${native[2]} VALUES (1,4)`);
        await send(`INSERT INTO ${native[0]} VALUES (1,1,4,9,8)`);
      };
      await create(true); await create(false);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const read = async () => reverse ? (await postgres.query(`SELECT oid::text, conname AS name, confrelid::regclass::text AS parent,
          pg_get_constraintdef(oid) AS definition, convalidated AS validated, obj_description(oid,'pg_constraint') AS comment
          FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f'`, [target[0]])).rows :
        (await mysql!.query(`SELECT CONSTRAINT_NAME AS name, REFERENCED_TABLE_NAME AS parent,
          GROUP_CONCAT(COLUMN_NAME ORDER BY ORDINAL_POSITION) AS childColumns,
          GROUP_CONCAT(REFERENCED_COLUMN_NAME ORDER BY ORDINAL_POSITION) AS parentColumns
          FROM information_schema.KEY_COLUMN_USAGE WHERE CONSTRAINT_SCHEMA=? AND TABLE_NAME=? AND REFERENCED_TABLE_NAME IS NOT NULL
          GROUP BY CONSTRAINT_NAME, REFERENCED_TABLE_NAME ORDER BY CONSTRAINT_NAME`, [mysqlDb, target[0]]))[0] as object[];
      const original = await read();
      expect(original).toHaveLength(1);
      const beforeRows = await targetSql('SELECT * FROM ' + target[0]);
      const dialog = await open(reverse, 'structure'), result = dialog.getByRole('region', { name: structureText.title, exact: true });
      const add = async (index: number) => {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source[index]);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target[index]);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        const prefix = reverse ? 'my' : 'pg', other = reverse ? 'pg' : 'my';
        const fields = index === 0 ? columns(prefix) : [prefix + '_a', prefix + '_b'];
        for (const field of fields)
          await dialog.getByLabel(`${target[index]} ${field} ${text.targetField}`, { exact: true }).selectOption(other + field.slice(2));
      };
      const comparison = async () => {
        await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
        await expect(result.getByRole('button', { name: structureText.selectTable + ' ' + target[0], exact: true })).toBeVisible();
      };
      await add(0); await add(1);
      await comparison();
      const differences = result.getByRole('table', { name: structureText.foreignDifferences, exact: true });
      await expect(differences.getByRole('row').filter({ hasText: fk })).toContainText(structureText.foreignUnavailable['old-parent']);
      await add(2);
      const preview = async () => {
        await comparison();
        await result.getByRole('searchbox', { name: structureText.searchOperations, exact: true }).fill(reverse ? 'pg_old' : target[2]);
        await result.getByRole('combobox', { name: structureText.differenceCategory, exact: true }).selectOption('foreign');
        const option = result.locator('label').filter({ hasText: new RegExp('^' + fk + '.*' + structureText.rewireForeign) });
        await expect(option, await result.innerText()).toHaveCount(1);
        await option.locator('xpath=ancestor::details[1]').locator('summary').click();
        await option.getByRole('checkbox').check();
        await result.getByRole('button', { name: structureText.previewSync, exact: true }).click();
        await expect(result.getByText(structureText.rewireForeignScope, { exact: true })).toBeVisible();
        await expect(result.locator('pre')).toContainText(reverse ? `FOREIGN KEY ("${newB}", "${newA}") REFERENCES ${target[1]}` :
          'REFERENCES ' + ['\u0060' + mysqlDb + '\u0060', '\u0060' + target[1] + '\u0060'].join('.'));
        if (!reverse) await expect(result.locator('pre')).toContainText(/ADD INDEX .tabrelio_fk_/);
        await result.getByRole('textbox', { name: structureText.confirmTarget }).fill((reverse ? name + '.public.' : mysqlDb + '.') +
          (reverse ? pgChild : target[0]));
      };
      const apply = result.getByRole('button', { name: structureText.applySync, exact: true });
      await preview();
      const path = info.outputPath('改换外键审阅.sql');
      await stubCrossEngineSqlSave(info, path);
      await result.getByRole('button', { name: structureText.exportReview, exact: true }).click();
      await expect(dialog.getByText(structureText.exportedReview('改换外键审阅.sql'), { exact: true })).toBeVisible();
      const sql = await readFile(path, 'utf8');
      expect(sql.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
      expect(sql).toContain('原、新父表');

      // 原父表也属于签名范围，即使列映射只指向新父表。
      await targetSql(reverse ? `COMMENT ON TABLE ${target[2]} IS '旧父表改变'` : `ALTER TABLE ${target[2]} COMMENT='旧父表改变'`);
      await apply.click();
      await expect(dialog.getByRole('alert')).toContainText('两端表结构已变化');
      expect(await read()).toEqual(original);

      await preview(); await apply.click();
      await expect(dialog.getByRole('alert')).toContainText('找不到父记录');
      expect(await read()).toEqual(original);
      const rowsOf = (value: Awaited<ReturnType<typeof targetSql>>) => Array.isArray(value) ? value[0] : value.rows;
      expect(rowsOf(await targetSql('SELECT * FROM ' + target[0]))).toEqual(rowsOf(beforeRows));
      await targetSql(`UPDATE ${target[0]} SET ${newA}=2`);

      await preview(); await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: structureText.replacedForeignKeys(1) })).toBeVisible();
      const applied = await read();
      expect(applied).toHaveLength(1);
      expect(applied[0]).toMatchObject(reverse ?
        { name: fk, parent: pgSchema + '.pg_new', validated: true, comment: '保留原备注' } :
        { name: fk, parent: target[1], childColumns: 'my_new_b,my_new_a', parentColumns: 'my_b,my_a' });
      const prefix = reverse ? 'pg' : 'my';
      await targetSql(`DELETE FROM ${target[2]} WHERE ${prefix}_a=1 AND ${prefix}_b=4`);
      await targetSql(`UPDATE ${target[1]} SET ${prefix}_a=3 WHERE ${prefix}_a=2 AND ${prefix}_b=8`);
      expect(rowsOf(await targetSql('SELECT * FROM ' + target[0]))).toEqual([{ id: 1, [oldA]: 1, [oldB]: 4, [newA]: 3, [newB]: 8 }]);
      await targetSql(`DELETE FROM ${target[1]} WHERE ${prefix}_a=3 AND ${prefix}_b=8`);
      expect(rowsOf(await targetSql('SELECT * FROM ' + target[0]))).toEqual([{ id: 1, [oldA]: 1, [oldB]: 4, [newA]: null, [newB]: null }]);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

async function bulkChooseMissingStructureParent(comparison: Locator, child: string, parent: string, existing: string) {
  const filter = comparison.getByRole('searchbox', { name: structureText.filterTables, exact: true });
  const search = comparison.getByRole('searchbox', { name: structureText.searchOperations, exact: true });
  const category = comparison.getByRole('combobox', { name: structureText.differenceCategory, exact: true });
  const select = comparison.getByRole('button', { name: structureText.selectMatchedChanges, exact: true });
  const clear = comparison.getByRole('button', { name: structureText.clearMatchedChanges, exact: true });
  const feedback = comparison.getByRole('status');
  await filter.fill(child);
  await category.selectOption('create');
  await select.click();
  await expect(feedback).toHaveText(structureText.bulkSelected(1, 1));
  await expect(comparison.getByRole('region', { name: structureText.batchSqlTitle })).toHaveCount(0);
  await filter.fill(parent);
  await clear.click();
  await expect(feedback).toHaveText(structureText.bulkCleared(0, 1));
  await filter.fill(existing);
  await category.selectOption('columns');
  await search.fill('不存在的字段');
  await expect(select).toBeDisabled();
  await expect(clear).toBeDisabled();
  await expect(comparison.getByText(structureText.operationMatches(0, 4), { exact: true })).toBeVisible();
  await search.fill('EXTRA');
  await expect(comparison.getByRole('button', { name: `${structureText.selectTable} ${existing}`, exact: true }))
    .toHaveAttribute('aria-pressed', 'true');
  await expect(comparison.getByText(structureText.operationMatches(1, 3), { exact: true })).toBeVisible();
  await clear.click();
  await expect(feedback).toHaveText(structureText.bulkCleared(1, 0));
  await select.click();
  await expect(feedback).toHaveText(structureText.bulkSelected(1, 0));
  await search.fill('');
  await filter.fill('');
}

test('跨库同批补建 PostgreSQL 表及同步已有表，回滚后按异名父表重试', async ({}, info) => {
  test.setTimeout(140000);
  const { page, name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), schema = 'rebuild_scope';
  const sourceParent = 'rebuild_parent_source', sourceChild = 'rebuild_child_source', sourceExisting = 'rebuild_existing_source';
  const parent = 'restored_parent', child = 'restored_child', existing = 'public_existing';
  const pgParent = `"${schema}"."${parent}"`, pgChild = `"${schema}"."${child}"`, pgExisting = `"public"."${existing}"`;
  const existingFk = 'existing_rebuild_reference';
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await postgres.query(`CREATE SCHEMA "${schema}"; CREATE TABLE ${pgExisting}(id int PRIMARY KEY,parent_id int);
      INSERT INTO ${pgExisting}(id,parent_id) VALUES (1,9)`);
    const enumType = "ENUM('待办','😀','') CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";
    await mysql.query(`CREATE TABLE ${sourceParent}(source_id int PRIMARY KEY, state ${enumType} DEFAULT '😀') ENGINE=InnoDB`);
    await mysql.query(`CREATE TABLE ${sourceChild}(id int PRIMARY KEY,source_ref int, state ${enumType},
      CONSTRAINT valid_child CHECK (source_ref IS NULL OR id > 0),
      FOREIGN KEY(source_ref) REFERENCES ${sourceParent}(source_id)) ENGINE=InnoDB`);
    await mysql.query(`CREATE TABLE ${sourceExisting}(id int PRIMARY KEY,parent_id int,extra int DEFAULT 11,
      CONSTRAINT ${existingFk} FOREIGN KEY(parent_id) REFERENCES ${sourceParent}(source_id)) ENGINE=InnoDB`);
    await mysql.query(`INSERT INTO ${sourceParent}(source_id) VALUES (9)`);
    await mysql.query(`INSERT INTO ${sourceChild}(id,source_ref) VALUES (2,9)`);

    const dialog = await open(true);
    const sourcePicker = dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true });
    const add = dialog.getByRole('button', { name: text.add, exact: true });
    await sourcePicker.selectOption(sourceExisting);
    await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption(pgExisting);
    await add.click();
    // 先把新子表放进清单，验证执行并不依赖用户先录入新父表。
    await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('create-structure');
    for (const [source, target, qualified, original, mapped] of [
      [sourceChild, child, pgChild, 'source_ref', 'owner_id'], [sourceParent, parent, pgParent, 'source_id', 'account_id'],
    ]) {
      await sourcePicker.selectOption(source);
      await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption(schema);
      await dialog.getByLabel(text.targetTableName, { exact: true }).fill(target);
      await add.click();
      await dialog.getByLabel(`${qualified} ${original} ${text.targetField}`, { exact: true }).fill(mapped);
    }
    const comparison = dialog.getByRole('region', { name: structureText.title, exact: true });
    const batch = comparison.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
    const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
    const openPair = (target: string) => comparison.getByRole('button', { name: `${structureText.selectTable} ${target}`, exact: true }).click();
    const chooseCreate = async (target: string, name: string) => {
      await openPair(target);
      await comparison.getByText(structureText.createMissing, { exact: true }).click();
      await comparison.getByRole('checkbox', { name: structureText.createTable(name), exact: true }).check();
    };
    const openBatch = () => comparison.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
    const confirm = batch.getByRole('button', { name: structureText.applyBatch, exact: true });
    const preview = async (checkParent = false) => {
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      await expect(comparison).toBeVisible();
      await comparison.getByText(structureText.syncFields, { exact: true }).click();
      await comparison.getByRole('checkbox', { name: 'extra', exact: true }).check();
      await comparison.getByRole('checkbox', { name: new RegExp(`^${existingFk}.*${structureText.addForeignKey}`) }).check();
      await chooseCreate(pgChild, child);
      const state = comparison.getByRole('table', { name: structureText.columnDifferences, exact: true })
        .getByRole('row').filter({ hasText: 'state' });
      await expect(state).toContainText('tabrelio_');
      await expect(state).not.toContainText(structureText.columnChanges['unsupported-type']);
      if (checkParent) {
        await openBatch();
        await batch.getByRole('textbox', { name: structureText.confirmBatchDatabase, exact: true }).fill(name);
        await expect(confirm).toBeDisabled();
        await expect(batch).toContainText(structureText.missingParents([pgParent]));
        await bulkChooseMissingStructureParent(comparison, pgChild, pgParent, pgExisting);
      } else await chooseCreate(pgParent, parent);
      await openBatch();
      await batch.getByRole('textbox', { name: structureText.confirmBatchDatabase, exact: true }).fill(name);
      await expect(confirm).toBeEnabled();
    };
    const relations = () => postgres.query('SELECT to_regclass($1) AS parent, to_regclass($2) AS child', [pgParent, pgChild]).then(result => result.rows[0]);
    const tasks = () => page.evaluate(() => window.dbark.invoke('tasks.list', {}).then(tasks => tasks
      .filter(task => task.kind === 'mysql.dataTransfer.crossApplyStructureBatch').map(task => task.structureSyncReceipt)));

    await preview(true);
    const sqlPath = info.outputPath('mixed-structure.sql');
    await stubCrossEngineSqlSave(info, sqlPath);
    await batch.getByRole('button', { name: structureText.exportBatchSql, exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText(scriptText.exportedSql('mixed-structure.sql'));
    const script = await readFile(sqlPath, 'utf8');
    expect(script.match(/CREATE TYPE /g)).toHaveLength(1);
    expect(script.indexOf('CREATE TYPE ')).toBeLessThan(script.indexOf(`CREATE TABLE ${pgChild}`));
    expect(script).toContain(`CREATE TABLE ${pgParent}`);
    expect(script).toContain(`CREATE TABLE ${pgChild}`);
    expect(script).toContain('"owner_id" IS NULL');
    expect(script).toContain(`REFERENCES ${pgParent} ("account_id")`);
    expect(script.indexOf(`CREATE TABLE ${pgParent}`)).toBeLessThan(script.indexOf(`ALTER TABLE ONLY ${pgExisting}`));
    expect(script.indexOf(`CREATE TABLE ${pgChild}`)).toBeLessThan(script.indexOf(`ALTER TABLE ${pgChild}`));
    expect(await relations()).toEqual({ parent: null, child: null });

    // 另一会话占用预览中的名称时，已有表和该名称都必须原样保留。
    await postgres.query(`CREATE TABLE ${pgParent}(occupied int PRIMARY KEY); INSERT INTO ${pgParent} VALUES (17)`);
    await confirm.click();
    await expect(receipt.getByRole('status')).toHaveText(receiptText['not-sent']);
    expect((await postgres.query(`SELECT * FROM ${pgParent}`)).rows).toEqual([{ occupied: 17 }]);
    expect((await postgres.query(`SELECT * FROM ${pgExisting}`)).rows).toEqual([{ id: 1, parent_id: 9 }]);
    expect((await relations()).child).toBeNull();
    await postgres.query(`DROP TABLE ${pgParent}`);
    await preview();
    await confirm.click();
    await expect(receipt.getByRole('status')).toHaveText(receiptText['rolled-back']);
    await expect(receipt.getByRole('alert')).toContainText('目标表存在找不到父记录的外键值');
    expect(await relations()).toEqual({ parent: null, child: null });
    expect((await postgres.query("SELECT count(*) FROM pg_type WHERE typnamespace='rebuild_scope'::regnamespace AND typtype='e'")).rows)
      .toEqual([{ count: '0' }]);
    expect((await postgres.query(`SELECT * FROM ${pgExisting}`)).rows).toEqual([{ id: 1, parent_id: 9 }]);
    await expect.poll(async () => (await tasks()).find(item => item?.outcome === 'rolled-back')?.tables.map(table => [table.table, !!table.create, table.stage]))
      .toEqual([[pgExisting, false, 'rolled-back'], [pgChild, true, 'rolled-back'], [pgParent, true, 'rolled-back']]);

    await postgres.query(`UPDATE ${pgExisting} SET parent_id=NULL WHERE id=1`);
    await preview();
    await confirm.click();
    await expect(receipt.getByRole('status')).toHaveText(structureText.batchVerified(3));
    expect((await postgres.query(`SELECT * FROM ${pgExisting}`)).rows).toEqual([{ id: 1, parent_id: null, extra: 11 }]);
    expect((await postgres.query(`SELECT * FROM ${pgParent}`)).rows).toEqual([]);
    expect((await postgres.query(`SELECT * FROM ${pgChild}`)).rows).toEqual([]);
    await expect(postgres.query(`INSERT INTO ${pgChild}(id,owner_id) VALUES (2,9)`)).rejects.toMatchObject({ code: '23503' });
    await expect(postgres.query(`INSERT INTO ${pgExisting}(id,parent_id) VALUES (2,9)`)).rejects.toMatchObject({ code: '23503', constraint: existingFk });
    await postgres.query(`INSERT INTO ${pgParent}(account_id) VALUES (9); INSERT INTO ${pgChild}(id,owner_id) VALUES (2,9)`);
    expect((await postgres.query(`SELECT state::text, enum_range(state)::text[] AS labels FROM ${pgParent}`)).rows)
      .toEqual([{ state: '😀', labels: ['待办', '😀', ''] }]);
    await expect(postgres.query(`INSERT INTO ${pgChild}(id,owner_id) VALUES (-1,9)`)).rejects.toMatchObject({ code: '23514' });
    await expect.poll(async () => (await tasks()).find(item => item?.outcome === 'verified')?.tables.map(table => [table.table, !!table.create, table.stage]))
      .toEqual([[pgExisting, false, 'verified'], [pgChild, true, 'verified'], [pgParent, true, 'verified']]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

test('跨库同批补建 InnoDB 表及同步已有表，保留已发布表和逐表回执', async ({}, info) => {
  test.setTimeout(150000);
  const { page, name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name);
  const anchor = 'mixed_anchor', parent = 'mixed_created_parent', child = 'mixed_created_child', existing = 'mixed_existing';
  const parentKey = 'account DESC)';
  const pgName = (table: string) => `"public"."${table}"`;
  const existingFk = 'mixed_existing_parent';
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    await postgres.query(`CREATE TABLE mixed_source_anchor(anchor_id int PRIMARY KEY);
      CREATE TABLE mixed_source_parent(source_id int GENERATED BY DEFAULT AS IDENTITY (START WITH 41) PRIMARY KEY);
      CREATE TABLE mixed_source_child(id int PRIMARY KEY, source_ref int REFERENCES mixed_source_parent(source_id),
        anchor_id int REFERENCES mixed_source_anchor(anchor_id),
        CONSTRAINT valid_child CHECK (source_ref IS NULL OR id > 0));
      CREATE TABLE mixed_source_existing(id int PRIMARY KEY,parent_id int,extra int DEFAULT 11,
        CONSTRAINT ${existingFk} FOREIGN KEY(parent_id) REFERENCES mixed_source_parent(source_id));
      INSERT INTO mixed_source_anchor VALUES (8);
      INSERT INTO mixed_source_child(id,anchor_id) VALUES (99,8)`);
    await mysql.query(`CREATE TABLE ${anchor}(anchor_id INT PRIMARY KEY) ENGINE=InnoDB`);
    await mysql.query(`INSERT INTO ${anchor} VALUES (8)`);
    await mysql.query(`CREATE TABLE ${existing}(id INT PRIMARY KEY,parent_id INT) ENGINE=InnoDB`);
    await mysql.query(`INSERT INTO ${existing} VALUES (1,9)`);

    const dialog = await open(false);
    const sourcePicker = dialog.getByLabel(text.source + endpoint.table, { exact: true });
    const targetPicker = dialog.getByLabel(text.target + endpoint.table, { exact: true });
    const add = dialog.getByRole('button', { name: text.add, exact: true });
    for (const [source, target] of [['mixed_source_existing', existing], ['mixed_source_anchor', anchor]]) {
      await sourcePicker.selectOption(pgName(source));
      await targetPicker.selectOption(target);
      await add.click();
    }
    await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('create-structure');
    for (const [source, target, original, mapped] of [
      ['mixed_source_child', child, 'source_ref', 'owner_id'], ['mixed_source_parent', parent, 'source_id', parentKey],
    ]) {
      await sourcePicker.selectOption(pgName(source));
      await dialog.getByLabel(text.targetTableName, { exact: true }).fill(target);
      await add.click();
      await dialog.getByLabel(`${target} ${original} ${text.targetField}`, { exact: true }).fill(mapped);
    }
    const comparison = dialog.getByRole('region', { name: structureText.title, exact: true });
    const batch = comparison.getByRole('region', { name: structureText.batchSqlTitle, exact: true });
    const receipt = dialog.getByRole('region', { name: structureText.batchReceipt, exact: true });
    const openPair = (target: string) => comparison.getByRole('button', { name: `${structureText.selectTable} ${target}`, exact: true }).click();
    const openComparison = async () => {
      await dialog.getByRole('button', { name: structureText.compare, exact: true }).click();
      const comparisonError = dialog.locator('.error-box');
      await expect(comparison.or(comparisonError).first()).toBeVisible();
      await expect(await comparisonError.allTextContents()).toEqual([]);
      await expect(comparison).toBeVisible();
    };
    const chooseExisting = async () => {
      await comparison.getByText(structureText.syncFields, { exact: true }).click();
      await comparison.getByRole('checkbox', { name: 'extra', exact: true }).check();
      await comparison.getByRole('checkbox', { name: new RegExp(`^${existingFk}.*${structureText.addForeignKey}`) }).check();
    };
    const chooseCreate = async (target: string) => {
      await openPair(target);
      await comparison.getByText(structureText.createMissing, { exact: true }).click();
      await comparison.getByRole('checkbox', { name: structureText.createTable(target), exact: true }).check();
    };
    const previewBatch = () => comparison.getByRole('button', { name: structureText.previewBatchSql, exact: true }).click();
    const confirm = batch.getByRole('button', { name: structureText.applyBatch, exact: true });
    const ready = async (checkParent = false) => {
      await openComparison();
      await chooseExisting();
      await chooseCreate(child);
      if (checkParent) {
        await previewBatch();
        await batch.getByRole('textbox', { name: structureText.confirmBatchDatabase, exact: true }).fill(mysqlDb);
        await expect(confirm).toBeDisabled();
        await expect(batch).toContainText(structureText.missingParents([parent]));
        await bulkChooseMissingStructureParent(comparison, child, parent, existing);
      } else await chooseCreate(parent);
      await previewBatch();
      await batch.getByRole('textbox', { name: structureText.confirmBatchDatabase, exact: true }).fill(mysqlDb);
      await expect(confirm).toBeEnabled();
    };
    const tasks = () => page.evaluate(() => window.dbark.invoke('tasks.list', {}).then(tasks => tasks
      .filter(task => task.kind === 'mysql.dataTransfer.crossApplyStructureBatch').map(task => task.structureSyncReceipt)));
    const sqlTable = (table: string) => `\`${mysqlDb}\`.\`${table}\``;
    await ready(true);
    const sqlPath = info.outputPath('mixed-innodb.sql');
    await stubCrossEngineSqlSave(info, sqlPath);
    await batch.getByRole('button', { name: structureText.exportBatchSql, exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText(scriptText.exportedSql('mixed-innodb.sql'));
    const script = await readFile(sqlPath, 'utf8');
    expect(script).toContain('`owner_id` IS NULL');
    expect(script).toContain(`REFERENCES ${sqlTable(anchor)} (\`anchor_id\`)`);
    expect(script).toContain(`REFERENCES ${sqlTable(parent)} (\`${parentKey}\`)`);
    expect(script.indexOf(`CREATE TABLE ${sqlTable(parent)}`)).toBeLessThan(script.indexOf(`ALTER TABLE ${sqlTable(child)}`));
    expect(script.indexOf(`ALTER TABLE ${sqlTable(child)}`)).toBeLessThan(script.indexOf(`ALTER TABLE ${sqlTable(existing)}`));

    await mysql.query(`CREATE TABLE ${parent}(occupied INT PRIMARY KEY) ENGINE=InnoDB`);
    await mysql.query(`INSERT INTO ${parent} VALUES (17)`);
    await confirm.click();
    await expect(receipt.getByRole('status')).toHaveText(receiptText['not-sent']);
    expect((await mysql.query(`SELECT * FROM ${parent}`))[0]).toEqual([{ occupied: 17 }]);
    expect((await mysql.query(`SELECT * FROM ${existing}`))[0]).toEqual([{ id: 1, parent_id: 9 }]);
    await expect(mysql.query(`SELECT 1 FROM ${child}`)).rejects.toMatchObject({ code: 'ER_NO_SUCH_TABLE' });
    await mysql.query(`DROP TABLE ${parent}`);

    await ready();
    await confirm.click();
    // 等待中间表 DDL、原子重命名和已有表 DDL 都到达数据库终态，避免把观察超时解释为执行失败。
    await expect(receipt.getByRole('status')).toHaveText(receiptText.incomplete, { timeout: 30000 });
    await expect(receipt.getByRole('alert')).toContainText('目标表存在找不到父记录的外键值');
    expect((await mysql.query(`SELECT * FROM ${existing}`))[0]).toEqual([{ id: 1, parent_id: 9 }]);
    expect((await mysql.query(`SELECT * FROM ${parent}`))[0]).toEqual([]);
    expect((await mysql.query(`SELECT * FROM ${child}`))[0]).toEqual([]);
    expect((await mysql.query(`SELECT * FROM ${anchor}`))[0]).toEqual([{ anchor_id: 8 }]);
    await expect(mysql.query(`INSERT INTO ${child}(id,owner_id) VALUES (2,9)`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    await expect(mysql.query(`INSERT INTO ${child}(id,anchor_id) VALUES (2,10)`)).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    await mysql.query(`INSERT INTO ${parent} () VALUES ()`);
    expect((await mysql.query(`SELECT * FROM ${parent}`))[0]).toEqual([{ [parentKey]: 41 }]);
    await expect(mysql.query(`INSERT INTO ${child}(id,owner_id) VALUES (-1,41)`))
      .rejects.toMatchObject({ errno: process.env.DBARK_TRANSFER_TARGET_DIALECT === 'mysql' ? 3819 : 4025 });
    await mysql.query(`UPDATE ${existing} SET parent_id=41 WHERE id=1`);
    await expect.poll(async () => (await tasks()).find(item => item?.outcome === 'incomplete')?.tables.map(table => [table.table, !!table.create, table.stage]))
      .toEqual([[existing, false, 'rejected'], [child, true, 'verified'], [parent, true, 'verified']]);
    expect((await mysql.query('SHOW TABLES LIKE ?', ['\\_tabrelio\\_stage\\_%']))[0]).toEqual([]);

    await dialog.getByRole('button', { name: structureText.compareAfterSync, exact: true }).click();
    const afterPublication: CrossEngineStructureReport = JSON.parse(await saveCrossEngineReportFile(dialog,
      comparison.getByRole('button', { name: structureReportText.save, exact: true }), info, '部分发布后重比', structureReportText, 4));
    expect(afterPublication.tables.map(table => [table.target, !!table.creation])).toEqual(
      [existing, anchor, child, parent].map(table => [table, false]));
    await expect(receipt.getByRole('status')).toHaveText(receiptText.incomplete);
    await openPair(existing);
    await chooseExisting();
    await comparison.getByRole('button', { name: structureText.previewSync, exact: true }).click();
    await comparison.getByRole('textbox', { name: structureText.confirmTarget, exact: true }).fill(`${mysqlDb}.${existing}`);
    await comparison.getByRole('button', { name: structureText.applySync, exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText(structureText.added(1));
    expect((await mysql.query(`SELECT * FROM ${existing}`))[0]).toEqual([{ id: 1, parent_id: 41, extra: 11 }]);
    // 该别名故意超出其它用例的全局外键目录核对范围，成功后清理本例对象，避免污染下一个用例。
    await mysql.query(`DROP TABLE ${existing}, ${child}`);
    await mysql.query(`DROP TABLE ${parent}, ${anchor}`);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

async function saveCrossEngineReport(dialog: Locator, action: Locator, info: TestInfo, name: string, cancelFirst = false) {
  const report: CrossEngineCompareReport = JSON.parse(await saveCrossEngineReportFile(dialog, action, info, name, reportText, 1, cancelFirst));
  expect(report.format).toBe(crossEngineCompareReportFormat);
  expect(report.tables).toHaveLength(1);
  return report;
}

/** 仅替代本例的系统路径选择，报告仍经预加载和主进程生成及写入。 */
async function saveCrossEngineReportFile(dialog: Locator, action: Locator, info: TestInfo, name: string,
  labels: { save: string; defaultName: string; saved: (count: number) => string }, tableCount: number, cancelFirst = false) {
  const filePath = info.outputPath(name + '.json');
  await mkdir(info.outputDir, { recursive: true });
  await ownedDesktopResources(info).application.evaluate(({ dialog, BrowserWindow }, input) => {
    const original = dialog.showSaveDialog;
    let cancel = input.cancelFirst;
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.SaveDialogOptions;
      if (!(args[0] instanceof BrowserWindow) || options.title !== input.title || options.defaultPath !== input.defaultName ||
          !options.filters?.some(filter => filter.extensions.includes('json'))) throw Error('非本例跨库报告保存对话框');
      if (cancel) { cancel = false; return { canceled: true, filePath: '' }; }
      dialog.showSaveDialog = original;
      return { canceled: false, filePath: input.filePath };
    }) as typeof original;
  }, { filePath, title: labels.save, defaultName: labels.defaultName, cancelFirst });
  if (cancelFirst) {
    await action.click();
    await expect(action).toBeEnabled();
    await expect(access(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
  }
  await action.click();
  await expect(action).toBeEnabled();
  await expect(dialog.getByText(labels.saved(tableCount), { exact: true })).toBeVisible();
  return readFile(filePath, 'utf8');
}

async function addCrossEngineFilterGroup(heading: Locator, scope: [string, string], alternatives: [string, string, string]) {
  await heading.click();
  const editor = heading.locator('..');
  const form = editor.locator('form.filter-rule-form');
  for (const [column, value] of [scope, [alternatives[0], alternatives[1]], [alternatives[0], alternatives[2]]]) {
    await form.getByLabel(zh.table.text009).selectOption(column);
    await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await form.getByLabel(zh.table.text011).fill(value);
    await form.locator('button[type="submit"]').click();
  }
  await editor.getByRole('button', { name: filterGroups.open, exact: true }).click();
  const group = editor.getByRole('region', { name: filterGroups.title, exact: true });
  await group.getByRole('button', { name: filterGroups.addGroup(), exact: true }).click();
  for (const index of [2, 3]) await group.getByLabel(filterGroups.destination(index), { exact: true }).selectOption({ label: filterGroups.group('1') });
  await group.getByRole('button', { name: filterGroups.apply, exact: true }).click();
  await expect(editor.getByLabel(filterGroups.structure, { exact: true })).toContainText('条件1 且 (条件2 或 条件3)');
}

for (const reverse of [false, true]) {
  test(`独立跨库数据比较按反向单表结果继续传输到 ${reverse ? 'InnoDB' : 'PostgreSQL'}`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), primary = reverse ? 'handoff_network' : 'handoff_postgres', omitted = primary + '_extra';
    const pgName = (table: string) => `"public"."${table}"`;
    const originalSource = reverse ? (table: string) => table : pgName;
    const originalTarget = reverse ? pgName : (table: string) => table;
    const postgresFields = ['pg_code', 'pg_note', 'pg_scope'];
    const mysqlFields = ['net_code', 'net_memo', 'net_scope'];
    const beforeSourceFields = reverse ? mysqlFields : postgresFields;
    const beforeTargetFields = reverse ? postgresFields : mysqlFields;
    let networkTarget: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect();
      const mysql = networkTarget = await network(mysqlDb);
      for (const table of [primary, omitted]) {
        await postgres.query(`CREATE TABLE ${pgName(table)} (pg_code int PRIMARY KEY, pg_note varchar(32), pg_scope int)`);
        await mysql.query(`CREATE TABLE ${table} (net_code int PRIMARY KEY, net_memo varchar(48), net_scope int) ENGINE=InnoDB`);
      }
      await postgres.query(`INSERT INTO ${pgName(primary)} VALUES (1,'PG已选',1),(2,'PG范围外',0)`);
      await mysql.query(`INSERT INTO ${primary} VALUES (3,'网络库已选',1),(4,'网络库范围外',0)`);
      const comparison = await open(reverse, 'data');
      for (const table of [primary, omitted]) {
        await comparison.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(originalSource(table));
        await comparison.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(originalTarget(table));
        await comparison.getByRole('button', { name: text.add, exact: true }).click();
        for (const [index, field] of beforeSourceFields.entries()) {
          await comparison.getByLabel(`${originalTarget(table)} ${field} ${text.targetField}`, { exact: true }).selectOption(beforeTargetFields[index]);
        }
      }
      const primaryPair = comparison.locator('details').filter({ has: page.getByLabel(
        `${originalTarget(primary)} ${beforeSourceFields[0]} ${text.targetField}`, { exact: true }) }).first();
      await primaryPair.getByText(text.compareKey, { exact: true }).click();
      await primaryPair.getByRole('checkbox', { name: `${beforeSourceFields[0]} → ${beforeTargetFields[0]}`, exact: true }).check();
      for (const [label, field] of [[text.filter, beforeSourceFields[2]], [text.compareTargetFilter, beforeTargetFields[2]]]) {
        const heading = primaryPair.getByText(label, { exact: true });
        await heading.click();
        const form = heading.locator('..').locator('form.filter-rule-form');
        await form.getByLabel(zh.table.text009).selectOption(field);
        await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
        await form.getByLabel(zh.table.text011).fill('1');
        await form.locator('button[type="submit"]').click();
      }
      const result = comparison.getByRole('region', { name: text.comparisonTitle, exact: true });
      const structures = comparison.getByRole('region', { name: structureText.title, exact: true });
      const details = comparison.getByRole('region', { name: text.differenceDetails, exact: true });
      const closeStructures = structures.getByRole('button', { name: structureText.close, exact: true });
      if (reverse) {
        await comparison.getByRole('button', { name: text.compareData, exact: true }).click();
        await expect(result.getByRole('rowheader')).toHaveCount(2);
        await result.getByRole('rowheader').filter({ hasText: primary }).filter({ hasNotText: omitted }).locator('..')
          .getByRole('button', { name: text.openDifferences, exact: true }).click();
        await details.getByRole('button', { name: text.compareStructureForTable, exact: true }).click();
        await expect(structures.getByText(`${originalSource(primary)} → ${originalTarget(primary)}`, { exact: true })).toBeVisible();
        await expect(structures).not.toContainText(omitted);
        await closeStructures.click();
        await expect(result.getByRole('rowheader')).toHaveCount(2);
      }
      await comparison.getByRole('button', { name: `${text.compareSingleTable} ${originalTarget(primary)}`, exact: true }).click();
      await result.getByRole('button', { name: text.reverseCompare, exact: true }).click();
      await expect(result.getByRole('rowheader')).toContainText(`${originalTarget(primary)} → ${originalSource(primary)}`);
      await result.getByRole('button', { name: text.openDifferences, exact: true }).click();
      const selectedDifference = details.getByRole('checkbox', { name: text.compareSyncRow(1), exact: true });
      await selectedDifference.check();
      await result.getByRole('button', { name: text.compareStructureFromData, exact: true }).click();
      await expect(structures.getByText(`${originalTarget(primary)} → ${originalSource(primary)}`, { exact: true })).toBeVisible();
      await expect(structures).not.toContainText(omitted);
      const mapped = structures.getByRole('table', { name: structureText.columnDifferences, exact: true }).getByRole('row')
        .filter({ hasText: beforeTargetFields[1] });
      await expect(mapped).toHaveCount(1);
      await expect(mapped).toContainText(beforeSourceFields[1]);
      await expect(mapped).toContainText(/(?:varchar|character varying)\(32\)/i);
      await expect(mapped).toContainText(/(?:varchar|character varying)\(48\)/i);
      await expect(selectedDifference).toBeChecked();
      await closeStructures.click();
      await expect(selectedDifference).toBeChecked();
      const advance = result.getByRole('button', { name: text.continueComparisonResultTransfer, exact: true });

      const writeToTransferTarget = (sql: string) => reverse ? mysql.query(sql) : postgres.query(sql);
      const moved = primary + '_moved';
      await writeToTransferTarget(`ALTER TABLE ${originalSource(primary)} RENAME TO ${moved}`);
      await advance.click();
      await expect(comparison.getByRole('alert')).toBeVisible();
      await expect(result).toBeVisible();
      await writeToTransferTarget(`ALTER TABLE ${originalSource(moved)} RENAME TO ${primary}`);
      await advance.click();

      const transfer = page.getByRole('dialog', { name: reverse ? postgresMysqlTransferTitle : mysqlPostgresTransferTitle, exact: true });
      await expect(transfer.getByText(text.comparisonTransferDraft(1, 0, 0), { exact: true })).toBeVisible();
      await expect(transfer.getByLabel(`${originalSource(primary)} ${text.targetMode}`, { exact: true })).toHaveValue('append');
      await expect(transfer.getByLabel(`${originalSource(primary)} ${beforeTargetFields[1]} ${text.targetField}`, { exact: true }))
        .toHaveValue(beforeSourceFields[1]);
      await expect(transfer.getByRole('button', { name: `${text.remove} ${originalSource(omitted)}`, exact: true })).toHaveCount(0);
      await transfer.getByRole('button', { name: text.preview, exact: true }).click();
      await transfer.getByRole('button', { name: text.apply, exact: true }).click();
      await expect(transfer.getByRole('status').filter({ hasText: text.committed })).toBeVisible();
      const rows = reverse ? (await mysql.query(`SELECT net_code AS id, net_memo AS label FROM ${primary} ORDER BY net_code`))[0]
        : (await postgres.query(`SELECT pg_code AS id, pg_note AS label FROM ${pgName(primary)} ORDER BY pg_code`)).rows;
      expect(rows).toEqual(reverse ? [{ id: 1, label: 'PG已选' }, { id: 3, label: '网络库已选' }, { id: 4, label: '网络库范围外' }]
        : [{ id: 1, label: 'PG已选' }, { id: 2, label: 'PG范围外' }, { id: 3, label: '网络库已选' }]);

      await transfer.getByRole('button', { name: text.compareTransferred, exact: true }).click();
      const recheck = transfer.getByRole('region', { name: text.comparisonTitle, exact: true });
      const report = await saveCrossEngineReport(transfer, recheck.getByRole('button', { name: reportText.save, exact: true }), info, '传输草稿核对');
      expect(report.tables[0]).toMatchObject({ source: originalTarget(primary), target: originalSource(primary), equal: 1, sourceOnly: 0, targetOnly: 1,
        keyColumns: [{ source: beforeTargetFields[0], target: beforeSourceFields[0] }],
        filter: { rules: [{ column: beforeTargetFields[2], value: '1' }] }, targetFilter: { rules: [{ column: beforeSourceFields[2], value: '1' }] } });
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), networkTarget?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`独立跨库数据比较保存分组并反向同步 ${reverse ? 'InnoDB' : 'PostgreSQL'}`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'standalone_pg_target' : 'standalone_net_target', extra = table + '_extra';
    const pgName = (name: string) => `"public"."${name}"`;
    const sourceName = reverse ? (name: string) => name : pgName;
    const targetName = reverse ? pgName : (name: string) => name;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      for (const pair of [table, extra]) {
        await postgres.query(`CREATE TABLE ${pgName(pair)} (code int, line int, note varchar(32), pg_scope int, pg_area int, PRIMARY KEY (code,line))`);
        await mysql.query(`CREATE TABLE ${pair} (reference_code INT, line INT, memo VARCHAR(32), net_scope INT, net_area INT,
          PRIMARY KEY (reference_code,line)) ENGINE=InnoDB`);
      }
      await postgres.query(`INSERT INTO ${pgName(table)} VALUES (1,2,'PG一',1,11),(2,2,'PG二',1,12),(3,2,'PG停用',0,11),(4,2,'PG其他区',1,13)`);
      await mysql.query(`INSERT INTO ${table} VALUES (1,2,'网络库一',2,21),(2,2,'网络库二',2,22),(3,2,'网络库停用',0,21),(4,2,'网络库其他区',2,23)`);
      const dialog = await open(reverse, 'data'), target = targetName(table);
      await expect(dialog.getByRole('button', { name: text.compareData, exact: true })).toBeDisabled();
      await expect(dialog.getByLabel(text.targetMode, { exact: true })).toHaveCount(0);
      for (const pair of [table, extra]) {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(sourceName(pair));
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName(pair));
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        for (const [pgField, networkField] of [['code', 'reference_code'], ['note', 'memo']])
          await dialog.getByLabel(`${targetName(pair)} ${reverse ? networkField : pgField} ${text.targetField}`, { exact: true })
            .selectOption(reverse ? pgField : networkField);
      }
      const main = dialog.locator('details').filter({ has: page.getByLabel(`${target} line ${text.targetField}`, { exact: true }) }).first();
      await main.getByText(text.compareKey, { exact: true }).click();
      await main.getByRole('checkbox', { name: reverse ? 'reference_code → code' : 'code → reference_code', exact: true }).check();
      await main.getByRole('checkbox', { name: 'line → line', exact: true }).check();
      for (const [label, pgSide] of [[text.filter, !reverse], [text.compareTargetFilter, reverse]] as const) {
        await addCrossEngineFilterGroup(main.getByText(label, { exact: true }), pgSide ? ['pg_scope', '1'] : ['net_scope', '2'],
          pgSide ? ['pg_area', '11', '12'] : ['net_area', '21', '22']);
      }
      await dialog.getByText(text.compareTableScope(2, 2), { exact: true }).click();
      await dialog.getByRole('checkbox', { name: `${sourceName(extra)} → ${targetName(extra)}`, exact: true }).uncheck();
      const preset = '独立库存核对';
      await dialog.getByText(compareProfiles.title, { exact: true }).click();
      await dialog.getByLabel(compareProfiles.name, { exact: true }).fill(preset);
      await dialog.getByRole('button', { name: compareProfiles.add, exact: true }).click();
      await expect(dialog.getByText(compareProfiles.saved, { exact: true })).toBeVisible();
      await dialog.locator('footer').getByRole('button', { name: text.close, exact: true }).click();
      await expect(dialog).toHaveCount(0);

      // 排除的表在保存后已不存在，载入只复核方案实际选中的配对。
      await mysql.query(`DROP TABLE ${extra}`);
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: crossEngineDataCompareMenu, exact: true })).click();
      await dialog.getByText(compareProfiles.title, { exact: true }).click();
      await dialog.getByLabel(compareProfiles.select, { exact: true }).selectOption(preset);
      await dialog.getByRole('button', { name: compareProfiles.apply, exact: true }).click();
      await expect(dialog.getByText(compareProfiles.applied, { exact: true })).toBeVisible();
      await expect(dialog.getByLabel(structureText.direction, { exact: true })).toHaveValue(reverse ? 'reverse' : 'forward');
      await expect(dialog.getByLabel(`${target} ${reverse ? 'memo' : 'note'} ${text.targetField}`, { exact: true }))
        .toHaveValue(reverse ? 'note' : 'memo');
      await expect(dialog.getByRole('button', { name: text.remove + ' ' + targetName(extra), exact: true })).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: text.preview, exact: true })).toHaveCount(0);
      const result = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await dialog.getByRole('button', { name: text.compareData, exact: true }).click();
      const counts = result.getByRole('row').nth(1).getByRole('cell');
      await expect(counts).toHaveText(['0', '0', '0', '2', text.openDifferences]);
      await result.getByRole('button', { name: text.reverseCompare, exact: true }).click();
      await expect(result.getByRole('rowheader')).toContainText(`${targetName(table)} → ${sourceName(table)}`);
      await expect(counts).toHaveText(['0', '0', '0', '2', text.openDifferences]);
      const report = await saveCrossEngineReport(dialog, result.getByRole('button', { name: reportText.save, exact: true }), info, '反向分组');
      const group = { mode: 'all', children: [0, { mode: 'any', children: [1, 2] }] };
      expect(report.tables[0]).toMatchObject({ filter: { group }, targetFilter: { group } });
      expect(report.tables[0].filter?.rules.map(rule => rule.column)).toEqual(reverse ? ['pg_scope', 'pg_area', 'pg_area'] : ['net_scope', 'net_area', 'net_area']);
      await result.getByRole('button', { name: text.openDifferences, exact: true }).click();
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      await details.getByLabel(text.differenceSide, { exact: true }).selectOption('changed');
      const choices = details.getByRole('table', { name: text.differenceRows, exact: true }).getByRole('checkbox');
      await expect(choices).toHaveCount(2);
      for (const choice of await choices.all()) await choice.check();
      await result.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
      await dialog.getByRole('button', { name: text.compareSyncApply, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.written(2));
      const rows = reverse ? (await mysql.query(`SELECT memo AS observed FROM ${table} ORDER BY reference_code`))[0] :
        (await postgres.query(`SELECT note AS observed FROM ${pgName(table)} ORDER BY code`)).rows;
      expect(rows).toEqual((reverse ? ['PG一', 'PG二', '网络库停用', '网络库其他区'] :
        ['网络库一', '网络库二', 'PG停用', 'PG其他区']).map(observed => ({ observed })));
      await dialog.getByRole('button', { name: text.compareRemaining, exact: true }).click();
      await expect(result.getByRole('status')).toHaveText(text.comparisonEqual);
      await expect(counts).toHaveText(['2', '0', '0', '0']);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库分组筛选替换 ${reverse ? 'PostgreSQL' : 'InnoDB'} 保留范围外记录`, async ({}, info) => {
    test.setTimeout(100000);
    const { name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), suffix = reverse ? 'pg' : 'net';
    const input = 'group_replace_source_' + suffix, output = 'group_replace_target_' + suffix;
    const source = reverse ? input : `"public"."${input}"`, target = reverse ? `"public"."${output}"` : output;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      const sourceQuery = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetQuery = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const columns = '(id INT PRIMARY KEY, enabled INT, region INT, memo VARCHAR(32))';
      await sourceQuery(`CREATE TABLE ${source} ${columns}${reverse ? ' ENGINE=InnoDB' : ''}`);
      await targetQuery(`CREATE TABLE ${target} ${columns}${reverse ? '' : ' ENGINE=InnoDB'}`);
      await sourceQuery(`INSERT INTO ${source} VALUES (11,1,1,'新增一'),(12,1,2,'新增二'),(13,0,1,'跳过停用'),(14,1,3,'跳过其它区')`);
      await targetQuery(`INSERT INTO ${target} VALUES (1,1,1,'替换一'),(2,1,2,'替换二'),(3,0,1,'保留停用'),(4,1,3,'保留其它区')`);
      const dialog = await open(reverse);
      await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('replace');
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(replacement.targetScope, { exact: true }).selectOption('filtered');
      for (const label of [text.filter, replacement.targetFilter])
        await addCrossEngineFilterGroup(dialog.getByText(label, { exact: true }), ['enabled', '1'], ['region', '1', '2']);
      await dialog.getByRole('button', { name: text.previewTransfer, exact: true }).click();
      const preview = dialog.getByRole('region', { name: text.previewTransfer, exact: true });
      await expect(preview.getByRole('row').nth(1).getByRole('cell').last()).toHaveText('2');
      await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(reverse ? name : mysqlDb);
      await dialog.getByRole('button', { name: text.applyReplace, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.replacementRows(2, 2));
      const select = `SELECT id,memo FROM ${target} ORDER BY id`;
      const rows = reverse ? (await postgres.query(select)).rows : (await mysql.query(select))[0];
      expect(rows).toEqual([{ id: 3, memo: '保留停用' }, { id: 4, memo: '保留其它区' }, { id: 11, memo: '新增一' }, { id: 12, memo: '新增二' }]);
      await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
      const result = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await expect(result.getByRole('row').nth(1).getByRole('cell')).toHaveText(['2', '0', '0']);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库核对采用完整索引并拒绝不完整同步键 ${reverse ? 'PostgreSQL' : 'InnoDB'}`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), prefix = reverse ? 'native_pg_' : 'native_net_';
    const [alpha, beta, gamma] = ['chosen', 'primary', 'incomplete'].map(suffix => prefix + suffix);
    const pgName = (table: string) => `"public"."${table}"`;
    const sourceName = reverse ? (table: string) => table : pgName;
    const targetName = reverse ? pgName : (table: string) => table;
    const pgPrimary = (table: string) => table + '_pkey';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      for (const table of [alpha, beta, gamma]) {
        const fullKeys = (key: string) => table === gamma ? '' : `, PRIMARY KEY (tenant, ${key}), CONSTRAINT ${table}_external UNIQUE (external)`;
        await postgres.query(`CREATE TABLE ${pgName(table)} (reference_code varchar(32) NOT NULL, tenant int NOT NULL, external int NOT NULL,
          note varchar(32)${fullKeys('reference_code')})`);
        await mysql.query(`CREATE TABLE ${table} (ref VARCHAR(32) NOT NULL, tenant INT NOT NULL, external INT NOT NULL,
          note VARCHAR(32)${fullKeys('ref')}) ENGINE=InnoDB`);
        await postgres.query(`INSERT INTO ${pgName(table)} VALUES ('A01-ref',1,10,'PG值')`);
        await mysql.query(`INSERT INTO ${table} VALUES ('A01-ref',1,10,'网络库值')`);
      }
      await postgres.query(`CREATE UNIQUE INDEX ${gamma}_partial ON ${pgName(gamma)} (reference_code) WHERE tenant=1`);
      await mysql.query(`CREATE UNIQUE INDEX ${gamma}_prefix ON ${gamma}(ref(3))`);
      const dialog = await open(reverse, 'data');
      const mappingLabel = (table: string) => `${targetName(table)} ${reverse ? 'ref' : 'reference_code'} ${text.targetField}`;
      const pair = (table: string) => dialog.locator('details').filter({ has: page.getByLabel(mappingLabel(table), { exact: true }) }).first();
      const keyControl = (table: string) => pair(table).getByLabel(`${targetName(table)} ${text.compareTargetKey}`, { exact: true });
      for (const table of [alpha, beta, gamma]) {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(sourceName(table));
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(targetName(table));
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        await pair(table).getByText(text.compareKey, { exact: true }).click();
        const primaryOption = keyControl(table).locator(`option[value="${reverse ? pgPrimary(table) : 'PRIMARY'}"]`);
        if (table === gamma) await expect(keyControl(table)).toHaveCount(0);
        else await expect(primaryOption).toHaveJSProperty('disabled', true);
        await dialog.getByLabel(mappingLabel(table), { exact: true }).selectOption(reverse ? 'reference_code' : 'ref');
        if (table !== gamma) await expect(primaryOption).toHaveJSProperty('disabled', false);
      }
      await keyControl(alpha).selectOption(`${alpha}_external`);
      await pair(gamma).getByRole('checkbox', { name: reverse ? 'ref → reference_code' : 'reference_code → ref', exact: true }).check();
      await dialog.getByText(text.compareTableScope(3, 3), { exact: true }).click();
      const betaChoice = dialog.getByRole('checkbox', { name: `${sourceName(beta)} → ${targetName(beta)}`, exact: true });
      await betaChoice.uncheck();
      const fill = dialog.getByRole('button', { name: text.compareUsePrimaryKeys, exact: true });
      await expect(fill).toBeDisabled();
      await betaChoice.check();
      await fill.click();
      await expect(dialog.getByText(text.comparePrimaryKeysReady(1), { exact: true })).toBeVisible();
      await expect(keyControl(alpha)).toHaveValue(`${alpha}_external`);
      await expect(keyControl(beta)).toHaveValue(reverse ? pgPrimary(beta) : 'PRIMARY');
      const keyOrder = ['tenant', reverse ? 'reference_code' : 'ref'];
      await expect(pair(beta).getByText(text.selectedCompareKey(keyOrder), { exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: text.compareData, exact: true }).click();
      const result = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const resultRow = (table: string) => result.getByRole('row').filter({ hasText: `${sourceName(table)} → ${targetName(table)}` });
      await expect(resultRow(gamma)).toContainText(text.compareSyncUnavailable['target-key']);
      await expect(resultRow(gamma).getByRole('cell')).toHaveText(['0', '0', '0', '1', text.openDifferences]);
      await resultRow(gamma).getByRole('button', { name: text.openDifferences, exact: true }).click();
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      await details.getByLabel(text.differenceSide, { exact: true }).selectOption('changed');
      const differenceRows = details.getByRole('table', { name: text.differenceRows, exact: true });
      await expect(differenceRows.getByRole('row')).toHaveCount(2);
      await expect(differenceRows.getByRole('checkbox')).toHaveCount(0);
      await resultRow(beta).getByRole('button', { name: text.openDifferences, exact: true }).click();
      await details.getByLabel(text.differenceSide, { exact: true }).selectOption('changed');
      await differenceRows.getByRole('checkbox').check();
      await result.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
      await dialog.getByRole('button', { name: text.compareSyncApply, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.written(1));
      const read = async (table: string) => reverse ? (await postgres.query(`SELECT note FROM ${pgName(table)}`)).rows : (await mysql!.query(`SELECT note FROM ${table}`))[0];
      expect(await read(beta)).toEqual([{ note: reverse ? '网络库值' : 'PG值' }]);
      expect(await read(gamma)).toEqual([{ note: reverse ? 'PG值' : '网络库值' }]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

test('按表选择跨库核对范围，保留传输清单并沿用范围换向和导出', async ({}, info) => {
  test.setTimeout(120000);
  const { page, name, mysqlDb, pg, network, open } = fixture(info);
  const postgres = pg(name), tables = ['scope_alpha', 'scope_beta', 'scope_gamma'];
  const source = (table: string) => `"public"."${table}"`;
  let mysql: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await postgres.connect(); mysql = await network(mysqlDb);
    for (const [index, table] of tables.entries()) {
      await postgres.query(`CREATE TABLE ${source(table)} (id int PRIMARY KEY, note varchar(32), in_scope int)`);
      await postgres.query(`INSERT INTO ${source(table)} VALUES (1, '${index + 1}', 1), (2, '范围外来源', 0)`);
      await mysql.query(`CREATE TABLE ${table} (id INT PRIMARY KEY, memo VARCHAR(32), in_scope INT) ENGINE=InnoDB`);
      await mysql.query(`INSERT INTO ${table} VALUES (1, '目标原值', 1), (2, '范围外目标', 0)`);
    }
    const dialog = await open();
    for (const table of tables) {
      await dialog.getByLabel(text.targetMode, { exact: true }).selectOption(table === tables[2] ? 'replace' : 'append');
      await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption(source(table));
      await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${table} note ${text.targetField}`, { exact: true }).selectOption('memo');
    }
    await dialog.getByLabel(replacement.targetScope, { exact: true }).selectOption('filtered');
    const check = dialog.getByRole('button', { name: text.compareTarget, exact: true });
    await check.click();
    await expect(dialog.getByRole('alert')).toContainText(text.enableTargetFilter);
    // 配对后移除未选表，验证本次请求连它的目录也不会读取。
    await mysql.query(`DROP TABLE ${tables[2]}`);
    const pairLabel = (table: string) => `${source(table)} → ${table}`;
    const alpha = dialog.locator('details').filter({ has: page.getByLabel(`${tables[0]} note ${text.targetField}`, { exact: true }) }).first();
    for (const label of [text.filter, text.compareTargetFilter]) {
      const heading = alpha.getByText(label, { exact: true });
      await heading.click();
      const form = heading.locator('..').locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('in_scope');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill('1');
      await form.locator('button[type="submit"]').click();
    }
    await alpha.getByText(text.compareKey, { exact: true }).click();
    await alpha.getByRole('checkbox', { name: 'id → id', exact: true }).check();
    await dialog.getByText(text.compareTableScope(3, 3), { exact: true }).click();
    const scope = dialog.getByRole('group', { name: text.compareTableScopeLabel, exact: true });
    await scope.getByRole('button', { name: text.compareTableClear, exact: true }).click();
    await expect(check).toBeDisabled();
    const result = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
    await dialog.getByRole('button', { name: text.compareSingleTable + ' ' + tables[1], exact: true }).click();
    await expect(result.getByRole('rowheader')).toHaveText([pairLabel(tables[1])]);
    await expect(check).toBeDisabled();
    await scope.getByRole('button', { name: text.compareTableSelectAll, exact: true }).click();
    await scope.getByRole('checkbox', { name: pairLabel(tables[2]), exact: true }).uncheck();
    await check.click();
    await expect(result.getByRole('rowheader')).toHaveCount(2);
    const first = result.getByRole('row').filter({ hasText: pairLabel(tables[0]) });
    await expect(first.getByRole('cell')).toHaveText(['0', '0', '0', '1', text.openDifferences]);
    await result.getByRole('button', { name: text.reverseCompare, exact: true }).click();
    await expect(result.getByRole('rowheader').first()).toContainText(`${tables[0]} → ${source(tables[0])}`);
    const report: CrossEngineCompareReport = JSON.parse(await saveCrossEngineReportFile(dialog,
      result.getByRole('button', { name: reportText.save, exact: true }), info, '所选表反向核对', reportText, 2));
    expect(report.tables.map(table => [table.source, table.target])).toEqual(tables.slice(0, 2).map(table => [table, source(table)]));
    expect(report.tables[0]).toMatchObject({ changed: 1, sourceOnly: 0, targetOnly: 0, keyColumns: [expect.objectContaining({ source: 'id' })] });
    expect((await mysql.query(`SELECT memo FROM ${tables[0]} ORDER BY id`))[0]).toEqual([{ memo: '目标原值' }, { memo: '范围外目标' }]);
    await expect(dialog.getByRole('button', { name: text.remove + ' ' + tables[2], exact: true })).toBeVisible();
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
  await confirmOwnedDesktopExit(info);
});

for (const reverse of [false, true]) {
  test(`反向核对后只同步到${reverse ? ' InnoDB' : ' PostgreSQL'}，保留双端筛选和异名复合键`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'recompare_mysql_first' : 'recompare_postgres_first', qualified = `"public"."${table}"`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified} (account text, pid bigint, note text, pg_scope text, PRIMARY KEY (account, pid))`);
      await mysql.query(`CREATE TABLE ${table} (customer VARCHAR(24), mid BIGINT, memo VARCHAR(60), my_scope VARCHAR(24),
        PRIMARY KEY (customer, mid)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
      await postgres.query(`INSERT INTO ${qualified} VALUES
        ('A',9007199254740993,'PG原值','PG范围'),('P',2,'PG独有','PG范围'),('O',3,'PG忽略','忽略')`);
      await mysql.query(`INSERT INTO ${table} VALUES ('A',9007199254740993,'MySQL原值','MY范围'),
        ('M',2,'MySQL独有','MY范围'),('N',5,'MySQL另一条','MY范围'),('O',4,'MySQL忽略','忽略')`);
      const dialog = await open(reverse), target = reverse ? qualified : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : qualified);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const mapping = [['account', 'customer'], ['pid', 'mid'], ['note', 'memo']];
      for (const [pgField, myField] of mapping) {
        await dialog.getByLabel(`${target} ${reverse ? myField : pgField} ${text.targetField}`, { exact: true }).selectOption(reverse ? pgField : myField);
      }
      await dialog.getByText(text.compareKey, { exact: true }).click();
      for (const [pgField, myField] of mapping.slice(0, 2)) {
        await dialog.getByRole('checkbox', { name: reverse ? `${myField} → ${pgField}` : `${pgField} → ${myField}`, exact: true }).check();
      }
      for (const [label, pgSide] of [[text.filter, !reverse], [text.compareTargetFilter, reverse]] as const) {
        const heading = dialog.getByText(label, { exact: true });
        await heading.click();
        const form = heading.locator('..').locator('form.filter-rule-form');
        await form.getByLabel(zh.table.text009).selectOption(pgSide ? 'pg_scope' : 'my_scope');
        await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
        await form.getByLabel(zh.table.text011).fill(pgSide ? 'PG范围' : 'MY范围');
        await form.locator('button[type="submit"]').click();
      }

      const pgLabel = `隔离 PostgreSQL / ${name}`, mysqlLabel = `隔离 ${process.env.DBARK_TRANSFER_TARGET_DIALECT} / ${mysqlDb}`;
      const [oldSource, oldTarget] = reverse ? [mysqlLabel, pgLabel] : [pgLabel, mysqlLabel];
      const result = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const visibleValues = details.getByRole('table', { name: text.differenceRows }).locator('tbody tr');
      const check = dialog.getByRole('button', { name: text.compareTarget, exact: true });
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      const review = result.getByRole('button', { name: text.compareSyncPreview, exact: true });
      await check.click();
      await expect(result.getByText(text.comparisonDirection(oldSource, oldTarget), { exact: true })).toBeVisible();
      const counts = result.getByRole('row').nth(1).getByRole('cell');
      await expect(counts).toHaveText(reverse ? ['0', '2', '1', '1', text.openDifferences] : ['0', '1', '2', '1', text.openDifferences]);
      await result.getByRole('button', { name: text.openDifferences, exact: true }).click();
      await visibleValues.getByRole('checkbox').check();
      await review.click();
      await expect(preview.getByText(text.compareSyncScope(oldTarget), { exact: true })).toBeVisible();

      // 数据在首次核对后变化，换向必须重读且作废原方向的预览及所选差异。
      const fresh = '重新读取的原目标值';
      if (reverse) await postgres.query(`UPDATE ${qualified} SET note = $1 WHERE account = 'A'`, [fresh]);
      else await mysql.query(`UPDATE ${table} SET memo = ? WHERE customer = 'A'`, [fresh]);
      await result.getByRole('button', { name: text.reverseCompare, exact: true }).click();
      await expect(result.getByText(text.comparisonDirection(oldTarget, oldSource), { exact: true })).toBeVisible();
      await expect(counts).toHaveText(reverse ? ['0', '1', '2', '1', text.openDifferences] : ['0', '2', '1', '1', text.openDifferences]);
      await expect(result.getByText(text.selectedCompareKey(reverse ? ['customer', 'mid'] : ['account', 'pid']), { exact: true })).toBeVisible();
      await expect(review).toBeDisabled();
      await expect(preview).toHaveCount(0);
      const switched = await saveCrossEngineReport(dialog, result.getByRole('button', { name: reportText.save, exact: true }), info, '换向报告', true);
      expect(switched).toMatchObject({ source: { database: reverse ? name : mysqlDb }, target: { database: reverse ? mysqlDb : name } });
      expect(switched.tables[0]).toMatchObject({
        filter: { rules: [{ column: reverse ? 'pg_scope' : 'my_scope', value: reverse ? 'PG范围' : 'MY范围' }] },
        targetFilter: { rules: [{ column: reverse ? 'my_scope' : 'pg_scope', value: reverse ? 'MY范围' : 'PG范围' }] },
        keyColumns: reverse ? [{ source: 'account', target: 'customer' }, { source: 'pid', target: 'mid' }] :
          [{ source: 'customer', target: 'account' }, { source: 'mid', target: 'pid' }],
      });
      const changed = switched.tables[0].differences.find(row => row.side === 'changed');
      expect(changed).toMatchObject({ source: ['A', '9007199254740993', fresh], target: ['A', '9007199254740993', reverse ? 'MySQL原值' : 'PG原值'],
        changedFields: [2] });
      await result.getByRole('button', { name: text.openDifferences, exact: true }).click();
      await visibleValues.getByRole('button').click();
      await expect(details.getByLabel(`${reverse ? 'note' : 'memo'} ${text.sourceValue}`, { exact: true })).toHaveText(fresh);
      await visibleValues.getByRole('checkbox').check();
      await details.getByLabel(text.differenceSide).selectOption('target');
      await visibleValues.filter({ has: page.getByRole('cell', { name: reverse ? 'M' : 'P', exact: true }) }).getByRole('checkbox').check();
      await review.click();
      await expect(preview.getByText(text.compareSyncDeleteScope(oldSource), { exact: true })).toBeVisible();
      const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
      const confirmation = preview.getByLabel(text.replaceConfirmation, { exact: true });
      await confirmation.fill(reverse ? name : mysqlDb);
      await expect(apply).toBeDisabled();
      await confirmation.fill(reverse ? mysqlDb : name);
      await apply.click();
      await expect(dialog.getByText(text.compareSyncWritten(1, 1), { exact: false })).toBeVisible();
      const pgRows = (await postgres.query(`SELECT account, note FROM ${qualified} ORDER BY account`)).rows.map(row => [row.account, row.note]);
      const [myRows] = await mysql.query<import('mysql2').RowDataPacket[]>(`SELECT customer, memo FROM ${table} ORDER BY customer`);
      expect(pgRows).toEqual([['A', fresh], ['O', 'PG忽略'], ...(reverse ? [['P', 'PG独有']] : [])]);
      expect(myRows.map(row => [row.customer, row.memo])).toEqual([['A', fresh], ...(!reverse ? [['M', 'MySQL独有']] : []),
        ['N', 'MySQL另一条'], ['O', 'MySQL忽略']]);
      const remaining = dialog.getByRole('button', { name: text.compareRemaining, exact: true });
      // 独占表暂时离开目录，核对失败应保留已提交结果。恢复后沿换向后的配对和筛选重读。
      const moved = table + '_moved';
      await postgres.query(`ALTER TABLE ${qualified} RENAME TO ${moved}`);
      await remaining.click();
      await expect(dialog.getByRole('alert')).toContainText(table);
      await expect(dialog.getByText(text.compareSyncWritten(1, 1), { exact: false })).toBeVisible();
      await expect(remaining).toBeEnabled();
      await postgres.query(`ALTER TABLE "public"."${moved}" RENAME TO ${table}`);
      await remaining.click();
      await expect(result.getByText(text.comparisonDirection(oldTarget, oldSource), { exact: true })).toBeVisible();
      await expect(counts).toHaveText(reverse ? ['1', '1', '1', '0', text.openDifferences] : ['1', '2', '0', '0', text.openDifferences]);
      await expect(review).toBeDisabled();
      await expect(preview).toHaveCount(0);
      await check.click();
      await expect(result.getByText(text.comparisonDirection(oldSource, oldTarget), { exact: true })).toBeVisible();
      const stored = async () => page.evaluate(() => window.dbark.invoke('tasks.list', {}).then(tasks =>
        tasks.filter(task => task.kind === 'mysql.dataTransfer.crossApply' && task.dataSyncReceipt?.source)));
      await expect.poll(stored).toMatchObject([{ status: 'completed', dataSyncReceipt: {
        mode: 'single', outcome: 'committed', source: { database: reverse ? name : mysqlDb }, target: { database: reverse ? mysqlDb : name },
        tables: [{ sourceTable: reverse ? qualified : table, table: reverse ? table : qualified, counts: { insert: 0, update: 1, delete: 1 } }],
      } }]);
      expect((await stored())[0].dataTransferReceipt).toBeUndefined();
      await dialog.locator('footer').getByRole('button', { name: text.close, exact: true }).click();
      await page.reload();
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
      const card = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true }).locator('article').filter({ hasText: syncReceiptText.crossEngineTitle });
      await card.getByText(syncReceiptText.singleDetail, { exact: true }).click();
      await expect(card.getByRole('table', { name: syncReceiptText.committedScope, exact: true }).getByRole('row').nth(1).getByRole('cell'))
        .toHaveText([reverse ? qualified : table, '0', '1', '1']);
      await expect(card).toContainText(oldTarget);
      await expect(card).toContainText(oldSource);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`跨库核对${reverse ? ' PostgreSQL' : ' InnoDB'} 目标保留重复、双端筛选和精确映射值`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'check_reverse' : 'check_forward', qualified = `"public"."${table}"`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified} (tag int, amount numeric(24,3), payload bytea, note text, scope text)`);
      await mysql.query(`CREATE TABLE ${table} (tag INT, amount DECIMAL(24,3), payload VARBINARY(24), memo VARCHAR(64), scope VARCHAR(24)) ENGINE=InnoDB`);
      await postgres.query(`INSERT INTO ${qualified} VALUES
        (1,9007199254740993.125,decode('00FF','hex'),'重复','核对'),(1,9007199254740993.125,decode('00FF','hex'),'重复','核对'),
        (2,1,decode('','hex'),NULL,'核对'),(3,0,NULL,'','核对'),(4,1,NULL,'另一批 PostgreSQL','忽略')`);
      await mysql.query(`INSERT INTO ${table} VALUES
        (1,9007199254740993.125,X'00FF','重复','核对'),(2,1,X'',NULL,'核对'),(3,0,NULL,NULL,'核对'),(5,1,NULL,'另一批 InnoDB','忽略')`);
      const snapshot = async () => [
        (await postgres.query(`SELECT * FROM ${qualified} ORDER BY tag`)).rows,
        (await mysql!.query(`SELECT * FROM ${table} ORDER BY tag`))[0],
      ];
      const before = await snapshot();
      const dialog = await open(reverse);
      await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('replace');
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : qualified);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(reverse ? qualified : table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      const target = reverse ? qualified : table;
      await dialog.getByLabel(`${target} ${reverse ? 'memo' : 'note'} ${text.targetField}`, { exact: true }).selectOption(reverse ? 'note' : 'memo');
      await dialog.getByLabel(`${target} scope ${text.targetField}`, { exact: true }).selectOption('');
      await dialog.getByLabel(replacement.targetScope, { exact: true }).selectOption('filtered');
      for (const label of [text.filter, replacement.targetFilter]) {
        const heading = dialog.getByText(label, { exact: true });
        await heading.click();
        const form = heading.locator('..').locator('form.filter-rule-form');
        await form.getByLabel(zh.table.text009).selectOption('scope');
        await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
        await form.getByLabel(zh.table.text011).fill('核对');
        await form.locator('button[type="submit"]').click();
      }
      const check = dialog.getByRole('button', { name: text.compareTarget, exact: true });
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const counts = comparison.getByRole('row').nth(1).getByRole('cell');
      await check.click();
      await expect(comparison.getByRole('status')).toHaveText(text.comparisonDifferent);
      await expect(counts).toHaveText(reverse ? ['2', '1', '2', text.openDifferences] : ['2', '2', '1', text.openDifferences]);
      expect(await snapshot()).toEqual(before);

      const openDifferences = comparison.getByRole('button', { name: text.openDifferences, exact: true });
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const differences = details.getByRole('table', { name: text.differenceRows, exact: true });
      const pgSide = reverse ? 'target' : 'source';
      await openDifferences.click();
      await details.getByLabel(text.differenceSide).selectOption(pgSide);
      const precise = differences.getByRole('row').filter({ has: page.getByRole('cell', { name: '9007199254740993.125', exact: true }) });
      await precise.getByRole('button').click();
      const record = details.locator('.cross-compare-record');
      await expect(record).toContainText('9007199254740993.125');
      await expect(record).toContainText(reverse ? '\\x00ff' : '0x00ff');
      await expect(record).toContainText('重复');
      await details.getByLabel(text.differenceSide).selectOption(reverse ? 'source' : 'target');
      await expect(differences.getByRole('row')).toHaveCount(2);
      await expect(record).toHaveCount(0);

      await mysql.query(`INSERT INTO ${table} SELECT * FROM ${table} WHERE tag = 1`);
      await mysql.query(`UPDATE ${table} SET memo = '' WHERE tag = 3`);
      await check.click();
      await expect(comparison.getByRole('status')).toHaveText(text.comparisonEqual);
      await expect(counts).toHaveText(['4', '0', '0']);
      await expect(details).toHaveCount(0);
      const equalReport = await saveCrossEngineReport(dialog, comparison.getByRole('button', { name: reportText.save, exact: true }), info, '一致报告');
      expect(equalReport.tables[0]).toMatchObject({ equal: 4, sourceOnly: 0, targetOnly: 0, keyColumns: [], differences: [] });

      const longValue = '汉😀'.repeat(75);
      await postgres.query(`INSERT INTO ${qualified} SELECT id, id, NULL, $1, '核对' FROM generate_series(10, 30) id`, [longValue]);
      await check.click();
      await openDifferences.click();
      await expect(details.getByText(text.differencePage(1, 2, 21), { exact: true })).toBeVisible();
      // 数据此时已变化。第二页及完整值仍来自核对任务封存的结果。
      await postgres.query(`DELETE FROM ${qualified} WHERE tag BETWEEN 10 AND 30`);
      await details.getByRole('button', { name: text.nextDifferences, exact: true }).click();
      await expect(details.getByText(text.differencePage(2, 2, 21), { exact: true })).toBeVisible();
      await expect(differences.getByText(/…/)).toBeVisible();
      await details.getByRole('button', { name: text.openRecord(21), exact: true }).click();
      await expect(record).toContainText(longValue);
      const snapshotReport = await saveCrossEngineReport(dialog, details.getByRole('button', { name: reportText.saveTable, exact: true }), info, '整表报告');
      expect(snapshotReport.tables[0].differences).toHaveLength(21);
      for (const difference of snapshotReport.tables[0].differences) {
        expect(difference.side).toBe(pgSide);
        expect('source' in difference ? difference.source : difference.target).toContain(longValue);
      }
      expect(snapshotReport.tables[0].targetFilter).toMatchObject({ rules: [{ column: 'scope', value: '核对' }] });
      await dialog.getByLabel(`${target} scope ${text.targetField}`, { exact: true }).selectOption('scope');
      await expect(comparison).toHaveCount(0);
      await expect(details).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`按复合键核对${reverse ? ' PostgreSQL' : ' InnoDB'} 目标，逐字段查看同键差异并验证键`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'key_check_reverse' : 'key_check_forward', qualified = `"public"."${table}"`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified} (account text, id bigint, note text, amount numeric(24,3))`);
      await mysql.query(`CREATE TABLE ${table} (account VARCHAR(24) COLLATE utf8mb4_unicode_ci, serial_id BIGINT,
        memo VARCHAR(64), amount DECIMAL(24,3)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      await postgres.query(`INSERT INTO ${qualified} VALUES
        ('North',9007199254740993,'甲',1.125),('South',9007199254740993,'稳定',1.125),('North',2,NULL,2.000),
        ('Case',3,'大写',0),('pg-only',4,'来源侧',0)`);
      await mysql.query(`INSERT INTO ${table} VALUES
        ('North',9007199254740993,'乙',1.125),('South',9007199254740993,'稳定',1.125),('North',2,'',3.000),
        ('case',3,'小写',0),('my-only',5,'目标侧',0)`);

      const dialog = await open(reverse);
      const sourceId = reverse ? 'serial_id' : 'id', targetId = reverse ? 'id' : 'serial_id';
      const sourceNote = reverse ? 'memo' : 'note', targetNote = reverse ? 'note' : 'memo', target = reverse ? qualified : table;
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : qualified);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${target} ${sourceId} ${text.targetField}`, { exact: true }).selectOption(targetId);
      await dialog.getByLabel(`${target} ${sourceNote} ${text.targetField}`, { exact: true }).selectOption(targetNote);
      await dialog.getByText(text.compareKey, { exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'account → account', exact: true }).check();
      await dialog.getByRole('checkbox', { name: `${sourceId} → ${targetId}`, exact: true }).check();

      const check = dialog.getByRole('button', { name: text.compareTarget, exact: true });
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await check.click();
      await expect(comparison.getByRole('row').nth(1).getByRole('cell')).toHaveText(['1', '2', '2', '2', text.openDifferences]);
      await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click();
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      await expect(details.getByLabel(text.differenceSide)).toHaveValue('changed');
      const rows = details.getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr');
      const large = rows.filter({ has: page.getByRole('cell', { name: '9007199254740993', exact: true }) });
      await large.getByRole('button').click();
      const record = details.locator('.cross-compare-record');
      await expect(record.getByLabel(`${sourceNote} ${text.sourceValue}`, { exact: true })).toHaveText(reverse ? '乙' : '甲');
      await expect(record.getByLabel(`${targetNote} ${text.targetValue}`, { exact: true })).toHaveText(reverse ? '甲' : '乙');
      await expect(record.getByText(text.changedField, { exact: true })).toHaveCount(1);
      await rows.filter({ has: page.getByRole('cell', { name: '2', exact: true }) }).getByRole('button').click();
      await expect(record.getByLabel(`${sourceNote} ${text.sourceValue}`, { exact: true })).toHaveText(reverse ? text.emptyValue : text.nullValue);
      await expect(record.getByLabel(`${targetNote} ${text.targetValue}`, { exact: true })).toHaveText(reverse ? text.nullValue : text.emptyValue);
      await expect(record.getByText(text.changedField, { exact: true })).toHaveCount(2);

      const alert = dialog.getByRole('alert');
      await (reverse ? mysql.query(`INSERT INTO ${table} VALUES ('North',9007199254740993,'来源重复',1.125)`) :
        postgres.query(`INSERT INTO ${qualified} VALUES ('North',9007199254740993,'来源重复',1.125)`));
      await check.click();
      await expect(alert).toContainText(/来源表.*的核对键有重复值/);
      await (reverse ? mysql.query(`DELETE FROM ${table} WHERE memo='来源重复'`) : postgres.query(`DELETE FROM ${qualified} WHERE note='来源重复'`));
      await (reverse ? postgres.query(`INSERT INTO ${qualified} VALUES ('North',9007199254740993,'目标重复',1.125)`) :
        mysql.query(`INSERT INTO ${table} VALUES ('North',9007199254740993,'目标重复',1.125)`));
      await check.click();
      await expect(alert).toContainText(/目标表.*的核对键有重复值/);
      await (reverse ? postgres.query(`DELETE FROM ${qualified} WHERE note='目标重复'`) : mysql.query(`DELETE FROM ${table} WHERE memo='目标重复'`));
      await (reverse ? postgres.query(`INSERT INTO ${qualified} VALUES (NULL,17,'空键',1.125)`) :
        mysql.query(`INSERT INTO ${table} VALUES (NULL,17,'空键',1.125)`));
      await check.click();
      await expect(alert).toContainText(/目标表.*的核对键含 NULL/);
      await expect(comparison).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`从核对快照同步到${reverse ? ' PostgreSQL' : ' InnoDB'}，复核双方、限制级联及整批回滚`, async ({}, info) => {
    test.setTimeout(180000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'sync_reverse' : 'sync_forward', qualified = `"public"."${table}"`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      if (reverse) await postgres.query(`CREATE COLLATION public.sync_folded_key (provider=icu, locale='und-u-ks-level2', deterministic=false)`);
      await postgres.query(`CREATE TABLE ${qualified} (account text${reverse ? ' COLLATE public.sync_folded_key' : ''}, id bigint, amount numeric(24,3), payload bytea,
        note text, local_note text NOT NULL DEFAULT '新记录默认值', PRIMARY KEY (account,id))`);
      await mysql.query(`CREATE TABLE ${table} (account VARCHAR(24), id BIGINT, amount DECIMAL(24,3), payload VARBINARY(24),
        note VARCHAR(64), local_note VARCHAR(64) NOT NULL DEFAULT '新记录默认值', PRIMARY KEY (account,id)) ENGINE=InnoDB`);
      const setup = async (source: boolean) => {
        const pgSide = source !== reverse, dst = pgSide ? qualified : table;
        const bin = (hex: string) => pgSide ? `decode('${hex}','hex')` : `X'${hex}'`;
        const values = source ? `('A',9007199254740993,9007199254740993.125,${bin('00FF')},NULL,'来源私有'),
          ('B',9007199254740993,2.125,${bin('A0')},'新增','来源私有'),
          ('C',9007199254740993,3.125,NULL,'未选择','来源私有')` :
          `('A',9007199254740993,1,${bin('01')},'目标旧值','目标私有'),('D',9,4,NULL,'仅目标有','待删除'),
            ('E',10,5,NULL,'暂不选择','新记录默认值')`;
        const sql = `INSERT INTO ${dst} VALUES ${values}`;
        if (pgSide) await postgres.query(sql); else await mysql!.query(sql);
      };
      await setup(true); await setup(false);
      const target = reverse ? qualified : table, source = reverse ? table : qualified;
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const sourceSql = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      await targetSql(`CREATE UNIQUE INDEX sync_local_note ON ${target} (local_note)`);
      const setSource = (value: string) => reverse ? mysql!.query(`UPDATE ${table} SET note = ? WHERE account = 'A'`, [value]) :
        postgres.query(`UPDATE ${qualified} SET note = $1 WHERE account = 'A'`, [value]);
      const setTarget = (value: string) => reverse ? postgres.query(`UPDATE ${qualified} SET note = $1 WHERE account = 'A'`, [value]) :
        mysql!.query(`UPDATE ${table} SET note = ? WHERE account = 'A'`, [value]);
      const columnList = reverse ? "account, id::text AS id, amount::text AS amount, encode(payload,'hex') AS payload, note, local_note" :
        'account, CAST(id AS CHAR) AS id, CAST(amount AS CHAR) AS amount, LOWER(HEX(payload)) AS payload, note, local_note';
      const readTarget = async () => reverse ? (await postgres.query(`SELECT ${columnList} FROM ${qualified} ORDER BY account`)).rows :
        (await mysql!.query(`SELECT ${columnList} FROM ${table} ORDER BY account`))[0];
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(reverse ? table : qualified);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${target} local_note ${text.targetField}`, { exact: true }).selectOption('');
      await dialog.getByText(text.compareKey, { exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).check();
      await dialog.getByRole('checkbox', { name: 'account → account', exact: true }).check();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const compare = dialog.getByRole('button', { name: text.compareTarget, exact: true });
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const rows = details.getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr');
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
      const review = comparison.getByRole('button', { name: text.compareSyncPreview, exact: true });
      const targetName = reverse ? name : mysqlDb;
      const openDifferences = async () => {
        await compare.click();
        await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click();
      };
      const chooseTarget = async (account: string) => {
        await details.getByLabel(text.differenceSide).selectOption('target');
        await rows.filter({ has: page.getByRole('cell', { name: account, exact: true }) }).getByRole('checkbox').check();
      };
      const confirm = async () => {
        await expect(apply).toBeDisabled();
        await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(targetName);
        await expect(apply).toBeEnabled();
      };
      const select = async (confirmDeletes = true) => {
        await openDifferences();
        await expect(details.getByLabel(text.differenceSide)).toHaveValue('changed');
        await rows.getByRole('checkbox').check();
        await chooseTarget('D');
        await details.getByLabel(text.differenceSide).selectOption('source');
        await rows.filter({ has: page.getByRole('cell', { name: 'B', exact: true }) }).getByRole('checkbox').check();
        await expect(comparison.getByText(text.compareSyncSelected(3, 100), { exact: true })).toBeVisible();
        await review.click();
        await expect(preview).toContainText(text.keyCounts({ inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }), { timeout: 12000 });
        await expect(preview.getByRole('cell', { name: '1', exact: true })).toBeVisible();
        if (confirmDeletes) await confirm();
      };
      await select(false);
      const beforeReview = await readTarget();
      const save = preview.getByRole('button', { name: sqlReviewText.exportSql, exact: true });
      const reviewFile = info.outputPath('数据同步审阅.sql');
      const previousFile = '-- 原审阅文件\n';
      await writeFile(reviewFile, previousFile, 'utf8');
      await stubCrossEngineSqlSave(info, reviewFile, true, true);
      await save.click();
      await expect(save).toBeEnabled();
      expect(await readFile(reviewFile, 'utf8')).toBe(previousFile);
      await stubCrossEngineSqlSave(info, reviewFile, false, true);
      await save.click();
      await expect(preview.getByRole('status')).toContainText(sqlReviewText.exportedSql('数据同步审阅.sql'));
      await expect(apply).toBeDisabled();
      const reviewSql = await readFile(reviewFile, 'utf8'), lines = reviewSql.split('\n');
      expect(lines.filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
      expect(reviewSql).toContain('跨库同步方向');
      expect(reviewSql).toContain(' / ' + (reverse ? mysqlDb : name) + ' → ');
      expect(reviewSql).toContain(' / ' + targetName + '\n');
      expect(reviewSql.indexOf('DELETE FROM')).toBeGreaterThan(0);
      expect(reviewSql.indexOf('UPDATE ')).toBeGreaterThan(reviewSql.indexOf('DELETE FROM'));
      expect(reviewSql).toContain('INSERT INTO');
      for (const excluded of ['local_note', '来源私有', '未选择', '暂不选择', '目标旧值']) expect(reviewSql).not.toContain(excluded);
      const records = (prefix: string) => lines.filter(line => line.startsWith(prefix)).map(line => JSON.parse(line.slice(prefix.length)));
      if (reverse) {
        expect(reviewSql).toContain('OVERRIDING SYSTEM VALUE');
        expect(reviewSql).toContain('::pg_catalog.numeric');
        const copy = records('-- COPY 文本 ').flat() as string[];
        expect(copy).toHaveLength(2);
        expect(copy.find(line => line.startsWith('A\t'))?.trimEnd().split('\t')).toEqual([
          'A', '9007199254740993', '9007199254740993.125', '\\\\x00ff', '\\N',
        ]);
      } else {
        expect(reviewSql).toContain('UNHEX(?)');
        expect(records('-- 绑定参数 ')).toContainEqual(['B', '9007199254740993', '2.125', 'A0', '新增']);
        expect(records('-- 绑定参数 ').flat()).toEqual(expect.arrayContaining(['9007199254740993.125', '00FF', null]));
      }
      expect(await readTarget()).toEqual(beforeReview);
      await confirm();
      await setTarget('并发更改');
      const concurrent = await readTarget();
      await apply.click();
      await expect(dialog.getByRole('alert')).toContainText('目标表或核对范围内的原值已变化');
      expect(await readTarget()).toEqual(concurrent);

      await select();
      await sourceSql(`INSERT INTO ${source} VALUES ('D',9,4,NULL,'来源有此键','来源私有')`);
      await apply.click();
      await expect(dialog.getByRole('alert')).toContainText('待删除记录的匹配键已出现在来源');
      expect(await readTarget()).toEqual(concurrent);
      await sourceSql(`DELETE FROM ${source} WHERE account = 'D'`);

      // B 的未映射默认值与 E 的唯一索引冲突。删除 D 和更新 A 都须随批次回滚。
      await select();
      await apply.click();
      await expect(dialog.getByRole('alert')).toContainText(/写入.*本批记录均已回滚/);
      expect(await readTarget()).toEqual(concurrent);
      await expect.poll(() => page.evaluate(() => window.dbark.invoke('tasks.list', {}).then(tasks =>
        tasks.find(task => task.dataSyncReceipt?.source && task.dataSyncReceipt.outcome === 'rolled-back')))).toMatchObject({
        status: 'failed', dataSyncReceipt: { outcome: 'rolled-back', tables: [{ table: target, counts: { insert: 1, update: 1, delete: 1 } }] },
      });

      await targetSql(`UPDATE ${target} SET local_note = '目标保留' WHERE account = 'E'`);
      await select();
      await setSource('核对后来源已变');
      await apply.click();
      const committed = dialog.getByRole('status').filter({ hasText: text.committed });
      await expect(committed).toContainText(text.compareSyncWritten(2, 1));
      expect(await readTarget()).toEqual([
        { account: 'A', id: '9007199254740993', amount: '9007199254740993.125', payload: '00ff', note: null, local_note: '目标私有' },
        { account: 'B', id: '9007199254740993', amount: '2.125', payload: 'a0', note: '新增', local_note: '新记录默认值' },
        { account: 'E', id: '10', amount: '5.000', payload: null, note: '暂不选择', local_note: '目标保留' },
      ]);

      const child = table + '_child';
      await targetSql(`CREATE TABLE ${child} (account ${reverse ? 'text COLLATE public.sync_folded_key' : 'VARCHAR(24)'}, id BIGINT,
        FOREIGN KEY (account,id) REFERENCES ${target}(account,id) ON DELETE CASCADE)${reverse ? '' : ' ENGINE=InnoDB'}`);
      await targetSql(`INSERT INTO ${child} VALUES ('E',10)`);
      await openDifferences();
      await chooseTarget('E');
      await review.click();
      await expect(dialog.getByRole('alert')).toContainText(/可能级联删除/);
      await targetSql(`DROP TABLE ${child}`);
      if (reverse) {
        const field = (type: string, name: string, oid: string) => mysqlPostgresColumn({ name, type, typeName: type, binary: false,
          expression: '', typeSignature: '', allowsOmission: false }, { name }, oid);
        const predicate = postgresSyncKeyPredicate([field('VARCHAR', 'account', '25'), field('BIGINT', 'id', '20')],
          new Map([['account', '"public"."sync_folded_key"']]));
        const native = await postgres.query(`SELECT count(*)::int AS matched FROM ${qualified} WHERE account='e' AND id=10`);
        expect(native.rows).toEqual([{ matched: 1 }]);
        const original = JSON.stringify([[Buffer.from('e').toString('hex'), Buffer.from('10').toString('hex')]]);
        const exact = await postgres.query(`SELECT count(*)::int AS matched FROM ONLY ${qualified} AS destination
          JOIN pg_catalog.jsonb_array_elements($1::pg_catalog.jsonb) AS selected(encoded) ON ${predicate}`, [original]);
        expect(exact.rows).toEqual([{ matched: 0 }]);
      }
      await openDifferences();
      await chooseTarget('E');
      await review.click();
      await expect(preview).toContainText(text.compareSyncDeleteHint);
      await confirm();
      await apply.click();
      await expect(committed).toContainText(text.compareSyncWritten(0, 1));
      expect((await readTarget() as { account: string }[]).map(row => row.account)).toEqual(['A', 'B']);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`刷新跨库数据核对 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 仅同步仍匹配的差异`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), stem = reverse ? 'refresh_data_reverse' : 'refresh_data_forward';
    const pairs = [stem, stem + '_other'].map(table => {
      const pgTable = `"public"."${table}"`;
      return { table, pgTable, source: reverse ? table : pgTable, target: reverse ? pgTable : table };
    });
    const [primary, secondary] = pairs;
    let networkTarget: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect();
      const mysql = networkTarget = await network(mysqlDb);
      for (const { pgTable, table } of pairs) {
        await postgres.query(`CREATE TABLE ${pgTable} (id int PRIMARY KEY, note varchar(24))`);
        await mysql.query(`CREATE TABLE ${table} (id int PRIMARY KEY, note varchar(24)) ENGINE=InnoDB`);
      }
      const sourceSql = (sql: string) => reverse ? mysql.query(sql) : postgres.query(sql);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql.query(sql);
      await sourceSql(`INSERT INTO ${primary.source} VALUES (2,'新增'),(3,'新增旧值'),(5,'来源更新'),(7,'保留更新')`);
      await sourceSql(`INSERT INTO ${secondary.source} VALUES (100,'第二张表')`);
      await targetSql(`INSERT INTO ${primary.target} VALUES (5,'更新旧值'),(7,'待替换'),(8,'确认删除'),(9,'删除旧值')`);
      const dialog = await open(reverse, 'data');
      for (const { source, target } of pairs) {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        await dialog.getByText(text.compareKey, { exact: true }).last().click();
        await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).last().check();
      }
      await dialog.getByRole('button', { name: text.compareData, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const batch = comparison.getByRole('group', { name: text.batchCompareSelection, exact: true });
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      const review = comparison.getByRole('button', { name: text.compareSyncPreview, exact: true });
      const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
      await batch.getByRole('button', { name: text.batchCompareSelect, exact: true }).click();
      await expect(comparison.getByText(text.compareSyncSelected(5, 100), { exact: true })).toBeVisible();
      await batch.getByLabel(text.differenceSide, { exact: true }).selectOption('target');
      await batch.getByRole('button', { name: text.batchCompareSelectDeletes, exact: true }).click();
      await expect(comparison.getByText(text.compareSyncSelected(7, 100), { exact: true })).toBeVisible();
      await review.click();
      await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(reverse ? name : mysqlDb);
      await expect(apply).toBeEnabled();

      await sourceSql(`INSERT INTO ${primary.source} VALUES (1,'刷新后新增')`);
      await sourceSql(`UPDATE ${primary.source} SET note='已改的来源' WHERE id=3`);
      await targetSql(`UPDATE ${primary.target} SET note='已改的目标' WHERE id IN (5,9)`);
      await comparison.getByRole('button', { name: text.refreshComparison, exact: true }).click();
      await expect(dialog.getByText(text.comparisonRefreshed(4, 3), { exact: true })).toBeVisible();
      await expect(comparison.getByText(text.compareSyncSelected(4, 100), { exact: true })).toBeVisible();
      await expect(preview).toHaveCount(0);
      await expect(apply).toHaveCount(0);
      await review.click();
      const confirmation = preview.getByLabel(text.replaceConfirmation, { exact: true });
      await expect(confirmation).toHaveValue('');
      await expect(apply).toBeDisabled();
      await confirmation.fill(reverse ? name : mysqlDb);
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.compareSyncWritten(3, 1));
      const read = async (table: string) => reverse ? (await postgres.query(`SELECT * FROM ${table} ORDER BY id`)).rows
        : (await mysql.query(`SELECT * FROM ${table} ORDER BY id`))[0];
      expect(await read(primary.target)).toEqual([{ id: 2, note: '新增' }, { id: 5, note: '已改的目标' },
        { id: 7, note: '保留更新' }, { id: 9, note: '已改的目标' }]);
      expect(await read(secondary.target)).toEqual([{ id: 100, note: '第二张表' }]);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), networkTarget?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库按变化字段筛选并核对写入列 ${reverse ? 'PostgreSQL' : 'InnoDB'}`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), prefix = reverse ? 'changed_fields_rev' : 'changed_fields_fwd';
    const pairs = [prefix, prefix + '_other'].map(table => {
      const pgTable = `"public"."${table}"`;
      return { table, pgTable, source: reverse ? table : pgTable, target: reverse ? pgTable : table };
    });
    const [primary, secondary] = pairs;
    const sourceTitle = reverse ? 'net_title' : 'pg_title', targetTitle = reverse ? 'pg_title' : 'net_title';
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      for (const { pgTable, table } of pairs) {
        await postgres.query(`CREATE TABLE ${pgTable} (id INT PRIMARY KEY, pg_title varchar(32), note varchar(40), mark INT)`);
        await mysql.query(`CREATE TABLE ${table} (id INT PRIMARY KEY, net_title varchar(32), note varchar(40), mark INT) ENGINE=InnoDB`);
      }
      const sourceSql = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      await sourceSql(`INSERT INTO ${primary.source} VALUES (1,'新标题一','共同备注',11),(2,'共同标题',NULL,22),(3,'新标题三','新备注',33),(5,'空备注','',55)`);
      await targetSql(`INSERT INTO ${primary.target} VALUES (1,'旧标题一','共同备注',11),(2,'共同标题','旧说明',22),(3,'旧标题三','旧备注',33),(5,'空备注','旧说明',55)`);
      await sourceSql(`INSERT INTO ${secondary.source} VALUES (4,'来源另一表',NULL,45),(6,'来源另一行','相同',67)`);
      await targetSql(`INSERT INTO ${secondary.target} VALUES (4,'目标另一表','另一表旧备注',44),(6,'目标另一行','相同',66)`);
      const markReferences = prefix + '_references';
      if (!reverse) {
        await mysql.query(`ALTER TABLE ${primary.target} ADD UNIQUE INDEX changed_mark (mark)`);
        await mysql.query(`CREATE TABLE ${markReferences} (id INT PRIMARY KEY, mark INT,
          FOREIGN KEY (mark) REFERENCES ${primary.target}(mark) ON UPDATE CASCADE) ENGINE=InnoDB`);
        await mysql.query(`INSERT INTO ${markReferences} VALUES (1,22)`);
      }
      const dialog = await open(reverse, 'data');
      for (const { source, target } of pairs) {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        await dialog.getByLabel(`${target} ${sourceTitle} ${text.targetField}`, { exact: true }).selectOption(targetTitle);
        await dialog.getByText(text.compareKey, { exact: true }).last().click();
        await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).last().check();
      }
      await dialog.getByRole('button', { name: text.compareData, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      await comparison.getByRole('button', { name: text.openDifferences, exact: true }).first().click();
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const grid = details.getByRole('table', { name: text.differenceRows, exact: true });
      await grid.locator('tbody tr').filter({ has: page.getByRole('cell', { name: '共同备注', exact: true }) }).getByRole('checkbox').check();
      await details.getByLabel(text.compareChangedField, { exact: true }).selectOption({ label: 'note → note' });
      await expect(details.getByText(text.compareFilteredMatches(3), { exact: true })).toBeVisible();
      await details.getByText(text.compareValueFilter, { exact: true }).click();
      await details.getByLabel(text.compareValueField, { exact: true }).selectOption({ label: `${sourceTitle} → ${targetTitle}` });
      await details.getByLabel(text.compareValueEndpoint, { exact: true }).selectOption('source');
      await details.getByRole('searchbox', { name: text.compareValueSearch, exact: true }).fill('标题三');
      await details.getByRole('button', { name: text.findCompareValue, exact: true }).click();
      await expect(details.getByText(text.compareFilteredMatches(1), { exact: true })).toBeVisible();
      const report = await saveCrossEngineReport(dialog, details.getByRole('button', { name: reportText.saveMatches, exact: true }), info, '变化字段筛选报告');
      const note = report.tables[0].fields.findIndex(field => field.target === 'note');
      const title = report.tables[0].fields.findIndex(field => field.target === targetTitle);
      expect(report.scope).toEqual({ mode: 'filtered', side: 'changed', changedFieldIndex: note, groups: 1,
        valueSearch: { query: '标题三', fieldIndex: title, endpoint: 'source' } });
      expect(report.tables[0].differences).toEqual([
        { side: 'changed', source: ['3', '新标题三', '新备注', '33'], target: ['3', '旧标题三', '旧备注', '33'],
          changedFields: [title, note].sort((left, right) => left - right), copies: 1 },
      ]);
      await details.getByRole('button', { name: text.fillCompareMatches, exact: true }).click();
      await expect(details.getByText(text.compareMatchSelectionFilled(1, 0), { exact: true })).toBeVisible();
      await details.getByRole('button', { name: text.clearCompareValueSearch, exact: true }).click();
      await expect(details.getByText(text.compareFilteredMatches(3), { exact: true })).toBeVisible();
      await details.getByRole('button', { name: text.fillCompareOnlyField('note'), exact: true }).click();
      await expect(details.getByText(text.compareOnlyFieldFilled('note', 2, 1, 0), { exact: true })).toBeVisible();
      const batch = comparison.getByRole('group', { name: text.batchCompareSelection, exact: true });
      await batch.getByLabel(text.differenceSide, { exact: true }).selectOption('changed');
      await batch.getByRole('searchbox', { name: text.batchCompareChangedFields, exact: true }).fill('NOTE');
      await batch.getByRole('button', { name: text.batchCompareSelect, exact: true }).click();
      await expect(batch.getByText(text.batchCompareAdded(1, 4, 0), { exact: true })).toBeVisible();
      await batch.getByRole('searchbox', { name: text.batchCompareChangedFields, exact: true }).clear();
      await batch.getByText(text.batchCompareChooseUpdateFields, { exact: true }).click();
      const updateFields = batch.getByLabel(text.batchCompareAddUpdateField, { exact: true });
      await updateFields.selectOption('note');
      await updateFields.selectOption('mark');
      await batch.getByRole('button', { name: text.batchCompareApplyUpdateFields(2), exact: true }).click();
      await expect(batch.getByText(text.batchCompareRestrictedAdded(1, 1, 0), { exact: true })).toBeVisible();
      await comparison.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      const targetRow = preview.getByRole('cell', { name: `${primary.source} → ${primary.target}`, exact: true }).locator('..');
      await targetRow.getByText(text.syncUpdateFields(2), { exact: true }).click();
      await expect(targetRow.locator('code')).toHaveText([targetTitle, 'note']);
      const reviewFile = info.outputPath('按变化字段同步.sql');
      await stubCrossEngineSqlSave(info, reviewFile, false, true);
      await preview.getByRole('button', { name: sqlReviewText.exportSql, exact: true }).click();
      await expect(preview.getByRole('status')).toContainText(sqlReviewText.exportedSql('按变化字段同步.sql'));
      const reviewSql = await readFile(reviewFile, 'utf8');
      const writeFields = (table: string) => {
        const section = reviewSql.split('-- 目标 写入 · ' + table + '\n')[1].split('\n-- 目标 ')[0];
        return section.split('\n').flatMap(line => {
          const assignments = /^--\s+UPDATE .+ SET (.+?)(?: FROM |$)/.exec(line)?.[1];
          return assignments ? [[...assignments.matchAll(/(?:"([^"]+)"|`([^`]+)`)\s*=/g)].map(match => match[1] ?? match[2]).join(',')] : [];
        }).sort();
      };
      expect(writeFields(primary.target)).toEqual([targetTitle, 'note'].sort());
      expect(writeFields(secondary.target)).toEqual(['mark', 'note,mark']);
      await dialog.getByRole('button', { name: text.compareSyncApply, exact: true }).click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toBeVisible();
      const read = async (table: string) => {
        const result = await targetSql(`SELECT id,${targetTitle} AS title,note,mark FROM ${table} ORDER BY id`);
        return Array.isArray(result) ? result[0] : result.rows;
      };
      const expectedPrimary = [
        { id: 1, title: '新标题一', note: '共同备注', mark: 11 },
        { id: 2, title: '共同标题', note: null, mark: 22 },
        { id: 3, title: '旧标题三', note: '新备注', mark: 33 },
        { id: 5, title: '空备注', note: '', mark: 55 },
      ];
      expect(await read(primary.target)).toEqual(expectedPrimary);
      expect(await read(secondary.target)).toEqual([
        { id: 4, title: '目标另一表', note: null, mark: 45 },
        { id: 6, title: '目标另一行', note: '相同', mark: 67 },
      ]);
      if (!reverse) {
        const references = await mysql.query(`SELECT id,mark FROM ${markReferences}`);
        expect(references[0]).toEqual([{ id: 1, mark: 22 }]);
        // 同一列真正发生变化时仍须拦截，避免同步级联改写未选择的子表记录。
        await sourceSql(`UPDATE ${primary.source} SET mark = 23 WHERE id = 2`);
        await dialog.getByRole('button', { name: text.compareData, exact: true }).click();
        await comparison.getByRole('button', { name: text.openDifferences, exact: true }).first().click();
        await details.getByLabel(text.compareChangedField, { exact: true }).selectOption({ label: 'mark → mark' });
        await expect(details.getByText(text.compareFilteredMatches(1), { exact: true })).toBeVisible();
        await details.getByRole('button', { name: text.fillCompareMatches, exact: true }).click();
        await comparison.getByRole('button', { name: text.compareSyncPreview, exact: true }).click();
        await expect(dialog.getByRole('alert')).toContainText('引用的目标字段，未写入数据');
        expect(await read(primary.target)).toEqual(expectedPrimary);
      }
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨库数据同步含生成列 ${reverse ? 'MySQL／MariaDB → PostgreSQL' : 'PostgreSQL → MySQL／MariaDB'} 逐条选择更新字段`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'generated_readonly_pg' : 'generated_readonly_mysql';
    const pgTable = `"public"."${table}"`;
    const source = reverse ? table : pgTable, target = reverse ? pgTable : table;
    const columns = `id INT PRIMARY KEY, qty INT, factor INT NOT NULL DEFAULT 2,
      total INT GENERATED ALWAYS AS (qty * factor) STORED, note VARCHAR(30)`;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${pgTable} (${columns})`);
      await mysql.query(`CREATE TABLE ${table} (${columns}) ENGINE=InnoDB`);
      const sourceSql = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const read = async () => {
        const result = await targetSql(`SELECT id,qty,factor,total,note FROM ${target} ORDER BY id`);
        return 'rows' in result ? result.rows : result[0];
      };
      await sourceSql(`INSERT INTO ${source}(id,qty,factor,note) VALUES (1,20,3,'新备注'),(2,10,3,'相同'),(3,7,2,'新增')`);
      await targetSql(`INSERT INTO ${target}(id,qty,factor,note) VALUES (1,10,2,'旧备注'),(2,10,2,'相同'),(4,9,2,'删除')`);
      const dialog = await open(reverse, 'data');
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await expect(dialog.getByLabel(`${target} total ${text.targetField}`, { exact: true })).toHaveValue('total');
      await dialog.getByLabel(`${target} factor ${text.targetField}`, { exact: true }).selectOption('');
      await dialog.getByText(text.compareKey, { exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).check();
      const filter = dialog.getByText(text.compareTargetFilter, { exact: true });
      await filter.click();
      const form = filter.locator('..').locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('total');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('>=');
      await form.getByLabel(zh.table.text011).fill('0');
      await form.locator('button[type="submit"]').click();

      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const compare = dialog.getByRole('button', { name: text.compareData, exact: true });
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const grid = details.getByRole('table', { name: text.differenceRows, exact: true });
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      const review = comparison.getByRole('button', { name: text.compareSyncPreview, exact: true });
      const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
      const alert = dialog.getByRole('alert');
      const openDifferences = async () => {
        await compare.click();
        await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click();
      };
      const rowOf = (id: number) => grid.locator('tbody tr').filter({ has: page.getByRole('cell', { name: String(id), exact: true }) });
      await openDifferences();
      await expect(grid.getByRole('columnheader', { name: /total.*生成列，仅核对/ })).toBeVisible();
      await expect(rowOf(2)).toContainText(text.generatedCompareDifference);
      await expect(rowOf(2).getByRole('checkbox')).toHaveCount(0);
      await details.getByRole('button', { name: text.fillCompareSelection, exact: true }).click();
      await expect(details.getByText(text.compareSelectionFilled(1, 0), { exact: true })).toBeVisible();
      await rowOf(1).getByRole('button', { name: text.openRecord(1), exact: true }).click();
      const qty = details.getByRole('checkbox', { name: text.syncUpdateField('qty'), exact: true });
      const note = details.getByRole('checkbox', { name: text.syncUpdateField('note'), exact: true });
      await expect(qty).toBeChecked();
      await expect(note).toBeChecked();
      await expect(details.getByRole('checkbox', { name: text.syncUpdateField('total'), exact: true })).toHaveCount(0);
      await note.uncheck();
      await expect(qty).toBeDisabled();
      await details.getByLabel(text.differenceSide).selectOption('source');
      await rowOf(3).getByRole('checkbox').check();
      await details.getByLabel(text.differenceSide).selectOption('target');
      await rowOf(4).getByRole('checkbox').check();

      // 未映射的输入改变了生成值，旧比较快照仍应过期。
      await targetSql(`UPDATE ${target} SET factor=4 WHERE id=2`);
      await review.click();
      await expect(alert).toContainText('目标表或核对范围内的原值已变化');
      await targetSql(`UPDATE ${target} SET factor=2 WHERE id=2`);
      await review.click();
      await expect(preview).toContainText(text.keyCounts({ inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }));
      const reviewFile = info.outputPath('生成列仅核对.sql');
      await stubCrossEngineSqlSave(info, reviewFile, false, true);
      await preview.getByRole('button', { name: sqlReviewText.exportSql, exact: true }).click();
      await expect(preview.getByRole('status')).toContainText(sqlReviewText.exportedSql('生成列仅核对.sql'));
      const reviewSql = await readFile(reviewFile, 'utf8');
      expect(reviewSql).toMatch(/(?:"qty"|`qty`)\s*=/);
      expect(reviewSql).not.toMatch(/(?:"note"|`note`)\s*=/);
      expect(reviewSql).not.toMatch(/(?:"total"|`total`)/);
      await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(reverse ? name : mysqlDb);
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.compareSyncWritten(2, 1));
      const committed = [
        { id: 1, qty: 20, factor: 2, total: 40, note: '旧备注' },
        { id: 2, qty: 10, factor: 2, total: 20, note: '相同' },
        { id: 3, qty: 7, factor: 2, total: 14, note: '新增' },
      ];
      expect(await read()).toEqual(committed);

      await sourceSql(`UPDATE ${source} SET qty=-1 WHERE id=1`);
      await openDifferences();
      await rowOf(1).getByRole('checkbox').check();
      await review.click();
      await expect(preview).toBeVisible();
      await apply.click();
      await expect(alert).toContainText(/筛选范围失败.*本批记录均已回滚/);
      expect(await read()).toEqual(committed);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });

  test(`跨页补选差异并同步到${reverse ? ' PostgreSQL' : ' InnoDB'}，保留其它表与待删除勾选`, async ({}, info) => {
    test.setTimeout(120000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name);
    const stem = reverse ? 'bulk_compare_reverse' : 'bulk_compare_forward';
    const pairs = [stem, stem + '_other'].map(table => {
      const pgTable = `"public"."${table}"`;
      return { table, pgTable, source: reverse ? table : pgTable, target: reverse ? pgTable : table };
    });
    const [primary, secondary] = pairs;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      for (const { pgTable, table } of pairs) {
        await postgres.query(`CREATE TABLE ${pgTable} (id bigint PRIMARY KEY, note text)`);
        await mysql.query(`CREATE TABLE ${table} (id BIGINT PRIMARY KEY, note VARCHAR(24)) ENGINE=InnoDB`);
      }
      const sourceSql = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const rows = Array.from({ length: 120 }, (_, index) => `(${index + 1},'新增')`).join(',');
      await sourceSql(`INSERT INTO ${primary.source} VALUES ${rows},(200,'改后')`);
      await sourceSql(`INSERT INTO ${secondary.source} VALUES (999,'另一表')`);
      await targetSql(`INSERT INTO ${primary.target} VALUES (200,'目标原值'),(300,'目标独有'),(301,'目标独有')`);
      const dialog = await open(reverse);
      for (const { source, target } of pairs) {
        await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
        await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
        await dialog.getByRole('button', { name: text.add, exact: true }).click();
        await dialog.getByText(text.compareKey, { exact: true }).last().click();
        await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).last().check();
      }

      await dialog.getByRole('button', { name: text.compareTarget, exact: true }).click();
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const recordTable = details.getByRole('table', { name: text.differenceRows, exact: true });
      const category = details.getByLabel(text.differenceSide, { exact: true });
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      const review = comparison.getByRole('button', { name: text.compareSyncPreview, exact: true });
      const openPair = (target: string) => comparison.getByRole('row').filter({ hasText: `→ ${target}` }).getByRole('button', { name: text.openDifferences, exact: true });
      const batch = comparison.getByRole('group', { name: text.batchCompareSelection, exact: true });
      const tableSearch = batch.getByRole('searchbox', { name: text.batchCompareTables, exact: true });
      const batchSearch = batch.getByRole('searchbox', { name: text.batchCompareKeys, exact: true });
      const batchValue = batch.getByRole('searchbox', { name: text.batchCompareValues, exact: true });
      const selectBatch = batch.getByRole('button', { name: text.batchCompareSelect, exact: true });
      const clearBatch = batch.getByRole('button', { name: text.batchCompareClear, exact: true });
      const hasNine = Array.from({ length: 120 }, (_, index) => String(index + 1)).filter(key => key.includes('9')).length;
      await batchSearch.fill('9');
      await selectBatch.click();
      await expect(batch.getByText(text.batchCompareAdded(hasNine + 1, hasNine + 1, 0), { exact: true })).toBeVisible();
      await tableSearch.fill(primary.pgTable);
      await clearBatch.click();
      await expect(batch.getByText(text.batchCompareRemoved(hasNine, hasNine), { exact: true })).toBeVisible();
      await expect(comparison.getByText(text.compareSyncSelected(1, 100), { exact: true })).toBeVisible();
      await tableSearch.fill('');
      await batchSearch.fill('200');
      await batchValue.fill('目标原值');
      await selectBatch.click();
      await expect(batch.getByText(text.batchCompareAdded(1, 1, 0), { exact: true })).toBeVisible();
      await review.click();
      await expect(preview).toContainText('更新 1');
      await clearBatch.click();
      await expect(preview).toHaveCount(0);
      await batchValue.fill('');
      await batchSearch.fill('300');
      await batch.getByLabel(text.differenceSide, { exact: true }).selectOption('target');
      await batch.getByRole('button', { name: text.batchCompareSelectDeletes, exact: true }).click();
      await expect(batch.getByText(text.batchCompareAdded(1, 1, 0), { exact: true })).toBeVisible();
      await openPair(secondary.target).click();
      await expect(recordTable.getByRole('checkbox')).toBeChecked();
      await comparison.getByRole('button', { name: text.openDifferences, exact: true }).first().click();
      await category.selectOption('changed');
      await details.getByText(text.compareValueFilter, { exact: true }).click();
      await details.getByLabel(text.compareValueField, { exact: true }).selectOption('1');
      const valueEndpoint = details.getByLabel(text.compareValueEndpoint, { exact: true });
      const valueSearch = details.getByRole('searchbox', { name: text.compareValueSearch, exact: true });
      const findValue = details.getByRole('button', { name: text.findCompareValue, exact: true });
      const clearValue = details.getByRole('button', { name: text.clearCompareValueSearch, exact: true });
      await valueEndpoint.selectOption('target');
      await valueSearch.fill('改后');
      await findValue.click();
      await expect(details.getByText(text.noCompareFilteredMatches, { exact: true })).toBeVisible();
      await valueSearch.fill('目标原值');
      await findValue.click();
      await expect(details.getByText(text.compareFilteredMatches(1), { exact: true })).toBeVisible();
      const targetValueReport = await saveCrossEngineReport(dialog, details.getByRole('button', { name: reportText.saveMatches, exact: true }), info, '按目标原值搜索');
      expect(targetValueReport.scope).toEqual({ mode: 'filtered', side: 'changed',
        valueSearch: { query: '目标原值', fieldIndex: 1, endpoint: 'target' }, groups: 1 });
      expect(targetValueReport.tables[0].differences).toEqual([
        { side: 'changed', source: ['200', '改后'], target: ['200', '目标原值'], changedFields: [1], copies: 1 },
      ]);
      await clearValue.click();
      await category.selectOption('target');
      await details.getByRole('button', { name: text.fillCompareDeletes, exact: true }).click();
      await expect(details.getByText(text.compareSelectionFilled(1, 0), { exact: true })).toBeVisible();
      await category.selectOption('source');
      for (let page = 1; page < 6; page++) await details.getByRole('button', { name: text.nextDifferences, exact: true }).click();
      await recordTable.getByRole('checkbox', { name: text.compareSyncRow(120), exact: true }).check();
      const fill = details.getByRole('button', { name: text.fillCompareSelection, exact: true });
      await fill.click();
      await expect(details.getByText(text.compareSelectionFilled(96, 23), { exact: true })).toBeVisible();
      await expect(comparison.getByText(text.compareSyncSelected(100, 100), { exact: true })).toBeVisible();
      await expect(recordTable.getByRole('checkbox', { name: text.compareSyncRow(120), exact: true })).toBeChecked();
      await expect(recordTable.getByRole('checkbox', { name: text.compareSyncRow(119), exact: true })).toBeDisabled();
      await details.getByRole('button', { name: text.previousDifferences, exact: true }).click();
      await expect(recordTable.getByRole('checkbox', { checked: true })).toHaveCount(16);
      await comparison.getByRole('button', { name: reviewText.review, exact: true }).click();
      const selected = dialog.getByRole('region', { name: reviewText.review, exact: true });
      await expect(selected.getByText(text.compareSelectionSummary(98, 0, 2), { exact: true })).toBeVisible();
      const selectedRows = selected.getByRole('table', { name: reviewText.review, exact: true }).locator('tbody tr');
      await expect(selectedRows.first()).toContainText(secondary.target);
      await expect(selectedRows.first()).toContainText('999');
      await expect(selectedRows.getByRole('cell', { name: text.compareSyncAction.target, exact: true })).toHaveCount(2);
      await selected.getByRole('button', { name: text.openRecord(1), exact: true }).click();
      await expect(selected.locator('.cross-compare-record')).toContainText('另一表');
      for (let page = 1; page < 5; page++) await selected.getByRole('button', { name: text.nextDifferences, exact: true }).click();
      await expect(selected.getByText(text.differencePage(5, 5, 100), { exact: true })).toBeVisible();
      await review.click();
      await expect(preview).toContainText(text.keyCounts({ inserted: 97, matchedUpdates: 0, skippedExisting: 0, skippedMissing: 0 }));
      await selected.getByRole('button', { name: text.removeSelectedChange(100), exact: true }).click();
      await expect(selectedRows).toHaveCount(19);
      await expect(selected.getByText(text.compareSelectionSummary(97, 0, 2), { exact: true })).toBeVisible();
      await expect(preview).toHaveCount(0);
      await comparison.getByRole('button', { name: reviewText.returnToMatches, exact: true }).click();
      await expect(details.getByText(text.differencePage(5, 6, 120), { exact: true })).toBeVisible();
      await details.getByRole('button', { name: text.clearCompareSelection, exact: true }).click();
      await expect(preview).toHaveCount(0);
      await expect(comparison.getByText(text.compareSyncSelected(3, 100), { exact: true })).toBeVisible();
      await category.selectOption('target');
      await expect(recordTable.getByRole('checkbox', { checked: true })).toHaveCount(2);
      await category.selectOption('source');
      await recordTable.getByRole('checkbox', { name: text.compareSyncRow(2), exact: true }).check();
      const keySearch = details.getByRole('searchbox', { name: text.compareKeySearch, exact: true });
      const search = details.getByRole('button', { name: text.findCompareKey, exact: true });
      await keySearch.fill('新增');
      await search.click();
      await expect(details.getByText(text.noCompareKeyMatches, { exact: true })).toBeVisible();
      await expect(recordTable).toHaveCount(0);
      await keySearch.fill('1');
      await search.click();
      const matching = Array.from({ length: 120 }, (_, index) => index + 1).filter(id => String(id).includes('1'));
      const pages = Math.ceil(matching.length / 20);
      await expect(details.getByText(text.differencePage(1, pages, matching.length), { exact: true })).toBeVisible();
      await details.getByLabel(text.compareValueField, { exact: true }).selectOption('1');
      await valueEndpoint.selectOption('source');
      await valueSearch.fill('1');
      await findValue.click();
      await expect(details.getByText(text.noCompareFilteredMatches, { exact: true })).toBeVisible();
      await valueSearch.fill('新增');
      await findValue.click();
      await expect(details.getByText(text.compareFilteredMatches(matching.length), { exact: true })).toBeVisible();
      const matchedReport = await saveCrossEngineReport(dialog, details.getByRole('button', { name: reportText.saveMatches, exact: true }), info, '搜索结果');
      expect(matchedReport.scope).toEqual({ mode: 'filtered', side: 'source', keySearch: '1',
        valueSearch: { query: '新增', fieldIndex: 1, endpoint: 'source' }, groups: matching.length });
      expect(matchedReport.tables[0]).toMatchObject({ source: primary.source, target: primary.target, sourceOnly: 120, targetOnly: 2,
        differences: matching.map(id => ({ side: 'source', source: [String(id), '新增'], copies: 1 })) });
      await details.getByRole('button', { name: text.fillCompareMatches, exact: true }).click();
      await expect(details.getByText(text.compareMatchSelectionFilled(matching.length, 0), { exact: true })).toBeVisible();
      for (let index = 1; index < pages; index++) await details.getByRole('button', { name: text.nextDifferences, exact: true }).click();
      await expect(recordTable.getByRole('checkbox', { name: text.compareSyncRow(120), exact: true })).toBeChecked();
      await clearValue.click();
      await details.getByRole('button', { name: text.clearCompareKeySearch, exact: true }).click();
      await expect(details.getByText(text.differencePage(1, 6, 120), { exact: true })).toBeVisible();
      await expect(recordTable.getByRole('checkbox', { name: text.compareSyncRow(2), exact: true })).toBeChecked();
      const inserted = [...matching, 2].sort((a, b) => a - b);
      await comparison.getByRole('button', { name: reviewText.review, exact: true }).click();
      const selectedReport: CrossEngineCompareReport = JSON.parse(await saveCrossEngineReportFile(dialog,
        selected.getByRole('button', { name: reportText.saveSelected, exact: true }), info, '跨表已选差异', reportText, 2));
      expect(selectedReport.scope).toEqual({ mode: 'selected', groups: matching.length + 4 });
      expect(selectedReport.tables.map(entry => entry.target)).toEqual(pairs.map(pair => pair.target));
      expect(selectedReport.tables[0].differences).toEqual([
        ...[300, 301].map(id => ({ side: 'target', target: [String(id), '目标独有'], copies: 1 })),
        ...[2, ...matching].map(id => ({ side: 'source', source: [String(id), '新增'], copies: 1 })),
      ]);
      expect(selectedReport.tables[1].differences).toEqual([{ side: 'source', source: ['999', '另一表'], copies: 1 }]);
      await review.click();
      await expect(preview).toContainText(text.keyCounts({ inserted: inserted.length, matchedUpdates: 0, skippedExisting: 0, skippedMissing: 0 }));
      const reviewFile = info.outputPath('跨表同步审阅.sql');
      await stubCrossEngineSqlSave(info, reviewFile, false, true);
      await preview.getByRole('button', { name: sqlReviewText.exportSql, exact: true }).click();
      await expect(preview.getByRole('status')).toContainText(sqlReviewText.exportedSql('跨表同步审阅.sql'));
      const reviewSql = await readFile(reviewFile, 'utf8');
      const deleteAt = reviewSql.indexOf('-- 目标 删除 · ' + primary.target + '\n');
      expect(deleteAt).toBeGreaterThan(0);
      expect(reviewSql.indexOf('-- 目标 写入 · ')).toBeGreaterThan(deleteAt);
      expect(reviewSql).toContain('-- 目标 写入 · ' + primary.target + '\n');
      expect(reviewSql).toContain('-- 目标 写入 · ' + secondary.target + '\n');
      expect(reviewSql).toContain('另一表');
      expect(reviewSql).not.toContain('改后');
      const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
      await expect(apply).toBeDisabled();
      await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(reverse ? name : mysqlDb);
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.compareSyncWritten(inserted.length + 1, 2));
      const stored = () => page.evaluate(() => window.dbark.invoke('tasks.list', {}).then(tasks =>
        tasks.find(task => task.dataSyncReceipt?.source && task.dataSyncReceipt.outcome === 'committed')));
      await expect.poll(stored).toMatchObject({
        status: 'completed', dataSyncReceipt: { mode: 'batch', tables: expect.arrayContaining([
          { sourceTable: primary.source, table: primary.target, counts: { insert: inserted.length, update: 0, delete: 2 } },
          { sourceTable: secondary.source, table: secondary.target, counts: { insert: 1, update: 0, delete: 0 } },
        ]) },
      });
      expect((await stored())?.dataSyncReceipt?.tables).toHaveLength(2);
      const sql = `SELECT id,note FROM ${primary.target} ORDER BY id`;
      const after = reverse ? (await postgres.query(sql)).rows : (await mysql.query<import('mysql2').RowDataPacket[]>(sql))[0];
      expect(after.map(row => ({ id: Number(row.id), note: row.note }))).toEqual([
        ...inserted.map(id => ({ id, note: '新增' })), { id: 200, note: '目标原值' },
      ]);
      const other = reverse ? (await postgres.query(`SELECT note FROM ${secondary.target}`)).rows :
        (await mysql.query<import('mysql2').RowDataPacket[]>(`SELECT note FROM ${secondary.target}`))[0];
      expect(other).toEqual([{ note: '另一表' }]);
      await dialog.getByRole('button', { name: text.compareRemaining, exact: true }).click();
      await expect(comparison.getByRole('row').nth(1).getByRole('cell')).toHaveText([String(inserted.length), String(120 - inserted.length), '0', '1', text.openDifferences]);
      await expect(comparison.getByRole('row').nth(2).getByRole('cell')).toHaveText(['1', '0', '0', '0', '']);
      await expect(review).toBeDisabled();
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

for (const reverse of [false, true]) {
  test(`十万行以上带双端筛选同步到${reverse ? ' PostgreSQL' : ' InnoDB'}，限定所选匹配键`, async ({}, info) => {
    test.setTimeout(180000);
    const { page, name, mysqlDb, pg, network, open } = fixture(info);
    const postgres = pg(name), table = reverse ? 'scoped_reverse' : 'src', qualified = `"public"."${table}"`;
    const source = reverse ? table : qualified, target = reverse ? qualified : table;
    let mysql: Awaited<ReturnType<typeof network>> | undefined;
    try {
      await postgres.connect(); mysql = await network(mysqlDb);
      await postgres.query(`CREATE TABLE ${qualified} (id bigint PRIMARY KEY, zone text, active int NOT NULL DEFAULT 0, amount numeric(24,3), payload bytea)`);
      await mysql.query(`CREATE TABLE ${table} (id BIGINT PRIMARY KEY, zone VARCHAR(24), active INT NOT NULL DEFAULT 0,
        amount DECIMAL(24,3), payload VARBINARY(24)) ENGINE=InnoDB`);
      // 两端范围外各保留 100,001 行。整个表的客户端读流会超过核对预算。
      await postgres.query(`INSERT INTO ${qualified} SELECT id,'范围外',0,0,NULL FROM generate_series(1000,101000) id`);
      const digits = Array.from({ length: 10 }, (_, n) => 'SELECT ' + n + ' AS n').join(' UNION ALL ');
      const series = ['a', 'b', 'c', 'd', 'e'].map(name => `(${digits}) ${name}`).join(' CROSS JOIN ');
      await mysql.query(`INSERT INTO ${table}
        SELECT 1000 + a.n + 10*b.n + 100*c.n + 1000*d.n + 10000*e.n,'范围外',0,0,NULL FROM ${series}`);
      await mysql.query(`INSERT INTO ${table} VALUES (101000,'范围外',0,0,NULL)`);
      const sourceSql = (sql: string) => reverse ? mysql!.query(sql) : postgres.query(sql);
      const targetSql = (sql: string) => reverse ? postgres.query(sql) : mysql!.query(sql);
      const binary = (pgSide: boolean, value: string) => pgSide ? `decode('${value}','hex')` : `X'${value}'`;
      await sourceSql(`INSERT INTO ${source} VALUES
        (9007199254740993,'范围内',1,9007199254740993.125,${binary(!reverse, '00FF')}),(2,'范围内',1,2,${binary(!reverse, 'A0')}),
        (3,'范围内',1,30,NULL),(4,'范围内',0,40,NULL),(5,'范围外',1,50,NULL)`);
      await targetSql(`INSERT INTO ${target} VALUES
        (9007199254740993,'范围内',99,1,${binary(reverse, '01')}),(3,'范围外',99,3,NULL),
        (4,'范围内',99,4,NULL),(5,'范围内',99,5,NULL),(6,'范围内',99,6,NULL),(7,'范围外',99,7,NULL)`);
      if (reverse) {
        await postgres.query(`ANALYZE ${qualified}`);
        const key = mysqlPostgresColumn({ name: 'id', type: 'BIGINT', typeName: 'BIGINT', binary: false,
          expression: '', typeSignature: '', allowsOmission: false }, { name: 'id' }, '20');
        const predicate = postgresSyncKeyPredicate([key]);
        const selected = 'pg_catalog.jsonb_array_elements($1::pg_catalog.jsonb) AS selected(encoded)';
        const from = `ONLY ${qualified} AS destination`;
        for (const statement of [`SELECT pg_catalog.count(*) FROM ${from} JOIN ${selected} ON ${predicate}`,
          `DELETE FROM ${from} USING ${selected} WHERE ${predicate}`]) {
          const explained = await postgres.query(`EXPLAIN (FORMAT JSON) ${statement}`, [JSON.stringify([['36']])]);
          const plan = JSON.stringify(explained.rows[0]['QUERY PLAN']);
          await info.attach(statement.startsWith('DELETE') ? 'PostgreSQL 删除计划' : 'PostgreSQL 删除预检计划',
            { body: plan, contentType: 'application/json' });
          expect(plan).toContain(`"Index Name":"${table}_pkey"`);
          expect(plan).toContain('"Index Cond"');
        }
      }
      const columns = reverse ? "id::text AS id, zone, active, amount::text AS amount, encode(payload,'hex') AS payload" :
        'CAST(id AS CHAR) AS id, zone, active, CAST(amount AS CHAR) AS amount, LOWER(HEX(payload)) AS payload';
      const fixtureScope = 'WHERE id < 10 OR id = 9007199254740993';
      const readTarget = async () => reverse ? (await postgres.query(`SELECT ${columns} FROM ${target} ${fixtureScope} ORDER BY ${qualified}.id`)).rows :
        (await mysql!.query(`SELECT ${columns} FROM ${target} ${fixtureScope} ORDER BY ${table}.id`))[0];
      const original = await readTarget();
      const dialog = await open(reverse);
      await dialog.getByLabel((reverse ? text.mysqlSource : text.source) + endpoint.table, { exact: true }).selectOption(source);
      await dialog.getByLabel((reverse ? text.postgresTarget : text.target) + endpoint.table, { exact: true }).selectOption(target);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(`${target} active ${text.targetField}`, { exact: true }).selectOption('');
      await dialog.getByText(text.compareKey, { exact: true }).click();
      await dialog.getByRole('checkbox', { name: 'id → id', exact: true }).check();
      for (const [label, field, value] of [[text.filter, 'active', '1'], [text.compareTargetFilter, 'zone', '范围内']]) {
        const heading = dialog.getByText(label, { exact: true });
        await heading.click();
        const form = heading.locator('..').locator('form.filter-rule-form');
        await form.getByLabel(zh.table.text009).selectOption(field);
        await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
        await form.getByLabel(zh.table.text011).fill(value);
        await form.locator('button[type="submit"]').click();
      }
      const comparison = dialog.getByRole('region', { name: text.comparisonTitle, exact: true });
      const compare = dialog.getByRole('button', { name: text.compareTarget, exact: true });
      const details = dialog.getByRole('region', { name: text.differenceDetails, exact: true });
      const rows = details.getByRole('table', { name: text.differenceRows, exact: true }).locator('tbody tr');
      const preview = dialog.getByRole('region', { name: text.compareSyncPreview, exact: true });
      const review = comparison.getByRole('button', { name: text.compareSyncPreview, exact: true });
      const apply = dialog.getByRole('button', { name: text.compareSyncApply, exact: true });
      const alert = dialog.getByRole('alert');
      const openDifferences = async () => {
        await compare.click();
        await comparison.getByRole('button', { name: text.openDifferences, exact: true }).click();
      };
      const select = async (side: 'source' | 'target' | 'changed', id: string) => {
        await details.getByLabel(text.differenceSide).selectOption(side);
        await rows.filter({ has: page.getByRole('cell', { name: id, exact: true }) }).getByRole('checkbox').check();
      };
      await openDifferences();
      await select('source', '3');
      await review.click();
      await expect(alert).toContainText('筛选范围外的匹配键');
      expect(await readTarget()).toEqual(original);

      await openDifferences();
      await select('target', '4');
      await review.click();
      await expect(alert).toContainText('匹配键已出现在来源');
      expect(await readTarget()).toEqual(original);

      await openDifferences();
      await select('changed', '5');
      await select('source', '2');
      await review.click();
      await expect(preview).toContainText(text.keyCounts({ inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }));
      await apply.click();
      await expect(alert).toContainText(/筛选范围失败.*本批记录均已回滚/);
      expect(await readTarget()).toEqual(original);

      const reviewEligible = async () => {
        await openDifferences();
        await select('changed', '9007199254740993');
        await select('source', '2');
        await select('target', '6');
        await review.click();
        await expect(preview).toContainText(text.compareSyncDeleteHint);
        await preview.getByLabel(text.replaceConfirmation, { exact: true }).fill(reverse ? name : mysqlDb);
      };
      await reviewEligible();
      await targetSql(`UPDATE ${target} SET zone='范围外' WHERE id=6`);
      const moved = await readTarget();
      await apply.click();
      await expect(alert).toContainText('目标表或核对范围内的原值已变化');
      expect(await readTarget()).toEqual(moved);
      await targetSql(`UPDATE ${target} SET zone='范围内' WHERE id=6`);

      await reviewEligible();
      await targetSql(`UPDATE ${target} SET amount=70 WHERE id=7`);
      await apply.click();
      await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.compareSyncWritten(2, 1));
      expect(await readTarget()).toEqual([
        { id: '2', zone: '范围内', active: 0, amount: '2.000', payload: 'a0' },
        { id: '3', zone: '范围外', active: 99, amount: '3.000', payload: null },
        { id: '4', zone: '范围内', active: 99, amount: '4.000', payload: null },
        { id: '5', zone: '范围内', active: 99, amount: '5.000', payload: null },
        { id: '7', zone: '范围外', active: 99, amount: '70.000', payload: null },
        { id: '9007199254740993', zone: '范围内', active: 99, amount: '9007199254740993.125', payload: '00ff' },
      ]);
      const largeScope = `SELECT COUNT(*) AS records FROM ${target} WHERE id BETWEEN 1000 AND 101000 AND zone='范围外' AND active=0 AND amount=0 AND payload IS NULL`;
      const bulk = reverse ? (await postgres.query(largeScope)).rows : (await mysql.query(largeScope))[0];
      expect((bulk as { records: number | string }[]).map(row => Number(row.records))).toEqual([100001]);
      expect(pageErrors).toEqual([]);
    } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
    finally { await Promise.allSettled([postgres.end(), mysql?.end()]); }
    await confirmOwnedDesktopExit(info);
  });
}

test('更换跨引擎清单的两端数据库，保留异名字段、业务键和来源筛选', async ({}, info) => {
  test.setTimeout(120000);
  const { name, mysqlDb, pgAlt, mysqlAlt, pg, network, open } = fixture(info);
  const origin = pg(name), originAlt = pg(pgAlt);
  let target: Awaited<ReturnType<typeof network>> | undefined, alternate: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await origin.connect(); await originAlt.connect();
    target = await network(mysqlDb); alternate = await network(mysqlAlt);
    for (const source of [origin, originAlt]) await source.query('CREATE TABLE public.route_feed (rid int PRIMARY KEY, sku int, title text, zone text)');
    await origin.query("INSERT INTO public.route_feed VALUES (1,8,'旧来源','保留')");
    await originAlt.query("INSERT INTO public.route_feed VALUES (2,8,'新来源','保留'),(3,9,'范围外','跳过')");
    const table = 'CREATE TABLE route_archive (id INT PRIMARY KEY, sku INT NOT NULL, UNIQUE KEY route_sku(sku)) ENGINE=InnoDB';
    for (const db of [target, alternate]) await db.query(table);
    await target.query('ALTER TABLE route_archive ADD COLUMN memo VARCHAR(64)');
    await target.query("INSERT INTO route_archive VALUES (70,8,'原库记录')");
    await alternate.query('INSERT INTO route_archive VALUES (80,8)');
    const dialog = await open();
    await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('merge');
    await dialog.getByLabel(text.source + endpoint.table, { exact: true }).selectOption('"public"."route_feed"');
    await dialog.getByLabel(text.target + endpoint.table, { exact: true }).selectOption('route_archive');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    const mappedId = dialog.getByLabel('route_archive rid ' + text.targetField, { exact: true });
    const mappedTitle = dialog.getByLabel('route_archive title ' + text.targetField, { exact: true });
    const key = dialog.getByLabel('route_archive ' + text.key, { exact: true });
    await mappedId.selectOption('id'); await mappedTitle.selectOption('memo'); await key.selectOption('route_sku');
    const filter = dialog.getByText(text.filter, { exact: true });
    await filter.click();
    const form = filter.locator('..').locator('form.filter-rule-form');
    await form.getByLabel(zh.table.text009).selectOption('zone');
    await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await form.getByLabel(zh.table.text011).fill('保留');
    await form.locator('button[type="submit"]').click();
    const preview = dialog.getByRole('region', { name: text.previewTransfer, exact: true });
    const previewButton = dialog.getByRole('button', { name: text.previewTransfer, exact: true });
    const apply = dialog.getByRole('button', { name: text.applyTransfer, exact: true });
    await previewButton.click();
    await expect(apply).toBeEnabled();
    const selectRoute = async () => {
      await dialog.getByRole('button', { name: text.rebindRoute, exact: true }).click();
      const route = dialog.getByRole('group', { name: text.rebindRoute, exact: true });
      await route.getByLabel(text.rebindSource + endpoint.database, { exact: true }).selectOption(pgAlt);
      await route.getByLabel(text.rebindTarget + endpoint.database, { exact: true }).selectOption(mysqlAlt);
      return route;
    };
    const route = await selectRoute();
    await route.getByRole('button', { name: text.checkRoute, exact: true }).click();
    await expect(route.getByRole('alert')).toContainText('memo');
    await expect(dialog.getByLabel(text.target + endpoint.database, { exact: true })).toHaveValue(mysqlDb);
    await expect(preview).toContainText('route_sku');
    await expect(apply).toBeDisabled();
    await route.getByRole('button', { name: text.cancelRoute, exact: true }).click();
    await expect(apply).toBeEnabled();

    await alternate.query('ALTER TABLE route_archive ADD COLUMN memo VARCHAR(64)');
    await (await selectRoute()).getByRole('button', { name: text.checkRoute, exact: true }).click();
    await expect(dialog.getByRole('status').filter({ hasText: text.routeChanged(1) })).toBeVisible();
    await expect(dialog.getByLabel(text.source + endpoint.database, { exact: true })).toHaveValue(pgAlt);
    await expect(dialog.getByLabel(text.target + endpoint.database, { exact: true })).toHaveValue(mysqlAlt);
    await expect(apply).toHaveCount(0);
    await expect(mappedId).toHaveValue('id'); await expect(mappedTitle).toHaveValue('memo'); await expect(key).toHaveValue('route_sku');
    await previewButton.click();
    await expect(preview).toContainText(text.sourceRows(1));
    await expect(preview).toContainText('route_sku · 新增 0 · 更新 1');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toBeVisible();
    expect((await alternate.query('SELECT id,sku,memo FROM route_archive ORDER BY id'))[0]).toEqual([{ id: 80, sku: 8, memo: '新来源' }]);
    expect((await target.query('SELECT id,sku,memo FROM route_archive ORDER BY id'))[0]).toEqual([{ id: 70, sku: 8, memo: '原库记录' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([origin.end(), originAlt.end(), target?.end(), alternate?.end()]); }
  await confirmOwnedDesktopExit(info);
});

test('换 PostgreSQL 目标时识别已有序列，恢复后保留待建表配置', async ({}, info) => {
  test.setTimeout(120000);
  const { name, mysqlDb, pgAlt, pg, network, open } = fixture(info);
  const target = pg(name), alternate = pg(pgAlt);
  let source: Awaited<ReturnType<typeof network>> | undefined;
  try {
    await target.connect(); await alternate.connect(); source = await network(mysqlDb);
    await source.query("CREATE TABLE rt_template (id INT PRIMARY KEY, title VARCHAR(30)) ENGINE=InnoDB");
    await source.query("INSERT INTO rt_template VALUES (121,'来源记录')");
    await alternate.query('CREATE SEQUENCE public.rt_copy');
    const dialog = await open(true);
    await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('create');
    await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption('rt_template');
    await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
    await dialog.getByLabel(text.targetTableName, { exact: true }).fill('rt_copy');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    const mapped = dialog.getByLabel('"public"."rt_copy" title ' + text.targetField, { exact: true });
    await mapped.fill('caption');
    const preview = dialog.getByRole('button', { name: text.previewTransfer, exact: true });
    const apply = dialog.getByRole('button', { name: text.applyTransfer, exact: true });
    await preview.click();
    await expect(apply).toBeEnabled();
    await dialog.getByRole('button', { name: text.rebindRoute, exact: true }).click();
    const route = dialog.getByRole('group', { name: text.rebindRoute, exact: true });
    await route.getByLabel(text.rebindTarget + endpoint.database, { exact: true }).selectOption(pgAlt);
    const switchRoute = route.getByRole('button', { name: text.checkRoute, exact: true });
    await switchRoute.click();
    await expect(route.getByRole('alert')).toContainText(text.routeTargetOccupied('"public"."rt_copy"'));
    await expect(dialog.getByLabel(text.postgresTarget + endpoint.database, { exact: true })).toHaveValue(name);
    expect((await alternate.query("SELECT relkind::text AS kind FROM pg_class WHERE relname='rt_copy'")).rows).toEqual([{ kind: 'S' }]);
    await alternate.query('DROP SEQUENCE public.rt_copy');
    await switchRoute.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.routeChanged(1) })).toBeVisible();
    await expect(mapped).toHaveValue('caption'); await expect(apply).toHaveCount(0);
    await preview.click(); await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.created(1, 1) })).toBeVisible();
    expect((await alternate.query('SELECT * FROM public.rt_copy')).rows).toEqual([{ id: 121, caption: '来源记录' }]);
    expect((await target.query("SELECT pg_catalog.to_regclass('public.rt_copy') AS relation")).rows).toEqual([{ relation: null }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([source?.end(), target.end(), alternate.end()]); }
  await confirmOwnedDesktopExit(info);
});
