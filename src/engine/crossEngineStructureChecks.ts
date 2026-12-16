import type {
  CrossEngineStructureCheck, CrossEngineStructureCheckDifference, CrossEngineStructureColumn,
  CrossEngineStructureColumnDifference, CrossEngineStructureOperation,
} from '../shared/crossEngineStructureCompare';
import { postgresDdlLiteral, postgresDdlText, postgresNewIdentifier } from '../shared/postgresCreateTable';
import { postgresIdentifier, scanPostgresFormattingTokens } from '../shared/postgresSql';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { identifier } from './sql';
import { tableCheckAddClause, tableCheckDropClause, tableCheckEnforcementClause } from './tableCheckPlan';
import { tableDefinitionTokens } from './tableColumnDefinition';

export type CheckDialect = 'postgresql' | TableDefinitionContext;
export type CrossEngineCheckFact = CrossEngineStructureCheck & { portable: boolean; range?: number; comment?: string; oid?: string };
type CheckOperation = Extract<CrossEngineStructureOperation, { kind: 'check' }>;
type CheckCatalogue = {
  columns: CrossEngineStructureColumn[];
  checks?: CrossEngineCheckFact[];
  checkDialect?: CheckDialect;
  canAddChecks?: boolean;
  keyNames?: string[];
  constraintNames?: string[];
};
type Token = { kind: 'word' | 'column' | 'number' | 'string' | 'symbol'; value: string };
type Numeric = { kind: 'number' | 'null'; sql: string };
type Membership = { left: string; values: string[]; negated: boolean };
type Value = { kind: 'column'; sql: string } | Numeric |
  { kind: 'predicate'; sql: string; operator?: 'and' | 'or'; terms?: string[]; membership?: Membership };
type CheckColumn = { name: string; type: string; sourceType?: string };
const unsupported = '无法等价转换 CHECK 表达式';
const comparisons = new Set(['=', '!=', '<>', '<', '<=', '>', '>=']);
const exactNumber = /^(?:(?:tinyint|smallint|mediumint|integer|int|bigint)(?:\(\d+\))?|(?:decimal|numeric)(?:\(\d+(?:,\d+)?\))?)(?:unsigned)?$/i;
const integerBits = new Map([['smallint', 16n], ['int2', 16n], ['integer', 32n], ['int4', 32n], ['bigint', 64n], ['int8', 64n]]);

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
    if (token.kind === 'executable' || token.kind === 'string') throw Error(unsupported);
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
    const take = (kind: Token['kind'], value: string) => {
      const token = tokens[index];
      if (token?.kind !== kind || token.value !== value) return false;
      index++;
      return true;
    };
    const requireToken = (kind: Token['kind'], value: string) => {
      if (!take(kind, value)) throw Error(unsupported);
    };
    const render = (value: Value, numeric: boolean) => {
      if (numeric && (value.kind === 'number' || value.kind === 'null')) return value.sql;
      if (value.kind !== 'column') throw Error(unsupported);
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
    const compare = (left: Value, operator: string, right: Value) =>
      predicate(render(left, true) + ' ' + (operator === '!=' ? '<>' : operator) + ' ' + render(right, true));
    const numericCastType = () => {
      if (source !== 'postgresql') throw Error(unsupported);
      if (take('word', 'pg_catalog')) requireToken('symbol', '.');
      const type = tokens[index++];
      if (type?.kind !== 'word' || type.value !== 'numeric' && !integerBits.has(type.value)) throw Error(unsupported);
      return type.value;
    };
    const membership = (left: string, values: string[], negated: boolean): Value => {
      // 清单顺序和重复项不影响比较。NULL 必须保留，空数组的真值与单元素比较也按原语义生成。
      const terms = [...new Set(values)].sort();
      const sql = !terms.length ? '1 = ' + (negated ? '1' : '0') : terms.length === 1
        ? left + (negated ? ' <> ' : ' = ') + terms[0]
        : left + (negated ? ' NOT IN (' : ' IN (') + terms.join(', ') + ')';
      return { ...predicate(sql), membership: { left, values: terms, negated } };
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
      const token = tokens[index++];
      if (!token) throw Error(unsupported);
      if (token.kind === 'number') return { kind: 'number', sql: normalizedNumber(sign + token.value) };
      if (!sign && token.kind === 'word' && token.value === 'null') return { kind: 'null', sql: 'NULL' };
      if (!sign && token.kind === 'string' && /^'[+-]?[0-9]+(?:\.[0-9]+)?'$/.test(token.value)) {
        requireToken('symbol', '::');
        return exactNumericCast({ kind: 'number', sql: normalizedNumber(token.value.slice(1, -1)) }, numericCastType());
      }
      if (!sign && (token.kind === 'column' || token.kind === 'word' &&
        !['null', 'true', 'false', 'and', 'or', 'not', 'is', 'between'].includes(token.value)))
        return { kind: 'column', sql: token.value };
      throw Error(unsupported);
    };
    const scalar = (): Value => {
      const left = primary();
      return take('symbol', '::') ? exactNumericCast(numericValue(left), numericCastType()) : left;
    };
    const readList = (end: ')' | ']'): Numeric[] => {
      // SQL IN 要求至少一项，PostgreSQL 的 ARRAY[] 则允许空数组。
      if (end === ']' && take('symbol', end)) return [];
      const values: Numeric[] = [];
      do { values.push(numericValue(scalar())); } while (take('symbol', ','));
      requireToken('symbol', end);
      return values;
    };
    const readArray = () => {
      let values: Numeric[];
      if (take('word', 'array')) {
        requireToken('symbol', '[');
        values = readList(']');
        if (!take('symbol', '::')) {
          if (!values.length) throw Error(unsupported);
          return values;
        }
      } else {
        const token = tokens[index++];
        const literal = token?.kind === 'string' && /^'\{([^{}]*)\}'$/.exec(token.value);
        if (!literal) throw Error(unsupported);
        values = literal[1].trim() ? literal[1].split(',').map(item => {
          const raw = item.trim();
          return /^null$/i.test(raw) ? { kind: 'null', sql: 'NULL' } : { kind: 'number', sql: normalizedNumber(raw) };
        }) : [];
        requireToken('symbol', '::');
      }
      const type = numericCastType();
      requireToken('symbol', '[');
      requireToken('symbol', ']');
      return values.map(value => exactNumericCast(value, type));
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
        return membership(render(left, true), readList(')').map(value => value.sql), negated);
      }
      const operator = tokens[index];
      if (operator?.kind !== 'symbol' || !comparisons.has(operator.value)) return left;
      index++;
      if (source === 'postgresql') {
        const all = take('word', 'all');
        if (all || take('word', 'any') || take('word', 'some')) {
          if (all ? !['<>', '!='].includes(operator.value) : operator.value !== '=') throw Error(unsupported);
          requireToken('symbol', '(');
          const values = readArray();
          requireToken('symbol', ')');
          return membership(render(left, true), values.map(value => value.sql), all);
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
    return index === tokens.length && result.kind === 'predicate' ? result.sql : undefined;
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
  const sourceDialect = source.checkDialect, targetDialect = target.checkDialect;
  if (!sourceDialect || !targetDialect) return { diffs, operations };
  const key = (name: string) => columnKey(targetDialect, name);
  const targetChecks = new Map(target.checks?.map(check => [key(check.name), { check, sql: checkExpression(target, check) }]));
  const available = new Set(targetChecks.keys());
  const taken = new Set([...targetChecks.keys(), ...[...(target.keyNames ?? []), ...(target.constraintNames ?? []),
    ...fields.filter(field => field.kind === 'key' || field.kind === 'foreign').map(field => field.target)].map(key)]);
  const mapped = new Map(columns.flatMap(diff => diff.source ? [[columnKey(sourceDialect, diff.source.name), diff] as const] : []));
  const sourceChecks = (source.checks ?? []).map(left => ({ left, name: constraintName(left.name) }));
  const reserved = new Set(sourceChecks.flatMap(({ left, name }) => [key(left.name), key(name)]));
  for (const [index, { left, name }] of sourceChecks.entries()) {
    const original = nativeCrossEngineCheck(source, left);
    const requires = new Set<string>();
    const expression = original && projectCrossEngineCheck(left.expression, sourceDialect, targetDialect, name => {
      const diff = mapped.get(columnKey(sourceDialect, name));
      if (!diff?.source || !diff.expectedType || !diff.expectedName || diff.changes.includes('name-conflict')) return;
      if (diff.target && usable(diff.target) && !diff.changes.includes('type')) return diff.target;
      const change = fields.find(field => (diff.target ? field.kind === 'widen' || field.kind === 'narrow' : field.kind === 'add') &&
        field.name === diff.source?.name);
      if (!change || change.kind !== 'add' && change.kind !== 'widen' && change.kind !== 'narrow' || !change.type) return;
      requires.add(change.id);
      return { name: change.target, type: change.type };
    });
    const names = [...new Set([key(name), key(left.name)])].filter(value => available.has(value));
    const named = names[0];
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
  for (const name of available) {
    const { check, sql } = targetChecks.get(name)!;
    diffs.push({ target: check, status: sql ? 'target-only' : 'manual', reason: sql ? undefined : 'definition' });
  }
  return { diffs, operations };
}
