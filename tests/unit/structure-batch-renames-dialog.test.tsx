import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { useStructureBatchRenames } from '../../src/renderer/components/StructureBatchRenames';
import { batchRenamesZh as text } from '../../src/renderer/locales/structureBatchRenames.zh-CN';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

it('批填保留手工例外，容量不足时保留草稿，同名表重比后拒绝旧勾选', async () => {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const document = memoryDocument(), apply = vi.fn();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  function Form({ report }: { report: object }) {
    const names = useStructureBatchRenames({
      scope: [report], available: true, enabled: true, apply,
      collect: () => ['订单', '商品'].map(name => ({
        source: name, target: name, sources: ['code'], targets: ['old_code', 'legacy'], remaining: 2,
      })),
    });
    return <>{names.button}{names.dialog}</>;
  }
  const button = (label: string) => host.querySelectorAll('button').find(node => node.textContent === label)!;
  async function click(label: string) {
    await act(async () => { button(label).dispatchEvent(new MemoryEvent('click')); });
  }
  async function select(label: string, value: string) {
    const field = host.querySelectorAll('select').find(node => node.getAttribute('aria-label') === label)!;
    await act(async () => { field.value = value; field.dispatchEvent(new MemoryEvent('change')); });
  }
  try {
    await act(async () => root.render(<Form report={{}}/>));
    await click(text.title);
    await select(text.source, 'code');
    await select(text.before('商品'), 'legacy');
    await select(text.target, 'old_code');
    await click(text.fill(1));
    expect(host.textContent).toContain(text.summary(2, 2));
    apply.mockReturnValueOnce('超出本批容量');
    await click(text.apply);
    expect(host.textContent).toContain('超出本批容量');
    expect(apply).toHaveBeenCalledExactlyOnceWith(new Map([
      ['商品', [{ source: 'code', target: 'legacy' }]],
      ['订单', [{ source: 'code', target: 'old_code' }]],
    ]));
    await act(async () => root.render(<Form report={{}}/>));
    expect(host.textContent).toContain(text.stale);
    expect(button(text.apply).getAttribute('disabled')).not.toBeNull();
    await click(text.apply);
    expect(apply).toHaveBeenCalledOnce();
    await click(text.cancel);
    await click(text.title);
    expect(host.textContent).toContain(text.summary(0, 0));
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
