import mysql from 'mysql2/promise';
import { randomUUID } from 'node:crypto';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { structureSyncReceiptZh as receiptText } from '../../src/shared/structureSyncReceipt';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as single } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { schemaCompareBatchZh as text } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { structureDifferenceSearchZh as searchText } from '../../src/renderer/locales/structureDifferenceSearch.zh-CN';
import { dataCompareBatchZh as dataText } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveStructureBatchReport } from './structure-report-fixture';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_STRUCTURE_COMPARE_TRIGGERS !== '1', '需要隔离的 MySQL 和 MariaDB 回环实例');

test('批量预检共享依赖，依次同步表结构和触发器，并回读纯触发器批次', async ({}, info) => {
  test.setTimeout(105000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const dialect = process.env.DBARK_TRANSFER_DIALECT, password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_DEV_URL || process.env.DBARK_EXECUTABLE_PATH ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' || !/^[a-f0-9]{64}$/.test(password) ||
      (dialect !== 'mysql' && dialect !== 'mariadb') || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const databases = [sourceDb, targetDb], dialects = [dialect, dialect === 'mysql' ? 'mariadb' : 'mysql'] as const;
  const connect = (index: number) => mysql.createConnection({ host: '127.0.0.1', port: ports[index], database: databases[index],
    user: sourceDb, password, charset: 'utf8mb4_bin' });
  const source = await connect(0);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(1);
    for (const connection of [source, target]) {
      await connection.query("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'");
      for (const name of ['batch_audit', 'batch_first', 'batch_second', 'batch_notes'])
        await connection.query('CREATE TABLE ?? (id INT PRIMARY KEY) ENGINE=InnoDB', [name]);
    }
    await source.query("ALTER TABLE batch_notes COMMENT='该注释来自混合批次'");
    await source.query('CREATE TRIGGER batch_stamp_a AFTER INSERT ON batch_first FOR EACH ROW INSERT INTO batch_audit VALUES (NEW.id)');
    await source.query('CREATE TRIGGER batch_stamp_b AFTER INSERT ON batch_second FOR EACH ROW INSERT INTO batch_audit VALUES (NEW.id + 1)');
    const profiles: NetworkConnectionProfile[] = dialects.map((dialect, index) => ({ id: '', dialect, name: '批量结构 ' + dialect, group: '',
      color: '#123456', host: '127.0.0.1', port: ports[index], database: databases[index], user: sourceDb, password, rememberPassword: false }));
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const profile of profiles) saved.push((await window.dbark.invoke('connections.save', profile)).id);
      return saved;
    }, profiles);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    await page.getByRole('dialog', { name: single.title, exact: true }).getByRole('button', { name: text.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: text.title, exact: true });
    await batch.getByLabel(text.source + ' ' + single.connection, { exact: true }).selectOption(ids[0]);
    await batch.getByLabel(text.target + ' ' + single.connection, { exact: true }).selectOption(ids[1]);
    await batch.getByRole('button', { name: text.load, exact: true }).click();
    for (const name of ['batch_first', 'batch_second', 'batch_notes', 'batch_audit']) {
      await batch.getByLabel(text.sourceTable, { exact: true }).selectOption(name);
      await batch.getByLabel(text.targetTable, { exact: true }).selectOption(name);
      await batch.getByRole('button', { name: text.add, exact: true }).click();
    }
    const run = batch.getByRole('button', { name: text.run, exact: true });
    const select = batch.getByRole('button', { name: text.selectFilteredReviews, exact: true });
    const clear = batch.getByRole('button', { name: text.clearFilteredReviews, exact: true });
    const category = batch.getByLabel(text.reviewCategory, { exact: true });
    const differenceName = batch.getByLabel(searchText.name, { exact: true });
    const plan = batch.getByRole('button', { name: text.batchPlan, exact: true });
    const receipt = batch.getByRole('region', { name: text.batchReceipt, exact: true });
    const preview = async (mixed: boolean) => {
      await run.click();
      await expect.poll(async () => await batch.getByText(text.finished, { exact: true }).isVisible() ? text.finished :
        (await batch.getByRole('alert').allTextContents()).join('；'), { timeout: 15000 }).toBe(text.finished);
      if (!mixed) await batch.getByRole('checkbox', { name: text.reviewIncludeTargetOnly, exact: true }).check();
      await category.selectOption('triggers');
      await select.click();
      if (mixed) {
        await differenceName.fill(' STAMP_B ');
        await expect(batch.getByText(searchText.matches(1), { exact: false })).toBeVisible();
        await clear.click();
        await expect(clear).toBeDisabled();
        await select.click();
        await differenceName.fill('stamp_a');
        await expect(clear).toBeEnabled();
        await differenceName.fill('');
        await category.selectOption('tableOptions');
        await select.click();
      }
      await plan.click();
      const list = batch.getByRole('group', { name: text.batchTitle, exact: true });
      await expect(list.locator('ol summary')).toHaveText((mixed ? ['batch_notes', 'batch_first', 'batch_second'] : ['batch_first', 'batch_second'])
        .map(name => targetDb + '.' + name));
      await batch.getByLabel(text.batchConfirm, { exact: true }).fill(targetDb);
      await batch.getByRole('checkbox', { name: text.batchTriggerRisk, exact: true }).check();
    };
    const apply = batch.getByRole('button', { name: text.batchApply, exact: true });
    const targetComment = async () => (await target!.query("SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'batch_notes'"))[0];
    const targetTriggers = async () => (await target!.query('SELECT TRIGGER_NAME AS name FROM information_schema.TRIGGERS ' +
      "WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE IN ('batch_first','batch_second') ORDER BY TRIGGER_NAME"))[0];

    await run.click();
    await expect(batch.getByText(text.finished, { exact: true })).toBeVisible();
    const report = await saveStructureBatchReport(batch, info);
    expect(report.comparisons).toMatchObject([
      { status: 'compared', report: { source: { table: 'batch_first' }, differences: expect.arrayContaining([
        expect.objectContaining({ category: 'triggers', name: 'batch_stamp_a', status: 'added' }),
      ]) } },
      { status: 'compared', report: { source: { table: 'batch_second' } } },
      { status: 'compared', report: { source: { table: 'batch_notes' } } },
      { status: 'summary', reason: 'same', source: { table: 'batch_audit' }, counts: { added: 0, removed: 0, changed: 0, unknown: 0 } },
    ]);
    expect(await targetTriggers()).toEqual([]);
    expect(await targetComment()).toEqual([{ comment: '' }]);

    await preview(true);
    await target.query('ALTER TABLE batch_audit ADD COLUMN drift INT');
    await apply.click();
    await expect(receipt).toContainText('依赖表');
    await expect(batch.getByRole('button', { name: dataText.openFromStructure, exact: true })).toHaveCount(0);
    expect(await targetTriggers()).toEqual([]);
    expect(await targetComment()).toEqual([{ comment: '' }]);
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.structureSyncReceipt?.outcome === 'not-sent')).toMatchObject({ status: 'failed', structureSyncReceipt: {
      mode: 'batch', target: { connection: '批量结构 ' + dialects[1], database: targetDb, dialect: dialects[1] },
      tables: [{ stage: 'not-sent' }, { stage: 'not-sent' }, { stage: 'not-sent' }],
    } });

    await target.query('ALTER TABLE batch_audit DROP COLUMN drift');
    await preview(true);
    await apply.click();
    await expect.poll(async () => (await batch.getByRole('alert').allTextContents()).join('') ||
      (await receipt.allTextContents()).join('')).toContain(text.batchDone);
    expect(await targetComment()).toEqual([{ comment: '该注释来自混合批次' }]);
    expect(await targetTriggers()).toEqual([{ name: 'batch_stamp_a' }, { name: 'batch_stamp_b' }]);
    await source.query('INSERT INTO batch_notes VALUES (17)');
    await batch.getByRole('button', { name: dataText.openFromStructure, exact: true }).click();
    const data = page.getByRole('dialog', { name: dataText.title, exact: true });
    const results = data.getByRole('table', { name: dataText.result, exact: true });
    await expect(results.getByRole('row')).toHaveCount(4);
    await expect(results.getByRole('cell', { name: 'batch_audit', exact: true })).toHaveCount(0);
    await data.getByRole('button', { name: dataText.run, exact: true }).click();
    await expect(results.getByRole('row').filter({ has: page.getByRole('cell', { name: 'batch_notes', exact: true }) }))
      .toContainText(dataText.leftOnly + ' 1');
    await data.getByRole('button', { name: dataText.returnToStructure, exact: true }).click();
    await expect(receipt).toContainText(text.batchDone);
    await target.query('INSERT INTO batch_first VALUES (50)');
    await target.query('INSERT INTO batch_second VALUES (60)');
    expect((await target.query('SELECT id FROM batch_audit ORDER BY id'))[0]).toEqual([{ id: 50 }, { id: 61 }]);

    await source.query('DROP TRIGGER batch_stamp_a');
    await source.query('DROP TRIGGER batch_stamp_b');
    await preview(false);
    await target.query('CREATE TRIGGER batch_extra BEFORE INSERT ON batch_second FOR EACH ROW SET NEW.id = NEW.id');
    await apply.click();
    await expect(receipt).toContainText('触发器目录已变化');
    expect(await targetTriggers()).toEqual([{ name: 'batch_extra' }, { name: 'batch_stamp_a' }, { name: 'batch_stamp_b' }]);

    await target.query('DROP TRIGGER batch_extra');
    await preview(false);
    await apply.click();
    await expect(receipt).toContainText(text.batchDone);
    expect(await targetTriggers()).toEqual([]);
    expect((await target.query('SELECT id FROM batch_audit ORDER BY id'))[0]).toEqual([{ id: 50 }, { id: 61 }]);

    // 目标存量数据违反第二张表的新约束。真实回执须保留前表已提交的注释，并停在第三张表之前。
    await source.query("ALTER TABLE batch_first COMMENT='前表已经提交'");
    await source.query("ALTER TABLE batch_second ADD CONSTRAINT ck_batch_high CHECK (id > 100)");
    await source.query("ALTER TABLE batch_notes COMMENT='后表尚未执行'");
    const taskId = randomUUID();
    const previews = await page.evaluate(async ({ ids, databases, taskIds }) => {
      const entries = [['batch_first', 'tableOptions', 'COMMENT'], ['batch_second', 'checks', 'ck_batch_high'],
        ['batch_notes', 'tableOptions', 'COMMENT']] as const;
      const plans = [];
      for (const [index, [table, category, name]] of entries.entries()) {
        const report = await window.dbark.invoke('schema.compare', {
          taskId: taskIds[index], source: { connectionId: ids[0], database: databases[0], table },
          target: { connectionId: ids[1], database: databases[1], table },
        });
        const preview = await window.dbark.invoke('schema.comparePreview', {
          snapshotId: report.snapshotId, selections: [{ category, name }],
        });
        if (!preview.synchronization) throw Error('本例需要可执行的逐表预览');
        plans.push({ snapshotId: report.snapshotId, previewId: preview.synchronization.previewId });
      }
      return plans;
    }, { ids, databases, taskIds: Array.from({ length: 3 }, () => randomUUID()) });
    const execution = await page.evaluate(async input => {
      const ordered = await window.dbark.invoke('schema.compareBatchPlan', { target: input.target, plans: input.plans });
      return window.dbark.invoke('schema.compareBatchApply', { ...input, plans: ordered.plans });
    }, { taskId, target: { connectionId: ids[1], database: targetDb }, plans: previews, confirmation: targetDb, acknowledge: true as const });
    expect(execution).toMatchObject({ status: 'incomplete', tables: [
      { target: { table: 'batch_first' }, status: 'verified', changed: 1 },
      { target: { table: 'batch_second' }, status: 'rejected', changed: 0 },
      { target: { table: 'batch_notes' }, status: 'not-sent', changed: 0 },
    ] });
    expect((await target.query("SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='batch_first'"))[0])
      .toEqual([{ comment: '前表已经提交' }]);
    expect(await targetComment()).toEqual([{ comment: '该注释来自混合批次' }]);
    await page.reload();
    const saved = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task => task.id === taskId);
    expect(saved).toMatchObject({ status: 'failed', structureSyncReceipt: { outcome: 'incomplete', tables: [
      { table: 'batch_first', stage: 'verified', verified: 1, selected: 1, warnings: 0 },
      { table: 'batch_second', stage: 'rejected', verified: 0, selected: 1, warnings: null },
      { table: 'batch_notes', stage: 'not-sent', verified: 0, selected: 1, warnings: null },
    ] } });
    expect(JSON.stringify(saved)).not.toContain('前表已经提交');
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
    const entry = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true }).locator('article').filter({ hasText: receiptText.incomplete }).first();
    await entry.getByText(receiptText.detail, { exact: true }).click();
    await expect(entry.getByRole('row').filter({ hasText: 'batch_second' })).toContainText(receiptText.stages.rejected);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await target?.end(); await source.end(); }
  await confirmOwnedDesktopExit(info);
});
