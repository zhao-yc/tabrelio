import { z } from 'zod';
import { postgresCreateTableSchemasSchema, postgresNewIdentifier } from './postgresCreateTable';
import { postgresIdentifier } from './postgresSql';

export const postgresStagedTableLimits = { rows: 100, columns: 200, bytes: 2 * 1024 * 1024 } as const;
const type = z.enum(['bigint', 'numeric', 'double precision', 'real', 'text', 'bytea', 'json']);
const systemColumns = new Set(['tableoid', 'xmin', 'cmin', 'xmax', 'cmax', 'ctid']);
export const postgresStagedColumnName = postgresNewIdentifier.refine(value => !systemColumns.has(value), '此字段名称由 PostgreSQL 保留');
const column = z.object({ name: postgresStagedColumnName, type }).strict();
const cell = z.string().max(postgresStagedTableLimits.bytes).refine(value => !/[\u0000\uD800-\uDFFF]/u.test(value)).nullable();
const encoder = new TextEncoder();

export const postgresStagedTablePreviewSchema = postgresCreateTableSchemasSchema.extend({
  schema: postgresNewIdentifier.refine(value => !value.startsWith('pg_') && value !== 'information_schema', '请选择普通用户 schema'),
  name: postgresNewIdentifier,
  columns: z.array(column).min(1).max(postgresStagedTableLimits.columns),
  rows: z.array(z.array(cell).min(1).max(postgresStagedTableLimits.columns)).min(1).max(postgresStagedTableLimits.rows),
}).strict().superRefine((input, context) => {
  const issue = (message: string) => context.addIssue({ code: 'custom', message });
  if (new Set(input.columns.map(field => field.name)).size !== input.columns.length) issue('PostgreSQL 目标字段名称不能重复');
  if (input.rows.some(row => row.length !== input.columns.length)) issue('暂存记录和目标字段数量不一致');
  // 输入预算按整批实际编码核算，在序列化前先拒绝过长的总字符数。
  let count = 0;
  for (const row of input.rows) for (const value of row) {
    count += value?.length ?? 0;
    if (count > postgresStagedTableLimits.bytes) { issue('暂存记录超过写入预算'); return; }
  }
  if (encoder.encode(JSON.stringify(input)).length > postgresStagedTableLimits.bytes) issue('暂存记录超过写入预算');
});
export const postgresStagedTableReleaseSchema = postgresCreateTableSchemasSchema.extend({ token: z.uuid() }).strict();
export type PostgresStagedTableInput = z.infer<typeof postgresStagedTablePreviewSchema>;
export type PostgresStagedTableType = z.infer<typeof type>;

/** 只编译已验证的字段和参数槽。原值不进入 SQL 预览或任务摘要。 */
export function buildPostgresStagedTable(input: PostgresStagedTableInput) {
  const table = postgresIdentifier(input.schema) + '.' + postgresIdentifier(input.name);
  const names = input.columns.map(field => postgresIdentifier(field.name));
  const definitions = input.columns.map((field, index) => names[index] + ' ' + field.type);
  let parameter = 0;
  const values = input.rows.map(() => '(' + input.columns.map(field => {
    const slot = '$' + ++parameter;
    return field.type === 'bytea' ? `pg_catalog.decode(${slot}::text, 'base64')` : `${slot}::${field.type}`;
  }).join(', ') + ')').join(',\n  ');
  return { table, names, values, parameters: input.rows.flat(), statements: [
    `CREATE TABLE ${table} (${definitions.join(', ')})`,
    `INSERT INTO ${table} (${names.join(', ')}) VALUES\n  ${values}`,
  ] };
}
