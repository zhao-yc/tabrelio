import type { PostgresConnectionProfile } from '../shared/contracts';
import type { CrossEngineStructureColumn, CrossEngineStructureColumnChange, CrossEngineStructureColumnDifference,
  CrossEngineStructureComparison, CrossEngineStructureKey, CrossEngineStructureKeyDifference, CrossEngineStructureTableComparison } from '../shared/crossEngineStructureCompare';
import type { CrossEngineStructureCompareInput } from '../shared/postgresMysqlTransfer';
import { beginMysqlTransferSource, type TransferContext } from './mysqlDataTransfer';
import { mysqlPostgresCreateType } from './mysqlPostgresTransferCreate';
import { readPostgresStructureFacts } from './postgres/relationStructure';
import type { PostgresConnection } from './postgres/connection';
import { postgresMysqlCreateType } from './postgresMysqlTransferCreate';
import { readLockedPostgresTransferRelation, withPostgresMysqlSource } from './postgresMysqlTransferRows';
import { readSchemaComparisonTarget } from './schemaCompare';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { qualified } from './sql';
import { structureDocumentOf, structureTaskQuery } from './structureDefinition';
import { editableColumnType, tableDefinitionTokens } from './tableColumnDefinition';

type Pair = CrossEngineStructureCompareInput['tables'][number];
type MysqlDialect = 'mysql' | 'mariadb';
type Column = CrossEngineStructureColumn & { projection?: { type: string; note?: string } };
type Key = CrossEngineStructureKey & { kind: CrossEngineStructureKeyDifference['kind'] };
type Catalogue = { dialect: MysqlDialect | 'postgresql'; columns: Column[]; keys: Key[]; comment: string };
const binaryType = /^(?:BINARY|VARBINARY|TINYBLOB|BLOB|MEDIUMBLOB|LONGBLOB)\b/i;
const resultBytes = 16 * 1024 * 1024;

function columnFacts({ projection: _projection, ...column }: Column): CrossEngineStructureColumn { return column; }

/** 按两端目录顺序核对。显式映射优先，其余字段只配对到尚未使用的同名目标。 */
export function compareCrossEngineStructurePair(pair: Pair, source: Catalogue, target: Catalogue): CrossEngineStructureTableComparison {
  const sourceName = (name: string) => source.dialect === 'postgresql' ? name : name.toLowerCase();
  const targetName = (name: string) => target.dialect === 'postgresql' ? name : name.toLowerCase();
  const existingSource = new Set(source.columns.map(column => sourceName(column.name)));
  const configured = new Map((pair.fields ?? []).filter(field => existingSource.has(sourceName(field.source)))
    .map(field => [sourceName(field.source), field.target]));
  const reservedTargets = new Set([...configured.values()].map(targetName));
  const targetColumns = new Map(target.columns.map(column => [targetName(column.name), column]));
  const mappedNames = new Map<string, string>();
  const columns: CrossEngineStructureColumnDifference[] = [];
  for (const column of source.columns) {
    const { projection, ...left } = column, explicit = configured.get(sourceName(left.name));
    const expectedName = explicit ?? left.name, key = targetName(expectedName);
    const conflict = !explicit && reservedTargets.has(key);
    const existing = conflict ? undefined : targetColumns.get(key);
    const changes: CrossEngineStructureColumnChange[] = [];
    if (conflict) changes.push('name-conflict');
    else {
      reservedTargets.add(key);
      mappedNames.set(sourceName(left.name), existing?.name ?? expectedName);
      if (existing) targetColumns.delete(key);
      else changes.push('source-only');
    }
    if (!projection) changes.push('unsupported-type');
    if (existing) {
      if (projection && portableTypeKey(projection.type, target.dialect) !== portableTypeKey(existing.type, target.dialect)) changes.push('type');
      if (left.nullable !== existing.nullable) changes.push('nullable');
      if (left.position !== existing.position) changes.push('position');
      if (left.comment !== existing.comment) changes.push('comment');
      if (left.generated !== existing.generated) changes.push('generated');
      if (left.identity !== existing.identity) changes.push('identity');
    }
    columns.push({ source: left, ...(existing ? { target: columnFacts(existing) } : {}), expectedName,
      expectedType: projection?.type, note: projection?.note, changes });
  }
  for (const column of targetColumns.values()) columns.push({ target: columnFacts(column), changes: ['target-only'] });

  const keys: CrossEngineStructureKeyDifference[] = [];
  const unmatched = new Set(target.keys);
  for (const { kind, ...left } of source.keys) {
    const expected = left.columns.map(column => mappedNames.get(sourceName(column)));
    const expectedColumns = expected.every((name): name is string => name !== undefined) ? expected : undefined;
    const same = left.portable && expectedColumns && [...unmatched].find(key => key.kind === kind && key.portable &&
      key.columns.length === expectedColumns.length && key.columns.every((name, index) => targetName(name) === targetName(expectedColumns[index])));
    const right = same || (kind === 'primary' ? [...unmatched].find(key => key.kind === kind) : undefined);
    if (right) unmatched.delete(right);
    const status = !left.portable || !expectedColumns || right && !right.portable ? 'manual' :
      same ? 'same' : right ? 'different' : 'source-only';
    keys.push({ kind, source: left, ...(right ? { target: { name: right.name, columns: right.columns, portable: right.portable } } : {}), expectedColumns, status });
  }
  for (const { kind, ...key } of unmatched) keys.push({ kind, target: key, status: key.portable ? 'target-only' : 'manual' });
  return { source: pair.source, target: pair.target, sourceComment: source.comment, targetComment: target.comment, columns, keys };
}

function portableTypeKey(type: string, dialect: Catalogue['dialect']) {
  const value = type.trim().toLowerCase().replace(/\s+/g, ' ');
  if (dialect === 'postgresql') {
    return value.replace(/^timestamp (with(?:out)? time zone)$/, 'timestamp(6) $1').replace(/\s+/g, '');
  }
  // 整数显示宽度不是取值范围。仍保留 UNSIGNED 和 ZEROFILL。
  return value.replace(/^integer\b/, 'int').replace(/^numeric\b/, 'decimal')
    .replace(/^(tinyint|smallint|mediumint|int|bigint)\(\d+\)/, '$1').replace(/^datetime\(0\)$/, 'datetime').replace(/\s+/g, '');
}

async function readPostgresCatalogue(connection: PostgresConnection, name: string, mysql: MysqlDialect): Promise<Catalogue> {
  const relation = await readLockedPostgresTransferRelation(connection, name);
  const { oid, output } = await readPostgresStructureFacts(connection, name);
  if (oid !== relation.oid) throw Error('PostgreSQL 表目录已变化，请重新比较');
  const types = new Map(relation.columns.map((column, index) => [column.name, relation.typeOids[index]]));
  const fields = output.columns.map((column, index) => {
    const oid = types.get(column.name);
    if (!oid) throw Error('无法核对 PostgreSQL 字段类型');
    let projection: Column['projection'];
    try {
      const converted = postgresMysqlCreateType(oid, column.type, { dialect: mysql });
      projection = { type: converted.sql, note: converted.note };
    } catch { /* 不可转换的来源列仍参与结构比较。 */ }
    return { name: column.name, type: column.type, position: index + 1, nullable: column.nullable,
      comment: column.comment ?? '', generated: !!column.generation, identity: !!column.identity, projection };
  });
  const deferrable = new Set(output.constraints.filter(item => item.deferrable).map(item => item.name));
  const keys = output.indexes.filter(index => index.unique).map((index): Key => {
    const parts = index.parts?.filter(part => part.key) ?? [];
    return { kind: index.primary ? 'primary' : 'unique', name: index.name, columns: parts.map(part => part.column ?? '表达式'),
      portable: index.method === 'btree' && index.valid && index.ready && parts.length > 0 &&
        parts.every(part => part.column && !part.descending && !part.nullsFirst) && !index.nullsNotDistinct &&
        !deferrable.has(index.constraint ?? '') && !index.parts?.some(part => !part.key) && !/\)\s+(WHERE|WITH)\b/i.test(index.definition) };
  });
  return { dialect: 'postgresql', columns: fields, keys, comment: output.comment ?? '' };
}

async function readMysqlCatalogue(context: TransferContext, endpoint: { connectionId: string; database: string }, name: string):
  Promise<Catalogue & { dialect: MysqlDialect }> {
  const table = qualified(endpoint.database, name);
  await structureTaskQuery(context, 'SELECT 1 FROM ' + table + ' LIMIT 0');
  const read = await readSchemaComparisonTarget(context, { ...endpoint, table: name });
  const document = structureDocumentOf(read), nullability = new Map(read.nullability), encodings = new Map(read.encodings.map(column => [column.name, column]));
  const columns = document.columns.map((column, index) => {
    const type = column.type.raw, token = tableDefinitionTokens(type, read.context)[0];
    const typeName = read.context.dialect === 'mariadb' && editableColumnType(column, read.context, encodings.get(column.name))?.kind === 'json'
      ? 'JSON' : token?.value.toUpperCase() ?? '';
    const nullable = nullability.get(column.name);
    if (nullable === undefined) throw Error('无法核对 MySQL／MariaDB 字段可空性');
    let projection: Column['projection'];
    try {
      const converted = mysqlPostgresCreateType({ name: column.name, type, typeName, binary: binaryType.test(type) });
      projection = { type: converted.display, ...(converted.range ? { note: `来源范围 ${converted.range[0]} 至 ${converted.range[1]}` } : {}) };
    } catch { /* 不可转换的来源列仍参与结构比较。 */ }
    return { name: column.name, type: typeName === 'JSON' ? 'JSON' : type, position: index + 1, nullable, comment: column.comment ?? '',
      generated: column.attributes.some(attribute => attribute.kind === 'generated'),
      identity: column.attributes.some(attribute => attribute.kind === 'auto-increment'), projection };
  });
  const keys = readSchemaCompareIndexes(document).indexes.flatMap((index): Key[] => index.kind === 'primary' || index.kind === 'unique' ? [{
    kind: index.kind, name: index.name, columns: index.parts.map(part => part.columnName ?? '表达式'),
    portable: (!index.method || index.method.toLowerCase() === 'btree') && !index.opaqueReasons.length && index.parts.length > 0 &&
      index.parts.every(part => part.columnName && !part.prefixLength && part.direction !== 'desc' && !part.opaqueReasons.length),
  }] : []);
  const metadata = await structureTaskQuery<{ comment: string }[]>(context, `SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES
    WHERE BINARY TABLE_SCHEMA=BINARY ? AND BINARY TABLE_NAME=BINARY ? LIMIT 2`, undefined, [endpoint.database, name]);
  const comment = metadata.rows[0]?.comment;
  if (metadata.rows.length !== 1 || typeof comment !== 'string') throw Error('无法核对 MySQL／MariaDB 表备注');
  return { dialect: read.context.dialect, columns, keys, comment };
}

/** 沿用数据核对的独占只读事务和对象锁。行数据不参与结构核对。 */
export async function compareCrossEngineStructure(context: TransferContext, input: CrossEngineStructureCompareInput,
  profile: PostgresConnectionProfile): Promise<CrossEngineStructureComparison> {
  const reverse = 'direction' in input, pg = reverse ? input.target : input.source, my = reverse ? input.source : input.target;
  await beginMysqlTransferSource(context);
  const tables = await withPostgresMysqlSource(context, pg, profile, async connection => {
    const compared: CrossEngineStructureTableComparison[] = [];
    let bytes = 0;
    for (const pair of input.tables) {
      context.checkCancelled();
      const network = await readMysqlCatalogue(context, my, reverse ? pair.source : pair.target);
      const postgres = await readPostgresCatalogue(connection, reverse ? pair.target : pair.source, network.dialect);
      const table = reverse ? compareCrossEngineStructurePair(pair, network, postgres) : compareCrossEngineStructurePair(pair, postgres, network);
      bytes += Buffer.byteLength(JSON.stringify(table));
      if (bytes > resultBytes) throw Error('跨库结构比较超过结果上限，请分批比较');
      compared.push(table);
    }
    return compared;
  });
  await structureTaskQuery(context, 'COMMIT');
  return { tables };
}
