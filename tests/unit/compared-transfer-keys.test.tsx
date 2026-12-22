import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import { useComparedTransferKeys } from '../../src/renderer/components/ComparedTransferKeys';
import { dataCompareBatchZh as batch, keyedTransferZh as text } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { useWorkspace } from '../../src/renderer/store';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../src/renderer/lib', async original => ({ ...await original<typeof import('../../src/renderer/lib')>(), invoke }));
const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
  .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
afterAll(() => {
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

it('按键核对只读取目录。取消、连接失效和部分读取失败均不能生成草稿或追加写入', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const source = { connectionId: 'key-left', database: 'main' as const }, target = { connectionId: 'key-right', database: 'main' as const };
  const pairs = [{ source: '甲', target: '乙' }, { source: '丙', target: '丁' }];
  const open = vi.fn(), initial = useWorkspace.getState().connectionVersions;
  function TestPage() {
    const keys = useComparedTransferKeys(open);
    return keys.review ?? <button onClick={() => keys.check({ family: 'sqlite', source, target, pairs })}>{text.open}</button>;
  }
  let resume: (() => void) | undefined, hold = true, missing = true;
  const calls: string[] = [];
  invoke.mockImplementation(async (command: string, input: { table: string; sqliteTransferKeys?: true }) => {
    if (command !== 'metadata.tableElements') throw Error('意外的请求 ' + command);
    calls.push(input.table + (input.sqliteTransferKeys ? '键' : ''));
    if (input.table === '甲' && hold) await new Promise<void>(resolve => { resume = resolve; });
    if (input.table === '丁' && missing) throw Error('表已移除');
    return { columns: [{ name: 'id', primary: true }] };
  });
  const click = async (name: string) => {
    const button = host.querySelectorAll('button').find(item => item.textContent === name);
    if (!button) throw Error('未找到按钮 ' + name);
    await act(async () => { button.dispatchEvent(new MemoryEvent('click')); });
  };
  try {
    await act(async () => root.render(<TestPage/>));
    await click(text.open);
    await click(batch.backToDataComparison);
    await act(async () => resume!());
    expect(calls).toEqual(['甲']);
    await click(text.open);
    await act(async () => useWorkspace.getState().invalidateConnection(target.connectionId));
    await act(async () => resume!());
    expect(host.textContent).toContain(text.stale);
    expect(calls).toEqual(['甲', '甲']);
    await click(batch.backToDataComparison);
    hold = false;
    await click(text.open);
    expect(host.textContent).toContain('表已移除');
    expect(host.textContent).toContain(text.progress(2, 2, 1));
    expect(calls.slice(-4)).toEqual(['甲', '乙键', '丙', '丁键']);
    await click(text.create);
    expect(open).not.toHaveBeenCalled();
    await click(text.excludeUnmatched);
    expect(host.textContent).toContain(text.inclusion(1, 2));
    await click(text.all);
    expect(host.textContent).toContain(text.blocked);
    await click(text.create);
    expect(open).not.toHaveBeenCalled();
    await click(text.excludeUnmatched);
    await click(text.create);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0].configuration.copy.tables).toMatchObject([{ source: '甲', name: '乙' }]);
    open.mockClear();
    await click(text.open);
    await click(batch.backToDataComparison);
    missing = false;
    await click(text.open);
    await click(text.create);
    expect(open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ family: 'sqlite',
      configuration: expect.objectContaining({ copy: expect.objectContaining({ mode: 'merge' }) }) }));
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
  }
});
