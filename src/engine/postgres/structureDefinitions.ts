import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import { postgresIdentifier, postgresRelationName, scanPostgresEditorTokens } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';

export function postgresStructureTableName(table: string) {
  const { schema, name } = postgresRelationName(table);
  return postgresIdentifier(schema) + '.' + postgresIdentifier(name);
}

export function containsPostgresSequenceCall(expression: string) {
  const tokens = scanPostgresEditorTokens(expression, 16384, true);
  if (!tokens) throw Error('表达式超过新建传输的解析预算');
  return tokens.some((token, index) => (token.kind === 'word' || token.kind === 'identifier') &&
    /^(nextval|setval|currval|lastval)$/i.test(token.text) && tokens[index + 1]?.text === '(');
}

export function postgresStructurePairBindings(pairs: readonly PostgresStructureTablePair[]) {
  const bindings = new Map(pairs.map(pair => [postgresStructureTableName(pair.source), postgresStructureTableName(pair.target)]));
  if (bindings.size !== pairs.length || new Set(bindings.values()).size !== pairs.length) throw Error('结构同步含重复表配对');
  return bindings;
}

export function postgresForeignReferenceSql({ prefix, schema, name, tail }: { prefix: string; schema: string; name: string; tail: string }) {
  return prefix + postgresIdentifier(schema) + '.' + postgresIdentifier(name) + tail;
}

// 目录别名与 pg_get_indexdef 的前缀保持一致，调用方只重放访问方法、字段、表达式及谓词。
export const postgresIndexDefinitionPrefix = `pg_catalog.format('CREATE %sINDEX %I ON %s%I.%I ',
  CASE WHEN x.indisunique THEN 'UNIQUE ' ELSE '' END, i.relname,
  CASE WHEN t.relkind='p' THEN 'ONLY ' ELSE '' END, n.nspname, t.relname)`;

// 与 pg_get_constraintdef 的前缀一致，用目录字段定位外键实际引用目标。
export const postgresForeignDefinitionPrefix = `'FOREIGN KEY (' || (SELECT pg_catalog.string_agg(pg_catalog.quote_ident(a.attname), ', ' ORDER BY k.pos)
  FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY AS k(attnum, pos)
  JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) || ') REFERENCES '`;

/** 从目录定义去掉原表限定名，同时保留约束原文、索引后缀和外键的准确引用位置。 */
export async function readPostgresStructureDefinitions(connection: PostgresConnection, oid: string, output: PostgresStructureResult) {
  const definitions = await connection.query(`
    SELECT 'i', i.relname, ${postgresIndexDefinitionPrefix},
      pg_catalog.obj_description(i.oid, 'pg_class'), NULL::text, NULL::text
    FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
    JOIN pg_catalog.pg_class t ON t.oid = x.indrelid JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE x.indrelid = $1::oid
    UNION ALL
    SELECT 'c', c.conname, CASE WHEN c.contype = 'f' THEN ${postgresForeignDefinitionPrefix} END,
      pg_catalog.obj_description(c.oid, 'pg_constraint'), CASE WHEN c.contype = 'f' THEN pg_catalog.format('%I.%I', rn.nspname, r.relname) END,
      CASE WHEN c.contype = 'f' THEN pg_catalog.jsonb_build_array(c.conpfeqop::text, c.conppeqop::text, c.conffeqop::text,
        (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.format_type(a.atttypid, a.atttypmod),
          cns.nspname, cl.collname) ORDER BY k.pos)
          FROM pg_catalog.unnest(c.confkey) WITH ORDINALITY AS k(num, pos)
          JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num
          LEFT JOIN pg_catalog.pg_collation cl ON cl.oid = a.attcollation
          LEFT JOIN pg_catalog.pg_namespace cns ON cns.oid = cl.collnamespace))::text END
    FROM pg_catalog.pg_constraint c
    LEFT JOIN pg_catalog.pg_class r ON r.oid = c.confrelid
    LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid = r.relnamespace
    WHERE c.conrelid = $1::oid
  `, [oid], { rows: 4001, bytes: 4 * 1024 * 1024 });
  if (definitions.truncated || definitions.rows.some(row => row.c3 !== null && typeof row.c3 !== 'string'))
    throw Error('PostgreSQL 索引和约束目录不完整或超过预算');
  const catalogue = new Map(definitions.rows.map(row => [String(row.c0) + String(row.c1), {
    prefix: row.c2, comment: typeof row.c3 === 'string' ? row.c3 : null, relation: row.c4, foreignTypes: row.c5,
  }]));
  const indexes = output.indexes.map(index => {
    const detail = catalogue.get('i' + index.name);
    if (typeof detail?.prefix !== 'string' || !index.definition.startsWith(detail.prefix)) throw Error('无法完整重建索引 ' + index.name);
    return { name: index.name, unique: index.unique, constraint: index.constraint, definition: index.definition.slice(detail.prefix.length),
      comment: detail.comment };
  });
  const constraints = output.constraints.filter(item => item.kind !== 'n').map(item => {
    const detail = catalogue.get('c' + item.name);
    if (!detail) throw Error('无法完整重建约束 ' + item.name);
    const prefix = typeof detail.prefix === 'string' && typeof detail.relation === 'string' ? detail.prefix + detail.relation : undefined;
    const split = prefix && item.definition.startsWith(prefix + '(') ? { prefix: String(detail.prefix), tail: item.definition.slice(prefix.length) } : undefined;
    const self = item.foreign?.schema === output.schema && item.foreign.table === output.name;
    if (self && !split) throw Error('无法重建自引用外键 ' + item.name);
    return { name: item.name, kind: item.kind, definition: item.definition, validated: item.validated, comment: detail.comment,
      foreignTypes: detail.foreignTypes, self: self ? split : undefined,
      reference: !self && split && item.foreign ? { ...split, schema: item.foreign.schema, name: item.foreign.table } : undefined };
  });
  return { indexes, constraints };
}
