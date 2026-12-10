import { mysqlDataTransferTableKey, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import type { TransferTable } from './mysqlDataTransfer';
import type { TransferParentProof } from './mysqlDataTransferParents';
import { identifier, qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';

export function transferUsesUnsignedInteger(type: string): boolean { return type === 'BIT' || type === 'ENUM' || type === 'SET'; }

/** MariaDB 直接 CAST SET 第 64 位会产生负数转无符号的警告，数值位运算可保留位掩码。 */
export function transferNumericValue(column: string, type: string): string {
  if (type === 'SET') return '(' + column + ' | 0)';
  return transferUsesUnsignedInteger(type) ? 'CAST(' + column + ' AS UNSIGNED)' : column;
}

/** 这里的会话是会物理关闭的任务专用连接。恢复开关后仍须主动检查存量引用。 */
export async function setTransferForeignKeyChecks(context: StructureTaskContext, enabled: boolean): Promise<void> {
  const value = enabled ? 1 : 0;
  await structureTaskQuery(context, 'SET SESSION foreign_key_checks = ' + value);
  const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.foreign_key_checks AS enabled');
  if (rows.length !== 1 || rows[0].enabled !== value && rows[0].enabled !== String(value))
    throw Error('无法确认数据传输会话的外键检查状态');
}

/** MATCH SIMPLE 跳过部分 NULL 元组。锁定当前读会保护命中的父记录，直到本批事务结束。 */
export function planTransferForeignKeyChecks(endpoint: MysqlDataTransferEndpoint, tables: readonly TransferTable[],
  parents: readonly TransferParentProof[]): { table: string; key: string; sql: string }[] {
  const columnsByTable = new Map<string, Map<string, string>>();
  for (const table of [...parents, ...tables.map(table => ({ database: endpoint.database, table: table.name, columns: table.columns }))]) {
    const key = mysqlDataTransferTableKey(table);
    const columns = columnsByTable.get(key) ?? new Map<string, string>();
    for (const column of table.columns) columns.set(column.name, column.typeName);
    columnsByTable.set(key, columns);
  }
  const lock = tables[0].dialect === 'mysql' ? ' FOR SHARE' : ' LOCK IN SHARE MODE';
  return tables.flatMap(table => table.foreignKeys.map(key => {
    const childTypes = columnsByTable.get(mysqlDataTransferTableKey({ database: endpoint.database, table: table.name }));
    const parentTypes = columnsByTable.get(mysqlDataTransferTableKey(key.parent));
    const child = key.childColumns.map(name => 'c.' + identifier(name));
    const parent = key.parentColumns.map(name => 'p.' + identifier(name));
    const comparisons = child.map((column, index) => {
      const childType = childTypes?.get(key.childColumns[index]);
      const parentType = parentTypes?.get(key.parentColumns[index]);
      if (!childType || !parentType) throw Error('无法核对外键 ' + key.name + ' 的比较类型');
      // InnoDB 使用 ENUM/SET 的存储编号，标签顺序不同的两侧必须按编号比较。
      return transferNumericValue(parent[index], parentType) + ' = ' + transferNumericValue(column, childType);
    });
    const sql = 'SELECT 1 AS orphan FROM ' + qualified(endpoint.database, table.name) + ' c LEFT JOIN ' + qualified(key.parent.database, key.parent.table) +
      ' p ON ' + comparisons.join(' AND ') + ' WHERE ' + child.map(column => column + ' IS NOT NULL').join(' AND ') +
      ' AND ' + parent[0] + ' IS NULL LIMIT 1' + lock;
    return { table: table.name, key: key.name, sql };
  }));
}
