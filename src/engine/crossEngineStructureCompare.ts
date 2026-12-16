import { createHmac, randomBytes } from 'node:crypto';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { crossEngineStructureStatements, type CrossEngineStructureAddition } from '../shared/crossEngineStructureCompare';
import type { CrossEngineStructureColumn, CrossEngineStructureColumnChange, CrossEngineStructureColumnDifference,
  CrossEngineStructureComparison, CrossEngineStructureKey, CrossEngineStructureKeyDifference, CrossEngineStructureTableComparison } from '../shared/crossEngineStructureCompare';
import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { postgresDdlLiteral, postgresDdlText, postgresNewIdentifier } from '../shared/postgresCreateTable';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import type { CrossEngineStructureApplyInput, CrossEngineStructureCompareInput } from '../shared/postgresMysqlTransfer';
import { projectStructureDefault, readMysqlStructureDefault, readPostgresStructureDefault, structureAdditionDefaultSql } from './crossEngineStructureDefaults';
import { beginMysqlTransferSource, type TransferContext } from './mysqlDataTransfer';
import { mysqlPostgresCreateType } from './mysqlPostgresTransferCreate';
import { readPostgresStructureFacts } from './postgres/relationStructure';
import type { PostgresConnection } from './postgres/connection';
import { postgresMysqlCreateType } from './postgresMysqlTransferCreate';
import { readLockedPostgresTransferRelation, withPostgresMysqlSource } from './postgresMysqlTransferRows';
import { readSchemaComparisonTarget } from './schemaCompare';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { identifier, qualified, stringLiteral } from './sql';
import { structureDocumentOf, structureTaskQuery } from './structureDefinition';
import { editableColumnType, tableDefinitionTokens } from './tableColumnDefinition';

type Pair = CrossEngineStructureCompareInput['tables'][number];
type MysqlDialect = 'mysql' | 'mariadb';
type Column = CrossEngineStructureColumn & { projection?: { type: string; note?: string; addType?: string }; plain?: boolean };
type Key = CrossEngineStructureKey & { kind: CrossEngineStructureKeyDifference['kind'] };
type Catalogue = { dialect: MysqlDialect | 'postgresql'; columns: Column[]; keys: Key[]; comment: string;
  stamp?: unknown; editable?: boolean; noBackslashEscapes?: boolean; emptyStringIsNull?: boolean; constantAddition?: boolean };
type Owner = { owner: string; revision: number };
type Scope = Pick<CrossEngineStructureCompareInput, 'source' | 'target'>;
type Target = <T>(action: (connection: PostgresConnection) => Promise<T>) => Promise<T>;
const binaryType = /^(?:BINARY|VARBINARY|TINYBLOB|BLOB|MEDIUMBLOB|LONGBLOB)\b/i;
const resultBytes = 16 * 1024 * 1024;
const additionKey = randomBytes(32);
const noRows = { rows: 0, bytes: 0 };

function columnFacts({ projection: _projection, plain: _plain, ...column }: Column): CrossEngineStructureColumn { return column; }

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
    const { projection } = column, left = columnFacts(column), explicit = configured.get(sourceName(left.name));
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
      const expectedDefault = projectStructureDefault(left.defaultValue, target.dialect === 'postgresql');
      if (expectedDefault?.kind === 'manual' || existing.defaultValue?.kind === 'manual') changes.push('unsupported-default');
      else if (expectedDefault?.kind !== existing.defaultValue?.kind || expectedDefault?.value !== existing.defaultValue?.value) changes.push('default');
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
  await connection.query('SET LOCAL standard_conforming_strings = on', undefined, noRows);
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
      projection = { type: converted.sql, note: converted.note, addType: converted.sql };
    } catch { /* 不可转换的来源列仍参与结构比较。 */ }
    return { name: column.name, type: column.type, position: index + 1, nullable: column.nullable,
      comment: column.comment ?? '', generated: !!column.generation, identity: !!column.identity, projection,
      defaultValue: readPostgresStructureDefault(column.defaultExpression, column.type),
      plain: !column.generation && !column.identity };
  });
  const deferrable = new Set(output.constraints.filter(item => item.deferrable).map(item => item.name));
  const keys = output.indexes.filter(index => index.unique).map((index): Key => {
    const parts = index.parts?.filter(part => part.key) ?? [];
    return { kind: index.primary ? 'primary' : 'unique', name: index.name, columns: parts.map(part => part.column ?? '表达式'),
      portable: index.method === 'btree' && index.valid && index.ready && parts.length > 0 &&
        parts.every(part => part.column && !part.descending && !part.nullsFirst) && !index.nullsNotDistinct &&
        !deferrable.has(index.constraint ?? '') && !index.parts?.some(part => !part.key) && !/\)\s+(WHERE|WITH)\b/i.test(index.definition) };
  });
  return { dialect: 'postgresql', columns: fields, keys, comment: output.comment ?? '',
    editable: !!output.editStamp, constantAddition: (output.serverVersion ?? 0) >= 110000,
    stamp: [connection.serverIdentity, relation.fingerprint, output] };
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
      projection = { type: converted.display, ...(converted.range ? { note: `来源范围 ${converted.range[0]} 至 ${converted.range[1]}` } : { addType: converted.sql }) };
    } catch { /* 不可转换的来源列仍参与结构比较。 */ }
    return { name: column.name, type: typeName === 'JSON' ? 'JSON' : type, position: index + 1, nullable, comment: column.comment ?? '',
      generated: column.attributes.some(attribute => attribute.kind === 'generated'),
      identity: column.attributes.some(attribute => attribute.kind === 'auto-increment'), projection,
      defaultValue: readMysqlStructureDefault(column.default, typeName === 'JSON' ? 'JSON' : type),
      plain: column.attributes.every(attribute => ['nullable', 'default', 'comment', 'charset', 'collation'].includes(attribute.kind)) };
  });
  const keys = readSchemaCompareIndexes(document).indexes.flatMap((index): Key[] => index.kind === 'primary' || index.kind === 'unique' ? [{
    kind: index.kind, name: index.name, columns: index.parts.map(part => part.columnName ?? '表达式'),
    portable: (!index.method || index.method.toLowerCase() === 'btree') && !index.opaqueReasons.length && index.parts.length > 0 &&
      index.parts.every(part => part.columnName && !part.prefixLength && part.direction !== 'desc' && !part.opaqueReasons.length),
  }] : []);
  const metadata = await structureTaskQuery<{ comment: string; engine: string; partitioned: string }[]>(context,
    `SELECT t.TABLE_COMMENT AS comment,t.ENGINE AS engine, IF(EXISTS(SELECT 1 FROM information_schema.PARTITIONS p
      WHERE BINARY p.TABLE_SCHEMA=BINARY t.TABLE_SCHEMA AND BINARY p.TABLE_NAME=BINARY t.TABLE_NAME AND p.PARTITION_NAME IS NOT NULL), 'YES', 'NO') AS partitioned
      FROM information_schema.TABLES t WHERE BINARY t.TABLE_SCHEMA=BINARY ? AND BINARY t.TABLE_NAME=BINARY ? LIMIT 2`,
    undefined, [endpoint.database, name]);
  const meta = metadata.rows[0];
  if (metadata.rows.length !== 1 || typeof meta.comment !== 'string') throw Error('无法核对 MySQL／MariaDB 表备注');
  // 表选项中的自增计数会随数据写入改变。签名绑定字段和约束定义、实际库表及服务器身份。
  return { dialect: read.context.dialect, columns, keys, comment: meta.comment, editable: meta.engine === 'InnoDB' && meta.partitioned === 'NO',
    constantAddition: true, emptyStringIsNull: read.normalizedMode.split(',').includes('EMPTY_STRING_IS_NULL'),
    stamp: [read.identity, read.normalizedMode, read.tableEncoding, read.encodings, document.items, meta],
    noBackslashEscapes: read.context.mode.noBackslashEscapes };
}

/** 普通字段携带可精确表示的常量默认值；非空字段用该常量初始化已存在的记录。 */
function additionFor(scope: Scope, pair: Pair, source: Catalogue, target: Catalogue, table: CrossEngineStructureTableComparison,
  owner: Owner): CrossEngineStructureAddition | undefined {
  if (!target.editable) return;
  const pg = target.dialect === 'postgresql';
  const pgName = pg ? postgresRelationName(pair.target) : undefined;
  const tableName = pgName ? postgresIdentifier(pgName.schema) + '.' + postgresIdentifier(pgName.name) : qualified(scope.target.database, pair.target);
  const confirmation = scope.target.database + '.' + (pgName ? pgName.schema + '.' + pgName.name : pair.target);
  const byName = new Map(source.columns.map(column => [column.name, column]));
  const fields: CrossEngineStructureAddition['fields'] = [];
  for (const diff of table.columns) {
    if (diff.changes.length !== 1 || diff.changes[0] !== 'source-only' || !diff.source || !diff.expectedName) continue;
    const sourceColumn = byName.get(diff.source.name), addType = sourceColumn?.projection?.addType;
    if (!sourceColumn?.plain || !addType) continue;
    const value = projectStructureDefault(sourceColumn.defaultValue, pg);
    const defaultSql = value && target.constantAddition &&
      structureAdditionDefaultSql(value, addType, pg, target.noBackslashEscapes, target.emptyStringIsNull);
    if (value ? !defaultSql : !sourceColumn.nullable) continue;
    const name = diff.expectedName, remark = sourceColumn.comment;
    if (!(pg ? postgresNewIdentifier : mysqlBackupTableName).safeParse(name).success || !postgresDdlText.safeParse(remark).success ||
        !pg && [...remark].length > 1024) continue;
    const quoted = pg ? postgresIdentifier(name) : identifier(name);
    const encoding = !pg && /^(VARCHAR\(|LONGTEXT$)/i.test(addType) ? ' CHARACTER SET utf8mb4' : '';
    const comment = remark && pg ? 'COMMENT ON COLUMN ' + tableName + '.' + quoted + ' IS ' + postgresDdlLiteral(remark) : undefined;
    const inline = remark && !pg ? ' COMMENT ' + stringLiteral(remark, target.noBackslashEscapes) : '';
    const nullable = sourceColumn.nullable ? ' NULL' : ' NOT NULL';
    const defaultClause = defaultSql ? ' DEFAULT ' + defaultSql : '';
    fields.push({ name: sourceColumn.name, target: name, clause: 'ADD COLUMN ' + quoted + ' ' + addType + encoding + nullable + defaultClause + inline, comment });
  }
  if (!fields.length) return;
  const plan = { confirmation, tableSql: (pg ? 'ONLY ' : '') + tableName, instant: !pg, fields };
  const stamp = createHmac('sha256', additionKey)
    .update(JSON.stringify([owner, scope.source, scope.target, pair, source.stamp, target.stamp, plan])).digest('hex');
  return { ...plan, stamp };
}

/** 沿用数据核对的独占只读事务和对象锁。行数据不参与结构核对。 */
export async function compareCrossEngineStructure(context: TransferContext, input: CrossEngineStructureCompareInput,
  profile: PostgresConnectionProfile, owner: Owner): Promise<CrossEngineStructureComparison> {
  const reverse = 'direction' in input, pg = reverse ? input.target : input.source, my = reverse ? input.source : input.target;
  await beginMysqlTransferSource(context);
  const tables = await withPostgresMysqlSource(context, pg, profile, async connection => {
    await connection.query('SET LOCAL search_path = pg_catalog', undefined, noRows);
    const compared: CrossEngineStructureTableComparison[] = [];
    let bytes = 0;
    for (const pair of input.tables) {
      context.checkCancelled();
      const network = await readMysqlCatalogue(context, my, reverse ? pair.source : pair.target);
      const postgres = await readPostgresCatalogue(connection, reverse ? pair.target : pair.source, network.dialect);
      const [source, target] = reverse ? [network, postgres] : [postgres, network];
      const table = compareCrossEngineStructurePair(pair, source, target);
      table.addition = additionFor(input, pair, source, target, table, owner);
      bytes += Buffer.byteLength(JSON.stringify(table));
      if (bytes > resultBytes) throw Error('跨库结构比较超过结果上限，请分批比较');
      compared.push(table);
    }
    return compared;
  });
  await structureTaskQuery(context, 'COMMIT');
  return { tables };
}

function additionStatements(input: CrossEngineStructureApplyInput, source: Catalogue, target: Catalogue, owner: Owner) {
  const [pair] = input.tables, table = compareCrossEngineStructurePair(pair, source, target);
  const plan = additionFor(input, pair, source, target, table, owner);
  if (!plan || input.stamp !== plan.stamp || input.confirmation !== plan.confirmation)
    throw Error('两端表结构已变化或目标名称有误，请重新比较后确认');
  return { sql: crossEngineStructureStatements(plan, input.selected),
    names: plan.fields.filter(field => input.selected.includes(field.name)).map(field => field.target) };
}

function verifyAddition(pair: Pair, source: Catalogue, before: Catalogue, after: Catalogue, names: string[]) {
  const result = compareCrossEngineStructurePair(pair, source, after);
  if (after.columns.length !== before.columns.length + names.length ||
      JSON.stringify(after.columns.slice(0, before.columns.length)) !== JSON.stringify(before.columns) ||
      JSON.stringify(after.keys) !== JSON.stringify(before.keys) || after.comment !== before.comment ||
      names.some((name, index) => {
        const actual = after.columns[before.columns.length + index];
        const difference = result.columns.find(column => column.target?.name === name);
        return actual.name !== name || !actual.plain || !difference ||
          difference.changes.some(change => change !== 'position');
      })) throw Error('新增字段或原表定义的回读与预览不一致');
}

/** 锁定目标后重算同一计划。PG 回读通过才提交，InnoDB 只发送单条即时 DDL。 */
export async function applyCrossEngineStructure(context: TransferContext, input: CrossEngineStructureApplyInput, owner: Owner,
  profile: PostgresConnectionProfile, useTarget: Target, submitting: () => void) {
  const [pair] = input.tables;
  if ('direction' in input) {
    await beginMysqlTransferSource(context);
    const source = await readMysqlCatalogue(context, input.source, pair.source);
    return useTarget(async connection => {
      if (connection.database !== input.target.database || !connection.serverIdentity) throw Error('无法核对实际 PostgreSQL 目标库');
      const { schema, name } = postgresRelationName(pair.target);
      await connection.query('BEGIN ISOLATION LEVEL READ COMMITTED', undefined, noRows);
      let commit = false;
      try {
        await connection.query("SET LOCAL lock_timeout = '5s'", undefined, noRows);
        await connection.query('SET LOCAL search_path = pg_catalog', undefined, noRows);
        await connection.query('LOCK TABLE ONLY ' + postgresIdentifier(schema) + '.' + postgresIdentifier(name) + ' IN ACCESS EXCLUSIVE MODE', undefined, noRows);
        const target = await readPostgresCatalogue(connection, pair.target, source.dialect);
        const { sql, names } = additionStatements(input, source, target, owner);
        for (const statement of sql) {
          context.checkCancelled();
          await connection.query(statement, undefined, noRows);
        }
        verifyAddition(pair, source, target, await readPostgresCatalogue(connection, pair.target, source.dialect), names);
        context.checkCancelled();
        submitting();
        commit = true;
        const reply = await connection.query('COMMIT', undefined, noRows);
        const state = connection.state();
        if (reply.postgresCommand !== 'COMMIT' || !state.transactionKnown || state.transactionOpen) throw Error('未确认提交');
        return { added: names.length };
      } catch (reason) {
        if (commit) throw Error('PostgreSQL 补列提交结果待核对，请重新比较目标表');
        await connection.query('ROLLBACK', undefined, noRows).catch(() => undefined);
        throw reason;
      }
    });
  }
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  await structureTaskQuery(context, 'LOCK TABLES ' + qualified(input.target.database, pair.target) + ' WRITE');
  let submitted = false;
  try {
    return await withPostgresMysqlSource(context, input.source, profile, async connection => {
      await connection.query('SET LOCAL search_path = pg_catalog', undefined, noRows);
      const target = await readMysqlCatalogue(context, input.target, pair.target);
      const source = await readPostgresCatalogue(connection, pair.source, target.dialect);
      const { sql, names } = additionStatements(input, source, target, owner);
      await structureTaskQuery(context, sql[0], () => { submitted = true; submitting(); });
      verifyAddition(pair, source, target, await readMysqlCatalogue(context, input.target, pair.target), names);
      return { added: names.length };
    });
  } catch (reason) {
    if (submitted) {
      const code = (reason as { code?: string })?.code;
      if (typeof code === 'string' && /^ER_[A-Z_0-9]+$/.test(code)) throw Error('服务器返回补列错误（' + code + '），请重新比较实际结构');
      throw Error('目标补列发送后未能完成核验，请重新比较实际结构');
    }
    throw reason;
  } finally {
    // 独立会话关闭时也会释放写锁。
    await structureTaskQuery(context, 'UNLOCK TABLES').catch(() => undefined);
  }
}
