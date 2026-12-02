import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName, scanPostgresEditorTokens } from '../../shared/postgresSql';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './createTable';
import { readPostgresForeignTarget } from './foreignKeyEdit';
import { readPostgresStructureFacts } from './relationStructure';
import { readPostgresOwnedSequences } from './tableBackup';
import { advancePostgresCopySequence } from './tableCopy';

const budget = () => ({ rows: 2001, bytes: 2 * 1024 * 1024 });
const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
const byName = (a: { name: string }, b: { name: string }) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

function containsSequenceCall(expression: string) {
  const tokens = scanPostgresEditorTokens(expression, 16384, true);
  if (!tokens) throw Error('默认表达式超过新建传输的解析预算');
  return tokens.some((token, index) => (token.kind === 'word' || token.kind === 'identifier') &&
    /^(nextval|setval|currval|lastval)$/i.test(token.text) && tokens[index + 1]?.text === '(');
}

/** 只重建已经完整辨认的普通堆表。带用户对象依赖的表达式不能在目标实例重新解释。 */
async function readPortableStructure(connection: PostgresConnection, table: string, oid: string) {
  const sequences = await readPostgresOwnedSequences(connection, oid);
  const guard = await connection.query(`
    WITH objects(classid, objid, parent, parent_index) AS (
      SELECT 'pg_catalog.pg_class'::regclass::oid, $1::oid, 0::oid, 0::oid
      UNION ALL SELECT 'pg_catalog.pg_attrdef'::regclass::oid, oid, 0, 0 FROM pg_catalog.pg_attrdef WHERE adrelid = $1::oid
      UNION ALL SELECT 'pg_catalog.pg_constraint'::regclass::oid, oid, confrelid, conindid FROM pg_catalog.pg_constraint WHERE conrelid = $1::oid
      UNION ALL SELECT 'pg_catalog.pg_class'::regclass::oid, indexrelid, 0, 0 FROM pg_catalog.pg_index WHERE indrelid = $1::oid
    )
    SELECT n.oid::text, NOT EXISTS (
      SELECT FROM pg_catalog.pg_depend d JOIN objects o ON d.classid = o.classid AND d.objid = o.objid
      WHERE d.refobjid >= 16384
        AND NOT (d.refclassid = 'pg_catalog.pg_class'::regclass
          AND (d.refobjid IN (o.parent, o.parent_index) OR d.refobjid = ANY($2::oid[])))
        AND NOT EXISTS (SELECT FROM objects local WHERE local.classid = d.refclassid AND local.objid = d.refobjid)
        AND NOT (d.refclassid = 'pg_catalog.pg_namespace'::regclass AND d.refobjid = n.oid)
    )
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_am am ON am.oid = c.relam
    WHERE c.oid = $1::oid AND c.relkind = 'r' AND c.relpersistence = 'p' AND am.amname = 'heap'
      AND NOT c.relispartition AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity AND NOT c.relhasrules
      AND c.relreplident = 'd' AND c.reloptions IS NULL AND c.reltablespace = 0
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits h WHERE c.oid IN (h.inhrelid, h.inhparent))
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_statistic_ext s WHERE s.stxrelid = c.oid)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
        WHERE x.indrelid = c.oid AND (i.reltablespace <> 0 OR x.indisclustered))
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
          AND (t.oid >= 16384 OR a.attstorage <> t.typstorage OR a.attoptions IS NOT NULL OR a.attstattarget >= 0
            OR COALESCE(pg_catalog.to_jsonb(a)->>'attcompression', '') <> ''))
  `, [oid, [...sequences.values()].map(sequence => sequence.oid)], budget());
  const schemaOid = guard.rows[0]?.c0;
  if (guard.truncated || typeof schemaOid !== 'string') throw Error('新建传输需要普通堆表，且不含自定义存储、统计或复制标识设置');
  if (guard.rows[0]?.c1 !== 't') throw Error('来源定义依赖自定义类型、排序规则、函数或其他数据库对象');
  const { output, oid: relationOid } = await readPostgresStructureFacts(connection, table);
  if (oid !== relationOid || output.policies?.length || output.triggers?.some(trigger => !trigger.internal) ||
      output.indexes.some(index => !index.ready || !index.valid) ||
      output.constraints.some(item => item.inherited || (item.kind === 'n' && (!item.validated || item.definition.endsWith('NO INHERIT')))))
    throw Error('新建传输遇到策略、用户触发器、未就绪索引或特殊非空约束');

  const definitions = await connection.query(`
    SELECT 'i', i.relname, pg_catalog.format('CREATE %sINDEX %I ON %I.%I ',
      CASE WHEN x.indisunique THEN 'UNIQUE ' ELSE '' END, i.relname, n.nspname, t.relname),
      pg_catalog.obj_description(i.oid, 'pg_class'), NULL::text, NULL::text
    FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
    JOIN pg_catalog.pg_class t ON t.oid = x.indrelid JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE x.indrelid = $1::oid
    UNION ALL
    SELECT 'c', c.conname, CASE WHEN c.contype = 'f' AND c.confrelid = $1::oid THEN
      'FOREIGN KEY (' || (SELECT pg_catalog.string_agg(pg_catalog.quote_ident(a.attname), ', ' ORDER BY k.pos)
        FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY AS k(attnum, pos)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) ||
        ') REFERENCES ' END,
      pg_catalog.obj_description(c.oid, 'pg_constraint'), pg_catalog.format('%I.%I', n.nspname, t.relname),
      CASE WHEN c.contype = 'f' THEN pg_catalog.jsonb_build_array(c.conpfeqop::text, c.conppeqop::text, c.conffeqop::text,
        (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.format_type(a.atttypid, a.atttypmod),
          cns.nspname, cl.collname) ORDER BY k.pos)
          FROM pg_catalog.unnest(c.confkey) WITH ORDINALITY AS k(num, pos)
          JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num
          LEFT JOIN pg_catalog.pg_collation cl ON cl.oid = a.attcollation
          LEFT JOIN pg_catalog.pg_namespace cns ON cns.oid = cl.collnamespace))::text END
    FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE c.conrelid = $1::oid
  `, [oid], { rows: 4001, bytes: 4 * 1024 * 1024 });
  if (definitions.truncated) throw Error('新建传输的索引和约束目录超过预算');
  const catalogue = new Map(definitions.rows.map(row => [String(row.c0) + String(row.c1), {
    prefix: row.c2, comment: row.c3, relation: row.c4, foreignTypes: row.c5,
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
    if (prefix && !item.definition.startsWith(prefix + '(')) throw Error('无法重建自引用外键 ' + item.name);
    return { name: item.name, kind: item.kind, definition: item.definition, validated: item.validated, comment: detail.comment,
      foreignTypes: detail.foreignTypes,
      self: prefix ? { prefix: String(detail.prefix), tail: item.definition.slice(prefix.length) } : undefined };
  });
  const columns = output.columns.map(column => {
    const sequence = sequences.get(column.name);
    if (sequence && (sequence.identity ? !column.identity || sequence.type !== column.type : column.defaultExpression !== sequence.defaultExpression) ||
        !sequence && (column.identity || (column.defaultExpression && containsSequenceCall(column.defaultExpression))))
      throw Error('无法重建字段的独立序列 ' + column.name);
    const { position: _position, ...shape } = column;
    return { ...shape, defaultExpression: sequence && !sequence.identity ? null : column.defaultExpression };
  });
  return { output, schemaOid, columns, sequences, indexes, constraints };
}

async function databaseCollation(connection: PostgresConnection) {
  const result = await connection.query(`
    SELECT pg_catalog.jsonb_build_array(d.datcollate, d.datctype, ctx->>'datlocprovider',
      COALESCE(ctx->>'datlocale', ctx->>'daticulocale'), ctx->>'daticurules', ctx->>'datcollversion')::text
    FROM pg_catalog.pg_database d CROSS JOIN LATERAL (SELECT pg_catalog.to_jsonb(d) AS ctx) info
    WHERE d.datname = pg_catalog.current_database()
  `, undefined, budget());
  if (result.truncated || typeof result.rows[0]?.c0 !== 'string') throw Error('无法核对数据库默认排序规则');
  return result.rows[0].c0;
}

function copiedObjectName(original: string, target: string, name: string) {
  // 同名目标沿用目录名称。异名复制使用目标限定名生成独立的索引和序列名。
  return original === target ? name : 'tabrelio_' + createHash('sha256').update(target + '\0' + name).digest('hex').slice(0, 24);
}

const commentSql = (kind: string, object: string, value: unknown) =>
  typeof value === 'string' ? ['COMMENT ON ' + kind + ' ' + object + ' IS ' + postgresDdlLiteral(value)] : [];

function constraintsSignature(constraints: Awaited<ReturnType<typeof readPortableStructure>>['constraints']) {
  return constraints.map(({ self, definition, ...item }) => ({ ...item, definition: self ? self.prefix + self.tail : definition })).sort(byName);
}

/** 建表计划按目标限定名重放。新增数据后再安装原约束，保留未验证约束和自引用键的语义。 */
export async function preparePostgresTransferCreate(source: PostgresConnection, target: PostgresConnection,
  sourceTable: string, sourceOid: string, targetTable: string, withData: boolean, check: () => void) {
  const left = await readPortableStructure(source, sourceTable, sourceOid);
  check();
  const name = postgresRelationName(targetTable);
  const sourceCollation = left.columns.some(column => column.collation === 'pg_catalog."default"') ? await databaseCollation(source) : undefined;
  if (sourceCollation && sourceCollation !== await databaseCollation(target)) throw Error('两端数据库的默认排序规则不一致');
  if (withData && [...left.sequences.values()].some(sequence => sequence.cycle)) throw Error('循环序列仅支持新建结构');

  const copySequences = new Map([...left.sequences].map(([column, sequence]) => {
    const relationName = copiedObjectName(left.output.name, name.name, sequence.relationName);
    return [column, { ...sequence, relationName, name: qualified(name.schema, relationName) }] as const;
  }));
  const indexNames = new Map(left.indexes.map(index => [index.name, copiedObjectName(left.output.name, name.name, index.name)]));
  const constraintNames = new Map(left.indexes.flatMap(index => index.constraint ? [[index.constraint, indexNames.get(index.name)!] as const] : []));
  const indexes = left.indexes.map(index => ({ ...index, name: indexNames.get(index.name)!,
    constraint: index.constraint ? constraintNames.get(index.constraint)! : null }));
  const constraints = left.constraints.map(item => ({ ...item, name: constraintNames.get(item.name) ?? item.name }));
  const children = [...indexes.map(index => index.name), ...[...copySequences.values()].map(sequence => sequence.relationName)];
  if (new Set([name.name, ...children]).size !== children.length + 1 || new Set(constraints.map(item => item.name)).size !== constraints.length)
    throw Error('目标表、索引、约束或序列的名称冲突');
  const schemaOid = await preflightPostgresNewRelation(target, { schema: name.schema, database: target.database },
    name.name, [...left.columns.map(column => column.name), ...constraints.map(item => item.name)], '表', children);
  check();
  const parents = new Map<string, NonNullable<Awaited<ReturnType<typeof readPostgresForeignTarget>>>>();
  const foreignKeys = new Map<string, { oid: string; indexes: string[] }>();
  // 外部引用沿用原限定名，在目标库核对当前身份和可引用唯一键。自引用在建表时重绑。
  for (const constraint of left.output.constraints) {
    const foreign = constraint.foreign;
    if (!foreign || (foreign.schema === left.output.schema && foreign.table === left.output.name)) continue;
    const key = qualified(foreign.schema, foreign.table);
    const parent = parents.get(key) ?? await readPostgresForeignTarget(target, { schema: foreign.schema, name: foreign.table });
    if (!parent || parent.keys.length > 128) throw Error('目标数据库缺少可引用的外键父表 ' + key);
    parents.set(key, parent);
    const fields = new Set(foreign.pairs.map(pair => pair.remote));
    const indexes = parent.keys.filter(index => index.columns.length === fields.size && index.columns.every(column => fields.has(column.name)));
    if (!indexes.length) throw Error('目标外键父表缺少匹配的唯一键 ' + key);
    foreignKeys.set(constraint.name, { oid: parent.oid, indexes: indexes.map(index => index.oid) });
    check();
  }
  const beforeData: string[] = [];
  const afterData: string[] = [];
  const columnSql = left.columns.map(column => {
    const identifier = quote(column.name), sequence = copySequences.get(column.name);
    const declaration = [identifier, column.type];
    if (column.collation && column.collation !== 'pg_catalog."default"') declaration.push('COLLATE ' + column.collation);
    if (sequence?.identity) {
      declaration.push(`GENERATED ${column.identity === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY (SEQUENCE NAME ${sequence.name} ${sequence.options})`);
    } else if (sequence) {
      beforeData.push(`CREATE SEQUENCE ${sequence.name} AS ${sequence.type} ${sequence.options}`);
      declaration.push('DEFAULT pg_catalog.nextval(' + postgresDdlLiteral(sequence.name) + '::pg_catalog.regclass)');
      afterData.push(`ALTER SEQUENCE ${sequence.name} OWNED BY ${targetTable}.${identifier}`);
    } else if (column.generation) {
      declaration.push(`GENERATED ALWAYS AS (${column.generationExpression}) ${column.generation === 's' ? 'STORED' : 'VIRTUAL'}`);
    } else if (column.defaultExpression !== null) declaration.push('DEFAULT (' + column.defaultExpression + ')');
    if (!column.nullable) declaration.push('NOT NULL');
    afterData.push(...commentSql('COLUMN', targetTable + '.' + identifier, column.comment));
    return declaration.join(' ');
  });
  beforeData.push(`CREATE TABLE ${targetTable} (\n  ${columnSql.join(',\n  ')}\n) USING heap`);
  afterData.push(...commentSql('TABLE', targetTable, left.output.comment));
  const addConstraint = (item: typeof constraints[number]) => {
    const identifier = quote(item.name);
    const definition = item.self ? item.self.prefix + targetTable + item.self.tail : item.definition;
    return [`ALTER TABLE ONLY ${targetTable} ADD CONSTRAINT ${identifier} ${definition}`,
      ...commentSql('CONSTRAINT', identifier + ' ON ' + targetTable, item.comment)];
  };
  afterData.push(...constraints.filter(item => item.kind !== 'f').flatMap(addConstraint));
  for (const index of indexes) {
    if (!index.constraint) afterData.push(`CREATE ${index.unique ? 'UNIQUE ' : ''}INDEX ${quote(index.name)} ON ${targetTable} ${index.definition}`);
    afterData.push(...commentSql('INDEX', qualified(name.schema, index.name), index.comment));
  }
  afterData.push(...constraints.filter(item => item.kind === 'f').flatMap(addConstraint));

  const advance = withData ? [...copySequences.keys()].map(column => advancePostgresCopySequence(targetTable, column)) : [];
  const sequenceSignature = (sequences: typeof copySequences) => [...sequences].map(([column, seq]) =>
    [column, seq.relationName, seq.type, seq.identity, seq.options]);
  const fingerprint = (facts: Pick<PostgresStructureResult, 'comment'>, columns: typeof left.columns,
    sequences: typeof copySequences, constraints: typeof left.constraints, indexes: typeof left.indexes) =>
    JSON.stringify([facts.comment, columns, sequenceSignature(sequences), constraintsSignature(constraints), [...indexes].sort(byName)]);
  const expected = fingerprint(left.output, left.columns, copySequences, constraints, indexes);
  return { beforeData, afterData, advance, stamp: createHash('sha256').update(JSON.stringify([schemaOid, sourceCollation,
    [...left.sequences.values()].map(sequence => sequence.oid), [...parents.values()].map(parent => parent.stamp),
    beforeData, afterData, expected])).digest('hex'),
  async verify() {
    const { oid, foreignIds } = await readPostgresStructureFacts(target, targetTable);
    const actual = await readPortableStructure(target, targetTable, oid);
    if (actual.schemaOid !== schemaOid || fingerprint(actual.output, actual.columns, actual.sequences, actual.constraints, actual.indexes) !== expected)
      throw Error('新建目标表结构回读与来源不同，整批未提交');
    for (const [name, parent] of foreignKeys) {
      const bound = foreignIds.get(name);
      if (!bound || bound.reference !== parent.oid || !parent.indexes.includes(bound.index))
        throw Error('目标外键父表身份或唯一键已变化，整批未提交');
    }
    if (sourceCollation && sourceCollation !== await databaseCollation(target)) throw Error('目标默认排序规则已变化');
  } };
}
