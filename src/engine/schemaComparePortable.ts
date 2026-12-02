import { columnRestateAccess, type ColumnDefaultPatch, type TableColumnDefinition, type TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import { portableTransferDefault, portableTransferEncoding } from './mysqlTransferPortableTable';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { identifier, stringLiteral } from './sql';
import { editableColumnType } from './tableColumnDefinition';
import { columnDefaultSql, modifiedColumnDefinitionSql, typeSql } from './tableColumnPatchSql';

type SchemaCompareServer = Pick<SchemaComparisonSnapshot, 'context' | 'serverVersion'>;
export const isSchemaCollationText = (column: TableColumnDefinition): boolean =>
  /^(?:(?:CHAR|VARCHAR)\s*\(\s*\d+\s*\)|(?:TINY|MEDIUM|LONG)?TEXT)$/i.test(column.type.raw);
/** 已核对的系列和主次版本组合使用按目标生成的定义。同系列同主次版本沿用原路径。 */
export function usesPortableSchemaDefinitions(source: SchemaCompareServer, target: SchemaCompareServer): boolean {
  const series = (snapshot: SchemaCompareServer) =>
    (snapshot.context.dialect === 'mysql' ? /^(8\.[04])\./ : /^(?:5\.5\.5-)?(10\.11|11\.4)\./).exec(snapshot.serverVersion)?.[1];
  const before = series(source), after = series(target);
  return !!before && !!after && (source.context.dialect !== target.context.dialect || before !== after);
}

/** 普通列和生成列共用类型与编码投影，字段存储属性由各自的定义规划核对。 */
export function portableSchemaColumnType(column: TableColumnDefinition, snapshot: SchemaComparisonSnapshot,
  encoding = snapshot.encodings.find(item => item.name === column.name), allowTextEncoding = false) {
  if (!encoding || column.nullable === undefined || !column.type.known) return;
  if (encoding.charset !== null || encoding.collation !== null) {
    if (!encoding.charset || !encoding.collation || !portableTransferEncoding({ charset: encoding.charset, collation: encoding.collation }) &&
        !(allowTextEncoding && encoding.charset !== 'binary' && isSchemaCollationText(column))) return;
  }
  const type = editableColumnType(column, snapshot.context, encoding);
  if (!type || type.kind === 'json' || type.kind === 'bit' ||
      (type.kind === 'decimal' || type.kind === 'float') && type.unsigned ||
      type.kind === 'temporal' && (type.type === 'TIMESTAMP' || type.type.startsWith('YEAR'))) return;
  return { type, nullable: column.nullable, charset: encoding.charset, collation: encoding.collation };
}

/** 仅将两端有共同值域、字面量和已知列编码的原定义投影成可重建字段。 */
export function portableSchemaColumn(column: TableColumnDefinition, snapshot: SchemaComparisonSnapshot,
  encoding = snapshot.encodings.find(item => item.name === column.name), allowTextEncoding = false) {
  const projected = portableSchemaColumnType(column, snapshot, encoding, allowTextEncoding);
  if (!projected || column.attributes.some(item => !['nullable', 'default', 'comment', 'charset', 'collation', 'auto-increment'].includes(item.kind))) return;
  const { type, charset, collation } = projected;
  const name = /^[A-Z]+/i.exec(column.type.raw)?.[0].toUpperCase() ?? '';
  const value = column.default, numeric = ['integer', 'decimal', 'float'].includes(type.kind);
  if (value.kind === 'opaque' || value.kind === 'expression' || value.kind === 'null' && !column.nullable ||
      value.kind === 'literal' && (value.introducer || (numeric ? !/^[+-]?\d+(?:\.\d+)?$/.test(value.value) :
        value.valueType !== 'text' || value.value.includes('\0') || type.kind === 'string' && type.type.includes('BINARY')))) return;
  const defaultValue = portableTransferDefault(column, name);
  if (defaultValue === undefined || column.comment?.includes('\0')) return;
  const autoIncrement = column.attributes.some(item => item.kind === 'auto-increment');
  const defaultPatch: ColumnDefaultPatch = value.kind === 'literal'
    ? { kind: 'literal', valueType: numeric ? 'number' : 'text', value: value.value } : value;
  return {
    properties: { ...projected, default: defaultValue, comment: column.comment ?? '', autoIncrement },
    defaultPatch,
    /** 显式生成目标编码、可空性和字面量，避免沿用目标表默认编码或源连接转义方式。 */
    definition(noBackslashEscapes: boolean, selectedCollation = collation) {
      const literal = value.kind === 'literal' ? numeric ? value.value : stringLiteral(value.value, noBackslashEscapes) : 'NULL';
      return [identifier(column.name), typeSql(type, noBackslashEscapes),
        charset ? `CHARACTER SET ${charset} COLLATE ${selectedCollation}` : '',
        column.nullable ? 'NULL' : 'NOT NULL', value.kind === 'none' && !column.nullable ? '' : 'DEFAULT ' + literal,
        column.comment ? 'COMMENT ' + stringLiteral(column.comment, noBackslashEscapes) : ''].filter(Boolean).join(' ');
    },
  };
}

/** 在目标原定义上替换选定属性。仅在确认了类型差异时重新生成类型。 */
export function portableSchemaColumnMetadataSql(source: NonNullable<ReturnType<typeof portableSchemaColumn>>, current: TableColumnDefinition,
  targetDoc: TableColumnDefinitionDocument, changedProperties: readonly string[], targetMode: string, syncEncoding = false): string {
  const type = changedProperties.includes('type') ? source.properties.type : undefined;
  const defaultValue = type || changedProperties.includes('default') ? source.defaultPatch : undefined;
  const comment = changedProperties.includes('comment') ? source.properties.comment : undefined;
  const nullable = changedProperties.includes('nullable') ? source.properties.nullable : undefined;
  // 服务器仅在完整 MODIFY 定义后接受位置。默认值与移位同批时也必须重述目标列。
  const restate = !!type || comment !== undefined || nullable !== undefined || changedProperties.includes('position');
  // MODIFY 也会重新解析目标保留的默认值，须在生成前排除空串转 NULL。
  const replayedDefault = defaultValue ?? (restate ? current.default : undefined);
  if (replayedDefault?.kind === 'literal' && replayedDefault.value === '' && targetMode.split(',').includes('EMPTY_STRING_IS_NULL'))
    throw Error('目标 SQL 模式会把空字符串默认值解释为 NULL');
  if (restate) {
    const access = columnRestateAccess(current, targetDoc.context.dialect);
    if (!access.editable) throw Error(access.reason ?? '目标字段不能可靠重述');
    const { charset, collation } = source.properties;
    const encoding = syncEncoding && charset && collation ? { charset, collation } : undefined;
    return 'MODIFY COLUMN ' + modifiedColumnDefinitionSql(current, { type, default: defaultValue, comment, nullable }, targetDoc, false, encoding).trimStart();
  }
  if (!defaultValue) throw Error('缺少待同步的字段默认值');
  const literal = columnDefaultSql(defaultValue, current.type.raw, current.nullable, targetDoc, false);
  return 'ALTER COLUMN ' + identifier(current.name) + (literal === undefined ? ' DROP DEFAULT' : ' SET DEFAULT ' + literal);
}

/** 索引比较和重建只使用目录已能解析的普通 BTREE 属性，方向及前缀参与回读。 */
export function isPortableSchemaIndex(index: ParsedIndex): boolean {
  return ['ordinary', 'unique', 'primary'].includes(index.kind) && index.method === 'BTREE' && !index.opaqueReasons.length &&
    index.attributes.every(item => ['method', 'comment', 'ignored-block-size'].includes(item.kind)) &&
    !index.comment?.includes('\0') && index.parts.length > 0 &&
    index.parts.every(part => part.columnName && !part.expressionSql && !part.opaqueReasons.length);
}

export function portableSchemaIndexSql(index: ParsedIndex, noBackslashEscapes: boolean): string {
  const parts = index.parts.map(part => identifier(part.columnName!) + (part.prefixLength === undefined ? '' : `(${part.prefixLength})`) +
    (part.direction === 'desc' ? ' DESC' : ''));
  const subject = index.kind === 'primary' ? 'PRIMARY KEY' : (index.kind === 'unique' ? 'UNIQUE KEY ' : 'KEY ') + identifier(index.name);
  return `ADD ${subject} (${parts.join(', ')})` +
    (index.comment ? ' COMMENT ' + stringLiteral(index.comment, noBackslashEscapes) : '');
}
