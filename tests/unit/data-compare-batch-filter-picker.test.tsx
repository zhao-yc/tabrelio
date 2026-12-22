import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import { DataCompareBatchFilterPicker } from '../../src/renderer/components/DataCompareBatchFilterPicker';
import { batchFiltersZh as text } from '../../src/renderer/locales/dataCompareBatchFilters.zh-CN';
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

it('筛选目录只取列，单侧失败仍等另一侧释放。换连接或表对变化后，不再应用旧选择', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const source = { connectionId: 'filter-left', database: 'main' }, target = { connectionId: 'filter-right', database: 'main' };
  const filter = { column: '代号', targetColumn: '编号', value: { kind: 'text' as const, value: '区域甲' } };
  const pairs = [{ source: '失效', target: '迟到' }, { source: '原表', target: '右表', filter }, { source: '其他', target: '其他目标' }];
  const apply = vi.fn(), cancel = vi.fn();
  const initial = useWorkspace.getState().connectionVersions;
  const requested: string[] = [], released: string[] = [];
  let resume: (() => void) | undefined, hold = true;
  invoke.mockImplementation(async (command: string, input: { table: string; catalogueId: string }) => {
    if (command === 'sqlite.columns.release') { released.push(input.catalogueId); return; }
    if (command !== 'sqlite.columns.inspect') throw Error('筛选窗口不应执行此请求 ' + command);
    requested.push(input.table);
    if (input.table === '失效') throw Error('此表已删除');
    if (input.table === '迟到' && hold) await new Promise<void>(resolve => { resume = resolve; });
    return { catalogueId: input.table, columns: [{ name: input.table === '右表' ? '编号' : '代号' }] };
  });
  const render = (key: number, current = pairs) => act(async () => root.render(<DataCompareBatchFilterPicker key={key}
    family="sqlite" source={source} target={target} pairs={current} apply={apply} cancel={cancel}/>));
  const click = async (label: string) => {
    const button = host.querySelectorAll('button').find(node => node.textContent === label);
    if (!button) throw Error('缺少按钮 ' + label);
    await act(async () => { button.dispatchEvent(new MemoryEvent('click')); });
  };
  try {
    await render(1);
    expect(requested).toEqual(['失效', '迟到']);
    await act(async () => useWorkspace.getState().invalidateConnection(source.connectionId));
    await act(async () => resume!());
    expect(host.textContent).toContain(batchKeysZh.changed);
    expect(released).toEqual(['迟到']);
    expect(requested).toHaveLength(2);
    hold = false;
    await render(2);
    expect(host.textContent).toContain('此表已删除');
    expect(released).toEqual(['迟到', '迟到', '原表', '右表', '其他', '其他目标']);
    await click(text.copy);
    await click(text.selectNew);
    expect(host.textContent).toContain(text.summary(1, 1, 3));
    await render(2, pairs.map(pair => ({ ...pair })));
    expect(host.textContent).toContain(batchKeysZh.changed);
    expect(host.textContent).not.toContain(text.apply);
    expect(apply).not.toHaveBeenCalled();
    await render(3);
    await click(text.copy);
    await click(text.selectNew);
    await click(text.apply);
    expect(apply).toHaveBeenCalledExactlyOnceWith(new Map([[pairs[2], { column: '代号', value: filter.value }]]));
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
  }
});
