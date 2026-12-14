import { access, mkdir, readFile } from 'node:fs/promises';
import type { Locator, TestInfo } from '@playwright/test';
import { structureCompareReportSchema, structureCompareReportZh as text } from '../../src/shared/structureCompareReport';
import { expect, ownedDesktopResources } from './desktop-fixture';

/** 取消和保存均操作原生文件授权入口，只将系统对话框定位到本例目录。 */
export async function saveStructureReport(review: Locator, info: TestInfo, cancelFirst = false) {
  const filePath = info.outputPath('结构差异.json');
  await mkdir(info.outputDir, { recursive: true });
  await ownedDesktopResources(info).application.evaluate(({ dialog, BrowserWindow }, input) => {
    const original = dialog.showSaveDialog;
    let cancel = input.cancelFirst;
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.SaveDialogOptions;
      if (!(args[0] instanceof BrowserWindow) || options.title !== input.title || options.defaultPath !== input.defaultName)
        throw Error('非本例结构报告保存对话框');
      if (cancel) { cancel = false; return { canceled: true, filePath: '' }; }
      dialog.showSaveDialog = original;
      return { canceled: false, filePath: input.filePath };
    }) as typeof original;
  }, { filePath, cancelFirst, title: text.save, defaultName: text.defaultName });
  const exportButton = review.getByRole('button', { name: text.save, exact: true });
  if (cancelFirst) {
    await exportButton.click();
    await expect(exportButton).toBeEnabled();
    await expect(access(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
  }
  await exportButton.click();
  await expect(review.getByText(/^已保存结构差异报告，包含 \d+ 项差异$/)).toBeVisible();
  return structureCompareReportSchema.parse(JSON.parse(await readFile(filePath, 'utf8')));
}
