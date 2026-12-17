import type {
  CrossEngineStructureCheck, CrossEngineStructureCheckDifference, CrossEngineStructureColumn,
  CrossEngineStructureColumnDifference, CrossEngineStructureOperation,
} from '../shared/crossEngineStructureCompare';
import { isCrossEngineStructureTypeChange } from '../shared/crossEngineStructureCompare';
import { postgresDdlLiteral, postgresDdlText, postgresNewIdentifier } from '../shared/postgresCreateTable';
import { postgresIdentifier, scanPostgresFormattingTokens } from '../shared/postgresSql';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import type { PostgresConnection } from './postgres/connection';
import { identifier } from './sql';
import { tableCheckAddClause, tableCheckDropClause, tableCheckEnforcementClause } from './tableCheckPlan';
import { tableDefinitionTokens } from './tableColumnDefinition';

export type CheckDialect = 'postgresql' | (TableDefinitionContext & { oracleText?: boolean });
export type CheckText = 'exact' | 'pad-space' | 'unknown';
export type CrossEngineCheckFact = CrossEngineStructureCheck & { portable: boolean; range?: number; comment?: string; oid?: string };
type CheckOperation = Extract<CrossEngineStructureOperation, { kind: 'check' }>;
type CheckDrop = Extract<CrossEngineStructureOperation, { kind: 'drop-constraint'; constraint: 'check' }>;
type CheckCatalogue = {
  columns: (CrossEngineStructureColumn & { checkText?: CheckText })[];
  utf8CheckText?: boolean;
  checks?: CrossEngineCheckFact[];
  checkDialect?: CheckDialect;
  canAddChecks?: boolean;
  checksComplete?: boolean;
  keyNames?: string[];
  constraintNames?: string[];
};
type Token = { kind: 'word' | 'column' | 'number' | 'string' | 'bytes' | 'symbol'; value: string };
type Numeric = { kind: 'number' | 'null'; sql: string };
type Membership = { left: string; values: string[]; negated: boolean };
type Value = { kind: 'column'; sql: string; textCast?: true; bytes?: 'exact' | 'pad-space' } | Numeric |
  { kind: 'text' | 'bytes'; sql: string; null?: true } |
  { kind: 'predicate'; sql: string; operator?: 'and' | 'or'; terms?: string[]; membership?: Membership };
type CheckColumn = { name: string; type: string; sourceType?: string; checkText?: CheckText; sourceCheckText?: CheckText | null };
const unsupported = '无法等价转换 CHECK 表达式';
const comparisons = new Set(['=', '!=', '<>', '<', '<=', '>', '>=']);
const exactNumber = /^(?:(?:tinyint|smallint|mediumint|integer|int|bigint)(?:\(\d+\))?|(?:decimal|numeric)(?:\(\d+(?:,\d+)?\))?)(?:unsigned)?$/i;
const integerBits = new Map([['smallint', 16n], ['int2', 16n], ['integer', 32n], ['int4', 32n], ['bigint', 64n], ['int8', 64n]]);
const variableText = /^(?:text|(?:tiny|medium|long)text|(?:varchar|character varying)(?:\(\d+\))?)$/i;

/** 只使用已核实的 UTF-8 变长字段，保留二进制排序规则各自的尾空格行为。 */
export function mysqlCheckText(dialect: TableDefinitionContext['dialect'], type: string, charset?: string | null,
  collation?: string | null): CheckText | undefined {
  if (charset !== 'utf8mb4' || !variableText.test(type)) return;
  if (collation === 'utf8mb4_bin') return 'pad-space';
  if (collation === (dialect === 'mysql' ? 'utf8mb4_0900_bin' : 'utf8mb4_nopad_bin')) return 'exact';
  return 'unknown';
}

/** 目录中的确定性标记是证明文本等值比较可按 UTF-8 字节迁移的依据。 */
export async function readPostgresCheckText(connection: PostgresConnection, oid: string) {
  const columns = new Map<string, CheckText>();
  if (connection.serverEncoding !== 'UTF8') return columns;
  const result = await connection.query(`
    SELECT a.attname, COALESCE((pg_catalog.to_jsonb(c)->>'collisdeterministic')::boolean, true)
    FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_collation c ON c.oid = a.attcollation
    WHERE a.attrelid = $1::oid AND a.attnum > 0 AND NOT a.attisdropped AND a.atttypid IN (25, 1043)
    ORDER BY a.attnum`, [oid], { rows: 1600, bytes: 256 * 1024 });
  if (result.truncated) throw Error('PostgreSQL 文本字段排序规则超过读取预算');
  for (const { c0, c1 } of result.rows) {
    if (typeof c0 !== 'string' || c1 !== 't' && c1 !== 'f') throw Error('无法核对 PostgreSQL CHECK 字段的排序规则');
    columns.set(c0, c1 === 't' ? 'exact' : 'unknown');
  }
  return columns;
}

function numericValue(value: Value): Numeric {
  if (value.kind === 'number' || value.kind === 'null') return value;
  throw Error(unsupported);
}

/** 只有不改变精确数值的整数或无 typmod 的 numeric 转换可以被省略。 */
function exactNumericCast(value: Numeric, type: string): Numeric {
  if (type === 'numeric' || value.kind === 'null') return value;
  const bits = integerBits.get(type);
  if (!bits || value.sql.includes('.')) throw Error(unsupported);
  const number = BigInt(value.sql), limit = 1n << (bits - 1n);
  if (number < -limit || number >= limit) throw Error(unsupported);
  return value;
}

function checkTokens(expression: string, dialect: CheckDialect): Token[] {
  if (expression.length > 4096) throw Error(unsupported);
  if (dialect === 'postgresql') {
    const tokens = scanPostgresFormattingTokens(expression, 256, true);
    if (!tokens) throw Error(unsupported);
    return tokens.map(({ kind, start, end }) => {
      const raw = expression.slice(start, end);
      if (kind === 'comment') throw Error(unsupported);
      if (raw.startsWith('"')) return { kind: 'column', value: raw.slice(1, -1).replaceAll('""', '"') };
      if (kind === 'literal') return { kind: 'string', value: raw };
      if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return { kind: 'number', value: raw };
      return { kind, value: kind === 'word' ? raw.toLowerCase() : raw };
    });
  }
  const tokens = tableDefinitionTokens(expression, dialect);
  if (tokens.length > 256) throw Error(unsupported);
  const result: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], next = tokens[i + 1];
    if (token.kind === 'executable') throw Error(unsupported);
    if (token.kind === 'word' && next?.kind === 'string' && token.end === next.start &&
        expression[next.start] === "'" && /^(?:x|_utf8mb4)$/i.test(token.value)) {
      result.push({ kind: token.value.toLowerCase() === 'x' ? 'bytes' : 'string', value: next.value });
      i++;
      continue;
    }
    if (token.kind === 'number' && /^0x/i.test(token.value)) {
      result.push({ kind: 'bytes', value: token.value.slice(2) });
      continue;
    }
    const combined = next?.kind === 'symbol' && token.kind === 'symbol' && token.end === next.start && token.value + next.value;
    if (combined && comparisons.has(combined)) {
      result.push({ kind: 'symbol', value: combined });
      i++;
    } else result.push({ kind: token.kind === 'identifier' ? 'column' : token.kind,
      value: token.kind === 'word' ? token.value.toLowerCase() : token.value });
  }
  return result;
}

function normalizedNumber(text: string) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) || text.replace(/\D/g, '').length > 38) throw Error(unsupported);
  const [whole, decimals = ''] = text.replace(/^[+-]/, '').split('.');
  if (decimals.length > 30) throw Error(unsupported);
  const integer = whole.replace(/^0+/, '') || '0', fraction = decimals.replace(/0+$/, '');
  return (text.startsWith('-') && (integer !== '0' || fraction) ? '-' : '') + integer + (fraction ? '.' + fraction : '');
}

/** 只从有限谓词及已配对列生成新 SQL。目录里的原始表达式从不直接拼入 DDL。 */
export function projectCrossEngineCheck(expression: string, source: CheckDialect, target: CheckDialect,
  columnFor: (name: string) => CheckColumn | undefined): string | undefined {
  try {
    const tokens = checkTokens(expression, source);
    let index = 0;
    let textReadbackTokens = 0;
    const take = (kind: Token['kind'], value: string) => {
      const token = tokens[index];
      if (token?.kind !== kind || token.value !== value) return false;
      index++;
      return true;
    };
    const requireToken = (kind: Token['kind'], value: string) => {
      if (!take(kind, value)) throw Error(unsupported);
    };
    const pgBuiltin = () => {
      if (take('word', 'pg_catalog')) requireToken('symbol', '.');
      const token = tokens[index++];
      if (token?.kind !== 'word') throw Error(unsupported);
      if (token.value === 'character') { requireToken('word', 'varying'); return 'varchar'; }
      return token.value;
    };
    const quotedText = () => {
      const token = tokens[index++];
      if (token?.kind !== 'string') throw Error(unsupported);
      if (source !== 'postgresql') return token.value;
      if (!/^'(?:[^']|'')*'$/.test(token.value)) throw Error(unsupported);
      return token.value.slice(1, -1).replaceAll("''", "'");
    };
    const hexValue = (value: string) => {
      if (!/^(?:[0-9a-f]{2})*$/i.test(value)) throw Error(unsupported);
      return value.toLowerCase();
    };
    const render = (value: Value, numeric: boolean) => {
      if (numeric && (value.kind === 'number' || value.kind === 'null')) return value.sql;
      if (value.kind !== 'column' || value.bytes || value.textCast) throw Error(unsupported);
      const column = columnFor(value.sql);
      if (!column || numeric && [column.type, column.sourceType ?? column.type]
        .some(type => !exactNumber.test(type.replace(/\s+/g, '')))) throw Error(unsupported);
      return target === 'postgresql' ? postgresIdentifier(column.name) : identifier(column.name);
    };
    const predicate = (sql: string): Extract<Value, { kind: 'predicate' }> => ({ kind: 'predicate', sql: '(' + sql + ')' });
    const combine = (left: Value, operator: 'and' | 'or', right: Value): Value => {
      if (left.kind !== 'predicate' || right.kind !== 'predicate') throw Error(unsupported);
      const terms = [left, right].flatMap(value => value.operator === operator ? value.terms! : [value.sql]);
      return { ...predicate(terms.join(' ' + operator.toUpperCase() + ' ')), operator, terms };
    };
    const numericCastType = () => {
      if (source !== 'postgresql') throw Error(unsupported);
      const type = pgBuiltin();
      if (type !== 'numeric' && !integerBits.has(type)) throw Error(unsupported);
      return type;
    };
    const membership = (left: string, values: string[], negated: boolean): Value => {
      // 清单顺序和重复项不影响比较。NULL 必须保留，空数组的真值与单元素比较也按原语义生成。
      const terms = [...new Set(values)].sort();
      const sql = !terms.length ? '1 = ' + (negated ? '1' : '0') : terms.length === 1
        ? left + (negated ? ' <> ' : ' = ') + terms[0]
        : left + (negated ? ' NOT IN (' : ' IN (') + terms.join(', ') + ')';
      return { ...predicate(sql), membership: { left, values: terms, negated } };
    };
    const textColumn = (value: Value) => {
      if (value.kind !== 'column') return;
      const column = columnFor(value.sql);
      const origin = column?.sourceCheckText === undefined ? column?.checkText : column.sourceCheckText;
      if (!column?.checkText || !origin || ![column.type, column.sourceType ?? column.type].every(type => variableText.test(type))) return;
      const equality = value.bytes ?? origin;
      if (equality === 'unknown' || equality === 'pad-space' &&
          (source !== 'postgresql' && source.oracleText || target !== 'postgresql' && target.oracleText)) return;
      return { column, equality, bytes: !!value.bytes };
    };
    const members = (left: Value, values: Value[], negated: boolean): Value => {
      const text = textColumn(left);
      if (!text) return membership(render(left, true), values.map(value => numericValue(value).sql), negated);
      const name = target === 'postgresql' ? postgresIdentifier(text.column.name) : identifier(text.column.name);
      // 字节比较不继承目标排序规则。PAD SPACE 只去掉尾部 ASCII 空格，NULL 仍由服务器按三值逻辑处理。
      const operand = text.equality === 'pad-space' ? (target === 'postgresql' ? 'pg_catalog.rtrim(' : 'RTRIM(') + name + ')' : name;
      const field = target === 'postgresql' ? "pg_catalog.convert_to(" + operand + ", 'UTF8')" : 'CAST(' + operand + ' AS BINARY)';
      const literals = values.map(value => {
        if (value.kind === 'null') return 'NULL';
        if (value.kind !== 'bytes' && value.kind !== 'text' || (value.kind === 'bytes') !== text.bytes) throw Error(unsupported);
        if (value.null) return 'NULL';
        if (!text.bytes && (/[\x00\uFFFD]/u.test(value.sql) || Buffer.from(value.sql).toString() !== value.sql)) throw Error(unsupported);
        // MariaDB 的定义回读可能用问号替代无法表示的来源字符。
        if (!text.bytes && source !== 'postgresql' && source.dialect === 'mariadb' && value.sql.includes('?')) throw Error(unsupported);
        const hex = text.bytes ? hexValue(value.sql) : Buffer.from(text.equality === 'pad-space' ? value.sql.replace(/ +$/, '') : value.sql).toString('hex');
        return target === 'postgresql' ? "pg_catalog.decode('" + hex + "', 'hex')" : "X'" + hex + "'";
      });
      textReadbackTokens += target === 'postgresql' ? 14 + new Set(literals).size * 4 : 8;
      return membership(field, literals, negated);
    };
    const compare = (left: Value, operator: string, right: Value): Value => {
      if (['=', '!=', '<>'].includes(operator)) {
        if (textColumn(left) && right.kind !== 'column') return members(left, [right], operator !== '=');
        if (textColumn(right) && left.kind !== 'column') return members(right, [left], operator !== '=');
      }
      return predicate(render(left, true) + ' ' + (operator === '!=' ? '<>' : operator) + ' ' + render(right, true));
    };
    const byteColumn = (): Value => {
      requireToken('symbol', '(');
      const qualifiedTrim = source === 'postgresql' && take('word', 'pg_catalog');
      if (qualifiedTrim) requireToken('symbol', '.');
      const trim = take('word', 'rtrim');
      if (qualifiedTrim && !trim) throw Error(unsupported);
      if (trim) requireToken('symbol', '(');
      const column = scalar();
      if (column.kind !== 'column' || column.bytes) throw Error(unsupported);
      if (trim) requireToken('symbol', ')');
      if (source === 'postgresql') {
        requireToken('symbol', ',');
        if (quotedText() !== 'UTF8' || take('symbol', '::') && pgBuiltin() !== 'name') throw Error(unsupported);
      } else {
        requireToken('word', 'as');
        if (!take('word', 'binary')) { requireToken('word', 'char'); requireToken('word', 'charset'); requireToken('word', 'binary'); }
      }
      requireToken('symbol', ')');
      return { ...column, bytes: trim ? 'pad-space' : 'exact' };
    };
    const byteLiteral = (): Value => {
      requireToken('symbol', '(');
      const hex = hexValue(quotedText());
      if (take('symbol', '::') && pgBuiltin() !== 'text') throw Error(unsupported);
      requireToken('symbol', ',');
      if (quotedText() !== 'hex' || take('symbol', '::') && pgBuiltin() !== 'text') throw Error(unsupported);
      requireToken('symbol', ')');
      return { kind: 'bytes', sql: hex };
    };
    const primary = (): Value => {
      const sign = take('symbol', '-') ? '-' : take('symbol', '+') ? '+' : '';
      if (take('symbol', '(')) {
        const result = expressionAt('or');
        requireToken('symbol', ')');
        if (!sign) return result;
        // MySQL 的 SHOW 会把小数负号反编译为 -(常量)，仍只接受精确数值。
        if (result.kind !== 'number') throw Error(unsupported);
        if (sign === '+') return result;
        return { kind: 'number', sql: normalizedNumber(result.sql.startsWith('-') ? result.sql.slice(1) : '-' + result.sql) };
      }
      if (!sign && source === 'postgresql' &&
          tokens[index]?.kind === 'word' &&
          (tokens[index]?.value === 'pg_catalog' && tokens[index + 1]?.value === '.' || tokens[index + 1]?.value === '(')) {
        const name = pgBuiltin();
        if (name === 'convert_to') return byteColumn();
        if (name === 'decode') return byteLiteral();
        throw Error(unsupported);
      }
      if (!sign && source !== 'postgresql' && tokens[index + 1]?.value === '(' && take('word', 'cast')) return byteColumn();
      if (!sign && tokens[index]?.kind === 'string') return { kind: 'text', sql: quotedText() };
      const token = tokens[index++];
      if (!token) throw Error(unsupported);
      if (token.kind === 'number') return { kind: 'number', sql: normalizedNumber(sign + token.value) };
      if (!sign && token.kind === 'word' && token.value === 'null') return { kind: 'null', sql: 'NULL' };
      if (!sign && token.kind === 'bytes') return { kind: 'bytes', sql: hexValue(token.value) };
      if (!sign && (token.kind === 'column' || token.kind === 'word' &&
        !['null', 'true', 'false', 'and', 'or', 'not', 'is', 'between'].includes(token.value)))
        return { kind: 'column', sql: token.value };
      throw Error(unsupported);
    };
    const scalar = (): Value => {
      const left = primary();
      if (!take('symbol', '::')) return left;
      if (source !== 'postgresql') throw Error(unsupported);
      const type = pgBuiltin();
      if (type === 'text' || type === 'varchar') {
        if (left.kind === 'text') return left;
        if (left.kind === 'column' && !left.bytes && !left.textCast && type === 'text') return { ...left, textCast: true };
        if (left.kind === 'null') return { kind: 'text', sql: 'NULL', null: true };
        throw Error(unsupported);
      }
      if (type === 'bytea' && left.kind === 'null') return { kind: 'bytes', sql: 'NULL', null: true };
      if (type !== 'numeric' && !integerBits.has(type)) throw Error(unsupported);
      return exactNumericCast(left.kind === 'text' && !left.null
        ? { kind: 'number', sql: normalizedNumber(left.sql) } : numericValue(left), type);
    };
    const readList = (end: ')' | ']'): Value[] => {
      // SQL IN 要求至少一项，PostgreSQL 的 ARRAY[] 则允许空数组。
      if (end === ']' && take('symbol', end)) return [];
      const values: Value[] = [];
      do { values.push(scalar()); } while (take('symbol', ','));
      requireToken('symbol', end);
      return values;
    };
    const readArray = (left: Value) => {
      let values: Value[];
      const text = textColumn(left);
      const wrapped = take('symbol', '(');
      if (take('word', 'array')) {
        requireToken('symbol', '[');
        values = readList(']');
        if (wrapped) requireToken('symbol', ')');
        if (!take('symbol', '::')) {
          if (!values.length) throw Error(unsupported);
          return values;
        }
      } else {
        if (text || wrapped) throw Error(unsupported);
        const token = tokens[index++];
        const literal = token?.kind === 'string' && /^'\{([^{}]*)\}'$/.exec(token.value);
        if (!literal) throw Error(unsupported);
        values = literal[1].trim() ? literal[1].split(',').map(item => {
          const raw = item.trim();
          return /^null$/i.test(raw) ? { kind: 'null', sql: 'NULL' } : { kind: 'number', sql: normalizedNumber(raw) };
        }) : [];
        requireToken('symbol', '::');
      }
      const type = text ? pgBuiltin() : numericCastType();
      requireToken('symbol', '[');
      requireToken('symbol', ']');
      if (!text) return values.map(value => exactNumericCast(numericValue(value), type));
      if (text.bytes ? type !== 'bytea' : type !== 'text' && type !== 'varchar') throw Error(unsupported);
      return values;
    };
    const condition = (): Value => {
      if (take('word', 'not')) {
        // 括号固定 NOT 的作用范围，兼容 MySQL／MariaDB 的 HIGH_NOT_PRECEDENCE 模式。
        requireToken('symbol', '(');
        const inner = expressionAt('or');
        requireToken('symbol', ')');
        if (inner.kind !== 'predicate' || !inner.membership) throw Error(unsupported);
        const { left, values, negated } = inner.membership;
        return membership(left, values, !negated);
      }
      const left = scalar();
      if (take('word', 'is')) {
        const negated = take('word', 'not');
        requireToken('word', 'null');
        return predicate(render(left, false) + (negated ? ' IS NOT NULL' : ' IS NULL'));
      }
      if (take('word', 'between')) {
        const lower = compare(left, '>=', scalar());
        requireToken('word', 'and');
        const upper = compare(left, '<=', scalar());
        return combine(lower, 'and', upper);
      }
      const negated = take('word', 'not');
      if (negated || take('word', 'in')) {
        if (negated) requireToken('word', 'in');
        requireToken('symbol', '(');
        return members(left, readList(')'), negated);
      }
      const operator = tokens[index];
      if (operator?.kind !== 'symbol' || !comparisons.has(operator.value)) return left;
      index++;
      if (source === 'postgresql') {
        const all = take('word', 'all');
        if (all || take('word', 'any') || take('word', 'some')) {
          if (all ? !['<>', '!='].includes(operator.value) : operator.value !== '=') throw Error(unsupported);
          requireToken('symbol', '(');
          const values = readArray(left);
          requireToken('symbol', ')');
          return members(left, values, all);
        }
      }
      return compare(left, operator.value, scalar());
    };
    const expressionAt = (level: 'and' | 'or'): Value => {
      const term = level === 'or' ? () => expressionAt('and') : condition;
      let result = term();
      while (take('word', level)) result = combine(result, level, term());
      return result;
    };
    const result = expressionAt('or');
    if (index !== tokens.length || result.kind !== 'predicate') return;
    // 目录会补写数组、隐式类型转换和括号，组合条件须一起预留回读空间。
    if (textReadbackTokens && (result.sql.length > 3000 || checkTokens(result.sql, target).length + textReadbackTokens > 256)) return;
    return result.sql;
  } catch { return; }
}

const columnKey = (dialect: CheckDialect, name: string) => dialect === 'postgresql' ? name : name.toLowerCase();
const usable = (column: CrossEngineStructureColumn) => !column.generated && !column.identity;

function checkExpression(catalogue: CheckCatalogue, check: CrossEngineCheckFact) {
  const dialect = catalogue.checkDialect;
  if (!dialect || !check.portable || check.enforced === null) return;
  const columns = new Map(catalogue.columns.filter(usable).map(column => [columnKey(dialect, column.name), column]));
  return projectCrossEngineCheck(check.expression, dialect, dialect, name => columns.get(columnKey(dialect, name)));
}

const activeCheck = (check: CrossEngineCheckFact) => check.enforced === true && check.validated !== false;

export function nativeCrossEngineCheck(catalogue: CheckCatalogue, check: CrossEngineCheckFact) {
  return activeCheck(check) ? checkExpression(catalogue, check) : undefined;
}

/** 替换约束与其它选中列变更共用一条 ALTER。PostgreSQL 的目标备注随事务恢复。 */
function checkClauses(dialect: CheckDialect, action: CheckOperation['action'], name: string, expression: string,
  existingComment?: string, tableSql?: string): Pick<CheckOperation, 'clause' | 'comment'> {
  if (dialect === 'postgresql') {
    const quoted = postgresIdentifier(name);
    if (action === 'validate') return { clause: 'VALIDATE CONSTRAINT ' + quoted };
    const add = 'ADD CONSTRAINT ' + quoted + ' CHECK (' + expression + ')';
    if (action === 'add') return { clause: add };
    return { clause: 'DROP CONSTRAINT ' + quoted + ' RESTRICT, ' + add,
      ...(existingComment !== undefined && tableSql ? {
        comment: 'COMMENT ON CONSTRAINT ' + quoted + ' ON ' + tableSql + ' IS ' + postgresDdlLiteral(existingComment),
      } : {}) };
  }
  if (action === 'enable') return { clause: tableCheckEnforcementClause(name, true) };
  const add = tableCheckAddClause(dialect.dialect, { name, expression, enforced: true });
  return { clause: action === 'replace' ? tableCheckDropClause(dialect.dialect, name) + ', ' + add : add };
}

/** 只同步已启用的来源约束。替换要求现有约束的身份和表达式同样可以核对。 */
export function planCrossEngineChecks(source: CheckCatalogue, target: CheckCatalogue, constraintName: (name: string) => string,
  columns: readonly CrossEngineStructureColumnDifference[], fields: readonly CrossEngineStructureOperation[],
  { canRebuild = false, tableSql }: { canRebuild?: boolean; tableSql?: string }) {
  const diffs: CrossEngineStructureCheckDifference[] = [];
  const operations: CheckOperation[] = [];
  const drops: CheckDrop[] = [];
  const sourceDialect = source.checkDialect, targetDialect = target.checkDialect;
  if (!sourceDialect || !targetDialect) return { diffs, operations, drops };
  const key = (name: string) => columnKey(targetDialect, name);
  const targetChecks = new Map(target.checks?.map(check => [key(check.name), { check, sql: checkExpression(target, check) }]));
  const available = new Set(targetChecks.keys());
  const taken = new Set([...targetChecks.keys(), ...[...(target.keyNames ?? []), ...(target.constraintNames ?? []),
    ...fields.filter(field => field.kind === 'key' || field.kind === 'foreign').map(field => field.target)].map(key)]);
  const mapped = new Map(columns.flatMap(diff => diff.source ? [[columnKey(sourceDialect, diff.source.name), diff] as const] : []));
  const sourceText = new Map(source.columns.map(column => [column.name, column.checkText]));
  const targetText = new Map(target.columns.map(column => [column.name, column.checkText]));
  const sourceChecks = (source.checks ?? []).map(left => ({ left, name: constraintName(left.name) }));
  const reserved = new Set(sourceChecks.flatMap(({ left, name }) => [key(left.name), key(name)]));
  const projected = new Set<string>();
  let unpairedSource = !source.checksComplete;
  for (const [index, { left, name }] of sourceChecks.entries()) {
    const original = nativeCrossEngineCheck(source, left);
    const requires = new Set<string>();
    const expression = original && projectCrossEngineCheck(left.expression, sourceDialect, targetDialect, name => {
      const diff = mapped.get(columnKey(sourceDialect, name));
      if (!diff?.source || !diff.expectedType || !diff.expectedName || diff.changes.includes('name-conflict')) return;
      const sourceFacts = { sourceType: diff.source.type, sourceCheckText: sourceText.get(diff.source.name) ?? null };
      if (diff.target && usable(diff.target) && !diff.changes.includes('type'))
        return { ...diff.target, ...sourceFacts, checkText: targetText.get(diff.target.name) };
      const change = fields.find(field => (diff.target ? isCrossEngineStructureTypeChange(field) : field.kind === 'add') &&
        field.name === diff.source?.name);
      if (!change || change.kind !== 'add' && !isCrossEngineStructureTypeChange(change) || !change.type) return;
      requires.add(change.id);
      const checkText = change.kind !== 'add' && diff.target ? targetText.get(diff.target.name) :
        targetDialect === 'postgresql' ? target.utf8CheckText ? 'unknown' : undefined :
          mysqlCheckText(targetDialect.dialect, change.type, change.kind === 'add' ? change.charset : undefined);
      return { name: change.target, type: change.type, ...sourceFacts, checkText };
    });
    const names = [...new Set([key(name), key(left.name)])].filter(value => available.has(value));
    const named = names[0];
    if (!named && (!expression || requires.size)) unpairedSource = true;
    if (expression) projected.add(expression);
    const matched = named ?? (expression && !requires.size ? [...available].find(value =>
      !reserved.has(value) && targetChecks.get(value)?.sql === expression) : undefined);
    const right = matched === undefined ? undefined : targetChecks.get(matched);
    if (matched !== undefined) available.delete(matched);
    const targetName = right?.check.name ?? name;
    const expected = expression ? { name: targetName, expression, enforced: true } : undefined;
    const diff: CrossEngineStructureCheckDifference = { source: left, expected, target: right?.check, status: 'manual' };
    diffs.push(diff);
    if (!original) { diff.reason = 'definition'; continue; }
    if (!expression) { diff.reason = 'fields'; continue; }
    if (names.length > 1) { diff.reason = 'name'; continue; }
    const same = right?.sql === expression;
    if (right && same && activeCheck(right.check)) { diff.status = 'same'; continue; }
    diff.status = right ? 'different' : 'source-only';
    if (!target.canAddChecks || !canRebuild) { diff.reason = 'target'; continue; }
    if (!right && (taken.has(key(name)) || targetDialect === 'postgresql' && !postgresNewIdentifier.safeParse(name).success)) {
      diff.reason = 'name';
      continue;
    }
    if (right && (!right.sql || targetDialect !== 'postgresql' && right.check.range === undefined)) {
      diff.reason = 'definition';
      continue;
    }
    const action: CheckOperation['action'] = !right ? 'add' :
      same && targetDialect === 'postgresql' && right.check.enforced ? 'validate' :
      same && targetDialect !== 'postgresql' && targetDialect.dialect === 'mysql' ? 'enable' : 'replace';
    if (action === 'replace' && targetDialect !== 'postgresql' && targetDialect.dialect === 'mariadb' &&
        (!target.constraintNames || [...target.constraintNames, ...(target.keyNames ?? [])].some(name => key(name) === key(targetName)))) {
      diff.reason = 'name';
      continue;
    }
    const comment = right?.check.comment;
    if (action === 'replace' && comment !== undefined && (!tableSql || !postgresDdlText.safeParse(comment).success)) {
      diff.reason = 'definition';
      continue;
    }
    operations.push({ id: 'check:' + (index + 1), kind: 'check', action, name: left.name, target: targetName, expression,
      requires: [...requires], ...checkClauses(targetDialect, action, targetName, expression, comment, tableSql) });
    taken.add(key(targetName));
  }
  for (const [index, name] of [...available].entries()) {
    const { check, sql } = targetChecks.get(name)!;
    const pg = targetDialect === 'postgresql';
    const ambiguousName = !pg && targetDialect.dialect === 'mariadb' &&
      (!target.constraintNames || [...target.constraintNames, ...(target.keyNames ?? [])].some(candidate => key(candidate) === name));
    const droppable = !!sql && !unpairedSource && !reserved.has(name) && !projected.has(sql) && target.canAddChecks &&
      canRebuild && (pg ? !!check.oid : check.range !== undefined && !ambiguousName);
    const reason = !sql || !droppable ? 'definition' as const : undefined;
    diffs.push({ target: check, status: sql ? 'target-only' : 'manual', reason });
    if (!droppable) continue;
    drops.push({ kind: 'drop-constraint', constraint: 'check', id: 'drop-check:' + (index + 1), name: check.name, target: check.name,
      expression: check.expression, clause: pg ? 'DROP CONSTRAINT ' + postgresIdentifier(check.name) + ' RESTRICT' :
        tableCheckDropClause(targetDialect.dialect, check.name) });
  }
  return { diffs, operations, drops };
}
