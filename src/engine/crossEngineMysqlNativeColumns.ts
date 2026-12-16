import type { CrossEngineStructureOperation } from '../shared/crossEngineStructureCompare';
import type { SchemaCompareTarget } from '../shared/schemaCompare';
import { triggerRows } from './mysqlTriggerCatalogue';
import { readTransferTableId } from './mysqlDataTransferParents';
import { readSchemaComparisonTarget, type SchemaComparisonSnapshot } from './schemaCompare';
import { schemaColumnDropBlocks } from './schemaCompareColumnDrops';
import { schemaCanRenameColumns, schemaColumnRenameDependencyReason, verifySchemaColumnDrops, verifySchemaColumnOrder, verifySchemaColumnRenames } from './schemaCompareColumnRenames';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { readTableCheckDefinition } from './tableCheckDefinition';
import { foreignKeyNamespaceRelationKey } from './tableForeignKeyNamespaceEvidence';
import { readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';
import { hasTableRenameCatalogueVisibility } from './tableRenameRead';
import { readVerifiedRenameViewCatalogue, tableRenameViewsDependOn } from './tableRenameViewDependencies';

export type MysqlNativeColumnChange = Extract<CrossEngineStructureOperation, { kind: 'rename-column' | 'drop-column' | 'reorder-columns' }>;
export const isMysqlNativeColumnChange = (change: CrossEngineStructureOperation): change is MysqlNativeColumnChange =>
  change.kind === 'rename-column' || change.kind === 'drop-column' || change.kind === 'reorder-columns';
type LegacyViews = Awaited<ReturnType<typeof readVerifiedRenameViewCatalogue>>;

async function readRelatedForeignKeys(context: StructureTaskContext, target: SchemaCompareTarget, names = new Map<string, string>()) {
  const { evidence } = await readForeignKeyNamespace(context, { allowMacMode2: true, allowMysqlMode1: true });
  if (evidence.kind !== 'complete') throw Error('无法完整核对目标表的入向和出向外键');
  const relation = foreignKeyNamespaceRelationKey(evidence.facts, target);
  const rename = (name: string) => names.get(name.toLowerCase()) ?? name;
  const entries = evidence.entries.flatMap(entry => {
    const child = foreignKeyNamespaceRelationKey(evidence.facts, entry.child) === relation;
    const parent = foreignKeyNamespaceRelationKey(evidence.facts, entry.parent) === relation;
    return child || parent ? [{ ...entry, localColumns: [...(child ? entry.childColumns.map(rename) : []), ...(parent ? entry.parentColumns.map(rename) : [])],
      childColumns: child ? entry.childColumns.map(rename) : entry.childColumns, parentColumns: parent ? entry.parentColumns.map(rename) : entry.parentColumns }] : [];
  });
  return { facts: evidence.facts, entries };
}

/** MariaDB 的 SHOW CREATE VIEW 必须在锁表之前执行。 */
export async function readMysqlNativeColumnLegacyViews(context: StructureTaskContext, target: SchemaCompareTarget) {
  const snapshot = await readSchemaComparisonTarget(context, target);
  if (!await hasTableRenameCatalogueVisibility(context, target, snapshot.context))
    throw Error('无法证明目标视图和触发器目录完整，需要全局 SELECT、SHOW VIEW 和 TRIGGER 权限');
  return readVerifiedRenameViewCatalogue(context, snapshot.context);
}

/** 仅生成无需重建表、也不会随字段隐式删除索引或其它本表对象的 DROP。 */
export function mysqlInstantDropColumnReasons(snapshot: SchemaComparisonSnapshot, names: readonly string[]): Map<string, string> {
  if (!names.length) return new Map();
  const minimum = /^8\.0\.(\d+)/.exec(snapshot.serverVersion)?.[1];
  if (!schemaCanRenameColumns(snapshot) || minimum !== undefined && Number(minimum) < 29)
    return new Map(names.map(name => [name, '当前目标版本或表不支持即时删除字段']));
  const document = structureDocumentOf(snapshot);
  const definition = readTableCheckDefinition(document, snapshot.serverVersion);
  const { indexes } = readSchemaCompareIndexes(document);
  const statements = names.map(name => ({ category: 'columns' as const, name, destructive: true, sql: '' }));
  const blocked = schemaColumnDropBlocks(document, document, { source: definition, target: definition }, indexes, statements,
    document.columns.map(column => column.name), new Set());
  const reasons = new Map(blocked.map(({ name, reasons }) => [name, reasons.join('。')]));
  for (const name of names) {
    const reason = schemaColumnRenameDependencyReason(snapshot, new Set([name.toLowerCase()]));
    if (reason && !reasons.has(name)) reasons.set(name, reason);
  }
  return reasons;
}

/** 在写锁内排除服务器不会改写的依赖。旧版视图定义由调用方在锁内复核摘要后传入。 */
export async function preflightCrossEngineMysqlColumns(context: StructureTaskContext, snapshot: SchemaComparisonSnapshot,
  changes: readonly MysqlNativeColumnChange[], legacyViews?: LegacyViews) {
  const drops = changes.filter(change => change.kind === 'drop-column').map(change => change.target);
  const from = new Set(changes.flatMap(change => change.kind === 'rename-column' ? [change.from.toLowerCase()] : []));
  const reason = drops.length ? mysqlInstantDropColumnReasons(snapshot, drops).values().next().value : schemaColumnRenameDependencyReason(snapshot, from);
  if (!schemaCanRenameColumns(snapshot) || reason) throw Error(reason ?? '当前目标表不支持原位字段变更');
  if (!await hasTableRenameCatalogueVisibility(context, snapshot.target, snapshot.context))
    throw Error('无法证明目标视图和触发器目录完整，需要全局 SELECT、SHOW VIEW 和 TRIGGER 权限');
  const { database, table } = snapshot.target;
  if ((await triggerRows(context, database, [table])).length) throw Error('目标表有触发器，需先处理其中的字段引用');
  const { facts, entries } = await readRelatedForeignKeys(context, snapshot.target);
  assertDropForeignKeys(drops, entries);
  let dependent: boolean;
  if (snapshot.context.dialect === 'mysql') {
    const compareName = (name: string) => facts.lowerCaseTableNames === 0 ? 'BINARY ' + name : 'BINARY LOWER(' + name + ')';
    const { rows, fields } = await structureTaskQuery<unknown[]>(context,
      'SELECT VIEW_NAME AS name FROM information_schema.VIEW_TABLE_USAGE WHERE ' +
      compareName('TABLE_SCHEMA') + '=' + compareName('?') + ' AND ' + compareName('TABLE_NAME') + '=' + compareName('?') + ' LIMIT 1',
      undefined, [database, table]);
    if (fields.length !== 1 || fields[0].name !== 'name' || !Array.isArray(rows) || rows.length > 1)
      throw Error('无法核对目标表的视图依赖');
    dependent = rows.length > 0;
  } else {
    if (!legacyViews) throw Error('无法复核目标表的视图目录');
    dependent = tableRenameViewsDependOn(legacyViews.views, snapshot.target, snapshot.context, facts.lowerCaseTableNames !== 0);
  }
  if (dependent) throw Error('目标表被视图引用，需先处理视图中的字段引用');
}

function assertDropForeignKeys(drops: readonly string[], entries: Awaited<ReturnType<typeof readRelatedForeignKeys>>['entries']) {
  if (drops.some(name => entries.some(entry => entry.localColumns.some(column => column.toLowerCase() === name.toLowerCase()))))
    throw Error('目标字段仍被入向或出向外键使用');
}

/** 每张表执行一条 ALTER。即时变更保留原生表编号，重建式排序按预览回读新编号及原定义。 */
export async function applyCrossEngineMysqlColumns(context: StructureTaskContext, target: SchemaCompareTarget, tableId: string,
  changes: readonly MysqlNativeColumnChange[], execute: () => Promise<void>) {
  await structureTaskQuery(context, 'SET SESSION foreign_key_checks = 1');
  const { rows } = await structureTaskQuery<{ enabled: number | string }[]>(context, 'SELECT @@SESSION.foreign_key_checks AS enabled');
  if (rows.length !== 1 || ![1, '1'].includes(rows[0].enabled)) throw Error('目标会话未启用外键检查');
  const before = await readSchemaComparisonTarget(context, target, { requireForeignKeyCatalog: true });
  const renames = changes.filter(field => field.kind === 'rename-column');
  const drops = changes.filter(field => field.kind === 'drop-column').map(field => field.target);
  const reorder = changes.find(field => field.kind === 'reorder-columns');
  const renaming = new Map(renames.map(field => [field.from.toLowerCase(), field.target]));
  if (await readTransferTableId(context, target, target.table) !== tableId)
    throw Error('目标表的物理身份已变化，请重新比较');
  const expected = await readRelatedForeignKeys(context, target, renaming);
  assertDropForeignKeys(drops, expected.entries);
  await execute();
  const after = await readSchemaComparisonTarget(context, target, { requireForeignKeyCatalog: true });
  const verified = reorder ? verifySchemaColumnOrder(before, after, reorder.order) : drops.length ? verifySchemaColumnDrops(before, after, new Set(drops)) :
    verifySchemaColumnRenames(before, after, renames.map(field => ({
      category: 'columns', name: field.target, renameColumnFrom: field.from, destructive: false, sql: '',
    })));
  const currentId = await readTransferTableId(context, target, target.table);
  if (reorder?.algorithm !== 'INPLACE' && currentId !== tableId || before.identity !== after.identity ||
      !verified || JSON.stringify(await readRelatedForeignKeys(context, target)) !== JSON.stringify(expected))
    throw Error('字段变更后的表身份、定义或外键绑定与预览不一致');
}
