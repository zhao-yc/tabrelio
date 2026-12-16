import { createHash } from 'node:crypto';
import type { CrossEngineStructureKey, CrossEngineStructureKeyDifference } from '../shared/crossEngineStructureCompare';
import { postgresNewIdentifier } from '../shared/postgresCreateTable';
import type { PostgresConnection } from './postgres/connection';

type Key = CrossEngineStructureKey & { kind: CrossEngineStructureKeyDifference['kind'] };
const catalogueBudget = { rows: 4000, bytes: 1024 * 1024 };

/** 只迁移使用字段自身排序规则及默认操作符类别的原生键。 */
export async function readPostgresStandardStructureKeys(connection: PostgresConnection, oid: string): Promise<Set<string>> {
  const { rows, truncated } = await connection.query(`SELECT idx.relname::text AS name FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
    WHERE i.indrelid=$1::oid AND i.indisunique AND i.indpred IS NULL AND i.indexprs IS NULL
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.generate_series(0,i.indnkeyatts::int-1) AS k(pos)
        LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=i.indkey[k.pos]
        LEFT JOIN pg_catalog.pg_opclass op ON op.oid=i.indclass[k.pos]
        WHERE a.attnum IS NULL OR op.opcdefault IS DISTINCT FROM true OR i.indcollation[k.pos] IS DISTINCT FROM a.attcollation)
    ORDER BY idx.relname`, [oid], catalogueBudget);
  if (truncated || rows.some(row => typeof row.c0 !== 'string')) throw Error('无法完整确认 PostgreSQL 键列定义');
  return new Set(rows.map(row => String(row.c0)));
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
