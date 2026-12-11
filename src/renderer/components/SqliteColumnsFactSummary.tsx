import { sqliteColumnsFactSchema } from '../../shared/sqliteColumns';
import { sqliteColumnsFactZh as text } from '../locales/sqliteColumnsFact.zh-CN';

/** 严格展示最小字段事务事实；处理DDL条数不代表提交，只有真实ACK才能确定终态。 */
export function SqliteColumnsFactSummary({ fact }: { fact?: unknown }) {
  const parsed = sqliteColumnsFactSchema.safeParse(fact); if (!parsed.success) return null;
  const value = parsed.data;
  return <details aria-label={value.triggers || value.createdStatements ? text.structureTitle : value.indexes ? text.combinedTitle : text.title}><summary>{text.phases[value.phase]}</summary>
    <dl><dt>{text.operation}</dt><dd>{value.operationId}</dd><dt>{text.target}</dt><dd>{value.target.connectionId} / {value.target.database} / {value.tables?.join('、') ?? value.target.table}</dd>
      <dt>{text.requested}</dt><dd>{value.requestedStatements}</dd><dt>{text.completed}</dt><dd>{value.completedStatements}</dd>
      {value.createdTables && <><dt>{text.createdTables}</dt><dd>{value.createdTables.join('、')}</dd></>}
      {value.createdViews && <><dt>{text.createdViews}</dt><dd>{value.createdViews.join('、')}</dd></>}
      {value.indexes && <><dt>{text.plannedIndexes}</dt><dd>{text.indexCounts(value.indexes.added, value.indexes.removed)}</dd></>}
      {value.triggers && <><dt>{text.plannedTriggers}</dt><dd><ul>{value.triggers.map(trigger =>
        <li key={trigger.name}>{trigger.table} · {trigger.name} · {text.triggerActions[trigger.action]}</li>)}</ul></dd></>}
    </dl>
  </details>;
}
