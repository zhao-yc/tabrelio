import { useState } from 'react';
import { schemaCompareBatchZh as text } from '../locales/schemaCompareBatch.zh-CN';
import { SchemaCompareBatchDialog } from './SchemaCompareBatchDialog';
import { SchemaCompareDialog, type SchemaCompareDialogProps, type SchemaCompareSides } from './SchemaCompareDialog';
import { MysqlDataTransferDialog } from './MysqlDataTransferDialog';
import type { DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';

/** 批量清单在单表详情打开时保持挂载；同步返回后标记原统计需重新核对。 */
export function SchemaCompareWorkspace({ initialBatch, initialPair, ...props }: Pick<SchemaCompareDialogProps, 'connections' | 'services' | 'onClose' | 'onRefresh'> & {
  initialBatch?: DataCompareBatchConfiguration;
  initialPair?: SchemaCompareSides;
}) {
  const [batch, setBatch] = useState<SchemaCompareSides | undefined>(() => initialBatch && {
    source: { ...initialBatch.source, table: '' }, target: { ...initialBatch.target, table: '' },
  });
  const [seedPairs, setSeedPairs] = useState(initialBatch?.pairs);
  const [single, setSingle] = useState<SchemaCompareSides | undefined>(initialPair);
  if (batch) return <SchemaCompareBatchDialog connections={props.connections} services={props.services} initial={batch} onClose={props.onClose}
    initialPairs={seedPairs}
    onSingle={sides => { setSingle(sides); setBatch(undefined); setSeedPairs(undefined); }}
    renderCreate={(selection, back, invalidate) => <MysqlDataTransferDialog connections={props.connections} initialStructure={selection}
      title={selection.synchronizeViews ? text.viewComparisonTitle : selection.views?.length ? text.createObjectsTitle : text.createTitle}
      closeLabel={text.back} onClose={back} onRefresh={(connectionId, result) => { invalidate(result); props.onRefresh?.(connectionId); }}/>}
    onRefresh={props.onRefresh}
    renderPair={({ source, target, parentPairs, columnPairs }, back, invalidate, remember, stage) => <SchemaCompareDialog {...props}
      initialSource={source} initialTarget={target} parentPairs={parentPairs} columnPairs={columnPairs} onColumnPairsChange={remember}
      fixedPair closeLabel={text.back} onClose={back} onStage={stage} onRefresh={(connectionId, renamed) => { invalidate(renamed); props.onRefresh?.(connectionId); }}/>}/>;
  return <SchemaCompareDialog {...props} initialSource={single?.source} initialTarget={single?.target} onBatch={props.services.catalogue ? setBatch : undefined}/>;
}
