import { postgresIdentifier, scanPostgresFormattingTokens } from '../shared/postgresSql';
import { generatedColumnExpressionFingerprint, generatedColumnLimits, parseGeneratedColumnExpression,
  type GeneratedColumnExpression } from '../shared/tableGeneratedColumn';
import { crossEngineCapacityType } from './crossEngineStructureCapacity';
import { identifier } from './sql';

type NumberType = Extract<NonNullable<ReturnType<typeof crossEngineCapacityType>>, { kind: 'decimal' | 'integer' }>;
type NumberCapacity = { digits: number; scale: number; decimal: boolean };
const integerDigits = { TINYINT: 3, SMALLINT: 5, MEDIUMINT: 7, INT: 10, BIGINT: 19 };
const numericLiteral = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;

export function crossEngineGeneratedNumber(type: string): NumberType | undefined {
  const numeric = crossEngineCapacityType(type);
  if (numeric?.kind === 'integer' || numeric?.kind === 'decimal' && numeric.scale <= 30) return numeric;
}

/** PostgreSQL 目录会显式反编译定点数强制转换。只识别无精度参数的 numeric 和纯数字字面量。 */
function postgresArithmetic(expression: string): string | undefined {
  if (expression.length > generatedColumnLimits.expression) return;
  const tokens = scanPostgresFormattingTokens(expression, generatedColumnLimits.tokens, true);
  if (!tokens) return;
  const parts = tokens.map(token => expression.slice(token.start, token.end));
  const numericCast = (offset: number) => parts[offset] !== '::' ? 0 :
    parts[offset + 1] === 'numeric' ? 2 : parts[offset + 1] === 'pg_catalog' && parts[offset + 2] === '.' && parts[offset + 3] === 'numeric' ? 4 : 0;
  const result: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === '::') {
      const count = numericCast(i);
      if (!count || parts[i + count] === '(') return;
      i += count - 1;
    } else if (part.startsWith("'")) {
      const number = part.slice(1, -1), count = numericCast(i + 1);
      if (!count || !numericLiteral.test(number) || parts[i + count + 1] === '(') return;
      result.push('(' + number + ')');
      i += count;
    } else if (part.startsWith('"')) result.push(identifier(part.slice(1, -1).replaceAll('""', '"')));
    else if (tokens[i].kind === 'word' || numericLiteral.test(part) || ['+', '-', '*', '(', ')'].includes(part)) result.push(part);
    else return;
  }
  return result.join(' ');
}

export function readCrossEngineGenerated(expression: string, postgres: boolean) {
  try {
    const input = postgres ? postgresArithmetic(expression) : expression;
    return input ? parseGeneratedColumnExpression(input).ast : undefined;
  } catch { return; }
}

/** 按目录重绑引用，逐节点证明运算不会触碰 MySQL 的 DECIMAL 精度上限。整数中间运算的溢出规则需单独核对。 */
export function projectCrossEngineGenerated(ast: GeneratedColumnExpression, postgres: boolean,
  resolve: (name: string) => { name: string; type: NumberType } | undefined) {
  const names = new Set<string>();
  const quote = postgres ? postgresIdentifier : identifier;
  const render = (node: GeneratedColumnExpression): { ast: GeneratedColumnExpression; sql: string; capacity: NumberCapacity } | undefined => {
    if (node.kind === 'number') {
      const [whole, fraction = ''] = node.value.split('.');
      const decimal = !!fraction.length;
      if (fraction.length > 30 || whole.length + fraction.length > 65 || !decimal && whole.length > 9) return;
      return { ast: node, sql: node.value, capacity: { digits: whole.length, scale: fraction.length, decimal } };
    }
    if (node.kind === 'column') {
      const field = resolve(node.name);
      if (!field) return;
      const { name, type } = field;
      names.add(name);
      const capacity = type.kind === 'integer' ? { digits: integerDigits[type.type], scale: 0, decimal: false } :
        { digits: type.precision - type.scale, scale: type.scale, decimal: true };
      return { ast: { kind: 'column', name }, sql: quote(name), capacity };
    }
    if (node.kind === 'unary') {
      const operand = render(node.operand);
      if (!operand || node.operator === '-' && !operand.capacity.decimal && node.operand.kind !== 'number') return;
      return node.operator === '+' ? operand : { ast: { ...node, operand: operand.ast }, sql: '(-(' + operand.sql + '))', capacity: operand.capacity };
    }
    const left = render(node.left), right = render(node.right);
    if (!left || !right || !left.capacity.decimal && !right.capacity.decimal) return;
    const multiply = node.operator === '*';
    const digits = multiply ? left.capacity.digits + right.capacity.digits : Math.max(left.capacity.digits, right.capacity.digits) + 1;
    const scale = multiply ? left.capacity.scale + right.capacity.scale : Math.max(left.capacity.scale, right.capacity.scale);
    if (digits + scale > 65 || scale > 30) return;
    return { ast: { ...node, left: left.ast, right: right.ast }, sql: `(${left.sql} ${node.operator} ${right.sql})`, capacity: { digits, scale, decimal: true } };
  };
  const projection = render(ast);
  if (!projection || !names.size || projection.sql.length > generatedColumnLimits.expression) return;
  const key = generatedColumnExpressionFingerprint(projection.ast);
  // 原生回读使用同一语法预算。确认输出的引号和括号仍能完整重读。
  const roundTrip = readCrossEngineGenerated(projection.sql, postgres);
  if (!roundTrip || generatedColumnExpressionFingerprint(roundTrip) !== key) return;
  return { expression: projection.sql, key, references: [...names], scale: projection.capacity.scale };
}
