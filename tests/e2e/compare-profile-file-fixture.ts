import { mkdir, readFile } from 'node:fs/promises';
import type { ElectronApplication, Locator, TestInfo } from '@playwright/test';
import { compareProfileFileSchema, compareProfileFileZh as text } from '../../src/shared/dataCompareProfileFile';
import { expect } from './desktop-fixture';

/** 文件对话框只返回本例独占路径，导出、重新绑定和落库仍执行工作台原入口。 */
export async function roundTripCompareProfile(panel: Locator, application: ElectronApplication, info: TestInfo,
  options: { filename: string; savedName: string; importedName: string; sourceId: string; targetId: string }) {
  const filePath = info.outputPath(options.filename);
  await mkdir(info.outputDir, { recursive: true });
  await application.evaluate(({ BrowserWindow, dialog }, input) => {
    const { showSaveDialog, showOpenDialog } = dialog;
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      dialog.showSaveDialog = showSaveDialog;
      const request = args[1] as Electron.SaveDialogOptions;
      if (args[0] !== BrowserWindow.getAllWindows()[0] || request.title !== input.export || request.defaultPath !== input.defaultName)
        throw Error('非本例比较方案另存对话框');
      return { canceled: false, filePath: input.filePath };
    }) as typeof showSaveDialog;
    dialog.showOpenDialog = (async (...args: unknown[]) => {
      dialog.showOpenDialog = showOpenDialog;
      if (args[0] !== BrowserWindow.getAllWindows()[0] || (args[1] as Electron.OpenDialogOptions).title !== input.import)
        throw Error('非本例比较方案导入对话框');
      return { canceled: false, filePaths: [input.filePath] };
    }) as typeof showOpenDialog;
  }, { filePath, export: text.export, import: text.import, defaultName: text.defaultName });
  await panel.getByRole('button', { name: text.export, exact: true }).click();
  await expect(panel.getByText(text.exported(options.savedName), { exact: true })).toBeVisible();
  const saved = compareProfileFileSchema.parse(JSON.parse(await readFile(filePath, 'utf8')));
  await panel.getByRole('button', { name: text.import, exact: true }).click();
  const bind = panel.getByRole('group', { name: text.review, exact: true });
  const save = bind.getByRole('button', { name: text.save, exact: true });
  await expect(save).toBeDisabled();
  await bind.getByLabel(text.source, { exact: true }).selectOption(options.sourceId);
  await bind.getByLabel(text.target, { exact: true }).selectOption(options.targetId);
  await bind.getByLabel(text.name, { exact: true }).fill(options.importedName);
  await save.click();
  await expect(panel.getByText(text.imported(options.importedName), { exact: true })).toBeVisible();
  return saved;
}
