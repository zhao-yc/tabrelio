import type { TableColumnDefinition } from '../shared/tableColumnPatches';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import { portableTransferDefault, portableTransferEncoding } from './mysqlTransferPortableTable';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { identifier, stringLiteral } from './sql';
import { editableColumnType } from './tableColumnDefinition';
import { typeSql } from './tableColumnPatchSql';

export function supportsCrossFamilySchemaComparison(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot): boolean {
  const supported = (snapshot: SchemaComparisonSnapshot) =>
    (snapshot.context.dialect === 'mysql' ? /^8\.[04]\./ : /^(?:5\.5\.5-)?(?:10\.11|11\.4)\./).test(snapshot.serverVersion);
  return source.context.dialect !== target.context.dialect && supported(source) && supported(target);
}

/** 仅将两端有共同值域、字面量和已知列编码的原定义投影成可重建字段。 */
export function crossFamilySchemaColumn(column: TableColumnDefinition, snapshot: SchemaComparisonSnapshot,
  encoding = snapshot.encodings.find(item => item.name === column.name)) {
  if (!encoding || column.nullable === undefined || !column.type.known ||
      column.attributes.some(item => !['nullable', 'default', 'comment', 'charset', 'collation', 'auto-increment'].includes(item.kind))) return;
  if (encoding.charset !== null || encoding.collation !== null) {
    if (!encoding.charset || !encoding.collation || !portableTransferEncoding({ charset: encoding.charset, collation: encoding.collation })) return;
  }
  const type = editableColumnType(column, snapshot.context, encoding);
  if (!type || type.kind === 'json' || type.kind === 'bit' ||
      (type.kind === 'decimal' || type.kind === 'float') && type.unsigned ||
      type.kind === 'temporal' && (type.type === 'TIMESTAMP' || type.type.startsWith('YEAR'))) return;
  const name = /^[A-Z]+/i.exec(column.type.raw)?.[0].toUpperCase() ?? '';
  const value = column.default, numeric = ['integer', 'decimal', 'float'].includes(type.kind);
  if (value.kind === 'opaque' || value.kind === 'expression' || value.kind === 'null' && !column.nullable ||
      value.kind === 'literal' && (value.introducer || (numeric ? !/^[+-]?\d+(?:\.\d+)?$/.test(value.value) :
        value.valueType !== 'text' || value.value.includes('\0') || type.kind === 'string' && type.type.includes('BINARY')))) return;
  const defaultValue = portableTransferDefault(column, name);
  if (defaultValue === undefined || column.comment?.includes('\0')) return;
  const autoIncrement = column.attributes.some(item => item.kind === 'auto-increment');
  return {
    properties: { type, nullable: column.nullable, default: defaultValue, comment: column.comment ?? '',
      charset: encoding.charset, collation: encoding.collation, autoIncrement },
    /** 显式生成目标编码、可空性和字面量，避免沿用目标表默认编码或源连接转义方式。 */
    definition(noBackslashEscapes: boolean) {
      const literal = value.kind === 'literal' ? numeric ? value.value : stringLiteral(value.value, noBackslashEscapes) : 'NULL';
      return [identifier(column.name), typeSql(type, noBackslashEscapes),
        encoding.charset ? `CHARACTER SET ${encoding.charset} COLLATE ${encoding.collation}` : '',
        column.nullable ? 'NULL' : 'NOT NULL', value.kind === 'none' && !column.nullable ? '' : 'DEFAULT ' + literal,
        column.comment ? 'COMMENT ' + stringLiteral(column.comment, noBackslashEscapes) : ''].filter(Boolean).join(' ');
    },
  };
}

/** 索引比较和重建只使用目录已能解析的普通 BTREE 属性，方向及前缀参与回读。 */
export function isCrossFamilySchemaIndex(index: ParsedIndex): boolean {
  return ['ordinary', 'unique', 'primary'].includes(index.kind) && index.method === 'BTREE' && !index.opaqueReasons.length &&
    index.attributes.every(item => ['method', 'comment', 'ignored-block-size'].includes(item.kind)) &&
    !index.comment?.includes('\0') && index.parts.length > 0 &&
    index.parts.every(part => part.columnName && !part.expressionSql && !part.opaqueReasons.length);
}

export function crossFamilySchemaIndexSql(index: ParsedIndex, noBackslashEscapes: boolean): string {
  const parts = index.parts.map(part => identifier(part.columnName!) + (part.prefixLength === undefined ? '' : `(${part.prefixLength})`) +
    (part.direction === 'desc' ? ' DESC' : ''));
  return `ADD ${index.kind === 'unique' ? 'UNIQUE ' : ''}KEY ${identifier(index.name)} (${parts.join(', ')})` +
    (index.comment ? ' COMMENT ' + stringLiteral(index.comment, noBackslashEscapes) : '');
}
