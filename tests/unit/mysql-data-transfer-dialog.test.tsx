import { act } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryDocument, MemoryEvent, type MemoryNode } from '../fixtures/memory-dom';
import { MysqlDataTransferDialog } from '../../src/renderer/components/MysqlDataTransferDialog';
import { mysqlDataTransferZh as text } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../src/renderer/lib', () => ({ invoke, errorMessage: String, uid: () => '00000000-0000-4000-8000-000000000001' }));
const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
let document: ReturnType<typeof memoryDocument>, createRoot: typeof import('react-dom/client')['createRoot'], root: ReturnType<typeof createRoot> | undefined;
const connections = [
  { id: 'source', name: '源连接', group: '', color: '', dialect: 'mysql' as const, host: '127.0.0.1', port: 3306, user: 'test', database: 'source_db' },
  { id: 'target', name: '目标连接', group: '', color: '', dialect: 'mysql' as const, host: '127.0.0.1', port: 3306, user: 'test', database: 'target_db' },
];

beforeAll(async () => {
  document = memoryDocument(); (document as any).oninput = null;
  const create = document.createElement.bind(document);
  document.createElement = name => {
    const node = create(name);
    if (name === 'input') { let type = 'text'; Object.defineProperty(node, 'type', { configurable: true, get: () => type, set: value => { type = value; node.attributes.set('type', value); } }); node.type = 'text'; }
    if (name === 'option') Object.defineProperty(node, 'value', { configurable: true, get: () => node.attributes.get('value') ?? node.textContent, set: value => node.attributes.set('value', value) });
    if (name === 'select') { Object.defineProperty(node, 'options', { get: () => node.querySelectorAll('option') }); Object.defineProperty(node, 'value', { configurable: true, get: () => node.querySelectorAll('option').find(option => (option as MemoryNode & { selected?: boolean }).selected)?.value ?? '', set: value => { for (const option of node.querySelectorAll('option')) (option as MemoryNode & { selected?: boolean }).selected = option.value === value; } }); }
    const set = node.setAttribute.bind(node), remove = node.removeAttribute.bind(node); node.setAttribute = (key, value) => { set(key.toLowerCase(), value); if (key === 'disabled') node.disabled = true; if (key === 'type') node.type = value; }; node.removeAttribute = key => { remove(key.toLowerCase()); if (key === 'disabled') node.disabled = false; }; return node;
  };
  ({ createRoot } = await import('react-dom/client'));
});
beforeEach(() => { invoke.mockReset().mockImplementation(async command => command === 'mysql.backup.tables' ? ['orders', 'users', 'audit'] : undefined); });
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; document.body.textContent = ''; });
afterAll(() => { for (const [name, descriptor] of globals) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name); });

async function mount(names: string[] | Promise<string[]> = ['orders', 'users', 'audit']) {
  invoke.mockImplementation(async command => command === 'mysql.backup.tables' ? names : undefined);
  const host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host as unknown as Element);
  await act(async () => root!.render(<MysqlDataTransferDialog connections={connections} onClose={vi.fn()} onRefresh={vi.fn()} />));
  const source = document.querySelectorAll('select')[0]; source.value = 'source'; await act(async () => source.dispatchEvent(new MemoryEvent('change')));
  const load = document.querySelectorAll('button').find(button => button.textContent === text.load)!; await act(async () => load.dispatchEvent(new MemoryEvent('click')));
}
function deferred<T>() { let resolve!: (value: T) => void, reject!: (reason: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function button(label: string) { const value = document.querySelectorAll('button').find(node => node.textContent === label); if (!value) throw Error('缺少按钮：' + label); return value; }
function tableChecks() {
  const catalogue = document.querySelectorAll('fieldset').find(field => field.querySelector('legend')?.textContent.startsWith(text.tables));
  return catalogue?.querySelectorAll('input[type="checkbox"]') ?? [];
}
async function click(label: string) { const value = button(label); expect(value.disabled).toBe(false); await act(async () => value.dispatchEvent(new MemoryEvent('click'))); }

describe('MySQL／MariaDB 数据传输源表选择', () => {
  it('全选与清空只作用于已读取目录', async () => {
    await mount(); expect(tableChecks()).toHaveLength(3); expect(tableChecks().some(node => node.checked)).toBe(false); await click(text.selectAll); expect(tableChecks().every(node => node.checked)).toBe(true);
    const search = document.querySelector('input[type="search"]')!; search.value = 'orders'; await act(async () => search.dispatchEvent(new MemoryEvent('input'))); expect(tableChecks()).toHaveLength(1); expect(tableChecks()[0].checked).toBe(true);
    search.value = 'missing'; await act(async () => search.dispatchEvent(new MemoryEvent('input'))); expect(tableChecks()).toHaveLength(0); expect(document.body.textContent).toContain(text.noMatchingTables);
    search.value = ''; await act(async () => search.dispatchEvent(new MemoryEvent('input'))); expect(tableChecks()).toHaveLength(3); expect(tableChecks().every(node => node.checked)).toBe(true); await click(text.clearSelection); expect(tableChecks().some(node => node.checked)).toBe(false);
  });
  it('超过32张表时拒绝全选且不截断选择', async () => {
    const names = Array.from({ length: 33 }, (_, index) => 'table_' + index); await mount(names); await click(text.selectAll);
    expect(tableChecks().some(node => node.checked)).toBe(false); expect(document.body.textContent).toContain(text.tooManyTables(32));
    const search = document.querySelector('input[type="search"]')!; search.value = 'table_0'; await act(async () => search.dispatchEvent(new MemoryEvent('input'))); await click(text.selectAll);
    expect(tableChecks()).toHaveLength(1); expect(tableChecks()[0].checked).toBe(true);
  });
  it('筛选后全选合并隐藏选择，不覆盖原范围', async () => {
    await mount(); const checks = tableChecks(); checks[1].checked = true; await act(async () => checks[1].dispatchEvent(new MemoryEvent('click')));
    const search = document.querySelector('input[type="search"]')!; search.value = 'orders'; await act(async () => search.dispatchEvent(new MemoryEvent('input'))); await click(text.selectAll);
    search.value = ''; await act(async () => search.dispatchEvent(new MemoryEvent('input')));
    expect(tableChecks().map(node => node.checked)).toEqual([true, true, false]);
  });
  it('读取源表目录期间停止按钮发送当前任务编号', async () => {
    const pending = deferred<string[]>(); invoke.mockImplementation(async command => command === 'mysql.backup.tables' ? pending.promise : undefined);
    await mount(pending.promise); expect(button(text.stop).disabled).toBe(false); await click(text.stop);
    expect(invoke).toHaveBeenCalledWith('query.cancel', { taskId: '00000000-0000-4000-8000-000000000001' });
    await act(async () => pending.reject(Error('已取消')));
  });
});

it('全部逐表覆盖为建表时使用结构预览和建表确认', async () => {
  await mount(['orders']);
  const target = document.querySelectorAll('select')[1];
  target.value = 'target';
  await act(async () => target.dispatchEvent(new MemoryEvent('change')));
  await click(text.selectAll);
  const mode = document.querySelectorAll('select').find(node => !node.getAttribute('aria-label') &&
    node.querySelectorAll('option').some(option => option.value === 'append'))!;
  mode.value = 'append';
  await act(async () => mode.dispatchEvent(new MemoryEvent('change')));
  const override = document.querySelectorAll('select').find(node => node.getAttribute('aria-label') === text.tableModeFor('orders'))!;
  override.value = 'schema';
  await act(async () => override.dispatchEvent(new MemoryEvent('change')));
  invoke.mockImplementation(async command => command === 'mysql.dataTransfer.preview' ? {
    previewId: '00000000-0000-4000-8000-000000000002', sourceVersion: '8.4.11', targetVersion: '8.4.11',
    tables: [{ name: 'orders', sql: 'CREATE TABLE orders (id INT)', content: 'schema' }],
    reusedParents: [], foreignKeyStatements: [], verifyForeignKeysBeforeCommit: false,
  } : undefined);
  await click(text.preview);
  expect(invoke).toHaveBeenLastCalledWith('mysql.dataTransfer.preview', expect.objectContaining({
    content: 'append', tableContents: [{ table: 'orders', content: 'schema' }],
  }));
  expect(document.body.textContent).toContain(text.acknowledge);
  expect(document.body.textContent).not.toContain(text.appendAcknowledge);
});

it.each(['schema', 'syncViews'] as const)('%s 窗口选择目标排序规则，映射变更须重新预览', async content => {
  const source = { connectionId: 'source', database: 'source_db' };
  const target = { connectionId: 'target', database: 'target_db' };
  const choices = [{ charset: 'utf8mb4', sources: [{ collation: 'utf8mb4_0900_ai_ci', required: true }],
    targets: ['utf8mb4_bin', 'utf8mb4_unicode_ci'] }];
  const mapping = { charset: 'utf8mb4', sourceCollation: 'utf8mb4_0900_ai_ci', targetCollation: 'utf8mb4_unicode_ci' };
  const base = { previewId: '00000000-0000-4000-8000-000000000002', sourceVersion: '8.4.11', targetVersion: '11.4.13',
    tables: [], reusedParents: [], foreignKeyStatements: [], verifyForeignKeysBeforeCommit: false, collationChoices: choices };
  const sync = content === 'syncViews';
  const selection = sync ? { source, target, tables: [], views: ['orders'], synchronizeViews: true as const } : { source, target, tables: ['orders'] };
  const previewLabel = sync ? text.compareViews : text.preview, applyLabel = sync ? text.applyViews : text.apply;
  invoke.mockImplementation(async (command, input) => {
    if (command !== 'mysql.dataTransfer.preview') return;
    const sql = sync ? 'ALTER VIEW orders AS SELECT id FROM catalog' : 'CREATE TABLE orders (id INT)';
    return input.collationMappings ? { ...base, collationMappings: input.collationMappings, tables: [{ name: 'orders', sql }] } :
      { ...base, collationSelectionRequired: true };
  });
  const host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host as unknown as Element);
  await act(async () => root!.render(<MysqlDataTransferDialog connections={connections} initialStructure={selection}
    onClose={vi.fn()} onRefresh={vi.fn()} />));
  await click(previewLabel);
  expect(document.body.textContent).toContain(text.collationMappingMissing);
  expect(button(applyLabel).disabled).toBe(true);
  const label = text.collationChoice(mapping.charset, mapping.sourceCollation);
  const choose = () => document.querySelectorAll('select').find(node => node.getAttribute('aria-label') === label)!;
  const select = choose();
  select.value = mapping.targetCollation;
  await act(async () => select.dispatchEvent(new MemoryEvent('change')));
  expect(document.body.textContent).not.toContain(text.collationMappingMissing);
  await click(previewLabel);
  expect(invoke).toHaveBeenLastCalledWith('mysql.dataTransfer.preview', expect.objectContaining({
    source, target, content, tables: selection.tables, ...(selection.views ? { views: selection.views } : {}), collationMappings: [mapping],
  }));
  expect(document.body.textContent).toContain(sync ? text.collationViewAcknowledge : text.collationMappingAcknowledge);
  const updated = choose();
  updated.value = 'utf8mb4_bin';
  await act(async () => updated.dispatchEvent(new MemoryEvent('change')));
  expect(invoke).toHaveBeenLastCalledWith('mysql.dataTransfer.release', { previewId: base.previewId });
  expect(button(applyLabel).disabled).toBe(true);
});
