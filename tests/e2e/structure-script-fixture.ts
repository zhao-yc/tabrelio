import { access, mkdir, readFile } from 'node:fs/promises';
import type { Locator, TestInfo } from '@playwright/test';
import { structureScriptExportZh as text } from '../../src/shared/structureScriptExport';
import { expect, ownedDesktopResources } from './desktop-fixture';

// 仅替换本例应用的系统文件选择，仍走按钮、IPC 和实际文件写入。
export async function selectScriptPath(info: TestInfo, filename: string, cancelFirst = false) {
  const filePath = info.outputPath(filename);
  await mkdir(info.outputDir, { recursive: true });
  await setStructureScriptPath(info, filePath, cancelFirst);
  return filePath;
}

export async function setStructureScriptPath(info: TestInfo, filePath: string, cancelFirst = false) {
  await ownedDesktopResources(info).application.evaluate(({ dialog, BrowserWindow }, input) => {
    const original = dialog.showSaveDialog;
    let cancel = input.cancelFirst;
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      if (!(args[0] instanceof BrowserWindow) || (args[1] as Electron.SaveDialogOptions).defaultPath !== '结构同步.sql')
        throw Error('非本例结构同步保存对话框');
      if (cancel) { cancel = false; return { canceled: true, filePath: '' }; }
      dialog.showSaveDialog = original;
      return { canceled: false, filePath: input.filePath };
    }) as typeof original;
  }, { filePath, cancelFirst });
}

export async function saveSqliteStructureScript(review: Locator, info: TestInfo, filename: string, cancelFirst = false): Promise<string> {
  const path = await selectScriptPath(info, filename, cancelFirst);
  const save = review.getByRole('button', { name: text.exportSql, exact: true });
  if (cancelFirst) {
    await save.click();
    await expect(save).toBeEnabled();
    await expect(access(path)).rejects.toMatchObject({ code: 'ENOENT' });
  }
  await save.click();
  await expect(review.getByText(text.exportedSql(filename), { exact: true })).toBeVisible();
  return readFile(path, 'utf8');
}

export async function saveStructureScript(review: Locator, info: TestInfo, filename: string): Promise<string> {
  const preview = await review.locator('pre').innerText();
  const filePath = await selectScriptPath(info, filename);
  await review.getByRole('button', { name: text.exportSql, exact: true }).click();
  await expect(review.getByRole('status')).toHaveText(text.exportedSql(filename));
  const script = await readFile(filePath, 'utf8');
  expect(script).toContain(preview);
  return script;
}
