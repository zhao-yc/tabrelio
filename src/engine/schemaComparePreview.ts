import { isSchemaPrimaryKeyChange, needsSchemaCapacityValueCheck, schemaCompareDefaultEncoding, schemaCompareRowFormat, type SchemaCompareDifference, type SchemaComparePreview, type SchemaComparePreviewInput, type SchemaCompareResult } from '../shared/schemaCompare';
import { assertTableStructureExportable, columnRestateAccess } from '../shared/tableColumnPatches';
import { editableColumnType, tableDefinitionTokens } from './tableColumnDefinition';
import { structureDocumentOf } from './structureDefinition';
import { readTableForeignKeyDefinition } from './tableForeignKeyDefinition';
import { identifier, qualified, SqlScriptScanner } from './sql';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { compareNamespaceConflicts, comparisonRowKey } from './schemaCompareNamespace';
import { readSchemaCompareIndexes, schemaCompareFinalIndexes } from './schemaCompareIndexes';
import { planTableComment, readTableCommentTail, tableTailWithoutComment } from './tableCommentSql';
import { planSchemaEncoding, schemaColumnWithExplicitEncoding, schemaTableDefaultEncoding, schemaTableOptionsSignature } from './schemaCompareTableOptions';
import { tableDefaultEncodingClause, tableDefaultEncodingColumnReasons } from './tableDefaultEncodingSql';
import type { TableEncodingPair } from '../shared/tableDefaultEncoding';
import { tableCheckLimits } from '../shared/tableChecks';
import { readTableCheckDefinition } from './tableCheckDefinition';
import { portableSchemaCheckExpression, planSchemaCheck } from './schemaCompareChecks';
import { isSchemaColumnDrop, schemaColumnDropBlocks } from './schemaCompareColumnDrops';
import { addsSchemaForeignKey, schemaForeignKeyAddClause, schemaForeignKeyFinalSql, schemaForeignKeyPairForSource, schemaForeignKeyParentForTarget, schemaForeignKeyTemporaryName } from './schemaCompareForeignKeys';
import { portableSchemaGeneratedColumn, isSchemaGeneratedColumn, schemaGeneratedColumnReasons, schemaGeneratedDependencyBlocks } from './schemaCompareGenerated';
import { planSchemaColumnCollation, schemaColumnCollationIndexBlocks } from './schemaCompareColumnCollation';
import { isSchemaRowFormat, sameSchemaRowStorage, schemaRowStorageOptions, schemaRowStoragePlan } from './schemaCompareRowFormat';
import { schemaCapacityValueBlocks, schemaColumnCapacityChange } from './schemaCompareCapacity';
import { portableSchemaColumn, portableSchemaColumnMetadataSql, portableSchemaIndexSql, isPortableSchemaIndex, usesPortableSchemaDefinitions } from './schemaComparePortable';

const tableOptions = ['COMMENT', schemaCompareDefaultEncoding, schemaCompareRowFormat];

export function schemaCompareSupportsColumnChange(row: SchemaCompareDifference, changesCapacity: boolean, columnCollation = false, columnCharset = false): boolean {
  return row.changedProperties.every(property => ['nullable', 'default', 'comment', 'position'].includes(property) ||
    changesCapacity && property === 'type' || columnCollation && property === 'collation' || columnCharset && property === 'charset');
}

export function schemaCompareNeedsCheckedCopy(statement: SchemaComparePreview['statements'][number]): boolean {
  return !!(statement.nullability || statement.increasesCapacity || needsSchemaCapacityValueCheck(statement) || statement.movesColumn || statement.indexChange ||
    statement.checkChange || statement.generatedColumn || statement.columnCollation || isSchemaColumnDrop(statement) || isSchemaRowFormat(statement));
}

/** 需要复制的变更合并在第一条 ALTER，SHARED 在服务器校验现有记录时阻止并发写入。 */
export function schemaCompareAlterOptions(target: SchemaComparisonSnapshot, statements: SchemaComparePreview['statements']): string[] | undefined {
  const foreignKeys = statements.filter(statement => statement.category === 'foreignKeys');
  const mixedForeignKeys = foreignKeys.some(statement => statement.destructive) && foreignKeys.some(addsSchemaForeignKey);
  const checkedCopy = statements.some(schemaCompareNeedsCheckedCopy);
  const mysql = target.context.dialect === 'mysql';
  if ((checkedCopy || mixedForeignKeys) && !(mysql ? /^8\.[04]\./ : /^(?:10\.11|11\.4)\./).test(target.serverVersion)) return;
  if (!checkedCopy && statements.some(statement => statement.category === 'tableOptions' && statement.name === schemaCompareDefaultEncoding) &&
      statements.every(statement => statement.category === 'tableOptions')) return ['ALGORITHM=INPLACE', 'LOCK=NONE'];
  return mixedForeignKeys || checkedCopy ? ['ALGORITHM=COPY', 'LOCK=SHARED'] : [];
}

/** 根据可信原始快照生成审查稿；不提供执行令牌，不绕过依赖与不支持项。 */
export function buildSchemaComparePreview(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot, report: Pick<SchemaCompareResult, 'rows' | 'counts' | 'expiresAt'>,
  selections: SchemaComparePreviewInput['selections'], targetDefaultCollation?: string,
  targetColumnCollations: SchemaComparePreviewInput['targetColumnCollations'] = []): SchemaComparePreview {
  const sourceDoc = structureDocumentOf(source), targetDoc = structureDocumentOf(target);
  const portableDefinitions = usesPortableSchemaDefinitions(source, target);
  const sourceIndexes = readSchemaCompareIndexes(sourceDoc), targetIndexes = readSchemaCompareIndexes(targetDoc);
  const sourceKeys = readTableForeignKeyDefinition(sourceDoc, source.target.database, source.serverVersion);
  const targetKeys = readTableForeignKeyDefinition(targetDoc, target.target.database, target.serverVersion);
  const statements: SchemaComparePreview['statements'] = [], blocked: SchemaComparePreview['blocked'] = [];
  const alter = `ALTER TABLE ${qualified(target.target.database, target.target.table)} `;
  const global: string[] = [];
  const sourceComment = readTableCommentTail(sourceDoc.tail.raw, source.context);
  const targetComment = readTableCommentTail(targetDoc.tail.raw, target.context);
  const ordinaryComments = !sourceComment.reasons.length && !targetComment.reasons.length;
  const sourceOptions = ordinaryComments ? tableTailWithoutComment(sourceDoc.tail.raw, sourceComment) : sourceDoc.tail.raw;
  const targetOptions = ordinaryComments ? tableTailWithoutComment(targetDoc.tail.raw, targetComment) : targetDoc.tail.raw;
  const syncEncoding = selections.some(item => item.category === 'tableOptions' && item.name === schemaCompareDefaultEncoding);
  let plannedEncoding: TableEncodingPair | undefined;
  const syncStorage = selections.some(isSchemaRowFormat);
  const sourceEncoding = syncEncoding ? schemaTableDefaultEncoding(sourceOptions, source) : undefined;
  const targetEncoding = syncEncoding ? schemaTableDefaultEncoding(targetOptions, target) : undefined;
  const alignStorage = syncStorage || source.rowStorage && target.rowStorage && sameSchemaRowStorage(source.rowStorage, target.rowStorage);
  const sourceTailSql = sourceEncoding?.withoutEncoding ?? sourceOptions, targetTailSql = targetEncoding?.withoutEncoding ?? targetOptions;
  const sourceStorage = alignStorage ? schemaRowStorageOptions(sourceTailSql, source) : undefined;
  const targetStorage = alignStorage ? schemaRowStorageOptions(targetTailSql, target) : undefined;
  const sourceTail = schemaTableOptionsSignature(sourceStorage?.withoutStorage ?? sourceTailSql, source.context);
  const targetTail = schemaTableOptionsSignature(targetStorage?.withoutStorage ?? targetTailSql, target.context);
  const onlyTableOptions = selections.every(item => item.category === 'tableOptions' && tableOptions.includes(item.name));
  const selected = selections.map(selection => {
    const row = report.rows.find(item => item.category === selection.category && item.name === selection.name);
    if (!row || row.status === 'same') throw new Error('所选差异不存在或已相同，请重新比较');
    return row;
  });
  const independentCollations = selected.every(row => row.category === 'columns' && row.status === 'changed' &&
    row.changedProperties.includes('collation') || row.category === 'tableOptions' && tableOptions.includes(row.name));
  // 独立的表选项及显式列编码从已核对的来源片段生成，无须搬运原表默认设置。
  if (!portableDefinitions && !onlyTableOptions && !independentCollations && sourceTail.signature !== targetTail.signature) global.push('其它表尾选项不同，不能从未覆盖属性推断可安全同步');
  if (sourceTail.unsupported || targetTail.unsupported) global.push('分区、版本表或可执行表选项需要专门核验，本轮不生成 SQL');
  try { assertTableStructureExportable(targetDoc, target.normalizedMode); } catch { global.push('目标含不能保真重述的默认值或 SQL 模式，本轮不生成 ALTER'); }
  const sourceVersion = source.serverVersion.match(/^\d+\.\d+(?=\.)/)?.[0], targetVersion = target.serverVersion.match(/^\d+\.\d+(?=\.)/)?.[0];
  const supportedVersions = source.context.dialect === 'mysql' ? ['5.7', '8.0', '8.4'] : ['10.11', '11.4'];
  if (portableDefinitions) {
    const innoDB = (document: typeof sourceDoc) => tableDefinitionTokens(document.tail.raw, document.context)
      .some((token, index, tokens) => token.kind === 'word' && token.value.toUpperCase() === 'ENGINE' &&
        tokens[index + 1]?.value === '=' && tokens[index + 2]?.value.toUpperCase() === 'INNODB');
    if (!ordinaryComments || !innoDB(sourceDoc) || !innoDB(targetDoc)) global.push('按目标重建定义需要两端均为已核对表选项的普通 InnoDB 表');
  } else {
    if (!sourceVersion || !targetVersion || !supportedVersions.includes(sourceVersion) || source.context.dialect !== target.context.dialect || sourceVersion !== targetVersion) global.push('未核对的方言或版本组合仅展示差异');
    if (source.normalizedMode !== target.normalizedMode || JSON.stringify(source.context.mode) !== JSON.stringify(target.context.mode)) global.push('两侧 SQL 模式不同，原片段的字面量语义不能直接搬运');
    if (!onlyTableOptions && !independentCollations && !syncEncoding && JSON.stringify(source.tableEncoding) !== JSON.stringify(target.tableEncoding)) global.push('表默认字符集或排序规则不同，不能依赖隐含字符集重述字段');
    if (report.counts.unknown > 0) global.push('快照存在不可可靠比较项，不能证明依赖完整');
  }
  const selectedColumns = new Set(selected.filter(row => row.category === 'columns' && row.status === 'added').map(row => row.name));
  const droppingColumns = new Set(selected.filter(row => row.category === 'columns' && row.status === 'removed').map(row => row.name));
  const currentPrimary = targetIndexes.indexes.find(index => index.kind === 'primary');
  const selectedPrimary = selected.find(row => row.category === 'indexes' && row.name === 'PRIMARY');
  const finalPrimary = !selectedPrimary ? currentPrimary : selectedPrimary.status === 'removed' ? undefined :
    sourceIndexes.indexes.find(index => index.kind === 'primary');
  const checks = droppingColumns.size || selected.some(row => row.category === 'checks') ? {
    source: readTableCheckDefinition(sourceDoc, source.serverVersion), target: readTableCheckDefinition(targetDoc, target.serverVersion),
  } : undefined;
  const namespaceConflicts = compareNamespaceConflicts(source, target, selected, { columns: targetDoc.columns.map(column => column.name), indexes: targetIndexes.indexes.map(index => index.name), foreignKeys: targetKeys.foreignKeys.flatMap(key => key.name ? [key.name] : []) });
  const originalOrder = targetDoc.columns.map(column => column.name), columnOrder = originalOrder.filter(name => !droppingColumns.has(name));
  const availableColumns = new Set([...columnOrder, ...selectedColumns]);
  const targetDefinitions = new Set<string>();
  type PortableColumn = NonNullable<ReturnType<typeof portableSchemaColumn>>;
  const compatibleColumns = new Map<string, { source: PortableColumn; target: PortableColumn }>();
  const portableColumns = new Set<string>();
  const portableGeneratedColumns = new Set<string>();
  const collatedColumns = new Set<string>();
  const mappedCollations = new Map(targetColumnCollations.map(item => [item.name, item.collation]));
  if (portableDefinitions) {
    const sourceEncodings = new Map(source.encodings.map(item => [item.name, item]));
    const targetEncodings = new Map(target.encodings.map(item => [item.name, item]));
    for (const column of sourceDoc.columns) {
      const current = targetDoc.columnsByName.get(column.name);
      if (!current) continue;
      if (isSchemaGeneratedColumn(column) && isSchemaGeneratedColumn(current)) {
        const left = portableSchemaGeneratedColumn(column, source, sourceDoc)?.properties;
        const right = portableSchemaGeneratedColumn(current, target, targetDoc)?.properties;
        if (left && right && JSON.stringify({ ...left, comment: undefined }) === JSON.stringify({ ...right, comment: undefined }))
          portableGeneratedColumns.add(column.name);
        continue;
      }
      const left = portableSchemaColumn(column, source, sourceEncodings.get(column.name));
      const right = portableSchemaColumn(current, target, targetEncodings.get(column.name));
      if (left && right && left.properties.charset === right.properties.charset && left.properties.collation === right.properties.collation) {
        compatibleColumns.set(column.name, { source: left, target: right });
        // 索引使用已匹配的目标字段，或使用本批先行核准的类型及可空性变更。
        if (left.properties.nullable === right.properties.nullable && JSON.stringify(left.properties.type) === JSON.stringify(right.properties.type))
          portableColumns.add(column.name);
      }
    }
  }
  /** 顺序固定为删除旧外键、字段、索引、增加外键，避免依赖未就绪。 */
  const rank = (row: SchemaCompareDifference) => row.category === 'foreignKeys' && row.status === 'removed' ? 0 : row.category === 'columns' ? 1 : row.category === 'indexes' ? 2 : 3;
  selected.sort((a, b) => rank(a) - rank(b) || (a.source?.ordinal ?? 0) - (b.source?.ordinal ?? 0));
  for (const row of selected) {
    const reasons = [...global, ...row.reasons, ...(namespaceConflicts.get(comparisonRowKey(row)) ?? [])];
    const column = row.category === 'columns' ? sourceDoc.columnsByName.get(row.name) : undefined;
    const current = row.category === 'columns' ? targetDoc.columnsByName.get(row.name) : undefined;
    const generated = isSchemaGeneratedColumn(column) || isSchemaGeneratedColumn(current);
    const columnEncoding = row.status === 'changed' && !!column && !!current && !generated && row.changedProperties.includes('collation');
    const selectedCollation = row.category === 'columns' ? mappedCollations.get(row.name) : undefined;
    const movesColumn = row.category === 'columns' && row.status === 'changed' && row.changedProperties.includes('position');
    const positionOnly = movesColumn && row.changedProperties.length === 1 ? current : undefined;
    const columnMetadata = portableDefinitions && !generated && row.category === 'columns' && row.status === 'changed' &&
      !positionOnly && row.changedProperties.length > 0 &&
      row.changedProperties.every(property => ['default', 'comment', 'nullable', 'type', 'position'].includes(property));
    const portableIndex = portableDefinitions && row.category === 'indexes' &&
      (row.name === 'PRIMARY' || row.status === 'added' || row.status === 'changed');
    // 移除目标独有对象只引用目标名称，复用现有删列及删索引的依赖核对，无须移植源定义。
    const removesTargetObject = row.status === 'removed' && (row.category === 'columns' || row.category === 'indexes');
    let clause: string | undefined, destructive = false;
    let capacityChange: ReturnType<typeof schemaColumnCapacityChange>;
    let nullability: SchemaComparePreview['statements'][number]['nullability'];
    let indexChange: SchemaComparePreview['statements'][number]['indexChange'];
    let checkChange: SchemaComparePreview['statements'][number]['checkChange'];
    let foreignKeyReplacement: SchemaComparePreview['statements'][number]['foreignKeyReplacement'];
    let generatedColumn: SchemaComparePreview['statements'][number]['generatedColumn'];
    let explicitCollation: string | undefined;
    let convertsCharset = false;
    if (selectedCollation && !columnEncoding) reasons.push('替代排序规则必须用于已选字段的编码差异');
    if (portableDefinitions && !(columnMetadata || columnEncoding || positionOnly || portableIndex || removesTargetObject || row.category === 'foreignKeys' || row.category === 'checks' ||
        row.category === 'columns' && (row.status === 'added' || generated && row.status === 'changed') ||
        row.category === 'tableOptions' && tableOptions.includes(row.name)))
      reasons.push('按目标重建支持普通字段、生成列、主键、兼容的二级索引、出向外键、表级 CHECK、表备注、表默认编码及 InnoDB 行格式');
    if (columnMetadata) {
      const pair = compatibleColumns.get(row.name);
      if (!current || !pair || pair.source.properties.autoIncrement || pair.target.properties.autoIncrement)
        reasons.push('按目标同步字段需要编码一致且定义可核对的普通字段');
      else {
        const portable = pair.source;
        if (row.changedProperties.includes('type')) {
          const next = portable.properties.type;
          capacityChange = schemaColumnCapacityChange(pair.target.properties.type, next);
          if (!capacityChange) reasons.push('该类型变化无法按共同的字段容量、精确数值或候选值规则同步');
          if (target.context.dialect === 'mysql' && next.kind === 'decimal' && next.scale > 30)
            reasons.push('目标 MySQL 的 DECIMAL 小数位上限为 30');
        }
        if (row.changedProperties.includes('nullable')) {
          nullability = portable.properties.nullable ? 'nullable' : 'required';
          if (nullability === 'nullable' && finalPrimary?.parts.some(part => part.columnName === row.name))
            reasons.push('目标字段仍属于主键，不能改为允许 NULL');
          if (nullability === 'required') {
            if (!targetKeys.complete) reasons.push('无法核对目标出向外键的引用动作');
            const conflict = targetKeys.foreignKeys.find(key => key.childColumnNames.includes(row.name) &&
              (key.onDelete === 'SET NULL' || key.onUpdate === 'SET NULL'));
            if (conflict) reasons.push('目标外键「' + conflict.name + '」使用 SET NULL，引用字段须允许 NULL');
          }
        }
        if (!reasons.length) {
          try {
            clause = portableSchemaColumnMetadataSql(portable, current, targetDoc, row.changedProperties, target.normalizedMode, syncEncoding);
            portableColumns.add(row.name);
          } catch (error) { reasons.push(error instanceof Error ? error.message : '无法按目标生成字段属性变更'); }
        }
      }
    } else if (row.category === 'columns') {
      if (row.status === 'removed' && current) {
        if (report.rows.some(item => item.category === 'unclassified' && item.target)) reasons.push('目标含未分类约束，无法完整核对删列依赖');
        clause = `DROP COLUMN ${identifier(row.name)}`;
        destructive = true;
      }
      else if (column) {
        // 只移位时重述目标原定义，保留目标的自增、自动更新时间等既有属性。
        const definition = positionOnly || column;
        if (positionOnly) targetDefinitions.add(row.name);
        const access = columnRestateAccess(definition, target.context.dialect);
        if (!access.editable) reasons.push(access.reason ?? '字段不能可靠重述');
        if (generated) {
          reasons.push(...schemaGeneratedColumnReasons(source, target, row, column, current));
          generatedColumn = row.status === 'added' ? 'add' : 'modify';
        } else if (positionOnly) {
          if (!definition.access.position.editable) reasons.push(definition.access.position.reason ?? '字段顺序不能安全修改');
          if (definition.default.kind === 'literal' && definition.default.value === '' && target.normalizedMode.split(',').includes('EMPTY_STRING_IS_NULL'))
            reasons.push('目标 SQL 模式会把空字符串默认值解释为 NULL');
        } else if (column.attributes.some(attribute => !['nullable', 'default', 'comment', 'charset', 'collation'].includes(attribute.kind)))
          reasons.push('自增、更新表达式或其它属性需要额外依赖核验');
        if (row.status === 'changed' && !generatedColumn) {
          if (current && columnEncoding) {
            try {
              const plan = planSchemaColumnCollation(source, target, column, current, selectedCollation);
              explicitCollation = plan.definition;
              convertsCharset = plan.before.charset !== plan.next.charset;
            }
            catch (error) { reasons.push(error instanceof Error ? error.message : '无法核对字段排序规则'); }
          }
          if (row.changedProperties.includes('type')) {
            capacityChange = schemaColumnCapacityChange(current && editableColumnType(current, target.context), editableColumnType(column, source.context));
            if (!capacityChange) reasons.push('该类型变化无法按字段容量、精确数值或同类候选值同步');
          }
          if (!schemaCompareSupportsColumnChange(row, true, !!explicitCollation, convertsCharset))
            reasons.push('编码及其它属性变化需要完整依赖和数据核验，本轮不生成');
          if (row.changedProperties.includes('nullable')) {
            nullability = column.nullable === true ? 'nullable' : 'required';
            if (nullability === 'nullable' && finalPrimary?.parts.some(part => part.columnName === row.name))
              reasons.push('目标字段仍属于主键，不能改为允许 NULL');
          }
        }
        let definitionSql = explicitCollation ?? definition.raw.trim();
        if (portableDefinitions && generatedColumn) {
          const portable = portableSchemaGeneratedColumn(definition, positionOnly ? target : source, positionOnly ? targetDoc : sourceDoc);
          if (!portable || target.context.dialect === 'mariadb' && !portable.properties.nullable ||
              target.context.dialect === 'mysql' && portable.properties.type.kind === 'decimal' && portable.properties.type.scale > 30)
            reasons.push('目标方言不支持该生成列定义、可空性或精度');
          else {
            definitionSql = portable.definition(target.context.mode.noBackslashEscapes, current?.type.raw);
            if (!reasons.length) portableGeneratedColumns.add(column.name);
          }
        } else if (portableDefinitions && row.status === 'added') {
          const portable = portableSchemaColumn(column, source);
          if (!portable || portable.properties.autoIncrement || !column.nullable && column.default.kind !== 'literal')
            reasons.push('新增字段需要可按目标重建的定义，并为目标现有记录明确提供 NULL 或固定默认值');
          else {
            definitionSql = portable.definition(target.context.mode.noBackslashEscapes);
            if (!reasons.length) portableColumns.add(column.name);
          }
        } else if (syncEncoding && !explicitCollation) {
          try { definitionSql = schemaColumnWithExplicitEncoding(definition, positionOnly ? target : source); }
          catch (error) { reasons.push(error instanceof Error ? error.message : '无法确认字段实际编码'); }
        }
        clause = `${row.status === 'added' ? 'ADD' : 'MODIFY'} COLUMN ${definitionSql}`;
      }
    } else if (row.category === 'indexes') {
      const index = sourceIndexes.indexes.find(item => item.name === row.name);
      const current = targetIndexes.indexes.find(item => item.name === row.name);
      const primary = row.name === 'PRIMARY';
      const drop = primary ? 'DROP PRIMARY KEY' : `DROP INDEX ${identifier(row.name)}`;
      const secondary = (item: typeof index) => item && (item.kind === 'ordinary' || item.kind === 'unique') &&
        item.method === 'BTREE' && !item.opaqueReasons.length;
      if (primary) {
        const supportedPrimary = (item: typeof index, document: typeof sourceDoc) => item?.kind === 'primary' && item.method === 'BTREE' &&
          !item.opaqueReasons.length && (!portableDefinitions || isPortableSchemaIndex(item)) && item.parts.length > 0 && item.parts.every(part => {
            const column = part.columnName ? document.columnsByName.get(part.columnName) : undefined;
            return part.prefixLength === undefined && !part.expressionSql && column && column.nullable === false &&
              !column.attributes.some(attribute => attribute.kind === 'generated' || attribute.kind === 'visibility');
          });
        if (row.status !== 'added' && !supportedPrimary(current, targetDoc) || row.status !== 'removed' && !supportedPrimary(index, sourceDoc))
          reasons.push('主键同步仅支持使用完整普通非空字段的 BTREE 主键');
        else {
          indexChange = row.status === 'removed' ? 'drop' : row.status === 'changed' ? 'replace' : 'add';
          destructive = indexChange !== 'add';
        }
        if (indexChange === 'add' || indexChange === 'replace') {
          // 字段先于主键生成。使用实际将写入的列定义，防止服务器隐式把未选择的字段改成 NOT NULL。
          const changedColumns = new Set(statements.filter(statement => statement.category === 'columns' && !targetDefinitions.has(statement.name))
            .map(statement => statement.name));
          for (const part of index!.parts) {
            const name = part.columnName!;
            const column = (changedColumns.has(name) ? sourceDoc : targetDoc).columnsByName.get(name);
            if (!availableColumns.has(name) || portableDefinitions && !portableColumns.has(name) && !collatedColumns.has(name) || !column || column.nullable !== false ||
                column.attributes.some(attribute => attribute.kind === 'generated' || attribute.kind === 'visibility'))
              reasons.push('目标主键字段「' + name + '」须为完整普通 NOT NULL 字段且类型与编码相容，请一并选择所需字段变更');
          }
        }
      } else if (row.status === 'changed' || row.status === 'removed') {
        if (!secondary(current) || row.status === 'changed' && !secondary(index)) reasons.push('仅支持重建或移除可核对的普通及唯一 BTREE 索引');
        else { indexChange = row.status === 'changed' ? 'replace' : 'drop'; destructive = true; }
      }
      if (portableIndex && !primary) {
        if (!index || !isPortableSchemaIndex(index) ||
            row.status === 'changed' && (!current || !isPortableSchemaIndex(current)) ||
            index.parts.some(part => !portableColumns.has(part.columnName!) && !portableGeneratedColumns.has(part.columnName!) && !collatedColumns.has(part.columnName!)))
          reasons.push('按目标重建索引需要普通或唯一 BTREE，以及已核对的目标字段类型、可空性和编码');
        else {
          indexChange = row.status === 'added' ? 'add' : 'replace';
          clause = (indexChange === 'replace' ? drop + ',\n  ' : '') + portableSchemaIndexSql(index, target.context.mode.noBackslashEscapes);
        }
      } else if (indexChange === 'drop') clause = drop;
      else if (row.status === 'added' || indexChange === 'replace') {
        if (!index || index.opaqueReasons.length || !['ordinary', 'unique', 'primary'].includes(index.kind) ||
            index.parts.some(part => !part.columnName || !availableColumns.has(part.columnName))) reasons.push('索引属性或字段依赖不完整');
        else if (index.kind === 'primary' && currentPrimary && indexChange !== 'replace') reasons.push('目标已存在主键，不能隐式重建');
        else clause = (indexChange === 'replace' ? drop + ',\n  ' : '') +
          (portableDefinitions ? portableSchemaIndexSql(index, target.context.mode.noBackslashEscapes) : `ADD ${index.rawSql.trim()}`);
      }
    } else if (row.category === 'foreignKeys') {
      if (row.status === 'removed') { clause = `DROP FOREIGN KEY ${identifier(row.name)}`; destructive = true; }
      else {
        const original = sourceKeys.foreignKeys.find(item => item.name === row.name);
        const pairedParent = schemaForeignKeyPairForSource(source, original?.parentTarget);
        const parentTarget = schemaForeignKeyParentForTarget(source, target, original?.parentTarget);
        const key = original && { ...original, parentTarget };
        if (!key?.parentTarget || !key.onDelete || !key.onUpdate || key.opaqueReasons.length || key.childColumnNames.some(name =>
          !availableColumns.has(name) || portableDefinitions && !portableColumns.has(name))) reasons.push('外键定义或字段依赖不完整');
        else if (!portableDefinitions && !pairedParent && source.target.database !== target.target.database) reasons.push('跨库外键不能自动映射父库或父表，请在多表清单中配对父表');
        else if (row.status === 'changed' && !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(row.name)) reasons.push('原外键名称不在可完整核验范围');
        else if (!portableDefinitions && !pairedParent && row.status === 'changed' && key.parentTarget.database === source.target.database &&
            key.parentTarget.table === source.target.table && source.target.table !== target.target.table)
          reasons.push('异名表之间的自引用外键请先明确父表映射');
        else {
          // 列名前导相同不代表能支撑外键，全文和空间索引必须排除；完整命名空间门槛继续独立保留。
          const supported = schemaCompareFinalIndexes(targetIndexes.indexes, sourceIndexes.indexes, statements)
            .some(index => ['ordinary', 'unique', 'primary'].includes(index.kind) && index.method === 'BTREE' && !index.opaqueReasons.length &&
              key.childColumnNames.every((name, i) => index.parts[i]?.columnName === name && !index.parts[i]?.prefixLength));
          if (!supported) reasons.push('外键缺少明确的完整前导支撑索引，不依赖服务器隐式建索引');
          clause = schemaForeignKeyAddClause(key, row.name);
          if (row.status === 'changed') {
            const temporaryName = schemaForeignKeyTemporaryName(target.target, row.name);
            foreignKeyReplacement = { temporaryName, finalClause: 'DROP FOREIGN KEY ' + identifier(temporaryName) + ',\n  ' + clause };
            clause = 'DROP FOREIGN KEY ' + identifier(row.name) + ',\n  ' + schemaForeignKeyAddClause(key, temporaryName);
            destructive = true;
          }
        }
      }
    } else if (row.category === 'checks' && checks) {
      try {
        const check = planSchemaCheck(row, checks.source, checks.target, target.context.dialect, target.serverVersion, portableDefinitions ? expression => {
          const projected = portableSchemaCheckExpression(expression, sourceDoc, source.encodings, target.context, target.normalizedMode);
          const missing = projected.references.find(name => !portableColumns.has(name));
          if (missing) throw Error('CHECK 引用的目标字段「' + missing + '」尚未配对兼容定义，请一并选择所需字段变更');
          return projected.sql;
        } : undefined);
        const sameNamespace = source.namespace && target.namespace && source.namespace.serverIdentity === target.namespace.serverIdentity &&
          (target.namespace.identifierCase === 0 ? source.target.database === target.target.database :
            source.target.database.toLowerCase() === target.target.database.toLowerCase());
        if (check.change === 'add' && target.context.dialect === 'mysql' && sameNamespace)
          reasons.push('源 CHECK 名称已被同一实例同库的源表占用');
        clause = check.clause;
        checkChange = check.change;
        destructive = check.disables || check.change === 'replace';
      } catch (error) { reasons.push(error instanceof Error ? error.message : '无法生成 CHECK 变更'); }
    } else if (row.category === 'tableOptions' && row.name === 'COMMENT') {
      if (!ordinaryComments) reasons.push('无法准确解析普通表注释');
      else if (row.status === 'changed') {
        try {
          const { sql } = planTableComment(target.target.database, target.target.table, targetComment.comment, sourceComment.comment, target.context);
          clause = sql.slice(alter.length, -1);
        } catch (error) { reasons.push(error instanceof Error ? error.message : '无法生成表注释变更'); }
      }
    } else if (row.category === 'tableOptions' && row.name === schemaCompareDefaultEncoding && sourceEncoding && targetEncoding) {
      reasons.push(...sourceEncoding.reasons, ...targetEncoding.reasons);
      if (row.status === 'changed' && !reasons.length) {
        try {
          if (portableDefinitions) reasons.push(...tableDefaultEncodingColumnReasons(target));
          if (!reasons.length) {
            const pair = planSchemaEncoding(source.tableEncoding, target.defaultCollations, {
              requireCatalog: portableDefinitions, crossFamily: source.context.dialect !== target.context.dialect,
            }, targetDefaultCollation);
            clause = tableDefaultEncodingClause(pair);
            plannedEncoding = pair;
          }
        } catch (error) { reasons.push(error instanceof Error ? error.message : '无法确认目标表默认编码'); }
      }
    } else if (isSchemaRowFormat(row) && sourceStorage && targetStorage) {
      reasons.push(...sourceStorage.reasons, ...targetStorage.reasons);
      if (row.status === 'changed' && !reasons.length) {
        try { clause = schemaRowStoragePlan(source, target); }
        catch (error) { reasons.push(error instanceof Error ? error.message : '无法确认目标支持的行格式'); }
      }
    } else reasons.push('未分类约束不生成 SQL');
    if (clause && column && !reasons.length && (row.status === 'added' || movesColumn)) {
      // 普通属性、编码和生成列共用定位。同批缺列须已计划，跳过未选或被阻止的缺列。
      const previous = sourceDoc.columns.slice(0, column.ordinal).filter(item => availableColumns.has(item.name)).at(-1);
      const oldIndex = columnOrder.indexOf(column.name);
      if (oldIndex >= 0) columnOrder.splice(oldIndex, 1);
      const newIndex = previous ? columnOrder.indexOf(previous.name) + 1 : 0;
      columnOrder.splice(newIndex, 0, column.name);
      clause += previous ? ` AFTER ${identifier(previous.name)}` : ' FIRST';
    }
    if (!clause && reasons.length === 0) reasons.push('该差异暂不支持 SQL 生成');
    if (reasons.length) {
      blocked.push({ category: row.category, name: row.name, reasons: [...new Set(reasons)] });
      // 不能依赖刚才被阻止的新增字段继续生成后续索引或外键。
      if (row.category === 'columns' && row.status === 'added') availableColumns.delete(row.name);
    } else {
      if (explicitCollation) collatedColumns.add(row.name);
      statements.push({ category: row.category, name: row.name, sql: `${alter}${clause};`, destructive,
        ...(nullability ? { nullability } : {}), ...(capacityChange === 'increase' ? { increasesCapacity: true } : {}),
        ...(capacityChange === 'reduce' ? { reducesCapacity: true } : {}), ...(movesColumn ? { movesColumn: true } : {}),
        ...(capacityChange === 'convert' ? { numericConversion: true } : {}),
        ...(capacityChange === 'members' ? { columnMembers: true } : {}),
        ...(generatedColumn ? { generatedColumn } : {}), ...(explicitCollation ? { columnCollation: true as const } : {}),
        ...(convertsCharset ? { columnCharset: true as const } : {}),
        ...(selectedCollation ? { targetColumnCollation: selectedCollation } : {}),
        ...(indexChange ? { indexChange } : {}), ...(checkChange ? { checkChange } : {}), ...(foreignKeyReplacement ? { foreignKeyReplacement } : {}) });
    }
  }
  if (!blocked.length) blocked.push(...schemaGeneratedDependencyBlocks(source, target, sourceDoc, targetDoc, statements, columnOrder, targetDefinitions));
  if (!blocked.length) blocked.push(...schemaCapacityValueBlocks(target, statements));
  if (!blocked.length && (droppingColumns.size || statements.some(statement => statement.columnCollation))) {
    const finalIndexes = schemaCompareFinalIndexes(targetIndexes.indexes, sourceIndexes.indexes, statements);
    if (droppingColumns.size && checks)
      blocked.push(...schemaColumnDropBlocks(sourceDoc, targetDoc, checks, finalIndexes, statements, columnOrder, targetDefinitions));
    blocked.push(...schemaColumnCollationIndexBlocks(target, finalIndexes, statements));
  }
  const placesColumns = statements.some(statement => statement.movesColumn || isSchemaColumnDrop(statement) ||
    selectedColumns.has(statement.name) && statement.category === 'columns');
  if (placesColumns && !blocked.length &&
      selected.every(row => row.category === 'columns' && row.changedProperties.length === 1 && row.changedProperties[0] === 'position') &&
      columnOrder.every((name, index) => originalOrder[index] === name)) {
    for (const row of selected) blocked.push({ category: row.category, name: row.name,
      reasons: ['本次选择未改变目标字段顺序，请一并选择需要移动的前置字段'] });
  }
  const options = schemaCompareAlterOptions(target, statements);
  if (options && statements.some(statement => statement.checkChange)) {
    const sql = alter + [...statements.map(statement => statement.sql.slice(alter.length, -1)), ...options].join(',\n  ') + ';';
    const scanner = new SqlScriptScanner(target.context.mode.noBackslashEscapes, target.context.mode.ansiQuotes);
    if (Buffer.byteLength(sql) > tableCheckLimits.ddlBytes || scanner.push(sql, true).length !== 1) {
      for (const statement of statements.filter(item => item.checkChange)) blocked.push({ category: statement.category, name: statement.name,
        reasons: ['CHECK 同步须为一条有界的完整 ALTER'] });
    }
  }
  if (!options) {
    for (const statement of statements) {
      if (schemaCompareNeedsCheckedCopy(statement)) blocked.push({ category: statement.category, name: statement.name, reasons: ['目标版本不支持本批所需的变更与复制算法'] });
      if (statement.category === 'foreignKeys') blocked.push({ category: statement.category, name: statement.name, reasons: [
        statement.foreignKeyReplacement ? '目标版本尚未验证同名外键的两步同步' : '目标版本尚未验证同一条 ALTER 内的外键增删；请先新增并核验，再单独选择删除',
      ] });
    }
  }
  // 多条 ALTER 不能整体回滚；一项不能生成就撤回整批，包括排在前面的外键删除。
  if (blocked.length) {
    const withheld = new Set(blocked.map(comparisonRowKey));
    for (const row of selected) if (!withheld.has(comparisonRowKey(row))) blocked.push({ category: row.category, name: row.name, reasons: ['本批所选差异含冲突或不支持项，已一并阻止；未生成任何删除或新增 SQL，请处理映射后重新预览'] });
    statements.length = 0;
  }
  const warnings = ['这是基于短期快照的审查稿，未执行同步；执行前必须重新读取目标及关联父表并核对权限、数据和完整依赖。', 'ALTER TABLE 会隐式提交，可能锁表或重建表；多条语句不构成可回滚事务。', portableDefinitions ? '跨版本或跨系列同步按目标会话生成所选字段、生成列、主键、二级索引、出向外键、表级 CHECK 和表备注。' : '审查稿不验证入向外键、父表键及已有数据的兼容性。本次表选项支持普通表注释、表默认编码和 InnoDB 行格式。', `审查稿使用目标会话 SQL 模式 ${JSON.stringify(target.normalizedMode)}；不能在其它模式直接执行。`];
  if (statements.some(statement => statement.checkChange)) warnings.push('生效的 CHECK 由服务器核对存量数据，违反约束会拒绝整条 ALTER。MariaDB 执行会话须开启 check_constraint_checks。');
  if (statements.some(statement => statement.category === 'tableOptions' && statement.name === 'COMMENT')) warnings.push('表注释执行前按目标字符编码和长度复核，完成后从目标目录精确回读。');
  if (statements.some(statement => statement.category === 'tableOptions' && statement.name === schemaCompareDefaultEncoding))
    warnings.push('表默认字符集和排序规则用于后续新增字段，已有字段继续使用自身的编码。同批新增或重述字段使用明确的列编码。');
  if (blocked.length) warnings.push('所选差异包含冲突或不支持项，已阻止整批预览；未生成任何 SQL，不会提供先删除后失败的部分脚本。');
  if (statements.some(item => item.category === 'foreignKeys' && item.destructive && !item.foreignKeyReplacement))
    warnings.push('本审查稿包含删除外键，会移除目标的引用完整性约束；必须人工复核。');
  const finalForeignKeySql = schemaForeignKeyFinalSql(alter, statements);
  if (finalForeignKeySql) warnings.push('同名外键同步使用两条各自原子的 ALTER。第一条验证存量记录并切换约束，第二条恢复原名。若第二条中断，请按实际目录核对临时外键名及已执行的变更。');
  if (statements.some(isSchemaPrimaryKeyChange)) warnings.push('主键变更会重建目标表。执行前核对键长度、外键和自增依赖，服务器在执行时检查存量记录。');
  if (statements.some(item => item.indexChange && !isSchemaPrimaryKeyChange(item))) warnings.push('更改索引会改变目标的键定义，可能改变唯一性约束。执行前须核对外键、自增依赖及键长度。');
  if (statements.some(item => item.generatedColumn)) warnings.push('新增或修改生成列时，目标按自身记录重算列值和相关索引。公式变化也会影响下游生成列。');
  if (plannedEncoding && !blocked.length && targetDefaultCollation)
    warnings.push('表默认排序规则按本次选择同步为 ' + plannedEncoding.collation + '，源规则为 ' + source.tableEncoding.collation + '。');
  for (const item of statements) if (item.targetColumnCollation)
    warnings.push('字段「' + item.name + '」采用明确选定的目标排序规则 ' + item.targetColumnCollation + '。');
  if (statements.some(item => item.columnCollation)) warnings.push('字段排序规则会改变文本比较。服务器按新规则检查存量唯一键及 CHECK，并重算依赖的生成列。');
  if (statements.some(item => item.columnCharset)) warnings.push('跨字符集同步会在目标表锁内逐行核对文本往返字节及新编码容量，也会核对最终索引的长度。');
  if (statements.some(isSchemaRowFormat)) warnings.push('同步行格式会重建目标表。应用按新格式检查最终索引，执行会话启用 InnoDB 严格模式，完成后回读有效格式及压缩块大小。');
  if (statements.some(isSchemaColumnDrop)) warnings.push('删除所选目标字段会永久删除其数据。应用内执行会锁定目标表并复核外键和触发器；请同时核对视图、存储程序等表外引用。');
  if (statements.some(schemaCompareNeedsCheckedCopy)) warnings.push('本批变更需要复制表。执行会话须启用 STRICT_ALL_TABLES、NO_AUTO_VALUE_ON_ZERO、外键检查和唯一性检查。');
  if (statements.some(statement => statement.increasesCapacity)) warnings.push('字段扩容前须核对索引键长度和外键兼容性。直接执行审查稿前请先核对目标实例的实际限制。');
  if (statements.some(statement => statement.reducesCapacity)) warnings.push('字段缩容须在应用内锁定目标表并校验实际值。SQL 审查稿只显示 ALTER，直接执行可能截断文本或舍入数值。');
  if (statements.some(statement => statement.numericConversion)) warnings.push('转换整数与 DECIMAL 或改变数值符号属性时，应用会在目标表锁内检查范围和小数位。直接执行审查稿可能舍入小数或使数值溢出。');
  if (statements.some(statement => statement.columnMembers)) warnings.push('应用会在目标表锁内核对正在使用的 ENUM 或 SET 成员。调整定义顺序会改变 ENUM 序号及排序，或改变 SET 位图及输出顺序。');
  if (statements.some(statement => statement.nullability === 'required')) warnings.push('字段改为 NOT NULL 时，有存量 NULL 会拒绝整条 ALTER。');
  let reviewSql = statements.map(item => item.sql);
  if (reviewSql.length && options && (options.length || syncEncoding)) {
    if (!finalForeignKeySql && statements.some(statement => statement.category === 'foreignKeys'))
      warnings.push('本批外键差异合并为一条 ALTER；请保持目标会话外键检查开启，整条核验，勿拆开执行。');
    reviewSql = [alter + [...reviewSql.map(sql => sql.slice(alter.length, -1)), ...options].join(',\n  ') + ';'];
  }
  if (finalForeignKeySql) reviewSql.push(finalForeignKeySql);
  return { target: { ...target.target }, direction: 'source-to-target', expiresAt: report.expiresAt, executable: false, statements, blocked, warnings,
    ...(placesColumns && !blocked.length ? { columnOrder } : {}),
    ...(plannedEncoding && !blocked.length ? { tableDefaultEncoding: plannedEncoding } : {}),
    sql: ['-- DBArk 结构比较 SQL 审查稿；尚未同步', `-- 源：${JSON.stringify(source.target)} → 目标：${JSON.stringify(target.target)}`, `-- 快照有效期至 ${report.expiresAt}，过期后必须重新比较。`, ...warnings.map(value => `-- ${value}`), ...reviewSql].join('\n') };
}
