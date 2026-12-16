import { expect, type Locator } from '@playwright/test';
import { sqliteOutboundTransferProfilesZh as profiles } from '../../src/renderer/locales/sqliteOutboundTransferProfiles.zh-CN';

export async function reloadSqliteOutboundProfile(dialog: Locator, close: () => Promise<void>, reopen: () => Promise<void>) {
  const name = '每周写入';
  await dialog.getByText(profiles.title, { exact: true }).click();
  await dialog.getByLabel(profiles.name, { exact: true }).fill(name);
  await dialog.getByRole('button', { name: profiles.add, exact: true }).click();
  await expect(dialog.getByText(profiles.saved, { exact: true })).toBeVisible();
  await close();
  await expect(dialog).toBeHidden();
  await reopen();
  await dialog.getByText(profiles.title, { exact: true }).click();
  await dialog.getByLabel(profiles.select, { exact: true }).selectOption({ label: name });
  await dialog.getByRole('button', { name: profiles.apply, exact: true }).click();
  await expect(dialog.getByText(profiles.applied, { exact: true })).toBeVisible();
}
