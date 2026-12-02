import { loadModule, parseSync, scanSync, type ColumnRef, type RangeVar } from 'libpg-query';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';

const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
const parseLimit = 1024 * 1024;
let loading: Promise<void> | undefined;

async function parseView(definition: string) {
  if (Buffer.byteLength(definition) > parseLimit) throw Error('视图查询超过异名配对的解析预算');
  await (loading ??= loadModule().catch(reason => { loading = undefined; throw reason; }));
  const { stmts = [] } = parseSync(definition);
  const statement = stmts[0]?.stmt;
  if (stmts.length !== 1 || !statement || !('SelectStmt' in statement)) throw Error('异名配对需要单条视图查询');
  return statement;
}

/** 清除原始字节位置，保留常量、类型和查询结构，回读时允许服务器调整缩进和引号。 */
export async function postgresViewQueryShape(definition: string) {
  return JSON.stringify(await parseView(definition), (key, value) => key === 'location' ? undefined : value);
}

/** 源目录查询由 PostgreSQL 反解为 SQL。只在语法树确认的关系名和限定字段处替换字节区间。 */
export async function remapPostgresViewRelations(definition: string, mapping: ReadonlyMap<string, string>) {
  const statement = await parseView(definition);
  const { tokens } = scanSync(definition);
  const offsets = new Map(tokens.map((token, index) => [token.start, index]));
  const ranges: RangeVar[] = [], columns: ColumnRef[] = [];
  const aliases = new Set<string>(), implicit = new Map<string, Set<string>>();
  const nodes: object[] = [statement];
  while (nodes.length) {
    const node = nodes.pop()!;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'aliasname' && typeof value === 'string') aliases.add(value);
      if (!value || typeof value !== 'object') continue;
      if (key === 'RangeVar') {
        const relation = value as RangeVar;
        ranges.push(relation);
        if (!relation.alias && relation.relname) {
          const names = implicit.get(relation.relname) ?? new Set<string>();
          names.add(relation.schemaname ? qualified(relation.schemaname, relation.relname) : relation.relname);
          implicit.set(relation.relname, names);
        }
      }
      if (key === 'ColumnRef') columns.push(value as ColumnRef);
      nodes.push(value);
    }
  }
  const edits: { start: number; end: number; text: string }[] = [];
  const rewrite = (start: number, parts: number, text: string) => {
    const first = offsets.get(start);
    if (first === undefined) throw Error('无法核对视图中限定名的字节位置');
    const last = first + (parts - 1) * 2;
    for (let i = first + 1; i < last; i += 2) if (tokens[i]?.text !== '.') throw Error('视图中的限定名与原生解析结果不一致');
    const token = tokens[last];
    if (!token) throw Error('视图中的限定名未完整解析');
    edits.push({ start, end: token.end, text });
    return { first, last };
  };
  const replaced = new Set<string>();
  for (const relation of ranges) {
    const { schemaname, relname, catalogname, location } = relation;
    if (!schemaname || !relname) continue;
    const from = qualified(schemaname, relname), to = mapping.get(from);
    if (!to) continue;
    const { first, last } = rewrite(location ?? -1, catalogname ? 3 : 2, to);
    replaced.add(from);
    if (!relation.alias && postgresRelationName(to).name !== relname) {
      // 补一个沿用原表短名的别名，保留二段字段、整行变量和原有显式别名的解析行为。
      const only = tokens[first - 1]?.text === '(' && tokens[first - 2]?.text.toUpperCase() === 'ONLY';
      const after = tokens[last + (only || tokens[last + 1]?.text === '*' ? 1 : 0)];
      if (!after || (only && after.text !== ')')) throw Error('无法核对视图中 ONLY 关系的边界');
      edits.push({ start: after.end, end: after.end, text: ' AS ' + quote(relname) });
    }
  }
  if (replaced.size !== mapping.size) throw Error('部分异名依赖不属于可配对的表或视图查询引用');
  for (const column of columns) {
    const fields = column.fields ?? [];
    if (fields.length !== 3 && fields.length !== 4) continue;
    const [schema, name] = fields.slice(-3, -1).map(field => 'String' in field ? field.String?.sval : undefined);
    if (!schema || !name) continue;
    const to = mapping.get(qualified(schema, name));
    if (!to) continue;
    const renamed = postgresRelationName(to).name !== name;
    // 缩为别名之前检查同名作用域，避免把原来的跨 schema 相关引用解析到局部对象。
    if (renamed && (aliases.has(name) || (implicit.get(name)?.size ?? 0) > 1))
      throw Error('异名配对后的视图字段限定名存在歧义：' + qualified(schema, name));
    rewrite(column.location ?? -1, fields.length - 1, renamed ? quote(name) : to);
  }
  const source = Buffer.from(definition), result: string[] = [];
  let previous = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (edit.start < previous) throw Error('视图关系改写的字节范围重叠');
    result.push(source.subarray(previous, edit.start).toString('utf8'), edit.text);
    previous = edit.end;
  }
  result.push(source.subarray(previous).toString('utf8'));
  return result.join('');
}
