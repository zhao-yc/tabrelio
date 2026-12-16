import { expect, type Locator } from '@playwright/test';
import { fileImportConflictZh as conflict } from '../../src/renderer/locales/fileImportConflict.zh-CN';
import { sqliteNetworkImportProfilesZh as profiles, sqliteTableImportZh as text } from '../../src/renderer/locales/sqliteTableImport.zh-CN';

/** 在原工具栏重开传输窗口。只有新检查才能恢复样本、JSONB 映射和匹配键。 */
export async function reopenSqliteNetworkImportProfile(dialog: Locator, reopen: () => Promise<void>, inspectLabel: string, mode: string) {
  const name = '每周归档';
  await dialog.getByText(profiles.title, { exact: true }).click();
  await dialog.getByLabel(profiles.name, { exact: true }).fill(name);
  await dialog.getByRole('button', { name: profiles.add, exact: true }).click();
  await expect(dialog.getByText(profiles.saved, { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: text.close, exact: true }).click();
  await dialog.getByRole('button', { name: text.discardClose, exact: true }).click();
  await expect(dialog).toBeHidden();
  await reopen();
  await dialog.getByText(profiles.title, { exact: true }).click();
  await dialog.getByLabel(profiles.select, { exact: true }).selectOption({ label: name });
  await dialog.getByRole('button', { name: profiles.apply, exact: true }).click();
  await expect(dialog.getByText(profiles.applied, { exact: true })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: text.mapping, exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: text.apply, exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: inspectLabel, exact: true }).click();
  await expect(dialog.getByText(profiles.rechecked, { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(dialog.getByLabel(text.kind('doc'), { exact: true })).toHaveValue('jsonb');
  await expect(dialog.getByLabel(conflict.mode, { exact: true })).toHaveValue(mode);
  await expect(dialog.getByLabel(conflict.key, { exact: true })).toHaveValue('primary');
}
