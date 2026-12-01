import type { TableDefinitionToken } from './tableColumnDefinition';

const word = (token: TableDefinitionToken | undefined) => token?.kind === 'word' ? token.value.toUpperCase() : '';
const symbol = (token: TableDefinitionToken | undefined, value: string) => token?.kind === 'symbol' && token.value === value;
const predicateStarts = new Set(['WHERE', 'HAVING', 'ON']);
const predicateEnds = new Set(['WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'CROSS', 'NATURAL',
  'STRAIGHT_JOIN', 'WINDOW', 'UNION', 'EXCEPT', 'INTERSECT']);
const expressionStarts = new Set(['SELECT', 'DISTINCT', 'WHERE', 'HAVING', 'ON', 'AND', 'OR', 'NOT', 'WHEN', 'THEN', 'ELSE', 'BY']);
const queryStarts = new Set(['SELECT', 'WITH', 'TABLE', 'VALUES']);

/** 同一查询在 MySQL 中常带额外括号。只消去完整谓词、带别名的完整列表项及单列 COLLATE 的冗余外壳。 */
export function portableViewSignature(tokens: TableDefinitionToken[]): string {
  const stack: number[] = [], pairs = new Map<number, number>();
  for (const [i, token] of tokens.entries()) {
    if (symbol(token, '(')) stack.push(i);
    else if (symbol(token, ')')) {
      const start = stack.pop();
      if (start === undefined) throw Error('视图括号范围不完整');
      pairs.set(start, i);
    }
  }
  if (stack.length) throw Error('视图括号范围不完整');
  const removed = new Set<number>();
  const nearby = (index: number, step: -1 | 1) => {
    while (removed.has(index)) index += step;
    return tokens[index];
  };
  for (const [start, end] of [...pairs].sort(([a], [b]) => a - b)) {
    if (end <= start + 1) continue;
    const before = nearby(start - 1, -1), after = nearby(end + 1, 1);
    const beforeWord = word(before);
    const isPredicate = predicateStarts.has(beforeWord) && (!after || symbol(after, ')') || predicateEnds.has(word(after)));
    const isAliasedItem = (beforeWord === 'SELECT' || beforeWord === 'DISTINCT' || symbol(before, ',')) && word(after) === 'AS';
    let first = start + 1;
    while (symbol(tokens[first], '(')) first++;
    if (queryStarts.has(word(tokens[first]))) continue;
    let comma = false;
    for (let i = start + 1; i < end; i++) {
      if (pairs.has(i)) i = pairs.get(i)!;
      else if (symbol(tokens[i], ',')) { comma = true; break; }
    }
    if (comma) continue;
    // 函数参数和 IN 列表不能借单列 COLLATE 规则移除语法括号。
    const isCall = before?.kind === 'identifier' || before?.kind === 'word' && !expressionStarts.has(beforeWord);
    let last = start + 1;
    if (tokens[last]?.kind === 'identifier') {
      last++;
      while (symbol(tokens[last], '.') && tokens[last + 1]?.kind === 'identifier') last += 2;
    }
    const isCollatedColumn = !isCall && last > start + 1 && last + 2 === end && word(tokens[last]) === 'COLLATE' &&
      ['word', 'identifier'].includes(tokens[last + 1]?.kind);
    if (isPredicate || isAliasedItem || isCollatedColumn) {
      removed.add(start); removed.add(end);
    }
  }
  return JSON.stringify(tokens.flatMap((token, i) => removed.has(i) ? [] : [[token.kind, word(token) || token.value]]));
}
