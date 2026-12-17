import type { DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { DataCompareBatchDialog } from './DataCompareBatchDialog';
import { ServerDataCompareDialog } from './ServerDataCompareDialog';
import { SqliteDataCompareDialog } from './SqliteDataCompareDialog';

export function StructureDataCompareDialog({ configuration, connections, onClose }: {
  configuration: DataCompareBatchConfiguration;
  connections: readonly { id: string; name: string }[];
  onClose(): void;
}) {
  const { family } = configuration;
  return <DataCompareBatchDialog family={family} initial={configuration} connections={connections} onClose={onClose} returnLabel={text.returnToStructure}
    renderPair={(pair, back) => family === 'sqlite' ? <SqliteDataCompareDialog connections={connections} onClose={back} initialPair={pair}/>
      : <ServerDataCompareDialog dialect={family === 'mysql' ? 'mysql' : 'postgres'} connections={connections} onClose={back} initialPair={pair}/>}/>;
}
