import { access, mkdir, readFile } from 'node:fs/promises';
import type { Locator, TestInfo } from '@playwright/test';
import { structureCompareBatchReportSchema, structureCompareExtractSchema, structureCompareReportSchema, structureCompareReportZh as text } from '../../src/shared/structureCompareReport';
import { expect, ownedDesktopResources } from './desktop-fixture';

/** 取消和保存均操作原生文件授权入口，只将系统对话框定位到本例目录。 */
async function saveReport(review: Locator, info: TestInfo, title: string, defaultName: string, status: RegExp,
  cancelFirst: boolean, buttonLabel = title): Promise<unknown> {
  const filePath = info.outputPath(buttonLabel === title ? defaultName : buttonLabel + '.json');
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
  }, { filePath, cancelFirst, title, defaultName });
  const exportButton = review.getByRole('button', { name: buttonLabel, exact: true });
  if (cancelFirst) {
    await exportButton.click();
    await expect(exportButton).toBeEnabled();
    await expect(access(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
  }
  await exportButton.click();
  await expect(review.getByText(status)).toBeVisible();
  return JSON.parse(await readFile(filePath, 'utf8'));
}

export async function saveStructureReport(review: Locator, info: TestInfo, cancelFirst = false) {
  return structureCompareReportSchema.parse(await saveReport(review, info, text.save, text.defaultName, /^已保存结构差异报告，包含 \d+ 项差异$/, cancelFirst));
}

export async function saveStructureBatchReport(review: Locator, info: TestInfo, cancelFirst = false) {
  return structureCompareBatchReportSchema.parse(await saveReport(review, info, text.batchSave, text.batchName, /^已保存多对象结构差异报告，包含 \d+ 对对象$/, cancelFirst));
}

export async function saveStructureExtract(review: Locator, info: TestInfo, buttonLabel: string, cancelFirst = false) {
  return structureCompareExtractSchema.parse(await saveReport(review, info, text.extractSave, text.extractName,
    /^已保存结构差异选摘，包含 \d+ 对对象、\d+ 项差异$/, cancelFirst, buttonLabel));
}

/** 每次只授权本例原生保存产生的一个文件，取消后也要还原系统对话框。 */
export async function loadStructureFile(review: Locator, info: TestInfo, name?: string, buttonLabel: string = text.open) {
  await ownedDesktopResources(info).application.evaluate(({ dialog, BrowserWindow }, input) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = (async (...args: unknown[]) => {
      dialog.showOpenDialog = original;
      const options = args.at(-1) as Electron.OpenDialogOptions;
      if (!(args[0] instanceof BrowserWindow) || options.title !== input.title || options.properties?.join() !== 'openFile' ||
        options.filters?.[0].extensions.join() !== 'json') throw Error('非本例的单个结构差异文件选择');
      return { canceled: !input.path, filePaths: input.path ? [input.path] : [] };
    }) as typeof original;
  }, { path: name ? info.outputPath(name) : '', title: text.open });
  const open = review.getByRole('button', { name: buttonLabel, exact: true });
  await open.click();
  if (!name) await expect(open).toBeEnabled();
}
