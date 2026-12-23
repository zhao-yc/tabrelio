import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { useTransferInspection } from '../../src/renderer/components/TransferInspection';
import { transferImpactZh as text } from '../../src/renderer/locales/transferBatchImpact.zh-CN';
import { useWorkspace } from '../../src/renderer/store';
import { transferredTableComparison } from '../../src/renderer/transferDataCompare';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

const draw = vi.hoisted(() => vi.fn((_props: unknown) => '只读核对窗口'));
vi.mock('../../src/renderer/components/PairedDataCompareDialog', () => ({ PairedDataCompareDialog: draw }));

it('只允许打开当前请求的核对窗口，换连接后拒绝旧预览和迟到的结果，再次预览可以恢复', async () => {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const initial = useWorkspace.getState().connectionVersions;
  const document = memoryDocument(), resetApproval = vi.fn();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const source = { connectionId: 'inspection-left', database: 'l' }, target = { connectionId: 'inspection-right', database: 'r' };
  const row = { source: 'left', target: 'right', mode: 'whole' as const, filtered: false, inserted: 1, deleted: 2, updated: 0, skipped: 0 };
  const review = transferredTableComparison('mysql', source, target, [{ ...row,
    transferScope: { family: 'network', range: { targetRange: 'all' } } }])!;
  let current!: ReturnType<typeof useTransferInspection>;
  function Host({ id }: { id: string }) {
    current = useTransferInspection({ connections: [], id, busy: false, resetApproval });
    return <div>{current.dialog}</div>;
  }
  try {
    await act(async () => root.render(<Host id="first"/>));
    const finish = current.remember;
    await act(async () => useWorkspace.getState().invalidateConnection(target.connectionId));
    await act(async () => finish('first', review));
    expect(current.stale).toBe(true);
    expect(current.inspect).toBeUndefined();
    await act(async () => root.render(<Host id="second"/>));
    expect(current.inspect).toBeUndefined();
    await act(async () => current.remember('second', review));
    await act(async () => current.inspect!([row]));
    expect(resetApproval).toHaveBeenCalledOnce();
    expect(host.textContent).toContain('只读核对窗口');
    expect(draw.mock.calls.at(-1)?.[0]).toMatchObject({ readOnly: true, transferScopes: review.transferScopes });
    await act(async () => useWorkspace.getState().invalidateConnection(source.connectionId));
    expect(host.textContent).not.toContain('只读核对窗口');
    expect(host.textContent).toContain(text.stale);
    const back = host.querySelectorAll('button').find(button => button.textContent === text.back)!;
    await act(async () => { back.dispatchEvent(new MemoryEvent('click')); });
    expect(host.textContent).not.toContain(text.stale);
    expect(current.inspect).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
