import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { useTransferSplit } from '../../src/renderer/components/TransferBatchSplit';
import { transferSplitZh as text } from '../../src/renderer/locales/transferBatchSplit.zh-CN';
import { partitionTransfer, splitEntries } from '../../src/renderer/transferBatchSplit';
import { useWorkspace } from '../../src/renderer/store';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

const pairs = [{ source: '甲', target: 'copy' }, { source: 'COPY', target: '乙' }, { source: '丙', target: '丁' }];
const rows = [...pairs].reverse().map(pair => ({
  ...pair, mode: 'append' as const, inserted: 3, updated: 0, deleted: 0, skipped: 0, filtered: false,
}));

it('外键顺序与选择顺序均不改变配置顺序。同库时不能先覆盖另一批的来源', () => {
  const selected = new Set(['丙', '甲']);
  expect(partitionTransfer(pairs, rows, selected, true)).toBe('overlap');
  expect(partitionTransfer(pairs, rows, selected, false)).toEqual({
    current: [pairs[0], pairs[2]], pending: [pairs[1]], status: 'ready',
  });
  expect(partitionTransfer(pairs, rows, new Set(['COPY']), true)).toMatchObject({ current: [pairs[1]] });
  const drafts = pairs.map(pair => ({ ...pair, key: ['货号', '店铺'], filter: '华东' }));
  expect(splitEntries(drafts, [pairs[0], pairs[2]], entry => entry.source)[1]).toBe(drafts[2]);
  expect(splitEntries(drafts.slice(1), [pairs[0], pairs[2]], entry => entry.source)).toEqual([]);
  expect(splitEntries([...drafts].reverse(), pairs, entry => entry.source)).toEqual([]);
});

it('拒绝空批次、陌生选择、错配和被替换的表，绝不截取能够配对的一部分', () => {
  const selected = new Set(['甲']);
  expect(partitionTransfer(pairs, rows, new Set(), false)).toBe('size');
  expect(partitionTransfer(pairs, rows, new Set(pairs.map(pair => pair.source)), false)).toBe('size');
  expect(partitionTransfer(pairs, rows, new Set(['甲', '不存在']), false)).toBe('stale');
  expect(partitionTransfer(pairs, rows.slice(1), selected, false)).toBe('stale');
  expect(partitionTransfer(pairs, [rows[0], rows[1], rows[1]], selected, false)).toBe('stale');
  expect(partitionTransfer(pairs, [{ ...rows[0], target: '改名' }, ...rows.slice(1)], selected, false)).toBe('stale');
});

it('分批期间连接版本变化时拒绝应用，写入结果不明不能恢复或继续，迟到的成功回执也不能解除', async () => {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const document = memoryDocument(), reset = vi.fn(), advance = vi.fn();
  const initial = useWorkspace.getState().connectionVersions;
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  let group: ReturnType<typeof useTransferSplit>;
  function TestForm() {
    group = useTransferSplit();
    const controls = group.controls({ source: { connectionId: 'from', database: 'db' }, target: { connectionId: 'to', database: 'db' },
      id: '预览', pairs, rows, available: true, busy: false, reset, advance,
      profile: { kind: 'sqlite', configuration: { targetConnectionId: 'to',
        copy: { sourceConnectionId: 'from', mode: 'append', tables: pairs.map(({ source, target }) => ({ source, name: target })) } } } });
    return <>{controls.action}{controls.dialog}{controls.summary}</>;
  }
  const button = (label: string) => host.querySelectorAll('button').find(node => node.textContent === label);
  async function click(label: string) {
    await act(async () => { button(label)!.dispatchEvent(new MemoryEvent('click')); });
  }
  try {
    await act(async () => root.render(<TestForm/>));
    await click(text.open);
    await act(async () => useWorkspace.getState().invalidateConnection('to'));
    expect(host.textContent).toContain(text.stale);
    await click(text.apply);
    expect(reset).not.toHaveBeenCalled();
    await click(text.cancel);
    await click(text.open);
    const fields = host.querySelectorAll('input').filter(node => node.type === 'checkbox');
    await act(async () => { fields[0].checked = false; fields[0].dispatchEvent(new MemoryEvent('click')); });
    await act(async () => { const last = fields.at(-1)!; last.checked = true; last.dispatchEvent(new MemoryEvent('click')); });
    await click(text.apply);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(button(text.restore)).toBeDefined();
    await click(text.save);
    await act(async () => useWorkspace.getState().invalidateConnection('from'));
    expect(host.textContent).toContain(text.unavailable);
    await click(text.cancel);
    await act(async () => { group.settle('unknown'); group.settle('committed'); });
    expect(host.textContent).toContain(text.unknown);
    expect(button(text.restore)).toBeUndefined();
    expect(button(text.next)).toBeUndefined();
    expect(button(text.save)).toBeUndefined();
    expect(advance).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
