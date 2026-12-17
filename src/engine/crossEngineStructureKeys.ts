import { createHash } from 'node:crypto';
import type { CrossEngineStructureKey, CrossEngineStructureKeyDifference } from '../shared/crossEngineStructureCompare';
import { postgresNewIdentifier } from '../shared/postgresCreateTable';
import { scanPostgresEditorTokens } from '../shared/postgresSql';
import type { PostgresStructureResult } from '../shared/postgresStructure';
import type { PostgresConnection } from './postgres/connection';
import type { PostgresColumnDropEffects } from './postgres/structureColumnDrop';

type Key = CrossEngineStructureKey & { kind: CrossEngineStructureKeyDifference['kind'] };
const catalogueBudget = { rows: 4000, bytes: 1024 * 1024 };

interface PostgresEnumKeys {
  indexes: ReadonlyMap<string, { oid: string; definition: PostgresStructureResult['indexes'][number]; columns: ReadonlySet<string> }>;
  constraints: ReadonlyMap<string, { oid: string; definition: PostgresStructureResult['constraints'][number] }>;
}

/** 部分索引参与原生枚举重绑。跨引擎键投影仍只采用无筛选的普通键。 */
export async function readPostgresCrossEngineIndexCatalogue(connection: PostgresConnection, oid: string) {
  const { rows, truncated } = await connection.query(`SELECT idx.relname::text AS name,
      NOT i.indisclustered AND NOT i.indisreplident AND idx.reltablespace=0 AND idx.reloptions IS NULL
        AND idx.relkind='i' AND NOT idx.relispartition AND pg_catalog.obj_description(idx.oid,'pg_class') IS NULL
        AND (i.indisunique OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d
          WHERE d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=idx.oid))
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conindid=i.indexrelid AND
          (c.contype='f' OR c.contype IN ('p','u') AND (NOT c.conislocal OR c.coninhcount<>0 OR c.conparentid<>0 OR
            pg_catalog.obj_description(c.oid,'pg_constraint') IS NOT NULL))) AS replaceable,
      pg_catalog.left(pg_catalog.pg_get_expr(i.indpred,i.indrelid,false),4097) AS predicate
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
    JOIN pg_catalog.pg_am am ON am.oid=idx.relam AND am.amname='btree'
    WHERE i.indrelid=$1::oid AND i.indexprs IS NULL
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.generate_series(0,i.indnkeyatts::int-1) AS k(pos)
        LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[k.pos]
        LEFT JOIN pg_catalog.pg_opclass op ON op.oid=i.indclass[k.pos]
        WHERE a.attnum IS NULL OR op.opcdefault IS DISTINCT FROM true OR i.indcollation[k.pos] IS DISTINCT FROM a.attcollation)
    ORDER BY idx.relname`, [oid], catalogueBudget);
  if (truncated || rows.some(row => typeof row.c0 !== 'string' || row.c1 !== 't' && row.c1 !== 'f' ||
      row.c2 !== null && typeof row.c2 !== 'string'))
    throw Error('无法完整确认 PostgreSQL 键列定义');
  return {
    standard: new Map(rows.flatMap(row => row.c2 === null ? [[String(row.c0), row.c1 === 't'] as const] : [])),
    partial: new Map(rows.flatMap(row => row.c1 === 't' && typeof row.c2 === 'string' ? [[String(row.c0), row.c2] as const] : [])),
  };
}

/** 空值判断不依赖枚举类型或成员顺序。读取原生谓词中的字段，用于列出只在筛选条件中引用枚举的索引。 */
function postgresNullPredicateColumns(expression: string, columns: ReadonlySet<string>) {
  if (expression.length > 4096) return;
  const tokens = scanPostgresEditorTokens(expression, 256, true) ?? [];
  if (!tokens.length) return;
  const used = new Set<string>();
  let offset = 0;
  const take = (kind: 'word' | 'punct', text: string) => {
    const token = tokens[offset];
    if (token?.kind !== kind || token.text.toUpperCase() !== text) return false;
    offset++;
    return true;
  };
  function term(): boolean {
    if (take('word', 'NOT')) return term();
    if (take('punct', '(')) return group() && take('punct', ')');
    const token = tokens[offset++];
    if ((token?.kind !== 'word' && token?.kind !== 'identifier') || token.open || !columns.has(token.text) || !take('word', 'IS')) return false;
    take('word', 'NOT');
    if (!take('word', 'NULL')) return false;
    used.add(token.text);
    return true;
  }
  function group(): boolean {
    if (!term()) return false;
    while (take('word', 'AND') || take('word', 'OR')) if (!term()) return false;
    return true;
  }
  return group() && offset === tokens.length ? used : undefined;
}

/** 原生类型变更可重建普通 B-tree 及其主键、唯一约束。保留完整定义用于提交前回读。 */
export function postgresEnumRebuildKeys(output: Pick<PostgresStructureResult, 'indexes' | 'constraints'> & { columns: readonly { name: string }[] },
  indexIds: ReadonlyMap<string, string>, keyIds: ReadonlyMap<string, string>,
  standard: ReadonlyMap<string, boolean>, partial: ReadonlyMap<string, string>): PostgresEnumKeys {
  const tableColumns = new Set(output.columns.map(column => column.name));
  const indexes = new Map(output.indexes.flatMap(definition => {
    const oid = indexIds.get(definition.name);
    if (!oid || definition.method !== 'btree' || !definition.valid || !definition.ready || !definition.parts?.length) return [];
    const parts = definition.parts.flatMap(part => part.column === null ? [] : [part.column]);
    if (parts.length !== definition.parts.length) return [];
    const predicate = partial.get(definition.name);
    const predicateColumns = predicate === undefined ? undefined : postgresNullPredicateColumns(predicate, tableColumns);
    if (!standard.get(definition.name) && !predicateColumns) return [];
    return [[definition.name, { oid, definition, columns: new Set([...parts, ...(predicateColumns ?? [])]) }] as const];
  }));
  const indexConstraints = new Set([...indexes.values()].map(({ definition }) => definition.constraint));
  const constraints = new Map(output.constraints.flatMap(definition => {
    const oid = keyIds.get(definition.name);
    return oid && (definition.kind === 'p' || definition.kind === 'u') && definition.validated && !definition.inherited &&
      indexConstraints.has(definition.name) ? [[definition.name, { oid, definition }] as const] : [];
  }));
  return { indexes, constraints };
}

/** 必须逐项证明依赖是本表可重建的键，不能以同名对象代替目录身份。 */
export function canRebindPostgresEnum(effects: PostgresColumnDropEffects, keys: PostgresEnumKeys): boolean {
  return !effects.blocked.length && !effects.sequences.length && effects.required.every(dependency =>
    dependency.category === 'index' ? keys.indexes.get(dependency.name)?.oid === dependency.oid :
      dependency.category === 'constraint' && keys.constraints.get(dependency.name)?.oid === dependency.oid);
}

/** PostgreSQL 主键按目标表命名，唯一键优先保留来源名。跨表名称冲突使用稳定的目标名。 */
export function postgresCrossEngineKeyNames(table: string, key: Pick<Key, 'name' | 'kind'>): string[] {
  const preferred = key.kind === 'primary' ? table + '_pkey' : key.name;
  const fallback = 'tabrelio_' + createHash('sha256').update(JSON.stringify([table, key.kind, key.name])).digest('hex').slice(0, 24);
  return postgresNewIdentifier.safeParse(preferred).success ? [preferred, fallback] : [fallback];
}

export async function readPostgresCrossEngineKeyNames(connection: PostgresConnection, schema: string, table: string,
  source: readonly Key[]): Promise<string[]> {
  const names = [...new Set(source.filter(key => key.portable).flatMap(key => postgresCrossEngineKeyNames(table, key)))];
  if (!names.length) return [];
  const { rows, truncated } = await connection.query(`SELECT c.relname::text AS name FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=$1 AND c.relname::text=ANY($2::text[]) ORDER BY c.relname`, [schema, names], catalogueBudget);
  if (truncated || rows.some(row => typeof row.c0 !== 'string')) throw Error('无法完整确认 PostgreSQL 键名所在的模式');
  return rows.map(row => String(row.c0));
}
