import { postgresRecordCopyNull, readPostgresRecordImportSource } from './recordImportFile';
import { postgresImportColumnOrder, postgresImportFileRecords, type PostgresImportSource } from './importSource';
import { importBatchLimit } from '../../shared/fileImportBatch';
import type { Readable } from 'node:stream';
import { createHash, randomUUID } from 'node:crypto';
import type { CellValue, DataRow, ResultExportData } from '../../shared/contracts';
import { validateResultExportData } from '../../shared/resultExport';
import { assertCompleteFilteredCollection, tableFilteredCollectionMaxRows } from '../../shared/tableFilteredCollection';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { isPostgresRelatedTabId } from '../../shared/postgresRelatedTab';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import type { CsvExportDelimiter } from '../../shared/csvExport';
import { FILTER_LIMITS } from '../../shared/filtering';
import { tableReadStatements, withTableReadTrace, type RecordTableRead } from '../../shared/tableReadStatements';
import { TableWriteTraceCapture } from '../../shared/tableWriteTrace';
import type { DataSyncSqlReviewGroup } from '../../shared/dataSyncSqlReviewText';
import {
  assertPostgresValueDistribution, isPostgresSqlExportColumn, isPostgresSqlExportRelation, isPostgresFilteredUpdateColumn, isPostgresTableFiltered, postgresCountedWindow, postgresFilteredWriteMaxRows,
  postgresRecordMatchConfirmation, postgresRecordMatchPreviewSchema, type PostgresImportKey, type PostgresRecordMatchKeys, type PostgresRecordMatchPreviewInput,
  postgresFilteredUpdateSchema, postgresTableLimits, postgresTableSortRules, postgresTableSortSchema, postgresTableValueLimits,
  type PostgresTableApplyInput, type PostgresTableCollectInput, type PostgresTableColumn, type PostgresTableExportInput, type PostgresTableField, type PostgresTableImportInput, type PostgresTableOutcome,
  type PostgresTablePage, type PostgresTablePageInput, type PostgresTablePreview, type PostgresTablePreviewInput,
  type PostgresTableReleaseInput, type PostgresTableReleaseCommandInput, type PostgresTableTarget,
  type PostgresTableReferenceInput, type PostgresTableReferenceResult, type PostgresTableColumnReadInput, type PostgresTableValuesInput, type PostgresTableValues, type PostgresTableHistogramInput,
  type PostgresRelatedTableInput, type PostgresRelatedTablePage,
  type PostgresFilteredUpdateInput, type PostgresTableCalendarInput, type PostgresTableStatisticsInput,
} from '../../shared/postgresTable';
import type { PostgresConnection } from './connection';
import type { PostgresSyncEvidence, PostgresSyncRow } from './dataCompare';
import { readPostgresCompareKeys } from './compareKeys';
import { readPostgresPartitionSyncScope, type PostgresPartitionSyncScope } from './partitionRows';
import { planPostgresSyncForeignKeys } from './syncForeignKeys';
import { tableDataKey } from '../tableDataDifferences';
import { readPostgresSqlExportSettings, type PostgresSqlExportSettings, type PostgresTableBackupSql } from './sqlExport';
import { readPostgresTableBackup } from './tableBackup';
import { readPostgresCopySource } from './copyImportFile';
import { stageMysqlPostgresRows } from '../mysqlPostgresTransferRows';
import { appendSqlitePostgresRows, captureSqlitePostgresWrites, readSqlitePostgresSnapshot, sqlitePostgresField } from './sqliteImportSnapshot';
import { createPostgresImportStage, indexPostgresImportStage, postgresImportConflictStatements, readPostgresImportKeyDetails, readPostgresImportKeys, writePostgresImportConflict } from './importConflict';
import { isPostgresImportUpdateColumn } from '../../shared/postgresTable';
import { postgresTableCondition, postgresTableReadOrder } from '../../shared/postgresTableReadSql';
import { readPostgresTableReferences, type PostgresReferenceSourceRow, type PostgresReferenceRowVersion } from './tableReferences';
import { readPostgresColumnStatistics } from './tableStatistics';
import { hasPostgresRoundtripFloatText, readPostgresTableHistogram } from './tableHistogram';
import { readPostgresTableCalendar } from './tableCalendar';
import { readPostgresTableEnumerations } from './tableEnumerations';
import { assertStatisticsSample, statisticsRowCount } from '../../shared/tableStatistics';
import { readTableValueOptionsOrder } from '../../shared/tableValueOptions';
import { valueDistributionSchema } from '../../shared/valueDistribution';
import {
  postgresDraftSchema, type PostgresDraftDocument, type PostgresDraftRestored,
} from '../../shared/postgresTableDraft';

type Scoped<T> = T & { owner: string; connectionRevision: number };
type Connect = <T>(action: (connection: PostgresConnection) => Promise<T>, writing?: boolean) => Promise<T>;
type Capabilities = PostgresTablePage['capabilities'];
interface Relation {
  oid: string;
  sql: string;
  kind: PostgresTablePage['relationKind'];
  isPartition: boolean;
  columns: PostgresTableColumn[];
  typeOids: string[];
  defaultExpressions?: (string | null)[];
  keys: string[];
  fingerprint: string;
  capabilities: Capabilities;
  canImport: boolean;
  canMatchRecords: boolean;
  canReadSystemColumns: boolean;
  syncCompatible: boolean;
  syncCapabilities: Capabilities;
  syncColumns: string[];
}
interface Original extends PostgresReferenceRowVersion { digest: string; key: string; }
interface Write { kind: keyof Capabilities; sql: string; values: unknown[]; original?: Original; expected?: DataRow; updated?: string[]; }
interface MappedSyncKeys {
  columns: Pick<PostgresTableColumn, 'name' | 'type'>[];
  selected: Map<string, { values: CellValue[]; before: boolean; after: boolean }>;
}
interface WriteGroup { expected: Relation; table: string; writes: Write[]; partition?: PostgresPartitionSyncScope;
  mapped?: { columns: string[]; keys: MappedSyncKeys }; }
export interface PostgresSyncGroup { evidence: PostgresSyncEvidence; table: string; rows: PostgresSyncRow[]; }

/** 同批不能同时写入父表和覆盖范围内的子分区，也不能经异名引用重复写同一关系。 */
export function requireDistinctPostgresSyncTargets(groups: readonly PostgresSyncGroup[]) {
  const seen = new Set<string>();
  for (const { table, evidence } of groups) for (const oid of evidence.partition?.members ?? [evidence.relation.oid]) {
    if (seen.has(oid)) throw Error('右侧同步表或分区范围重叠：' + table);
    seen.add(oid);
  }
}
interface FilteredWriteMatch { sql: string; values: unknown[]; signature: string; count: number; }
type FilteredWrite = { kind: 'update'; fields: PostgresTableField[] } | { kind: 'delete' };
interface RecordMatchWrite { key: PostgresImportKey; mode: PostgresRecordMatchPreviewInput['conflict']['mode']; confirmation: string;
  columns: PostgresTableColumn[]; keys: string[]; rowCount: number; values: unknown[]; tuples: string; }
type ExportSource = { kind: 'copy'; write: (sink: (chunk: Buffer) => Promise<void>) => Promise<number> } |
  { kind: 'cursor'; columns: PostgresTableColumn[]; rows: AsyncIterable<CellValue[]>;
    replay?: { table: string; settings: PostgresSqlExportSettings; backup?: PostgresTableBackupSql } };
interface Snapshot {
  scope: Scoped<PostgresTableTarget>;
  token: string;
  expires: number;
  relation: Relation;
  rows: Original[];
  options: Pick<PostgresTablePageInput, 'filter' | 'sort'>;
  window?: Pick<PostgresTablePageInput, 'offset' | 'limit'>;
  writeEligible: boolean;
  related?: RelatedScope;
  recordServerCheck?: (connection: PostgresConnection) => Promise<void>;
  referenceCurrent?: () => void;
  preview?: { token: string; expires: number; writes: Write[]; filtered?: FilteredWriteMatch; recordMatch?: RecordMatchWrite };
}
interface TableSnapshots { current: Snapshot; retained: Map<string, Snapshot>; }
interface RelatedScope {
  target: Scoped<PostgresTableTarget>;
  originTable: string;
  relation: Relation;
  row: Original;
  incoming: boolean;
  lookup: NonNullable<PostgresTableReferenceInput['lookup']>;
  expires: number;
  checkServer?: Snapshot['recordServerCheck'];
  editSource?: { token: string; relation: Relation; rows: Original[] };
}
export type PostgresTableImportRequest = Scoped<PostgresTableImportInput> & { source: PostgresImportSource };
const noWrites: Capabilities = { insert: false, update: false, delete: false };
// 按内置类型 OID 开放可原生比较且文本可往返的字段，避免同名自定义类型混入。
const valueOptionTypes = new Set([
  '16', '17', '20', '21', '23', '25', '700', '701', '1042', '1043', '1082', '1083', '1114', '1184', '1266', '1700', '2950', '3802',
]);
const small = () => ({ rows: 1024, bytes: 2 * 1024 * 1024 });
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const only = (relation: Relation) => (relation.kind === 'r' ? 'ONLY ' : '') + relation.sql;
const postgresHeaderCommentLimit = 160;
function postgresHeaderComment(value: string): string {
  const characters = Array.from(value);
  return characters.length > postgresHeaderCommentLimit ? characters.slice(0, postgresHeaderCommentLimit).join('') + '…' : value;
}
const pageScope = ({ filter, sort }: Snapshot['options']) =>
  JSON.stringify([filter, postgresTableSortRules(sort).map(({ column, direction, nulls }) => [column, direction, nulls])]);

/** 每次从实际库读取关系、主键顺序、列权限与结构；标识符及类型显示均来自目录。 */
export async function readRelation(connection: PostgresConnection, table: string,
  { catalogueOnly = false, headerComments = false, referenceHints = false, enumHints = false,
    partitionTransfer = false, partitionSync = false, readDefaults = false } = {}): Promise<Relation> {
  const { schema, name } = postgresRelationName(table);
  const header = await connection.query(`
    SELECT c.oid, pg_catalog.pg_relation_filenode(c.oid), c.relkind, c.relispartition, c.relhasrules,
           pg_catalog.has_table_privilege(c.oid, 'INSERT'), pg_catalog.has_table_privilege(c.oid, 'UPDATE'),
           pg_catalog.has_table_privilege(c.oid, 'DELETE'),
           (SELECT i.indexrelid FROM pg_catalog.pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND i.indisvalid),
           CASE WHEN c.relkind IN ('v','m') THEN pg_catalog.pg_get_viewdef(c.oid, false) END,
           pg_catalog.row_security_active(c.oid), c.relispopulated, pg_catalog.has_table_privilege(c.oid, 'SELECT')
           ${enumHints ? `, pg_catalog.has_table_privilege('pg_catalog.pg_type'::regclass, 'SELECT')
             AND pg_catalog.has_table_privilege('pg_catalog.pg_enum'::regclass, 'SELECT')` : ''}
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname::text = $1 AND c.relname::text = $2 AND c.relkind IN ('r','p','v','m','f')
      AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
  `, [schema, name], small());
  const info = header.rows[0];
  if (!info || typeof info.c0 !== 'string') throw Error('PostgreSQL关系不存在、已改名或无权查看');
  if (info.c2 === 'm' && info.c11 === 'f') throw Error('PostgreSQL 物化视图尚未填充数据，请从「查看结构」执行刷新。');
  const lookupEnums = enumHints && info.c13 === 't' && info.c2 === 'r' && info.c3 === 'f' && info.c4 === 'f' && (info.c5 === 't' || info.c6 === 't');
  // 复制记录根据标识属性和默认表达式的序列依赖省略字段，避免猜测 DEFAULT 文本。
  // 数据搜索每次只投影少量列，目录可读取宽表的全部列而不放宽表页结果预算。
  const maxColumns = catalogueOnly ? 1600 : 1022;
  // 表页目录只携带入口提示，不把易变的父表读取权限和外键目录纳入已有草稿指纹。
  const referenceProjection = referenceHints && info.c2 === 'r' && info.c3 === 'f' && info.c4 === 'f' && info.c6 === 't' ? `
    , a.attnum IN (
      SELECT pg_catalog.unnest(f.conkey)
      FROM pg_catalog.pg_constraint f
      JOIN pg_catalog.pg_class parent ON parent.oid = f.confrelid
      JOIN pg_catalog.pg_namespace ns ON ns.oid = parent.relnamespace
      WHERE f.conrelid = $1::oid AND f.contype = 'f' AND parent.relkind IN ('r','p')
        AND ns.nspname <> 'information_schema' AND ns.nspname !~ '^pg_'
        AND pg_catalog.has_schema_privilege(ns.oid, 'USAGE')
        AND NOT COALESCE((pg_catalog.to_jsonb(f)->>'conperiod')::boolean, false)
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.unnest(f.conkey) WITH ORDINALITY AS key(attnum, position)
          JOIN pg_catalog.pg_attribute local ON local.attrelid = f.conrelid AND local.attnum = key.attnum
          WHERE local.attisdropped OR local.attgenerated <> '' OR local.attidentity = 'a'
            OR NOT pg_catalog.has_column_privilege(f.confrelid, f.confkey[key.position::int], 'SELECT')
        )
    )` : '';
  const fields = await connection.query(`
    SELECT a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod), a.attnotnull,
           a.atthasdef, a.attgenerated, a.attidentity, a.atttypid,
           coalesce((SELECT k.position FROM pg_catalog.pg_index i,
             LATERAL pg_catalog.unnest(i.indkey) WITH ORDINALITY AS k(attnum, position)
             WHERE i.indrelid = a.attrelid AND i.indisprimary AND i.indisvalid AND k.attnum = a.attnum
               AND k.position <= i.indnkeyatts), 0),
           a.attnum, a.attcollation, pg_catalog.pg_get_expr(d.adbin, d.adrelid),
           a.attidentity <> '' OR EXISTS (
             SELECT 1 FROM pg_catalog.pg_depend dependency
             JOIN pg_catalog.pg_class sequence ON sequence.oid = dependency.refobjid AND sequence.relkind = 'S'
             WHERE dependency.classid = 'pg_catalog.pg_attrdef'::regclass AND dependency.objid = d.oid
               AND dependency.refclassid = 'pg_catalog.pg_class'::regclass AND dependency.refobjsubid = 0
           )
           ${headerComments || referenceProjection || lookupEnums ? ', ' + (headerComments ? 'pg_catalog.left(pg_catalog.col_description(a.attrelid, a.attnum), ' + (postgresHeaderCommentLimit + 1) + ')' : 'NULL::text') : ''}
           ${referenceProjection || (lookupEnums ? ', NULL::boolean' : '')}
           ${lookupEnums ? ', t.typtype' : ''}
    FROM pg_catalog.pg_attribute a
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    ${lookupEnums ? 'JOIN pg_catalog.pg_type t ON t.oid = a.atttypid' : ''}
    WHERE a.attrelid = $1::oid AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum
  `, [info.c0], catalogueOnly ? { rows: maxColumns + 1, bytes: 4 * 1024 * 1024 } :
    { ...small(), bytes: small().bytes + (headerComments ? maxColumns * ((postgresHeaderCommentLimit + 1) * 4 + 76) : 0) });
  if (!fields.rows.length || fields.truncated || fields.rows.length > maxColumns) throw Error('PostgreSQL列目录不完整或超过读取预算');
  const columns = fields.rows.map((field, index): PostgresTableColumn => ({
    key: 'c' + index, name: String(field.c0), type: String(field.c1), nullable: field.c2 !== 't',
    defaultValue: field.c3 === 't' || field.c5 !== '', generated: field.c4 !== '' || field.c5 === 'a',
    primary: Number(field.c7) > 0, binary: field.c6 === '17', ...(field.c5 === 'a' ? { identityAlways: true } : {}),
    ...(valueOptionTypes.has(String(field.c6)) ? { valueOptions: true } : {}),
    ...(field.c11 === 't' ? { sequenceDefault: true } : {}),
    ...(typeof field.c12 === 'string' && field.c12 ? { comment: postgresHeaderComment(field.c12) } : {}),
    ...(field.c13 === 't' ? { referenceChoice: true } : {}),
  }));
  if (lookupEnums) {
    const types = new Set(fields.rows.flatMap((field, index) => (field.c14 === 'e' || field.c14 === 'd') &&
      !columns[index].generated && typeof field.c6 === 'string' ? [field.c6] : []));
    const enumerations = await readPostgresTableEnumerations(connection, [...types]);
    const sizes = new Map([...enumerations].map(([type, value]) => [type, Buffer.byteLength(JSON.stringify(value))]));
    // 重复使用同一类型的宽表也要控制随页返回的元数据体积。
    let remaining = 512 * 1024;
    fields.rows.forEach((field, index) => {
      const type = String(field.c6), enumeration = enumerations.get(type), bytes = sizes.get(type) ?? 0;
      if (!enumeration || columns[index].generated || bytes > remaining) return;
      columns[index].enumeration = enumeration;
      remaining -= bytes;
    });
  }
  const keys = fields.rows.map((field, index) => ({ index, position: Number(field.c7) }))
    .filter(item => item.position > 0).sort((a, b) => a.position - b.position)
    .map(item => columns[item.index].name);
  const kind = info.c2 as Relation['kind'];
  const isPartition = info.c3 === 't';
  const editable = kind === 'r' && info.c3 === 'f' && info.c4 === 'f';
  // 分区写入由传输或比较任务锁定并复核整棵树。普通网格仍只开放原物理表的编辑能力。
  const treeEligible = info.c4 === 'f' && (partitionTransfer && kind === 'p' && info.c3 === 'f' ||
    partitionSync && (kind === 'p' && (info.c3 === 'f' || isPartition) || kind === 'r' && isPartition));
  const syncEligible = (editable || treeEligible) &&
    info.c12 === 't' && info.c10 === 'f';
  const syncColumns = columns.filter((_, index) => fields.rows[index].c6 === '114' ||
    valueOptionTypes.has(String(fields.rows[index].c6))).map(column => column.name);
  const { c13: _enumPrivilege, ...identity } = info;
  return {
    oid: info.c0, sql: postgresIdentifier(schema) + '.' + postgresIdentifier(name), kind, isPartition, columns, keys,
    typeOids: fields.rows.map(field => String(field.c6)),
    ...(readDefaults ? { defaultExpressions: fields.rows.map(field => typeof field.c10 === 'string' ? field.c10 : null) } : {}),
    fingerprint: digest([identity, fields.rows.map(({ c12: _comment, c13: _reference, c14: _enumType, ...field }) => field)]),
    syncColumns,
    syncCompatible: syncEligible &&
      (info.c5 === 't' || info.c6 === 't' || info.c7 === 't') &&
      syncColumns.length === columns.length,
    // 比较写入凭冻结的行版本定位。常规表格编辑仍要求真实主键。
    syncCapabilities: { insert: syncEligible && info.c5 === 't', update: syncEligible && info.c6 === 't', delete: syncEligible && info.c7 === 't' },
    canImport: (kind === 'r' || kind === 'p') && info.c4 === 'f' && info.c5 === 't' && info.c10 === 'f',
    canMatchRecords: (kind === 'r' || kind === 'p') && info.c4 === 'f' && info.c10 === 'f' && info.c12 === 't' && (info.c5 === 't' || info.c6 === 't'),
    canReadSystemColumns: (kind === 'r' || kind === 'p') && info.c12 === 't',
    capabilities: {
      insert: editable && info.c5 === 't',
      update: editable && keys.length > 0 && info.c6 === 't',
      delete: editable && keys.length > 0 && info.c7 === 't',
    },
  };
}

function columnIdentifier(relation: Relation, name: string): string {
  const column = relation.columns.find(column => column.name === name);
  if (!column) throw Error('PostgreSQL排序或筛选列已变化');
  return postgresIdentifier(column.name);
}

/** 自定义键可能没有唯一索引。在排除并发写入的表锁内，按比较的同一规则核对所选键的实际行数。 */
async function verifyMappedSyncKeys(connection: PostgresConnection, relation: Relation, keys: MappedSyncKeys, phase: 'before' | 'after') {
  const types = keys.columns.map(column => column.type);
  const scope = new Map([...keys.selected].map(([id, key]) => [id, key.values]));
  const rows = await readPostgresCompareKeys(connection, { relation: only(relation), columns: keys.columns,
    keys: keys.columns.map(column => column.name), scope });
  if (!rows) throw Error('PostgreSQL 映射键复核超过比较预算');
  const counts = new Map<string, number>();
  for (const row of rows) {
    const id = tableDataKey(keys.columns.map((_, index) => row['c' + index]), types);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const [key, expected] of keys.selected) {
    if ((counts.get(key) ?? 0) !== Number(expected[phase])) {
      throw Error(phase === 'before' ? '右侧映射键的匹配行数已变化，请重新比较' : '写入后的右侧映射键行数与预览不符');
    }
  }
}

/** 翻页、游标和 COPY 共用排序，显式规则优先，同值时沿用关系的分页键。 */
export { readSql as readPostgresTableSelect };
function readSql(relation: Relation, input: Pick<PostgresTablePageInput, 'filter' | 'sort'>,
  page?: Pick<PostgresTablePageInput, 'limit' | 'offset' | 'checkFilterColumns'>, columns = relation.columns, copy = false) {
  const key = (id: string) => columnIdentifier(relation, id);
  const projection = columns.map(column => postgresIdentifier(column.name)).join(', ');
  // 载入方案时连停用规则也要核对，避免方案套用到字段已删除或改名的关系上。
  if (page?.checkFilterColumns && input.filter) {
    for (const name of 'rules' in input.filter ? input.filter.rules.map(rule => rule.column) : [input.filter.column]) key(name);
  }
  const ordering = postgresTableReadOrder(input.sort, relation.kind, relation.keys, key);
  const args: unknown[] = page ? [page.limit + 1, page.offset] : [];
  // COPY 流使用简单协议，其筛选值使用与会话转义设置无关的显式字面量。
  const condition = postgresTableCondition(input.filter, key, value => copy ? postgresDdlLiteral(value) : '$' + args.push(value));
  const withOriginal = !!page && (relation.canReadSystemColumns || relation.capabilities.update || relation.capabilities.delete);
  // 分区的物理行号可能相同，同时保留真实分区 OID。三项身份打包成一列，保留宽表预算。
  const markers = withOriginal ? ', pg_catalog.json_build_array(ctid::text, xmin::text, tableoid::oid::text)::text' : '';
  return { sql: 'SELECT ' + projection + markers + ' FROM ' + only(relation) + (condition ? ' WHERE ' + condition : '') +
    (ordering.length ? ' ORDER BY ' + ordering.join(', ') : '') + (page ? ' LIMIT $1 OFFSET $2' : ''), args, withOriginal };
}

/** 在服务端原样绑定值；DEFAULT为固定关键字，二进制输入按十六进制还原。 */
function fieldExpression(field: PostgresTableField, relation: Relation, values: unknown[]): { column: string; expression: string } {
  const column = relation.columns.find(item => item.key === field.column);
  if (!column || column.generated) throw Error('列已变化或由数据库生成，不能直接修改');
  const value = field.value;
  if (value.mode === 'default') return { column: postgresIdentifier(column.name), expression: 'DEFAULT' };
  if (value.mode === 'null' && !column.nullable) throw Error('非空列不能写入 NULL：' + column.name);
  if (value.mode === 'binary' && !column.binary) throw Error('十六进制字节只能写入 BYTEA：' + column.name);
  values.push(value.mode === 'null' ? null : value.mode === 'binary' ? Buffer.from(value.value, 'hex') : value.value);
  return { column: postgresIdentifier(column.name), expression: '$' + values.length };
}

/** 一行只对应快照中的原物理版本，定位字段由引擎保管并通过协议绑定。 */
function rowPredicate(values: unknown[], row: Pick<Original, 'tid' | 'version' | 'tableOid'>, partitioned = false): string {
  const pos = values.length + 1;
  values.push(row.tid, row.version);
  return 'ctid = $' + pos + '::tid AND xmin = $' + (pos + 1) + '::xid' +
    (partitioned ? ' AND tableoid = $' + values.push(row.tableOid) + '::oid' : '');
}

/** 关联读取和编辑共用原行核对。分区 OID、物理版本和完整值摘要都必须匹配。 */
async function readOriginalRow(connection: PostgresConnection, relation: Relation, row: PostgresReferenceRowVersion & { digest?: string }): Promise<DataRow> {
  const args: unknown[] = [];
  const predicate = rowPredicate(args, row);
  const projection = relation.columns.map(column => postgresIdentifier(column.name)).join(', ');
  const current = await connection.query('SELECT ' + projection + ' FROM ' + only(relation) + ' WHERE ' + predicate +
    ' AND tableoid = $3::oid AND pg_catalog.to_regclass($4)::oid = $5::oid',
  [...args, row.tableOid, relation.sql, relation.oid], { rows: 2, bytes: 8 * 1024 * 1024 });
  if (current.truncated || current.rows.length !== 1 || (row.digest !== undefined && digest(current.rows[0]) !== row.digest))
    throw Error('原记录已变化，请刷新后重试');
  return current.rows[0];
}

async function referenceSource(connection: PostgresConnection, relation: Relation, row: Original,
  incoming: boolean, verify: boolean): Promise<PostgresReferenceSourceRow> {
  if (verify) await readOriginalRow(connection, relation, row);
  return { incoming, sql: only(relation), tid: row.tid, version: row.version, tableOid: row.tableOid,
    oid: relation.oid, name: relation.sql };
}

/** 控制表页事务锁及每条语句的数据库端等待上限。 */
async function begin(connection: PostgresConnection, mode: 'page' | 'export' | 'write' | 'filteredWrite' = 'write', trace?: TableWriteTraceCapture): Promise<void> {
  const sql = mode === 'page' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' :
    mode === 'export' ? 'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY' :
      mode === 'filteredWrite' ? 'BEGIN ISOLATION LEVEL READ COMMITTED' : 'BEGIN';
  trace?.record(sql);
  await connection.query(sql, undefined, small());
  for (const sql of ["SET LOCAL statement_timeout = '15s'", "SET LOCAL lock_timeout = '5s'", "SET LOCAL idle_in_transaction_session_timeout = '20s'"]) {
    await connection.query(sql, undefined, small());
  }
}
export { begin as beginPostgresTableTransaction };

/** 预览和锁内复核都读完整匹配集合。排序只规范行版本签名，不改变筛选集合。 */
async function filteredWriteVersions(connection: PostgresConnection, sql: string, values: unknown[]) {
  const limit = postgresFilteredWriteMaxRows;
  const result = await connection.query(sql, values, { rows: limit + 1, bytes: 256 * 1024 });
  if (result.truncated || result.rows.length > limit) throw Error(`按筛选操作最多 ${limit} 行，请缩小筛选范围`);
  const versions = result.rows.map(row => {
    if (typeof row.c0 !== 'string' || typeof row.c1 !== 'string') throw Error('按筛选操作的原行版本未完整返回');
    return [row.c0, row.c1] as const;
  }).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  return { positions: versions.map(([position]) => position), signature: digest(versions) };
}

/** 页面、预览、提交绑定同一文档和表标签；所有真实数据修改使用独立事务。 */
export class PostgresTableWorkspace {
  private readonly snapshots = new Map<string, TableSnapshots>();
  private readonly active = new Set<string>();
  private readonly collecting = new Set<string>();
  private readonly related = new Map<string, RelatedScope>();

  private key(scope: Scoped<PostgresTableTarget>): string { return JSON.stringify([scope.owner, scope.tabId]); }

  /** 当前草稿必须保留。只在同一目录和筛选范围内尽量保留撤销历史，过期历史不阻断翻页。 */
  async page(input: Scoped<PostgresTablePageInput>, connect: Connect): Promise<PostgresTablePage> {
    if (input.searchRecordRef) throw Error('PostgreSQL 搜索编辑缺少原行核验');
    return withTableReadTrace(input.includeReadStatements, async record => (await this.loadPage(input, connect, undefined, record)).page);
  }

  /** 沿用原页已应用的条件和排序，独立只读快照不替换原页，也不签发写入令牌。 */
  async collect(input: Scoped<PostgresTableCollectInput>, connect: Connect): Promise<ResultExportData> {
    const key = this.key(input), source = { ...input, pageToken: input.exportToken };
    const snapshot = this.snapshot(source);
    if (!snapshot.window || !isPostgresTableFiltered(snapshot.options.filter)) throw Error('请先应用表页筛选。');
    if (this.collecting.has(key) || this.collecting.size >= 8) throw Error('筛选收集繁忙，请稍后重试。');
    this.collecting.add(key);
    try {
      const result = await connect(async connection => {
        await begin(connection, 'export');
        const relation = await readRelation(connection, input.table);
        if (relation.fingerprint !== snapshot.relation.fingerprint) throw Error('筛选收集的关系结构已变化，请刷新表页。');
        const columns = input.columns.map(key => {
          const column = relation.columns.find(item => item.key === key);
          if (!column) throw Error('筛选收集的列已变化，请刷新表页。');
          return column;
        });
        const { sql, args } = readSql(relation, snapshot.options, undefined, columns);
        const limit = tableFilteredCollectionMaxRows + 1;
        const records = await connection.query(sql + ' LIMIT ' + limit, args, { rows: limit, bytes: 8 * 1024 * 1024 });
        // SELECT 已持有实际读取对象的关系锁。再核对目录可识别读取前的同名替换，也适用于普通视图。
        if ((await readRelation(connection, input.table)).fingerprint !== snapshot.relation.fingerprint)
          throw Error('筛选收集的关系结构已变化，请刷新表页。');
        assertCompleteFilteredCollection(records.rows.length, false, records.truncated);
        const result = { columns: columns.map(({ key, name }) => ({ key, name })),
          rows: records.rows.map(row => Object.fromEntries(columns.map(({ key }, index) => [key, row['c' + index]]))), truncated: false };
        validateResultExportData(result);
        if ((await connection.query('COMMIT', undefined, small())).postgresCommand !== 'COMMIT') throw Error('筛选收集的读取事务未完成。');
        return result;
      });
      if (this.snapshot(source) !== snapshot) throw Error('筛选收集的表页已变化，请重试。');
      return result;
    } finally { this.collecting.delete(key); }
  }

  /** 查询和搜索只获得指定原行的单一操作能力，不能替换已有表页或借此获得整表操作。 */
  async recordPage(input: Scoped<PostgresTableTarget>, connect: Connect, verify: (connection: PostgresConnection, relation: Relation) =>
    Promise<{ originals: PostgresReferenceRowVersion[]; checkServer(connection: PostgresConnection): Promise<void> }>,
    assertReference: () => void, operation: keyof Capabilities | 'new' | 'reference' = 'update'): Promise<PostgresTablePage> {
    const key = this.key(input);
    if (this.active.has(key) || this.snapshots.has(key) || this.related.has(key))
      throw Error('原记录操作需要独立的 PostgreSQL 表页');
    this.active.add(key);
    const capability = operation === 'new' ? 'insert' : operation;
    try {
      const { relation, rows, originals, checkServer } = await connect(async connection => {
        await begin(connection, 'page');
        const { schema, name } = postgresRelationName(input.table);
        // 原表锁跨保存点保留，防止复核后按普通会话读取时换成同名对象。
        const locked = await connection.query('LOCK TABLE ONLY ' + postgresIdentifier(schema) + '.' + postgresIdentifier(name) +
          ' IN ACCESS SHARE MODE', undefined, small());
        if (locked.postgresCommand !== 'LOCK') throw Error('PostgreSQL 原记录的表锁未确认');
        const relation = await readRelation(connection, input.table, { headerComments: capability !== 'reference', enumHints: capability === 'insert' || capability === 'update' });
        if (capability !== 'reference' && !relation.capabilities[capability])
          throw Error('此 PostgreSQL 表没有本次操作需要的写入权限');
        const { originals, checkServer } = await verify(connection, relation);
        if ((operation === 'new' ? originals.length !== 0 : !originals.length) || originals.length > postgresTableLimits.changes ||
            originals.some(row => row.tableOid !== relation.oid) || new Set(originals.map(row => row.tid)).size !== originals.length)
          throw Error('PostgreSQL 原记录身份已变化或重复，请重新读取');
        const rows: DataRow[] = [];
        let bytes = 0;
        for (const original of originals) {
          const row = await readOriginalRow(connection, relation, original);
          if (originals.length > 1 && (bytes += Buffer.byteLength(JSON.stringify(row))) > 16 * 1024 * 1024)
            throw Error('待编辑的 PostgreSQL 原记录超过 16 MiB，请缩小粘贴范围');
          rows.push(row);
        }
        if ((await connection.query('COMMIT', undefined, small())).postgresCommand !== 'COMMIT')
          throw Error('PostgreSQL 原记录的读取事务未完成');
        return { relation, rows, originals, checkServer };
      });
      assertReference();
      const now = Date.now(), pageToken = randomUUID();
      const capabilities = capability === 'reference' ? noWrites : { ...noWrites, [capability]: true };
      for (const [id, group] of this.snapshots) if (group.current.expires <= now) this.snapshots.delete(id);
      if (this.snapshots.size >= 128) throw Error('PostgreSQL表页快照已满，请关闭空闲表标签');
      const snapshot: Snapshot = {
        scope: input, token: pageToken, expires: now + 5 * 60 * 1000, relation: { ...relation, capabilities },
        rows: originals.map((original, index) => ({ ...original, digest: digest(rows[index]), key: digest(original) })),
        options: {}, writeEligible: capability !== 'reference', recordServerCheck: checkServer,
        ...(capability === 'reference' ? { referenceCurrent: assertReference } : {}),
      };
      this.snapshots.set(key, { current: snapshot, retained: new Map() });
      return { pageToken, columns: relation.columns, rows, rowKeys: snapshot.rows.map(row => row.key), primaryKey: relation.keys,
        order: 'primary', relationKind: relation.kind,
        hasNext: false, truncated: false, capabilities };
    } finally { this.active.delete(key); }
  }

  /** 恢复需要当前普通表页能力，核对失败时当前表页及已签能力保持。 */
  async restoreDraft(input: Scoped<PostgresTableTarget & { pageToken: string; document: PostgresDraftDocument }>,
    connect: Connect): Promise<Omit<PostgresDraftRestored, 'name'>> {
    const document = postgresDraftSchema.parse(input.document);
    const current = this.snapshot(input, true);
    if (!current.window || document.target.connectionId !== input.connectionId || document.target.database !== input.database ||
        document.target.table !== input.table) throw Error('PostgreSQL 草稿不属于当前连接、数据库或表');
    const { connectionId, database, table, tabId, owner, connectionRevision } = input;
    const view = document.view;
    const restored = await this.loadPage({ connectionId, database, table, tabId, owner, connectionRevision, ...view, checkFilterColumns: true },
      connect, document);
    return { ...restored, view };
  }

  /** 恢复与活动页在同一个只读快照核验，所有原页一次性签发。 */
  private async loadPage(input: Scoped<PostgresTablePageInput>, connect: Connect, file?: PostgresDraftDocument, record?: RecordTableRead):
    Promise<Pick<PostgresDraftRestored, 'page' | 'entries'>> {
    if (isPostgresRelatedTabId(input.tabId)) throw Error('关联表页必须按原外键范围读取');
    const key = this.key(input);
    if (this.active.has(key)) throw Error('当前PostgreSQL表页仍有在途操作');
    this.active.add(key);
    try {
      const previous = this.snapshots.get(key);
      const options = { filter: input.filter, sort: postgresTableSortSchema.parse(input.sort) };
      const pins = input.retainPageTokens ?? [], historyPins = input.retainHistoryPageTokens ?? [];
      const allPins = [...pins, ...historyPins];
      if (allPins.length > postgresTableLimits.draftPages || new Set(allPins).size !== allPins.length)
        throw Error('草稿及历史原页不能重复或超过保留上限');
      const retained = new Map(pins.map(pageToken => [pageToken, this.snapshot({ ...input, pageToken }, true, true)]));
      const scopeKey = pageScope(options);
      for (const snapshot of retained.values()) if (pageScope(snapshot.options) !== scopeKey)
        throw Error('请先处理草稿，再更改筛选或排序');
      const history = new Map<string, Snapshot>();
      for (const pageToken of historyPins) {
        try {
          const snapshot = this.snapshot({ ...input, pageToken }, true, true);
          if (pageScope(snapshot.options) === scopeKey) history.set(pageToken, snapshot);
        } catch { /* 原页已过期或不属于本工作区，忽略对应历史。 */ }
      }
      const result = await connect(async connection => {
        await begin(connection, 'page');
        const relation = await readRelation(connection, input.table, { headerComments: true, referenceHints: true, enumHints: true });
        const restored = file ? await this.verifyDraft(connection, relation, file) : undefined;
        let counted: ReturnType<typeof postgresCountedWindow> | undefined, countSql: string | undefined;
        if (input.navigation) {
          const values: unknown[] = [];
          const condition = postgresTableCondition(options.filter, name => columnIdentifier(relation, name), value => '$' + values.push(value));
          countSql = 'SELECT pg_catalog.count(*)::text FROM ' + only(relation) + (condition ? ' WHERE ' + condition : '');
          const template = countSql;
          const count = await connection.query(template, values, small(), undefined, undefined, undefined, undefined,
            record && (() => record(template)));
          if (count.truncated || count.rows.length !== 1) throw Error('PostgreSQL 匹配记录计数未完整返回');
          counted = postgresCountedWindow(count.rows[0].c0, input.limit, input.offset, input.navigation);
        }
        const { sql, args, withOriginal } = readSql(relation, options, { ...input, offset: counted?.offset ?? input.offset });
        const records = await connection.query(sql, args, { rows: input.limit + 1, bytes: 8 * 1024 * 1024 },
          undefined, undefined, undefined, undefined, record && (() => record(sql)));
        // 数量与页面必须来自同一只读快照。易变视图或截断造成不一致时保留旧页。
        if (counted && (records.truncated || records.rows.length !== counted.expected))
          throw Error('PostgreSQL 计数与本次页记录不一致，请缩小筛选范围或刷新');
        const completed = await connection.query('COMMIT', undefined, small());
        if (completed.postgresCommand !== 'COMMIT') throw Error('PostgreSQL表页读取事务未完成');
        const rows: DataRow[] = [], originals: Original[] = [];
        const keyColumns = relation.columns.filter(column => column.primary);
        for (const raw of records.rows.slice(0, input.limit)) {
          const row = Object.fromEntries(relation.columns.map(column => [column.key, raw[column.key]]));
          if (withOriginal) {
            const marker = raw['c' + relation.columns.length];
            const [tid, version, tableOid] = typeof marker === 'string' ? JSON.parse(marker) : [];
            if (typeof tid !== 'string' || typeof version !== 'string' || typeof tableOid !== 'string')
              throw Error('PostgreSQL原行身份回包不完整');
            originals.push({ tid, version, tableOid, digest: digest(row),
              key: digest([relation.fingerprint, keyColumns.map(column => row[column.key])]) });
          }
          rows.push(row);
        }
        return { relation, rows, originals, counted, restored, hasNext: records.rows.length > input.limit, truncated: records.truncated,
          readStatements: input.includeReadStatements ? tableReadStatements(...(countSql ? [countSql, sql] : [sql])) : undefined };
      });
      for (const snapshot of retained.values()) if (snapshot.relation.fingerprint !== result.relation.fingerprint)
        throw Error('关系结构或权限已变化，请先核对并处理原草稿');
      if (file && (this.snapshots.get(key) !== previous || result.truncated)) throw Error('PostgreSQL 草稿原页已变化或记录读取不完整');
      const capabilities = result.truncated ? noWrites : result.relation.capabilities;
      const now = Date.now();
      for (const [id, value] of this.snapshots) if (value.current.expires <= now) this.snapshots.delete(id);
      if (!this.snapshots.has(key) && this.snapshots.size >= 128) throw Error('PostgreSQL表页快照已满，请关闭空闲表标签');
      const exportToken = randomUUID();
      const writeEligible = Object.values(capabilities).some(Boolean);
      const { owner, tabId, connectionRevision, connectionId, database, table } = input;
      const scope = { owner, tabId, connectionRevision, connectionId, database, table };
      const current: Snapshot = {
        token: exportToken, scope,
        expires: now + 30 * 60 * 1000, relation: retained.values().next().value?.relation ?? result.relation,
        rows: result.truncated ? [] : result.originals, options, writeEligible,
        window: { offset: result.counted?.offset ?? input.offset, limit: input.limit },
      };
      const groups = file?.groups.map((window, index): Snapshot => ({
        token: randomUUID(), scope, window, expires: current.expires, relation: result.relation,
        rows: result.restored![index], options, writeEligible,
      })) ?? [];
      for (const group of groups) retained.set(group.token, group);
      const entries = file?.entries.map(({ group, change }) => ({
        offset: groups[group].window!.offset, change: { ...change, pageToken: groups[group].token },
        ...(change.kind === 'insert' ? {} : { rowKey: groups[group].rows[change.row].key }),
      })) ?? [];
      const retainedHistoryPageTokens: string[] = [];
      for (const [pageToken, snapshot] of history) {
        if (snapshot.expires <= now || snapshot.relation.fingerprint !== result.relation.fingerprint) continue;
        retained.set(pageToken, snapshot);
        retainedHistoryPageTokens.push(pageToken);
      }
      for (const snapshot of retained.values()) snapshot.preview = undefined;
      this.snapshots.set(key, { current, retained });
      const page: PostgresTablePage = {
        columns: result.relation.columns, rows: result.rows, hasNext: result.hasNext, truncated: result.truncated,
        ...(result.readStatements ? { readStatements: result.readStatements } : {}),
        order: result.relation.keys.length ? 'primary' : ['r','p'].includes(result.relation.kind) ? 'physical' : 'unstable',
        ...(result.relation.keys.length ? { primaryKey: result.relation.keys } : {}),
        relationKind: result.relation.kind, capabilities, exportToken,
        ...(writeEligible ? { pageToken: exportToken, writeExpiresAt: current.expires } : {}),
        ...(retainedHistoryPageTokens.length ? { retainedHistoryPageTokens } : {}),
        ...(result.counted ? { counted: { matchingRows: result.counted.matchingRows, offset: result.counted.offset } } : {}),
        ...(result.originals.length && (capabilities.update || capabilities.delete)
          ? { rowKeys: result.originals.map(row => row.key) } : {}),
        ...(result.originals.length && capabilities.insert ? { copyRowKeys: result.originals.map(row => result.relation.keys.length
          ? row.key : digest([result.relation.fingerprint, row.tableOid, row.tid, row.version])) } : {}),
        ...(!result.truncated && result.originals.length ? { canBrowseReferences: true as const } : {}),
        ...(result.relation.canImport ? { canImport: true as const } : {}),
        ...(result.relation.canMatchRecords ? { canMatchRecords: true as const } : {}),
      };
      return { page, entries };
    } finally { this.active.delete(key); }
  }

  /** 所有定位都绑定原物理版本及完整值摘要，主键摘要从实时原行重算。 */
  private async verifyDraft(connection: PostgresConnection, relation: Relation, file: PostgresDraftDocument): Promise<Original[][]> {
    if (relation.fingerprint !== file.relation) throw Error('PostgreSQL 草稿的原表结构或权限已变化');
    const groups = file.groups.map((): Original[] => []);
    const keyColumns = relation.columns.filter(column => column.primary), keys = new Set<string>();
    for (const { group, change, original } of file.entries) {
      if (!relation.capabilities[change.kind]) throw Error('PostgreSQL 草稿包含当前表不允许的操作');
      if (change.kind !== 'delete') for (const field of change.fields) fieldExpression(field, relation, []);
      if (change.kind === 'insert' || !original) continue;
      const row = await readOriginalRow(connection, relation, original);
      const key = digest([relation.fingerprint, keyColumns.map(column => row[column.key])]);
      if (keys.has(key)) throw Error('同一原记录只允许一个草稿动作');
      keys.add(key);
      groups[group][change.row] = { ...original, key };
    }
    return groups;
  }

  /** 仅文件选择时读取冲突键，不在常规表页翻页时额外查询系统目录。 */
  async importKeys(input: Scoped<PostgresTableReleaseInput>, connect: Connect) {
    const snapshot = this.snapshot(input);
    if (!snapshot.relation.canImport) return [];
    const keys = await connect(async connection => {
      await begin(connection, 'page');
      const current = await readRelation(connection, input.table);
      if (current.fingerprint !== snapshot.relation.fingerprint || !current.canImport) throw Error('目标表已变化，请刷新表页');
      const keys = await readPostgresImportKeys(connection, current);
      if ((await connection.query('COMMIT', undefined, small())).postgresCommand !== 'COMMIT') throw Error('匹配键目录读取未确认');
      return keys;
    });
    this.snapshot(input);
    return keys;
  }

  /** 追加与更新各自使用实际权限核验，普通表翻页不额外读取匹配键。 */
  async recordMatchKeys(input: Scoped<PostgresTableReleaseInput>, connect: Connect): Promise<PostgresRecordMatchKeys> {
    const original = this.snapshot(input);
    const keys = await connect(async connection => {
      await begin(connection, 'page');
      const relation = await this.recordMatchRelation(connection, input.table, original.relation);
      const insert = relation.canImport ? await readPostgresImportKeys(connection, relation, 'INSERT') : [];
      const update = await readPostgresImportKeys(connection, relation, 'UPDATE');
      if ((await connection.query('COMMIT', undefined, small())).postgresCommand !== 'COMMIT') throw Error('匹配键目录读取未确认');
      return { insert, update };
    });
    if (this.snapshot(input) !== original) throw Error('原表页已变化，请重新预览');
    return keys;
  }

  private async recordMatchRelation(connection: PostgresConnection, table: string, original: Relation): Promise<Relation> {
    const relation = await readRelation(connection, table);
    if (!relation.canMatchRecords || relation.fingerprint !== original.fingerprint)
      throw Error('PostgreSQL 目标表结构或写入权限已变化，请刷新表页');
    return relation;
  }

  private async recordMatchKey(connection: PostgresConnection, relation: Relation, conflict: PostgresRecordMatchPreviewInput['conflict']) {
    const privilege = conflict.mode === 'skip-existing' ? 'INSERT' : 'UPDATE';
    const key = (await readPostgresImportKeyDetails(connection, relation, privilege)).find(key => key.id === conflict.keyId);
    if (!key || conflict.mode !== 'update-existing' && !relation.canImport) throw Error('PostgreSQL 原匹配键或写入权限已变化，请重新选择');
    return key;
  }

  /** 预览只核对目录及整批参数，保存一次性写入计划，不执行数据库写入。 */
  async previewRecordMatch(request: Scoped<PostgresRecordMatchPreviewInput>, connect: Connect): Promise<PostgresTablePreview> {
    const { connectionId, database, table, tabId, pageToken, columns: targetColumns, rows, conflict } = request;
    const input = postgresRecordMatchPreviewSchema.parse({ connectionId, database, table, tabId, pageToken, columns: targetColumns, rows, conflict });
    const scope = this.key(request), snapshot = this.snapshot(request);
    if (this.active.has(scope)) throw Error('当前 PostgreSQL 表页仍有在途操作');
    snapshot.preview = undefined;
    this.active.add(scope);
    try {
      const { conflictColumns, id, name, columns: keyColumns } = await connect(async connection => {
        await begin(connection, 'page');
        const relation = await this.recordMatchRelation(connection, input.table, snapshot.relation);
        const key = await this.recordMatchKey(connection, relation, input.conflict);
        if ((await connection.query('COMMIT', undefined, small())).postgresCommand !== 'COMMIT') throw Error('暂存记录预检未完成');
        return key;
      });
      const key = { id, name, columns: keyColumns };
      if (this.snapshot(request) !== snapshot) throw Error('原表页已变化，请重新预览');
      const relation = snapshot.relation, available = new Map(relation.columns.map(column => [column.key, column]));
      const columns = input.columns.map(key => {
        const column = available.get(key);
        if (!column || !isPostgresSqlExportColumn(column)) throw Error('PostgreSQL 目标列已变化或不可写');
        return column;
      });
      const mapped = new Set(input.columns), { mode } = input.conflict;
      if (!key.columns.every(column => mapped.has(column))) throw Error('匹配键的所有列都需要映射');
      if (mode !== 'skip-existing' && !columns.some(column => isPostgresImportUpdateColumn(column, key)))
        throw Error('没有可更新的已映射非匹配键列');
      const required = mode === 'update-existing' ? undefined : relation.columns.find(column => !column.generated && !column.nullable && !column.defaultValue && !mapped.has(column.key));
      if (required) throw Error('必需字段尚未映射：' + required.name);
      const keys = key.columns.map(column => available.get(column)!.name), values: unknown[] = [];
      const tuples = input.rows.map(row => '(' + row.map((value, index) => {
        const column = columns[index];
        if (column.identityAlways) {
          // 标识列可显式写入暂存表；事务新增时使用 OVERRIDING SYSTEM VALUE。
          if (value.mode !== 'text') throw Error('标识列需要明确的非空数字：' + column.name);
          return '$' + values.push(value.value);
        }
        return fieldExpression({ column: column.key, value }, relation, values).expression;
      }).join(', ') + ')').join(', ');
      const token = randomUUID(), confirmation = postgresRecordMatchConfirmation(input), expiresAt = Math.min(snapshot.expires, Date.now() + 5 * 60_000);
      snapshot.preview = { token, expires: expiresAt, writes: [],
        recordMatch: { key, mode, confirmation, columns, keys, values, tuples, rowCount: input.rows.length } };
      const statements = postgresImportConflictStatements({ target: only(relation), insertTarget: relation.sql,
        stage: 'pg_temp.' + postgresIdentifier('tabrelio_import_preview'), columns, key, keys, mode,
        ...(mode === 'skip-existing' ? { conflictColumns } : {}) });
      return { previewToken: token, statements: [statements.match, ...[statements.update, statements.insert].filter((sql): sql is string => !!sql)],
        counts: { insert: 0, update: 0, delete: 0 }, recordMatch: { rows: input.rows.length, key, mode, confirmation, expiresAt } };
    } finally { this.active.delete(scope); }
  }

  /** 先将绑定值和非空唯一键交给 PostgreSQL 核验，再锁定目标并执行同一批次。 */
  private async applyRecordMatch(connection: PostgresConnection, original: Relation, table: string, plan: RecordMatchWrite): Promise<PostgresTableOutcome> {
    const target = only(original), request = { mode: plan.mode, keyId: plan.key.id };
    let sent = false, commitAttempted = false;
    try {
      await begin(connection, 'filteredWrite');
      const lock = async (mode: 'ACCESS SHARE' | 'ROW EXCLUSIVE' | 'SHARE ROW EXCLUSIVE') => {
        if ((await connection.query(`LOCK TABLE ${target} IN ${mode} MODE`, undefined, small())).postgresCommand !== 'LOCK')
          throw Error('PostgreSQL 未确认目标表锁');
        const current = await this.recordMatchRelation(connection, table, original);
        return this.recordMatchKey(connection, current, request);
      };
      await lock('ACCESS SHARE');
      const stage = await createPostgresImportStage(connection, target, plan.columns);
      const columns = plan.columns.map(column => postgresIdentifier(column.name)).join(', ');
      sent = true;
      const staged = await connection.query(`INSERT INTO ${stage} (${columns}) VALUES ${plan.tuples}`, plan.values, small());
      if (staged.postgresCommand !== 'INSERT' || staged.affectedRows !== plan.rowCount) throw Error('PostgreSQL 暂存行数不一致');
      await indexPostgresImportStage(connection, stage, plan.keys);
      const skip = plan.mode === 'skip-existing';
      const { conflictColumns } = await lock(skip ? 'ROW EXCLUSIVE' : 'SHARE ROW EXCLUSIVE');
      const counts = await writePostgresImportConflict(connection, { target, insertTarget: original.sql, stage, columns: plan.columns,
        key: plan.key, keys: plan.keys, mode: plan.mode, rows: plan.rowCount, check: () => {}, ...(skip ? { conflictColumns } : {}) });
      commitAttempted = true;
      const completed = await connection.query('COMMIT', undefined, small());
      if (completed.postgresCommand !== 'COMMIT' || !connection.state().transactionKnown || connection.state().transactionOpen)
        throw Error('PostgreSQL 未确认暂存记录提交');
      return { outcome: 'committed', affected: counts.inserted + counts.matchedUpdates, conflictCounts: counts,
        message: `PostgreSQL 已确认提交，新增 ${counts.inserted} 行，匹配更新 ${counts.matchedUpdates} 行，跳过已有 ${counts.skippedExisting} 行，跳过未匹配 ${counts.skippedMissing} 行` };
    } catch (reason) { return this.rollbackWrite(connection, sent, commitAttempted, reason); }
  }

  /** 消费原页及确认过的列映射；只有数据库确认 COMMIT 后才报告导入行数。 */
  async importData(input: PostgresTableImportRequest, connect: Connect, check: () => void, commitStart: () => void): Promise<PostgresTableOutcome> {
    const key = this.key(input);
    if (this.active.has(key)) throw Error('当前 PostgreSQL 表页仍有在途操作');
    const snapshot = this.snapshot(input);
    const { source, conflict } = input;
    const sqliteSource = 'sqliteSnapshot' in source ? source : undefined;
    const batch = 'files' in source;
    const files = batch ? source.files : [source];
    const format = 'format' in input ? input.format : undefined;
    const records = format !== undefined;
    if (batch && (files.length < 2 || files.length > importBatchLimit ||
        new Set(files.map(file => file.path)).size !== files.length ||
        files.some(file => !postgresImportFileRecords(file)))) throw Error('PostgreSQL 批次来源无效，请重新选择文件');
    const orders = files.map(file => postgresImportColumnOrder(source.header, file.header));
    const mappings = input.columns.flatMap((key, index) => key === null ? [] : [{ key, index, name: source.header[index] }]);
    const selected = mappings.map(item => snapshot.relation.columns.find(column => column.key === item.key));
    if (!snapshot.relation.canImport || (sqliteSource ? format !== 'sqlite' :
        format === 'sqlite' || files.some(file => ('options' in file ? file.options.format : undefined) !== format)) ||
        orders.some(order => !order) || input.columns.length !== source.header.length || !selected.length ||
        !records && selected.length !== input.columns.length || new Set(mappings.map(item => item.key)).size !== selected.length ||
        selected.some(column => !column || !isPostgresSqlExportColumn(column)))
      throw Error('目标表或列映射不可导入，请刷新表页并重新核对');
    const columns = selected as PostgresTableColumn[];
    const names = columns.map(column => postgresIdentifier(column.name));
    this.snapshots.delete(key);
    this.active.add(key);
    let receipt: PostgresTableOutcome | undefined;
    try {
      await connect(async connection => {
        let sent = false;
        let commitAttempted = false;
        try {
          check();
          await begin(connection, conflict ? 'filteredWrite' : 'write');
          const target = only(snapshot.relation);
          const lock = async (mode: string) => {
            const locked = await connection.query(`LOCK TABLE ${target} IN ${mode} MODE`, undefined, small());
            if (locked.postgresCommand !== 'LOCK') throw Error('PostgreSQL 未确认目标表锁');
            const relation = await readRelation(connection, input.table);
            if (relation.fingerprint !== snapshot.relation.fingerprint || !relation.canImport)
              throw Error('目标表结构或写入权限已变化，请刷新表页');
            return relation;
          };
          const relation = await lock(conflict ? 'ACCESS SHARE' : 'ROW EXCLUSIVE');
          const chosen = conflict ? (await readPostgresImportKeys(connection, relation)).find(key => key.id === conflict.keyId) : undefined;
          if (conflict && !chosen) throw Error('原匹配键已变化或不可用，请刷新表页并重新选择');
          const keys = chosen?.columns.map(key => columns.find(column => column.key === key)?.name);
          if (keys?.some(name => name === undefined)) throw Error('匹配键的所有列都需要映射');
          if (chosen && conflict?.mode !== 'skip-existing' && !columns.some(column => isPostgresImportUpdateColumn(column, chosen)))
            throw Error('没有可更新的已映射非匹配键列');
          check();
          const stage = chosen ? await createPostgresImportStage(connection, target, columns) : undefined;
          await connection.query("SET LOCAL statement_timeout = '0'", undefined, small());
          let rows = 0;
          const projection = sqliteSource ? mappings.map(({ name }, index) => sqlitePostgresField(name, columns[index].name,
            relation.typeOids[relation.columns.findIndex(column => column.key === columns[index].key)])) : undefined;
          if (sqliteSource && projection) {
            const batches = readSqlitePostgresSnapshot(sqliteSource, mappings.map(mapping => mapping.index), check,
              projection.map(field => field.jsonInput !== undefined));
            sent = true;
            if (stage) {
              const write = await stageMysqlPostgresRows(connection, 0, stage, projection, batches, sqliteSource.records, check);
              await write();
            } else {
              if (!relation.canReadSystemColumns) throw Error('SQLite 传输需要 PostgreSQL 目标表的整表 SELECT 权限以回读写入结果');
              await appendSqlitePostgresRows(connection, relation.sql, projection, batches, sqliteSource.records, check);
            }
            rows = sqliteSource.records;
          } else {
            const fields = mappings.map((item, index) => ({ name: item.name, binary: columns[index].binary }));
            // 每个原生文件保留原 CSV 字节及列序，所有 COPY 共用原事务及冲突暂存表。
            for (const [index, file] of files.entries()) {
              check();
              const parsed = 'options' in file;
              const projection = (parsed ? names : orders[index]!.map(position => names[position])).join(', ');
              const sourceOptions = parsed ? "ENCODING 'UTF8', NULL " + postgresDdlLiteral(postgresRecordCopyNull) :
                'HEADER ' + (file.hasHeader ? 'true' : 'false') + ", ENCODING 'UTF8', DELIMITER " + postgresDdlLiteral(file.delimiter);
              const command = 'COPY ' + (stage ?? relation.sql) + ' (' + projection + ') FROM STDIN WITH (FORMAT CSV, ' + sourceOptions + ')';
              const consume = (stream: Readable) => {
                check(); sent = true;
                return connection.copyIn(command, stream);
              };
              try {
                rows += parsed ? await readPostgresRecordImportSource(file, fields, check, consume) : await readPostgresCopySource(file, consume);
                if (!Number.isSafeInteger(rows)) throw Error('累计导入行数超过可确认范围');
              } catch (reason) {
                if (!batch) throw reason;
                throw Error(`第 ${index + 1} 个文件导入失败。${connection.error(reason).message}`, { cause: reason });
              }
            }
          }
          let counts: PostgresTableOutcome['conflictCounts'];
          if (stage && chosen && conflict && keys) {
            check();
            const names = keys as string[];
            await indexPostgresImportStage(connection, stage, names);
            // 文件及重复键核验完成后才阻止其它事务写入，尽量缩短目标表写锁时间。
            const current = await lock('SHARE ROW EXCLUSIVE');
            if (!(await readPostgresImportKeys(connection, current)).some(key => key.id === chosen.id))
              throw Error('锁定后的匹配键或写入条件已变化，请重新选择');
            const verify = projection ? await captureSqlitePostgresWrites(connection, target, stage, columns, projection,
              chosen, names, conflict.mode, check) : undefined;
            sent = true;
            counts = await writePostgresImportConflict(connection, { target, insertTarget: relation.sql, stage, columns,
              key: chosen, keys: names, mode: conflict.mode, rows, check });
            await verify?.(counts.inserted + counts.matchedUpdates);
          }
          check();
          commitStart();
          commitAttempted = true;
          const completed = await connection.query('COMMIT', undefined, small());
          if (completed.postgresCommand !== 'COMMIT' || !connection.state().transactionKnown || connection.state().transactionOpen)
            throw Error('PostgreSQL 未确认导入提交');
          const summary = sqliteSource ? 'PostgreSQL 已提交 SQLite 数据传输' : 'PostgreSQL 已提交导入' + (batch ? ` ${files.length} 个文件` : '');
          receipt = counts ? { outcome: 'committed', affected: counts.inserted + counts.matchedUpdates, conflictCounts: counts,
            message: `${summary}，新增 ${counts.inserted} 行，匹配更新 ${counts.matchedUpdates} 行，跳过已有 ${counts.skippedExisting} 行，跳过未匹配 ${counts.skippedMissing} 行` } :
            { outcome: 'committed', affected: rows, message: summary + '，共 ' + rows + ' 行' };
        } catch (reason) {
          receipt = await this.rollbackWrite(connection, sent, commitAttempted, reason);
        }
      }, true);
      return receipt!;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      if (receipt) return { ...receipt, message: receipt.message + '；连接收尾异常：' + message };
      return { outcome: 'notSent', affected: 0, message };
    } finally { this.active.delete(key); }
  }

  /** 令牌不能跨标签、库、连接修订或文档使用。 */
  private snapshot(input: Scoped<PostgresTableReleaseInput>, writing = false, allowRetained = false, scopedEdit = false, browsing = false): Snapshot {
    const group = this.snapshots.get(this.key(input));
    const snapshot = group?.current.token === input.pageToken ? group.current : allowRetained ? group?.retained.get(input.pageToken) : undefined;
    const scope = snapshot?.scope;
    if (!snapshot || !scope || snapshot.token !== input.pageToken || snapshot.expires <= Date.now() ||
        scope.connectionId !== input.connectionId || scope.connectionRevision !== input.connectionRevision ||
        scope.database !== input.database || scope.table !== input.table) throw Error('PostgreSQL表页快照已过期或来源变化，请刷新');
    if (writing && !snapshot.writeEligible) throw Error('原表页没有记录修改能力，请刷新');
    if (snapshot.related && (!scopedEdit || !this.relatedCurrent(snapshot.related)))
      throw Error('关联编辑令牌只可用于原记录修改');
    if (snapshot.referenceCurrent) {
      if (!browsing) throw Error('查询原记录的外键令牌只可用于关联浏览');
      snapshot.referenceCurrent();
    } else if (snapshot.recordServerCheck && !scopedEdit) throw Error('原记录编辑令牌只可用于原记录修改');
    return snapshot;
  }

  /** 外键目录和候选只读，返回前再次核对当前页，不能借已经翻走的表页回包。 */
  async references(input: Scoped<PostgresTableReferenceInput>, connect: Connect): Promise<PostgresTableReferenceResult> {
    const key = this.key(input);
    if (this.active.has(key)) throw Error('当前 PostgreSQL 表页仍有在途操作');
    const rowIndex = input.parentRow ?? input.childrenRow;
    const browsing = rowIndex !== undefined;
    const original = this.snapshot(input, !browsing, false, false, browsing);
    const source = rowIndex === undefined ? undefined : original.rows[rowIndex];
    const incoming = input.childrenRow !== undefined;
    if (browsing && !source) throw Error('原记录不可定位，请刷新表页');
    if (!browsing && !original.relation.capabilities.insert && !original.relation.capabilities.update)
      throw Error('原表页不支持写入外键字段');
    const result = await connect(async connection => {
      await begin(connection, 'page');
      await original.recordServerCheck?.(connection);
      const relation = await readRelation(connection, input.table);
      if (relation.fingerprint !== original.relation.fingerprint) throw Error('原表页结构或权限已变化，请刷新');
      const sourceRow = source && await referenceSource(connection, relation, source, incoming, !!input.lookup || !!original.referenceCurrent);
      const references = await readPostgresTableReferences(connection, relation.oid, relation.columns, input.lookup, sourceRow);
      const reply = await connection.query('COMMIT', undefined, small());
      if (reply.postgresCommand !== 'COMMIT') throw Error('PostgreSQL 外键候选读取未完成');
      return references;
    });
    if (this.active.has(key) || this.snapshot(input, !browsing, false, false, browsing) !== original)
      throw Error('PostgreSQL 原表页已变化，请重新打开外键记录');
    const lookup = input.lookup;
    if (input.relatedTabId && source && lookup) {
      const choice = result.choices.find(item => item.id === lookup.id && item.stamp === lookup.stamp);
      if (!choice || !result.page || (!incoming && !result.page.rows.length)) throw Error('没有可打开的关联记录');
      const table = postgresIdentifier(choice.schema) + '.' + postgresIdentifier(choice.table);
      const { owner, connectionRevision, connectionId, database } = input;
      const target = { owner, connectionRevision, connectionId, database, table, tabId: input.relatedTabId };
      const now = Date.now(), relatedKey = this.key(target);
      for (const [id, scope] of this.related) if (scope.expires <= now) this.related.delete(id);
      if (this.related.has(relatedKey) || this.related.size >= 128) throw Error('关联表页已存在或达到数量上限');
      this.related.set(relatedKey, { target, originTable: input.table, relation: original.relation, row: source,
        incoming, lookup, expires: now + 30 * 60 * 1000, checkServer: original.recordServerCheck });
      return { choices: result.choices, opened: { tabId: target.tabId, table } };
    }
    return result;
  }

  /** 新标签只继承已核准的关联来源，翻页与刷新均重新核对权限、外键和原记录。 */
  async relatedPage(input: Scoped<Extract<PostgresRelatedTableInput, { operation: 'page' }>>,
    connect: Connect): Promise<PostgresRelatedTablePage> {
    return this.useRelated(input, async (scope, key) => {
      this.snapshots.delete(key);
      scope.editSource = undefined;
      const search = scope.incoming ? input.search ?? scope.lookup.search : '';
      const offset = scope.incoming ? input.offset : 0;
      const result = await connect(async connection => {
        await begin(connection, 'page');
        const { relation, source } = await this.relatedOrigin(connection, scope);
        const target = await readRelation(connection, scope.target.table);
        const capture = target.canReadSystemColumns && target.capabilities.update;
        const lookup = { ...scope.lookup, search, offset };
        const { choices, page, versions } = await readPostgresTableReferences(connection, relation.oid, relation.columns, lookup, source, true, capture);
        const choice = choices.find(item => item.id === lookup.id && item.stamp === lookup.stamp);
        if (!choice || !page) throw Error('原关联已变化，请重新打开');
        // 关联结果按键列优先展示。编辑摘要必须恢复目标表的字段序，与普通记录核对保持一致。
        const byName = new Map(page.columns.map(column => [column.name, column.key]));
        const rows = versions?.length && target.columns.every(column => byName.has(column.name)) ? versions.map((version, index) => {
          const data = Object.fromEntries(target.columns.map(column => [column.key, page.rows[index][byName.get(column.name)!]]));
          return { ...version, digest: digest(data), key: digest(target.columns.filter(column => column.primary).map(column => data[column.key])) };
        }) : undefined;
        const reply = await connection.query('COMMIT', undefined, small());
        if (reply.postgresCommand !== 'COMMIT') throw Error('PostgreSQL 关联记录读取未完成');
        return { page, incoming: scope.incoming, constraint: choice.name, offset, search, target, rows };
      });
      const { target, rows, ...page } = result;
      if (!this.relatedCurrent(scope)) throw Error('关联表页已失效，请从源记录重新打开');
      if (!rows) return page;
      const editToken = randomUUID();
      scope.editSource = { token: editToken, relation: target, rows };
      return { ...page, editToken };
    });
  }

  /** 关联页只为用户明确选中的一行签发更新快照，沿用普通记录预览和事务。 */
  async relatedEdit(input: Scoped<Extract<PostgresRelatedTableInput, { operation: 'edit' }>>, connect: Connect): Promise<PostgresTablePage> {
    return this.useRelated(input, async (scope, key) => {
      const source = scope.editSource, original = source?.rows[input.row];
      if (!source || source.token !== input.pageToken || !original) throw Error('关联记录已过期，请刷新后编辑');
      const { relation, row } = await connect(async connection => {
        await begin(connection, 'page');
        await this.verifyRelated(connection, scope);
        const relation = await readRelation(connection, input.table, { headerComments: true, enumHints: true });
        if (!relation.capabilities.update || relation.fingerprint !== source.relation.fingerprint)
          throw Error('关联目标结构或编辑权限已变化，请刷新');
        const row = await readOriginalRow(connection, relation, original);
        const reply = await connection.query('COMMIT', undefined, small());
        if (reply.postgresCommand !== 'COMMIT') throw Error('PostgreSQL 关联记录读取未完成');
        return { relation, row };
      });
      if (!this.relatedCurrent(scope)) throw Error('关联表页已失效，请从源记录重新打开');
      const now = Date.now(), pageToken = randomUUID(), capabilities = { ...noWrites, update: true };
      for (const [id, group] of this.snapshots) if (group.current.expires <= now) this.snapshots.delete(id);
      if (!this.snapshots.has(key) && this.snapshots.size >= 128) throw Error('PostgreSQL表页快照已满，请关闭空闲表标签');
      this.snapshots.set(key, { current: {
        scope: scope.target, token: pageToken, expires: scope.expires, relation: { ...relation, capabilities },
        rows: [original], options: {}, writeEligible: true, related: scope,
      }, retained: new Map() });
      return { pageToken, columns: relation.columns, rows: [row], order: 'primary', relationKind: relation.kind,
        hasNext: false, truncated: false, capabilities };
    });
  }

  private relatedCurrent(scope: RelatedScope): boolean {
    return this.related.get(this.key(scope.target)) === scope && scope.expires > Date.now();
  }

  private async useRelated<T>(input: Scoped<PostgresTableTarget>, work: (scope: RelatedScope, key: string) => Promise<T>): Promise<T> {
    const key = this.key(input), scope = this.related.get(key);
    if (!scope || !this.relatedCurrent(scope) || scope.target.table !== input.table || scope.target.connectionId !== input.connectionId ||
        scope.target.connectionRevision !== input.connectionRevision || scope.target.database !== input.database)
      throw Error('关联表页已失效，请从源记录重新打开');
    if (this.active.has(key)) throw Error('当前 PostgreSQL 表页仍有在途操作');
    this.active.add(key);
    try { return await work(scope, key); }
    finally { this.active.delete(key); }
  }

  private async relatedOrigin(connection: PostgresConnection, scope: RelatedScope) {
    await scope.checkServer?.(connection);
    const relation = await readRelation(connection, scope.originTable);
    if (relation.fingerprint !== scope.relation.fingerprint) throw Error('关联来源结构或权限已变化，请重新打开');
    return { relation, source: await referenceSource(connection, relation, scope.row, scope.incoming, true) };
  }

  /** 核对外键及原行版本即可确认范围。目标行的原值由普通编辑事务单独加锁复核。 */
  private async verifyRelated(connection: PostgresConnection, scope: RelatedScope): Promise<void> {
    if (!this.relatedCurrent(scope)) throw Error('关联表页已失效，请从源记录重新打开');
    const { relation, source } = await this.relatedOrigin(connection, scope);
    const { choices } = await readPostgresTableReferences(connection, relation.oid, relation.columns, undefined, source);
    if (!choices.some(choice => choice.id === scope.lookup.id && choice.stamp === scope.lookup.stamp) || !this.relatedCurrent(scope))
      throw Error('原关联已变化，请重新打开');
  }

  closeRelated(input: Scoped<PostgresTableTarget>): null {
    const key = this.key(input), scope = this.related.get(key);
    if (scope?.target.connectionId === input.connectionId && scope.target.database === input.database && scope.target.table === input.table) {
      this.related.delete(key);
      if (this.snapshots.get(key)?.current.related === scope) this.snapshots.delete(key);
    }
    return null;
  }

  /** 字段只读任务复用原表页范围，读前核对列目录，读后拒绝已撤销的原页。 */
  private async readColumn<T>(input: Scoped<PostgresTableColumnReadInput>, connect: Connect,
    read: (connection: PostgresConnection, relation: Relation, column: PostgresTableColumn, options: Snapshot['options']) => Promise<T>): Promise<T> {
    const original = this.snapshot(input);
    const key = this.key(input);
    if (this.active.has(key)) throw Error('当前 PostgreSQL 表页仍有在途操作');
    this.active.add(key);
    try {
      const result = await connect(async connection => {
        await begin(connection, 'page');
        const relation = await readRelation(connection, input.table);
        if (relation.fingerprint !== original.relation.fingerprint) throw Error('原表页结构或权限已变化，请刷新');
        const column = relation.columns.find(item => item.key === input.column);
        if (!column) throw Error('原表页字段已变化，请刷新');
        const output = await read(connection, relation, column, original.options);
        const completed = await connection.query('COMMIT', undefined, small());
        if (completed.postgresCommand !== 'COMMIT') throw Error('PostgreSQL 字段读取事务未完成');
        return output;
      });
      if (this.snapshot(input) !== original) throw Error('PostgreSQL 原表页已变化，请重新打开字段读取');
      return result;
    } finally { this.active.delete(key); }
  }

  /** 候选沿原表页已应用条件读全范围，原生分组保留列的比较与排序规则。 */
  values(input: Scoped<PostgresTableValuesInput>, connect: Connect): Promise<PostgresTableValues> {
    return this.readColumn(input, connect, async (connection, relation, column, { filter }) => {
      if (!column.valueOptions) throw Error('当前字段不支持按不同值筛选');
      if (column.type === 'real' || column.type === 'double precision') {
        // 改精度会影响已应用的文字筛选。服务端启用舍入时拒绝生成可能失真的候选。
        if (!await hasPostgresRoundtripFloatText(connection)) throw Error('服务器浮点文本输出精度不足，无法准确按不同值筛选');
      }
      const name = postgresIdentifier(column.name), args: unknown[] = [input.search];
      const condition = postgresTableCondition(filter, field => columnIdentifier(relation, field), value => '$' + args.push(value));
      const maximum = postgresTableValueLimits.groups + 1;
      const order = readTableValueOptionsOrder(input.order);
      const frequencyOrder = order === 'value' ? '' : order === 'count-desc' ? 'grouped_values.frequency DESC, ' : 'grouped_values.frequency ASC, ';
      // 窗口计算在原代表值搜索之后、LIMIT 之前。同一次读取内保留全部匹配行和分组数。
      const totals = input.distribution ? ', (pg_catalog.sum(frequency) OVER ())::text, (pg_catalog.count(*) OVER ())::text' : '';
      // 次数使用原 bigint 排序，搜索与排序覆盖所有分组；同次数沿用原显示顺序。
      const rows = await connection.query(`
        SELECT pg_catalog.left(display, ${FILTER_LIMITS.valueLength + 1}), frequency::text${totals}
        FROM (SELECT pg_catalog.min(${name}::text COLLATE pg_catalog."C") AS display,
                     pg_catalog.count(*) AS frequency
              FROM ${only(relation)} ${condition ? 'WHERE ' + condition : ''}
              GROUP BY ${name}) AS grouped_values
        WHERE $1::text = '' OR pg_catalog.strpos(display, $1) > 0
        ORDER BY ${frequencyOrder}display NULLS FIRST LIMIT ${maximum}
      `, args, { rows: maximum, bytes: 12 * 1024 * 1024 });
      if (rows.truncated) throw Error('PostgreSQL 不同值超过读取预算，请缩小搜索范围');
      const first = rows.rows[0], distribution = input.distribution ?
        valueDistributionSchema.parse({ rows: first ? first.c2 : '0', groups: first ? first.c3 : '0' }) : undefined;
      if (distribution && rows.rows.some(row => row.c2 !== distribution.rows || row.c3 !== distribution.groups))
        throw Error('PostgreSQL 类别分布回包不一致');
      const options = rows.rows.slice(0, postgresTableValueLimits.groups).map(row => {
        const value = row.c0, count = row.c1;
        if ((value !== null && typeof value !== 'string') || typeof count !== 'string' || !/^[1-9]\d{0,18}$/.test(count))
          throw Error('PostgreSQL 不同值回包无效');
        const clipped = value !== null && value.length > FILTER_LIMITS.valueLength;
        return { value: clipped ? Array.from(value).slice(0, 200).join('') : value, count, clipped };
      });
      return assertPostgresValueDistribution({ options, truncated: rows.rows.length > postgresTableValueLimits.groups,
        ...(distribution ? { distribution } : {}),
      }, input.distribution);
    });
  }

  /** 抽样从原表页排序的第一行起算，复用分页补序，聚合前截取已筛选的数据。 */
  private readStatistic<T extends Parameters<typeof statisticsRowCount>[0]>(input: Scoped<PostgresTableStatisticsInput>, connect: Connect,
    read: (connection: PostgresConnection, column: PostgresTableColumn, from: string, args: unknown[]) => Promise<T>) {
    return this.readColumn(input, connect, async (connection, relation, column, options) => {
      const { sampleLimit } = input;
      if (sampleLimit !== undefined) {
        const { sql, args } = readSql(relation, options, undefined, [column]);
        const from = '(' + sql + ' LIMIT $' + args.push(sampleLimit) + ') AS dbark_stat_sample';
        const output = await read(connection, column, from, args);
        assertStatisticsSample(sampleLimit, sampleLimit, statisticsRowCount(output));
        return { ...output, sampleLimit };
      }
      const args: unknown[] = [];
      const condition = postgresTableCondition(options.filter, field => columnIdentifier(relation, field), value => '$' + args.push(value));
      return read(connection, column, only(relation) + (condition ? ' WHERE ' + condition : ''), args);
    });
  }

  /** 概况和两种分布使用独立只读事务及相同的样本范围。 */
  statistics(input: Scoped<PostgresTableStatisticsInput>, connect: Connect) {
    return this.readStatistic(input, connect, readPostgresColumnStatistics);
  }

  histogram(input: Scoped<PostgresTableHistogramInput>, connect: Connect) {
    return this.readStatistic(input, connect,
      (connection, column, from, args) => readPostgresTableHistogram(connection, column, from, args, input.bins));
  }

  calendar(input: Scoped<PostgresTableCalendarInput>, connect: Connect) {
    return this.readStatistic(input, connect,
      (connection, column, from, args) => readPostgresTableCalendar(connection, column, from, args, input.unit));
  }

  /** 先声明游标锁住并复核关系。原生 COPY 使用同一事务中的单条 SELECT 快照。 */
  async exportData(input: Scoped<PostgresTableExportInput>, connect: Connect, check: () => void,
    delimiter: CsvExportDelimiter, consume: (source: ExportSource) => Promise<void>) {
    const key = this.key(input);
    if (this.active.has(key)) throw Error('当前PostgreSQL表页仍有在途操作');
    const snapshot = this.snapshot({ ...input, pageToken: input.exportToken });
    const backup = input.format === 'sql-backup';
    if (backup && snapshot.relation.kind !== 'r') throw Error('整表 SQL 备份只支持普通持久表');
    this.active.add(key);
    try {
      await connect(async connection => {
        check();
        await begin(connection, backup ? 'page' : 'export');
        if (backup) {
          // 在首个快照前锁定真实原表，备份模式固定读取整张表且拒绝被 RLS 静默筛掉的记录。
          await connection.query('LOCK TABLE ONLY ' + snapshot.relation.sql + ' IN ACCESS SHARE MODE', undefined, small());
          await connection.query('SET LOCAL row_security = off', undefined, small());
        }
        const relation = await readRelation(connection, input.table);
        if (relation.fingerprint !== snapshot.relation.fingerprint) throw Error('导出关系结构已变化，请刷新表页');
        const columns = input.columns.map(key => relation.columns.find(column => column.key === key));
        if (columns.some(column => !column)) throw Error('导出列已变化，请刷新表页');
        const selected = columns as PostgresTableColumn[];
        if ((input.format === 'sql' || backup) && (!isPostgresSqlExportRelation(relation.kind) || !selected.every(isPostgresSqlExportColumn)))
          throw Error('SQL 数据脚本只支持表的可插入列，计算生成列由目标表恢复');
        if (backup && selected.length !== relation.columns.filter(isPostgresSqlExportColumn).length)
          throw Error('整表 SQL 备份需要全部可恢复字段');
        const { sql, args } = backup ? {
          sql: 'SELECT ' + selected.map(column => postgresIdentifier(column.name)).join(', ') + ' FROM ' + only(relation), args: [],
        } : readSql(relation, snapshot.options, undefined, selected);
        const declared = await connection.query('DECLARE dbark_table_export NO SCROLL CURSOR FOR ' + sql, args, small(), undefined, 'extended');
        if (declared.postgresCommand !== 'DECLARE') throw Error('PostgreSQL 导出游标未确认');
        const locked = await readRelation(connection, input.table);
        if (locked.fingerprint !== relation.fingerprint) throw Error('游标声明后关系已变化，请刷新表页');
        if (input.format === 'copy') {
          // 大文件可持续读取超过普通表页时限，连接仍可由导出任务取消。
          await connection.query("SET LOCAL statement_timeout = '0'", undefined, small());
          const query = readSql(relation, snapshot.options, undefined, selected, true).sql;
          const command = 'COPY (' + query + ') TO STDOUT WITH (FORMAT CSV, HEADER true, ENCODING \'UTF8\', DELIMITER ' +
            postgresDdlLiteral(delimiter) + ')';
          await consume({ kind: 'copy', write: sink => connection.copyOut(command, sink) });
        } else {
          const backupSql = backup ? await readPostgresTableBackup(connection, input.table, relation.oid) : undefined;
          const replay = input.format === 'sql' || backup ? {
            table: relation.sql, settings: await readPostgresSqlExportSettings(connection), backup: backupSql,
          } : undefined;
          await consume({ kind: 'cursor', columns: selected, rows: readExportCursor(connection, selected, check), replay });
        }
        check();
        const closed = await connection.query('CLOSE dbark_table_export', undefined, small());
        if (closed.postgresCommand !== 'CLOSE') throw Error('PostgreSQL 导出游标未关闭');
        const completed = await connection.query('COMMIT', undefined, small());
        if (completed.postgresCommand !== 'COMMIT' || !connection.state().transactionKnown || connection.state().transactionOpen)
          throw Error('PostgreSQL 导出读取未完成');
      });
    } finally { this.active.delete(key); }
  }

  /** 保存与预览使用同一原页及变更校验，文件捕获不会签发提交令牌。 */
  private planDraft(input: Scoped<PostgresTablePreviewInput>) {
    if (this.active.has(this.key(input))) throw Error('当前PostgreSQL表页仍有在途操作');
    const snapshot = this.snapshot(input, false, false, true), relation = snapshot.relation;
    if (snapshot.recordServerCheck) {
      const operation = relation.capabilities.insert ? 'insert' : relation.capabilities.delete ? 'delete' : 'update';
      if ((operation !== 'update' && input.changes.length !== (snapshot.rows.length || 1)) ||
          input.changes.some(change => change.kind !== operation || (change.kind !== 'insert' && !snapshot.rows[change.row]) ||
            (change.pageToken && change.pageToken !== input.pageToken)))
        throw Error('PostgreSQL 原记录操作必须与本次核验的操作和行范围一致');
    }
    const counts = { insert: 0, update: 0, delete: 0 };
    const sources = new Map<string, Snapshot>();
    const keys = new Set<string>(), tids = new Set<string>();
    const writes: Write[] = input.changes.map((change, index) => {
      const pageToken = change.pageToken ?? input.pageToken;
      let source = sources.get(pageToken);
      if (!source) {
        source = this.snapshot({ ...input, pageToken }, true, true, true);
        if (source.relation.fingerprint !== relation.fingerprint) throw Error('原页关系结构或权限已变化');
        sources.set(pageToken, source);
      }
      if (!relation.capabilities[change.kind]) throw Error('此PostgreSQL关系不支持该记录操作');
      const values: unknown[] = [];
      const fields = change.kind === 'delete' ? [] : change.fields.map(field => fieldExpression(field, relation, values));
      counts[change.kind]++;
      if (change.kind === 'insert') {
        const sql = 'INSERT INTO ' + relation.sql + (fields.length
          ? ' (' + fields.map(field => field.column).join(', ') + ') VALUES (' + fields.map(field => field.expression).join(', ') + ')'
          : ' DEFAULT VALUES');
        // 查询副本与核验后的原行一一对应。原行仅供事务预检，不参与 INSERT。
        const original = snapshot.recordServerCheck ? source.rows[index] : undefined;
        return { kind: change.kind, sql, values, ...(original ? { original } : {}) };
      }
      const original = source.rows[change.row];
      if (!original) throw Error('待修改的原行已失效');
      if (keys.has(original.key) || tids.has(original.tid)) throw Error('同一原记录只允许一个草稿动作');
      keys.add(original.key); tids.add(original.tid);
      const predicate = rowPredicate(values, original);
      const sql = change.kind === 'delete'
        ? 'DELETE FROM ' + only(relation) + ' WHERE ' + predicate
        : 'UPDATE ' + only(relation) + ' SET ' + fields.map(field => field.column + ' = ' + field.expression).join(', ') + ' WHERE ' + predicate;
      return { kind: change.kind, sql, values, original };
    });
    return { snapshot, counts, writes, sources };
  }

  captureDraft(input: Scoped<PostgresTablePreviewInput> & { endpoint: string }): PostgresDraftDocument {
    const { snapshot, sources, writes } = this.planDraft(input);
    if (!snapshot.window || snapshot.related) throw Error('只能保存普通 PostgreSQL 表页的草稿');
    const groups = [...sources.values()];
    const indexes = new Map(groups.map((source, index) => [source.token, index]));
    return postgresDraftSchema.parse({
      version: 1, kind: 'tabrelio.postgresql.tableDraft',
      target: { connectionId: input.connectionId, database: input.database, table: input.table },
      endpoint: input.endpoint, relation: snapshot.relation.fingerprint, view: { ...snapshot.window, ...snapshot.options },
      groups: groups.map(source => source.window),
      entries: input.changes.map(({ pageToken, ...change }, index) => {
        const original = writes[index].original;
        return { group: indexes.get(pageToken ?? snapshot.token), change,
          ...(original ? { original: { tid: original.tid, version: original.version, tableOid: original.tableOid, digest: original.digest } } : {}) };
      }),
    });
  }

  /** 预览只签发服务端构建的语句，不执行写入或读取渲染器提供的SQL。 */
  preview(input: Scoped<PostgresTablePreviewInput>): PostgresTablePreview {
    const { snapshot, counts, writes, sources } = this.planDraft(input);
    const token = randomUUID();
    snapshot.preview = { token, expires: Math.min(Date.now() + 5 * 60 * 1000, ...Array.from(sources.values(), source => source.expires)), writes };
    return { previewToken: token, statements: writes.map(write => write.sql), counts };
  }

  async previewFilteredUpdate(input: Scoped<PostgresFilteredUpdateInput>, connect: Connect): Promise<PostgresTablePreview> {
    const { connectionId, database, table, tabId, pageToken } = input;
    const { fields } = postgresFilteredUpdateSchema.parse({ connectionId, database, table, tabId, pageToken, fields: input.fields });
    return this.previewFilteredWrite(input, { kind: 'update', fields }, connect);
  }

  previewFilteredDelete(input: Scoped<PostgresTableReleaseInput>, connect: Connect): Promise<PostgresTablePreview> {
    return this.previewFilteredWrite(input, { kind: 'delete' }, connect);
  }

  /** 只用原页已应用的筛选计算预览。完整匹配的行版本和写入语句保留在一次性凭据中。 */
  private async previewFilteredWrite(input: Scoped<PostgresTableReleaseInput>, write: FilteredWrite, connect: Connect): Promise<PostgresTablePreview> {
    const snapshot = this.snapshot(input, true);
    const key = this.key(input), { relation, options } = snapshot;
    if (this.active.has(key)) throw Error('当前 PostgreSQL 表页仍有在途操作');
    const verb = write.kind === 'update' ? '更新' : '删除';
    if (relation.kind !== 'r' || !relation.capabilities[write.kind] || !relation.canReadSystemColumns || !isPostgresTableFiltered(options.filter))
      throw Error(`按筛选${verb}需要已应用筛选的可写普通表及主键`);
    const values: string[] = [], writeValues: unknown[] = [];
    const condition = postgresTableCondition(options.filter, name => columnIdentifier(relation, name), value => '$' + values.push(value));
    if (!condition) throw Error(`请先应用筛选再批量${verb}`);
    const assignments = write.kind === 'update' ? write.fields.map(field => {
      const column = relation.columns.find(item => item.key === field.column);
      if (!column || !isPostgresFilteredUpdateColumn(column)) throw Error('按筛选更新不能写主键或生成列');
      const { column: name, expression } = fieldExpression(field, relation, writeValues);
      return `${name} = ${expression}`;
    }).join(', ') : '';
    const operation = write.kind === 'update' ? `UPDATE ${only(relation)} SET ${assignments}` : `DELETE FROM ${only(relation)}`;
    const matchSql = `SELECT ctid::text, xmin::text FROM ${only(relation)} WHERE ${condition} LIMIT ${postgresFilteredWriteMaxRows + 1}`;
    snapshot.preview = undefined;
    this.active.add(key);
    try {
      const match = await connect(async connection => {
        await begin(connection, 'page');
        if ((await readRelation(connection, input.table)).fingerprint !== relation.fingerprint) throw Error('原表结构或权限已变化，请刷新');
        const result = await filteredWriteVersions(connection, matchSql, values);
        if ((await connection.query('COMMIT', undefined, small())).postgresCommand !== 'COMMIT') throw Error(`按筛选${verb}预览事务未完成`);
        return result;
      });
      if (this.snapshot(input, true) !== snapshot) throw Error('原表页已变化，请重新预览');
      const count = match.positions.length;
      if (!count) throw Error('当前筛选没有匹配记录');
      const sql = `${operation} WHERE ctid = ANY($${writeValues.push(match.positions)}::tid[])`;
      const token = randomUUID();
      snapshot.preview = { token, expires: Math.min(snapshot.expires, Date.now() + 5 * 60 * 1000),
        writes: [{ kind: write.kind, sql, values: writeValues }], filtered: { sql: matchSql, values, signature: match.signature, count } };
      const scope = { condition, parameters: values };
      const counts = { insert: 0, update: 0, delete: 0, [write.kind]: count };
      return { previewToken: token, statements: [sql], counts,
        ...(write.kind === 'update' ? { filteredUpdate: { ...scope, fields: write.fields } } : { filteredDelete: scope }) };
    } finally { this.active.delete(key); }
  }

  /** 先消费预览。只有确认回滚且原页仍有效时，才保留跨页草稿引用的快照。 */
  async apply(input: Scoped<PostgresTableApplyInput>, connect: Connect): Promise<PostgresTableOutcome> {
    const key = this.key(input);
    if (this.active.has(key)) throw Error('当前PostgreSQL表页仍有在途操作');
    const snapshot = this.snapshot(input, false, false, true), preview = snapshot.preview;
    if (!preview || preview.token !== input.previewToken || preview.expires <= Date.now()) throw Error('PostgreSQL提交预览已失效');
    if (input.confirmedRows !== preview.filtered?.count) throw Error('确认行数与按筛选操作的预览不一致');
    if (input.confirmedTarget !== preview.recordMatch?.confirmation) throw Error('确认名称与 PostgreSQL 匹配写入目标不一致');
    const group = this.snapshots.get(key);
    snapshot.preview = undefined;
    this.active.add(key);
    let receipt: PostgresTableOutcome | undefined;
    const trace = input.includeWriteTrace ? new TableWriteTraceCapture() : undefined;
    let draftsRetained = false;
    try {
      try {
        await connect(async connection => {
          receipt = preview.recordMatch ? await this.applyRecordMatch(connection, snapshot.relation, input.table, preview.recordMatch) :
            await this.applyTransaction(connection, snapshot.relation, input.table, preview.writes,
              snapshot.related, preview.filtered, undefined, snapshot.recordServerCheck, trace);
        }, true);
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : String(reason);
        receipt = receipt
          ? { ...receipt, message: receipt.message + '；连接收尾异常：' + message }
          : { outcome: 'notSent', affected: 0, message };
      }
      draftsRetained = receipt?.outcome === 'rolledBack' && this.snapshots.get(key) === group && preview.expires > Date.now();
      const captured = trace?.snapshot();
      return { ...receipt!, ...(draftsRetained ? { draftsRetained: true as const } : {}), ...(captured ? { writeTrace: captured } : {}) };
    } finally {
      if (!draftsRetained && this.snapshots.get(key) === group) this.snapshots.delete(key);
      this.active.delete(key);
    }
  }

  /** 只使用可信原行版本和冻结的来源值编译绑定参数。 */
  private compileSyncGroup({ evidence, table, rows }: PostgresSyncGroup): WriteGroup {
    const { relation, partition } = evidence;
    const fields = evidence.mappedKeys ? evidence.columns.map(name => relation.columns.find(column => column.name === name)!) : relation.columns;
    const positions = fields.map(column => evidence.columns.indexOf(column.name));
    const project = (row: CellValue[]) => Object.fromEntries(fields.map((_, index) => ['c' + index, row[positions[index]]]));
    const bind = (value: CellValue) => value && typeof value === 'object' ? Buffer.from(value.base64, 'base64') : value;
    const projection = fields.map(column => postgresIdentifier(column.name)).join(', ');
    const keys = evidence.mappedKeys?.map(name => fields.find(column => column.name === name)!);
    const keyTypes = keys?.map(column => column.type) ?? [];
    const keyPositions = keys?.map(column => evidence.columns.indexOf(column.name)) ?? [];
    const selected: MappedSyncKeys['selected'] = new Map();
    const writes: Write[] = rows.map(({ before, after, version, updateFields }) => {
      if (before && !version) throw Error('PostgreSQL 同步缺少右侧原行版本');
      if (version && partition && !partition.leaves.has(version.tableOid)) throw Error('PostgreSQL 原行不属于所选目标分区');
      const original = before && version ? { ...version, digest: digest(project(before)), key: '' } : undefined;
      if (keys) {
        const row = before ?? after!;
        const values = keyPositions.map(index => row[index]);
        selected.set(tableDataKey(values, keyTypes), { values, before: !!before, after: !!after });
      }
      if (!after) {
        if (!original) throw Error('PostgreSQL 同步缺少删除原行');
        const values: unknown[] = [];
        return { kind: 'delete', original, values, sql: 'DELETE FROM ' + only(relation) + ' WHERE ' + rowPredicate(values, original, !!partition) };
      }
      const expected = project(after);
      if (!original) {
        const columns = fields.flatMap((column, index) => isPostgresSqlExportColumn(column) ? [{ column, key: 'c' + index }] : []);
        const names = columns.map(({ column }) => postgresIdentifier(column.name)).join(', ');
        const values = columns.map(({ key }) => bind(expected[key]));
        const override = columns.some(({ column }) => column.identityAlways) ? ' OVERRIDING SYSTEM VALUE' : '';
        return { kind: 'insert', values, expected, sql: 'INSERT INTO ' + relation.sql + ' (' + names + ')' + override +
          ' VALUES (' + values.map((_, index) => '$' + (index + 1)).join(', ') + ') RETURNING ' + projection };
      }
      const previous = project(before!);
      const columns = fields.flatMap((column, index) => {
        const key = 'c' + index;
        if (evidence.mappedKeys?.includes(column.name)) { expected[key] = previous[key]; return []; }
        return !column.generated && digest(previous[key]) !== digest(expected[key]) ? [{ column, key }] : [];
      });
      if (!columns.length) throw Error(keys ? 'PostgreSQL 所选映射差异没有可更新的非键字段' : 'PostgreSQL 所选差异仅涉及数据库生成的值');
      const values: unknown[] = columns.map(({ key }) => bind(expected[key]));
      const assignments = columns.map(({ column }, index) => postgresIdentifier(column.name) + ' = $' + (index + 1));
      // 局部更新保留所有普通字段的回读核对，生成列由右侧用实际输入重新计算。
      const checked = updateFields && fields.flatMap((column, index) => column.generated ? [] : [{ column, key: 'c' + index }]);
      const returning = checked ? checked.map(({ column }) => postgresIdentifier(column.name)).join(', ') : projection;
      const proof = checked ? Object.fromEntries(checked.map(({ key }, index) => ['c' + index, expected[key]])) : expected;
      return { kind: 'update', original, values, expected: proof, updated: columns.map(({ column }) => column.name),
        sql: 'UPDATE ' + only(relation) + ' SET ' + assignments.join(', ') +
          ' WHERE ' + rowPredicate(values, original, !!partition) + ' RETURNING ' + returning };
    });
    // 同批先删除已选的旧行，释放其唯一键后再更新和插入。全部仍在同一事务中。
    const order = { delete: 0, update: 1, insert: 2 };
    writes.sort((a, b) => order[a.kind] - order[b.kind]);
    return { expected: relation, table, writes, partition,
      ...(keys ? { mapped: { columns: evidence.columns, keys: { columns: keys, selected } } } : {}) };
  }

  /** 审阅保留提交计划中的行版本条件和原始绑定值。 */
  reviewSyncGroups(groups: readonly PostgresSyncGroup[]): DataSyncSqlReviewGroup[] {
    return groups.map(group => {
      const { expected, writes } = this.compileSyncGroup(group);
      return { table: expected.sql, statements: writes.map(({ sql, values }) => ({ sql, parameters: values })) };
    });
  }

  synchronize(evidence: PostgresSyncEvidence, table: string, rows: PostgresSyncRow[], connect: Connect,
    configure: (connection: PostgresConnection) => Promise<void>): Promise<PostgresTableOutcome> {
    return this.synchronizeBatch([{ evidence, table, rows }], connect, configure);
  }

  /** 所有右侧关系复用同一独占连接与事务。锁顺序只由目录限定名决定。 */
  async synchronizeBatch(groups: PostgresSyncGroup[], connect: Connect, configure: (connection: PostgresConnection) => Promise<void>): Promise<PostgresTableOutcome> {
    let receipt: PostgresTableOutcome | undefined;
    try {
      requireDistinctPostgresSyncTargets(groups);
      const writes = groups.map(group => this.compileSyncGroup(group));
      const lockName = (group: WriteGroup) => group.partition?.lockTable ?? group.expected.sql;
      writes.sort((a, b) => lockName(a) < lockName(b) ? -1 : lockName(a) > lockName(b) ? 1 : 0);
      await connect(async connection => {
        receipt = await this.applyTransactionGroups(connection, writes, undefined, undefined, configure);
      }, true);
      return receipt!;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      return receipt ? { ...receipt, message: receipt.message + '，连接收尾异常：' + message } :
        { outcome: 'notSent', affected: 0, message };
    }
  }

  /** 提交回执以实际命令标签及空闲状态为准，断线时保留未知终态。 */
  private async applyTransaction(connection: PostgresConnection, expected: Relation, table: string, writes: Write[],
    related?: RelatedScope, filtered?: FilteredWriteMatch, synchronize?: (connection: PostgresConnection) => Promise<void>,
    checkSearchServer?: (connection: PostgresConnection) => Promise<void>, trace?: TableWriteTraceCapture): Promise<PostgresTableOutcome> {
    return this.applyTransactionGroups(connection, [{ expected, table, writes }], related, filtered, synchronize, checkSearchServer, trace);
  }

  private async applyTransactionGroups(connection: PostgresConnection, groups: WriteGroup[],
    related?: RelatedScope, filtered?: FilteredWriteMatch, synchronize?: (connection: PostgresConnection) => Promise<void>,
    checkSearchServer?: (connection: PostgresConnection) => Promise<void>, trace?: TableWriteTraceCapture): Promise<PostgresTableOutcome> {
    let activeTable: string | undefined;
    let sent = false;
    let commitAttempted = false;
    try {
      // 等锁期间可能有事务提交。显式使用读已提交，锁后的复核才能取得新快照。
      await begin(connection, filtered || synchronize ? 'filteredWrite' : 'write', trace);
      if (synchronize) await synchronize(connection);
      if (checkSearchServer) await checkSearchServer(connection);
      // 首条 DML 前核对全部表的写权限、目录、侧效应与原行。
      for (const { expected, table, writes, mapped, partition } of groups) {
        if (groups.length > 1) activeTable = expected.sql;
        const current = await readRelation(connection, table);
        if (current.fingerprint !== expected.fingerprint || current.sql !== expected.sql) throw Error('关系结构或权限已变化，请重新读取');
        // 筛选集合复核和写入期间阻止其他事务增删改，避免新匹配行在核对后进入原范围。
        await connection.query('LOCK TABLE ' + (partition?.lockTable ?? only(current)) +
          (filtered || synchronize ? ' IN SHARE ROW EXCLUSIVE MODE' : ' IN ROW EXCLUSIVE MODE'), undefined, small());
        const locked = await readRelation(connection, table, { partitionSync: !!partition });
        const capabilities = synchronize ? locked.syncCapabilities : locked.capabilities;
        if (locked.fingerprint !== expected.fingerprint || writes.some(write => !capabilities[write.kind])) {
          throw Error('锁定后的关系结构或权限已变化，请重新读取');
        }
        if (partition) {
          const actual = await readPostgresPartitionSyncScope(connection, locked);
          if (!actual || actual.lockTable !== partition.lockTable || actual.stamp !== partition.stamp)
            throw Error('目标分区树已变化，整批未写入，请重新比较');
        }
        if (synchronize) {
          // 自定义触发器可能写入其它记录，且本事务必须使用正常的系统外键检查。
          const members = partition?.members ?? [locked.oid];
          const effects = await connection.query(`SELECT
            EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid=ANY($1::oid[]) AND NOT tgisinternal AND tgenabled<>'D'),
            pg_catalog.current_setting('session_replication_role')='origin' AND NOT EXISTS (
              SELECT FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_constraint f ON f.oid=t.tgconstraint
              WHERE t.tgrelid=ANY($2::oid[]) AND f.contype='f' AND t.tgenabled NOT IN ('O','A')
            )`, [members, [...members, ...(partition?.ancestors ?? [])]], { rows: 1, bytes: 1024 });
          if (effects.rows[0]?.c0 !== 'f') throw Error('右侧表有启用的触发器，整批未写入');
          if (effects.rows[0]?.c1 !== 't') throw Error('目标外键检查未正常启用，整批未写入');
        }
        if (mapped) await verifyMappedSyncKeys(connection, locked, mapped.keys, 'before');
        const projection = (mapped?.columns ?? locked.columns.map(column => column.name)).map(postgresIdentifier).join(', ');
        for (const { original, kind } of writes) if (original) {
          const args: unknown[] = [];
          // 复制使用预览时冻结的值，原行只做写入前复核。仅有 DELETE 权限时由 DELETE
          // 自己加行锁，版本在预检后变化会使影响行数为零并回滚整批。
          const rowLock = kind === 'insert' || kind === 'delete' && !capabilities.update ? '' : ' FOR UPDATE';
          const row = await connection.query('SELECT ' + projection + ' FROM ' + only(locked) +
            ' WHERE ' + rowPredicate(args, original, !!partition) + rowLock, args, { rows: 2, bytes: 8 * 1024 * 1024 });
          if (row.truncated || row.rows.length !== 1 || digest(row.rows[0]) !== original.digest) {
            throw Error('原记录已被修改、删除或替换，整批未写入，请刷新');
          }
        }
      }
      if (related) await this.verifyRelated(connection, related);
      if (filtered) {
        const match = await filteredWriteVersions(connection, filtered.sql, filtered.values);
        if (match.signature !== filtered.signature) throw Error('筛选匹配集合或原行版本已变化，整批未写入，请重新预览');
      }
      let ordered = groups;
      if (synchronize) {
        activeTable = undefined;
        const plan = await planPostgresSyncForeignKeys(connection, groups.map(({ expected, partition, writes }) => ({
          members: partition?.members ?? [expected.oid], ancestors: partition?.ancestors ?? [], partitioned: !!partition,
          deleted: writes.some(write => write.kind === 'delete'), updated: new Set(writes.flatMap(write => write.updated ?? [])),
        })));
        if (plan.defer) await connection.query('SET CONSTRAINTS ALL DEFERRED', undefined, small());
        const childFirst = [...plan.order].reverse();
        const onlyWrites = (slots: number[], deleting: boolean) => slots.map(slot => ({ ...groups[slot],
          writes: groups[slot].writes.filter(write => (write.kind === 'delete') === deleting) }));
        ordered = [
          ...onlyWrites(childFirst.filter(slot => !plan.lateDeletes.has(slot)), true),
          ...onlyWrites(plan.order, false),
          ...onlyWrites(childFirst.filter(slot => plan.lateDeletes.has(slot)), true),
        ];
      }
      for (const { expected, writes } of ordered) {
        if (groups.length > 1) activeTable = expected.sql;
        for (const write of writes) {
          sent = true;
          trace?.record(write.sql);
          const result = await connection.query(write.sql, write.values, write.expected ? { rows: 1, bytes: 8 * 1024 * 1024 } : small());
          if (write.expected && (result.truncated || result.rows.length !== 1 || digest(result.rows[0]) !== digest(write.expected)))
            throw Error('PostgreSQL 写入回读值与左侧快照不一致');
          if (result.postgresCommand !== write.kind.toUpperCase() || result.affectedRows !== (filtered?.count ?? 1))
            throw Error(filtered ? '数据库确认的影响行数与筛选预览不一致' : '数据库未确认该语句恰好影响一行');
        }
      }
      if (synchronize) {
        activeTable = undefined;
        await connection.query('SET CONSTRAINTS ALL IMMEDIATE', undefined, small());
      }
      for (const { expected, mapped } of groups) if (mapped) {
        if (groups.length > 1) activeTable = expected.sql;
        await verifyMappedSyncKeys(connection, expected, mapped.keys, 'after');
      }
      activeTable = undefined;
      commitAttempted = true;
      trace?.record('COMMIT');
      const result = await connection.query('COMMIT', undefined, small());
      if (result.postgresCommand !== 'COMMIT' || !connection.state().transactionKnown || connection.state().transactionOpen) {
        throw Error('PostgreSQL未确认提交');
      }
      return { outcome: 'committed', affected: filtered?.count ?? groups.reduce((count, group) => count + group.writes.length, 0), message: 'PostgreSQL已确认整批提交' };
    } catch (reason) {
      const outcome = await this.rollbackWrite(connection, sent, commitAttempted, reason, trace);
      return activeTable ? { ...outcome, message: activeTable + '：' + outcome.message } : outcome;
    }
  }

  /** COMMIT 发出后，单凭连接已空闲无法确定这批写入的结果。 */
  private async rollbackWrite(connection: PostgresConnection, sent: boolean, commitAttempted: boolean, reason: unknown, trace?: TableWriteTraceCapture): Promise<PostgresTableOutcome> {
    const message = connection.error(reason).message;
    if (!sent) return { outcome: 'notSent', affected: 0, message };
    const state = connection.state();
    if (!state.transactionKnown || (commitAttempted && !state.transactionOpen))
      return { outcome: 'unknown', affected: 0, message: '提交状态待核对：' + message };
    try {
      if (state.transactionOpen) {
        trace?.record('ROLLBACK');
        const rollback = await connection.query('ROLLBACK', undefined, small());
        if (rollback.postgresCommand !== 'ROLLBACK') throw Error('未收到回滚确认');
      }
      if (!connection.state().transactionKnown || connection.state().transactionOpen) throw Error('回滚状态未知');
      return { outcome: 'rolledBack', affected: 0, message: '整批已回滚：' + message };
    } catch {
      return { outcome: 'unknown', affected: 0, message: '事务终态待核对：' + message };
    }
  }
  /** 释放仅消费同一文档的原页令牌，旧标签销毁不影响后来读取的快照。 */
  release(input: Scoped<PostgresTableReleaseCommandInput>): void {
    const key = this.key(input);
    const snapshot = this.snapshots.get(key)?.current;
    if (snapshot?.token !== input.pageToken || snapshot.scope.connectionId !== input.connectionId) return;
    if (input.previewToken) {
      if (snapshot.preview?.token === input.previewToken && snapshot.scope.connectionRevision === input.connectionRevision &&
          snapshot.scope.database === input.database && snapshot.scope.table === input.table) snapshot.preview = undefined;
    } else this.snapshots.delete(key);
  }

  /** 原表能力也参与连接断开路由，冷打开的表页无需额外缓存密码。 */
  connectionIds(): string[] {
    return [...new Set([...this.snapshots.values()].map(group => group.current.scope.connectionId)
      .concat([...this.related.values()].map(scope => scope.target.connectionId)))];
  }

  /** 断开或修改传输配置后撤销该连接的全部待提交预览。 */
  clear(connectionId: string): void {
    for (const [key, group] of this.snapshots) if (group.current.scope.connectionId === connectionId) this.snapshots.delete(key);
    for (const [key, scope] of this.related) if (scope.target.connectionId === connectionId) this.related.delete(key);
  }
}

/** 每次读取有界行批，消费完才取下一批，任何截断都使整份文件失败。 */
export async function* readExportCursor(connection: PostgresConnection, columns: PostgresTableColumn[], check: () => void) {
  for (;;) {
    check();
    const batch = await connection.query('FETCH FORWARD 64 FROM dbark_table_export', undefined, { rows: 64, bytes: 64 * 1024 * 1024 });
    if (batch.postgresCommand !== 'FETCH' || batch.truncated || batch.affectedRows !== batch.rows.length ||
        batch.columns.length !== columns.length || batch.columns.some((column, i) => column.name !== columns[i].name))
      throw Error('PostgreSQL 导出批次不完整或超过大小预算');
    for (const row of batch.rows) {
      check();
      yield batch.columns.map(column => row[column.key]);
    }
    if (batch.rows.length < 64) return;
  }
}
