import { create } from 'zustand';
import type { CellValue, DataRow, QueryResult, ResultColumn, ResultExportData } from '../shared/contracts';
import { copySqliteResultStorage, type SqliteResultStorageCode } from '../shared/sqliteResultStorage';
import { postgresTableLimits, type PostgresImportConflict, type PostgresTableChange, type PostgresTableColumn, type PostgresTablePage, type PostgresTableTarget } from '../shared/postgresTable';
import { ownCell } from './lib';
import { postgresRecordTransferZh as text } from './locales/postgresRecordTransfer.zh-CN';
import { postgresClipboardFieldValue } from './postgresGridPaste';
import { matchImportColumns, type ImportMappingAction } from './importMapping';

export type PostgresTransferTable = Pick<PostgresTableTarget, 'connectionId' | 'database' | 'table'> & { label: string; dialect?: 'postgresql' | 'sqlite' | MysqlTransferDialect };
type MysqlTransferDialect = 'mysql' | 'mariadb';
type PostgresTransferQuery = { connectionId: string; label: string; database?: string; title: string; result: number; truncated: boolean; dialect?: 'sqlite' | MysqlTransferDialect };
export type PostgresTransferSource = PostgresTransferTable | PostgresTransferQuery;
export type PostgresTransferColumn = ResultColumn & { binary?: boolean; position?: number; mixedBinary?: true; automaticType?: string };
export interface PostgresRecordTransfer {
  readonly source: PostgresTransferSource;
  readonly columns: readonly PostgresTransferColumn[];
  readonly rows: readonly ReadonlyMap<string, CellValue>[];
  readonly sqliteStorage?: readonly string[];
}

// 每个窗口只保留一批有界快照。原值不进入持久化状态或系统剪贴板。
export const usePostgresRecordTransfer = create<{ snapshot?: PostgresRecordTransfer }>(() => ({}));

export interface RecordTransferInput {
  readonly snapshot: PostgresRecordTransfer;
  current(): boolean;
}

/** 映射窗口可接收明确选中的独立快照，也可持有原暂存区的准确批次。 */
export function stagedRecordTransferInput(snapshot: PostgresRecordTransfer): RecordTransferInput {
  return { snapshot, current: () => usePostgresRecordTransfer.getState().snapshot === snapshot };
}

/** 一次直接传输不能消费同时存在的另一批暂存记录。 */
export function consumeStagedRecordTransfer(snapshot: PostgresRecordTransfer): void {
  if (usePostgresRecordTransfer.getState().snapshot === snapshot) usePostgresRecordTransfer.setState({ snapshot: undefined });
}

export function samePostgresTransferTable(left: PostgresTransferSource, right: PostgresTransferTable) {
  return 'table' in left && left.connectionId === right.connectionId && left.database === right.database && left.table === right.table;
}

/** 只复制已勾选行的可见字段原值，脱离源表页后仍能核对来源。 */
export function capturePostgresRecordTransfer(
  source: PostgresTransferTable, page: PostgresTablePage, columns: readonly PostgresTableColumn[], selected: ReadonlySet<number>,
): PostgresRecordTransfer {
  if (!page.exportToken || page.truncated || columns.some(column => !page.columns.includes(column))) throw Error(text.stale);
  return captureRows(source, page.rows, columns, [...selected].sort((left, right) => left - right));
}

/** 跨页收集已冻结原值，列目录来自相同收集范围的当前页。 */
export function capturePostgresCollectedTransfer(
  source: PostgresTransferTable, collected: ResultExportData, columns: readonly PostgresTableColumn[],
): PostgresRecordTransfer {
  if (collected.truncated || !matchesTransferColumns(collected, columns)) throw Error(text.stale);
  return captureRows(source, collected.rows, columns, collected.rows.map((_, index) => index));
}

function matchesTransferColumns(selection: ResultExportData, columns: readonly ResultColumn[]): boolean {
  return selection.columns.length === columns.length &&
    columns.every((column, index) => selection.columns[index].key === column.key && selection.columns[index].name === column.name);
}

/** 选行控制器已经冻结显示顺序和可见字段。类型仍由同一绑定的 PostgreSQL 元数据提供。 */
export function capturePostgresQueryTransfer(
  source: Omit<PostgresTransferQuery, 'truncated'>, selected: QueryResult, columns: readonly ResultColumn[],
): PostgresRecordTransfer {
  const fields = queryTransferColumns(selected, columns).map((column, index) => ({
    ...column, type: column.type.toLowerCase(), binary: column.type === 'BYTEA', position: index + 1,
  }));
  const { connectionId, database, label, title, result } = source;
  return captureRows({ connectionId, database, label, title, result, truncated: selected.truncated },
    selected.rows, fields, selected.rows.map((_, index) => index));
}

function queryTransferColumns(selected: QueryResult, columns: readonly ResultColumn[]) {
  if (!selected.rows.length || selected.rows.length > postgresTableLimits.changes ||
      !columns.length || columns.length > postgresTableLimits.fields) throw Error(text.limits);
  if (selected.columns.length !== columns.length ||
      columns.some((column, index) => selected.columns[index].key !== column.key || selected.columns[index].name !== column.name))
    throw Error(text.stale);
  return columns;
}

/** 网络结果的二进制以协议包装为准。整数和定点数自动匹配 numeric，避免假设有符号范围。 */
export function captureMysqlQueryTransfer(
  source: Omit<PostgresTransferQuery, 'truncated' | 'dialect'>, dialect: MysqlTransferDialect,
  selected: QueryResult, columns: readonly ResultColumn[],
): PostgresRecordTransfer {
  const fields = queryTransferColumns(selected, columns).map((column, index): PostgresTransferColumn => {
    const values = selected.rows.map(row => ownCell(row, column.key)).filter(value => value !== null);
    const bytes = values.some(value => typeof value === 'object');
    const mixedBinary = bytes && values.some(value => typeof value !== 'object');
    const type = column.type.toUpperCase();
    const automaticType = !values.length || mixedBinary ? undefined :
      bytes ? (/^(?:BIT|GEOMETRY)$/.test(type) ? undefined : 'bytea') :
      /^(?:TINY|SHORT|INT24|LONG|LONGLONG|DECIMAL|NEWDECIMAL)$/.test(type) ? 'numeric' :
      /^(?:VARCHAR|VAR_STRING|STRING)$/.test(type) ? 'text' : undefined;
    return { ...column, position: index + 1, binary: values.length ? bytes : undefined,
      ...(mixedBinary ? { mixedBinary: true } : {}), automaticType };
  });
  const { connectionId, label, title, result } = source;
  return captureRows({ connectionId, label, title, result, truncated: selected.truncated, dialect },
    selected.rows, fields, selected.rows.map((_, index) => index));
}

/** MySQL／MariaDB 表页快照只带普通可写列，目标 SQLite 或网络表继续复用同一原值传输协议。 */
export function captureMysqlTableTransfer(
  source: Omit<PostgresTransferTable, 'dialect'>, dialect: MysqlTransferDialect,
  selected: ResultExportData, columns: readonly ResultColumn[],
): PostgresRecordTransfer {
  if (!selected.rows.length || selected.rows.length > postgresTableLimits.changes ||
      !matchesTransferColumns(selected, columns))
    throw Error(text.stale);
  const fields = columns.map((column, index): PostgresTransferColumn => {
    const values = selected.rows.map(row => ownCell(row, column.key)).filter(value => value !== null);
    const bytes = values.some(value => typeof value === 'object');
    const mixedBinary = bytes && values.some(value => typeof value !== 'object');
    const type = column.type.toUpperCase();
    const automaticType = !values.length || mixedBinary ? undefined :
      bytes ? (/^(?:BIT|GEOMETRY)$/.test(type) ? undefined : 'bytea') :
      /^(?:TINY|SHORT|INT24|LONG|LONGLONG|DECIMAL|NEWDECIMAL)$/.test(type) ? 'numeric' :
      /^(?:VARCHAR|VAR_STRING|STRING)$/.test(type) ? 'text' : undefined;
    return { ...column, position: index + 1, binary: values.length ? bytes : undefined,
      ...(mixedBinary ? { mixedBinary: true } : {}), automaticType };
  });
  return captureRows({ ...source, dialect, truncated: selected.truncated }, selected.rows, fields, selected.rows.map((_, index) => index));
}

const sqliteTypes = { i: 'INTEGER', r: 'REAL', t: 'TEXT', b: 'BLOB', n: 'NULL' } as const;
const sqliteAutomaticTypes: Partial<Record<SqliteResultStorageCode, string>> = {
  i: 'bigint', r: 'double precision', t: 'text', b: 'bytea',
};

/** SQLite 存储类来自逐格证据，文本数字保持原文，混合字节与标量的列没有安全的统一映射。 */
export function captureSqliteQueryTransfer(
  source: Omit<PostgresTransferQuery, 'truncated' | 'dialect'>, selected: QueryResult,
): PostgresRecordTransfer {
  if (!selected.rows.length || selected.rows.length > postgresTableLimits.changes ||
      !selected.columns.length || selected.columns.length > postgresTableLimits.fields) throw Error(text.limits);
  const storage = copySqliteResultStorage(selected.sqliteStorage, selected.columns, selected.rows);
  const columns = selected.columns.map((column, index): PostgresTransferColumn => {
    const types = [...new Set(storage.rows.map(row => row[index] as SqliteResultStorageCode))].sort();
    const nonNull = types.filter(type => type !== 'n');
    const binary = nonNull.length ? nonNull.includes('b') : undefined;
    return { ...column, type: types.map(type => sqliteTypes[type]).join(' / '), position: index + 1, binary,
      ...(binary && nonNull.length > 1 ? { mixedBinary: true } : {}),
      automaticType: nonNull.length === 1 ? sqliteAutomaticTypes[nonNull[0]] : undefined };
  });
  const { connectionId, database, label, title, result } = source;
  return { ...captureRows({ connectionId, database, label, title, result, truncated: selected.truncated, dialect: 'sqlite' },
    selected.rows, columns, selected.rows.map((_, index) => index)), sqliteStorage: storage.rows };
}

/** SQLite 表页来源保留筛选后当前页的逐格存储类，隐藏列和未勾选行不会进入跨库快照。 */
export function captureSqliteTableTransfer(
  source: Omit<PostgresTransferTable, 'dialect'>, selected: ResultExportData,
  columns: readonly ResultColumn[], storageRows: readonly string[],
): PostgresRecordTransfer {
  if (!selected.rows.length || selected.rows.length > postgresTableLimits.changes ||
      !matchesTransferColumns(selected, columns) ||
      storageRows.length !== selected.rows.length) throw Error(text.stale);
  const storage = copySqliteResultStorage({ version: 1, rows: [...storageRows] }, columns, selected.rows);
  const transferColumns = selected.columns.map((column, index): PostgresTransferColumn => {
    const types = [...new Set(storage.rows.map(row => row[index] as SqliteResultStorageCode))].sort();
    const nonNull = types.filter(type => type !== 'n');
    const binary = nonNull.length ? nonNull.includes('b') : undefined;
    return { ...column, type: types.map(type => sqliteTypes[type]).join(' / '), position: index + 1, binary,
      ...(binary && nonNull.length > 1 ? { mixedBinary: true } : {}),
      automaticType: nonNull.length === 1 ? sqliteAutomaticTypes[nonNull[0]] : undefined };
  });
  return { ...captureRows({ ...source, dialect: 'sqlite', truncated: selected.truncated }, selected.rows, transferColumns, selected.rows.map((_, index) => index)), sqliteStorage: storage.rows };
}

/** 所有来源共用预算及原值复制。暂存不包含 SQL 正文。 */
function captureRows(source: PostgresTransferSource, original: readonly DataRow[], columns: readonly PostgresTransferColumn[], indices: readonly number[]): PostgresRecordTransfer {
  if (!indices.length || indices.length > postgresTableLimits.changes || !columns.length || columns.length > postgresTableLimits.fields)
    throw Error(text.limits);
  let size = 0;
  const rows = indices.map(index => {
    const row = original[index];
    if (!Number.isSafeInteger(index) || !row) throw Error(text.stale);
    return new Map(columns.map(column => {
      const value = ownCell(row, column.key);
      if (value === undefined) throw Error(text.invalid(column.name));
      size += 32 + (typeof value === 'string' ? 4 * value.length : value && typeof value === 'object' ? value.base64.length : 0);
      if (size > postgresTableLimits.draft) throw Error(text.limits);
      return [column.key, typeof value === 'object' && value ? { ...value } : value];
    }));
  });
  return { source, columns: columns.map(column => ({ ...column })), rows };
}

export function postgresTransferColumnsCompatible(source: PostgresTransferColumn, target: PostgresTableColumn, matching = false) {
  return (!target.generated || matching && target.identityAlways === true) && !source.mixedBinary && (source.binary === undefined || source.binary === !!target.binary);
}

/** 自动匹配要求名称和类型相同。带序列默认的目标列由用户明确决定是否复制。 */
export function defaultPostgresTransferMapping(source: PostgresRecordTransfer, targets: readonly PostgresTableColumn[],
  action: ImportMappingAction = 'name', matching = false): Map<string, string> {
  if (action !== 'name') {
    const writable = targets.filter(target => !target.generated || matching && target.identityAlways);
    const positions = matchImportColumns(action, source.columns.map(column => column.name), writable);
    // 类型不兼容时留空原位置，避免后续来源列错配到前面的目标列。
    return new Map(positions.flatMap((target, index) => {
      const column = source.columns[index];
      return target && postgresTransferColumnsCompatible(column, target, matching) ? [[target.key, column.key] as const] : [];
    }).slice(0, postgresTableLimits.fields));
  }
  const fields = new Map<string, PostgresTransferColumn | undefined>();
  for (const column of source.columns) fields.set(column.name, fields.has(column.name) ? undefined : column);
  const crossEngine = 'dialect' in source.source && !!source.source.dialect && source.source.dialect !== 'postgresql';
  return new Map(targets.flatMap(target => {
    const column = fields.get(target.name);
    return column && (crossEngine ? column.automaticType : column.type) === target.type && !target.sequenceDefault && postgresTransferColumnsCompatible(column, target)
      ? [[target.key, column.key] as const] : [];
  }).slice(0, postgresTableLimits.fields));
}

/** 两种写入方式共用原值编码和映射预算。只有允许新增时才检查缺少默认值的字段。 */
function mappedPostgresTransfer(source: PostgresRecordTransfer, page: PostgresTablePage, mapping: ReadonlyMap<string, string>,
  mode?: PostgresImportConflict['mode']) {
  if (mode ? !page.exportToken || !page.canMatchRecords : !page.pageToken || !page.capabilities.insert) throw Error(text.stale);
  if (!mapping.size) throw Error(text.empty);
  if (mapping.size > postgresTableLimits.fields) throw Error(text.limits);
  const targets = new Map(page.columns.map(column => [column.key, column]));
  const inputs = new Map(source.columns.map(column => [column.key, column]));
  const fields = [...mapping].map(([targetKey, sourceKey]) => {
    const target = targets.get(targetKey), input = inputs.get(sourceKey);
    if (!target || !input || !postgresTransferColumnsCompatible(input, target, !!mode)) throw Error(text.incompatible(target?.name ?? targetKey));
    return { target, input };
  });
  const required = mode === 'update-existing' ? undefined : page.columns.find(column => !column.generated && !column.nullable && !column.defaultValue && !mapping.has(column.key));
  if (required) throw Error(text.required(required.name));
  let size = 0;
  const rows = source.rows.map(row => fields.map(({ target, input }) => {
      const original = row.get(input.key);
      if (original === undefined) throw Error(text.invalid(input.name));
      const value = postgresClipboardFieldValue(original, target);
      // 同一来源允许映射给多个目标列，生成整批前限制放大后的草稿尺寸。
      size += 32 + ('value' in value ? 4 * value.value.length : 0);
      if (size > postgresTableLimits.draft) throw Error(text.limits);
      return value;
  }));
  return { columns: fields.map(({ target }) => target.key), rows };
}

export function postgresTransferChanges(source: PostgresRecordTransfer, page: PostgresTablePage, mapping: ReadonlyMap<string, string>): PostgresTableChange[] {
  const { columns, rows } = mappedPostgresTransfer(source, page, mapping);
  return rows.map(row => ({ kind: 'insert', fields: row.map((value, index) => ({ column: columns[index], value })) }));
}

export function postgresTransferMatchRecords(source: PostgresRecordTransfer, page: PostgresTablePage,
  mapping: ReadonlyMap<string, string>, mode: PostgresImportConflict['mode']) {
  return mappedPostgresTransfer(source, page, mapping, mode);
}
