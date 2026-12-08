import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import { PostgresStructureBatchDialog } from '../../src/renderer/components/PostgresStructureBatchDialog';
import { postgresStructureBatchZh as text } from '../../src/renderer/locales/postgresStructureBatch.zh-CN';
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

it('并行比较至多两对表，取消全部在途请求并保留完成结果', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const tables = ['甲', '乙', '丙', '丁', '戊'].map(name => '"public"."' + name + '"');
  const connections = [{ id: 'source', name: '来源' }, { id: 'target', name: '目标' }];
  const initial = {
    source: { connectionId: 'source', database: 'source_db', table: tables[0] },
    target: { connectionId: 'target', database: 'target_db', table: tables[0] },
  };
  const waiting = new Map<string, (reply: { differences: [] }) => void>();
  const cancelled: string[] = [];
  invoke.mockImplementation(async (command: string, input: { taskId: string; database?: string }) => {
    if (command === 'dataCompareProfiles.list') return [];
    if (command === 'postgres.compareData.catalogue') return input.database ? tables : ['source_db', 'target_db'];
    if (command === 'postgres.structureCompare.read')
      return new Promise(resolve => waiting.set(input.taskId, resolve));
    if (command === 'query.cancel') { cancelled.push(input.taskId); return; }
    throw Error('测试收到意外请求 ' + command);
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const click = async (label: string) => {
    const button = host.querySelectorAll('button').find(item => item.textContent === label);
    if (!button) throw Error('未找到按钮 ' + label);
    await act(async () => button.dispatchEvent(new MemoryEvent('click')));
  };
  const settle = async (tasks: string[]) => {
    await act(async () => {
      for (const task of tasks) {
        const resolve = waiting.get(task)!;
        waiting.delete(task);
        resolve({ differences: [] });
      }
    });
  };
  const ignore = () => undefined;
  try {
    await act(async () => root.render(<PostgresStructureBatchDialog connections={connections} initial={initial}
      onClose={ignore} onSingle={ignore} onDirtyChange={ignore} onRefresh={ignore} renderPair={ignore}/>));
    await click(text.load);
    await click(text.pairSame);
    await click(text.run);
    const first = [...waiting.keys()];
    expect(first).toHaveLength(2);
    await settle(first);
    const second = [...waiting.keys()];
    expect(second).toHaveLength(2);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(text.progress(2, 5));
    await click(text.stop);
    expect(cancelled).toEqual(second);
    await settle(second);
    expect(waiting.size).toBe(0);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(text.stopped);
    const results = host.querySelector('tbody')?.querySelectorAll('td').map(cell => cell.textContent) ?? [];
    expect(results.filter(value => value === text.same)).toHaveLength(2);
    expect(results.filter(value => value === text.pending)).toHaveLength(3);
  } finally {
    await act(async () => root.unmount());
  }
});
