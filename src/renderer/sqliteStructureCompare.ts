import { parseSqliteIndexDesign, sqliteIndexExpressionKey,
  type SqliteIndexesAction, type SqliteIndexesDesign, type SqliteIndexesInspectOutput } from '../shared/sqliteIndexes';

type Index = SqliteIndexesInspectOutput['indexes'][number];
type Catalogue = SqliteIndexesInspectOutput;
export interface SqliteIndexDifference {
  name: string;
  source?: Index;
  target?: Index;
  actions: SqliteIndexesAction[];
  requiredColumns?: string[];
}
const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

/** 使用原生键目录恢复实际生效的排序规则，避免目标字段默认规则改变索引语义。 */
function design(index: Index, catalogue: Catalogue): SqliteIndexesDesign | undefined {
  const parsed = index.sql && parseSqliteIndexDesign(index.sql, catalogue.columns);
  const keys = index.keys.filter(key => key.key).sort((left, right) => left.seqno - right.seqno);
  if (!parsed || parsed.keys.length !== keys.length || fold(parsed.name) !== fold(index.name) ||
    parsed.unique !== index.unique || (parsed.where !== undefined) !== index.partial) return;
  const actual = parsed.keys.map((item, position) => {
    const key = keys[position];
    if (!key.collation || key.desc !== (item.order === 'desc')) return;
    if (key.cid >= 0 && key.name) return { kind: 'column' as const, name: key.name, order: item.order, collation: key.collation };
    if (key.cid === -2 && item.kind === 'expression') return { ...item, collation: key.collation };
  });
  if (actual.every(key => key !== undefined)) return { ...parsed, keys: actual };
}

function definitionKey(value: SqliteIndexesDesign) {
  return [value.unique, value.keys.map(key => [key.kind, key.kind === 'column' ? fold(key.name) : sqliteIndexExpressionKey(key.expression),
    key.order, key.collation && fold(key.collation)]), value.where === undefined ? undefined : sqliteIndexExpressionKey(value.where)];
}

/** 仅显式索引可以同步，主键和 UNIQUE 自动索引留在表结构对照中。 */
export function compareSqliteIndexes(source: Catalogue, target: Catalogue, addableColumns: readonly string[] = []): SqliteIndexDifference[] {
  const explicit = (value: Catalogue) => new Map(value.indexes.filter(index => index.origin === 'c').map(index => [fold(index.name), index]));
  const left = explicit(source), right = explicit(target);
  const targetColumns = new Map(target.columns.map(column => [fold(column.name), column.name]));
  const addable = new Map(addableColumns.map(name => [fold(name), name]));
  const collations = new Map(target.collations.map(name => [fold(name), name]));
  const differences: SqliteIndexDifference[] = [];
  for (const name of new Set([...left.keys(), ...right.keys()])) {
    const donor = left.get(name), current = right.get(name);
    const intended = donor && design(donor, source), existing = current && design(current, target);
    if (intended && existing && JSON.stringify(definitionKey(intended)) === JSON.stringify(definitionKey(existing))) continue;
    if (donor && current && !intended && !existing && donor.sql === current.sql && JSON.stringify(donor.keys) === JSON.stringify(current.keys)) continue;
    const actions: SqliteIndexesAction[] = [];
    let requiredColumns: string[] | undefined;
    if (!target.readOnly) {
      if (current) actions.push({ kind: 'drop', name: current.name });
      if (donor) {
        const keys = intended?.keys.map(key => {
          const collation = key.collation && collations.get(fold(key.collation));
          if (!collation) return;
          if (key.kind === 'expression') return { ...key, collation };
          const column = targetColumns.get(fold(key.name)) ?? addable.get(fold(key.name));
          return column ? { ...key, name: column, collation } : undefined;
        });
        if (intended && keys && keys.every(key => key !== undefined)) {
          actions.push({ kind: 'create', design: { ...intended, keys } });
          const missing = keys.flatMap(key => key.kind === 'column' && !targetColumns.has(fold(key.name)) ? [key.name] : []);
          if (missing.length) requiredColumns = [...new Set(missing)];
        } else actions.length = 0;
      }
    }
    differences.push({ name: donor?.name ?? current!.name, source: donor, target: current, actions, ...(requiredColumns ? { requiredColumns } : {}) });
  }
  return differences;
}
