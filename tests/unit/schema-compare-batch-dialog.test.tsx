import { act } from 'react';
import { afterAll, expect, it, vi } from 'vitest';
import { SchemaCompareBatchDialog } from '../../src/renderer/components/SchemaCompareBatchDialog';
import type { SchemaCompareServices } from '../../src/renderer/components/SchemaCompareDialog';
import { schemaCompareBatchZh as text } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { structureBrowserZh as browser } from '../../src/renderer/locales/structureReportBrowser.zh-CN';
import { schemaCompareLimits, type SchemaCompareDifference } from '../../src/shared/schemaCompare';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';
import { schemaCompareResultsFixture } from './schemaCompareResults.fixtures';

const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
  .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);

afterAll(() => {
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

it.each([
  { name: '单表差异超限', tableCount: 2, finalRows: schemaCompareLimits.selections + 1,
    error: text.reviewSelectionLimit('item_1', schemaCompareLimits.selections) },
  { name: '批量表数超限', tableCount: schemaCompareLimits.snapshots + 1, finalRows: 1, error: text.batchLimit(schemaCompareLimits.snapshots) },
])('$name时拒绝整次批选', async ({ tableCount, finalRows, error }) => {
  const document = memoryDocument();
  const { createRoot } = await import('react-dom/client');
  const tables = Array.from({ length: tableCount }, (_, index) => 'item_' + index);
  const connections = [{ id: 'a', name: '来源', database: 'left_db' }, { id: 'b', name: '目标', database: 'right_db' }];
  const initial = {
    source: { connectionId: 'a', database: 'left_db', table: tables[0] },
    target: { connectionId: 'b', database: 'right_db', table: tables[0] },
  };
  const services: SchemaCompareServices = {
    catalogue: async () => tables,
    compare: async ({ source, target }) => {
      const count = source.table === tables.at(-1) ? finalRows : 1;
      const rows: SchemaCompareDifference[] = Array.from({ length: count }, (_, index) => ({
        category: 'columns', status: 'added', name: 'extra_' + index, changedProperties: [], reasons: [],
      }));
      return { ...schemaCompareResultsFixture(source.table), source, target, rows, counts: { added: count, changed: 0, removed: 0, same: 0, unknown: 0 } };
    },
    planBatch: vi.fn(),
    applyBatch: vi.fn(),
    cancel: vi.fn(),
    preview: vi.fn(),
    release: vi.fn().mockResolvedValue(undefined),
    save: vi.fn(),
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host as unknown as Element);
  async function click(label: string) {
    const button = host.querySelectorAll('button').find(item => item.textContent === label);
    if (!button) throw Error('未找到按钮 ' + label);
    await act(async () => button.dispatchEvent(new MemoryEvent('click')));
  }
  const ignore = () => undefined;
  try {
    await act(async () => root.render(<SchemaCompareBatchDialog connections={connections} services={services} initial={initial}
      onClose={ignore} onSingle={ignore} renderPair={ignore} renderCreate={ignore}/>));
    await click(text.load);
    await click(text.pairSame);
    await click(text.run);
    await click(text.selectFilteredReviews);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(error);
    expect(host.textContent).toContain(text.filteredReviewSelected(0));
    expect(host.querySelectorAll('button').some(item => item.textContent === text.batchPlan)).toBe(false);
    await click(browser.open);
    await click(browser.selectAll);
    await click(browser.review);
    await click(browser.addSync);
    const detail = host.querySelector('[aria-label="' + browser.title + '"]');
    expect(detail?.querySelector('[role="alert"]')?.textContent).toContain(error);
    await click(browser.back);
    expect(host.textContent).toContain(text.filteredReviewSelected(0));
    expect(host.querySelectorAll('button').some(item => item.textContent === text.batchPlan)).toBe(false);
    expect(services.preview).not.toHaveBeenCalled();
    expect(services.release).toHaveBeenCalledTimes(tableCount);
  } finally {
    await act(async () => root.unmount());
  }
});
