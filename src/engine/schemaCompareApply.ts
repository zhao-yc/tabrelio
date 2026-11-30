import type { ResultSetHeader } from 'mysql2';
import type { SchemaCompareApplyResult, SchemaComparePreview, SchemaCompareResult } from '../shared/schemaCompare';
import { readSchemaComparisonTarget, readSchemaForeignKeyAvailability, type SchemaComparisonSnapshot } from './schemaCompare';
import { mixedForeignKeyAlterOptions } from './schemaComparePreview';
import { compareSchemaSnapshots } from './schemaCompareProjection';
import { identifier, qualified } from './sql';
import { assertStructureDefinitionUnchanged, structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';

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
    if (statement.destructive) {
      // 仅删除明确选中的出向外键，普通列或索引删除仍不进入执行计划。
      const clause = `DROP FOREIGN KEY ${identifier(statement.name)}`;
      return statement.category === 'foreignKeys' && row?.status === 'removed' && statement.sql === prefix + clause + ';' ? clause : undefined;
    }
    // 现有行的列类型和约束保持；索引仅新增，保留服务器对唯一键的原子检查。
    if (statement.category === 'columns' && row?.status === 'added' && row.source) {
      const tokens = tableDefinitionTokens(row.source.rawSql, target.context);
      const notNull = tokens.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'NOT' &&
        tokens[index + 1]?.kind === 'word' && tokens[index + 1].value.toUpperCase() === 'NULL');
      if (notNull && !tokens.some(token => token.kind === 'word' && token.value.toUpperCase() === 'DEFAULT')) return;
    } else if (!(statement.category === 'columns' && row?.status === 'changed' &&
        row.changedProperties.every(property => property === 'default' || property === 'comment')) &&
        !(statement.category === 'indexes' && row?.status === 'added') &&
        !(statement.category === 'foreignKeys' && row?.status === 'added' && target.foreignKeyAvailability?.[statement.name] === 'available')) return;
    return statement.sql.slice(prefix.length, -1);
  });
  const options = mixedForeignKeyAlterOptions(target, preview.statements);
  if (!options || clauses.some(clause => !clause)) return;
  return prefix + [...clauses, ...options].join(',\n  ') + ';';
}

/** 使用执行连接复核完整定义和名称目录，所有检查完成前不能提交 ALTER。 */
export async function checkSchemaSynchronizationTarget(context: StructureTaskContext, target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const current = await readSchemaComparisonTarget(context, target.target);
  assertStructureDefinitionUnchanged(target, current);
  if (JSON.stringify(current.namespace) !== JSON.stringify(target.namespace)) throw Error('目标实例或名称规则已变化，未发送结构同步');
  const addedKeys = preview.statements.filter(statement => statement.category === 'foreignKeys' && !statement.destructive).map(statement => statement.name);
  if (addedKeys.length) {
    const availability = await readSchemaForeignKeyAvailability(context, target.target.database, addedKeys);
    if (addedKeys.some(name => availability?.[name] !== 'available')) throw Error('目标外键名称已被占用或目录未能完整核验，未发送结构同步');
  }
}

/** 用执行连接复核完整目标定义，提交后从同一服务器回读所选结构。 */
export async function applySchemaSynchronization(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview, sql: string, submitting: () => void, check: () => void): Promise<SchemaCompareApplyResult> {
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  await checkSchemaSynchronizationTarget(context, target, preview);
  if (preview.statements.some(statement => statement.category === 'foreignKeys' && !statement.destructive)) {
    // 只调整独立执行连接，确保服务器检查父键和目标表已有记录。
    await structureTaskQuery(context, 'SET SESSION foreign_key_checks = 1');
    const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.foreign_key_checks AS enabled');
    if (rows.length !== 1 || ![1, '1'].includes(rows[0].enabled as number | string)) throw Error('目标外键检查未启用，未发送结构同步');
  }
  check();
  const { rows } = await structureTaskQuery<ResultSetHeader>(context, sql, submitting);
  const warningCount = Number.isSafeInteger(rows?.warningStatus) ? rows.warningStatus : null;
  const result: SchemaCompareApplyResult = { status: 'unverified', target: { ...target.target }, changed: 0, warningCount };
  try {
    const after = await readSchemaComparisonTarget(context, target.target), report = compareSchemaSnapshots(source, after);
    result.changed = preview.statements.filter(statement => {
      const row = report.rows.find(item => item.category === statement.category && item.name === statement.name);
      // 两侧均无该名称时不会生成差异行。完整回读才能把缺席视为删除已验证。
      if (statement.category === 'foreignKeys' && statement.destructive) return !row && report.comparable;
      if (row?.status === 'same') return true;
      // SHOW CREATE 可能省略默认引用动作，语义对照仍须匹配父表、字段和动作。
      return row?.status === 'changed' && row.changedProperties.length === 1 &&
        (statement.category === 'foreignKeys' && row.changedProperties[0] === 'definition' ||
          statement.category === 'columns' && row.changedProperties[0] === 'position');
    }).length;
    if (warningCount === 0 && result.changed === preview.statements.length && after.identity === target.identity) result.status = 'verified';
  } catch { /* DDL 已返回，回读失败须保留需核对状态。 */ }
  return result;
}
