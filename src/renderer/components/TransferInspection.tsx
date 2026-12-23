import { useState } from 'react';
import { transferImpactZh as text } from '../locales/transferBatchImpact.zh-CN';
import { useWorkspace } from '../store';
import { inspectTransferRows, type TransferReview } from '../transferDataCompare';
import { PairedDataCompareDialog } from './PairedDataCompareDialog';
import type { RenderComparisonSplit } from '../transferComparisonSplit';
import type { InspectTransfer } from './TransferBatchImpact';
import { Modal } from './ui';

type Prepared = { id: string; review: TransferReview; version: string };
type Options = {
  connections: readonly { id: string; name: string }[]; id?: string;
  renderSplit?: RenderComparisonSplit;
  busy: boolean; resetApproval(): void;
};

function versionOf({ source, target }: TransferReview, versions: Record<string, number>) {
  return [versions[source.connectionId] ?? 0, versions[target.connectionId] ?? 0].join('/');
}

/** 以发起预览时的连接版本和请求绑定比较范围。子窗口只接收表对与筛选，不能获得传输令牌或确认文字。 */
export function useTransferInspection({ connections, id, busy, resetApproval, renderSplit }: Options) {
  const versions = useWorkspace(state => state.connectionVersions);
  const [prepared, setPrepared] = useState<Prepared>();
  const [opened, setOpened] = useState<{ id: string; selected: ReturnType<typeof inspectTransferRows> }>();
  const bound = id && prepared?.id === id ? prepared : undefined;
  const stale = !!bound && bound.version !== versionOf(bound.review, versions);

  function remember(planId: string, review: TransferReview | undefined) {
    setPrepared(review && { id: planId, review, version: versionOf(review, versions) });
  }
  const inspect: InspectTransfer | undefined = bound && !busy && !stale ? rows => {
    resetApproval();
    const current = versionOf(bound.review, useWorkspace.getState().connectionVersions);
    setOpened({ id: bound.id, selected: current === bound.version ? inspectTransferRows(bound.review, rows) : undefined });
  } : undefined;
  const close = () => setOpened(undefined);
  const dialog = opened && (stale || !bound || opened.id !== bound.id || !opened.selected
    ? <Modal title={text.inspect} onClose={close}><div className="modal-content"><p role="alert">{text.stale}</p></div>
        <footer className="modal-footer"><button onClick={close}>{text.back}</button></footer></Modal>
    : <PairedDataCompareDialog configuration={opened.selected} connections={connections} onClose={close}
        transferScopes={opened.selected.transferScopes} previewImpacts={opened.selected.impacts} renderSplit={renderSplit} readOnly/>);
  const warning = stale && <p role="alert">{text.stale}</p>;
  return { remember, inspect, dialog, stale, warning };
}
