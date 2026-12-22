import { expect, type Page } from '@playwright/test';
import { dataTransferReceiptZh as receipt } from '../../src/shared/dataTransferReceipt';
import { sqliteDataCompareZh as compare, sqliteDataSyncZh } from '../../src/shared/sqliteDataCompare';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { dataCompareProfilesZh } from '../../src/renderer/locales/dataCompareProfiles.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { navigationMenuItem } from './navigation-menu';

/** 从任务中心重建比较，并用当前目录配置回执未保存的异名字段及匹配键。 */
export async function compareSqliteNetworkReceipt(page: Page, table: string, fields: readonly [string, string][], key: string) {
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
