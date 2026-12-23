import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { useTransferProfileTables } from '../../src/renderer/components/TransferProfileTables';
import { transferProfileTablesZh as text } from '../../src/renderer/locales/transferProfileTables.zh-CN';
import { transferStructureZh as common } from '../../src/renderer/locales/transferStructure.zh-CN';
import { transferModesZh as modes } from '../../src/renderer/locales/transferBatchModes.zh-CN';
import { useWorkspace } from '../../src/renderer/store';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

type Options = Parameters<typeof useTransferProfileTables>[0];

async function fixture(content: 'merge' | 'replace' = 'merge') {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const document = memoryDocument();
  const initial = useWorkspace.getState().connectionVersions;
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const source = { connectionId: 'from', database: 'sales' }, target = { connectionId: 'to', database: 'store' };
  const configuration = { source, target, tables: ['orders', 'items'], content };
  const entry = { name: '订单', revision: 'revision' };
  const invoke = vi.fn(async () => configuration);
  Object.assign(window, { dbark: { invoke } });
  const tables = vi.fn<Options['tables']>(async () => ['orders', 'items']);
  const apply = vi.fn<Options['apply']>(async () => true), applied = vi.fn();
  function Form() {
    const picker = useTransferProfileTables({ kind: 'mysql', connections: [{ id: 'from', name: '来源' }, { id: 'to', name: '目标' }],
      tables, apply, target });
    return <><button onClick={() => picker.action.open(entry, applied)}>{picker.action.label}</button>{picker.dialog}</>;
  }
  await act(async () => root.render(<Form/>));
  const button = (name: string) => host.querySelectorAll('button').find(item => item.textContent === name)!;
  return { host, tables, invoke, configuration, entry, apply, applied, button,
    async click(name: string) { await act(async () => { button(name).dispatchEvent(new MemoryEvent('click')); }); },
    async close() {
      await act(async () => root.unmount());
      useWorkspace.setState({ connectionVersions: initial });
      for (const [name, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
}

it('取消目录读取并重新打开后，旧请求返回空目录不会覆盖新结果，整表替换须单独确认', async () => {
  const f = await fixture('replace');
  try {
    let release!: (value: string[]) => void;
    f.tables.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    await f.click(text.open);
    await f.click(common.cancel);
    await f.click(text.open);
    await act(async () => release([]));
    await f.click(text.pick);
    expect(f.host.textContent).toContain(modes.full(2));
    expect(f.button(text.apply).getAttribute('disabled')).not.toBeNull();
    await f.click(text.apply);
    await f.click(common.clear);
    expect(f.host.textContent).not.toContain(modes.full(2));
    expect(f.apply).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

it('采纳前重读同一方案修订，修订失效时不覆盖草稿或重置选择', async () => {
  const f = await fixture();
  try {
    await f.click(text.open);
    await f.click(text.pick);
    f.invoke.mockRejectedValueOnce(Error('方案已更新'));
    await f.click(text.apply);
    expect(f.invoke.mock.calls).toEqual(Array(2).fill(['mysqlDataTransferProfiles.read', { selected: f.entry }]));
    expect(f.host.textContent).toContain('方案已更新');
    expect(f.apply).not.toHaveBeenCalled();
    expect(f.applied).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

it('采纳等待中连接版本变化立即失效，重复点击不会重复读取或提交', async () => {
  const f = await fixture();
  try {
    await f.click(text.open);
    await f.click(text.pick);
    let finish!: () => void;
    f.apply.mockImplementationOnce(async (_, selection) => {
      await new Promise<void>(resolve => { finish = resolve; });
      return selection.current();
    });
    expect(f.button(text.apply).getAttribute('disabled')).toBeNull();
    await f.click(text.apply);
    await f.click(text.apply);
    expect(f.apply).toHaveBeenCalledOnce();
    await act(async () => {
      useWorkspace.setState(state => ({ connectionVersions: { ...state.connectionVersions, to: (state.connectionVersions.to ?? 0) + 1 } }));
      finish();
    });
    expect(f.host.textContent).toContain(text.changed);
    expect(f.applied).not.toHaveBeenCalled();
    expect(f.button(text.apply).getAttribute('disabled')).not.toBeNull();
  } finally { await f.close(); }
});
