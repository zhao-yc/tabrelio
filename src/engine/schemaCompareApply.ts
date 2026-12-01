import type { ResultSetHeader } from 'mysql2';
import type { SchemaCompareApplyResult, SchemaComparePreview, SchemaCompareResult } from '../shared/schemaCompare';
import { readSchemaComparisonTarget, readSchemaForeignKeyAvailability, type SchemaComparisonSnapshot } from './schemaCompare';
import { schemaCompareAlterOptions, schemaCompareNeedsCheckedCopy, schemaCompareSupportsColumnChange } from './schemaComparePreview';
import { compareSchemaSnapshots } from './schemaCompareProjection';
import { identifier, qualified, stringLiteral } from './sql';
import { assertStructureDefinitionUnchanged, structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { sameTableColumnAutoIncrementMode } from './tableColumnAutoIncrementSql';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { assertSchemaCapacityIndexes } from './schemaCompareCapacity';
import { comparisonRowKey } from './schemaCompareNamespace';
import { assertSchemaIndexAndColumnDependencies } from './schemaCompareIndexes';
import { assertSchemaColumnDropTriggers, isSchemaColumnDrop } from './schemaCompareColumnDrops';
import { readTableCommentTail, tableTailWithoutComment } from './tableCommentSql';
import { readTableCommentBudget } from './tableCommentRead';
import { validateTableComment } from '../shared/tableComment';
import { schemaTableCommentValue, schemaTableOptionsSignature } from './schemaCompareTableOptions';
import { assertSchemaCheckPlans, readSchemaChecks } from './schemaCompareChecks';

/** 仅用引擎已生成的变更，合并成一条 InnoDB 原子 ALTER；新增外键须经过目标库名称目录核验。 */
export function schemaSynchronizationSql(target: SchemaComparisonSnapshot, report: SchemaCompareResult, preview: SchemaComparePreview): string | undefined {
  if (!preview.statements.length || preview.blocked.length || !target.namespace || !/^(?:8\.[04]\.|10\.11\.|11\.4\.)/.test(target.serverVersion)) return;
  const document = structureDocumentOf(target);
  const tail = tableDefinitionTokens(document.tail.raw, target.context);
  if (!tail.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'ENGINE' &&
    tail[index + 1]?.value === '=' && tail[index + 2]?.value.toUpperCase() === 'INNODB')) return;
  if (!target.normalizedMode.split(',').some(mode => mode === 'STRICT_TRANS_TABLES' || mode === 'STRICT_ALL_TABLES')) return;
  const prefix = 'ALTER TABLE ' + qualified(target.target.database, target.target.table) + ' ';
  const clauses = preview.statements.map(statement => {
    if (!statement.sql.startsWith(prefix) || !statement.sql.endsWith(';')) return;
    const row = report.rows.find(item => item.category === statement.category && item.name === statement.name);
    if (statement.category === 'tableOptions') {
      if (row?.status !== 'changed' || row.name !== 'COMMENT' || !row.source || statement.sql !== prefix + row.source.rawSql + ';') return;
      return row.source.rawSql;
    }
    if (statement.category === 'checks') {
      if (!statement.checkChange || row?.status !== (statement.checkChange === 'drop' ? 'removed' : statement.checkChange === 'add' ? 'added' : 'changed')) return;
      return statement.sql.slice(prefix.length, -1);
    }
    if (statement.indexChange) {
      if (statement.category !== 'indexes' || !statement.destructive) return;
      const drop = 'DROP INDEX ' + identifier(statement.name);
      if (statement.indexChange === 'drop') return row?.status === 'removed' && statement.sql === prefix + drop + ';' ? drop : undefined;
      if (row?.status !== 'changed' || !row.source || statement.sql !== prefix + drop + ',\n  ADD ' + row.source.rawSql.trim() + ';') return;
      return statement.sql.slice(prefix.length, -1);
    }
    if (statement.destructive) {
      const object = isSchemaColumnDrop(statement) ? 'COLUMN' : statement.category === 'foreignKeys' ? 'FOREIGN KEY' : undefined;
      const clause = `DROP ${object} ${identifier(statement.name)}`;
      return object && row?.status === 'removed' && statement.sql === prefix + clause + ';' ? clause : undefined;
    }
    // 类型变更只开放引擎核对过的扩容，服务器在原子 ALTER 中继续核对存量值、索引和外键。
    if (statement.category === 'columns' && row?.status === 'added' && row.source) {
      const tokens = tableDefinitionTokens(row.source.rawSql, target.context);
      const notNull = tokens.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'NOT' &&
        tokens[index + 1]?.kind === 'word' && tokens[index + 1].value.toUpperCase() === 'NULL');
      if (notNull && !tokens.some(token => token.kind === 'word' && token.value.toUpperCase() === 'DEFAULT')) return;
    } else if (!(statement.category === 'columns' && row?.status === 'changed' &&
        schemaCompareSupportsColumnChange(row, !!statement.increasesCapacity) && row.changedProperties.includes('type') === !!statement.increasesCapacity &&
        row.changedProperties.includes('position') === !!statement.movesColumn &&
        row.changedProperties.includes('nullable') === !!statement.nullability) &&
        !(statement.category === 'indexes' && row?.status === 'added') &&
        !(statement.category === 'foreignKeys' && row?.status === 'added' && target.foreignKeyAvailability?.[statement.name] === 'available')) return;
    return statement.sql.slice(prefix.length, -1);
  });
  const options = schemaCompareAlterOptions(target, preview.statements);
  if (!options || clauses.some(clause => !clause)) return;
  return prefix + [...clauses, ...options].join(',\n  ') + ';';
}

/** 使用执行连接复核完整定义和名称目录，所有检查完成前不能提交 ALTER。 */
export async function checkSchemaSynchronizationTarget(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const current = await readSchemaComparisonTarget(context, target.target);
  assertStructureDefinitionUnchanged(target, current);
  if (JSON.stringify(current.namespace) !== JSON.stringify(target.namespace)) throw Error('目标实例或名称规则已变化，未发送结构同步');
  if (preview.statements.some(statement => statement.category === 'tableOptions')) {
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
  const addedKeys = preview.statements.filter(statement => statement.category === 'foreignKeys' && !statement.destructive).map(statement => statement.name);
  if (addedKeys.length) {
    const availability = await readSchemaForeignKeyAvailability(context, target.target.database, addedKeys);
    if (addedKeys.some(name => availability?.[name] !== 'available')) throw Error('目标外键名称已被占用或目录未能完整核验，未发送结构同步');
  }
  const required = preview.statements.filter(statement => statement.nullability === 'required').map(statement => statement.name);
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
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview, sql: string, submitting: () => void, check: () => void): Promise<SchemaCompareApplyResult> {
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  if (!preview.statements.some(isSchemaColumnDrop)) return executeSchemaSynchronization(context, source, target, preview, sql, submitting, check);
  // 防止目录复核后有其它会话新增索引、约束或替换同名表，否则 DROP COLUMN 可能隐式移除未选依赖。
  await structureTaskQuery(context, 'LOCK TABLES ' + qualified(target.target.database, target.target.table) + ' WRITE');
  try {
    return await executeSchemaSynchronization(context, source, target, preview, sql, submitting, check);
  } finally {
    await structureTaskQuery(context, 'UNLOCK TABLES');
  }
}

async function executeSchemaSynchronization(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview, sql: string, submitting: () => void, check: () => void): Promise<SchemaCompareApplyResult> {
  await checkSchemaSynchronizationTarget(context, source, target, preview);
  const changesTableComment = preview.statements.some(statement => statement.category === 'tableOptions');
  const changesChecks = preview.statements.some(statement => statement.checkChange);
  const keepDataChecks = changesTableComment || preview.statements.some(schemaCompareNeedsCheckedCopy);
  if (keepDataChecks) {
    // 服务器复制表时以严格模式重新检查记录，包括预检后的并发写入，并保留自增字段原有的零值。
    const mode = [...new Set([...target.normalizedMode.split(',').filter(Boolean), 'STRICT_ALL_TABLES', 'NO_AUTO_VALUE_ON_ZERO'])].join(',');
    await structureTaskQuery(context, 'SET SESSION sql_mode = ' + stringLiteral(mode));
    const { rows } = await structureTaskQuery<{ sqlMode: unknown }[]>(context, 'SELECT @@SESSION.sql_mode AS sqlMode');
    if (rows.length !== 1 || typeof rows[0].sqlMode !== 'string' || !sameTableColumnAutoIncrementMode(rows[0].sqlMode, mode))
      throw Error('未能确认本批变更所需的严格 SQL 模式，未发送 ALTER');
  }
  if (keepDataChecks || preview.statements.some(statement => statement.category === 'foreignKeys' && !statement.destructive)) {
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
  check();
  const changesExistingIndex = preview.statements.some(statement => statement.indexChange);
  let rows: ResultSetHeader;
  try { ({ rows } = await structureTaskQuery<ResultSetHeader>(context, sql, submitting)); }
  catch (error) {
    const server = error as { code?: string; errno?: number; sqlState?: string } | undefined;
    const checkViolation = changesChecks && (target.context.dialect === 'mysql' ?
      server?.errno === 3819 && server.sqlState === 'HY000' : server?.errno === 4025 && server.sqlState === '23000');
    const duplicateKey = changesExistingIndex && server?.code === 'ER_DUP_ENTRY' && server.errno === 1062 && server.sqlState === '23000';
    if (!checkViolation && !duplicateKey) throw error;
    // 确认是原子 ALTER 的服务器拒绝回包。驱动原文可能包含重复键值，不进入回执。
    return { status: 'rejected', target: { ...target.target }, changed: 0, warningCount: null,
      message: checkViolation ? '目标数据不满足检查约束，服务器已拒绝整条 ALTER。' : '目标数据有重复的键值，服务器已拒绝整条 ALTER。' };
  }
  const warningCount = Number.isSafeInteger(rows?.warningStatus) ? rows.warningStatus : null;
  const result: SchemaCompareApplyResult = { status: 'unverified', target: { ...target.target }, changed: 0, warningCount };
  try {
    if (keepDataChecks) await structureTaskQuery(context, 'SET SESSION sql_mode = ' + stringLiteral(target.normalizedMode));
    const after = await readSchemaComparisonTarget(context, target.target), report = compareSchemaSnapshots(source, after);
    if (changesChecks) await readSchemaChecks(context, after);
    const orderVerified = !preview.columnOrder ||
      JSON.stringify(structureDocumentOf(after).columns.map(column => column.name)) === JSON.stringify(preview.columnOrder);
    let commentVerified = true;
    if (changesTableComment) {
      const beforeTail = structureDocumentOf(target).tail.raw, afterTail = structureDocumentOf(after).tail.raw;
      const before = readTableCommentTail(beforeTail, target.context), current = readTableCommentTail(afterTail, after.context);
      const expected = readTableCommentTail(structureDocumentOf(source).tail.raw, source.context);
      commentVerified = !current.reasons.length && current.comment === expected.comment &&
        await schemaTableCommentValue(context, after) === expected.comment &&
        schemaTableOptionsSignature(tableTailWithoutComment(beforeTail, before), target.context).signature ===
          schemaTableOptionsSignature(tableTailWithoutComment(afterTail, current), after.context).signature;
    }
    result.changed = preview.statements.filter(statement => {
      if (statement.movesColumn && !orderVerified) return false;
      if (statement.category === 'tableOptions') return commentVerified;
      const row = report.rows.find(item => item.category === statement.category && item.name === statement.name);
      // 两侧均无该名称时不会生成差异行。完整回读才能把缺席视为删除已验证。
      if (isSchemaColumnDrop(statement) || statement.category === 'foreignKeys' && statement.destructive ||
          statement.indexChange === 'drop' || statement.checkChange === 'drop')
        return !row && report.comparable;
      if (row?.status === 'same') return true;
      // SHOW CREATE 可能省略默认引用动作，语义对照仍须匹配父表、字段和动作。
      return row?.status === 'changed' && row.changedProperties.length === 1 &&
        (statement.category === 'foreignKeys' && row.changedProperties[0] === 'definition' ||
          statement.category === 'columns' && row.changedProperties[0] === 'position' && orderVerified);
    }).length;
    const movedColumns = preview.statements.some(statement => statement.movesColumn);
    let keptDefinitions = true;
    const checkOtherDefinitions = movedColumns || changesExistingIndex || changesTableComment || changesChecks ||
      preview.statements.some(isSchemaColumnDrop);
    if (checkOtherDefinitions || preview.statements.some(statement => statement.increasesCapacity)) {
      const selected = new Set(preview.statements.map(comparisonRowKey));
      keptDefinitions = compareSchemaSnapshots(target, after).rows.every(row => {
        // 扩容时所有已有索引保留。删列或移位时另外核对未选对象，字段仅允许因相邻列变化而顺移。
        if (selected.has(comparisonRowKey(row))) return true;
        if (row.category === 'indexes' && row.source && row.status !== 'same') return false;
        return !checkOtherDefinitions || row.status === 'same' ||
          row.category === 'columns' && row.changedProperties.length === 1 && row.changedProperties[0] === 'position';
      });
    }
    if (warningCount === 0 && result.changed === preview.statements.length && after.identity === target.identity &&
        orderVerified && keptDefinitions && commentVerified) result.status = 'verified';
  } catch { /* DDL 已返回，回读失败须保留需核对状态。 */ }
  return result;
}
