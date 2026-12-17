import type { DataCompareBatchDraft } from '../../shared/dataCompareBatch';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { DataCompareBatchDialog } from './DataCompareBatchDialog';
import { ServerDataCompareDialog } from './ServerDataCompareDialog';
import { SqliteDataCompareDialog } from './SqliteDataCompareDialog';

export function PairedDataCompareDialog({ configuration, connections, onClose, afterTransfer }: {
  configuration: DataCompareBatchDraft;
  connections: readonly { id: string; name: string }[];
  onClose(): void;
  afterTransfer?: boolean;
}) {
  const { family } = configuration;
  return <DataCompareBatchDialog family={family} initial={configuration} connections={connections} onClose={onClose}
    returnLabel={afterTransfer ? text.returnToTransfer : text.returnToStructure} initialNotice={afterTransfer ? text.fromTransfer : undefined}
    renderPair={(pair, back) => family === 'sqlite' ? <SqliteDataCompareDialog connections={connections} onClose={back} initialPair={pair}/>
      : <ServerDataCompareDialog dialect={family === 'mysql' ? 'mysql' : 'postgres'} connections={connections} onClose={back} initialPair={pair}/>}/>;
}
