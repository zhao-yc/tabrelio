import type { SchemaComparePreview } from '../shared/schemaCompare';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';
import { supportsForeignKeyParentIndex } from './tableForeignKeyDefinition';
import { readTableIndexDefinition } from './tableIndexDefinition';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';

export function schemaCompareFinalIndexes(target: readonly ParsedIndex[], source: readonly ParsedIndex[],
  statements: SchemaComparePreview['statements']): ParsedIndex[] {
  const edits = new Map(statements.filter(statement => statement.category === 'indexes').map(statement => [statement.name, statement.indexChange]));
  return [...target.filter(index => !edits.has(index.name)),
    ...source.filter(index => edits.has(index.name) && edits.get(index.name) !== 'drop')];
}

/** 入向外键可能跨库，必须证明原生与逻辑目录覆盖，并验证执行后的索引集合。 */
export async function assertSchemaIndexDependencies(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  if (!preview.statements.some(statement => statement.indexChange)) return;
  const doc = structureDocumentOf(target);
  const indexes = schemaCompareFinalIndexes(readTableIndexDefinition(doc).indexes,
    readTableIndexDefinition(structureDocumentOf(source)).indexes, preview.statements);
  const selectedIndexes = new Set(preview.statements.filter(statement => statement.category === 'indexes').map(statement => statement.name));
  for (const column of doc.columns.filter(item => item.attributes.some(attribute => attribute.kind === 'auto-increment'))) {
    if (!indexes.some(index => index.method === 'BTREE' && !index.opaqueReasons.length &&
      index.parts[0]?.columnName === column.name && index.parts[0].prefixLength === undefined))
      throw Error('字段「' + column.name + '」将失去自增支持索引，未发送 ALTER');
  }

  const { evidence } = await readForeignKeyNamespace(context);
  if (evidence.kind !== 'complete') throw Error('无法完整核对索引的入向及出向外键依赖，未发送 ALTER');
  const isTarget = (object: { database: string; table: string }) =>
    object.database === target.target.database && object.table === target.target.table;
  const removedKeys = new Set(preview.statements.filter(statement => statement.category === 'foreignKeys' && statement.destructive)
    .map(statement => statement.name));
  const incoming = evidence.entries.filter(key => isTarget(key.parent) && !(isTarget(key.child) && removedKeys.has(key.name)));
  let strictParent = false;
  if (incoming.length && target.context.dialect === 'mysql' && /^8\.4\./.test(target.serverVersion)) {
    const { rows } = await structureTaskQuery<{ restricted: unknown }[]>(context, 'SELECT @@restrict_fk_on_non_standard_key AS restricted');
    if (rows.length !== 1 || ![0, 1, '0', '1'].includes(rows[0].restricted as number | string)) throw Error('无法核对目标父键规则，未发送 ALTER');
    strictParent = rows[0].restricted === 1 || rows[0].restricted === '1';
  }
  for (const key of incoming) {
    if (!indexes.some(index => supportsForeignKeyParentIndex(index, key.parentColumns, strictParent)))
      throw Error('入向外键「' + key.name + '」将失去完整父键索引，未发送 ALTER');
  }
  for (const key of evidence.entries) {
    if (!isTarget(key.child) || removedKeys.has(key.name)) continue;
    const supporting = indexes.filter(index => supportsForeignKeyParentIndex(index, key.childColumns, false));
    if (!supporting.length) throw Error('出向外键「' + key.name + '」将失去完整子键索引，未发送 ALTER');
    // SHOW CREATE 无法区分留存索引是否由外键自动创建。两种服务器都可能在新索引覆盖后自动移除它。
    if (supporting.some(index => selectedIndexes.has(index.name)) && supporting.some(index => !selectedIndexes.has(index.name)))
      throw Error('新索引可能使出向外键「' + key.name + '」的未选支持索引被自动移除，未发送 ALTER');
  }
}
