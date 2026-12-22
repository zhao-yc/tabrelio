import { expect, type Page } from '@playwright/test';
import { dataTransferReceiptZh as receipt } from '../../src/shared/dataTransferReceipt';
import { sqliteDataCompareZh as compare, sqliteDataSyncZh } from '../../src/shared/sqliteDataCompare';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { dataCompareProfilesZh } from '../../src/renderer/locales/dataCompareProfiles.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { navigationMenuItem } from './navigation-menu';

/** 已有表含一条无关记录。仅更新时缺少一条目标，补入后应按全部来源键核对。 */
export async function reviewKeyedTransfer(page: Page, side: 'sqlite' | 'network', fields: number, affected: 1 | 133) {
  const dialog = page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true });
  await expect(dialog.getByText(batch.existingSummary(134, affected, fields), { exact: true })).toBeVisible({ timeout: 25000 });
  await expect(dialog.getByLabel(batch.networkKeyRange, { exact: true })).toHaveValue(side);
  await expect(dialog.getByRole('checkbox', { name: mapping.key + ' id', exact: true })).toBeChecked();
  await expect(dialog.getByRole('button', { name: mapping.remove, exact: true })).toHaveCount(fields);
  await dialog.getByRole('button', { name: compare.run, exact: true }).click();
  const summary = dialog.getByRole('status').filter({ hasText: mapping.keyLabel });
  const missing = affected === 133 ? 1 : 0;
  await expect(summary).toContainText(`左侧行数 134 · 右侧行数 ${134 - missing}`, { timeout: 15000 });
  await expect(summary).toContainText(`仅左侧 ${missing} · 仅右侧 0`);
  await expect(dialog.getByRole('button', { name: sqliteDataSyncZh.preview, exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: batch.finishCreationReview, exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** 用本次创建的映射直接比较。来源多出一行，未保留来源条件时两侧行数会不一致。 */
export async function reviewCreatedTable(page: Page, direction: 'inbound' | 'postgresql' | 'mysql', rows: 0 | 133) {
  const dialog = page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true });
  const inbound = direction === 'inbound';
  const fields = inbound ? 7 : (direction === 'postgresql' ? 8 : 10) + (rows ? 0 : 1);
  await expect(dialog.getByText(batch.creationSummary(rows, fields), { exact: true })).toBeVisible({ timeout: 25000 });
  const run = dialog.getByRole('button', { name: compare.run, exact: true });
  const key = (column: string) => dialog.getByRole('checkbox', { name: mapping.key + ' ' + column, exact: true });
  const pairs = dialog.getByRole('row').filter({ has: page.getByRole('button', { name: mapping.remove, exact: true }) });
  await expect(pairs).toHaveCount(fields);
  if (inbound) {
    await expect(pairs.filter({ hasText: '备注' })).toContainText('memo');
    await expect(key('id')).toBeChecked();
  } else if (rows) {
    const first = direction === 'postgresql' ? 'picked' : 'label';
    await expect(pairs.nth(0)).toContainText(first);
    await expect(pairs.nth(1)).toContainText('source_id');
    await expect(key(first)).toBeChecked();
    await expect(key('id')).toBeChecked();
  } else {
    await expect(dialog.getByText(batch.creationNeedsKey, { exact: true })).toBeVisible();
    await expect(run).toBeDisabled();
    await key('id').check();
  }
  await run.click();
  const summary = dialog.getByRole('status').filter({ hasText: mapping.keyLabel });
  await expect(summary.or(dialog.getByRole('alert')).first()).toBeVisible({ timeout: 15000 });
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(summary).toContainText(`左侧行数 ${rows} · 右侧行数 ${rows}`);
  await expect(summary).toContainText('仅左侧 0 · 仅右侧 0');
  for (const action of [dataCompareProfilesZh.swap, batch.openTransferDraft, sqliteDataSyncZh.preview]) {
    await expect(dialog.getByRole('button', { name: action, exact: true })).toHaveCount(0);
  }
  await dialog.getByRole('button', { name: batch.finishCreationReview, exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** 重新加载后从任务中心绑定两端，历史记录本身不应预选匹配键或打开同步。 */
export async function openSqliteNetworkReceipt(page: Page, table: string) {
  await page.reload();
  await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
  const center = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true });
  const card = center.locator('article').filter({ has: page.locator('tr').filter({ hasText: table }).filter({ hasText: receipt.structures.created }) });
  await card.getByText(receipt.detail, { exact: true }).click();
  await card.getByRole('button', { name: receipt.review, exact: true }).click();
  const bind = page.getByRole('dialog', { name: receipt.review, exact: true });
  await bind.getByLabel(receipt.reviewSource, { exact: true }).selectOption({ index: 1 });
  await bind.getByLabel(receipt.reviewTarget, { exact: true }).selectOption({ index: 1 });
  await bind.getByRole('button', { name: receipt.openReview, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true });
  const run = dialog.getByRole('button', { name: compare.run, exact: true });
  await expect(dialog.getByRole('button', { name: dataCompareProfilesZh.swap, exact: true })).toHaveCount(0);
  await expect(run).toBeDisabled();
  return dialog;
}

/** 用当前目录配置回执未保存的异名字段及匹配键。 */
export async function compareSqliteNetworkReceipt(page: Page, table: string, fields: readonly [string, string][], key: string) {
  const dialog = await openSqliteNetworkReceipt(page, table);
  const run = dialog.getByRole('button', { name: compare.run, exact: true });
  for (const [source, target] of fields) {
    await dialog.getByLabel(mapping.source, { exact: true }).selectOption(source);
    await dialog.getByLabel(mapping.target, { exact: true }).selectOption(target);
    await dialog.getByRole('button', { name: mapping.add, exact: true }).click();
  }
  await dialog.getByRole('checkbox', { name: mapping.key + ' ' + key, exact: true }).check();
  await run.click();
  await expect(dialog.getByRole('status').filter({ hasText: mapping.keyLabel }).or(dialog.getByRole('alert')).first()).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: sqliteDataSyncZh.preview, exact: true })).toHaveCount(0);
  return dialog;
}

/** 在 SQLite 来源回执里保存异名配对，重开后先验证其他目标表看不到方案，再核对原目标。 */
export async function reopenSqliteSourceReceiptProfile(page: Page, table: string, otherTable: string) {
  const dialog = page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true });
  const text = dataCompareProfilesZh, name = 'SQLite 来源复核';
  const choices = dialog.getByLabel(text.select, { exact: true });
  await dialog.getByText(text.title, { exact: true }).click();
  await dialog.getByLabel(text.name, { exact: true }).fill(name);
  await dialog.getByRole('button', { name: text.add, exact: true }).click();
  await expect(dialog.getByText(text.saved, { exact: true })).toBeVisible();
  await openSqliteNetworkReceipt(page, otherTable);
  await dialog.getByText(text.title, { exact: true }).click();
  await expect(choices).toBeEnabled();
  await expect(choices.locator('option')).toHaveText([text.placeholder]);
  await openSqliteNetworkReceipt(page, table);
  await dialog.getByText(text.title, { exact: true }).click();
  await choices.selectOption(name);
  await dialog.getByRole('button', { name: text.apply, exact: true }).click();
  await expect(dialog.getByRole('checkbox', { name: mapping.key + ' id', exact: true })).toBeChecked();
  await expect(dialog.getByRole('row').filter({ hasText: 'source_id' })).toContainText('id');
  await dialog.getByRole('button', { name: compare.run, exact: true }).click();
  await expect(dialog.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('相同 133 · 仅左侧 1 · 仅右侧 0 · 字段值不同 0');
  for (const action of [text.swap, batch.openTransferDraft, sqliteDataSyncZh.preview]) {
    await expect(dialog.getByRole('button', { name: action, exact: true })).toHaveCount(0);
  }
}
