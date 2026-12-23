import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { StructureBackLabel, useTransferStructure } from '../../src/renderer/components/TransferStructure';
import { transferStructureZh as text } from '../../src/renderer/locales/transferStructure.zh-CN';
import { dataCompareBatchZh } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { useWorkspace } from '../../src/renderer/store';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

type Options = Parameters<typeof useTransferStructure>[0];
const origin = { connectionId: 'from', database: 'db' };
const row = { source: 'orders', target: '"归档"."明细.旧"', policy: '按键合并', keyed: true, updateOnly: false, replacing: false };

async function fixture() {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const document = memoryDocument();
  const initial = useWorkspace.getState().connectionVersions;
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const discardPreview = vi.fn(() => true), returned = vi.fn();
  const render = vi.fn<NonNullable<Options['render']>>((_batch, back) => <button onClick={back}><StructureBackLabel/></button>);
  const options: Options = {
    family: 'postgresql', connections: [{ id: 'from', name: '来源' }, { id: 'to', name: '目标' }],
    source: origin, target: { ...origin, connectionId: 'to' }, rows: [row], disabled: false, discardPreview, returned, render,
  };
  function Form({ changes }: { changes: Partial<Options> }) {
    const structure = useTransferStructure({ ...options, ...changes });
    return <><StructureBackLabel/>{structure.action}{structure.dialog}</>;
  }
  const button = (name: string) => host.querySelectorAll('button').find(item => item.textContent === name);
  return { host, discardPreview, returned, render, button,
    async show(changes: Partial<Options> = {}) { await act(async () => root.render(<Form changes={changes}/>)); },
    async click(name: string) { await act(async () => { button(name)!.dispatchEvent(new MemoryEvent('click')); }); },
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

it('取消保留预览，进入结构比较时只带入限定表名和数据库，返回通知只发一次', async () => {
  const f = await fixture();
  try {
    const source = { ...origin, table: 'orders' };
    const detail = { ...row, fields: [{ source: 'code', target: 'sku' }], explicitKey: { columns: ['sku'] } };
    await f.show({ source, rows: [detail] });
    expect(f.host.textContent).toContain(dataCompareBatchZh.backToDataComparison);
    await f.click(text.open);
    await f.click(text.cancel);
    expect(f.discardPreview).not.toHaveBeenCalled();
    await f.click(text.open);
    f.discardPreview.mockReturnValueOnce(false);
    await f.click(text.start);
    expect(f.render).not.toHaveBeenCalled();
    await f.click(text.start);
    expect(f.render.mock.calls[0][0]).toEqual({ family: 'postgresql', source: origin, target: { ...origin, connectionId: 'to' },
      pairs: [{ source: '"public"."orders"', target: row.target }] });
    await f.click(text.back);
    expect(f.returned).toHaveBeenCalledExactlyOnceWith(text.returned);
    expect(f.button(text.back)).toBeUndefined();
  } finally { await f.close(); }
});

it('排除自身和空目标，重复目标在规范化后仍须解除冲突，未保存字段禁止切换', async () => {
  const f = await fixture();
  try {
    await f.show({ rows: [] });
    expect(f.button(text.open)).toBeUndefined();
    await f.show({ editing: true });
    await f.click(text.open);
    expect(f.button(text.start)).toBeUndefined();
    await f.show({ target: origin, rows: [
      { ...row, target: '"public"."orders"' }, { ...row, target: '' },
      { ...row, target: 'archive' }, { ...row, source: 'other', target: '"public"."archive"' },
    ] });
    await f.click(text.open);
    expect(f.host.textContent).toContain(text.summary(2, 4));
    expect(f.host.textContent).toContain(text.conflict);
    await f.click(text.start);
    expect(f.discardPreview).not.toHaveBeenCalled();
    await f.click(text.clear);
    await f.click(text.start);
    expect(f.render).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

it('选择过程中连接失效、连接移除或传输方向发生变化时不得释放预览或打开旧表对', async () => {
  const f = await fixture();
  try {
    for (const updates of [undefined, { connections: [] }, { rows: [{ ...row, source: 'another' }] }]) {
      await f.show();
      await f.click(text.open);
      if (updates) await f.show(updates);
      else await act(async () => useWorkspace.getState().invalidateConnection('to'));
      expect(f.host.textContent).toContain(text.changed);
      await f.click(text.start);
      await f.click(text.cancel);
    }
    expect(f.discardPreview).not.toHaveBeenCalled();
    expect(f.render).not.toHaveBeenCalled();
  } finally { await f.close(); }
});
