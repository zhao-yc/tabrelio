import { createHash, randomUUID } from 'node:crypto';
import type { FileImportConflictCounts } from '../../shared/fileImportConflict';
import { isPostgresImportUpdateColumn, type PostgresImportConflict, type PostgresImportKey, type PostgresTableColumn } from '../../shared/postgresTable';
import { postgresIdentifier as quote } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';

interface ImportRelation {
  oid: string;
  kind: string;
  fingerprint: string;
  columns: PostgresTableColumn[];
}

const budget = () => ({ rows: 257, bytes: 2 * 1024 * 1024 });
const keyTypes = ['16', '17', '20', '21', '23', '25', '26', '1042', '1043', '1082', '1083', '1114', '1184', '1186', '1266', '1700', '2950'];
interface PostgresImportKeyDetails extends PostgresImportKey { conflictColumns: string[]; collations: ReadonlyMap<string, string>; }
type KeyPrivilege = 'SELECT' | 'UPDATE' | 'INSERT' | 'DELETE';

/** 只公布非空、立即生效的完整唯一索引，确保临时键的比较规则与目标键一致。 */
export async function readPostgresImportKeys(connection: PostgresConnection, relation: ImportRelation,
  privilege: KeyPrivilege = 'UPDATE', verifiedEnumTypes: readonly string[] = []): Promise<PostgresImportKey[]> {
  return (await readPostgresImportKeyDetails(connection, relation, privilege, verifiedEnumTypes))
    .map(({ id, name, columns }) => ({ id, name, columns }));
}

/** 核对阶段只确认原生唯一键，实际同步仍按照所选写入动作复核权限与依赖。 */
export async function readPostgresCompareKeys(connection: PostgresConnection, relation: ImportRelation,
  verifiedEnumTypes: readonly string[]) {
  const names = new Map(relation.columns.map(column => [column.key, column.name]));
  const keys = await readPostgresImportKeys(connection, relation, 'SELECT', verifiedEnumTypes);
  return keys.map(({ name, columns }) => ({ name, columns: columns.map(column => names.get(column)!) }));
}

/** 冲突目标显式绑定索引的排序规则和运算符类，避免同列的其它唯一索引被隐式选中。 */
export async function readPostgresImportKeyDetails(connection: PostgresConnection, relation: ImportRelation,
  privilege: KeyPrivilege, verifiedEnumTypes: readonly string[] = []): Promise<PostgresImportKeyDetails[]> {
  const catalogue = await connection.query(`
    WITH RECURSIVE targets(oid) AS (
      SELECT $1::oid
      UNION SELECT h.inhrelid FROM pg_catalog.pg_inherits h JOIN targets t ON t.oid = h.inhparent WHERE $2::boolean
    )
    SELECT i.indexrelid, index_class.relname, pg_catalog.pg_get_indexdef(i.indexrelid),
           pg_catalog.json_agg(pg_catalog.json_build_array(a.attname::text, op.opcname::text,
             col_ns.nspname::text, col.collname::text) ORDER BY k.position)::text
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class index_class ON index_class.oid = i.indexrelid
    JOIN pg_catalog.pg_am am ON am.oid = index_class.relam AND am.amname = 'btree'
    CROSS JOIN LATERAL pg_catalog.unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
    JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
    JOIN pg_catalog.pg_opclass op ON op.oid = i.indclass[(k.position - 1)::int]
    LEFT JOIN pg_catalog.pg_collation col ON col.oid = a.attcollation
    LEFT JOIN pg_catalog.pg_namespace col_ns ON col_ns.oid = col.collnamespace
    WHERE i.indrelid = $1::oid AND i.indisunique AND i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate
      AND i.indpred IS NULL AND i.indexprs IS NULL AND k.position <= i.indnkeyatts
      AND pg_catalog.has_table_privilege($1::oid, 'SELECT') AND pg_catalog.has_table_privilege($1::oid, $4::text)
      AND ($4::text IN ('SELECT', 'DELETE') OR pg_catalog.has_database_privilege(pg_catalog.current_database(), 'TEMP'))
      AND ($4::text = 'SELECT' OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger tr JOIN targets t ON t.oid = tr.tgrelid
        WHERE NOT tr.tgisinternal AND tr.tgenabled <> 'D'))
      AND ($4::text <> 'UPDATE' OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint co JOIN targets t ON t.oid = co.confrelid
        WHERE co.contype = 'f' AND co.confupdtype IN ('c','n','d')))
    GROUP BY i.indexrelid, index_class.relname, i.indisprimary, i.indnkeyatts
    HAVING count(*) = i.indnkeyatts AND count(DISTINCT a.attnum) = i.indnkeyatts
      AND pg_catalog.bool_and(a.attnotnull AND a.attgenerated = '' AND a.atttypid = ANY($3::oid[])
        AND op.opcdefault AND op.opcnamespace = 'pg_catalog'::regnamespace AND i.indcollation[(k.position - 1)::int] = a.attcollation)
    ORDER BY i.indisprimary DESC, index_class.relname LIMIT 257
  `, [relation.oid, relation.kind === 'p', [...keyTypes, ...verifiedEnumTypes], privilege], budget());
  if (catalogue.truncated || catalogue.rows.length > 256) return [];
  const columns = new Map(relation.columns.map(column => [column.name, column.key]));
  return catalogue.rows.flatMap(row => {
    const parts: unknown = JSON.parse(String(row.c3));
    if (!Array.isArray(parts) || !parts.length || parts.some(part => !Array.isArray(part) || part.length !== 4 ||
        typeof part[0] !== 'string' || !columns.has(part[0]) || typeof part[1] !== 'string' ||
        !(part[2] === null && part[3] === null || typeof part[2] === 'string' && typeof part[3] === 'string'))) return [];
    const id = createHash('sha256').update(JSON.stringify([relation.fingerprint, row.c0, row.c1, row.c2])).digest('hex');
    const collations = new Map<string, string>(parts.flatMap(([name, , schema, collation]) =>
      schema === null ? [] : [[name, `${quote(schema)}.${quote(collation)}`]]));
    return [{ id, name: String(row.c1), columns: parts.map(([name]) => columns.get(name)!), collations,
      conflictColumns: parts.map(([name, opclass]) => {
        const collation = collations.get(name);
        return quote(name) + (collation ? ' COLLATE ' + collation : '') + ' pg_catalog.' + quote(opclass);
      }) }];
  });
}

/** 按列直接投影保留 PostgreSQL 类型和排序规则，COPY 的数据解释与普通导入一致。 */
export async function createPostgresImportStage(connection: PostgresConnection, target: string, columns: PostgresTableColumn[],
  captureSql?: (sql: string) => void): Promise<string> {
  const name = quote('tabrelio_import_' + randomUUID().replaceAll('-', ''));
  const sql = `CREATE TEMP TABLE ${name} ON COMMIT DROP AS SELECT ${columns.map(column => quote(column.name)).join(', ')} FROM ${target} WITH NO DATA`;
  await connection.query(sql, undefined, budget());
  captureSql?.(sql);
  return 'pg_temp.' + name;
}

/** 给源键建立实际唯一约束，NULL 或数据库等价的重复键会在写目标表前失败。 */
export async function indexPostgresImportStage(connection: PostgresConnection, stage: string, keys: string[]): Promise<void> {
  await connection.query(`ALTER TABLE ${stage} ADD PRIMARY KEY (${keys.map(quote).join(', ')})`, undefined, budget());
}

interface ConflictTarget {
  target: string; insertTarget: string; stage: string; columns: PostgresTableColumn[]; key: PostgresImportKey;
  keys: string[]; mode: PostgresImportConflict['mode']; conflictColumns?: string[];
}

/** 预览和实际事务复用同一组目录限定的匹配及写入语句。 */
export function postgresImportConflictStatements({ target, insertTarget, stage, columns, key, keys, mode, conflictColumns }: ConflictTarget) {
  const match = keys.map(name => `destination.${quote(name)} OPERATOR(pg_catalog.=) source.${quote(name)}`).join(' AND ');
  const assignments = columns.filter(column => isPostgresImportUpdateColumn(column, key))
    .map(column => `${quote(column.name)} = source.${quote(column.name)}`).join(', ');
  const projection = columns.map(column => quote(column.name));
  const identity = columns.some(column => column.identityAlways) ? ' OVERRIDING SYSTEM VALUE' : '';
  const conflict = conflictColumns ? ` ON CONFLICT (${conflictColumns.join(', ')}) DO NOTHING` : '';
  return {
    match: `SELECT count(*) FROM ${stage} AS source JOIN ${target} AS destination ON ${match}`,
    update: mode === 'skip-existing' ? undefined : `UPDATE ${target} AS destination SET ${assignments} FROM ${stage} AS source WHERE ${match}`,
    insert: mode === 'update-existing' ? undefined : `INSERT INTO ${insertTarget} (${projection.join(', ')})${identity}
      SELECT ${projection.map(name => 'source.' + name).join(', ')} FROM ${stage} AS source
      WHERE NOT EXISTS (SELECT 1 FROM ${target} AS destination WHERE ${match})${conflict}`,
  };
}

/** 更新和普通导入使用排他写锁。仅补入可用准确仲裁索引复核并发匹配。 */
export async function writePostgresImportConflict(connection: PostgresConnection, input: ConflictTarget & {
  rows: number; check(): void;
}): Promise<FileImportConflictCounts> {
  const { mode, rows, check } = input, statements = postgresImportConflictStatements(input);
  const counts = { inserted: 0, matchedUpdates: 0, skippedExisting: 0, skippedMissing: 0 };
  if (mode === 'skip-existing' && input.conflictColumns && statements.insert) {
    check();
    const result = await connection.query(statements.insert, undefined, budget());
    const inserted = result.affectedRows;
    if (result.postgresCommand !== 'INSERT' || inserted === undefined || !Number.isSafeInteger(inserted) || inserted < 0 || inserted > rows)
      throw Error('PostgreSQL 新增回执与暂存行数不一致');
    return { ...counts, inserted, skippedExisting: rows - inserted };
  }
  const found = await connection.query(statements.match, undefined, budget());
  const matched = Number(found.rows[0]?.c0);
  if (!Number.isSafeInteger(matched) || matched < 0 || matched > rows) throw Error('PostgreSQL 匹配行数与来源记录不一致');
  if (statements.update && matched) {
    check();
    const result = await connection.query(statements.update, undefined, budget());
    if (result.postgresCommand !== 'UPDATE' || result.affectedRows !== matched) throw Error('PostgreSQL 更新回执与匹配行数不一致');
    counts.matchedUpdates = matched;
  }
  if (statements.insert && rows > matched) {
    check();
    const result = await connection.query(statements.insert, undefined, budget());
    if (result.postgresCommand !== 'INSERT' || result.affectedRows !== rows - matched) throw Error('PostgreSQL 新增回执与未匹配行数不一致');
    counts.inserted = result.affectedRows;
  }
  if (mode === 'skip-existing') counts.skippedExisting = matched;
  if (mode === 'update-existing') counts.skippedMissing = rows - matched;
  return counts;
}
