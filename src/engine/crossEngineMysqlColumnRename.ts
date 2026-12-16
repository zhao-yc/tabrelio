import type { CrossEngineStructureOperation } from '../shared/crossEngineStructureCompare';
import type { SchemaCompareTarget } from '../shared/schemaCompare';
import { triggerRows } from './mysqlTriggerCatalogue';
import { readTransferTableId } from './mysqlDataTransferParents';
import { readSchemaComparisonTarget, type SchemaComparisonSnapshot } from './schemaCompare';
import { schemaCanRenameColumns, schemaColumnRenameDependencyReason, verifySchemaColumnRenames } from './schemaCompareColumnRenames';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { foreignKeyNamespaceRelationKey } from './tableForeignKeyNamespaceEvidence';
import { readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';
import { hasTableRenameCatalogueVisibility } from './tableRenameRead';
import { readVerifiedRenameViewCatalogue, tableRenameViewsDependOn } from './tableRenameViewDependencies';

type Rename = Extract<CrossEngineStructureOperation, { kind: 'rename-column' }>;
type LegacyViews = Awaited<ReturnType<typeof readVerifiedRenameViewCatalogue>>;

async function readRelatedForeignKeys(context: StructureTaskContext, target: SchemaCompareTarget, names = new Map<string, string>()) {
  const { evidence } = await readForeignKeyNamespace(context, { allowMacMode2: true, allowMysqlMode1: true });
  if (evidence.kind !== 'complete') throw Error('无法完整核对目标表的入向和出向外键');
  const relation = foreignKeyNamespaceRelationKey(evidence.facts, target);
  const rename = (name: string) => names.get(name.toLowerCase()) ?? name;
  const entries = evidence.entries.flatMap(entry => {
    const child = foreignKeyNamespaceRelationKey(evidence.facts, entry.child) === relation;
    const parent = foreignKeyNamespaceRelationKey(evidence.facts, entry.parent) === relation;
    return child || parent ? [{ ...entry, childColumns: child ? entry.childColumns.map(rename) : entry.childColumns,
      parentColumns: parent ? entry.parentColumns.map(rename) : entry.parentColumns }] : [];
  });
  return { facts: evidence.facts, entries };
}

/** MariaDB 的 SHOW CREATE VIEW 必须在锁表之前执行。 */
export async function readMysqlRenameLegacyViews(context: StructureTaskContext, target: SchemaCompareTarget) {
  const snapshot = await readSchemaComparisonTarget(context, target);
  if (!await hasTableRenameCatalogueVisibility(context, target, snapshot.context))
    throw Error('无法证明目标视图和触发器目录完整，需要全局 SELECT、SHOW VIEW 和 TRIGGER 权限');
  return readVerifiedRenameViewCatalogue(context, snapshot.context);
}

/** 在写锁内排除服务器不会改写的依赖。旧版视图定义由调用方在锁内复核摘要后传入。 */
export async function preflightCrossEngineMysqlRenames(context: StructureTaskContext, snapshot: SchemaComparisonSnapshot,
  renames: readonly Rename[], legacyViews?: LegacyViews) {
  const names = new Set(renames.map(field => field.from.toLowerCase()));
  const reason = schemaColumnRenameDependencyReason(snapshot, names);
  if (!schemaCanRenameColumns(snapshot) || reason) throw Error(reason ?? '当前目标表不支持原位字段改名');
  if (!await hasTableRenameCatalogueVisibility(context, snapshot.target, snapshot.context))
    throw Error('无法证明目标视图和触发器目录完整，需要全局 SELECT、SHOW VIEW 和 TRIGGER 权限');
  const { database, table } = snapshot.target;
  if ((await triggerRows(context, database, [table])).length) throw Error('目标表有触发器，需先处理其中的字段引用');
  const { facts } = await readRelatedForeignKeys(context, snapshot.target);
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

/** 同一 ALTER 只改列名；提交后核对原生表编号、列定义、索引和双向外键绑定。 */
export async function applyCrossEngineMysqlRenames(context: StructureTaskContext, target: SchemaCompareTarget, tableId: string,
  renames: readonly Rename[], execute: () => Promise<void>) {
  await structureTaskQuery(context, 'SET SESSION foreign_key_checks = 1');
  const { rows } = await structureTaskQuery<{ enabled: number | string }[]>(context, 'SELECT @@SESSION.foreign_key_checks AS enabled');
  if (rows.length !== 1 || ![1, '1'].includes(rows[0].enabled)) throw Error('目标会话未启用外键检查');
  const before = await readSchemaComparisonTarget(context, target, { requireForeignKeyCatalog: true });
  const renaming = new Map(renames.map(field => [field.from.toLowerCase(), field.target]));
  if (await readTransferTableId(context, target, target.table) !== tableId)
    throw Error('目标表的物理身份已变化，请重新比较');
  const expected = await readRelatedForeignKeys(context, target, renaming);
  await execute();
  const after = await readSchemaComparisonTarget(context, target, { requireForeignKeyCatalog: true });
  if (await readTransferTableId(context, target, target.table) !== tableId || before.identity !== after.identity ||
      !verifySchemaColumnRenames(before, after, renames.map(field => ({
        category: 'columns', name: field.target, renameColumnFrom: field.from, destructive: false, sql: '',
      }))) || JSON.stringify(await readRelatedForeignKeys(context, target)) !== JSON.stringify(expected))
    throw Error('目标字段改名后的表身份、定义或外键绑定与预览不一致');
}
