import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { mysqlDataTransferTableModes, type MysqlDataTransferTableContent } from '../../src/shared/mysqlDataTransfer';
import { useTransferBatchModes } from '../../src/renderer/components/TransferBatchModes';
import { transferModesZh as text } from '../../src/renderer/locales/transferBatchModes.zh-CN';
import { useWorkspace } from '../../src/renderer/store';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

it('同批的待建表、条件替换表和未保存字段分别处理，换连接版本后拒绝旧调整', async () => {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const document = memoryDocument(), apply = vi.fn();
  const initial = useWorkspace.getState().connectionVersions;
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  function TestForm() {
    const modes = useTransferBatchModes<MysqlDataTransferTableContent['content']>({
      family: 'mysql', source: { connectionId: 'modes-a', database: 'a' }, target: { connectionId: 'modes-b', database: 'b' },
      choices: mysqlDataTransferTableModes, batch: 'all', disabled: false, label: value => value, apply,
      rows: [{ source: '待建', target: '目标一', filtered: true }, { source: '已有', target: '目标二', mode: 'replaceRange', targetFiltered: true },
        { source: '编辑中', target: '目标三', mode: 'merge', editing: true }],
    });
    return <>{modes.button}{modes.dialog}</>;
  }
  function select(name: string) {
    return host.querySelectorAll('select').find(node => node.getAttribute('aria-label') === text.row(name));
  }
  async function change(name: string, value: string) {
    const field = select(name)!;
    await act(async () => { field.value = value; field.dispatchEvent(new MemoryEvent('change')); });
  }
  function button(label: string) {
    return host.querySelectorAll('button').find(node => node.textContent === label)!;
  }
  async function click(label: string) {
    await act(async () => { button(label).dispatchEvent(new MemoryEvent('click')); });
  }
  try {
    await act(async () => root.render(<TestForm/>));
    await click(text.open);
    expect(select('待建')!.options.map(option => option.textContent)).toEqual([text.inherit('all'), 'schema', 'all']);
    expect(select('已有')!.options.map(option => option.textContent)).toEqual(['append', 'merge', 'updateExisting', 'insertMissing', 'replace', 'replaceRange']);
    expect(select('编辑中')).toBeUndefined();
    await change('待建', 'schema');
    expect(host.textContent).toContain(text.paused);
    await change('已有', 'replace');
    expect(host.textContent).toContain(text.full(1));
    expect(host.textContent).toContain(text.clearRange);
    expect(button(text.apply).getAttribute('disabled')).not.toBeNull();
    await change('已有', 'merge');
    expect(host.textContent).not.toContain(text.full(1));
    await click(text.apply);
    expect(apply).toHaveBeenCalledWith(new Map([['待建', 'schema'], ['已有', 'merge']]));
    await click(text.open);
    await change('待建', 'schema');
    await act(async () => useWorkspace.getState().invalidateConnection('modes-b'));
    expect(host.textContent).toContain(text.stale);
    await click(text.apply);
    expect(apply).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
