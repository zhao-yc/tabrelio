import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { ComparedStructure, useComparedRenames } from '../../src/renderer/components/ComparedStructure';
import { compareRenamesZh as text } from '../../src/renderer/locales/compareStructureRenames.zh-CN';
import { comparisonTableBatch } from '../../src/renderer/structureDataCompare';
import { useWorkspace } from '../../src/renderer/store';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

const { fields } = vi.hoisted(() => ({ fields: vi.fn() }));
vi.mock('../../src/renderer/dataCompareFields', () => ({ readDataCompareFields: fields }));

it('核对时保留原配对或换连接都不接收迟到目录，重新进入后只更新勾选表', async () => {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const initial = useWorkspace.getState().connectionVersions;
  const document = memoryDocument(), back = vi.fn();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const source = { connectionId: 'rename-left', database: 'source_db' }, target = { connectionId: 'rename-right', database: 'target_db' };
  const pairs = ['orders', 'lines'].map(name => ({
    source: name, target: name + '_archive', mapping: [{ source: 'code', target: 'old_code', key: true }],
  }));
  const batch = comparisonTableBatch('mysql', source, target, pairs)!;
  function Structure({ close }: { close(): void }) {
    const link = useComparedRenames('mysql', source, target);
    return <button onClick={() => {
      for (const pair of pairs) link?.verified(pair, pair.mapping);
      close();
    }}>完成同步</button>;
  }
  async function click(label: string) {
    const button = host.querySelectorAll('button').find(node => node.textContent === label)!;
    await act(async () => { button.dispatchEvent(new MemoryEvent('click')); });
  }
  async function mount(key: string) {
    await act(async () => root.render(<ComparedStructure key={key} batch={batch} pairs={pairs}
      render={(_, close) => <Structure close={close}/>} back={back}/>));
    await click('完成同步');
    expect(host.textContent).toContain(text.summary(2));
  }
  try {
    for (const mode of ['keep', 'reconnect']) {
      back.mockClear(); fields.mockReset();
      let finish!: (value: string[]) => void;
      fields.mockReturnValueOnce(new Promise<string[]>(resolve => { finish = resolve; }));
      await mount(mode);
      await click(text.apply);
      expect(host.textContent).toContain(text.checking);
      if (mode === 'keep') await click(text.keep);
      else await act(async () => useWorkspace.getState().invalidateConnection(target.connectionId));
      await act(async () => finish(['code']));
      expect(fields).toHaveBeenCalledOnce();
      if (mode === 'keep') expect(back).toHaveBeenCalledExactlyOnceWith();
      else {
        expect(host.textContent).toContain(text.stale);
        expect(back).not.toHaveBeenCalled();
      }
    }
    back.mockClear();
    fields.mockReset().mockResolvedValue(['code']);
    await mount('choose');
    await click(text.none);
    const checkbox = host.querySelectorAll('input').find(node => node.getAttribute('aria-label') === text.select('lines'))!;
    await act(async () => { checkbox.checked = true; checkbox.dispatchEvent(new MemoryEvent('click')); });
    expect(host.textContent).toContain(text.summary(1));
    await click(text.apply);
    expect(fields).toHaveBeenCalledTimes(2);
    expect(back).toHaveBeenCalledExactlyOnceWith({
      pairs: [pairs[0], { ...pairs[1], mapping: [{ source: 'code', target: 'code', key: true }] }],
      notice: text.updated(1),
    });
    expect(back.mock.calls[0][0].pairs[0]).toBe(pairs[0]);
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
