import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import { DataCompareMapping } from '../../src/renderer/components/DataCompareMapping';
import { dataCompareMappingZh as text } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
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
