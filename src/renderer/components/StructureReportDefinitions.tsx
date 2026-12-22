import { structureDefinition, type StructureDisplay } from '../structureReportBrowser';
import { structureBrowserZh as text } from '../locales/structureReportBrowser.zh-CN';

const lookup = (labels: Record<string, string>, key: string) => Object.hasOwn(labels, key) ? labels[key] : key;
export const itemName = ({ row }: StructureDisplay) => row.category === 'view' ? lookup(text.views, row.name) : row.name;
export const pairName = ({ source, target }: { source: { table: string }; target: { table: string } }) => source.table + ' → ' + target.table;
export const categoryName = (category: string) => lookup(text.categories, category);

/** 两侧原文按纯文本展示。区分没有该侧、无定义值与空字符串，避免把 NULL 误判为删除操作。 */
export function Definitions({ item }: { item: StructureDisplay }) {
  const { report, row } = item;
  return <>
    <strong>{pairName(report)}　{categoryName(row.category)} · {itemName(item)}</strong>
    <div className="structure-definition-sides">
      {(['source', 'target'] as const).map(side => {
        const endpoint = report[side], value = structureDefinition(item, side);
        const context = row[side]?.triggerContext, ordinal = row[side]?.ordinal;
        return <section key={side} aria-label={text[side]}>
          <strong>{text[side]}</strong> · {endpoint.connection} / {endpoint.database} / {endpoint.table}
          {row.category === 'columns' && ordinal !== undefined && ' · ' + text.columnPosition(ordinal + 1)}
          <pre>{value === undefined ? text.absent : value === null ? 'NULL' : value || text.empty}</pre>
          {context && <details><summary>{text.trigger}</summary><pre>{JSON.stringify(context, null, 2)}</pre></details>}
        </section>;
      })}
    </div>
    {!!row.changedProperties?.length && <p>{text.changed} · {row.changedProperties.map(key => lookup(text.properties, key)).join('、')}</p>}
    {row.summary && <p>{row.summary}</p>}
    {row.blocked && <p className="warning-text">{row.blocked}</p>}
    {!!row.reasons?.length && <p className="warning-text">{row.reasons.join(' · ')}</p>}
    {report.coverage?.comparable === false && <p className="warning-text">{text.incomplete}</p>}
    {row.removal && <>
      {!!row.removal.required.length && <p>{text.required} · {row.removal.required.join('、')}</p>}
      {!!row.removal.implicit.length && <p>{text.implicit} · {row.removal.implicit.join('、')}</p>}
    </>}
    {row.foreignBinding && <p>{text.foreign} · {row.foreignBinding.source} → {row.foreignBinding.target}
      {row.foreignBinding.requiresPartition && ' · ' + text.partitionParent}</p>}
    {row.requiresTriggerParent && <p>{text.triggerParent}</p>}
    {!!row.partitionFields?.length && <p>{text.partitionFields} · {row.partitionFields.map(field => field.name).join('、')}</p>}
    {row.copyPartition && <p>{text.copyPartition}</p>}
  </>;
}
