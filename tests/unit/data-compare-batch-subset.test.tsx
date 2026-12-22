import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import type { ComparePair } from '../../src/shared/dataCompareBatch';
import { orderedSubset, resetSubsetResults, subsetLimit, subsetMatches, subsetStatus,
  type BatchPairResult, type SubsetView } from '../../src/renderer/dataCompareBatchSubset';
import { DataCompareBatchSubset } from '../../src/renderer/components/DataCompareBatchSubset';
import { subsetZh as text } from '../../src/renderer/locales/dataCompareBatchSubset.zh-CN';
import { keyedTransferZh } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { syncPolicyZh as policy } from '../../src/renderer/locales/dataCompareBatchPolicy.zh-CN';
import { useWorkspace } from '../../src/renderer/store';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

const first: ComparePair = { source: '"地区.一"."订单"', target: '"public"."Orders"', syncActions: ['insert'] };
const second: ComparePair = { source: '仓库_A', target: '仓库_B' };
const same = { counts: { 'source-only': 0, 'target-only': 0, different: 0 }, equal: 16 };
const changed = { counts: { 'source-only': 1, 'target-only': 0, different: 2 }, equal: 8 };
const checked = new Set([first]), excluded = new Set([first.source]);
const matches = (view: SubsetView, query = '', result: BatchPairResult = changed) =>
  subsetMatches(first, result, view, query, checked, excluded);

it('按左右表名和上次结果交叉筛选，不把同步勾选当作临时选择', () => {
  expect(matches('checked', '地区.一')).toBe(true);
  expect(matches('changed', 'ORDERS')).toBe(true);
  expect(matches('different', '订单')).toBe(true);
  expect(matches('source-only')).toBe(true);
  expect(matches('target-only')).toBe(false);
  expect(matches('included')).toBe(false);
  expect(matches('excluded')).toBe(true);
  expect(matches('all', '仓库')).toBe(false);
  expect(subsetStatus()).toBe('pending');
  expect(subsetStatus({ error: '失效' })).toBe('failed');
  expect(subsetStatus(same)).toBe('same');
  expect(subsetStatus({ ...changed, filterScope: 'either-side' })).toBe('different');
});

it('表级限制与本次可用动作分开筛选，未纳入的表始终不参与本次动作', () => {
  const find = (view: SubsetView, included = true) => subsetMatches(first, changed, view, '', checked,
    included ? new Set() : excluded, ['update', 'delete']);
  expect(find('custom', false)).toBe(true);
  expect(find('inherit')).toBe(false);
  expect(find('inactive')).toBe(true);
  expect(find('inactive', false)).toBe(false);
  expect(find('insert')).toBe(false);
  expect(find('update')).toBe(false);
  expect(find('delete')).toBe(false);
  expect(subsetMatches(first, changed, 'insert', 'orders', checked, excluded, ['insert'])).toBe(false);
  expect(subsetMatches(first, changed, 'insert', 'orders', checked, new Set(), ['insert'])).toBe(true);
  expect(subsetMatches(second, undefined, 'delete', '', checked, excluded, ['delete'])).toBe(true);
  expect(subsetMatches(second, undefined, 'inherit', '', checked, excluded)).toBe(true);
});

it('独立筛选即使返回零差异或有左侧独有行，也不能列入已完成核对的表', () => {
  for (const result of [same, changed]) {
    const incomplete = { ...result, filterScope: 'independent' as const };
    expect(matches('incomplete', '', incomplete)).toBe(true);
    for (const view of ['same', 'different', 'source-only', 'changed'] as const) expect(matches(view, '', incomplete)).toBe(false);
  }
});

it('各窗口沿用自身的批次上限，超额或混有旧表对时拒绝整次操作，不静默截断', () => {
  const pairs = Array.from({ length: 32 }, (_, i) => ({ source: String(i), target: String(i) }));
  const all = new Set([...pairs].reverse());
  for (const family of ['sqlite', 'postgresql', 'mysql'] as const) {
    for (const action of ['compare', 'export', 'sync', 'structure', 'transfer', 'keyed'] as const) {
      const limit = subsetLimit(family, action);
      const limited = (action === 'structure' && family === 'sqlite') || ((action === 'transfer' || action === 'keyed') && family !== 'mysql');
      expect(orderedSubset(pairs, all, limit)).toEqual(limited ? [] : pairs);
      expect(orderedSubset(pairs, new Set(pairs.slice(16)), limit)).toEqual(pairs.slice(16));
    }
  }
  expect(orderedSubset([first, second], new Set([first, { ...second }]), 32)).toEqual([]);
  expect(orderedSubset([first, first], new Set([first, second]), 32)).toEqual([]);
  expect(orderedSubset([first, second], new Set(), 32)).toEqual([]);
});

it('重试移除所选表的旧错误，未选结果和原表对对象不变', () => {
  const before = new Map<ComparePair, BatchPairResult>([[first, { error: '失败' }], [second, same]]);
  const retained = resetSubsetResults(before, [first]);
  expect(before.size).toBe(2);
  expect(retained.has(first)).toBe(false);
  expect(retained.get(second)).toBe(same);
});

const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
  .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
afterAll(() => {
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

it('只读核对仅提供比较和报告。表对、结果或连接变化后不允许沿用原选择', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const source = { connectionId: 'left', database: 'db' }, target = { connectionId: 'right', database: 'db' };
  const pairs = [first, second], results = new Map<ComparePair, BatchPairResult>([[first, same]]);
  const apply = vi.fn(), cancel = vi.fn(), initial = useWorkspace.getState().connectionVersions;
  const render = (key: number, list = pairs, current = results) => act(async () => root.render(
    <DataCompareBatchSubset key={key} family="postgresql" source={source} target={target} pairs={list} results={current}
      excluded={excluded} fixed transferReview transfer={false} structure={false} cancel={cancel} apply={apply}/>));
  const click = async (name: string) => {
    const button = host.querySelectorAll('button').find(item => item.textContent === name);
    if (!button) throw Error('未找到按钮 ' + name);
    await act(async () => { button.dispatchEvent(new MemoryEvent('click')); });
  };
  try {
    await render(1);
    expect(host.textContent).toContain(text.restricted);
    for (const label of [text.sync, text.transfer, keyedTransferZh.subset, text.structure, text.views.included,
      text.views.custom, text.views.delete, policy.open, policy.preview]) expect(host.textContent).not.toContain(label);
    await click(text.select);
    await click(text.export);
    expect(apply).toHaveBeenCalledExactlyOnceWith('export', new Set(pairs));
    await render(1, pairs.map(pair => ({ ...pair })));
    expect(host.textContent).toContain(text.changed);
    await render(2);
    await click(text.select);
    await render(2, pairs, new Map(results));
    expect(host.textContent).toContain(text.changed);
    await render(3);
    await click(text.select);
    await act(async () => useWorkspace.getState().invalidateConnection(target.connectionId));
    expect(host.textContent).toContain(text.changed);
    expect(host.textContent).not.toContain(text.compare);
    expect(apply).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
  }
});

it('从批量同步设置返回时保留选区，切换批次开关或失效连接会撤销应用入口', async () => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  const source = { connectionId: 'plan-left', database: 'db' }, target = { connectionId: 'plan-right', database: 'db' };
  const pairs = [first, second], results = new Map<ComparePair, BatchPairResult>([[first, changed], [second, same]]);
  const apply = vi.fn(), initial = useWorkspace.getState().connectionVersions;
  const render = (key: number, actions: ('insert' | 'update' | 'delete')[]) => act(async () => root.render(
    <DataCompareBatchSubset key={key} family="mysql" source={source} target={target} pairs={pairs} results={results}
      actions={actions} excluded={excluded} fixed={false} transferReview={false} transfer structure cancel={vi.fn()} apply={apply}/>));
  const click = async (name: string) => {
    const button = host.querySelectorAll('button').find(item => item.textContent === name);
    if (!button) throw Error('未找到按钮 ' + name);
    await act(async () => { button.dispatchEvent(new MemoryEvent('click')); });
  };
  try {
    await render(1, ['insert', 'update']);
    await click(text.select);
    expect(host.textContent).toContain(policy.blocked);
    await click(policy.open);
    expect(host.textContent).toContain(policy.summary(2, 0, 1, 2));
    await click(policy.back);
    expect(host.textContent).toContain(text.summary(2, 2));
    await click(policy.open);
    await render(1, ['insert', 'delete']);
    expect(host.textContent).toContain(text.changed);
    expect(host.textContent).not.toContain(policy.apply);
    await render(2, ['insert', 'delete']);
    await click(text.select);
    await click(policy.open);
    expect(host.textContent).toContain(policy.deleteOn);
    await act(async () => useWorkspace.getState().invalidateConnection(source.connectionId));
    expect(host.textContent).toContain(text.changed);
    expect(host.textContent).not.toContain(policy.preview);
    expect(apply).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    useWorkspace.setState({ connectionVersions: initial });
  }
});
