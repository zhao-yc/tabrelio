import { act, useState } from 'react';
import { afterAll, expect, it } from 'vitest';
import { SchemaCompareCatalogueDifferences } from '../../src/renderer/components/SchemaCompareCatalogueDifferences';
import { schemaCompareBatchZh as text } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import type { ComparePair } from '../../src/shared/dataCompareBatch';
import type { SchemaCompareCreation } from '../../src/shared/dataCompareProfiles';
import type { SchemaCompareCatalogueObject } from '../../src/shared/schemaCompare';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
  .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
afterAll(() => {
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});
const table = (name: string): SchemaCompareCatalogueObject => ({ name, baseTable: true, innoDB: true });
const view = (name: string): SchemaCompareCatalogueObject => ({ name, baseTable: false, innoDB: false, view: true });
const creation = (source: string, target = source): SchemaCompareCreation => ({ source, target, kind: 'table' });

async function fixture(catalogue: [SchemaCompareCatalogueObject[], SchemaCompareCatalogueObject[]],
  initialCreations: SchemaCompareCreation[] = [], initialPairs: ComparePair[] = []) {
  const document = memoryDocument();
  Object.defineProperty(document, 'oninput', { value: null });
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  let creations = initialCreations, pairs = initialPairs;
  function Harness() {
    const [pending, setPending] = useState(initialCreations), [views, setViews] = useState(initialPairs);
    return <SchemaCompareCatalogueDifferences catalogue={catalogue} pairs={[]} viewPairs={views} creations={pending}
      onCreationsChange={value => { creations = value; setPending(value); }} onViewPairsChange={value => { pairs = value; setViews(value); }}
      disabled={false} create={() => { throw Error('选择期间不能补建'); }} compareViews={() => { throw Error('选择期间不能执行比较'); }}/>;
  }
  await act(async () => root.render(<Harness/>));
  return { host, creations: () => creations, pairs: () => pairs,
    async click(label: string) {
      const node = host.querySelectorAll('button').find(item => item.textContent === label);
      if (!node) throw Error('未找到按钮 ' + label);
      await act(async () => node.dispatchEvent(new MemoryEvent('click')));
    },
    async search(value: string) {
      const input = host.querySelector(`input[aria-label="${text.filterDifferences}"]`)!;
      await act(async () => { input.value = value; input.dispatchEvent(new MemoryEvent('input')); });
    },
    async close() { await act(async () => root.unmount()); },
  };
}

it('补建批选超限保留原清单，取消覆盖其它页面并保留范围外的别名', async () => {
  const names = Array.from({ length: 55 }, (_, i) => `sales_${String(i).padStart(2, '0')}`);
  const retained = creation('notes', 'archive_notes');
  const initial = [creation(names[0]), creation(names[54]), retained];
  const f = await fixture([[...names.map(table), table('notes')], []], initial);
  try {
    await f.search('sales_');
    await f.click(text.selectFilteredCreations);
    expect(f.host.querySelector('[role="alert"]')?.textContent).toContain(text.creationLimit);
    expect(f.creations()).toBe(initial);
    await f.click(text.next);
    expect(f.host.textContent).toContain(text.page(2, 2));
    await f.click(text.clearFilteredObjects);
    expect(f.creations()).toEqual([retained]);
    await f.search('sales_05');
    await f.click(text.selectFilteredCreations);
    expect(f.creations()).toEqual([retained, creation(names[5])]);
  } finally { await f.close(); }
});

it('同名视图配对跨页查找并保留手动配对，已占用目标不被重复配对', async () => {
  const names = Array.from({ length: 55 }, (_, i) => `report_${String(i).padStart(2, '0')}`);
  const retained = { source: 'manual_source', target: names[1] };
  const f = await fixture([[...names.map(view), view(retained.source)], [view(names[0]), view(names[1]), view(names[54])]], [], [retained]);
  try {
    await f.search('report_');
    await f.click(text.pairFilteredViews);
    expect(f.pairs()).toEqual([retained, { source: names[0], target: names[0] }, { source: names[54], target: names[54] }]);
    await f.click(text.clearFilteredObjects);
    expect(f.pairs()).toEqual([retained]);
  } finally { await f.close(); }
});

it('筛选中仅大小写不同的待补建对象需要缩小范围', async () => {
  const f = await fixture([[table('Customer'), table('customer')], []]);
  try {
    await f.click(text.selectFilteredCreations);
    expect(f.host.querySelector('[role="alert"]')?.textContent).toContain(text.ambiguousBulkNames);
    expect(f.creations()).toEqual([]);
  } finally { await f.close(); }
});
