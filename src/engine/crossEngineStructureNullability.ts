import type { CrossEngineStructureOperation } from '../shared/crossEngineStructureCompare';
import type { TableEncodingPair } from '../shared/tableDefaultEncoding';
import type { ColumnDefaultPatch, TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import { requireInnoDbStrictMode } from './schemaCompareRowFormat';
import { stringLiteral } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { sameTableColumnAutoIncrementMode } from './tableColumnAutoIncrementSql';
import { modifiedColumnDefinitionSql } from './tableColumnPatchSql';

type DefaultChange = Extract<CrossEngineStructureOperation, { kind: 'default' }>;

/** 使用目标原生列定义重述可空性，保留已有的类型、编码、备注及默认值。 */
export function mysqlStructureNullabilitySql(document: TableColumnDefinitionDocument, name: string, nullable: boolean,
  encoding?: TableEncodingPair, defaultChange?: DefaultChange): string {
  const column = document.columnsByName.get(name);
  if (!column?.access.nullable.editable) throw Error('无法安全重述目标字段的可空性');
  let nextDefault: ColumnDefaultPatch | undefined;
  if (defaultChange) {
    const value = defaultChange.value;
    if (value && value.kind !== 'text' && value.kind !== 'number') throw Error('无法同步目标字段的默认值');
    nextDefault = value ? { kind: 'literal', valueType: value.kind, value: value.value } : { kind: nullable ? 'null' : 'none' };
  } else if (nullable && column.default.kind === 'none' || !nullable && column.default.kind === 'null') {
    // 转换可空性时，默认 NULL 与省略默认值需要按目标可空性重新表达。
    nextDefault = { kind: nullable ? 'null' : 'none' };
  }
  return 'MODIFY COLUMN ' + modifiedColumnDefinitionSql(column, { nullable, default: nextDefault }, document, true, encoding).trimStart();
}

/** 目标锁内只读寻找第一条不满足非空约束的记录，结果仅用于指出冲突字段。 */
export async function assertNoNullForStructure(changes: CrossEngineStructureOperation[], table: string, quote: (name: string) => string,
  read: (sql: string) => Promise<readonly Record<string, unknown>[]>): Promise<void> {
  const tightened = changes.filter(change => change.kind === 'nullability' && !change.nullable);
  if (!tightened.length) return;
  const tests = tightened.map(change => quote(change.target) + ' IS NULL');
  const columns = tests.map((test, index) => 'CASE WHEN ' + test + ' THEN 1 ELSE 0 END AS c' + index);
  const rows = await read('SELECT ' + columns.join(', ') + ' FROM ' + table + ' WHERE ' + tests.join(' OR ') + ' LIMIT 1');
  if (!rows.length) return;
  const failed = tightened.find((_, index) => String(rows[0]['c' + index]) === '1');
  if (!failed) throw Error('无法确认目标存量记录的可空性');
  throw Error('目标字段「' + failed.target + '」仍含 NULL，请处理已有记录后重新同步');
}

/** INPLACE 可能重建 InnoDB。严格模式与约束检查覆盖实际重建，保留原有自增零值。 */
export async function prepareMysqlNullability(context: StructureTaskContext, document: TableColumnDefinitionDocument, mode: string): Promise<void> {
  if (!sameTableColumnAutoIncrementMode(mode, mode)) throw Error('无法确认目标 SQL 模式');
  const execution = [...new Set([...mode.split(',').filter(Boolean), 'STRICT_ALL_TABLES', 'NO_AUTO_VALUE_ON_ZERO'])].join(',');
  await structureTaskQuery(context, 'SET SESSION sql_mode = ' + stringLiteral(execution));
  await structureTaskQuery(context, 'SET SESSION foreign_key_checks = 1, unique_checks = 1');
  const maria = document.context.dialect === 'mariadb';
  if (maria) await structureTaskQuery(context, 'SET SESSION check_constraint_checks = 1');
  const { rows } = await structureTaskQuery<{ mode: string; fk: unknown; uk: unknown; checks: unknown }[]>(context,
    'SELECT @@SESSION.sql_mode AS mode, @@SESSION.foreign_key_checks AS fk, @@SESSION.unique_checks AS uk, ' +
    (maria ? '@@SESSION.check_constraint_checks' : '1') + ' AS checks');
  const row = rows[0];
  if (rows.length !== 1 || typeof row.mode !== 'string' || !sameTableColumnAutoIncrementMode(row.mode, execution) ||
      ![row.fk, row.uk, row.checks].every(flag => ['1', 'ON'].includes(String(flag))))
    throw Error('无法确认目标的严格 SQL 模式和约束检查');
  await requireInnoDbStrictMode(context);
}
