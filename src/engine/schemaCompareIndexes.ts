import type { SchemaComparePreview } from '../shared/schemaCompare';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import type { TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import { readSchemaCompareForeignKeys, type SchemaComparisonSnapshot } from './schemaCompare';
import { foreignKeyNamespaceRelationKey } from './tableForeignKeyNamespaceEvidence';
import { readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';
import { supportsForeignKeyParentIndex } from './tableForeignKeyDefinition';
import { readTableIndexDefinition } from './tableIndexDefinition';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { schemaGeneratedDependents, schemaGeneratedValueChanges } from './schemaCompareGenerated';
import { schemaColumnCollationNames } from './schemaCompareColumnCollation';
import { readTableDefaultEncodingTail } from './tableDefaultEncodingSql';

/** COPY 可将旧压缩块显示为索引提示。只在顶层引擎明确为 InnoDB 时按物理表块大小比较。 */
export function readSchemaCompareIndexes(document: TableColumnDefinitionDocument) {
  const { tail, reasons } = readTableDefaultEncodingTail(document.tail.raw, document.context);
  const ignoreInnoDbBlockSize = !reasons.length && tail.some((token, i) => token.kind === 'word' && token.value.toUpperCase() === 'ENGINE' &&
    tail[i + 1]?.value === '=' && tail[i + 2]?.kind === 'word' && tail[i + 2].value.toUpperCase() === 'INNODB');
  return readTableIndexDefinition(document, { ignoreInnoDbBlockSize });
}

export function schemaCompareFinalIndexes(target: readonly ParsedIndex[], source: readonly ParsedIndex[],
  statements: SchemaComparePreview['statements']): ParsedIndex[] {
  const edits = new Map(statements.filter(statement => statement.category === 'indexes').map(statement => [statement.name, statement.indexChange]));
  return [...target.filter(index => !edits.has(index.name)),
    ...source.filter(index => edits.has(index.name) && edits.get(index.name) !== 'drop')];
}

/** 跨库入向外键不在 SHOW CREATE 内。用同一份完整目录核对字段及索引的最终依赖。 */
export async function assertSchemaIndexAndColumnDependencies(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview, droppedColumns: ReadonlySet<string>): Promise<void> {
  const replacesIndex = preview.statements.some(statement => statement.category === 'indexes' &&
    (statement.indexChange === 'replace' || statement.indexChange === 'drop' || droppedColumns.size > 0));
  const addsIndex = preview.statements.some(statement => statement.category === 'indexes' && statement.indexChange === 'add');
  const changesIndex = replacesIndex || addsIndex;
  const generatedValues = schemaGeneratedValueChanges(source, target, preview.statements);
  const collated = schemaGeneratedDependents(target, schemaColumnCollationNames(preview.statements));
  if (!changesIndex && !droppedColumns.size && !generatedValues.size && !collated.size) return;
  const doc = structureDocumentOf(target);
  const removedKeys = new Set(preview.statements.filter(statement => statement.category === 'foreignKeys' && statement.destructive)
    .map(statement => statement.name));
  let incoming: { name: string; parentColumns: readonly string[] }[] = [];
  let outgoing: { name: string; childColumns: readonly string[] }[];
  if (replacesIndex || droppedColumns.size || generatedValues.size || collated.size) {
    const { evidence } = await readForeignKeyNamespace(context, { allowMacMode2: true, allowMysqlMode1: true });
    if (evidence.kind !== 'complete') throw Error('无法完整核对目标表的入向及出向外键依赖，未发送 ALTER');
    // 原生目录会保留 REFERENCES 中的库表拼写。按已核验的大小写规则匹配目标，才能覆盖跨库别名。
    const targetKey = foreignKeyNamespaceRelationKey(evidence.facts, target.target);
    const isTarget = (object: { database: string; table: string }) =>
      foreignKeyNamespaceRelationKey(evidence.facts, object) === targetKey;
    incoming = evidence.entries.filter(key => isTarget(key.parent) && !(isTarget(key.child) && removedKeys.has(key.name)));
    outgoing = evidence.entries.filter(key => isTarget(key.child) && !removedKeys.has(key.name));
  } else {
    // 增加索引时复核目标表的原有外键子键，避免服务器静默移除外键自动创建的辅助索引。
    const definition = readSchemaCompareForeignKeys(target, doc);
    if (!definition.complete) throw Error('无法核对目标表的出向外键依赖，未发送 ALTER');
    outgoing = definition.foreignKeys.flatMap(key => key.name && !removedKeys.has(key.name) ?
      [{ name: key.name, childColumns: key.childColumnNames }] : []);
  }
  for (const key of incoming) {
    if (key.parentColumns.some(name => droppedColumns.has(name.toLowerCase())))
      throw Error('所选字段仍被入向外键「' + key.name + '」引用，未发送 ALTER');
    if (key.parentColumns.some(name => generatedValues.has(name.toLowerCase())))
      throw Error('入向外键「' + key.name + '」引用了将重新计算的生成列，未发送 ALTER');
    if (key.parentColumns.some(name => collated.has(name.toLowerCase())))
      throw Error('入向外键「' + key.name + '」受字段排序规则变更影响，未发送 ALTER');
  }
  for (const key of outgoing) {
    if (key.childColumns.some(name => droppedColumns.has(name.toLowerCase())))
      throw Error('所选字段仍被出向外键「' + key.name + '」引用，未发送 ALTER');
    if (key.childColumns.some(name => generatedValues.has(name.toLowerCase())))
      throw Error('出向外键「' + key.name + '」引用了将重新计算的生成列，未发送 ALTER');
    if (key.childColumns.some(name => collated.has(name.toLowerCase())))
      throw Error('出向外键「' + key.name + '」受字段排序规则变更影响，未发送 ALTER');
  }
  if (!changesIndex) return;
  const indexes = schemaCompareFinalIndexes(readSchemaCompareIndexes(doc).indexes,
    readSchemaCompareIndexes(structureDocumentOf(source)).indexes, preview.statements);
  const selectedIndexes = new Set(preview.statements.filter(statement => statement.category === 'indexes').map(statement => statement.name));
  for (const column of doc.columns.filter(item => !droppedColumns.has(item.name.toLowerCase()) &&
    item.attributes.some(attribute => attribute.kind === 'auto-increment'))) {
    if (!indexes.some(index => index.method === 'BTREE' && !index.opaqueReasons.length &&
      index.parts[0]?.columnName === column.name && index.parts[0].prefixLength === undefined))
      throw Error('字段「' + column.name + '」将失去自增支持索引，未发送 ALTER');
  }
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
  for (const key of outgoing) {
    const supporting = indexes.filter(index => supportsForeignKeyParentIndex(index, key.childColumns, false));
    if (!supporting.length) throw Error('出向外键「' + key.name + '」将失去完整子键索引，未发送 ALTER');
    // SHOW CREATE 无法区分留存索引是否由外键自动创建。两种服务器都可能在新索引覆盖后自动移除它。
    if (supporting.some(index => selectedIndexes.has(index.name)) && supporting.some(index => !selectedIndexes.has(index.name)))
      throw Error('新索引可能使出向外键「' + key.name + '」的未选支持索引被自动移除，未发送 ALTER');
  }
}
