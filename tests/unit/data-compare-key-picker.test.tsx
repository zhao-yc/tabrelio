import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import { DataCompareMapping } from '../../src/renderer/components/DataCompareMapping';
import { DataCompareBatchKeyPicker } from '../../src/renderer/components/DataCompareBatchKeyPicker';
import { batchKeysZh as batch, dataCompareMappingZh as text } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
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

it('批量扫描跳过已设键表，单表失败不中断，连接失效或关闭后只归还目录，不再继续派发', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const apply = vi.fn(), cancel = vi.fn();
  const source = { connectionId: 'batch-left', database: 'main' }, target = { connectionId: 'batch-right', database: 'main' };
  const pairs = [
    { source: '原键', target: '原配对', mapping: [{ source: '旧', target: '旧', key: true }] },
    { source: '失效', target: '可用' }, { source: '左', target: '右' }, { source: '末表', target: '末表二' },
  ];
  const initial = useWorkspace.getState().connectionVersions;
  const pending: Array<(value: unknown) => void> = [];
  const names: string[] = [], released: string[] = [];
  let hold = true;
  invoke.mockReset().mockImplementation(async (command: string, input: { table: string; catalogueId: string }) => {
    switch (command) {
      case 'sqlite.columns.inspect':
        names.push(input.table);
        if (input.table === '失效') throw Error('该表已删除');
        return { catalogueId: input.table, columns: [{ name: 'id', primaryKey: 1 }, { name: 'price' }] };
      case 'sqlite.columns.release': return;
      case 'sqlite.indexes.inspect':
        if (hold && input.table === '右') return new Promise(resolve => pending.push(resolve));
        return { catalogueId: input.table, indexes: [] };
      case 'sqlite.indexes.release': released.push(input.catalogueId); return;
      default: throw Error('意外请求 ' + command);
    }
  });
  const render = (key: number) => act(async () => root.render(<DataCompareBatchKeyPicker key={key} family="sqlite"
    source={source} target={target} pairs={pairs} apply={apply} cancel={cancel}/>));
  try {
    await render(1);
    expect(host.textContent).toContain('该表已删除');
    expect(names).toEqual(['失效', '可用', '左', '右']);
    await act(async () => useWorkspace.getState().invalidateConnection(target.connectionId));
    expect(host.textContent).toContain(batch.changed);
    await act(async () => pending.shift()!({ catalogueId: '连接已变', indexes: [] }));
    expect(names).not.toContain('末表');
    await render(2);
    await act(async () => root.render(null));
    await act(async () => pending.shift()!({ catalogueId: '窗口已关', indexes: [] }));
    expect(names).not.toContain('末表');
    expect(released).toEqual(['可用', '左', '连接已变', '可用', '左', '窗口已关']);
    expect(apply).not.toHaveBeenCalled();
    hold = false;
    await render(3);
    expect(host.textContent).toContain(batch.summary(2, 3, 1));
    const button = host.querySelectorAll('button').find(item => item.textContent === batch.apply);
    await act(async () => button!.dispatchEvent(new MemoryEvent('click')));
    expect(apply).toHaveBeenCalledTimes(1);
    expect([...apply.mock.calls[0][0].keys()]).toEqual(pairs.slice(2));
    expect(names).not.toContain('原键');
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
    invoke.mockClear();
  }
});

it('延迟的索引回包不能越过换表或连接失效，单侧失败可重读，应用前不改字段', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const change = vi.fn();
  const source = { connectionId: 'a', database: 'main', table: '原表' };
  const pending: Array<(result: unknown) => void> = [];
  const initialVersions = useWorkspace.getState().connectionVersions;
  let turn = 0;
  invoke.mockImplementation(async (command: string, input: typeof source) => {
    switch (command) {
      case 'postgres.compareData.catalogue': return ['id', 'value'];
      case 'sqlite.columns.inspect': return { catalogueId: input.table, columns: [
        { name: 'id', primaryKey: 1, hidden: 0 }, { name: 'value', primaryKey: 0, hidden: 0 },
      ] };
      case 'sqlite.columns.release':
      case 'sqlite.indexes.release': return;
      case 'sqlite.indexes.inspect':
        if (turn < 2) return new Promise(resolve => pending.push(resolve));
        return { catalogueId: '本次', indexes: [] };
      case 'postgres.structure.read':
        if (turn === 2) throw Error('目标目录暂不可读');
        return { indexes: [], compareKeys: [{ name: '唯一索引', columns: ['value'] }] };
      default: throw Error('意外请求 ' + command);
    }
  });
  const render = async (table: string) => act(async () => root.render(<DataCompareMapping inline
    family="sqlite" targetFamily="postgresql" source={{ ...source, table }}
    target={{ connectionId: 'b', database: 'db', table: 'target' }} mapping={[]} disabled={false} change={change}/>));
  const click = async (label: string) => {
    const button = host.querySelectorAll('button').find(item => item.textContent === label);
    if (!button) throw Error('未找到按钮 ' + label);
    await act(async () => button.dispatchEvent(new MemoryEvent('click')));
  };
  try {
    await render('原表');
    expect(invoke.mock.calls.map(([command]) => command)).not.toContain('postgres.structure.read');
    await click(text.readKeys);
    expect(host.textContent).toContain(text.readingKeys);
    turn++;
    await render('同库另一表');
    await click(text.readKeys);
    await act(async () => useWorkspace.getState().invalidateConnection('b'));
    turn++;
    await click(text.readKeys);
    expect(host.textContent).toContain('目标目录暂不可读');
    expect(host.textContent).toContain(text.plan('id → id', 2));
    expect(pending).toHaveLength(2);
    await act(async () => pending.forEach((resolve, i) => resolve({ catalogueId: '旧' + i, indexes: [] })));
    expect(host.textContent).toContain('目标目录暂不可读');
    expect(host.textContent).not.toContain('唯一索引');
    expect(invoke.mock.calls.filter(([command]) => command === 'sqlite.indexes.release').map(([, input]) => input.catalogueId).sort())
      .toEqual(['旧0', '旧1', '本次']);
    turn++;
    await click(text.refresh);
    expect(host.textContent).not.toContain('目标目录暂不可读');
    expect(host.textContent).toContain('唯一索引');
    await click(text.foldKeys);
    expect(host.textContent).not.toContain(text.includeNames);
    expect(change).not.toHaveBeenCalled();
    await click(text.readKeys);
    await click(text.useKey);
    expect(change).toHaveBeenCalledExactlyOnceWith([
      { source: 'id', target: 'id', key: true }, { source: 'value', target: 'value', key: false },
    ]);
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initialVersions });
  }
});
