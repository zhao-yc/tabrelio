import { mkdir } from 'node:fs/promises';
import type { ElectronApplication, TestInfo } from '@playwright/test';
import { dataCompareReportZh as text } from '../../src/shared/dataCompareReport';

/** 只为所属窗口的差异报告返回本例专用路径。报告校验和文件落盘仍走原 IPC。 */
export async function setDataCompareReportPath(application: ElectronApplication, info: TestInfo, filename: string, defaultName: string, title: string = text.save) {
  const filePath = info.outputPath(filename);
  await mkdir(info.outputDir, { recursive: true });
  await application.evaluate(({ BrowserWindow, dialog }, input) => {
    const showSaveDialog = dialog.showSaveDialog;
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      dialog.showSaveDialog = showSaveDialog;
      const options = args[1] as Electron.SaveDialogOptions;
      if (args[0] !== BrowserWindow.getAllWindows()[0] || options.title !== input.title || options.defaultPath !== input.defaultName ||
          options.filters?.[0]?.extensions[0] !== 'json') throw Error('非本例差异报告另存对话框');
      return { canceled: false, filePath: input.filePath };
    }) as typeof showSaveDialog;
  }, { filePath, defaultName, title });
  return filePath;
}
