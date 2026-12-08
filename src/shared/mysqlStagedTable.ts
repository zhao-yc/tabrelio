import { z } from 'zod';
import { tableCreateDesignSchema } from './tableCreate';

export const mysqlStagedTableLimits = { rows: 100, columns: 200, bytes: 2 * 1024 * 1024 };
const columnTypes = z.enum(['bigint', 'decimal', 'double', 'text', 'binary', 'typed-json']);
export const mysqlStagedColumnName = tableCreateDesignSchema.shape.columns.element.shape.name.refine(
  name => !/^DB_(ROW_ID|TRX_ID|ROLL_PTR)$/i.test(name), 'InnoDB 保留了此字段名称');
const tableName = tableCreateDesignSchema.shape.name.refine(name => !/[./\\]/.test(name), '库或表名不能含路径字符');
const target = z.object({ connectionId: z.string().min(1).max(512), database: tableName, table: tableName }).strict();
const cell = z.string().max(mysqlStagedTableLimits.bytes).refine(value => !/[\uD800-\uDFFF]/u.test(value)).nullable();
const encoder = new TextEncoder();

/** DECIMAL 的精度由整列实际值决定，两个引擎共同支持 65 位精度、30 位小数。 */
export function mysqlStagedDecimal(values: readonly (string | null)[]) {
  let whole = 0, scale = 0;
  for (const value of values) {
    if (value === null) continue;
    const match = /^[-+]?(\d+)(?:\.(\d+))?$/.exec(value);
    if (!match) return;
    whole = Math.max(whole, match[1].replace(/^0+/, '').length);
    scale = Math.max(scale, match[2]?.length ?? 0);
  }
  const precision = Math.max(1, whole + scale);
  if (precision <= 65 && scale <= 30) return { precision, scale };
}

export function mysqlStagedDouble(value: string) {
  return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(value) &&
    Number.isFinite(Number(value)) && !Object.is(Number(value), -0);
}

export const mysqlStagedTablePreviewSchema = target.extend({
  taskId: z.uuid(),
  columns: z.array(z.object({ name: mysqlStagedColumnName, type: columnTypes }).strict()).min(1).max(mysqlStagedTableLimits.columns),
  rows: z.array(z.array(cell).min(1).max(mysqlStagedTableLimits.columns)).min(1).max(mysqlStagedTableLimits.rows),
}).strict().superRefine((input, context) => {
  const issue = (message: string) => context.addIssue({ code: 'custom', message });
  if (new Set(input.columns.map(field => field.name.toLowerCase())).size !== input.columns.length) issue('目标字段名称不能重复');
  if (input.rows.some(row => row.length !== input.columns.length)) { issue('暂存记录与目标字段数量不一致'); return; }
  let count = 0;
  for (const row of input.rows) for (const value of row) {
    count += value?.length ?? 0;
    if (count > mysqlStagedTableLimits.bytes) { issue('暂存记录超过写入预算'); return; }
  }
  if (encoder.encode(JSON.stringify(input)).length > mysqlStagedTableLimits.bytes) issue('暂存记录超过写入预算');
  for (const [index, field] of input.columns.entries()) {
    const values = input.rows.map(row => row[index]);
    if (field.type === 'decimal' && !mysqlStagedDecimal(values) ||
        field.type === 'double' && values.some(value => value !== null && !mysqlStagedDouble(value)) ||
        field.type === 'bigint' && values.some(value => value !== null && (!/^-?\d{1,19}$/.test(value) ||
          BigInt(value) < -9223372036854775808n || BigInt(value) > 9223372036854775807n)) ||
        field.type === 'binary' && values.some(value => value !== null &&
          (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value))))
      issue('暂存字段值不适合推断的目标类型');
  }
});
export const mysqlStagedTableReleaseSchema = z.object({ connectionId: target.shape.connectionId, token: z.uuid() }).strict();
export const mysqlStagedTableApplySchema = mysqlStagedTableReleaseSchema.extend({
  taskId: z.uuid(), confirmation: z.string().min(3).max(129),
}).strict();
export type MysqlStagedTableInput = z.infer<typeof mysqlStagedTablePreviewSchema>;
export type MysqlStagedTableApply = z.infer<typeof mysqlStagedTableApplySchema>;
export type MysqlStagedTableType = z.infer<typeof columnTypes>;
export type MysqlStagedTableTarget = z.infer<typeof target>;
export interface MysqlStagedTablePreview {
  target: MysqlStagedTableTarget;
  token: string;
  statements: string[];
  count: number;
}
export interface MysqlStagedTableResult {
  target: MysqlStagedTableTarget;
  outcome: 'notSent' | 'unknown' | 'published';
  verified: boolean;
  count: number;
  message: string;
}
