import { readControlledTimestampDefault, type TableColumnDefinition, type TableDefinitionContext } from '../shared/tableColumnPatches';
import type { TableEncodingPair } from '../shared/tableDefaultEncoding';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import { tableDefinitionTokens, type TableDefinitionToken } from './tableColumnDefinition';

const word = (token: TableDefinitionToken | undefined) => token?.kind === 'word' ? token.value.toUpperCase() : '';
const integerType = /^(TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT)(?:\s*\(\s*\d+\s*\))?(?:\s+(UNSIGNED))?$/i;
const rowCharsets = new Set([null, 'ascii', 'utf8mb4']);
const binaryCollations = new Set(['ascii/ascii_bin', 'utf8mb4/utf8mb4_bin']);
const portableCalls = new Set(['ABS', 'CEIL', 'CEILING', 'CHAR_LENGTH', 'COALESCE', 'CONCAT', 'FLOOR', 'IFNULL', 'LENGTH', 'MOD',
  'NULLIF', 'OCTET_LENGTH', 'ROUND', 'SIGN', 'BETWEEN', 'IN', 'NOT', 'AND', 'OR']);

/** MySQL 会省略旧式整数显示宽度，MariaDB 会补出宽度，两端实际大小及符号保持一致。 */
export function portableTransferInteger(raw: string): string | undefined {
  const integer = integerType.exec(raw);
  if (!integer) return;
  const name = integer[1].toUpperCase();
  return (name === 'INTEGER' ? 'INT' : name) + (integer[2] ? ' UNSIGNED' : '');
}

/** 现有表传输沿用目标排序规则。建表另行核对要保留的排序规则。 */
export function portableTransferType(raw: string, typeName: string, tokens: TableDefinitionToken[], charset: string | null): string | undefined {
  if (typeName === 'JSON' || typeName === 'UUID' || !rowCharsets.has(charset) || tokens.some(token => word(token) === 'ZEROFILL')) return;
  const integer = portableTransferInteger(raw);
  if (integer) return integer;
  if ((typeName === 'FLOAT' || typeName === 'DOUBLE') && tokens.length !== 1) return;
  if (typeName === 'YEAR') return /^YEAR(?:\s*\(\s*4\s*\))?$/i.test(raw) ? 'YEAR' : undefined;
  return JSON.stringify([tokens.map(token => [token.kind, word(token) || token.value]), charset, typeName]);
}

export function portableTransferEncoding(pair: TableEncodingPair): boolean {
  return binaryCollations.has(pair.charset + '/' + pair.collation);
}

/** 用受控的公共内置函数及运算符移植生成列和 CHECK，避免继承一侧专有函数的语义。 */
export function portableTransferExpression(sql: string, context: TableDefinitionContext): boolean {
  const tokens = tableDefinitionTokens(sql, context);
  return tokens.every((token, i) => {
    const name = word(token);
    const next = tokens[i + 1];
    if (token.kind === 'executable' || token.kind === 'symbol' && ['@', '.', '|', '&', '!'].includes(token.value) ||
        /^(?:REGEXP|RLIKE|COLLATE|BINARY|CURRENT_\w+|LOCALTIME|LOCALTIMESTAMP|\w+_USER)$/.test(name)) return false;
    return !['word', 'identifier'].includes(token.kind) || next?.kind !== 'symbol' || next.value !== '(' || portableCalls.has(name);
  });
}

export function portableTransferDefault(column: TableColumnDefinition, typeName: string): unknown {
  const value = column.default;
  if (value.kind === 'none' || value.kind === 'null') return column.nullable || value.kind === 'null' ? ['null'] : ['none'];
  if (value.kind === 'expression') {
    const time = readControlledTimestampDefault(value.sql);
    return time && ['DATETIME', 'TIMESTAMP'].includes(typeName) ? ['time', time.precision] : undefined;
  }
  if (value.kind !== 'literal' || /^(?:TINY|MEDIUM|LONG)?(?:TEXT|BLOB)$/.test(typeName)) return;
  if (/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|FLOAT|DOUBLE|YEAR)$/.test(typeName)) {
    const numeric = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(value.value);
    if (!numeric) return;
    const whole = numeric[2].replace(/^0+(?=\d)/, ''), fraction = numeric[3]?.replace(/0+$/, '') ?? '';
    return ['number', whole === '0' && !fraction ? '' : numeric[1] === '-' ? '-' : '', whole, fraction];
  }
  return ['literal', value.valueType, value.value, value.introducer?.toLowerCase() ?? '', value.encoding ?? ''];
}

/** 比较各列的实际定义，消去服务端展开的整数显示宽度、隐式 NULL 等价写法。 */
export function portableTransferColumn(column: TableColumnDefinition, type: string, typeName: string,
  generated: { storage: string; key: string } | undefined): unknown {
  const value = portableTransferDefault(column, typeName);
  const onUpdate = column.attributes.find(item => item.kind === 'on-update');
  const time = onUpdate && readControlledTimestampDefault(onUpdate.raw.replace(/^ON\s+UPDATE\s+/i, ''));
  if (value === undefined || onUpdate && !time || column.attributes.some(item => item.kind === 'check')) return;
  return [column.name, type, column.nullable, value, column.comment ?? '', column.attributes.some(item => item.kind === 'auto-increment'),
    time?.precision, generated?.storage, generated?.key];
}

/** 索引算法、顺序、前缀和注释均参与回读，不以两端 SHOW CREATE 的关键字顺序推断差异。 */
export function portableTransferIndexes(indexes: readonly ParsedIndex[]): unknown[] {
  return [...indexes].sort((a, b) => a.name === b.name ? 0 : a.name < b.name ? -1 : 1)
    .map(index => [index.name, index.kind, index.method, index.comment ?? '',
      index.parts.map(part => [part.columnName, part.prefixLength, part.direction])]);
}
