import { createHash } from 'node:crypto';
import { addTransferRowDigest } from './transferRowDigest';
export { addTransferRowDigest } from './transferRowDigest';
import type { ResultSetHeader } from 'mysql2';
import { mysqlDataTransferLimits as limits, mysqlDataTransferTableKey,
  type MysqlDataTransferCollationMapping, type MysqlDataTransferPreviewInput, type MysqlDataTransferEndpoint, type MysqlDataTransferRowFilter,
  type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import { buildTableFilterSql, tableReadTextLiteral } from '../shared/tableReadSql';
import type { FilterGroup } from '../shared/contracts';
import type { PostgresAdvancedTableFilter } from '../shared/postgresTable';
import { validateTableAutoIncrement } from '../shared/tableAutoIncrement';
import { validateTableEncodingPair, type TableEncodingPair } from '../shared/tableDefaultEncoding';
import { assertTableStructureExportable, isControlledJsonDefault, readControlledTimestampDefault, readControlledUtcTimestampDefault,
  type ReadColumnDefault, type TableDefinitionContext } from '../shared/tableColumnPatches';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import { completionQuery } from './completionQuery';
import { readTransferChecks, type TransferCheck } from './mysqlDataTransferChecks';
import { transferNumericValue, transferUsesUnsignedInteger } from './mysqlDataTransferIntegrity';
import { mysqlEnumCatalogue, MysqlEnumTemporaryProbeRequired, probeMysqlTransferEnum } from './mysqlTransferEnumProbe';
import { isPortableMariaExpression, readVerifiedGeneratedColumns } from './tableGeneratedColumnCatalog';
import { readExistingTransferParents, type TransferParentProof } from './mysqlDataTransferParents';
import { readSchemaComparisonTarget, readSchemaForeignKeyAvailability } from './schemaCompare';
import { identifier, mysqlUnsignedDecimalParameter, qualified, stringLiteral } from './sql';
import { assertStructureDefinitionUnchanged, readStructureDefinition, structureDocumentOf, structureTaskQuery, type StructureColumnEncoding, type StructureTaskContext } from './structureDefinition';
import { readTableAutoIncrementNativeCounter } from './tableAutoIncrementCapabilities';
import { tableCheckVersionCapabilities } from './tableCheckDefinition';
import { editableColumnType, tableDefinitionTokens } from './tableColumnDefinition';
import { needsForeignKeyActionCatalog, readTableForeignKeyDefinition, supportsForeignKeyParentIndex, type ForeignKeyActionProof } from './tableForeignKeyDefinition';
import { readProvenOutgoingForeignKeys } from './tableForeignKeyRead';
import { consumeQueryFrames } from './queryStreamProtocol';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { schemaColumnWithExplicitEncoding, schemaTableDefaultEncoding } from './schemaCompareTableOptions';
import { readTableDefaultEncodingCatalog } from './tableDefaultEncodingCatalog';
import { assertInnoDbCompressionCatalog, assertInnoDbRowFormatSupported, readInnoDbStorageSettings, requireInnoDbCompressedWrites, sameSchemaRowStorage,
  schemaRowStorageClause, schemaRowStorageOptions, type SchemaRowStorage } from './schemaCompareRowFormat';
import { assertInnoDbIndexCapacity, readInnoDbIndexCharsetWidths, type InnoDbIndexColumn } from './innodbIndexCapacity';
import type { ForeignKeyAction } from '../shared/tableForeignKeyPatches';
import { portableTransferColumn, portableTransferExpression, portableTransferIndexes,
  portableTransferInteger, portableTransferType } from './mysqlTransferPortableTable';
import { planTransferCollations, projectTransferCollations, projectTransferParentCollations, transferEncodingKey } from './mysqlDataTransferCollations';
import { transferViewEncodings, type TransferViewSource } from './mysqlDataTransferViews';
import type { TransferTriggerSource } from './mysqlDataTransferTriggers';

interface TransferForeignKey {
  name: string; parent: MysqlDataTransferTableReference; sourceParent?: MysqlDataTransferTableReference;
  childColumns: string[]; parentColumns: string[]; beforeReference: string; afterReference: string;
  definitionKey: string;
  onUpdate: ForeignKeyAction; onDelete: ForeignKeyAction;
}
export interface TransferTable {
  name: string; items: string[]; options: string[]; autoIncrement?: string;
  columns: { name: string; type: string; typeName: string; binary: boolean; expression: string; typeSignature: string;
    nullable?: boolean; hasDefault?: boolean; defaultDefinition?: ReadColumnDefault;
    crossFamilyType?: string; allowsOmission: boolean; generated?: true; onUpdate?: true; autoIncrement?: true;
    characterEncoding?: TableEncodingPair; enumLabels?: readonly string[]; enumLabelCount?: number }[];
  indexes: readonly ParsedIndex[]; foreignKeys: TransferForeignKey[]; checks: TransferCheck[];
  storage?: SchemaRowStorage; indexColumns?: [string, InnoDbIndexColumn][]; usesDefaultRowFormat?: true;
  requiredEncodings?: TableEncodingPair[];
  creationSource?: { columns: { name: string; nullable: boolean; default: ReadColumnDefault; comment?: string; autoIncrement: boolean }[];
    autoIncrement?: string; step?: string; offset?: string; comment?: string };
  portableDefinition?: { key: string; tableEncoding: TableEncodingPair; encodings: StructureColumnEncoding[];
    columnItems: { name: string; index: number }[] } | { reason: string };
  portableSql?: true;
  mode: string; version: string; dialect: 'mysql' | 'mariadb'; identity: string; definitionKey: string;
  serverIdentity: string; context: TableDefinitionContext; safeDefaults: boolean; legacyFloatingWarnings: number;
}
export type TransferRowTable = Pick<TransferTable, 'name' | 'columns' | 'dialect'>;
export type TransferValues = (string | null)[];
export interface TransferRows { records: number; digest: string; bytes: number; }
export interface TransferContext extends StructureTaskContext { stopRead(): Promise<void>; }

/** 来源目录与行在同一 InnoDB 快照中读取。时间文本固定以 UTC 提取。 */
export async function beginMysqlTransferSource(context: TransferContext, temporaryEnumProbe = false) {
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  await structureTaskQuery(context, context.managed.status.dialect === 'mysql' ?
    'SET SESSION max_execution_time = 120000' : 'SET SESSION max_statement_time = 120');
  await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
  await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await structureTaskQuery(context, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, ' + (temporaryEnumProbe ? 'READ WRITE' : 'READ ONLY'));
}

/** 仅在来源目录有损时重新锁定目录。重读后只允许连接私有的枚举探测表写入。 */
export async function withMysqlTransferEnumCatalogue<T>(context: TransferContext, read: (probe: boolean) => Promise<T>): Promise<T> {
  try { return await read(false); }
  catch (error) {
    if (!(error instanceof MysqlEnumTemporaryProbeRequired)) throw error;
    await structureTaskQuery(context, 'ROLLBACK');
    await beginMysqlTransferSource(context, true);
    return read(true);
  }
}
type Row = Record<string, unknown>;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const word = (token: { kind: string; value: string } | undefined) => token?.kind === 'word' ? token.value.toUpperCase() : '';
const supportedType = /^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|FLOAT|DOUBLE|CHAR|VARCHAR|TINYTEXT|TEXT|MEDIUMTEXT|LONGTEXT|BINARY|VARBINARY|TINYBLOB|BLOB|MEDIUMBLOB|LONGBLOB|DATE|TIME|DATETIME|TIMESTAMP|YEAR|BIT|ENUM|SET|JSON|UUID)\b/i;
const binaryType = /^(?:BINARY|VARBINARY|TINYBLOB|BLOB|MEDIUMBLOB|LONGBLOB)\b/i;
const floatingType = (type: string) => type === 'FLOAT' || type === 'DOUBLE';
const floatingBytes = 8;
export const mysqlDataTransferServerSeries = (version: string) => version.replace(/^5\.5\.5-/, '').match(/^\d+\.\d+(?=\.)/)?.[0];

/** 两端保留自己的严格模式。CHAR 的读取填充必须相同，避免对同一值生成不同的回读摘要。 */
export function compatibleMysqlTransferModes(source: string, target: string, crossFamily: boolean): boolean {
  if (!crossFamily) return source === target;
  const sourceModes = source.split(','), targetModes = target.split(',');
  return sourceModes.includes('PAD_CHAR_TO_FULL_LENGTH') === targetModes.includes('PAD_CHAR_TO_FULL_LENGTH');
}

function supportedTransferServer(dialect: string, version: string): boolean {
  const series = mysqlDataTransferServerSeries(version);
  return dialect === 'mysql' ? series === '8.0' || series === '8.4' : dialect === 'mariadb' && (series === '10.11' || series === '11.4');
}
const strictTransferMode = (value: unknown) => typeof value === 'string' &&
  value.split(',').some(mode => mode === 'STRICT_TRANS_TABLES' || mode === 'STRICT_ALL_TABLES');
export function transferColumnExpression(field: string, typeName: string, binary: boolean): string {
  if (floatingType(typeName)) return field;
  const value = transferNumericValue(field, typeName);
  return 'HEX(' + (binary ? value : 'CAST(' + value + ' AS CHAR CHARACTER SET utf8mb4)') + ')';
}
const query = <T>(context: StructureTaskContext, sql: string, values: (string | number | Buffer | null)[] = []) =>
  completionQuery<T>(context.managed, context, sql, values);

/** 已有目标表处于元数据锁下时，原生目录可补齐 SHOW CREATE 省略的外键动作。 */
async function readTransferForeignKeyActions(context: StructureTaskContext, database: string, table: string) {
  const { rows } = await query<{ name: string; parentDatabase: string; parentTable: string | null; matchOption: string;
    onUpdate: ForeignKeyAction; onDelete: ForeignKeyAction }[]>(context,
    'SELECT CONSTRAINT_NAME AS name, UNIQUE_CONSTRAINT_SCHEMA AS parentDatabase, REFERENCED_TABLE_NAME AS parentTable, ' +
    'MATCH_OPTION AS matchOption, UPDATE_RULE AS onUpdate, DELETE_RULE AS onDelete FROM information_schema.REFERENTIAL_CONSTRAINTS ' +
    'WHERE BINARY CONSTRAINT_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? LIMIT 257', [database, table]);
  const actions = new Set(['RESTRICT', 'NO ACTION', 'CASCADE', 'SET NULL']);
  const result = new Map<string, ForeignKeyActionProof>();
  if (rows.length > 256) throw Error('目标表外键动作目录超过传输上限');
  if (context.managed.status.dialect === 'mariadb' && rows.some(row => row.parentTable === null)) return;
  for (const row of rows) {
    if (!row.name || result.has(row.name) || !row.parentDatabase || !row.parentTable || row.matchOption !== 'NONE' ||
      !actions.has(row.onUpdate) || !actions.has(row.onDelete)) throw Error('无法确认目标表「' + table + '」的原生外键动作');
    result.set(row.name, { parentTarget: { database: row.parentDatabase, table: row.parentTable }, onUpdate: row.onUpdate, onDelete: row.onDelete });
  }
  return result;
}

/** 精确读取表级观测计数。MySQL 的目录必须禁用统计缓存；MariaDB 使用同名 InnoDB 原生状态。 */
export async function readTransferAutoIncrement(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, name: string): Promise<string> {
  if (context.managed.status.dialect === 'mariadb')
    return validateTableAutoIncrement(await readTableAutoIncrementNativeCounter(context, { ...endpoint, table: name }));
  await structureTaskQuery(context, 'SET SESSION information_schema_stats_expiry = 0');
  const { rows } = await query<{ value: unknown; expiry: unknown }[]>(context,
    'SELECT CAST(AUTO_INCREMENT AS CHAR) AS value, CAST(@@SESSION.information_schema_stats_expiry AS CHAR) AS expiry ' +
    "FROM information_schema.TABLES WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? AND ENGINE = 'InnoDB' LIMIT 2",
    [endpoint.database, name]);
  if (rows.length !== 1 || rows[0].expiry !== '0') throw Error('无法确认表「' + name + '」的无缓存自增目录');
  return validateTableAutoIncrement(rows[0].value);
}

/** 保留服务器原定义和完整的跨库引用，供后续配对及目标回读。 */
export async function readTransferTable(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, name: string,
  { preserveTableOptions = false, explicitEncoding = false, portableSql = false, lockedForeignKeys = false, creationSource = false, readDefaults = false,
    nativeEnumFields = [], probeEnums = false }: {
    preserveTableOptions?: boolean; explicitEncoding?: boolean; portableSql?: boolean; lockedForeignKeys?: boolean;
    creationSource?: boolean; readDefaults?: boolean;
    nativeEnumFields?: readonly string[]; probeEnums?: boolean;
  } = {}): Promise<TransferTable> {
  const read = await readSchemaComparisonTarget(context, { ...endpoint, table: name }, { storage: preserveTableOptions }), doc = structureDocumentOf(read);
  const indexes = readSchemaCompareIndexes(doc);
  const verified = await readTransferChecks(context, { ...endpoint, table: name }, doc, read.serverVersion);
  const checkRanges = verified.map(({ parsed }) => parsed.range);
  const tableChecks = new Set(verified.filter(({ parsed }) => parsed.location === 'table').map(({ parsed }) => parsed.range.start));
  const proof = lockedForeignKeys ? await readTransferForeignKeyActions(context, endpoint.database, name) : undefined;
  let foreign = readTableForeignKeyDefinition(doc, endpoint.database, read.serverVersion, checkRanges, proof);
  const needsCatalog = lockedForeignKeys ? proof === undefined : needsForeignKeyActionCatalog(foreign);
  if (needsCatalog) {
    // 缺省动作或父表缺失时复核完整规则和字段目录，再将本次证明与原定义绑定。
    foreign = await readProvenOutgoingForeignKeys(context, read.target, doc, checkRanges);
    assertStructureDefinitionUnchanged({ ...read, originalMode: read.normalizedMode }, await readStructureDefinition(context, read.target, false));
  }
  const classified = new Set([...tableChecks, ...indexes.indexes.map(item => item.range.start),
    ...foreign.foreignKeys.map(item => item.range.start)]);
  const encodings = new Map(read.encodings.map(encoding => [encoding.name, encoding]));
  // 只有目录和内联 JSON_VALID 一致时，才把 MariaDB 的 LONGTEXT 识别为 JSON 别名。
  const jsonAliases = new Set(doc.columns.filter(column => read.context.dialect === 'mariadb' &&
    column.attributes.filter(attribute => attribute.kind === 'check').length === 1 &&
    editableColumnType(column, read.context, encodings.get(column.name))?.kind === 'json').map(column => column.name));
  if (!doc.columns.length || doc.columns.length > limits.columns ||
      !foreign.complete || doc.items.some(item => item.kind === 'constraint' && !classified.has(item.range.start)) ||
      indexes.indexes.some(index => !['ordinary', 'unique', 'primary'].includes(index.kind) || index.opaqueReasons.length ||
        index.parts.some(part => !part.columnName)) ||
      doc.columns.some(column => !column.type.known || !supportedType.test(column.type.raw) ||
        column.attributes.some(attribute => !['nullable', 'default', 'comment', 'charset', 'collation', 'auto-increment', 'on-update', 'generated', 'check'].includes(attribute.kind)) ||
        column.default.kind === 'opaque') ||
      tableDefinitionTokens(read.source, read.context).some(token => token.kind === 'executable' &&
        !verified.some(({ parsed }) => parsed.enforced === false && parsed.range.start <= token.start && token.end <= parsed.range.end)))
    throw Error('表 ' + name + ' 含当前数据传输不支持的字段、索引或约束');
  // 读取记录和写入已有表时，原生 UUID() 继续由 MariaDB 执行。保真重建原表仍沿用默认表达式校验。
  const uuidDefaults = new Set(doc.columns.filter(column => !preserveTableOptions && read.context.dialect === 'mariadb' &&
    /^uuid$/i.test(column.type.raw) && column.default.kind === 'expression' &&
    /^(?:uuid\(\s*\)|\(\s*uuid\(\s*\)\s*\))$/i.test(column.default.sql)));
  // 跨库建表只从 JSON 目录提取可确认的常量，复杂表达式会列为手工项。原结构导出仍核对全部定义。
  const readsJsonDefaults = creationSource && !preserveTableOptions;
  assertTableStructureExportable({ ...doc, columns: doc.columns.filter(column => !uuidDefaults.has(column) &&
    !(readsJsonDefaults && (jsonAliases.has(column.name) || /^JSON$/i.test(column.type.raw)))) }, read.normalizedMode);
  const generated = new Map((await readVerifiedGeneratedColumns(context, { ...endpoint, table: name }, doc, read.columnExtras)).map(column => {
    if (doc.context.dialect === 'mariadb' && !isPortableMariaExpression(tableDefinitionTokens(column.expression, doc.context)))
      throw Error('生成列「' + column.name + '」依赖无法验证可重复计算的表达式');
    return [column.name, column] as const;
  }));
  const keysByOffset = new Map(foreign.foreignKeys.map(key => {
    if (!key.name || !key.referenceRange || !key.parentTarget || !key.onDelete || !key.onUpdate)
      throw Error('表 ' + name + ' 有无法核对的外键父表');
    const reference = { name: key.name, parent: key.parentTarget, childColumns: key.childColumnNames, parentColumns: key.parentColumnNames,
      onDelete: key.onDelete, onUpdate: key.onUpdate,
      beforeReference: key.rawSql.slice(0, key.referenceRange.start), afterReference: key.rawSql.slice(key.referenceRange.end) };
    const definitionKey = transferForeignKeyDefinitionKey(reference, read.context);
    return [key.range.start, { ...reference, definitionKey }] as const;
  }));
  const tail = tableDefinitionTokens(doc.tail.raw, read.context);
  const options: { key: string; sql: string }[] = [];
  let engine = false, declaredCounter: string | undefined, usesDefaultRowFormat = true;
  // 表定义解析器的尾部区间从字段列表自身的闭括号开始。
  if (tail[0]?.kind !== 'symbol' || tail[0].value !== ')') throw Error('表定义缺少可确认的字段边界');
  for (let i = 1; i < tail.length;) {
    const start = tail[i].start;
    if (word(tail[i]) === 'DEFAULT') i++;
    const key = word(tail[i++]), separator = tail[i++], value = tail[i++];
    if (!['ENGINE', 'CHARSET', 'COLLATE', 'ROW_FORMAT', 'KEY_BLOCK_SIZE', 'COMMENT', 'AUTO_INCREMENT'].includes(key) ||
        separator?.value !== '=' || !value ||
        (key === 'COMMENT' ? value.kind !== 'string' : !/^[A-Za-z0-9_]+$/.test(value.value)))
      throw Error('表 ' + name + ' 含当前数据传输不支持的表选项');
    if (key === 'ENGINE') engine = word(value) === 'INNODB';
    if (key === 'ROW_FORMAT' && word(value) !== 'DEFAULT' || key === 'KEY_BLOCK_SIZE' && value.value !== '0') usesDefaultRowFormat = false;
    if (key === 'AUTO_INCREMENT' && preserveTableOptions) {
      if (declaredCounter !== undefined || value.kind !== 'number') throw Error('表「' + name + '」的自增计数定义不唯一');
      declaredCounter = validateTableAutoIncrement(value.value);
    }
    if (key !== 'AUTO_INCREMENT' && !(preserveTableOptions && ['ROW_FORMAT', 'KEY_BLOCK_SIZE'].includes(key)))
      options.push({ key, sql: doc.tail.raw.slice(start, value.end) });
  }
  if (!engine) throw Error('数据传输仅支持普通 InnoDB 表');
  // 结构摘要按有效编码核对，兼容不同服务端展开或省略可推导的编码选项。
  const nonEncodingOptions = options.filter(({ key }) => key !== 'CHARSET' && key !== 'COLLATE').map(({ sql }) => sql);
  let creationOptions = options.map(({ sql }) => sql), requiredEncodings: TableEncodingPair[] | undefined;
  if (explicitEncoding) {
    const encoding = schemaTableDefaultEncoding(doc.tail.raw, read);
    if (encoding.reasons.length || !encoding.clause) throw Error('无法核对表「' + name + '」的默认字符集及排序规则');
    creationOptions = [...nonEncodingOptions, encoding.clause];
    requiredEncodings = [validateTableEncodingPair(read.tableEncoding), ...read.encodings.flatMap(column =>
      column.charset === null && column.collation === null ? [] : [validateTableEncodingPair({
        charset: column.charset ?? '', collation: column.collation ?? '',
      })])];
  }
  let autoIncrement: string | undefined;
  if (preserveTableOptions) {
    if (!read.rowStorage || schemaRowStorageOptions(doc.tail.raw, read).reasons.length)
      throw Error('表「' + name + '」的实际行格式或压缩块无法核对');
    const autoColumns = doc.columns.filter(column => column.attributes.some(attribute => attribute.kind === 'auto-increment'));
    if (autoColumns.length > 1 || !autoColumns.length && declaredCounter !== undefined)
      throw Error('表「' + name + '」的自增列与表级计数定义不一致');
    if (autoColumns.length) {
      autoIncrement = await readTransferAutoIncrement(context, endpoint, name);
      if (autoIncrement !== (declaredCounter ?? '1')) throw Error('表「' + name + '」的自增目录与定义不同，请重新预览');
    }
  }
  let legacyFloatingWarnings = 0;
  const nullability = new Map(read.nullability);
  const columns = doc.columns.map(column => {
    const binary = binaryType.test(column.type.raw), field = identifier(column.name);
    const tokens = tableDefinitionTokens(column.type.raw, read.context);
    const typeName = jsonAliases.has(column.name) ? 'JSON' : word(tokens[0]);
    if (floatingType(typeName)) legacyFloatingWarnings += tokens.filter(token =>
      token.kind === 'symbol' && token.value === ',' || ['UNSIGNED', 'ZEROFILL'].includes(word(token))).length;
    const encoding = encodings.get(column.name);
    if (!encoding) throw Error('表 ' + name + ' 缺少字段编码目录');
    const typeSignature = JSON.stringify([tokens.map(token => [token.kind, token.kind === 'word' ? word(token) : token.value]),
      encoding.charset, encoding.collation, typeName]);
    const computed = generated.has(column.name);
    const onUpdate = column.attributes.some(attribute => attribute.kind === 'on-update');
    const enumeration = typeName === 'ENUM' ? mysqlEnumCatalogue(column, doc.context) : undefined;
    return { name: column.name, type: column.type.raw, typeName, binary, typeSignature,
      nullable: nullability.get(column.name), hasDefault: column.default.kind !== 'none' && column.default.kind !== 'null',
      ...(readDefaults ? { defaultDefinition: column.default } : {}),
      ...(encoding.charset && encoding.collation ? { characterEncoding: { charset: encoding.charset, collation: encoding.collation } } : {}),
      ...(enumeration ? { enumLabelCount: enumeration.count, ...(enumeration.labels ? { enumLabels: enumeration.labels } : {}) } : {}),
      crossFamilyType: portableTransferType(column.type.raw, typeName, tokens, encoding.charset), ...(computed ? { generated: true as const } : {}),
      ...(onUpdate ? { onUpdate: true as const } : {}),
      ...(column.attributes.some(attribute => attribute.kind === 'auto-increment') ? { autoIncrement: true as const } : {}),
      allowsOmission: computed || column.nullable === true || column.default.kind !== 'none' ||
        column.attributes.some(attribute => attribute.kind === 'auto-increment'),
      expression: transferColumnExpression(field, typeName, binary) };
  });
  // SHOW CREATE 可能在目标展开可推导的 CHARACTER SET；用目录中的实际编码判断语义，
  // 其余属性与约束继续使用定义词法，不把隐式编码差异当作可忽略。
  const indexHints = new Map(indexes.indexes.map(index => [index.range.start,
    index.attributes.filter(attribute => attribute.kind === 'ignored-block-size')]));
  const baseItems = doc.items.filter(item => !keysByOffset.has(item.range.start) && !tableChecks.has(item.range.start)).map(item => {
    let raw = item.raw;
    for (const hint of [...indexHints.get(item.range.start) ?? []].reverse())
      raw = raw.slice(0, hint.range.start - item.range.start) + ' ' + raw.slice(hint.range.end - item.range.start);
    return { item, raw };
  });
  const canonical = baseItems.map(({ item, raw }) => {
    if (item.kind === 'column') {
      const encoding = item.attributes.filter(attribute => attribute.kind === 'charset' || attribute.kind === 'collation');
      for (const attribute of encoding.reverse()) {
        raw = raw.slice(0, attribute.range.start - item.range.start) + ' ' + raw.slice(attribute.range.end - item.range.start);
      }
    }
    return tableDefinitionTokens(raw, read.context).map(token => [token.kind, token.value]);
  });
  const keyColumns = new Set(indexes.indexes.flatMap(index => index.parts.map(part => part.columnName)));
  const indexColumns: [string, InnoDbIndexColumn][] | undefined = read.rowStorage ?
    doc.columns.filter(column => keyColumns.has(column.name)).map(column => {
      const encoding = encodings.get(column.name);
      return [column.name, { rawType: column.type.raw, charset: encoding?.charset ?? null, parsed: editableColumnType(column, read.context, encoding) }];
    }) : undefined;
  const checks = verified.map(({ check }) => check);
  const items = baseItems.map(({ item, raw }) => {
    if (!explicitEncoding || item.kind !== 'column') return raw.trim();
    const integer = portableSql && portableTransferInteger(item.type.raw);
    if (!integer) return schemaColumnWithExplicitEncoding(item, read);
    // 字段定义已解析边界，替换类型自身，避免改动注释、默认值或字段名。
    const start = item.type.range.start - item.range.start;
    return (raw.slice(0, start) + integer + raw.slice(start + item.type.raw.length)).trim();
  });
  let portableDefinition: TransferTable['portableDefinition'];
  if (preserveTableOptions) {
    const columnDefinitions = doc.columns.map((column, i) => {
      const field = columns[i], computed = generated.get(column.name);
      if (field.crossFamilyType === undefined || computed && !portableTransferExpression(computed.expression, read.context)) return;
      return portableTransferColumn(column, field.crossFamilyType, field.typeName, computed);
    });
    const unsupportedColumn = columnDefinitions.findIndex(value => value === undefined);
    const unsupportedCheck = checks.find(check => !check.enforced || !portableTransferExpression(check.sql, read.context));
    if (unsupportedColumn !== -1) portableDefinition = { reason: '字段「' + columns[unsupportedColumn].name + '」的定义不支持跨系列建表' };
    else if (unsupportedCheck) portableDefinition = { reason: 'CHECK 约束「' + unsupportedCheck.name + '」不支持跨系列建表' };
    else portableDefinition = {
      key: digest([columnDefinitions, portableTransferIndexes(indexes.indexes), nonEncodingOptions.map(sql =>
        tableDefinitionTokens(sql, read.context).map(token => [token.kind, word(token) || token.value]))]),
      tableEncoding: read.tableEncoding, encodings: read.encodings,
      columnItems: baseItems.flatMap(({ item }, index) => item.kind === 'column' ? [{ name: item.name, index }] : []),
    };
  }
  let crossEngine: TransferTable['creationSource'];
  const enumProofs: [string, readonly string[]][] = [];
  if (creationSource) {
    const definitions = doc.columns.map(column => ({ name: column.name, nullable: nullability.get(column.name) === true,
      default: column.default, comment: column.comment, autoIncrement: column.attributes.some(attribute => attribute.kind === 'auto-increment') }));
    for (const [index, column] of columns.entries()) {
      if (column.typeName !== 'ENUM' || column.enumLabels || !nativeEnumFields.includes(column.name)) continue;
      if (!column.enumLabelCount) throw Error('无法核对来源 ENUM「' + column.name + '」的成员数量');
      if (!probeEnums) throw new MysqlEnumTemporaryProbeRequired();
      const definition = definitions[index];
      const { labels, defaultMember } = await probeMysqlTransferEnum(context, endpoint.database, name, column.name,
        column.enumLabelCount, definition.default.kind === 'literal');
      if (new Set(labels).size !== labels.length || defaultMember && labels[defaultMember.ordinal - 1] !== defaultMember.label)
        throw Error('来源 ENUM「' + column.name + '」的成员或默认值不能完整核对');
      column.enumLabels = labels;
      if (defaultMember) definition.default = { kind: 'literal', valueType: 'text', value: defaultMember.label };
      enumProofs.push([column.name, labels]);
    }
    const option = options.find(option => option.key === 'COMMENT');
    const comment = option ? tableDefinitionTokens(option.sql, read.context).find(token => token.kind === 'string')?.value : undefined;
    crossEngine = { columns: definitions, comment };
    if (definitions.some(column => column.autoIncrement)) {
      const { rows } = await structureTaskQuery<{ step: string; offset: string }[]>(context,
        'SELECT CAST(@@SESSION.auto_increment_increment AS CHAR) AS step, CAST(@@SESSION.auto_increment_offset AS CHAR) AS `offset`');
      crossEngine.autoIncrement = await readTransferAutoIncrement(context, endpoint, name);
      crossEngine.step = rows[0]?.step;
      crossEngine.offset = rows[0]?.offset;
    }
  }
  return { name, items, ...(portableDefinition ? { portableDefinition } : {}), ...(crossEngine ? { creationSource: crossEngine } : {}),
    options: creationOptions, ...(requiredEncodings ? { requiredEncodings } : {}), ...(autoIncrement !== undefined ? { autoIncrement } : {}),
    ...(read.rowStorage ? { storage: read.rowStorage, indexColumns,
      ...(usesDefaultRowFormat && read.rowStorage.format !== 'COMPRESSED' ? { usesDefaultRowFormat: true as const } : {}) } : {}),
    indexes: indexes.indexes, foreignKeys: [...keysByOffset.values()], checks, columns,
    mode: read.normalizedMode, version: read.serverVersion, dialect: read.context.dialect, identity: read.identity,
    serverIdentity: read.namespace?.serverIdentity ?? '', context: read.context,
    safeDefaults: doc.columns.every(column => column.default.kind !== 'expression' || uuidDefaults.has(column) ||
      !!readControlledTimestampDefault(column.default.sql) || !!readControlledUtcTimestampDefault(column.default.sql, column.type.raw) ||
      isControlledJsonDefault(column)),
    legacyFloatingWarnings, definitionKey: digest([canonical, nonEncodingOptions, read.encodings, read.tableEncoding, read.nullability,
      ...(enumProofs.length ? [enumProofs] : [])]) };
}

function transferReference(key: Pick<TransferForeignKey, 'parent' | 'beforeReference' | 'afterReference'>): string {
  return key.beforeReference + qualified(key.parent.database, key.parent.table) + key.afterReference;
}

/** MySQL 和 MariaDB 的缺省外键动作不同。跨系列 SQL 明确写出源端动作。 */
function transferForeignKeySql(table: TransferTable, key: TransferForeignKey): string {
  if (!table.portableSql) return transferReference(key).trim();
  const names = (columns: string[]) => columns.map(identifier).join(', ');
  return 'CONSTRAINT ' + identifier(key.name) + ' FOREIGN KEY (' + names(key.childColumns) + ') REFERENCES ' +
    qualified(key.parent.database, key.parent.table) + ' (' + names(key.parentColumns) + ') ON DELETE ' + key.onDelete + ' ON UPDATE ' + key.onUpdate;
}

function transferForeignKeyDefinitionKey(key: Pick<TransferForeignKey, 'parent' | 'beforeReference' | 'afterReference'>, context: TableDefinitionContext): string {
  return digest(tableDefinitionTokens(transferReference(key), context).map(token => [token.kind, token.value]));
}

/** 批内引用随新表迁移。同库已有父表可沿用比较配对，显式父表映射优先。 */
export function relocateTransferTables(tables: readonly TransferTable[], names: ReadonlyMap<string, string>,
  request: Pick<MysqlDataTransferPreviewInput, 'source' | 'target' | 'parentMappings' | 'parentTablePairs'>,
  existingSources: ReadonlySet<string> = new Set()): TransferTable[] {
  const sourceDatabase = request.source.database, targetDatabase = request.target.database;
  const mappings = new Map(request.parentMappings?.map(item => [mysqlDataTransferTableKey(item.source), item]));
  const pairedParents = new Map(request.parentTablePairs?.map(pair => [pair.source, pair.target]));
  const used = new Set<string>();
  const reserved = new Set([...names.values()].map(name => name.toLowerCase()));
  const result = tables.map(table => {
    const foreignKeys = table.foreignKeys.map(key => {
      const original = mysqlDataTransferTableKey(key.parent);
      const local = key.parent.database === sourceDatabase;
      const selected = local ? names.get(key.parent.table) : undefined;
      const mapping = mappings.get(original);
      if (selected !== undefined && mapping) throw Error('批内父表随表名映射迁移，请移除该父表的独立映射');
      const parent = mapping?.target ?? (local ? { database: targetDatabase, table: selected ?? pairedParents.get(key.parent.table) ?? key.parent.table } : undefined);
      if (!parent) throw Error(`请指定跨库外键「${key.name}」的目标父表，源父表为 ${key.parent.database}.${key.parent.table}`);
      if (selected === undefined && parent.database.toLowerCase() === targetDatabase.toLowerCase() && reserved.has(parent.table.toLowerCase()))
        throw Error(`目标表名「${parent.table}」与未选入批次的父表冲突，无法保留外键「${key.name}」的引用`);
      if (mapping) used.add(original);
      const moved = { ...key, parent, ...(selected === undefined || existingSources.has(key.parent.table) ? { sourceParent: key.parent } : {}) };
      return { ...moved, definitionKey: transferForeignKeyDefinitionKey(moved, table.context) };
    });
    return { ...table, name: names.get(table.name)!, foreignKeys };
  });
  if (used.size !== mappings.size) throw Error('存在未被所选表引用的父表映射，请重新读取父表目录');
  return result;
}

export function transferCreateSql(target: MysqlDataTransferEndpoint, table: TransferTable, deferred: ReadonlySet<string> = new Set()): string {
  const checks = table.checks.filter(check => check.column === undefined).map(check =>
    'CONSTRAINT ' + identifier(check.name) + ' CHECK (\n    ' + check.sql + '\n  )' + (check.enforced ? '' : ' NOT ENFORCED'));
  const items = [...table.items, ...table.foreignKeys.filter(key => !deferred.has(key.name)).map(key => transferForeignKeySql(table, key)), ...checks];
  const options = [...table.options, ...(table.storage && !table.usesDefaultRowFormat ? [schemaRowStorageClause(table.storage, false, ' ')] : []),
    ...(table.autoIncrement ? ['AUTO_INCREMENT=' + table.autoIncrement] : [])];
  return 'CREATE TABLE ' + qualified(target.database, table.name) + ' (\n  ' + items.join(',\n  ') + '\n) ' + options.join(' ');
}

export function transferAddForeignKeysSql(target: MysqlDataTransferEndpoint, table: TransferTable, deferred: ReadonlySet<string>): string {
  const clauses = table.foreignKeys.filter(key => deferred.has(key.name)).map(key => 'ADD ' + transferForeignKeySql(table, key));
  return 'ALTER TABLE ' + qualified(target.database, table.name) + ' ' + clauses.join(',\n  ');
}

/** 外键补齐前后都核对其余定义，外键和 CHECK 的展示顺序可能随创建和命名变化。 */
export function matchesTransferDefinition(expected: TransferTable, actual: TransferTable, deferred: ReadonlySet<string> = new Set()): boolean {
  const expectedDefinition = expected.portableDefinition, actualDefinition = actual.portableDefinition;
  const sameDefinition = expected.portableSql ? expectedDefinition && 'key' in expectedDefinition &&
    actualDefinition && 'key' in actualDefinition && expectedDefinition.key === actualDefinition.key &&
    transferEncodingKey(expectedDefinition.tableEncoding) === transferEncodingKey(actualDefinition.tableEncoding) &&
    JSON.stringify(expectedDefinition.encodings) === JSON.stringify(actualDefinition.encodings) : actual.definitionKey === expected.definitionKey;
  if (!sameDefinition || actual.autoIncrement !== expected.autoIncrement ||
      expected.storage && (!actual.storage || !sameSchemaRowStorage(expected.storage, actual.storage)) || actual.checks.length !== expected.checks.length ||
      actual.foreignKeys.length !== expected.foreignKeys.length - deferred.size) return false;
  const checks = new Map(actual.checks.map(check => [check.name, check]));
  if (expected.checks.some(check => {
    const observed = checks.get(check.name);
    return !observed || observed.key !== check.key || observed.column !== check.column || observed.enforced !== check.enforced;
  })) return false;
  const foreignKey = (key: TransferForeignKey) => expected.portableSql ?
    JSON.stringify([key.parent, key.childColumns, key.parentColumns, key.onDelete, key.onUpdate]) : key.definitionKey;
  const keys = new Map(actual.foreignKeys.map(key => [key.name, foreignKey(key)]));
  return expected.foreignKeys.every(key => deferred.has(key.name) || keys.get(key.name) === foreignKey(key));
}

/** 循环中的边留到建表后，非循环边继续按父子顺序内联创建。 */
export function orderTransferTables<T extends { name: string; foreignKeys: readonly Pick<TransferForeignKey, 'parent' | 'name'>[] }>(tables: T[], database: string):
  { definitions: T[]; deferred: Map<string, Set<string>> } {
  // 本批只写一个目标库。其它库的同名父表属于已有外部表。
  const localKeys = new Map(tables.map(table => [table.name, table.foreignKeys.filter(key => key.parent.database === database)]));
  const reaches = (name: string, target: string, visited: Set<string>): boolean => {
    if (name === target) return true;
    if (visited.has(name)) return false;
    visited.add(name);
    return localKeys.get(name)?.some(key => reaches(key.parent.table, target, visited)) ?? false;
  };
  const deferred = new Map<string, Set<string>>();
  for (const table of tables) {
    const keys = localKeys.get(table.name)!.filter(key => key.parent.table !== table.name && reaches(key.parent.table, table.name, new Set()));
    if (keys.length) {
      if (!/^[A-Za-z0-9_]+$/.test(table.name)) throw Error('循环外键涉及无法核对原生身份的表名 ' + table.name);
      deferred.set(table.name, new Set(keys.map(key => key.name)));
    }
  }
  const pending = [...tables], ordered: T[] = [], ready = new Set<string>();
  while (pending.length) {
    const next = pending.findIndex(table => localKeys.get(table.name)!.every(key => !localKeys.has(key.parent.table) || ready.has(key.parent.table) ||
      deferred.get(table.name)?.has(key.name) || key.parent.table === table.name));
    if (next === -1) throw Error('无法核对所选表的建表顺序');
    const [table] = pending.splice(next, 1);
    ordered.push(table);
    ready.add(table.name);
  }
  return { definitions: ordered, deferred };
}

/** 对目标的建表能力做预检。跨版本新表固定实际编码，并按目标版本核对父键。 */
export async function transferDestination(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, tables: TransferTable[],
  source: { definitions: readonly TransferTable[]; parents: readonly TransferParentProof[]; viewSource: TransferViewSource; triggers: TransferTriggerSource;
    viewSession?: { dialect: string; version: string; mode: string } },
  operation: 'create' | 'writeExisting' | 'syncViews', sourceDatabase?: string, viewNames: string[] = [],
  deferred: ReadonlyMap<string, ReadonlySet<string>> = new Map(), collationMappings: readonly MysqlDataTransferCollationMapping[] = []) {
  const existing = operation !== 'create';
  const dialect = context.managed.status.dialect, version = context.managed.status.version;
  if (dialect !== 'mysql' && dialect !== 'mariadb') throw Error('数据传输需要 MySQL 或 MariaDB');
  const [facts] = (await query<Row[]>(context, 'SELECT @@hostname AS host, @@server_id AS serverId, @@port AS port, ' +
    'CURRENT_USER() AS account, @@SESSION.sql_mode AS mode, @@GLOBAL.read_only AS readOnly, @@lower_case_table_names AS identifierCase' +
    (dialect === 'mysql' ? ', @@server_uuid AS uuid' : ''))).rows;
  const targetSeries = mysqlDataTransferServerSeries(version) ?? '';
  const sourceSessions = [...source.definitions, ...source.viewSession ? [source.viewSession] : []];
  const crossFamily = sourceSessions.some(object => object.dialect !== dialect);
  const crossStructure = crossFamily && operation !== 'writeExisting';
  if (collationMappings.length && !crossStructure) throw Error('排序规则映射只用于 MySQL 与 MariaDB 之间的结构迁移');
  const targetMode = facts?.mode;
  if (!facts || ![0, '0'].includes(facts.readOnly as 0 | '0') || typeof targetMode !== 'string' ||
      !strictTransferMode(targetMode) || !supportedTransferServer(dialect, version) || sourceSessions.some(object =>
        !supportedTransferServer(object.dialect, object.version) || !strictTransferMode(object.mode) ||
        !compatibleMysqlTransferModes(object.mode, targetMode, object.dialect !== dialect)))
    throw Error('两端须使用受支持的版本和兼容的严格 SQL 模式，且目标可写');
  const crossVersion = sourceSessions.some(object => mysqlDataTransferServerSeries(object.version) !== targetSeries);
  // 目标 MySQL 8.4 需要完整的主键或唯一键，不能沿用 MySQL 8.0 已存在的弱父键。
  const strictParents = dialect === 'mysql' && targetSeries === '8.4';
  const selectedTables = new Map(tables.map(table => [table.name, table]));
  for (const table of tables) for (const key of table.foreignKeys) {
    const parent = key.parent.database === endpoint.database ? selectedTables.get(key.parent.table) : undefined;
    if (parent && !parent.indexes.some(index => supportsForeignKeyParentIndex(index, key.parentColumns, strictParents)))
      throw Error(`表 ${table.name} 的外键 ${key.name} 找不到目标版本可用的父键`);
  }
  if (tables.some(table => table.checks.length) && !tableCheckVersionCapabilities(dialect, version).writable)
    throw Error('目标服务器版本无法复现 CHECK 约束，未发送数据传输');
  const names = [...tables.map(table => table.name), ...viewNames];
  if ([1, '1'].includes(facts.identifierCase as number | string) && names.some(name => name !== name.toLowerCase()))
    throw Error('目标服务器会改变表名大小写，请先统一表名再传输');
  const schemas = (await query<Row[]>(context, 'SELECT SCHEMA_NAME AS name, DEFAULT_CHARACTER_SET_NAME AS charset, DEFAULT_COLLATION_NAME AS collation ' +
    'FROM information_schema.SCHEMATA WHERE BINARY SCHEMA_NAME = BINARY ?', [endpoint.database])).rows;
  if (schemas.length !== 1 || schemas[0].name !== endpoint.database) throw Error('未找到准确的目标数据库');
  let destinations = tables;
  let sourceParents = source.parents;
  let collationChoices: ReturnType<typeof planTransferCollations>['choices'] | undefined;
  let collationRules: ReadonlyMap<string, string> | undefined;
  let encodingStamp: string | undefined;
  const storageSettings = existing || !tables.length ? undefined : await readInnoDbStorageSettings(context);
  if (!existing) {
    const occupied = (await query<Row[]>(context, 'SELECT TABLE_NAME AS name FROM information_schema.TABLES ' +
      'WHERE BINARY TABLE_SCHEMA = BINARY ? AND LOWER(TABLE_NAME) IN (' + names.map(() => 'LOWER(?)').join(', ') + ') LIMIT 1',
    [endpoint.database, ...names])).rows;
    if (occupied.length) throw Error('目标库已有同名表或视图：' + String(occupied[0].name));
  }
  if (crossStructure) {
    const ddlModes = ['ANSI_QUOTES', 'NO_BACKSLASH_ESCAPES', 'PIPES_AS_CONCAT', 'HIGH_NOT_PRECEDENCE', 'NO_UNSIGNED_SUBTRACTION', 'IGNORE_SPACE'];
    const targetFlags = new Set(targetMode.split(','));
    const incompatible = sourceSessions.some(session => {
      const flags = new Set(session.mode.split(','));
      return ddlModes.some(mode => flags.has(mode) !== targetFlags.has(mode));
    });
    if (incompatible)
      throw Error('两端的 SQL 模式对建表或视图语句的解析规则不同，未发送变更');
    for (const table of tables) {
      const definition = table.portableDefinition;
      if (!definition || 'reason' in definition)
        throw Error('表「' + table.name + '」' + (definition && 'reason' in definition ? '的' + definition.reason : '缺少可核对的跨系列定义'));
    }
  }
  if (crossStructure || !existing && tables.length && crossVersion) {
    const catalog = await readTableDefaultEncodingCatalog(context);
    const supportedEncodings = new Set(catalog.candidates.map(transferEncodingKey));
    if (crossStructure) {
      const plan = planTransferCollations(tables, catalog.candidates, collationMappings,
        [...transferViewEncodings(source.viewSource), ...source.triggers.encodings ?? []]);
      collationChoices = plan.choices;
      if (plan.pending) return { collationSelectionRequired: true as const, collationChoices, version };
      destinations = tables.map(table => projectTransferCollations(table, plan.selected));
      if (plan.selected.size) sourceParents = projectTransferParentCollations(source.parents, plan.selected);
      collationRules = plan.selected;
    }
    for (const table of destinations) {
      if (!table.requiredEncodings?.length) throw Error('无法核对跨版本建表所需的来源编码');
      const missing = table.requiredEncodings.find(pair => !supportedEncodings.has(transferEncodingKey(pair)));
      if (missing) throw Error('目标服务器不支持表「' + table.name + '」的字符集或排序规则 ' + missing.collation);
    }
    encodingStamp = catalog.digest;
  }
  if (!existing && tables.length) {
    if (!storageSettings) throw Error('无法确认目标库的 InnoDB 存储设置');
    for (const table of tables) {
      if (!table.storage) throw Error('无法确认表「' + table.name + '」的来源行格式');
      assertInnoDbRowFormatSupported(table.storage, storageSettings, dialect);
    }
    const compressed = tables.filter(table => table.storage?.format === 'COMPRESSED');
    if (compressed.length) {
      await assertInnoDbCompressionCatalog(context, endpoint.database, compressed.map(table => table.name));
      await requireInnoDbCompressedWrites(context, '建表');
    }
    const smaller = tables.filter(table => table.storage!.pageSize > storageSettings.pageSize && table.indexes.length);
    if (smaller.length) {
      const charsets = await readInnoDbIndexCharsetWidths(context, 'CREATE');
      for (const table of smaller) {
        const columns = new Map(table.indexColumns);
        assertInnoDbIndexCapacity(table.indexes, name => columns.get(name), storageSettings.pageSize, table.storage!.format,
          charsets, '目标页大小及行格式的键长度上限', 'CREATE');
      }
    }
    // 源表沿用默认格式且目标的实际默认值一致时保留省略形式；否则明确写入已观测到的格式。
    destinations = destinations.map(table => table.usesDefaultRowFormat && table.storage!.format !== storageSettings.defaultFormat ?
      { ...table, usesDefaultRowFormat: undefined } : table);
    if (crossFamily) destinations = destinations.map(table => ({
      ...table, portableSql: true, mode: targetMode, dialect, version, context: { ...table.context, dialect },
    }));
    if (dialect === 'mysql') {
      const sameDatabase = facts.identifierCase === 0 || facts.identifierCase === '0' ? sourceDatabase === endpoint.database :
        sourceDatabase?.toLowerCase() === endpoint.database.toLowerCase();
      const identity = digest({ dialect, uuid: facts.uuid });
      // MySQL 的同库副本不能复用旧表的 CHECK 名。预览展示稳定的新名称，执行只使用该批已确认的名称。
      if (sameDatabase && source.definitions.every(table => table.serverIdentity === identity))
        destinations = destinations.map(table => ({ ...table, checks: table.checks.map(check => ({ ...check,
          name: 'tabrelio_chk_' + digest([table.name, check.name]).slice(0, 48) })) }));
      const checkNames = destinations.flatMap(table => table.checks.map(check => check.name));
      if (crossFamily && new Set(checkNames.map(name => name.toLowerCase())).size !== checkNames.length)
        throw Error('本批 CHECK 约束名称在目标 MySQL 中冲突，未发送建表');
      // 分块沿用服务端的名称排序规则，覆盖大小写等价的占名。账号看不到的冲突仍由原生 CREATE 拒绝。
      for (let start = 0; start < checkNames.length; start += 128) {
        const batch = checkNames.slice(start, start + 128);
        const { rows } = await query<{ name: string }[]>(context, 'SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS ' +
          "WHERE BINARY TABLE_SCHEMA = BINARY ? AND CONSTRAINT_TYPE = 'CHECK' AND CONSTRAINT_NAME IN (" + batch.map(() => '?').join(', ') + ') LIMIT 1',
        [endpoint.database, ...batch]);
        if (rows.length) throw Error('目标库已有同名 CHECK 约束：' + rows[0].name);
      }
    }
  }
  const keys = tables.flatMap(table => table.foreignKeys.map(key => key.name));
  if (keys.length) {
    if (new Set(keys.map(name => name.toLowerCase())).size !== keys.length) throw Error('本批外键约束名称冲突，未发送数据传输');
    const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.foreign_key_checks AS enabled');
    if (rows.length !== 1 || ![1, '1'].includes(rows[0].enabled as number | string)) throw Error('目标外键检查未启用，未发送数据传输');
    if (!existing) {
      const availability = await readSchemaForeignKeyAvailability(context, endpoint.database, keys);
      if (keys.some(name => availability?.[name] !== 'available')) throw Error('目标外键名称已被占用或目录未能完整核验，未发送数据传输');
    }
  }
  const parents = await readExistingTransferParents(context, endpoint, destinations, existing ? undefined : sourceParents, existing, crossFamily && !existing);
  if (crossFamily && !existing) {
    // 预览只编译目标 SQL，不执行建表。实际执行后继续从目标目录回读并核验定义。
    await structureTaskQuery(context, 'SET NAMES utf8mb4 COLLATE utf8mb4_bin');
    await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
    const noBackslashEscapes = targetMode.split(',').includes('NO_BACKSLASH_ESCAPES');
    for (const table of destinations) {
      const sql = transferCreateSql(endpoint, table, deferred.get(table.name));
      try {
        await structureTaskQuery(context, 'PREPARE tabrelio_transfer_create FROM ' + stringLiteral(sql, noBackslashEscapes));
      } catch (cause) {
        context.checkCancelled();
        // 驱动按 MySQL 表解释错误名，MariaDB 的同号错误可能有不同含义。
        const code = (cause as { errno?: unknown })?.errno;
        const detail = typeof code === 'number' && Number.isSafeInteger(code) ? '（数据库错误 ' + code + '）' : '';
        throw Error('目标服务器无法预编译表「' + table.name + '」的建表语句' + detail, { cause });
      }
      await structureTaskQuery(context, 'DEALLOCATE PREPARE tabrelio_transfer_create');
    }
  }
  return { stamp: digest([facts, schemas[0], dialect, version, parents, storageSettings, encodingStamp, collationMappings]),
    version, parents, sourceParents, collationChoices, collationRules, tables: destinations };
}

/** 较早的 JSON_TABLE 遇到 JSON null 会报错。必须先核对两端，避免到目标建表后才发现。 */
export function assertTransferJsonVersion(version: string, tables: readonly TransferRowTable[]): void {
  const patch = /^8\.0\.(\d+)(?!\d)/.exec(version)?.[1];
  if (patch !== undefined && Number(patch) < 21 && tables.some(table => table.dialect === 'mysql' &&
    table.columns.some(column => column.typeName === 'JSON')))
    throw Error('MySQL JSON 数据传输需要 MySQL 8.0.21 或更新的受支持版本');
}

/** MySQL 的 SQL 原生标记可能在转 JSON 文本时丢失；同一条读流检查根值和各层成员。 */
function transferJsonExpression(field: string, expression: string, dialect: TransferRowTable['dialect']): string {
  if (dialect === 'mariadb') return 'CASE WHEN JSON_VALID(' + field + ") = 0 THEN '!JSON' ELSE " + expression + ' END';
  // 无符号值直接转 DECIMAL 会先变成有符号整数。按实际写入的文本重解析，确认该值仍是无符号类型。
  const losesType = (value: string) => `CASE JSON_TYPE(${value}) WHEN 'UNSIGNED INTEGER' THEN
    JSON_TYPE(CAST(CAST(${value} AS CHAR CHARACTER SET utf8mb4) AS JSON)) <> 'UNSIGNED INTEGER'
    ELSE JSON_TYPE(${value}) NOT IN ('NULL','BOOLEAN','STRING','INTEGER','DOUBLE','ARRAY','OBJECT') END`;
  return 'CASE WHEN ' + losesType(field) + ' OR EXISTS (SELECT 1 FROM JSON_TABLE(JSON_EXTRACT(' + field +
    ",'$**.*','$**[*]'),'$[*]' COLUMNS(node JSON PATH '$')) AS transfer_nodes WHERE " + losesType('transfer_nodes.node') +
    ") THEN '!JSON' ELSE " + expression + ' END';
}

/** 按当前端点的完整列目录编译。条件允许使用未投影字段，值沿用表页的精确比较规则。 */
export function transferRowsWhere(table: TransferTable, condition: MysqlDataTransferRowFilter, group?: FilterGroup): string {
  const { where } = buildTableFilterSql(table, condition.filters, condition.filterMode, group, tableReadTextLiteral);
  if (!where) throw Error('表「' + table.name + '」未启用任何筛选条件');
  return ' WHERE ' + where;
}

/** 跨库核对、同步及替换共用完整范围，避免遗漏筛选树中的括号。 */
export function crossEngineMysqlWhere(table: TransferTable, filter: PostgresAdvancedTableFilter): string {
  return transferRowsWhere(table, { table: table.name, filterMode: filter.mode, filters: filter.rules }, filter.group);
}

/** 在同一快照预核单行上限，再逐行消费。条件同时作用于统计及读流。 */
export async function readTransferRows(context: TransferContext, endpoint: MysqlDataTransferEndpoint, table: TransferRowTable,
  remaining: { rows: number; bytes: number }, digestKey: Buffer,
  options: { accept?: (values: TransferValues, bytes: number) => Promise<void>; lock?: 'share' | 'update'; where?: string; keyedFrom?: string } = {}): Promise<TransferRows> {
  const from = qualified(endpoint.database, table.name), scope = (options.keyedFrom ?? from) + (options.where ?? '');
  const floating = table.columns.map(column => floatingType(column.typeName));
  const length = table.columns.map(({ expression }, i) => floating[i]
    ? 'IF(' + expression + ' IS NULL, 0, ' + floatingBytes * 2 + ') + 8'
    : 'COALESCE(OCTET_LENGTH(' + expression + '), 0) + 8').join(' + ');
  // 现有表写入以锁定当前读保护目标原值以及键范围；源端仍使用只读事务快照。
  const lock = options.lock === 'update' ? ' FOR UPDATE' : options.lock === 'share' ? table.dialect === 'mysql' ? ' FOR SHARE' : ' LOCK IN SHARE MODE' : '';
  const [size] = (await structureTaskQuery<Row[]>(context, 'SELECT COUNT(*) AS records, COALESCE(SUM(' + length + '),0) AS bytes, ' +
    'COALESCE(MAX(' + length + '),0) AS largest FROM ' + scope + lock)).rows;
  if ((options.where || options.keyedFrom) && (await structureTaskQuery<unknown[]>(context, 'SHOW WARNINGS LIMIT 1')).rows.length)
    throw Error('表「' + table.name + '」的筛选统计返回警告，请核对条件值');
  const records = Number(size?.records), bytes = Number(size?.bytes), largest = Number(size?.largest);
  if (![records, bytes, largest].every(value => Number.isSafeInteger(value) && value >= 0) ||
      records > remaining.rows || bytes > remaining.bytes || largest > limits.rowBytes)
    throw Error('所选表超过本次数据传输的行数或字节上限');
  const sql = 'SELECT ' + table.columns.map((column, index) => {
    const { expression } = column;
    const value = column.typeName === 'JSON' ? transferJsonExpression(from + '.' + identifier(column.name), expression, table.dialect) : expression;
    return value + ' AS v' + index;
  }).join(', ') +
    ' FROM ' + scope + ' LIMIT ' + (records + 1) + lock;
  let count = 0, actualBytes = 0, sum = 0n, started = false, ended = false;
  await consumeQueryFrames(context.managed, sql, floating.includes(true) ? 'binary' : 'text', {
    statementOrdinal: 1, ordinals: { results: 0, rows: 0 }, checkCancelled: context.checkCancelled,
    commandStarted: context.commandStarted, stop: context.stopRead,
    async consume(frame) {
      if (frame.resultOrdinal !== 1 || ended) throw Error('数据传输收到多余的结果集');
      if (frame.kind === 'rows-start' && !started) {
        if (frame.columns.length !== table.columns.length || frame.columns.some((column, i) =>
          column.name !== 'v' + i || floating[i] && column.type !== table.columns[i].typeName))
          throw Error('数据传输的字段目录已变化');
        started = true;
      } else if (frame.kind === 'row' && started) {
        const values = frame.values.map((value, index) => {
          if (value !== null && floating[index]) {
            if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('服务器返回无法精确保留的浮点数');
            // FLOAT 的二进制值可精确扩展到 DOUBLE。用固定字节编码，避免 JSON 把负零改成正零。
            const bits = Buffer.alloc(floatingBytes);
            bits.writeDoubleBE(value);
            return bits.toString('hex').toUpperCase();
          }
          if (value === '!JSON' && table.columns[index]?.typeName === 'JSON')
            throw Error('字段「' + table.columns[index].name + (table.dialect === 'mysql'
              ? '」含无法通过文本保真的 MySQL JSON 原生值' : '」含无效 JSON'));
          if (value !== null && (typeof value !== 'string' || value.length % 2 !== 0 || !/^[0-9A-F]*$/.test(value)))
            throw Error('服务器返回无法证明原值的字段');
          return value;
        });
        const rowBytes = values.reduce((total, value) => total + (value?.length ?? 0) + 8, 0);
        actualBytes += rowBytes;
        if (++count > records || actualBytes > bytes || rowBytes > limits.rowBytes) throw Error('实际数据超过所核对的行数或字节上限');
        sum = addTransferRowDigest(sum, digestKey, values);
        if (options.accept) await options.accept(values, rowBytes);
      } else if (frame.kind === 'rows-end' && started) {
        if (frame.warningCount !== 0) throw Error('数据读取返回警告或未确认终包');
        ended = true;
      } else throw Error('数据传输未获得完整的数据结果集');
    },
  });
  if (!ended || count !== records || actualBytes !== bytes) throw Error('快照行数或字节数不一致，未确认数据传输');
  return { records, digest: sum.toString(16), bytes };
}

/** 同一参数化 INSERT 用于预览和执行。二进制保留原字节，BIT、ENUM/SET 通过精确十进制保留位值和存储编号。 */
export function transferInsertSql(target: MysqlDataTransferEndpoint, table: TransferRowTable, rows: number): string {
  const writable = table.columns.filter(column => !column.generated);
  if (!writable.length) throw Error('表 ' + table.name + ' 至少需要一个可写字段');
  const head = 'INSERT INTO ' + qualified(target.database, table.name) + ' (' + writable.map(column => identifier(column.name)).join(', ') + ') VALUES ';
  const group = '(' + writable.map(transferValuePlaceholder).join(', ') + ')';
  return head + Array<string>(rows).fill(group).join(', ');
}

/** 加密暂存的浮点字节恢复为原数值，再按驱动 DOUBLE 参数绑定。 */
export function transferValuePlaceholder(column: TransferRowTable['columns'][number]): string {
  return column.binary ? 'UNHEX(?)' : transferUsesUnsignedInteger(column.typeName) ? mysqlUnsignedDecimalParameter : '?';
}

export function transferParameter(column: TransferRowTable['columns'][number], raw: string | null): string | number | null {
  if (raw === null || column.binary) return raw;
  const bytes = Buffer.from(raw, 'hex');
  if (!floatingType(column.typeName)) return bytes.toString('utf8');
  if (bytes.length !== floatingBytes) throw Error('数据传输暂存的浮点字节长度无效');
  const value = bytes.readDoubleBE();
  if (!Number.isFinite(value)) throw Error('数据传输暂存的浮点值无效');
  return value;
}

/** 参数传输不拼接记录值，按包限制分批；有警告或写入行数不符时由调用方回滚。 */
export function* transferInsertBatches(target: MysqlDataTransferEndpoint, table: TransferRowTable, values: TransferValues[]) {
  // 生成列仍留在暂存及整行摘要中，实际参数按同一列序跳过目标会计算的值。
  const fields = table.columns.flatMap((column, index) => column.generated ? [] : [{ column, index }]);
  let index = 0;
  while (index < values.length) {
    const params: (string | number | null)[] = [];
    let chunks = 0, bytes = 0;
    while (index < values.length && chunks < 100 && bytes < 512 * 1024) {
      for (const field of fields) {
        const value = transferParameter(field.column, values[index][field.index]);
        bytes += (value === null ? 0 : typeof value === 'number' ? floatingBytes : Buffer.byteLength(value)) + 8;
        params.push(value);
      }
      index++; chunks++;
    }
    yield { sql: transferInsertSql(target, table, chunks), parameters: params, chunks };
  }
}

export async function writeTransferRows(context: StructureTaskContext, target: MysqlDataTransferEndpoint, table: TransferRowTable, values: TransferValues[]) {
  for (const { sql, parameters, chunks } of transferInsertBatches(target, table, values)) {
    const { rows: result } = await query<ResultSetHeader>(context, sql, parameters);
    if (result.warningStatus !== 0 || result.affectedRows !== chunks) throw Error('目标写入返回警告或行数不一致');
  }
}
