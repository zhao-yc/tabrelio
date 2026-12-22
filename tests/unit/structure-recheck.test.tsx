import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { useStructureRecheck } from '../../src/renderer/components/StructureRecheck';
import { bindStructureSelection } from '../../src/renderer/structureReportSelection';
import { structureBrowserZh as common, structureRecheckZh as text } from '../../src/renderer/locales/structureReportBrowser.zh-CN';
import { captureStructureCompareBatch, sqliteStructureReportRow } from '../../src/renderer/structureCompareReport';
import { structureCompareReportFormat } from '../../src/shared/structureCompareReport';
import { memoryDocument, MemoryEvent } from '../fixtures/memory-dom';

function capture(maxBytes?: number) {
  const source = { connection: '同名连接', database: 'main', table: 'items' };
  return captureStructureCompareBatch('sqlite', [source], target => ({ status: 'compared', report: {
    format: structureCompareReportFormat, version: 1, engine: 'sqlite', source, target, scope: 'table',
    differences: Array.from({ length: 26 }, (_, i) => sqliteStructureReportRow('columns', { name: '字段_' + i, source: 'TEXT' })),
  } }), maxBytes);
}

it('只保留当前连接最近一轮报告，切换、超限及中止后无过期复查，翻页不读取数据库', async () => {
  const globals = ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const document = memoryDocument(), host = document.createElement('div');
  document.body.appendChild(host);
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(host as unknown as Element), compare = vi.fn();
  let tool: ReturnType<typeof useStructureRecheck>, revision = 0;
  const apply = vi.fn(() => undefined);
  const fresh = vi.fn(() => capture());
  function Window({ scope }: { scope: string }) {
    tool = useStructureRecheck(scope, { scope: [scope, revision], bind: document =>
      bindStructureSelection(document, (_index, report) => report.differences.map(row => ({
        key: row.name, selected: false, removal: false,
      })), apply) }, fresh);
    return <>{tool.controls(false, compare)}{tool.dialog}</>;
  }
  async function click(name: string) {
    const button = host.querySelectorAll('button').find(item => item.textContent === name);
    if (!button) throw Error('缺少复查按钮 ' + name);
    await act(async () => button.dispatchEvent(new MemoryEvent('click')));
  }
  const render = async (scope: string) => act(async () => root.render(<Window scope={scope}/>));
  try {
    await render('连接一');
    await act(async () => tool.remember(() => capture(1), '写入回执'));
    expect(host.textContent).toContain(text.unavailable);
    expect(host.textContent).not.toContain(text.run);
    await act(async () => tool.remember(capture, '已写入字段'));
    await act(async () => tool.finish(() => capture(1), true));
    expect(host.textContent).toContain(text.failed);
    expect(host.textContent).not.toContain(text.open);
    await act(async () => tool.finish(capture, false));
    expect(host.textContent).not.toContain(text.title);
    await click(text.open);
    expect(host.textContent).toContain('已写入字段');
    expect(host.textContent).not.toContain('字段_25');
    await click(common.nextPage);
    expect(host.textContent).toContain('字段_25');
    expect(compare).not.toHaveBeenCalled();
    await click(common.selectPage);
    await click(common.previousPage);
    await click(common.selectPage);
    await click(common.review);
    expect(host.textContent).toContain(common.syncSummary(1, 26, 0));
    expect(fresh).toHaveBeenCalledTimes(1);
    // 核对期间原窗口更新了结果。恢复同一个版本号也不能恢复过期的勾选能力。
    revision++;
    await render('连接一');
    expect(host.textContent).toContain(text.stale);
    expect(host.textContent).not.toContain(common.addSync);
    expect(host.textContent).not.toContain(text.export);
    revision--;
    await render('连接一');
    expect(host.textContent).toContain(text.stale);
    expect(apply).not.toHaveBeenCalled();
    await click(common.back);
    await click(text.open);
    await click(common.selectAll);
    await click(common.review);
    await click(common.addSync);
    expect(apply).toHaveBeenCalledWith([{ index: 0, keys: Array.from({ length: 26 }, (_, i) => '字段_' + i) }], true);
    expect(host.textContent).not.toContain(text.title);
    fresh.mockImplementationOnce(() => capture(1));
    await click(text.open);
    expect(host.textContent).toContain(text.stale);
    expect(host.textContent).not.toContain(common.selectAll);
    await click(common.back);
    await act(async () => tool.start());
    expect(host.textContent).not.toContain(text.open);
    expect(host.textContent).toContain(text.run);
    await act(async () => tool.finish(capture, true));
    expect(host.textContent).toContain(text.title);
    await render('连接二');
    expect(host.textContent).toBe('');
    await render('连接一');
    expect(host.textContent).toBe('');
    await act(async () => tool.remember(capture, '第二次写入'));
    await act(async () => tool.clear());
    expect(host.textContent).toBe('');
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
