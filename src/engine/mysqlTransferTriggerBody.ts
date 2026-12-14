import { createHash } from 'node:crypto';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { mysqlDataTransferTableKey, type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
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
export type TriggerWritePrivilege = 'INSERT' | 'UPDATE' | 'DELETE';
export interface TriggerReference { source: MysqlDataTransferTableReference; privileges: TriggerWritePrivilege[]; }
export interface TriggerBodyCompilation { sql: string; table?: MysqlDataTransferTableReference; }

/** 按服务器原 SQL 模式解析触发器，只有已定位的业务表引用会被改名。函数、字面量和 OLD/NEW 不参与改写。 */
export function relocateMysqlTriggerBody(body: string, context: TableDefinitionContext, database: string,
  resolve: (source: MysqlDataTransferTableReference) => MysqlDataTransferTableReference = source => source, compile = false,
  settings?: { collations: ReadonlyMap<string, string>; rowCharsets?: ReadonlyMap<string, string | null> }) {
  const tokens = tableDefinitionTokens(body, context);
  if (!tokens.length || tokens.some(token => token.kind === 'executable' || symbol(token, '@') || symbol(token, '?'))) throw invalid();
  const edits: { start: number; end: number; replacement: string }[] = [], references = new Map<string, TriggerReference>();
  const collationNames = new Set<string>();
  const fragments: { start: number; end: number; table?: MysqlDataTransferTableReference }[] = [];
  let cursor = 0;
  let setsNew = false;
  const word = (expected: string) => keyword(tokens[cursor]) === expected;
  const punctuation = (expected: string) => symbol(tokens[cursor], expected);
  const expectWord = (expected: string) => { if (!word(expected)) throw invalid(); cursor++; };
  const expectSymbol = (expected: string) => { if (!punctuation(expected)) throw invalid(); cursor++; };
  const name = () => { const token = tokens[cursor++]; if (!identifier(token)) throw invalid(); return token; };
  const fragment = (start: number, table?: MysqlDataTransferTableReference) => {
    if (compile) fragments.push({ start: tokens[start].start, end: tokens[cursor - 1].end, table });
  };

  function table(privileges: TriggerWritePrivilege[]) {
    const first = name();
    const scoped = punctuation('.');
    if (scoped) cursor++;
    const object = scoped ? name() : first;
    const source = { database: scoped ? first.value : database, table: object.value };
    const key = mysqlDataTransferTableKey(source), before = references.get(key);
    references.set(key, { source, privileges: [...new Set([...(before?.privileges ?? []), ...privileges])].sort() });
    const target = resolve(source);
    edits.push({ start: first.start, end: object.end, replacement: qualified(target.database, target.table) });
    return target;
  }

  function expression(stops: readonly string[], terminators = [';'], prepare = false) {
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
      if (key === 'COLLATE') {
        if (!identifier(next)) throw invalid();
        collationNames.add(next.value);
        if (settings) {
          const replacement = settings.collations.get(next.value);
          if (!replacement || !/^[A-Za-z0-9_]{1,255}$/.test(replacement)) throw Error('触发器正文缺少已核对的排序规则');
          if (replacement !== next.value) edits.push({ start: next.start, end: next.end, replacement });
        }
      }
    }
    if (cursor === start || depth || cases) throw invalid();
    if (prepare) fragment(start);
  }

  function assignments(row: boolean, stops: readonly string[], prepare = row) {
    do {
      if (row) { expectWord('NEW'); expectSymbol('.'); }
      name(); expectSymbol('=');
      expression(stops, [',', ';'], prepare);
      if (!punctuation(',')) break;
      cursor++;
    } while (true);
  }

  function statement(depth: number) {
    if (depth > 32) throw invalid();
    const start = cursor;
    if (word('BEGIN')) {
      cursor++;
      statements(['END'], depth);
      expectWord('END');
    } else if (word('IF')) {
      do {
        cursor++;
        expression(['THEN'], [';'], true);
        expectWord('THEN');
        statements(['ELSEIF', 'ELSE', 'END'], depth);
      } while (word('ELSEIF'));
      if (word('ELSE')) { cursor++; statements(['END'], depth); }
      expectWord('END'); expectWord('IF');
    } else if (word('SET')) {
      cursor++; assignments(true, []); setsNew = true;
    } else if (word('INSERT') || word('REPLACE')) {
      const replace = word('REPLACE');
      cursor++; expectWord('INTO'); const target = table(replace ? ['INSERT', 'DELETE'] : ['INSERT']);
      if (word('SET')) { cursor++; assignments(false, []); }
      else {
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
      }
      fragment(start, target);
    } else if (word('UPDATE') || word('DELETE')) {
      const update = word('UPDATE');
      cursor++;
      if (!update) expectWord('FROM');
      const target = table([update ? 'UPDATE' : 'DELETE']);
      if (update) { expectWord('SET'); assignments(false, ['WHERE']); }
      expectWord('WHERE'); expression([]);
      fragment(start, target);
    } else if (word('SIGNAL')) {
      cursor++; expectWord('SQLSTATE');
      if (word('VALUE')) cursor++;
      if (tokens[cursor++]?.kind !== 'string') throw invalid();
      if (word('SET')) { cursor++; assignments(false, [], true); }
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
  const compilations: TriggerBodyCompilation[] = [];
  if (compile) {
    // 预编译不执行。用占位符模拟行字段，仅把已定位的真实表重定位，保留字面量。
    const rowEdits = tokens.flatMap((token, i) => {
      const column = tokens[i + 2];
      if (!['OLD', 'NEW'].includes(keyword(token)) || !symbol(tokens[i + 1], '.') ||
          !identifier(column) || edits.some(edit => token.start >= edit.start && token.start < edit.end)) return [];
      const charset = settings?.rowCharsets?.get(column.value.toLowerCase());
      if (settings?.rowCharsets && charset === undefined) throw Error('触发器引用了无法核对的行字段「' + column.value + '」');
      if (charset && !/^[A-Za-z0-9_]{1,64}$/.test(charset)) throw invalid();
      // 非连接字符集的文本列需要显式转型，否则占位符采用会话字符集，无法真实预编译 COLLATE。
      const replacement = charset && charset !== 'utf8mb4' ? 'CONVERT(? USING ' + charset + ')' : '?';
      return [{ start: token.start, end: column.end, replacement }];
    });
    const replacements = [...edits, ...rowEdits].sort((a, b) => b.start - a.start);
    for (const { start, end, table } of fragments) {
      const sql = replacements.filter(edit => edit.start >= start && edit.end <= end).reduce((value, edit) =>
        value.slice(0, edit.start - start) + edit.replacement + value.slice(edit.end - start), body.slice(start, end));
      compilations.push(table ? { sql, table } : { sql: 'SELECT ' + sql });
    }
  }
  return { body: rewritten, references: [...references.values()], signature, compilations, collationNames: [...collationNames], setsNew };
}
