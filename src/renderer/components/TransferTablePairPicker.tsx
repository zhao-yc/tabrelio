import { useMemo } from 'react';
import { tablePairRulesZh as text } from '../locales/tablePairRules.zh-CN';
import type { TablePair } from '../tablePairRules';
import { transferPairScope, type TransferPairScope } from '../transferTablePairs';
import { TablePairPicker } from './TablePairPicker';

type Props = TransferPairScope & {
  allSources: readonly string[];
  capacity: number; modeLabel: string; disabled: boolean;
  append(pairs: TablePair[]): void;
};

/** 配对不接受自由输入的目标。任一目录重读或批次写入方式变更后必须重新勾选。 */
export function TransferTablePairPicker(props: Props) {
  const { allSources, allTargets, sameScope, family, capacity, disabled, append, modeLabel } = props;
  const catalogue = useMemo(() => ({ allSources, allTargets }), [allSources, allTargets]);
  return <section aria-label={text.transfer}>
    <p className="small muted">{text.transferHint(modeLabel)}</p>
    {allTargets.length ? <TablePairPicker key={modeLabel} catalogue={catalogue} allSources={allSources} allTargets={allTargets}
      {...transferPairScope(props)} postgres={family === 'postgresql'} sameScope={sameScope} disabled={disabled}
      capacity={capacity} append={append}/> : <p>{text.transferEmpty}</p>}
  </section>;
}
