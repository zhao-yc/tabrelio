import type { RowChange } from '../shared/contracts';
import { orderTablesByForeignKey } from '../shared/tableForeignKeyOrder';
import { readAllIncomingReferenceRelations } from './incomingReferences';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import type { TableApplyStep } from './tableApplyTransaction';
import { parseTableColumnDefinition } from './tableColumnDefinition';
import { assertTableFilteredDeleteGlobalVisibility } from './tableFilteredDeleteProtocol';
import type { MysqlSyncTarget } from './mysqlDataSync';

interface Group { metadata: MysqlSyncTarget; changes: readonly RowChange[]; }
const writesChildRows = (action: string) => action !== 'RESTRICT' && action !== 'NO ACTION';

/** 计算实际会变动的引用字段，包括映射外由服务器维护的时间戳及生成列。 */
function updatedColumns({ metadata, changes }: Group): Set<string> {
  const updates = changes.filter(change => change.kind === 'update');
  const fields = new Set<string>();
  if (!updates.length) return fields;
  const definition = parseTableColumnDefinition(metadata.source.ddl, metadata.context);
  for (const { name, attributes } of definition.columns) {
    if (attributes.some(attribute => attribute.kind === 'generated') ||
        attributes.some(attribute => attribute.kind === 'on-update') && updates.some(change => !Object.hasOwn(change.values, name)) ||
        updates.some(({ before, values }) => Object.hasOwn(values, name) && JSON.stringify(before[name]) !== JSON.stringify(values[name])))
      fields.add(name.toLowerCase());
  }
  return fields;
}

/** 所有选中表已取得原事务的元数据锁。跨库引用需有完整目录，任何可能越出选择的写入均在 DML 前拦截。 */
export async function orderMysqlSyncWrites(context: StructureTaskContext, groups: Group[], steps: readonly TableApplyStep[]) {
  const { rows } = await structureTaskQuery<{ nameMode: unknown }[]>(context, 'SELECT @@lower_case_table_names AS nameMode');
  const mode = rows[0]?.nameMode;
  if (rows.length !== 1 || ![0, 1, 2, '0', '1', '2'].includes(mode as number)) throw Error('无法确认同步目标的标识符大小写规则');
  const fold = Number(mode) !== 0;
  const identity = (database: string, table: string) => JSON.stringify(fold ? [database.toLowerCase(), table.toLowerCase()] : [database, table]);
  const slots = new Map(groups.map(({ metadata: { source } }, index) => [identity(source.database, source.name), index]));
  if (slots.size !== groups.length) throw Error('同步计划含重复的实际目标表');
  const updated = groups.map(updatedColumns);
  const guarded = groups.flatMap((group, index) => {
    const deleting = group.changes.some(change => change.kind === 'delete');
    return deleting || updated[index].size ? [{ ...group.metadata, deleting, fields: updated[index] }] : [];
  });
  if (guarded.length) await assertTableFilteredDeleteGlobalVisibility(context, guarded[0].context);
  for (const { source, definitionDigest, deleting, fields } of guarded) {
    const incoming = await readAllIncomingReferenceRelations(context, source, definitionDigest, fold);
    for (const { foreignKey } of incoming) {
      const changesReference = foreignKey.referencedColumns.some(name => fields.has(name.toLowerCase()));
      if (deleting && writesChildRows(foreignKey.onDelete) || changesReference && writesChildRows(foreignKey.onUpdate))
        throw Error('所选操作可能通过外键改写未选记录：' + foreignKey.name);
    }
  }

  const parents = groups.map(() => new Set<number>());
  const lateDeletes = new Set<number>();
  for (const [child, { metadata: { source } }] of groups.entries()) for (const key of source.foreignKeys) {
    const parent = slots.get(identity(key.referencedDatabase, key.referencedTable));
    if (parent === undefined) continue;
    parents[child].add(parent);
    if (key.columns.some(name => updated[child].has(name.toLowerCase()))) lateDeletes.add(parent);
  }
  const links = parents.flatMap((items, child) => [...items].map(parent => ({ parent, child })));
  if (!links.length) return steps;
  // 改绑前先创建新父键，旧父键及其上级记录留到改绑之后删除。
  for (const child of lateDeletes) for (const parent of parents[child]) lateDeletes.add(parent);
  const { order } = orderTablesByForeignKey(groups.length, links);
  const childFirst = [...order].reverse();
  const phase = (indices: number[], deleting: boolean) => indices.flatMap(index => steps.filter(step =>
    step.group === index && (groups[index].changes[step.statement].kind === 'delete') === deleting));
  return [
    ...phase(childFirst.filter(index => !lateDeletes.has(index)), true),
    ...phase(order, false),
    ...phase(childFirst.filter(index => lateDeletes.has(index)), true),
  ];
}
