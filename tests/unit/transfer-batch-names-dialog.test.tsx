import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { useTransferBatchNames } from '../../src/renderer/components/TransferBatchNames';
import { transferNamesZh as text } from '../../src/renderer/locales/transferBatchNames.zh-CN';
import { useWorkspace } from '../../src/renderer/store';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../src/renderer/lib', async original => ({ ...await original<typeof import('../../src/renderer/lib')>(), invoke }));

it('取消只停止本次目录读取，迟到的结果、失效连接和失败重查都不能批准改名', async () => {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const initial = useWorkspace.getState().connectionVersions;
  const document = memoryDocument(), apply = vi.fn();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const waiting: { taskId: string; finish(items: unknown[]): void }[] = [];
  const cancelled: string[] = [];
  invoke.mockImplementation(async (command: string, input: { taskId: string; occupiedNames?: string[] }) => {
    if (command === 'query.cancel') { cancelled.push(input.taskId); return; }
    if (command !== 'mysql.schemaCompare.catalogue') throw Error('检查名称不应该执行 ' + command);
    expect(input.occupiedNames).toEqual(['orders', 'totals']);
    return new Promise(resolve => waiting.push({ taskId: input.taskId, finish: resolve }));
  });
  function Form() {
    const names = useTransferBatchNames({
      family: 'mysql', source: { connectionId: 'from', database: 'a' }, target: { connectionId: 'to', database: 'b' },
      rows: [{ source: 'orders', name: 'order_archive' }, { source: 'totals', name: 'totals', view: true }],
      reserved: ['existing'], disabled: false, apply,
    });
    return <>{names.button}{names.dialog}</>;
  }
  const button = (label: string) => host.querySelectorAll('button').find(node => node.textContent === label)!;
  async function click(label: string) {
    await act(async () => { button(label).dispatchEvent(new MemoryEvent('click')); });
  }
  async function start() {
    await click(text.open);
    await click(text.matches(2));
    await click(text.check);
    expect(host.textContent).toContain(text.checking);
  }
  try {
    await act(async () => root.render(<Form/>));
    await start();
    await click(text.cancel);
    expect(cancelled).toEqual([waiting[0].taskId]);
    await start();
    expect(waiting[1].taskId).not.toBe(waiting[0].taskId);
    await act(async () => waiting[0].finish([]));
    expect(button(text.apply).getAttribute('disabled')).not.toBeNull();
    await act(async () => waiting[1].finish([]));
    expect(button(text.apply).getAttribute('disabled')).toBeNull();
    invoke.mockRejectedValueOnce(Error('目标目录暂时不可用'));
    await click(text.check);
    expect(host.textContent).toContain('目标目录暂时不可用');
    expect(button(text.apply).getAttribute('disabled')).not.toBeNull();
    await click(text.check);
    await act(async () => useWorkspace.getState().invalidateConnection('to'));
    await act(async () => waiting[2].finish([]));
    expect(host.textContent).toContain(text.stale);
    await click(text.apply);
    expect(apply).not.toHaveBeenCalled();
    await click(text.cancel);
    await start();
    await act(async () => waiting[3].finish([]));
    await click(text.apply);
    expect(apply).toHaveBeenCalledExactlyOnceWith(new Map([['orders', { name: 'orders', schema: undefined }]]));
    expect(cancelled).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
