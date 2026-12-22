import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import { DataCompareBatchColumnPicker } from '../../src/renderer/components/DataCompareBatchColumnPicker';
import { batchColumnsZh as text } from '../../src/renderer/locales/dataCompareBatchColumns.zh-CN';
import { batchKeysZh } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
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

it('字段跨页选择、只读核对与目录释放。失效或中途关闭后不派发后续读取，也不应用旧勾选', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const source = { connectionId: 'columns-left', database: 'main' }, target = { connectionId: 'columns-right', database: 'main' };
  const pairs = [{ source: '缺表', target: '迟到' }, { source: '原表', target: '对应表' }];
  const apply = vi.fn(), cancel = vi.fn();
  const initial = useWorkspace.getState().connectionVersions;
  const requests: string[] = [], released: string[] = [];
  let resume: (() => void) | undefined, hold = true;
  invoke.mockImplementation(async (command: string, input: { table: string; catalogueId: string }) => {
    if (command === 'sqlite.columns.release') { released.push(input.catalogueId); return; }
    if (command !== 'sqlite.columns.inspect') throw Error('不应执行 ' + command);
    requests.push(input.table);
    if (input.table === '缺表') throw Error('表已删除');
    if (input.table === '迟到' && hold) await new Promise<void>(resolve => { resume = resolve; });
    return { catalogueId: input.table, columns: [{ name: '编号', primaryKey: 1 },
      ...Array.from({ length: 27 }, (_, index) => ({ name: '属性' + index }))] };
  });
  const render = (key: number, current = pairs) => act(async () => root.render(<DataCompareBatchColumnPicker
    key={key} family="sqlite" source={source} target={target} pairs={current} fixed apply={apply} cancel={cancel}/>));
  const click = async (label: string) => {
    const button = host.querySelectorAll('button').find(node => node.textContent === label);
    if (!button) throw Error('缺少按钮 ' + label);
    await act(async () => { button.dispatchEvent(new MemoryEvent('click')); });
  };
  try {
    await render(1);
    expect(requests).toEqual(['缺表', '迟到']);
    await act(async () => root.render(null));
    await act(async () => resume!());
    expect(released).toEqual(['迟到']);
    expect(requests).toHaveLength(2);
    hold = false;
    await render(2);
    expect(host.textContent).toContain(text.fixed);
    expect(host.textContent).toContain('表已删除');
    expect(released).toEqual(['迟到', '迟到', '原表', '对应表']);
    expect(host.textContent).not.toContain('属性26');
    await click(text.next);
    expect(host.textContent).toContain('属性26');
    await click(text.all + '（27）');
    await click(text.selectAll);
    expect(host.textContent).toContain(text.summary(1, 1, 2));
    expect(host.textContent).toContain(text.keysOnly);
    await act(async () => useWorkspace.getState().invalidateConnection(target.connectionId));
    expect(host.textContent).toContain(batchKeysZh.changed);
    expect(host.textContent).not.toContain(text.apply);
    await render(3);
    await click(text.all + '（27）');
    await click(text.selectNew);
    await render(3, pairs.map(pair => ({ ...pair })));
    expect(host.textContent).toContain(batchKeysZh.changed);
    expect(apply).not.toHaveBeenCalled();
    await render(4);
    await click(text.all + '（27）');
    await click(text.selectAll);
    await click(text.apply);
    expect(apply).toHaveBeenCalledExactlyOnceWith([pairs[0], { ...pairs[1], mapping: [{ source: '编号', target: '编号', key: true }] }]);
    expect(apply.mock.calls[0][0][0]).toBe(pairs[0]);
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
  }
});
