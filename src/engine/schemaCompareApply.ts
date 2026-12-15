import type { ResultSetHeader } from 'mysql2';
import { isSchemaPrimaryKeyChange, needsSchemaCapacityValueCheck, schemaCompareDefaultEncoding, schemaCompareRowFormat, type SchemaCompareApplyResult, type SchemaComparePreview, type SchemaCompareResult } from '../shared/schemaCompare';
import { readSchemaCompareForeignKeys, readSchemaComparisonTarget, readSchemaForeignKeyAvailability, readSchemaRenameForeignKeyColumns, type SchemaComparisonSnapshot } from './schemaCompare';
import { schemaCompareAlterOptions, schemaCompareNeedsCheckedCopy, schemaCompareSupportsColumnChange } from './schemaComparePreview';
import { compareSchemaSnapshots } from './schemaCompareProjection';
import { usesPortableSchemaDefinitions } from './schemaComparePortable';
import { identifier, qualified, stringLiteral } from './sql';
import { assertStructureDefinitionUnchanged, structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { sameTableColumnAutoIncrementMode } from './tableColumnAutoIncrementSql';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { assertSchemaCapacityIndexes, assertSchemaColumnValues, schemaCapacityWarningsVerified } from './schemaCompareCapacity';
import { comparisonRowKey } from './schemaCompareNamespace';
import { assertSchemaIndexAndColumnDependencies } from './schemaCompareIndexes';
import { assertSchemaColumnDropTriggers, isSchemaColumnDrop } from './schemaCompareColumnDrops';
import { addsSchemaForeignKey, assertPairedSchemaForeignKeyParents, assertSchemaForeignKeySwaps, schemaForeignKeyFinalSql, schemaForeignKeyLockTables } from './schemaCompareForeignKeys';
import { readTableCommentTail, tableTailWithoutComment } from './tableCommentSql';
import { readTableCommentBudget } from './tableCommentRead';
import { validateTableComment } from '../shared/tableComment';
import { schemaTableCommentValue, schemaTableDefaultEncoding, schemaTableOptionsSignature } from './schemaCompareTableOptions';
import { assertSchemaCheckPlans, readSchemaChecks } from './schemaCompareChecks';
import { readTableDefaultEncodingCatalog } from './tableDefaultEncodingCatalog';
import { planTableDefaultEncoding, tableDefaultEncodingClause, tableDefaultEncodingColumnReasons } from './tableDefaultEncodingSql';
import { sameTableEncodingPair } from '../shared/tableDefaultEncoding';
import { assertSchemaColumnCollationPlans } from './schemaCompareColumnCollation';
import { assertInnoDbCompressionCatalog, isSchemaRowFormat, requireInnoDbCompressedWrites, requireInnoDbStrictMode, sameSchemaRowStorage, schemaRowStorageOptions, schemaRowStoragePlan } from './schemaCompareRowFormat';
import { schemaRenamedColumns, schemaRenameForeignKeyReason, schemaRenameRequiresForeignKeyCheck, schemaRenameSql, verifySchemaColumnRenames } from './schemaCompareColumnRenames';

/** 只合并引擎生成的变更。同名外键恢复原名时另发一条原子 ALTER。 */
export function schemaSynchronizationSql(target: SchemaComparisonSnapshot, report: Pick<SchemaCompareResult, 'rows'>, preview: SchemaComparePreview): string | undefined {
  if (!preview.statements.length || preview.blocked.length || !target.namespace || !/^(?:8\.[04]\.|10\.11\.|11\.4\.)/.test(target.serverVersion)) return;
  const document = structureDocumentOf(target);
  const tail = tableDefinitionTokens(document.tail.raw, target.context);
  if (!tail.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'ENGINE' &&
    tail[index + 1]?.value === '=' && tail[index + 2]?.value.toUpperCase() === 'INNODB')) return;
  if (!target.normalizedMode.split(',').some(mode => mode === 'STRICT_TRANS_TABLES' || mode === 'STRICT_ALL_TABLES')) return;
  if (preview.statements.some(statement => statement.renameColumnFrom)) return schemaRenameSql(target, preview.statements);
  const prefix = 'ALTER TABLE ' + qualified(target.target.database, target.target.table) + ' ';
  const clauses = preview.statements.map(statement => {
    if (!statement.sql.startsWith(prefix) || !statement.sql.endsWith(';')) return;
    const row = report.rows.find(item => item.category === statement.category && item.name === statement.name);
    if (statement.category === 'tableOptions') {
      if (row?.status !== 'changed' || !['COMMENT', schemaCompareDefaultEncoding, schemaCompareRowFormat].includes(row.name) || !row.source) return;
      if (row.name === 'COMMENT') {
        // 注释已按目标会话重新编码，源审查片段可能使用不同的反斜杠转义。
        const sql = statement.sql.slice(prefix.length, -1);
        const tokens = tableDefinitionTokens(sql, target.context);
        return tokens.length === 3 && tokens[0].value === 'COMMENT' && tokens[1].value === '=' && tokens[2].kind === 'string' ? sql : undefined;
      }
      if (row.name === schemaCompareDefaultEncoding) {
        const clause = preview.tableDefaultEncoding ? tableDefaultEncodingClause(preview.tableDefaultEncoding) : row.source.rawSql;
        return statement.sql === prefix + clause + ';' ? clause : undefined;
      }
      const clearBlock = isSchemaRowFormat(statement) && target.rowStorage?.format === 'COMPRESSED' && !row.source.rawSql.includes('KEY_BLOCK_SIZE');
      const clause = row.source.rawSql + (clearBlock ? ', KEY_BLOCK_SIZE = 0' : '');
      return statement.sql === prefix + clause + ';' ? clause : undefined;
    }
    if (statement.category === 'checks') {
      if (!statement.checkChange || row?.status !== (statement.checkChange === 'drop' ? 'removed' : statement.checkChange === 'add' ? 'added' : 'changed')) return;
      return statement.sql.slice(prefix.length, -1);
    }
    if (statement.indexChange) {
      const primary = isSchemaPrimaryKeyChange(statement);
      if (statement.indexChange === 'add') {
        if (statement.destructive || row?.status !== 'added' || !row.source) return;
        if (!primary) return statement.category === 'indexes' && /^ADD (?:UNIQUE )?KEY /.test(statement.sql.slice(prefix.length))
          ? statement.sql.slice(prefix.length, -1) : undefined;
        const add = 'ADD ' + row.source.rawSql.trim();
        return statement.sql === prefix + add + ';' || statement.sql.startsWith(prefix + 'ADD PRIMARY KEY (')
          ? statement.sql.slice(prefix.length, -1) : undefined;
      }
      if (statement.category !== 'indexes' || !statement.destructive) return;
      const drop = primary ? 'DROP PRIMARY KEY' : 'DROP INDEX ' + identifier(statement.name);
      if (statement.indexChange === 'drop') return row?.status === 'removed' && statement.sql === prefix + drop + ';' ? drop : undefined;
      if (row?.status !== 'changed' || !row.source) return;
      const start = prefix + drop + ',\n  ADD ';
      const name = identifier(statement.name);
      // 重建索引的注释及方向按目标方言生成，不能与源原片段作字符串等值比较。
      const projected = primary ? statement.sql.startsWith(start + 'PRIMARY KEY (') :
        statement.sql.startsWith(start + 'KEY ' + name + ' (') || statement.sql.startsWith(start + 'UNIQUE KEY ' + name + ' (');
      if (statement.sql === start + row.source.rawSql.trim() + ';' || projected)
        return statement.sql.slice(prefix.length, -1);
      return;
    }
    if (statement.foreignKeyReplacement) {
      if (statement.category !== 'foreignKeys' || !statement.destructive || row?.status !== 'changed') return;
      return statement.sql.slice(prefix.length, -1);
    }
    if (statement.destructive) {
      const object = isSchemaColumnDrop(statement) ? 'COLUMN' : statement.category === 'foreignKeys' ? 'FOREIGN KEY' : undefined;
      const clause = `DROP ${object} ${identifier(statement.name)}`;
      return object && row?.status === 'removed' && statement.sql === prefix + clause + ';' ? clause : undefined;
    }
    if (statement.generatedColumn) {
      const action = statement.generatedColumn === 'add' ? 'ADD' : 'MODIFY';
      if (statement.category !== 'columns' || row?.status !== (action === 'ADD' ? 'added' : 'changed') ||
          !statement.sql.startsWith(prefix + action + ' COLUMN ' + identifier(statement.name) + ' ')) return;
      return statement.sql.slice(prefix.length, -1);
    }
    const changesCapacity = !!statement.increasesCapacity || needsSchemaCapacityValueCheck(statement);
    // 类型变更由引擎生成。缩容及精确数值转换另外在目标表锁内检查值域。
    if (statement.category === 'columns' && row?.status === 'added' && row.source) {
      const tokens = tableDefinitionTokens(statement.sql.slice(prefix.length, -1), target.context);
      const notNull = tokens.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'NOT' &&
        tokens[index + 1]?.kind === 'word' && tokens[index + 1].value.toUpperCase() === 'NULL');
      if (notNull && !tokens.some(token => token.kind === 'word' && token.value.toUpperCase() === 'DEFAULT')) return;
    } else if (!(statement.category === 'columns' && row?.status === 'changed' &&
        schemaCompareSupportsColumnChange(row, changesCapacity, !!statement.columnCollation, !!statement.columnCharset) &&
        row.changedProperties.includes('type') === changesCapacity && row.changedProperties.includes('collation') === !!statement.columnCollation &&
        row.changedProperties.includes('charset') === !!statement.columnCharset && row.changedProperties.includes('position') === !!statement.movesColumn &&
        row.changedProperties.includes('nullable') === !!statement.nullability) &&
        !(statement.category === 'indexes' && row?.status === 'added') &&
        !(statement.category === 'foreignKeys' && row?.status === 'added' && target.foreignKeyAvailability?.[statement.name] === 'available')) return;
    return statement.sql.slice(prefix.length, -1);
  });
  const options = schemaCompareAlterOptions(target, preview.statements);
  if (!options || clauses.some(clause => !clause)) return;
  const first = prefix + [...clauses, ...options].join(',\n  ') + ';';
  const finalSql = schemaForeignKeyFinalSql(prefix, preview.statements);
  return finalSql ? first + '\n' + finalSql : first;
}

/** 使用执行连接复核完整定义和名称目录，所有检查完成前不能提交 ALTER。 */
export async function checkSchemaSynchronizationTarget(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview, plannedTables?: ReadonlySet<string>): Promise<void> {
  const columnCollation = preview.statements.some(statement => statement.columnCollation);
  const generated = preview.statements.some(statement => statement.generatedColumn) || columnCollation && !!target.generatedColumns?.length;
  const storage = preview.statements.find(isSchemaRowFormat);
  const current = await readSchemaComparisonTarget(context, target.target, {
    generated, storage: !!storage, requireForeignKeyCatalog: !!target.provenForeignKeys,
  });
  assertStructureDefinitionUnchanged(target, current);
  if (target.provenForeignKeys && JSON.stringify(target.provenForeignKeys) !== JSON.stringify(current.provenForeignKeys))
    throw Error('目标表外键目录已变化，请重新比较；未发送 ALTER');
  if (generated && (!current.generatedColumns || JSON.stringify(current.generatedColumns) !== JSON.stringify(target.generatedColumns)))
    throw Error('目标生成列目录已变化，未发送结构同步');
  if (JSON.stringify(current.namespace) !== JSON.stringify(target.namespace)) throw Error('目标实例或名称规则已变化，未发送结构同步');
  if (schemaRenameRequiresForeignKeyCheck(current, preview.statements)) {
    const columns = await readSchemaRenameForeignKeyColumns(context, current.target);
    const reason = schemaRenameForeignKeyReason(columns, new Set(schemaRenamedColumns(preview.statements).keys()),
      preview.statements.some(statement => statement.renameChanges?.type));
    if (reason) throw Error(reason + '。未发送 ALTER');
  }
  const mysqlVersion = current.serverVersion.match(/^8\.(0|4)\.(\d+)/);
  if (current.context.dialect === 'mysql' && mysqlVersion && (mysqlVersion[1] === '4' || Number(mysqlVersion[2]) >= 13) &&
      preview.statements.some(statement => isSchemaPrimaryKeyChange(statement) && statement.indexChange === 'drop')) {
    const { rows } = await structureTaskQuery<{ primaryRequired: unknown }[]>(context, 'SELECT @@SESSION.sql_require_primary_key AS primaryRequired');
    if (rows.length !== 1 || ![0, 1, '0', '1'].some(value => value === rows[0].primaryRequired))
      throw Error('无法确认目标服务器的主键策略，未发送 ALTER');
    if (rows[0].primaryRequired === 1 || rows[0].primaryRequired === '1') throw Error('目标服务器要求保留主键，未发送 ALTER');
  }
  if (storage) {
    if (!current.rowStorage || JSON.stringify(current.rowStorage) !== JSON.stringify(target.rowStorage))
      throw Error('目标行格式或存储设置已变化，未发送 ALTER');
    const reasons = [...schemaRowStorageOptions(structureDocumentOf(source).tail.raw, source).reasons,
      ...schemaRowStorageOptions(structureDocumentOf(current).tail.raw, current).reasons];
    const sql = 'ALTER TABLE ' + qualified(current.target.database, current.target.table) + ' ' + schemaRowStoragePlan(source, current) + ';';
    if (reasons.length || sql !== storage.sql) throw Error('行格式与已确认的预览不一致，未发送 ALTER');
    if (source.rowStorage?.format === 'COMPRESSED') {
      await assertInnoDbCompressionCatalog(context, current.target.database, [current.target.table], 'ALTER');
      await requireInnoDbCompressedWrites(context, 'ALTER');
    }
  }
  const encoding = preview.statements.find(statement => statement.category === 'tableOptions' && statement.name === schemaCompareDefaultEncoding);
  const candidates = encoding || columnCollation ? (await readTableDefaultEncodingCatalog(context)).candidates : [];
  if (encoding) {
    const actual = schemaTableDefaultEncoding(structureDocumentOf(current).tail.raw, current);
    const expected = schemaTableDefaultEncoding(structureDocumentOf(source).tail.raw, source);
    const reasons = [...actual.reasons, ...expected.reasons, ...tableDefaultEncodingColumnReasons(current)];
    if (reasons.length) throw Error('表默认编码未通过执行前核对。' + reasons[0]);
    const { sql } = planTableDefaultEncoding(current.target.database, current.target.table, current.tableEncoding,
      preview.tableDefaultEncoding ?? source.tableEncoding, candidates);
    if (encoding.sql !== sql) throw Error('表默认编码与已确认的预览不一致，未发送 ALTER');
  }
  if (columnCollation) await assertSchemaColumnCollationPlans(context, source, current, preview.statements, candidates,
    'ALTER TABLE ' + qualified(current.target.database, current.target.table) + ' ');
  await assertSchemaColumnValues(context, source, current, preview);
  if (preview.statements.some(statement => statement.category === 'tableOptions' && statement.name === 'COMMENT')) {
    const before = readTableCommentTail(structureDocumentOf(current).tail.raw, current.context);
    const next = readTableCommentTail(structureDocumentOf(source).tail.raw, source.context);
    if (before.reasons.length || next.reasons.length || await schemaTableCommentValue(context, current) !== before.comment)
      throw Error('SHOW CREATE 与目标目录的表注释无法一致核对，未发送 ALTER');
    validateTableComment(next.comment, await readTableCommentBudget(context));
  }
  const droppedColumns = new Set(preview.statements.filter(isSchemaColumnDrop).map(statement => statement.name.toLowerCase()));
  await assertSchemaIndexAndColumnDependencies(context, source, current, preview, droppedColumns);
  if (droppedColumns.size) await assertSchemaColumnDropTriggers(context, current);
  await assertSchemaCapacityIndexes(context, source, current, preview);
  await assertSchemaCheckPlans(context, source, current, preview);
  const addedKeys = preview.statements.filter(addsSchemaForeignKey).map(statement => statement.foreignKeyReplacement?.temporaryName ?? statement.name);
  if (addedKeys.length) {
    if (new Set(addedKeys.map(name => name.toLowerCase())).size !== addedKeys.length)
      throw Error('同批要创建的外键名称冲突，未发送结构同步');
    const availability = await readSchemaForeignKeyAvailability(context, target.target.database, addedKeys);
    if (addedKeys.some(name => availability?.[name] !== 'available')) throw Error('目标外键名称已被占用或目录未能完整核验，未发送结构同步');
    await assertPairedSchemaForeignKeyParents(context, source, current, preview.statements, plannedTables);
  }
  const required = preview.statements.filter(statement => statement.nullability === 'required').map(statement => statement.renameColumnFrom ?? statement.name);
  if (required.length) {
    // 一次读取返回第一个不满足的字段序号，不读取或传回目标记录。
    const predicates = required.map(name => identifier(name) + ' IS NULL');
    const match = predicates.map((predicate, i) => 'WHEN ' + predicate + ' THEN ' + (i + 1)).join(' ');
    const { rows, fields } = await structureTaskQuery<{ matched: unknown }[]>(context, 'SELECT CASE ' + match + ' END AS matched FROM ' +
      qualified(target.target.database, target.target.table) + ' WHERE ' + predicates.join(' OR ') + ' LIMIT 1');
    if (fields.length !== 1 || fields[0].name !== 'matched' || rows.length > 1) throw Error('无法确认目标字段的 NULL 核对结果');
    if (rows.length) {
      const ordinal = rows[0].matched;
      const index = typeof ordinal === 'number' || typeof ordinal === 'string' ? Number(ordinal) : 0;
      if (!Number.isInteger(index) || index < 1 || index > required.length) throw Error('无法确认目标字段的 NULL 核对结果');
      throw Error('目标字段「' + required[index - 1] + '」存在 NULL，请处理后重新比较，未发送 ALTER');
    }
  }
}

/** 用执行连接复核完整目标定义，提交后从同一服务器回读所选结构。 */
export async function applySchemaSynchronization(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview, sql: string, submitting: () => void, check: () => void,
  onVerified?: (snapshot: SchemaComparisonSnapshot) => void): Promise<SchemaCompareApplyResult> {
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  const table = qualified(target.target.database, target.target.table);
  const finalSql = schemaForeignKeyFinalSql('ALTER TABLE ' + table + ' ', preview.statements);
  // 按目标重建定义并收紧可空性或添加主键时，将存量 NULL 核对与 ALTER 放在同一目标写锁内。
  const addsPrimaryKey = preview.statements.some(statement => isSchemaPrimaryKeyChange(statement) && statement.indexChange !== 'drop');
  const checksLockedNulls = (addsPrimaryKey || usesPortableSchemaDefinitions(source, target)) &&
    preview.statements.some(statement => statement.nullability === 'required');
  const checksLockedValues = checksLockedNulls || preview.statements.some(needsSchemaCapacityValueCheck);
  const locksColumnOrder = usesPortableSchemaDefinitions(source, target) && preview.statements.some(statement => statement.movesColumn);
  if (!finalSql && !checksLockedValues && !locksColumnOrder && !preview.statements.some(statement =>
    isSchemaColumnDrop(statement) || statement.renameColumnFrom || statement.generatedColumn || statement.columnCollation || isSchemaRowFormat(statement)))
    return executeSchemaSynchronization(context, source, target, preview, sql, undefined, submitting, check, onVerified);
  if (finalSql && !sql.endsWith('\n' + finalSql)) throw Error('两阶段预览已经失效，未发送 ALTER');
  const first = finalSql ? sql.slice(0, -finalSql.length - 1) : sql;
  // 删列、行格式及跨版本或跨系列移位前锁定目标，避免重核后依赖或待重述的列定义变化。
  // 表已加显式锁时，任何所选外键还需要锁定其父表，否则添加外键的复制 ALTER 无法读取新父表。
  const locksParents = preview.statements.some(statement => statement.category === 'foreignKeys');
  await structureTaskQuery(context, 'LOCK TABLES ' + (locksParents ?
    schemaForeignKeyLockTables(source, target, preview.statements) : table + ' WRITE'));
  try {
    return await executeSchemaSynchronization(context, source, target, preview, first, finalSql, submitting, check, onVerified);
  } finally {
    await structureTaskQuery(context, 'UNLOCK TABLES');
  }
}

async function executeSchemaSynchronization(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview, sql: string, finalSql: string | undefined,
  submitting: () => void, check: () => void, onVerified?: (snapshot: SchemaComparisonSnapshot) => void): Promise<SchemaCompareApplyResult> {
  await checkSchemaSynchronizationTarget(context, source, target, preview);
  const changesTableComment = preview.statements.some(statement => statement.category === 'tableOptions' && statement.name === 'COMMENT');
  const changesTableEncoding = preview.statements.some(statement => statement.category === 'tableOptions' && statement.name === schemaCompareDefaultEncoding);
  const changesChecks = preview.statements.some(statement => statement.checkChange);
  const changesGenerated = preview.statements.some(statement => statement.generatedColumn);
  const changesColumnCollation = preview.statements.some(statement => statement.columnCollation);
  const renamesColumns = preview.statements.some(statement => statement.renameColumnFrom);
  const restatesRenamedColumns = preview.statements.some(statement => statement.renameChanges);
  const checksCapacityValues = preview.statements.some(needsSchemaCapacityValueCheck);
  const changesStorage = preview.statements.some(isSchemaRowFormat);
  const portableDefinitions = usesPortableSchemaDefinitions(source, target);
  const verifyGenerated = changesGenerated || changesColumnCollation && !!target.generatedColumns?.length;
  const keepDataChecks = portableDefinitions || restatesRenamedColumns || !!finalSql || changesTableComment || changesTableEncoding || preview.statements.some(schemaCompareNeedsCheckedCopy);
  if (keepDataChecks) {
    // 服务器复制表时以严格模式重新检查记录，包括预检后的并发写入，并保留自增字段原有的零值。
    const mode = [...new Set([...target.normalizedMode.split(',').filter(Boolean), 'STRICT_ALL_TABLES', 'NO_AUTO_VALUE_ON_ZERO'])].join(',');
    await structureTaskQuery(context, 'SET SESSION sql_mode = ' + stringLiteral(mode));
    const { rows } = await structureTaskQuery<{ sqlMode: unknown }[]>(context, 'SELECT @@SESSION.sql_mode AS sqlMode');
    if (rows.length !== 1 || typeof rows[0].sqlMode !== 'string' || !sameTableColumnAutoIncrementMode(rows[0].sqlMode, mode))
      throw Error('未能确认本批变更所需的严格 SQL 模式，未发送 ALTER');
  }
  if (keepDataChecks || preview.statements.some(addsSchemaForeignKey)) {
    // 只调整独立执行连接，确保服务器检查父键和目标表已有记录。
    await structureTaskQuery(context, keepDataChecks ? 'SET SESSION foreign_key_checks = 1, unique_checks = 1' : 'SET SESSION foreign_key_checks = 1');
    if (keepDataChecks) {
      const { rows } = await structureTaskQuery<{ fk: number | string; uniqueKeys: number | string }[]>(context,
        'SELECT @@SESSION.foreign_key_checks AS fk, @@SESSION.unique_checks AS uniqueKeys');
      if (rows.length !== 1 || ![1, '1'].includes(rows[0].fk) || ![1, '1'].includes(rows[0].uniqueKeys))
        throw Error('目标外键或唯一性检查未启用，未发送结构同步');
    } else {
      const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.foreign_key_checks AS enabled');
      if (rows.length !== 1 || ![1, '1'].includes(rows[0].enabled as number | string)) throw Error('目标外键检查未启用，未发送结构同步');
    }
  }
  if ((portableDefinitions || restatesRenamedColumns || changesChecks || changesGenerated || changesColumnCollation || changesStorage || checksCapacityValues) && target.context.dialect === 'mariadb') {
    await structureTaskQuery(context, 'SET SESSION check_constraint_checks = ON');
    const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.check_constraint_checks AS enabled');
    if (rows.length !== 1 || ![1, '1', 'ON'].some(value => value === rows[0].enabled))
      throw Error('目标 CHECK 约束检查未启用，未发送结构同步');
  }
  if (portableDefinitions || restatesRenamedColumns || changesStorage) await requireInnoDbStrictMode(context);
  check();
  const changesIndexes = preview.statements.some(statement => statement.indexChange);
  let rows: ResultSetHeader;
  try { ({ rows } = await structureTaskQuery<ResultSetHeader>(context, sql, submitting)); }
  catch (error) {
    const server = error as { code?: string; errno?: number; sqlState?: string } | undefined;
    const checkViolation = (changesChecks || changesGenerated || changesColumnCollation || changesStorage || checksCapacityValues) && (target.context.dialect === 'mysql' ?
      server?.errno === 3819 && server.sqlState === 'HY000' : server?.errno === 4025 && server.sqlState === '23000');
    const duplicateKey = (changesIndexes || changesGenerated || changesColumnCollation || changesStorage) &&
      server?.code === 'ER_DUP_ENTRY' && server.errno === 1062 && server.sqlState === '23000';
    const orphan = preview.statements.some(addsSchemaForeignKey) && server?.errno === 1452 && server.sqlState === '23000';
    const storageTooSmall = changesStorage && (server?.sqlState === '42000' && [1071, 1118].includes(server?.errno ?? 0) ||
      server?.sqlState === 'HY000' && server.errno === 1709);
    if (!checkViolation && !duplicateKey && !orphan && !storageTooSmall) throw error;
    // 确认是原子 ALTER 的服务器拒绝回包。驱动原文可能包含重复键值，不进入回执。
    return { status: 'rejected', target: { ...target.target }, changed: 0, warningCount: null,
      message: storageTooSmall ? '所选行格式无法容纳目标表的记录或索引，服务器已拒绝整条 ALTER。' :
        checkViolation ? '目标数据不满足检查约束，服务器已拒绝整条 ALTER。' : orphan ?
        finalSql ? '目标数据未通过外键检查，服务器已拒绝第一条 ALTER，原外键定义保留。' :
          '目标数据未通过外键检查，服务器已拒绝整条 ALTER。' : '目标数据有重复的键值，服务器已拒绝整条 ALTER。' };
  }
  const result: SchemaCompareApplyResult = { status: 'unverified', target: { ...target.target }, changed: 0,
    warningCount: Number.isSafeInteger(rows?.warningStatus) ? rows.warningStatus : null };
  // SHOW WARNINGS 须紧接 ALTER，后续目录查询会清除该语句的警告。
  let warningsVerified = await schemaCapacityWarningsVerified(context, source, preview, result.warningCount).catch(() => false);
  if (finalSql) {
    try {
      if (!warningsVerified) throw Error('第一条 ALTER 有未核对警告');
      await assertSchemaForeignKeySwaps(context, source, target, preview.statements);
      const restored = await structureTaskQuery<ResultSetHeader>(context, finalSql, submitting);
      const count = Number.isSafeInteger(restored.rows?.warningStatus) ? restored.rows.warningStatus : null;
      warningsVerified = count === 0;
      result.warningCount = count === null || result.warningCount === null ? null : count + result.warningCount;
    } catch {
      const names = preview.statements.flatMap(statement => statement.foreignKeyReplacement ? [statement.foreignKeyReplacement.temporaryName] : []);
      result.message = '第一条 ALTER 已返回，恢复外键原名未获确认。请重新比较实际定义，并核对临时外键 ' + names.map(identifier).join('、') + '。';
      return result;
    }
  }
  try {
    if (keepDataChecks) await structureTaskQuery(context, 'SET SESSION sql_mode = ' + stringLiteral(target.normalizedMode));
    const after = await readSchemaComparisonTarget(context, target.target, {
      generated: verifyGenerated, storage: changesStorage, requireForeignKeyCatalog: !!target.provenForeignKeys,
    });
    if (renamesColumns) {
      if (warningsVerified && after.identity === target.identity && verifySchemaColumnRenames(target, after, preview.statements)) {
        result.status = 'verified'; result.changed = preview.statements.length;
        onVerified?.(after);
      }
      return result;
    }
    const report = compareSchemaSnapshots(source, after);
    const removesForeignKey = (statement: SchemaComparePreview['statements'][number]) =>
      statement.category === 'foreignKeys' && statement.destructive && !statement.foreignKeyReplacement;
    const remainingForeignKeys = preview.statements.some(removesForeignKey) ? readSchemaCompareForeignKeys(after) : undefined;
    let primaryAbsent = false;
    if (preview.statements.some(statement => isSchemaPrimaryKeyChange(statement) && statement.indexChange === 'drop')) {
      // 直接核对目标键目录，避免其它未分类项掩盖已经确认的主键移除。
      const literal = (value: string) => stringLiteral(value, after.context.mode.noBackslashEscapes);
      const { rows } = await structureTaskQuery(context,
        "SELECT 1 FROM information_schema.STATISTICS WHERE INDEX_NAME = 'PRIMARY' AND BINARY TABLE_SCHEMA = BINARY " +
        literal(after.target.database) + ' AND BINARY TABLE_NAME = BINARY ' + literal(after.target.table) + ' LIMIT 1');
      primaryAbsent = Array.isArray(rows) && rows.length === 0;
    }
    const verifiedChecks = changesChecks ? await readSchemaChecks(context, after) : undefined;
    const expectedOrder = preview.columnOrder ?? (changesGenerated || changesColumnCollation || changesStorage ?
      structureDocumentOf(target).columns.map(column => column.name) : undefined);
    const orderVerified = !expectedOrder ||
      JSON.stringify(structureDocumentOf(after).columns.map(column => column.name)) === JSON.stringify(expectedOrder);
    let commentVerified = true, encodingVerified = true, storageVerified = true, keptTableOptions = true;
    if (portableDefinitions || changesTableComment || changesTableEncoding || changesGenerated || changesColumnCollation || changesStorage) {
      let beforeTail = structureDocumentOf(target).tail.raw, afterTail = structureDocumentOf(after).tail.raw;
      if (changesTableComment) {
        const before = readTableCommentTail(beforeTail, target.context), current = readTableCommentTail(afterTail, after.context);
        const expected = readTableCommentTail(structureDocumentOf(source).tail.raw, source.context);
        commentVerified = !current.reasons.length && current.comment === expected.comment &&
          await schemaTableCommentValue(context, after) === expected.comment;
        beforeTail = tableTailWithoutComment(beforeTail, before);
        afterTail = tableTailWithoutComment(afterTail, current);
      }
      if (changesTableEncoding) {
        const before = schemaTableDefaultEncoding(beforeTail, target), current = schemaTableDefaultEncoding(afterTail, after);
        encodingVerified = !current.reasons.length && sameTableEncodingPair(after.tableEncoding, preview.tableDefaultEncoding ?? source.tableEncoding);
        beforeTail = before.withoutEncoding;
        afterTail = current.withoutEncoding;
      }
      if (changesStorage) {
        const before = schemaRowStorageOptions(beforeTail, target), current = schemaRowStorageOptions(afterTail, after);
        storageVerified = !before.reasons.length && !current.reasons.length && !!source.rowStorage && !!after.rowStorage &&
          sameSchemaRowStorage(source.rowStorage, after.rowStorage);
        beforeTail = before.withoutStorage;
        afterTail = current.withoutStorage;
      }
      keptTableOptions = schemaTableOptionsSignature(beforeTail, target.context).signature === schemaTableOptionsSignature(afterTail, after.context).signature;
    }
    result.changed = preview.statements.filter(statement => {
      if (statement.movesColumn && !orderVerified) return false;
      if (isSchemaRowFormat(statement)) return storageVerified;
      if (statement.category === 'tableOptions') return statement.name === schemaCompareDefaultEncoding ? encodingVerified : commentVerified;
      const row = report.rows.find(item => item.category === statement.category && item.name === statement.name);
      if (isSchemaPrimaryKeyChange(statement) && statement.indexChange === 'drop') return !row && primaryAbsent;
      // 两侧均无该名称时不会生成差异行。完整回读才能把缺席视为删除已验证。
      if (removesForeignKey(statement)) return !!remainingForeignKeys?.complete && !remainingForeignKeys.foreignKeys.some(key =>
        key.name?.toLowerCase() === statement.name.toLowerCase());
      if (statement.checkChange === 'drop') return !!verifiedChecks && ![...verifiedChecks.checks.values()].some(({ view }) =>
        view.name.toLowerCase() === statement.name.toLowerCase());
      // 跨版本或跨系列的未选来源项可能无法重建。已选删除由目标定义回读和同服务器差异核对，不受来源其它项影响。
      if (isSchemaColumnDrop(statement) || statement.indexChange === 'drop')
        return !row && (portableDefinitions || report.comparable);
      if (statement.targetColumnCollation) {
        const current = after.encodings.find(item => item.name === statement.name);
        const expected = source.encodings.find(item => item.name === statement.name);
        if (!expected?.charset || current?.charset !== expected.charset || current.collation !== statement.targetColumnCollation) return false;
        if (row?.status === 'changed' && row.changedProperties.every(property =>
          property === 'collation' || property === 'position' && orderVerified)) return true;
      }
      if (row?.status === 'same') return true;
      // SHOW CREATE 可能省略默认引用动作，语义对照仍须匹配父表、字段和动作。
      return row?.status === 'changed' && row.changedProperties.length === 1 &&
        (statement.category === 'foreignKeys' && row.changedProperties[0] === 'definition' ||
          statement.category === 'columns' && row.changedProperties[0] === 'position' && orderVerified);
    }).length;
    const movedColumns = preview.statements.some(statement => statement.movesColumn);
    let keptDefinitions = true;
    const checkOtherDefinitions = !!finalSql || movedColumns || changesIndexes || changesTableComment || changesTableEncoding || changesChecks || changesGenerated || changesColumnCollation || changesStorage || checksCapacityValues ||
      preview.statements.some(isSchemaColumnDrop);
    if (portableDefinitions || checkOtherDefinitions || preview.statements.some(statement => statement.increasesCapacity)) {
      const selected = new Map(preview.statements.map(statement => [comparisonRowKey(statement), statement]));
      keptDefinitions = compareSchemaSnapshots(target, after).rows.every(row => {
        // 扩容时所有已有索引保留。删列或移位时另外核对未选对象，字段仅允许因相邻列变化而顺移。
        const statement = selected.get(comparisonRowKey(row));
        if (statement) {
          // 此处比较目标的旧定义与新定义。旧列在新定义缺席时，比较结果会标为“需新增”。
          if (isSchemaColumnDrop(statement)) return row.status === 'added';
          // 未确认类型变更时保留目标原类型，包括兼容性比较会归一化的整数显示宽度。
          return !portableDefinitions || row.category !== 'columns' || !row.source || row.status === 'same' ||
            row.status === 'changed' && row.changedProperties.every(property => property === 'default' || property === 'comment' ||
              property === 'generation' && !!statement.generatedColumn || property === 'position' && !!statement.movesColumn ||
              property === 'collation' && !!statement.columnCollation || property === 'charset' && !!statement.columnCharset ||
              property === 'nullable' && !!statement.nullability ||
              property === 'type' && (!!statement.increasesCapacity || needsSchemaCapacityValueCheck(statement)));
        }
        if (row.category === 'indexes' && row.source && row.status !== 'same') return false;
        return !(portableDefinitions || checkOtherDefinitions) || row.status === 'same' ||
          row.category === 'columns' && row.changedProperties.length === 1 && row.changedProperties[0] === 'position';
      });
    }
    const selectedColumns = new Set(preview.statements.filter(statement => statement.category === 'columns').map(statement => statement.name));
    const generatedNames = new Set(preview.statements.filter(statement => statement.generatedColumn).map(statement => statement.name));
    const expectedGenerated = [...target.generatedColumns?.filter(column => !selectedColumns.has(column.name)) ?? [],
      ...source.generatedColumns?.filter(column => generatedNames.has(column.name)) ?? []];
    // 已选的重建公式由差异回读核对公共表达式键，目录检查还须确认每列及其存储方式。
    const generatedVerified = !verifyGenerated || after.generatedColumns && after.generatedColumns.length === expectedGenerated.length &&
      expectedGenerated.every(expected => after.generatedColumns!.some(actual => actual.name === expected.name &&
        actual.storage === expected.storage && (portableDefinitions && generatedNames.has(expected.name) || actual.key === expected.key)));
    if (warningsVerified && result.changed === preview.statements.length && after.identity === target.identity && generatedVerified &&
        orderVerified && keptDefinitions && keptTableOptions && commentVerified && encodingVerified && storageVerified) {
      result.status = 'verified';
      onVerified?.(after);
    }
  } catch { /* DDL 已返回，回读失败须保留需核对状态。 */ }
  return result;
}
