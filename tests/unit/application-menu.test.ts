import { describe, expect, it } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';
import { ApplicationMenu } from '../../src/main/applicationMenu';
import { uiCommandIds, uiMenuStateSchema, type UiCommandInvocation } from '../../src/shared/uiCommands';
import { validateCommand } from '../../src/shared/validation';

/** 仅使用原生模板端口，无窗口、操作系统输入、数据库或剪贴板。 */
function fixture(platform = 'win32') {
  let template: MenuItemConstructorOptions[] = [], available = true;
  const sent: UiCommandInvocation[] = [];
  const menu = new ApplicationMenu(platform, { replace: value => { template = value; }, send: value => sent.push(value), available: () => available });
  const find = (id: string, entries = template): MenuItemConstructorOptions | undefined => {
    for (const entry of entries) {
      if (entry.id === id) return entry;
      if (Array.isArray(entry.submenu)) { const found = find(id, entry.submenu); if (found) return found; }
    }
  };
  return { menu, sent, find, current: () => template, setAvailable: (value: boolean) => { available = value; } };
}

describe('原生菜单状态与原文档命令归属', () => {
  it('Windows固定七类，Mac保留应用菜单和编辑/窗口系统角色，没有未完成功能占位', () => {
    const windows = fixture();
    expect(windows.current().map(item => item.label)).toEqual(['文件', '编辑', '查看', '收藏夹', '工具', '窗口', '帮助']);
    expect(fixture('darwin').current().map(item => item.label)).toEqual(['tabrelio', '文件', '编辑', '查看', '收藏夹', '工具', '窗口', '帮助']);
    expect(windows.find('execute')?.enabled).toBe(false);
    expect(windows.find('backup-archive')).toMatchObject({ label: '打开数据库备份归档', enabled: false });
    expect(windows.find('postgres-table-backup')).toMatchObject({ label: 'PostgreSQL 多表备份', enabled: false });
    expect(windows.find('postgres-database-backup')).toMatchObject({ label: 'PostgreSQL 数据库备份', enabled: false });
    expect(windows.find('mysql-database-backup')).toMatchObject({ label: 'MySQL／MariaDB 数据库备份', enabled: false });
    expect(fixture('darwin').find('mysql-database-backup')).toMatchObject({ label: 'MySQL／MariaDB 数据库备份', enabled: false });
    const knownBackups = /"label":"(?:打开数据库备份归档|PostgreSQL 多表备份|PostgreSQL 数据库备份|MySQL／MariaDB 数据库备份)"/g;
    expect(JSON.stringify(windows.current()).replace(knownBackups, '')).not.toMatch(/BI|自动运行|用户管理|模型|备份/);
    const edit = windows.current().find(item => item.label === '编辑')!.submenu as MenuItemConstructorOptions[];
    expect(edit.filter(item => item.role).map(item => item.role)).toEqual(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']);
    expect(edit.filter(item => item.id?.startsWith('sql-')).map(item => [item.id, item.enabled])).toEqual([
      ['sql-find-selection', false], ['sql-replace-selection', false], ['sql-goto-line', false],
      ['sql-goto-bracket', false], ['sql-select-bracket', false], ['sql-toggle-comment', false],
      ['sql-toggle-block-comment', false], ['sql-uppercase', false], ['sql-lowercase', false],
      ['sql-selection-to-snippet', false], ['sql-clipboard-stack', false], ['sql-copy-quoted', false],
      ['sql-copy-current-statement', false], ['sql-copy-current-statement-quoted', false],
    ]);
    expect(windows.find('sql-toggle-comment')?.accelerator).toBe('CmdOrCtrl+/');
    expect(windows.find('sql-editor-zoom-in')).toMatchObject({ label: '放大当前 SQL 编辑器', enabled: false });
    expect(windows.find('sql-editor-zoom-in')?.accelerator).toBeUndefined();
    expect(windows.find('sql-editor-fold-block')).toMatchObject({ label: '折叠光标所在块', enabled: false });
    expect(fixture('darwin').find('sql-editor-unfold-all')).toMatchObject({ label: '展开当前编辑器中的全部块', enabled: false });
    const lines = edit.find(item => item.label === '行操作');
    expect(lines).toMatchObject({ enabled: false, submenu: [
      { id: 'sql-duplicate-lines', enabled: false }, { id: 'sql-move-lines-up', enabled: false },
      { id: 'sql-move-lines-down', enabled: false }, { id: 'sql-delete-lines', enabled: false },
      { id: 'sql-indent-lines', enabled: false }, { id: 'sql-outdent-lines', enabled: false },
    ] });
    expect(windows.find('sql-goto-line')).toMatchObject({ label: '跳到行／行列', accelerator: 'Ctrl+G' });
    expect(fixture('darwin').find('sql-goto-line')?.accelerator).toBe('Ctrl+G');
    expect(windows.find('select-current-statement')).toMatchObject({ label: '选中当前语句', enabled: false });
    expect(windows.find('open-current-statement-query')).toMatchObject({ label: '在新查询中打开当前语句', enabled: false });
    expect(windows.find('next-tab')?.accelerator).toBe('Control+Tab');
    expect(windows.find('previous-tab')?.accelerator).toBe('Control+Shift+Tab');
    const mac = fixture('darwin');
    expect(mac.find('next-tab')?.accelerator).toBe('Command+Shift+]');
    expect(mac.find('previous-tab')?.accelerator).toBe('Command+Shift+[');
    for (const platform of [windows, mac]) {
      expect(platform.find('last-used-tab')).toMatchObject({ label: '切换到上次使用的标签', accelerator: 'CmdOrCtrl+Shift+F6', enabled: false });
      expect(platform.find('find-query-receipts')).toMatchObject({ label: '查找执行回执', accelerator: 'CmdOrCtrl+Shift+F8', enabled: false });
      expect(platform.find('previous-query-result')).toMatchObject({ label: '上一组结果', accelerator: 'CmdOrCtrl+Shift+PageUp', enabled: false });
      expect(platform.find('next-query-result')).toMatchObject({ label: '下一组结果', accelerator: 'CmdOrCtrl+Shift+PageDown', enabled: false });
    }
  });

  it('状态仅控制白名单项，缺项禁用并在发出时携带准确修订', () => {
    const { menu, find, sent } = fixture();
    menu.update({ revision: 4, commands: [{ id: 'execute', enabled: true }, { id: 'focus-mode', enabled: true, checked: true }] });
    expect(find('execute')?.enabled).toBe(true);
    expect(find('stop')?.enabled).toBe(false);
    expect(find('focus-mode')).toMatchObject({ enabled: true, checked: true, type: 'checkbox' });
    Reflect.apply(find('execute')!.click!, undefined, []);
    Reflect.apply(find('stop')!.click!, undefined, []);
    expect(sent).toEqual([{ id: 'execute', revision: 4 }]);
  });

  it.each(['darwin', 'win32'] as const)('在 %s 原生菜单中发出 SQLite 跨引擎比较命令', platform => {
    const { menu, find, sent } = fixture(platform);
    menu.update({ revision: 4, commands: [{ id: 'sqlite-network-data-compare', enabled: true }] });
    expect(find('sqlite-network-data-compare')).toMatchObject({ label: '比较 SQLite 与网络数据库表数据', enabled: true });
    Reflect.apply(find('sqlite-network-data-compare')!.click!, undefined, []);
    expect(sent).toEqual([{ id: 'sqlite-network-data-compare', revision: 4 }]);
  });

  it('编辑器行号、匹配括号和局部引用的原生复选状态各自跟随当前工作区', () => {
    for (const platform of ['win32', 'darwin']) {
      const { menu, find, sent } = fixture(platform);
      menu.update({ revision: 7, commands: [
        { id: 'editor-line-numbers', enabled: true, checked: false },
        { id: 'editor-match-brackets', enabled: true, checked: true },
        { id: 'editor-local-references', enabled: true, checked: false },
      ] });
      expect(find('editor-line-numbers')).toMatchObject({ label: '显示行号', checked: false, type: 'checkbox' });
      expect(find('editor-match-brackets')).toMatchObject({ label: '高亮匹配括号', checked: true, type: 'checkbox' });
      expect(find('editor-local-references')).toMatchObject({ label: '高亮局部 SQL 引用', checked: false, type: 'checkbox' });
      Reflect.apply(find('editor-match-brackets')!.click!, undefined, []);
      Reflect.apply(find('editor-local-references')!.click!, undefined, []);
      expect(sent).toEqual([{ id: 'editor-match-brackets', revision: 7 }, { id: 'editor-local-references', revision: 7 }]);
    }
  });

  it('旧上下文、重导航后同值修订及退出均不能复活旧菜单动作', () => {
    const { menu, find, sent, setAvailable } = fixture();
    menu.update({ revision: 1, commands: [{ id: 'execute', enabled: true }] });
    const original = find('execute')!.click!;
    menu.update({ revision: 2, commands: [{ id: 'execute', enabled: true }] });
    Reflect.apply(original, undefined, []);
    expect(sent).toEqual([]);
    expect(() => menu.update({ revision: 1, commands: [] })).toThrow('过期');
    const beforeNavigation = find('execute')!.click!;
    menu.invalidate();
    expect(find('execute')!.enabled).toBe(false);
    menu.update({ revision: 2, commands: [{ id: 'execute', enabled: true }] });
    Reflect.apply(beforeNavigation, undefined, []);
    expect(sent).toEqual([]);
    setAvailable(false);
    Reflect.apply(find('execute')!.click!, undefined, []);
    expect(sent).toEqual([]);
    setAvailable(true);
    Reflect.apply(find('execute')!.click!, undefined, []);
    expect(sent).toEqual([{ id: 'execute', revision: 2 }]);
  });

  it('IPC拒绝未知命令、额外正文、重复项及非法修订，不携带数据库参数', () => {
    expect(new Set(uiCommandIds).size).toBe(uiCommandIds.length);
    expect(validateCommand('app.menuState', { revision: 0, commands: [] })).toEqual({ revision: 0, commands: [] });
    for (const revision of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1']) expect(uiMenuStateSchema.safeParse({ revision, commands: [] }).success).toBe(false);
    for (const input of [
      { revision: 0, commands: [{ id: 'execute-unknown', enabled: true }] },
      { revision: 0, commands: [{ id: 'execute', enabled: true, sql: '不应交付' }] },
      { revision: 0, commands: [{ id: 'execute', enabled: true }, { id: 'execute', enabled: false }] },
      { revision: 0, commands: [], connectionId: '不可扩展' }
    ]) expect(() => validateCommand('app.menuState', input)).toThrow();
  });
});
