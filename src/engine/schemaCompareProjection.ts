import { createHash } from 'node:crypto';
import { schemaCompareDefaultEncoding, schemaCompareRowFormat, type SchemaCompareCategory, type SchemaCompareDifference, type SchemaCompareReport, type SchemaCompareStatus } from '../shared/schemaCompare';
import { hasUnprovenBinaryDefault, type TableDefinitionContext } from '../shared/tableColumnPatches';
import { structureDocumentOf, type StructureColumnEncoding } from './structureDefinition';
import { editableColumnType, tableDefinitionTokens } from './tableColumnDefinition';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { readTableForeignKeyDefinition } from './tableForeignKeyDefinition';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { readTableCommentTail, tableTailWithoutComment } from './tableCommentSql';
import { stringLiteral } from './sql';
import { assertTableCheckExpression, readTableCheckDefinition } from './tableCheckDefinition';
import { sameTableEncodingPair } from '../shared/tableDefaultEncoding';
import { isMysql0900Collation, schemaTableDefaultEncoding } from './schemaCompareTableOptions';
import { sameSchemaRowStorage, schemaRowStorageClause, schemaRowStorageOptions } from './schemaCompareRowFormat';
import { portableTransferColumn, portableTransferExpression, portableTransferType } from './mysqlTransferPortableTable';
import { portableSchemaColumn, isPortableSchemaIndex, usesPortableSchemaDefinitions } from './schemaComparePortable';
import { portableForeignKeyAction, portableForeignKeyParentKey, schemaForeignKeyParentForTarget } from './schemaCompareForeignKeys';
import { portableSchemaCheckExpression } from './schemaCompareChecks';
import { portableSchemaGeneratedColumn } from './schemaCompareGenerated';
import { compareSchemaTriggers } from './schemaCompareTriggers';

interface Item { name: string; rawSql: string; ordinal?: number; properties: Record<string, unknown>; reasons: string[]; checkPortability?: string; }
interface Projection { items: Record<Exclude<SchemaCompareCategory, 'triggers'>, Item[]>; unknownConstraints: boolean;
  tail: string; comment: ReturnType<typeof readTableCommentTail>; }

/** 仅忽略布局和普通注释。文字量、标识符、数值精度与可执行注释都逐字保留，不猜表达式等价。 */
function lexical(sql: string, context: TableDefinitionContext): unknown {
  return tableDefinitionTokens(sql, context).map(token => [token.kind, token.value]);
}

/** 投影来自同一 SHOW CREATE 文档与校验目录；保留全部未覆盖片段并使未知性显式传播。 */
function project(snapshot: SchemaComparisonSnapshot, portableDefinitions = false, crossFamily = false,
  destination?: SchemaComparisonSnapshot, compareForeignKeySemantics = portableDefinitions): Projection {
  const document = structureDocumentOf(snapshot), context = document.context;
  if (document.table !== snapshot.target.table || document.database !== undefined && document.database !== snapshot.target.database) throw new Error('比较快照目标与原定义不一致');
  const indexes = readSchemaCompareIndexes(document), foreignKeys = readTableForeignKeyDefinition(document, snapshot.target.database, snapshot.serverVersion);
  const encoding = new Map(snapshot.encodings.map(value => [value.name, value]));
  const items: Projection['items'] = { columns: [], indexes: [], foreignKeys: [], checks: [], unclassified: [], tableOptions: [] };
  const comment = readTableCommentTail(document.tail.raw, context);
  const commentSql = comment.reasons.length && comment.range ? document.tail.raw.slice(comment.range.start, comment.range.end)
    : 'COMMENT = ' + stringLiteral(comment.comment, context.mode.noBackslashEscapes);
  items.tableOptions.push({ name: 'COMMENT', rawSql: commentSql, reasons: comment.reasons, properties: { comment: comment.comment } });
  const checkDefinition = readTableCheckDefinition(document, snapshot.serverVersion);
  const tableChecks = checkDefinition.checks.filter(check => check.location === 'table');
  for (const check of tableChecks) {
    const reasons = [...check.opaqueReasons];
    if (!check.name || check.enforced === null) reasons.push('缺少可准确识别的表级 CHECK 名称或生效状态');
    if (checkDefinition.coverage !== 'complete') reasons.push(...checkDefinition.reasons);
    let expression = reasons.length ? undefined : assertTableCheckExpression(check.expression, context).key;
    let checkPortability: string | undefined;
    if (expression && portableDefinitions) {
      try { expression = portableSchemaCheckExpression(check.expression, document, snapshot.encodings, context).key; }
      catch (error) { checkPortability = error instanceof Error ? error.message : '无法核对两端的 CHECK 表达式'; }
    }
    items.checks.push({ name: check.name ?? `未命名检查约束@${check.range.start}`, rawSql: check.rawSql, reasons,
      properties: { expression, enforced: check.enforced }, checkPortability });
  }
  for (const column of document.columns) {
    const reasons: string[] = [];
    const codec = encoding.get(column.name);
    const inlineChecks = column.attributes.filter(value => value.kind === 'check');
    const jsonAlias = context.dialect === 'mariadb' && codec && inlineChecks.length === 1 &&
      editableColumnType(column, context, codec)?.kind === 'json';
    if (!column.type.known) reasons.push('字段类型未被完整识别');
    if (column.attributes.some(value => value.kind === 'opaque')) reasons.push('字段含未知属性片段');
    if (inlineChecks.length && !jsonAlias) reasons.push('字段 CHECK 约束不在首阶段可可靠比较范围内');
    if (column.default.kind === 'opaque') reasons.push(column.default.reason);
    if (tableDefinitionTokens(column.raw, context).some(value => value.kind === 'executable')) reasons.push('字段含可执行注释');
    if (hasUnprovenBinaryDefault(column)) reasons.push('二进制默认值原始字节不能从显示文本证明');
    if (column.nullable === undefined) reasons.push('无法确认真实可空性');
    if (!codec) reasons.push('缺少字段实际字符集与排序规则');
    const value = column.default;
    const generation = column.attributes.find(attribute => attribute.kind === 'generated');
    const portable = portableDefinitions && (generation ? portableSchemaGeneratedColumn(column, snapshot, document) :
      portableSchemaColumn(column, snapshot, codec, true));
    if (portableDefinitions && !portable) reasons.push(generation ? '无法按目标核对生成列的类型、实际编码或表达式' :
      '字段类型、默认值、属性或实际编码超出两端可核对范围');
    items.columns.push({ name: column.name, rawSql: column.raw, ordinal: column.ordinal, reasons,
      properties: portable ? { ...portable.properties,
        collation: crossFamily && codec?.collation && isMysql0900Collation(codec.collation) ? [context.dialect, codec.collation] : portable.properties.collation } :
      { type: lexical(column.type.raw, context), nullable: column.nullable, default: value.kind === 'expression' ? { kind: value.kind, sql: lexical(value.sql, context) } : value,
        comment: column.comment, charset: codec?.charset, collation: codec?.collation,
        generation: generation && lexical(generation.raw, context),
        // ON UPDATE、可见性、SRID 等仍逐项参与比较。
        attributes: column.attributes.filter(value => !['nullable', 'default', 'comment', 'charset', 'collation', 'generated'].includes(value.kind)).map(value => [value.kind, lexical(value.raw, context)]) } });
  }
  for (const index of indexes.indexes) items.indexes.push({ name: index.name || `未命名索引@${index.range.start}`, rawSql: index.rawSql,
    reasons: portableDefinitions && !isPortableSchemaIndex(index) ? [...index.opaqueReasons, '索引属性超出两端可核对范围'] : [...index.opaqueReasons],
    properties: { kind: index.kind, method: index.method, comment: index.comment, parts: index.parts.map(part => ({ column: part.columnName, prefix: part.prefixLength, direction: part.direction, expression: part.expressionSql ? lexical(part.expressionSql, context) : undefined })),
      attributes: index.attributes.filter(value => !['method', 'comment', 'ignored-block-size'].includes(value.kind)).map(value => lexical(value.rawSql, context)) } });
  for (const key of foreignKeys.foreignKeys) {
    const parent = destination ? schemaForeignKeyParentForTarget(snapshot, destination, key.parentTarget) : key.parentTarget;
    const reasons = destination && key.parentTarget && !parent ? [...key.opaqueReasons, '配对会将其它父表指向目标子表自身'] : [...key.opaqueReasons];
    items.foreignKeys.push({ name: key.name || `未命名外键@${key.range.start}`, rawSql: key.rawSql, reasons,
      properties: { childColumns: key.childColumnNames, parent: compareForeignKeySemantics ? portableForeignKeyParentKey(destination ?? snapshot, parent) : parent,
        parentColumns: key.parentColumnNames,
        onUpdate: compareForeignKeySemantics ? portableForeignKeyAction(key.onUpdate) : key.onUpdate,
        onDelete: compareForeignKeySemantics ? portableForeignKeyAction(key.onDelete) : key.onDelete,
        ...(!compareForeignKeySemantics ? { definition: lexical(key.rawSql, context) } : {}) } });
  }
  const classified = new Set([...indexes.indexes, ...foreignKeys.foreignKeys, ...tableChecks].map(item => item.range.start));
  for (const constraint of document.items.filter(value => value.kind === 'constraint' && !classified.has(value.range.start))) items.unclassified.push({ name: `其它约束@${constraint.range.start}`, rawSql: constraint.raw, properties: {}, reasons: ['CHECK 或其它约束不在首阶段可可靠比较范围内'] });
  // 列内未知 REFERENCES 也可能隐藏出向外键；此时不能证明另一侧某个外键不存在。
  return { items, unknownConstraints: !foreignKeys.complete || items.unclassified.length > 0, tail: document.tail.raw, comment };
}

/** DML 使用列顺序、默认值、生成列和约束。注释、索引和约束名称不改变触发器写入的语义。 */
export function schemaCompareDmlSignature(snapshot: SchemaComparisonSnapshot): string {
  const { items, unknownConstraints } = project(snapshot);
  const categories = ['columns', 'indexes', 'foreignKeys', 'checks'] as const;
  if (unknownConstraints || categories.some(category => items[category].some(item => item.reasons.length)))
    throw Error('无法核对触发器依赖表的完整字段、索引或约束');
  const signature = categories.map(category => {
    const entries = items[category].map(item => {
      const { comment: _comment, definition: _definition, ...properties } = item.properties;
      return JSON.stringify(category === 'columns' ? [item.name, properties] : properties);
    });
    return category === 'columns' ? entries : entries.sort();
  });
  return createHash('sha256').update(JSON.stringify(signature)).digest('hex');
}

export interface PortableDmlProof { signature: string; encodings: StructureColumnEncoding[]; }

/** 跨系列依赖使用同一值域、默认值及生成规则。排序规则单独按本批已确认的映射核对。 */
export function schemaComparePortableDmlProof(snapshot: SchemaComparisonSnapshot): PortableDmlProof {
  const { items, unknownConstraints } = project(snapshot);
  const categories = ['columns', 'indexes', 'foreignKeys', 'checks'] as const;
  const unavailable = () => Error('无法核对触发器依赖表的跨系列字段、索引或约束');
  if (unknownConstraints || categories.some(category => items[category].some(item => item.reasons.length))) throw unavailable();
  const document = structureDocumentOf(snapshot), context = document.context;
  const encodings = new Map(snapshot.encodings.map(column => [column.name, column]));
  const generated = new Map(snapshot.generatedColumns?.map(column => [column.name, column]));
  const columns = document.columns.map(column => {
    const found = encodings.get(column.name), computed = generated.get(column.name);
    const attributes = new Set(['nullable', 'default', 'comment', 'charset', 'collation', 'on-update', 'auto-increment', 'generated']);
    if (!found || column.attributes.some(item => !attributes.has(item.kind)) ||
        column.attributes.some(item => item.kind === 'generated') && (!computed || !portableTransferExpression(computed.expression, context))) throw unavailable();
    const tokens = tableDefinitionTokens(column.type.raw, context);
    const name = tokens[0]?.value.toUpperCase() ?? '';
    const type = portableTransferType(column.type.raw, name, tokens, found.charset);
    const signature = type === undefined ? undefined : portableTransferColumn({ ...column, comment: undefined }, type, name, computed);
    if (signature === undefined) throw unavailable();
    return signature;
  });
  const checks = readTableCheckDefinition(document, snapshot.serverVersion).checks;
  if (checks.some(check => !check.enforced || !portableTransferExpression(check.expression, context))) throw unavailable();
  const constraints = (['indexes', 'foreignKeys', 'checks'] as const).map(category => items[category].map(item => {
    const { comment: _comment, definition: _definition, ...properties } = item.properties;
    const parent = properties.parent as { database: string; table: string } | undefined;
    if (parent?.database === snapshot.target.database && parent.table === snapshot.target.table) properties.parent = null;
    return JSON.stringify(properties);
  }).sort());
  return { signature: createHash('sha256').update(JSON.stringify([columns, constraints])).digest('hex'), encodings: snapshot.encodings };
}

/** 纯源→目标比较。新增表示目标需新增，删除表示目标多出；名称精确配对，不推断重命名。 */
export function compareSchemaSnapshots(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot): SchemaCompareReport {
  const crossDialect = source.context.dialect !== target.context.dialect;
  const portableDefinitions = usesPortableSchemaDefinitions(source, target);
  const compareForeignKeySemantics = portableDefinitions || !!source.parentPairs?.length;
  const left = project(source, portableDefinitions, crossDialect, compareForeignKeySemantics ? target : undefined, compareForeignKeySemantics);
  const right = project(target, portableDefinitions, crossDialect, undefined, compareForeignKeySemantics), rows: SchemaCompareDifference[] = [];
  const commentsComparable = !left.comment.reasons.length && !right.comment.reasons.length;
  const compareComment = !!(left.comment.range || right.comment.range) && (commentsComparable || left.tail !== right.tail);
  const defaultEncodingChanged = !sameTableEncodingPair(source.tableEncoding, target.tableEncoding) ||
    portableDefinitions && crossDialect && isMysql0900Collation(source.tableEncoding.collation);
  const rowStorageAvailable = !!source.rowStorage && !!target.rowStorage;
  const rowStorageChanged = rowStorageAvailable && !sameSchemaRowStorage(source.rowStorage!, target.rowStorage!);
  function remainingTail(side: Projection, snapshot: SchemaComparisonSnapshot): string {
    let sql = commentsComparable ? tableTailWithoutComment(side.tail, side.comment) : side.tail;
    if (defaultEncodingChanged) {
      const encoding = schemaTableDefaultEncoding(sql, snapshot);
      const { charset, collation } = snapshot.tableEncoding;
      side.items.tableOptions.push({ name: schemaCompareDefaultEncoding, rawSql: encoding.clause ?? '',
        properties: { charset, collation: portableDefinitions && crossDialect && isMysql0900Collation(collation) ? [snapshot.context.dialect, collation] : collation }, reasons: encoding.reasons });
      sql = encoding.withoutEncoding;
    }
    if (rowStorageAvailable && snapshot.rowStorage) {
      const storage = schemaRowStorageOptions(sql, snapshot);
      if (rowStorageChanged) {
        const { format, blockSize } = snapshot.rowStorage;
        side.items.tableOptions.push({ name: schemaCompareRowFormat, rawSql: storage.reasons.length ? sql : schemaRowStorageClause(snapshot.rowStorage),
          properties: { format, blockSize }, reasons: storage.reasons });
      }
      sql = storage.withoutStorage;
    }
    return sql;
  }
  const sourceTail = remainingTail(left, source), targetTail = remainingTail(right, target);
  for (const category of ['columns', 'indexes', 'foreignKeys', 'checks', 'unclassified', 'tableOptions'] as const) {
    const a = new Map(left.items[category].map(item => [item.name, item])), b = new Map(right.items[category].map(item => [item.name, item]));
    // 新增或缺失字段本身已有差异项；把同名字段投影到共有序列，避免随后所有字段被误报移动。
    const positions = category === 'columns'
      ? [new Map([...a.keys()].filter(name => b.has(name)).map((name, index) => [name, index])),
        new Map([...b.keys()].filter(name => a.has(name)).map((name, index) => [name, index]))]
      : undefined;
    for (const name of new Set([...a.keys(), ...b.keys()])) {
      if (category === 'tableOptions' && name === 'COMMENT' && !compareComment) continue;
      const old = a.get(name), next = b.get(name), reasons = [...(old?.reasons ?? []), ...(next?.reasons ?? [])];
      if (crossDialect && (!portableDefinitions || category === 'unclassified'))
        reasons.push('源与目标方言不同，无法证明该定义的共同语义');
      if (category === 'checks' && old?.checkPortability) reasons.push(old.checkPortability);
      if ((category === 'indexes' || category === 'foreignKeys') && (!old || !next) && (left.unknownConstraints || right.unknownConstraints)) reasons.push('存在未分类约束，无法证明另一侧不存在同类对象');
      const changedProperties = old && next ? [...new Set([...Object.keys(old.properties), ...Object.keys(next.properties)])].filter(key => JSON.stringify(old.properties[key]) !== JSON.stringify(next.properties[key])) : [];
      if (positions && old && next && positions[0].get(name) !== positions[1].get(name)) changedProperties.push('position');
      const status: SchemaCompareStatus = reasons.length ? 'unknown' : !next ? 'added' : !old ? 'removed' : changedProperties.length ? 'changed' : 'same';
      rows.push({ category, name, status, source: old ? { rawSql: old.rawSql, ordinal: old.ordinal } : undefined, target: next ? { rawSql: next.rawSql, ordinal: next.ordinal } : undefined, reasons: [...new Set(reasons)], changedProperties });
    }
  }
  rows.push(...compareSchemaTriggers(source, target));
  const counts = { added: 0, removed: 0, changed: 0, same: 0, unknown: 0 };
  for (const row of rows) counts[row.status]++;
  return { source: { ...source.target }, target: { ...target.target }, direction: 'source-to-target', mode: 'read-only-definition', rows, counts, comparable: counts.unknown === 0,
    sourceVersion: source.serverVersion, targetVersion: target.serverVersion,
    ignored: ['比较两张明确配对表的字段、主键/索引、出向外键、表级 CHECK、普通表注释、表默认编码及已核对的 InnoDB 行格式；不代表完整 M02 已完成',
      ...(source.triggers && target.triggers ? ['触发器比较需要直接 TRIGGER 权限。单表窗口可单独预览触发器的新增、替换或移除。'] : []),
      '未涵盖的表选项、分区、列内检查、入向外键及其它对象保留在范围说明中', portableDefinitions ? '跨版本或跨系列按已选库配对外键的库内同名父表，并将自引用指向已选目标表。' : '名称精确且区分大小写配对；不推断重命名，不自动映射父库/父表', '默认值与表达式保守按精确定义比较；不证明跨版本语义等价', '两个独立读取时点不构成跨服务器事务快照；只拒绝读取期间已观察到的变化', '比较阶段不执行 DDL；SQL 审查稿的支持范围另行列出'],
    ignoredFragments: [{ side: 'source', category: 'tableOptions', rawSql: sourceTail },
      { side: 'target', category: 'tableOptions', rawSql: targetTail }] };
}
