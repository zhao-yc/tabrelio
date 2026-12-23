import type { DataCompareBatchDraft } from '../../shared/dataCompareBatch';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { DataCompareBatchDialog } from './DataCompareBatchDialog';
import { ServerDataCompareDialog } from './ServerDataCompareDialog';
import { SqliteDataCompareDialog } from './SqliteDataCompareDialog';
import type { RenderComparisonSplit } from '../transferComparisonSplit';
import type { TransferImpact } from '../transferBatchImpact';
import { transferImpactZh as impact } from '../locales/transferBatchImpact.zh-CN';
import type { TransferReviewScope } from '../transferDataCompare';

export type TransferReviewMode = 'whole' | 'scope';

export function TransferReviewActions({ disabled, open }: { disabled: boolean; open(mode: TransferReviewMode): void }) {
  return <>
    <button type="button" disabled={disabled} onClick={() => open('scope')}>{text.openTransferScope}</button>
    <button type="button" disabled={disabled} onClick={() => open('whole')}>{text.openFromTransfer}</button>
  </>;
}

export function PairedDataCompareDialog({ configuration, connections, onClose, afterTransfer, transferScopes, readOnly, previewImpacts, renderSplit }: {
  configuration: DataCompareBatchDraft;
  connections: readonly { id: string; name: string }[];
  onClose(): void;
  afterTransfer?: boolean;
  readOnly?: boolean;
  renderSplit?: RenderComparisonSplit;
  previewImpacts?: ReadonlyMap<string, TransferImpact>;
  transferScopes?: ReadonlyMap<string, TransferReviewScope>;
}) {
  const { family } = configuration;
  return <DataCompareBatchDialog family={family} initial={configuration} connections={connections} onClose={onClose}
    transferScopes={transferScopes} readOnly={readOnly} previewImpacts={previewImpacts} renderSplit={renderSplit}
    returnLabel={previewImpacts ? impact.back : readOnly ? text.returnToReceiptBinding : afterTransfer ? text.returnToTransfer : text.returnToStructure}
    initialNotice={previewImpacts ? impact.inspecting : readOnly ? text.fromTransferReceipt : transferScopes ? text.fromTransferScope : afterTransfer ? text.fromTransfer : undefined}
    renderPair={(pair, back) => {
      const verification = transferScopes?.get(pair.source.table);
      return family === 'sqlite' ? <SqliteDataCompareDialog connections={connections} onClose={back} initialPair={pair} readOnly={readOnly}
        transferScope={verification?.family === 'sqlite' ? verification.range : undefined}/>
        : <ServerDataCompareDialog dialect={family === 'mysql' ? 'mysql' : 'postgres'} connections={connections} onClose={back} initialPair={pair} readOnly={readOnly}
          transferScope={verification?.family === 'network' ? verification.range : undefined}/>;
    }}/>;
}
