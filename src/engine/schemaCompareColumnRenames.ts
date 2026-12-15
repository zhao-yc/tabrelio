import type { SchemaCompareColumnPair, SchemaComparePreview, SchemaCompareResult } from '../shared/schemaCompare';
import { hasUnprovenBinaryDefault, tableColumnDefaultRisks } from '../shared/tableColumnPatches';
import { readSchemaCompareForeignKeys, type SchemaComparisonSnapshot } from './schemaCompare';
import { schemaForeignKeyRelationKey } from './schemaCompareForeignKeys';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { schemaTableOptionsSignature } from './schemaCompareTableOptions';
import { identifier, qualified } from './sql';
import { structureDocumentOf } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { structureTailHasUnknownDependencies } from './tableGeneratedExpressionPlan';

const unproven = '目标表包含尚不能核对的字段依赖，请先处理这些依赖后重新比较。';

export function schemaCanRenameColumns(target: SchemaComparisonSnapshot): boolean {
  if (!/^(?:8\.[04]\.|10\.11\.|11\.4\.)/.test(target.serverVersion)) return false;
  const document = structureDocumentOf(target);
  const tail = tableDefinitionTokens(document.tail.raw, document.context);
  return !structureTailHasUnknownDependencies(document) && tail.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'ENGINE' &&
    tail[index + 1]?.value === '=' && tail[index + 2]?.value.toUpperCase() === 'INNODB');
}

export function schemaRenameSql(target: SchemaComparisonSnapshot, statements: SchemaComparePreview['statements']): string | undefined {
  const prefix = 'ALTER TABLE ' + qualified(target.target.database, target.target.table) + ' ';
  const clauses = statements.map(({ name, renameColumnFrom, sql }) => {
    const clause = renameColumnFrom && `RENAME COLUMN ${identifier(renameColumnFrom)} TO ${identifier(name)}`;
    return clause && sql === prefix + clause + ';' ? clause : undefined;
  });
  if (!clauses.length || clauses.some(clause => !clause)) return;
  // MySQL 被其它表引用的列需用 INPLACE。MariaDB 根据实际外键选择原生改名算法。
  if (target.context.dialect === 'mysql') clauses.push('ALGORITHM=INPLACE');
  return prefix + clauses.join(',\n  ') + ';';
}

/** 从两侧原目录确认独有列，在目标保留列定义，只提交原生改名。 */
export function previewSchemaColumnRenames(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  report: Pick<SchemaCompareResult, 'expiresAt'>, pairs: SchemaCompareColumnPair[]): SchemaComparePreview {
  const preview: SchemaComparePreview = { direction: 'source-to-target', target: target.target, expiresAt: report.expiresAt,
    statements: [], blocked: [], warnings: [], sql: '', executable: false };
  const left = structureDocumentOf(source), right = structureDocumentOf(target);
  const leftNames = new Set(left.columns.map(column => column.name.toLowerCase()));
  const rightNames = new Set(right.columns.map(column => column.name.toLowerCase()));
  const names = new Set(pairs.map(pair => pair.target.toLowerCase()));
  const matches = (raw: string) => tableDefinitionTokens(raw, right.context).some(token => token.kind === 'executable' ||
    (token.kind === 'identifier' || token.kind === 'word') && names.has(token.value.toLowerCase()));
  const indexes = readSchemaCompareIndexes(right).indexes;
  const keys = readSchemaCompareForeignKeys(target, right);
  const tracked = new Set([...indexes, ...keys.foreignKeys].map(item => item.range.start));
  const dependency = !keys.complete || right.columns.some(column => column.attributes.some(attribute => attribute.kind === 'opaque' ||
    (attribute.kind === 'generated' || attribute.kind === 'check' || attribute.kind === 'default' && ['expression', 'opaque'].includes(column.default.kind)) && matches(attribute.raw))) ||
    right.items.some(item => item.kind === 'constraint' && !tracked.has(item.range.start) && matches(item.raw)) ||
    indexes.some(index => matches(index.rawSql) && (index.opaqueReasons.length || index.parts.some(part => !part.columnName || part.opaqueReasons.length)));
  const reasons: string[] = [];
  if (!schemaCanRenameColumns(target)) reasons.push('当前目标表不支持原生字段改名。');
  if (tableColumnDefaultRisks(right).length || right.columns.some(hasUnprovenBinaryDefault) || dependency) reasons.push(unproven);
  if (pairs.some(pair => !left.columnsByName.has(pair.source) || !right.columnsByName.has(pair.target) ||
      rightNames.has(pair.source.toLowerCase()) || leftNames.has(pair.target.toLowerCase()))) reasons.push('字段配对已变化，请重新比较来源独有字段与目标独有字段。');
  if (reasons.length) {
    preview.blocked = pairs.map(pair => ({ category: 'columns', name: pair.source, reasons }));
    return preview;
  }
  const prefix = 'ALTER TABLE ' + qualified(target.target.database, target.target.table) + ' ';
  preview.statements = pairs.map(pair => ({ category: 'columns', name: pair.source, renameColumnFrom: pair.target, destructive: false,
    sql: `${prefix}RENAME COLUMN ${identifier(pair.target)} TO ${identifier(pair.source)};` }));
  preview.sql = schemaRenameSql(target, preview.statements)!;
  preview.warnings.push('服务器会隐式提交 ALTER。视图、触发器和例程中的列名引用需事先核对。');
  return preview;
}

/** 仅将已核实的字段位置映射到新名称，比较目标原有属性、索引和外键。 */
function renameSignature(snapshot: SchemaComparisonSnapshot, mapping: ReadonlyMap<string, string>) {
  const document = structureDocumentOf(snapshot);
  const rename = (name: string) => mapping.get(name.toLowerCase()) ?? name;
  const tokens = (raw: string) => tableDefinitionTokens(raw, document.context).map(token => [token.kind, token.value]);
  const indexes = readSchemaCompareIndexes(document).indexes;
  const keys = readSchemaCompareForeignKeys(snapshot, document);
  const tracked = new Set([...indexes, ...keys.foreignKeys].map(item => item.range.start));
  return JSON.stringify({
    columns: document.columns.map(column => [rename(column.name), tokens(column.raw.slice(column.nameRange.end - column.range.start))]),
    nullability: snapshot.nullability.map(([name, nullable]) => [rename(name), nullable]),
    encodings: snapshot.encodings.map(({ name, charset, collation }) => [rename(name), charset, collation]),
    tableEncoding: snapshot.tableEncoding,
    indexes: indexes.map(index => {
      const parts = new Map(index.parts.flatMap(part => part.columnName ? [[part.range.start, rename(part.columnName)]] : []));
      return tableDefinitionTokens(index.rawSql, document.context).map(token => [token.kind, parts.get(index.range.start + token.start) ?? token.value]);
    }),
    keys: keys.foreignKeys.map(key => [key.name, key.childColumnNames.map(rename), key.parentTarget,
      key.parentTarget && schemaForeignKeyRelationKey(snapshot, key.parentTarget) === schemaForeignKeyRelationKey(snapshot, snapshot.target) ? key.parentColumnNames.map(rename) : key.parentColumnNames,
      key.onUpdate, key.onDelete]),
    remaining: document.items.flatMap(item => item.kind !== 'constraint' || tracked.has(item.range.start) ? [] : [tokens(item.raw)]),
    options: schemaTableOptionsSignature(document.tail.raw, document.context).signature,
  });
}

export function verifySchemaColumnRenames(before: SchemaComparisonSnapshot, after: SchemaComparisonSnapshot,
  statements: SchemaComparePreview['statements']): boolean {
  const names = new Map(statements.flatMap(({ name, renameColumnFrom }) => renameColumnFrom ? [[renameColumnFrom.toLowerCase(), name]] : []));
  return readSchemaCompareForeignKeys(after).complete && renameSignature(before, names) === renameSignature(after, new Map());
}
