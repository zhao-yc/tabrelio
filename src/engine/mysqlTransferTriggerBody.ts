import { createHash } from 'node:crypto';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { qualified } from './sql';
import { tableDefinitionTokens, type TableDefinitionToken as Token } from './tableColumnDefinition';

const keyword = (token: Token | undefined) => token?.kind === 'word' ? token.value.toUpperCase() : '';
const symbol = (token: Token | undefined, value: string) => token?.kind === 'symbol' && token.value === value;
const identifier = (token: Token | undefined): token is Token => token?.kind === 'identifier' || token?.kind === 'word';
const functions = new Set(['ABS', 'CAST', 'CEIL', 'CEILING', 'CHAR', 'CHAR_LENGTH', 'COALESCE', 'CONCAT', 'CONCAT_WS', 'CONVERT',
  'CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP', 'DATE', 'DATE_ADD', 'DATE_FORMAT', 'DATE_SUB', 'DECIMAL', 'FLOOR', 'GREATEST',
  'IF', 'IFNULL', 'JSON_ARRAY', 'JSON_EXTRACT', 'JSON_OBJECT', 'JSON_QUOTE', 'JSON_SET', 'JSON_UNQUOTE', 'LEAST', 'LEFT', 'LENGTH',
  'LOWER', 'LTRIM', 'NOW', 'NULLIF', 'OCTET_LENGTH', 'REPLACE', 'RIGHT', 'ROUND', 'RTRIM', 'SUBSTR', 'SUBSTRING', 'TIMESTAMP',
  'TRIM', 'UPPER', 'UTC_DATE', 'UTC_TIME', 'UTC_TIMESTAMP', 'UUID', 'YEAR']);
const hiddenReads = new Set(['SELECT', 'TABLE', 'WITH', 'INTO', 'OUTFILE', 'DUMPFILE', 'CALL', 'PROCEDURE', 'PREPARE', 'EXECUTE', 'JOIN']);
const invalid = () => Error('触发器含无法证明可迁移的语句、表达式或依赖');

/** 按服务器原 SQL 模式解析触发器，只有已定位的业务表引用会被改名。函数、字面量和 OLD/NEW 不参与改写。 */
export function relocateMysqlTriggerBody(body: string, context: TableDefinitionContext, source: string, target: string,
  names: ReadonlyMap<string, string>): { body: string; references: string[]; signature: string } {
  const tokens = tableDefinitionTokens(body, context);
  if (!tokens.length || tokens.some(token => token.kind === 'executable' || symbol(token, '@') || symbol(token, '?'))) throw invalid();
  const edits: { start: number; end: number; replacement: string }[] = [], references = new Set<string>();
  let cursor = 0;
  const word = (expected: string) => keyword(tokens[cursor]) === expected;
  const punctuation = (expected: string) => symbol(tokens[cursor], expected);
  const expectWord = (expected: string) => { if (!word(expected)) throw invalid(); cursor++; };
  const expectSymbol = (expected: string) => { if (!punctuation(expected)) throw invalid(); cursor++; };
  const name = () => { const token = tokens[cursor++]; if (!identifier(token)) throw invalid(); return token; };

  function table() {
    const first = name();
    let object = first;
    if (punctuation('.')) {
      if (first.value !== source) throw Error('触发器引用其它数据库「' + first.value + '」，请先处理库外依赖');
      cursor++;
      object = name();
    }
    if (!names.has(object.value)) throw Error('请将触发器引用的表「' + object.value + '」加入同一传输批次');
    references.add(object.value);
    edits.push({ start: first.start, end: object.end, replacement: qualified(target, names.get(object.value)!) });
  }

  function expression(stops: readonly string[], terminators = [';']) {
    const start = cursor;
    let depth = 0, cases = 0;
    for (; cursor < tokens.length; cursor++) {
      const token = tokens[cursor], next = tokens[cursor + 1], prior = tokens[cursor - 1];
      const key = keyword(token);
      if (!depth && !cases && (stops.includes(key) || terminators.some(value => symbol(token, value)))) break;
      if (hiddenReads.has(key) || symbol(token, ';')) throw invalid();
      if (key === 'CASE') cases++;
      if (key === 'END') {
        if (!cases) throw invalid();
        cases--;
      }
      if (symbol(token, '(')) { if (++depth > 64) throw invalid(); }
      else if (symbol(token, ')') && --depth < 0) throw invalid();
      if (symbol(token, '.') && (!['OLD', 'NEW'].includes(keyword(prior)) || !identifier(next))) throw invalid();
      if (identifier(token) && symbol(next, '(') && !['IN', 'NOT'].includes(key) && !functions.has(key)) throw invalid();
    }
    if (cursor === start || depth || cases) throw invalid();
  }

  function assignments(row: boolean, stops: readonly string[]) {
    do {
      if (row) { expectWord('NEW'); expectSymbol('.'); }
      name(); expectSymbol('=');
      expression(stops, [',', ';']);
      if (!punctuation(',')) break;
      cursor++;
    } while (true);
  }

  function statement(depth: number) {
    if (depth > 32) throw invalid();
    if (word('BEGIN')) {
      cursor++;
      statements(['END'], depth);
      expectWord('END');
    } else if (word('IF')) {
      do {
        cursor++;
        expression(['THEN']);
        expectWord('THEN');
        statements(['ELSEIF', 'ELSE', 'END'], depth);
      } while (word('ELSEIF'));
      if (word('ELSE')) { cursor++; statements(['END'], depth); }
      expectWord('END'); expectWord('IF');
    } else if (word('SET')) {
      cursor++; assignments(true, []);
    } else if (word('INSERT') || word('REPLACE')) {
      cursor++; expectWord('INTO'); table();
      if (word('SET')) { cursor++; assignments(false, []); return; }
      if (punctuation('(')) {
        do { cursor++; name(); } while (punctuation(','));
        expectSymbol(')');
      }
      if (word('VALUE')) cursor++; else expectWord('VALUES');
      do {
        expectSymbol('(');
        expression([], [')']);
        expectSymbol(')');
        if (!punctuation(',')) break;
        cursor++;
      } while (true);
    } else if (word('UPDATE') || word('DELETE')) {
      const update = word('UPDATE');
      cursor++;
      if (!update) expectWord('FROM');
      table();
      if (update) { expectWord('SET'); assignments(false, ['WHERE']); }
      expectWord('WHERE'); expression([]);
    } else if (word('SIGNAL')) {
      cursor++; expectWord('SQLSTATE');
      if (word('VALUE')) cursor++;
      if (tokens[cursor++]?.kind !== 'string') throw invalid();
      if (word('SET')) { cursor++; assignments(false, []); }
    } else throw invalid();
  }
  function statements(stops: readonly string[], depth: number) {
    do {
      statement(depth + 1);
      expectSymbol(';');
    } while (cursor < tokens.length && !stops.includes(keyword(tokens[cursor])));
  }
  statement(0);
  if (punctuation(';')) cursor++;
  if (cursor !== tokens.length) throw invalid();
  const rewritten = edits.reverse().reduce((sql, edit) => sql.slice(0, edit.start) + edit.replacement + sql.slice(edit.end), body);
  const normalized = tableDefinitionTokens(rewritten, context);
  if (symbol(normalized.at(-1), ';')) normalized.pop();
  const signature = createHash('sha256').update(JSON.stringify(normalized.map(token => [token.kind, token.value]))).digest('hex');
  return { body: rewritten, references: [...references], signature };
}
