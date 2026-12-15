import { z } from 'zod';
import { postgresIdentifier } from '../../shared/postgresSql';
import { sqlitePostgresCreatePreviewSchema, sqlitePostgresCreateType } from '../../shared/sqlitePostgresTableCreate';
import { mysqlPostgresProof, stageMysqlPostgresInput, verifyMysqlPostgresRows, type MysqlPostgresField } from '../mysqlPostgresTransferRows';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './relationPreflight';
import { readSqlitePostgresSnapshot, sqlitePostgresField, type PostgresSqliteImportSource } from './sqliteImportSnapshot';

const oids = { bigint: '20', 'double precision': '701', text: '25', bytea: '17' };
const kinds = { i: 'integer', r: 'real', t: 'text', b: 'binary' } as const;
const budget = () => ({ rows: 2, bytes: 16 * 1024 });

/** JSON 保留混合存储类别和 NUL 文本的转义形式，数值用文字保存原精度。 */
function jsonField(target: string): MysqlPostgresField {
  return {
    target, cast: 'pg_catalog.json', floating: false,
    actual: () => postgresIdentifier(target) + '::pg_catalog.text',
    convert(raw) {
      const type = kinds[raw[0] as keyof typeof kinds];
      if (!type) throw Error('SQLite 快照含有未知的存储类别');
      const value = raw.slice(1);
      return { input: JSON.stringify(type === 'binary' ? { type, base64: value } : { type, value }) };
    },
  };
}

/** 预览与写入共用同一份目标定义，COPY 只读取 Main 核验的临时快照。 */
export function sqlitePostgresTablePlan(raw: unknown, facts: { types: unknown; records: unknown }) {
  const draft = sqlitePostgresCreatePreviewSchema.parse(raw);
  const { schema, name, columns, primaryKey } = draft;
  const types = z.array(sqlitePostgresCreateType).length(columns.length).parse(facts.types);
  const records = z.number().int().min(0).max(100_000).parse(facts.records);
  if (draft.mode === 'structure' && records) throw Error('仅建表的预览不能包含来源记录');
  if (columns.some((column, index) => types[index] === 'json' && primaryKey.includes(column.name)))
    throw Error('混合存储或无固定类型的 JSON 字段不能作为 PostgreSQL 主键');
  const table = postgresIdentifier(schema) + '.' + postgresIdentifier(name);
  const names = columns.map(column => postgresIdentifier(column.name));
  const definitions = names.map((column, index) => column + ' ' + types[index]);
  if (primaryKey.length) definitions.push('PRIMARY KEY (' + primaryKey.map(postgresIdentifier).join(', ') + ')');
  const statements = [`CREATE TABLE ${table} (\n  ${definitions.join(',\n  ')}\n)`];
  const fields = columns.map(({ source, name }, index) => {
    const type = types[index];
    return type === 'json' ? jsonField(name) : sqlitePostgresField(source, name, oids[type]);
  });
  return {
    table, statements, statementTimeout: '120s' as const,
    success: draft.mode === 'structure' ? 'PostgreSQL 新表已确认创建' : 'PostgreSQL 新表及来源记录已核对并提交',
    preflight: (connection: PostgresConnection) => preflightPostgresNewRelation(connection, draft, name, columns.map(field => field.name), '表'),
    async loadRows(connection: PostgresConnection, source: PostgresSqliteImportSource | undefined, check: () => void) {
      if (!records) {
        if (source) throw Error('SQLite 来源快照与空表预览不同');
        await connection.query('SET CONSTRAINTS ALL IMMEDIATE', undefined, budget());
        const state = await connection.query(`SELECT NOT EXISTS (SELECT FROM ONLY ${table})`, undefined, budget());
        if (state.rows[0]?.c0 !== 't') throw Error('实际新表含有计划以外的记录');
        return draft.mode === 'data' ? 0 : undefined;
      }
      if (!source?.sqliteSnapshot || source.records !== records || source.header.length !== columns.length ||
          columns.some((field, index) => field.source !== source.header[index])) throw Error('SQLite 来源快照与原字段映射不同');
      const batches = readSqlitePostgresSnapshot(source, columns.map((_, index) => index), check);
      const { stage, values, wanted } = await stageMysqlPostgresInput(connection, 0, fields, batches, records, check);
      check();
      const result = await connection.query(`INSERT INTO ${table} (${names.join(', ')}) SELECT ${values} FROM ${stage}`, undefined, budget());
      if (result.postgresCommand !== 'INSERT' || result.affectedRows !== records) throw Error('实际插入行数与来源快照不同');
      await connection.query('SET CONSTRAINTS ALL IMMEDIATE', undefined, budget());
      check();
      await verifyMysqlPostgresRows(connection, `SELECT ${mysqlPostgresProof(fields)} FROM ONLY ${table}`, wanted, records);
      return records;
    },
    async verify(connection: PostgresConnection, schemaOid: string) {
      const definition = await connection.query(`
        SELECT a.attname::text, pg_catalog.format_type(a.atttypid, a.atttypmod),
          pg_catalog.array_position(p.conkey, a.attnum)::text
        FROM pg_catalog.pg_class c JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
        LEFT JOIN pg_catalog.pg_constraint p ON p.conrelid = c.oid AND p.contype = 'p'
        WHERE c.relnamespace = $1::oid AND c.relname::text = $2 AND c.relkind = 'r' AND c.relpersistence = 'p'
          AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum
      `, [schemaOid, name], { rows: columns.length + 1, bytes: 64 * 1024 }, undefined, 'extended');
      if (definition.truncated || definition.rows.length !== columns.length || columns.some((field, index) => {
        const row = definition.rows[index], order = primaryKey.indexOf(field.name);
        return row.c0 !== field.name || row.c1 !== types[index] || row.c2 !== (order < 0 ? null : String(order + 1));
      })) throw Error('PostgreSQL 实际字段定义或主键顺序与新表预览不同');
    },
  };
}
