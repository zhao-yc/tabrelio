import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';

/** 回放实际注入主进程的函数，只提供独立的调试事件、父进程和原生对话框端口。 */
function desktopDialogs(platform: 'darwin' | 'win32') {
  const text = readFileSync(new URL('../e2e/desktop-fixture.ts', import.meta.url), 'utf8');
  const tree = ts.createSourceFile('fixture.ts', text, ts.ScriptTarget.Latest, true);
  const fn = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'installDesktopDialogs');
  if (!fn) throw Error('缺少桌面对话框注入函数');
  const log = vi.fn(), stdout = vi.fn(() => { throw Error('测试运行器的输出管道已关闭'); });
  const host = { platform, ppid: 1024, kill: vi.fn((_pid: number, _signal: number) => true),
    getBuiltinModule(name: string) {
      expect(name).toBe('node:inspector');
      return { console: { log } };
    } };
  const original = vi.fn(async (..._args: unknown[]) => ({ response: 0, checkboxChecked: true }));
  const dialog = { showMessageBox: original };
  const code = ts.transpileModule(fn.getText(tree) + '\ninstallDesktopDialogs', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const install = runInNewContext(code, { process: host, console: { log: stdout } });
  install({ dialog }, []);
  install({ dialog }, [1, 1]);
  return { host, log, stdout, original, dialog };
}

it.each(['darwin', 'win32'] as const)('%s 运行器消失后恢复第一次保存的原生确认，禁止重放剩余退出回答', async platform => {
  const { host, log, stdout, original, dialog } = desktopDialogs(platform);
  const window = {}, options = { message: '退出确认' };
  await expect(dialog.showMessageBox(window, options)).resolves.toEqual({ response: 1, checkboxChecked: false });
  expect(log).toHaveBeenCalledWith('DBARK_E2E_DIALOG:{"message":"退出确认","response":1}');
  if (platform === 'darwin') host.ppid = 1;
  else host.kill.mockImplementation(() => { throw Object.assign(Error(), { code: 'ESRCH' }); });
  await expect(dialog.showMessageBox(window, options)).resolves.toEqual({ response: 0, checkboxChecked: true });
  expect(dialog.showMessageBox).toBe(original);
  expect(original).toHaveBeenCalledWith(window, options);
  expect(original.mock.contexts[0]).toBe(dialog);
  expect(log).toHaveBeenCalledOnce();
  expect(stdout).not.toHaveBeenCalled();
  if (platform === 'win32') expect(host.kill.mock.calls).toEqual([[1024, 0], [1024, 0]]);
  else expect(host.kill).not.toHaveBeenCalled();
});
