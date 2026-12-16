import type {
  CrossEngineStructureCheck, CrossEngineStructureCheckDifference, CrossEngineStructureColumn,
  CrossEngineStructureColumnDifference, CrossEngineStructureOperation,
} from '../shared/crossEngineStructureCompare';
import { postgresNewIdentifier } from '../shared/postgresCreateTable';
import { postgresIdentifier, scanPostgresFormattingTokens } from '../shared/postgresSql';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { mysqlCreationObjectName } from './postgresMysqlTransferCreate';
import { identifier } from './sql';
import { tableCheckAddClause } from './tableCheckPlan';
import { tableDefinitionTokens } from './tableColumnDefinition';

export type CheckDialect = 'postgresql' | TableDefinitionContext;
export type CrossEngineCheckFact = CrossEngineStructureCheck & { portable: boolean; range?: number };
type CheckCatalogue = {
  columns: CrossEngineStructureColumn[];
  checks?: CrossEngineCheckFact[];
  checkDialect?: CheckDialect;
  canAddChecks?: boolean;
  keyNames?: string[];
  constraintNames?: string[];
};
type Token = { kind: 'word' | 'column' | 'number' | 'string' | 'symbol'; value: string };
type Value = { kind: 'column' | 'number'; sql: string } |
  { kind: 'predicate'; sql: string; operator?: 'and' | 'or'; terms?: string[] };
type CheckColumn = { name: string; type: string };
const unsupported = '无法等价转换 CHECK 表达式';
const comparisons = new Set(['=', '!=', '<>', '<', '<=', '>', '>=']);
const exactNumber = /^(?:(?:tinyint|smallint|mediumint|integer|int|bigint)(?:\(\d+\))?|(?:decimal|numeric)(?:\(\d+(?:,\d+)?\))?)(?:unsigned)?$/i;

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
      if (numeric && value.kind === 'number') return value.sql;
      if (value.kind !== 'column') throw Error(unsupported);
      const column = columnFor(value.sql);
      if (!column || numeric && !exactNumber.test(column.type.replace(/\s+/g, ''))) throw Error(unsupported);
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
    const primary = (): Value => {
      if (take('symbol', '(')) {
        const result = expressionAt('or');
        requireToken('symbol', ')');
        return result;
      }
      const sign = take('symbol', '-') ? '-' : take('symbol', '+') ? '+' : '';
      const token = tokens[index++];
      if (!token) throw Error(unsupported);
      if (token.kind === 'number') return { kind: 'number', sql: normalizedNumber(sign + token.value) };
      if (!sign && token.kind === 'string' && /^'[+-]?[0-9]+(?:\.[0-9]+)?'$/.test(token.value)) {
        requireToken('symbol', '::');
        return readNumericCast(normalizedNumber(token.value.slice(1, -1)));
      }
      if (!sign && (token.kind === 'column' || token.kind === 'word' &&
        !['null', 'true', 'false', 'and', 'or', 'not', 'is', 'between'].includes(token.value)))
        return { kind: 'column', sql: token.value };
      throw Error(unsupported);
    };
    const readNumericCast = (sql: string): Value => {
      const type = tokens[index++];
      if (type?.kind !== 'word' || type.value !== 'numeric' &&
          (!['smallint', 'integer', 'bigint'].includes(type.value) || sql.includes('.'))) throw Error(unsupported);
      return { kind: 'number', sql };
    };
    const scalar = (): Value => {
      const left = primary();
      if (!take('symbol', '::')) return left;
      if (left.kind !== 'number') throw Error(unsupported);
      return readNumericCast(left.sql);
    };
    const condition = (): Value => {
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
      const operator = tokens[index];
      if (operator?.kind !== 'symbol' || !comparisons.has(operator.value)) return left;
      index++;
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

export function nativeCrossEngineCheck(catalogue: CheckCatalogue, check: CrossEngineCheckFact) {
  const dialect = catalogue.checkDialect;
  if (!dialect || !check.portable || !check.enforced) return;
  const columns = new Map(catalogue.columns.filter(usable).map(column => [columnKey(dialect, column.name), column]));
  return projectCrossEngineCheck(check.expression, dialect, dialect, name => columns.get(columnKey(dialect, name)));
}

/** 已有不同定义、无法验证的表达式和占名只显示差异。缺列随同一个计划中的补列执行。 */
export function planCrossEngineChecks(source: CheckCatalogue, target: CheckCatalogue, targetTable: string,
  columns: readonly CrossEngineStructureColumnDifference[], fields: readonly CrossEngineStructureOperation[], canRebuild: boolean) {
  const diffs: CrossEngineStructureCheckDifference[] = [];
  const operations: Extract<CrossEngineStructureOperation, { kind: 'check' }>[] = [];
  const sourceDialect = source.checkDialect, targetDialect = target.checkDialect;
  if (!sourceDialect || !targetDialect) return { diffs, operations };
  const key = (name: string) => columnKey(targetDialect, name);
  const targetChecks = new Map(target.checks?.map(check => [key(check.name), { check, sql: nativeCrossEngineCheck(target, check) }]));
  const available = new Set(targetChecks.keys());
  const taken = new Set([...targetChecks.keys(), ...[...(target.keyNames ?? []), ...(target.constraintNames ?? []),
    ...fields.filter(field => field.kind === 'key' || field.kind === 'foreign').map(field => field.target)].map(key)]);
  const mapped = new Map(columns.flatMap(diff => diff.source ? [[columnKey(sourceDialect, diff.source.name), diff] as const] : []));
  const sourceChecks = (source.checks ?? []).map(left => ({ left,
    name: targetDialect === 'postgresql' ? left.name : mysqlCreationObjectName(targetTable, 'check', left.name) }));
  const reserved = new Set(sourceChecks.flatMap(({ left, name }) => [key(left.name), key(name)]));
  for (const [index, { left, name }] of sourceChecks.entries()) {
    const original = nativeCrossEngineCheck(source, left);
    const requires = new Set<string>();
    const expression = original && projectCrossEngineCheck(left.expression, sourceDialect, targetDialect, name => {
      const diff = mapped.get(columnKey(sourceDialect, name));
      if (!diff?.source || !diff.expectedType || !diff.expectedName || diff.changes.includes('name-conflict')) return;
      if (diff.target && usable(diff.target) && !diff.changes.includes('type')) return diff.target;
      const change = fields.find(field => field.kind === (diff.target ? 'widen' : 'add') && field.name === diff.source?.name);
      if (!change || change.kind !== 'add' && change.kind !== 'widen' || !change.type) return;
      requires.add(change.id);
      return { name: change.target, type: change.type };
    });
    const expected = expression ? { name, expression, enforced: true } : undefined;
    const named = [key(name), key(left.name)].find(value => available.has(value));
    const matched = named ?? (expression && !requires.size ? [...available].find(value =>
      !reserved.has(value) && targetChecks.get(value)?.sql === expression) : undefined);
    const right = matched === undefined ? undefined : targetChecks.get(matched);
    if (matched !== undefined) available.delete(matched);
    const diff: CrossEngineStructureCheckDifference = { source: left, expected, target: right?.check, status: 'manual' };
    diffs.push(diff);
    if (!original) diff.reason = 'definition';
    else if (!expression) diff.reason = 'fields';
    else if (right) diff.status = right.sql === expression && !requires.size ? 'same' : 'different';
    else {
      diff.status = 'source-only';
      if (taken.has(key(name)) || targetDialect === 'postgresql' && !postgresNewIdentifier.safeParse(name).success) diff.reason = 'name';
      else if (!target.canAddChecks || !canRebuild) diff.reason = 'target';
      else {
        const clause = targetDialect === 'postgresql' ? 'ADD CONSTRAINT ' + postgresIdentifier(name) + ' CHECK (' + expression + ')' :
          tableCheckAddClause(targetDialect.dialect, { name, expression, enforced: true });
        operations.push({ id: 'check:' + (index + 1), kind: 'check', name: left.name, target: name, expression, requires: [...requires], clause });
        taken.add(key(name));
      }
    }
  }
  for (const name of available) {
    const { check, sql } = targetChecks.get(name)!;
    diffs.push({ target: check, status: sql ? 'target-only' : 'manual', reason: sql ? undefined : 'definition' });
  }
  return { diffs, operations };
}
