import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import { PostgresStructureBatchDialog } from '../../src/renderer/components/PostgresStructureBatchDialog';
import { postgresDirectoryCounterparts, postgresDirectoryDifferences } from '../../src/renderer/components/PostgresStructureCatalogueDifferences';
import { postgresStructureSelectionLimit, type PostgresStructureCatalogueObject } from '../../src/shared/postgresStructureCompare';
import { validateCommand } from '../../src/shared/validation';
import { postgresStructureBatchZh as text } from '../../src/renderer/locales/postgresStructureBatch.zh-CN';
import { structureBrowserZh as browser, structurePairsZh as recover } from '../../src/renderer/locales/structureReportBrowser.zh-CN';
import { captureStructureCompareBatch } from '../../src/renderer/structureCompareReport';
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

it('并行比较至多两对表，取消全部在途请求并保留完成结果', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const tables = ['甲', '乙', '丙', '丁', '戊'].map(name => '"public"."' + name + '"');
  const connections = [{ id: 'source', name: '来源' }, { id: 'target', name: '目标' }];
  const initial = {
    source: { connectionId: 'source', database: 'source_db', table: tables[0] },
    target: { connectionId: 'target', database: 'target_db', table: tables[0] },
  };
  const waiting = new Map<string, (reply: { differences: [] }) => void>();
  const cancelled: string[] = [];
  invoke.mockImplementation(async (command: string, input: { taskId: string; database?: string }) => {
    if (command === 'dataCompareProfiles.list') return [];
    if (command === 'postgres.compareData.catalogue') return input.database ? tables : ['source_db', 'target_db'];
    if (command === 'postgres.structureCompare.catalogue') return tables.map(name => ({ name, kind: 'table' }));
    if (command === 'postgres.structureCompare.read')
      return new Promise(resolve => waiting.set(input.taskId, resolve));
    if (command === 'query.cancel') { cancelled.push(input.taskId); return; }
    throw Error('测试收到意外请求 ' + command);
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const click = async (label: string) => {
    const button = host.querySelectorAll('button').find(item => item.textContent === label);
    if (!button) throw Error('未找到按钮 ' + label);
    await act(async () => button.dispatchEvent(new MemoryEvent('click')));
  };
  const settle = async (tasks: string[]) => {
    await act(async () => {
      for (const task of tasks) {
        const resolve = waiting.get(task)!;
        waiting.delete(task);
        resolve({ differences: [] });
      }
    });
  };
  const ignore = () => undefined;
  try {
    await act(async () => root.render(<PostgresStructureBatchDialog connections={connections} initial={initial}
      onClose={ignore} onSingle={ignore} onDirtyChange={ignore} onRefresh={ignore} renderPair={ignore}/>));
    await click(text.load);
    await click(text.pairSame);
    await click(text.run);
    const first = [...waiting.keys()];
    expect(first).toHaveLength(2);
    await settle(first);
    const second = [...waiting.keys()];
    expect(second).toHaveLength(2);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(text.progress(2, 5));
    await click(text.stop);
    expect(cancelled).toEqual(second);
    await settle(second);
    expect(waiting.size).toBe(0);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(text.stopped);
    const results = host.querySelector('tbody')?.querySelectorAll('td').map(cell => cell.textContent) ?? [];
    expect(results.filter(value => value === text.same)).toHaveLength(2);
    expect(results.filter(value => value === text.pending)).toHaveLength(3);
  } finally {
    await act(async () => root.unmount());
  }
});

it('选择结构报告期间目标连接已更换，迟到的配对不得替换原清单或启动比较', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const tables = ['"public"."original"', '"public"."orders"', '"public"."archive"'];
  const connections = [{ id: 'source', name: '来源' }, { id: 'target', name: '目标' }];
  const initial = {
    source: { connectionId: 'source', database: 'sales', table: tables[0] },
    target: { connectionId: 'target', database: 'backup', table: tables[0] },
  };
  const report = captureStructureCompareBatch('postgresql', [0], () => ({
    status: 'not-compared', object: 'table',
    source: { connection: '来源', database: 'sales', table: tables[1] },
    target: { connection: '目标', database: 'backup', table: tables[2] },
  }));
  let finishOpening!: () => void;
  const selected = new Promise<void>(resolve => { finishOpening = resolve; });
  const versions = useWorkspace.getState().connectionVersions;
  const reads: string[] = [];
  invoke.mockImplementation(async (command: string, input: { database?: string; source?: { table: string } }) => {
    if (command === 'dataCompareProfiles.list') return [];
    if (command === 'postgres.compareData.catalogue') return input.database ? tables : ['sales', 'backup'];
    if (command === 'postgres.structureCompare.catalogue') return tables.map(name => ({ name, kind: 'table' }));
    if (command === 'structureCompare.report.open') { await selected; return { name: '备份.json', report }; }
    if (command === 'postgres.structureCompare.read') { reads.push(input.source!.table); return { differences: [] }; }
    throw Error('测试收到意外请求 ' + command);
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const button = (name: string) => host.querySelectorAll('button').find(node => node.textContent === name)!;
  const click = (name: string) => act(async () => button(name).dispatchEvent(new MemoryEvent('click')));
  const ignore = () => undefined;
  try {
    await act(async () => root.render(<PostgresStructureBatchDialog connections={connections} initial={initial}
      onClose={ignore} onSingle={ignore} onDirtyChange={ignore} onRefresh={ignore} renderPair={ignore}/>));
    await click(text.load);
    await click(recover.open);
    await act(async () => { useWorkspace.setState({ connectionVersions: { ...versions, target: (versions.target ?? 0) + 1 } }); });
    await act(async () => { finishOpening(); });
    expect(host.textContent).toContain(recover.stale);
    expect(button(recover.choose).getAttribute('disabled')).not.toBeNull();
    expect(button(recover.run).getAttribute('disabled')).not.toBeNull();
    await click(recover.cancel);
    expect(reads).toEqual([]);
    await click(text.run);
    expect(reads).toEqual([tables[0]]);
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: versions });
  }
});

it('目录按限定名和类型区分配对、缺失和占用，并保留手动配对占用的方向', () => {
  const entry = (name: string, kind: PostgresStructureCatalogueObject['kind'] = 'table'): PostgresStructureCatalogueObject => ({ name, kind });
  const rows = postgresDirectoryDifferences([
    [entry('"public"."same"'), entry('"public"."feed"', 'view'), entry('"other"."source"'), entry('"public"."cross"'),
      entry('"public"."blocked"', 'view'), entry('"public"."manual"'), entry('"public"."only_source"')],
    [entry('"public"."same"'), entry('"public"."feed"', 'view'), entry('"public"."source"'), entry('"public"."cross"', 'view'),
      entry('"public"."blocked"', 'occupied'), entry('"public"."manual"'), entry('"public"."only_target"')],
  ], new Set(['"public"."manual"']), new Set(['"public"."only_target"']));
  expect(rows.matched.map(row => row.name)).toEqual(['"public"."same"', '"public"."feed"']);
  expect(rows.sourceOnly.map(row => row.name)).toEqual(['"other"."source"', '"public"."only_source"']);
  expect(rows.targetOnly.map(row => row.name)).toEqual(['"public"."source"']);
  expect(rows.conflicts).toEqual([
    { name: '"public"."cross"', source: 'table', target: 'view' },
    { name: '"public"."blocked"', source: 'view', target: 'occupied' },
  ]);
});

it('指定异名 schema 后仅匹配范围内的短名，并按目标限定名识别占用和已有配对', () => {
  const left: PostgresStructureCatalogueObject[] = [
    { name: '"源.库"."订单"', kind: 'table' }, { name: '"源.库"."摘要"', kind: 'view' },
    { name: '"源.库"."缺表"', kind: 'table' }, { name: '"源.库"."手动"', kind: 'table' },
    { name: '"public"."旁系"', kind: 'table' },
  ];
  const right: PostgresStructureCatalogueObject[] = [
    { name: '"目标""区"."订单"', kind: 'table' }, { name: '"目标""区"."摘要"', kind: 'occupied' },
    { name: '"目标""区"."手动"', kind: 'table' }, { name: '"目标""区"."仅目标"', kind: 'view' },
    { name: '"源.库"."缺表"', kind: 'table' },
  ];
  const schemas = { source: '源.库', target: '目标"区' };
  expect(postgresDirectoryCounterparts(left, schemas.source, schemas.target)).toEqual([
    '"目标""区"."订单"', '"目标""区"."摘要"', '"目标""区"."缺表"', '"目标""区"."手动"',
  ]);
  const rows = postgresDirectoryDifferences([left, right], new Set(), new Set(['"目标""区"."手动"']), schemas);
  expect(rows.matched).toEqual([{ name: '"源.库"."订单"', targetName: '"目标""区"."订单"', source: 'table', target: 'table' }]);
  expect(rows.sourceOnly.map(row => row.targetName)).toEqual(['"目标""区"."缺表"']);
  expect(rows.targetOnly.map(row => row.targetName)).toEqual(['"目标""区"."仅目标"']);
  expect(rows.conflicts.map(row => row.targetName)).toEqual(['"目标""区"."摘要"']);
});

it('批选中任一表超出差异数上限时整批保留清单', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const tables = ['"public"."a_small"', '"public"."b_large"'];
  const connections = [{ id: 'source', name: '来源' }, { id: 'target', name: '目标' }];
  const initial = {
    source: { connectionId: 'source', database: 'source_db', table: tables[0] },
    target: { connectionId: 'target', database: 'target_db', table: tables[0] },
  };
  invoke.mockImplementation(async (command: string, input: { database?: string; source?: { table: string } }) => {
    if (command === 'dataCompareProfiles.list') return [];
    if (command === 'postgres.compareData.catalogue') return input.database ? tables : ['source_db', 'target_db'];
    if (command === 'postgres.structureCompare.catalogue') return tables.map(name => ({ name, kind: 'table' }));
    if (command === 'postgres.structureCompare.read') {
      const count = input.source?.table === tables[0] ? 1 : postgresStructureSelectionLimit + 1;
      return { stamp: 'a'.repeat(64), differences: Array.from({ length: count }, (_, index) => {
        const name = 'field_' + index;
        return { id: JSON.stringify(['column', name]), category: 'column', name, source: 'text' };
      }) };
    }
    throw Error('测试收到意外请求 ' + command);
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const click = async (label: string) => {
    const button = host.querySelectorAll('button').find(item => item.textContent === label);
    if (!button) throw Error('未找到按钮 ' + label);
    await act(async () => button.dispatchEvent(new MemoryEvent('click')));
  };
  const ignore = () => undefined;
  try {
    await act(async () => root.render(<PostgresStructureBatchDialog connections={connections} initial={initial}
      onClose={ignore} onSingle={ignore} onDirtyChange={ignore} onRefresh={ignore} renderPair={ignore}/>));
    await click(text.load);
    await click(text.pairSame);
    await click(text.run);
    await click(text.selectFilteredDifferences);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(text.bulkSelectionLimit(tables[1], postgresStructureSelectionLimit));
    expect(host.textContent).toContain(text.selectedFilteredDifferences(0));
    expect(host.querySelectorAll('button').some(item => item.textContent === text.batchPlan)).toBe(false);
    await click(browser.open);
    await click(browser.selectAll);
    await click(browser.review);
    await click(browser.addSync);
    const detail = host.querySelector('[aria-label="' + browser.title + '"]');
    expect(detail?.querySelector('[role="alert"]')?.textContent).toContain(text.bulkSelectionLimit(tables[1], postgresStructureSelectionLimit));
    await click(browser.back);
    expect(host.textContent).toContain(text.selectedFilteredDifferences(0));
    expect(host.querySelectorAll('button').some(item => item.textContent === text.batchPlan)).toBe(false);
  } finally {
    await act(async () => root.unmount());
  }
});

it('名称占用查询只接受指定数据库中的普通 schema 限定名', () => {
  const scope = { connectionId: 'target', database: 'target_db' };
  expect(validateCommand('postgres.structureCompare.catalogue', scope)).toEqual(scope);
  expect(validateCommand('postgres.structureCompare.schemas', scope)).toEqual(scope);
  const scoped = { ...scope, schema: '归档.区' };
  expect(validateCommand('postgres.structureCompare.catalogue', scoped)).toEqual(scoped);
  expect(() => validateCommand('postgres.structureCompare.schemas', scoped)).toThrow();
  const request = { ...scope, occupiedNames: ['"public"."报表"'] };
  expect(validateCommand('postgres.structureCompare.catalogue', request)).toEqual(request);
  expect(() => validateCommand('postgres.structureCompare.catalogue', { ...request, schema: '归档.区' })).toThrow();
  expect(() => validateCommand('postgres.structureCompare.catalogue', { ...scope, schema: 'pg_catalog' })).toThrow();
  for (const invalid of [{ ...request, database: '' }, { ...request, occupiedNames: ['报表'] },
    { ...request, occupiedNames: ['"pg_catalog"."pg_class"'] }, { ...request, profile: {} }]) {
    expect(() => validateCommand('postgres.structureCompare.catalogue', invalid)).toThrow();
  }
});
