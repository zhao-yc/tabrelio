import { mysqlDataTransferLimits, mysqlDataTransferTableKey, type MysqlDataTransferDependencies,
  type MysqlDataTransferDependenciesInput, type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import { completionQuery } from './completionQuery';
import { readMysqlTriggerReferences } from './mysqlDataTransferTriggers';
import { readTransferViewReferences } from './mysqlDataTransferViews';
import type { StructureTaskContext } from './structureDefinition';

/** 按严格的库表名称读取外键，避免大小写不同的表进入同一依赖链。 */
async function readParents(context: StructureTaskContext, database: string, table: string): Promise<MysqlDataTransferTableReference[]> {
  const { rows } = await completionQuery<{ database: string | null; table: string | null }[]>(context.managed, context,
    'SELECT DISTINCT CONVERT(k.REFERENCED_TABLE_SCHEMA USING utf8mb4) COLLATE utf8mb4_bin AS `database`, ' +
    'CONVERT(k.REFERENCED_TABLE_NAME USING utf8mb4) COLLATE utf8mb4_bin AS `table` ' +
    'FROM information_schema.TABLES t LEFT JOIN information_schema.KEY_COLUMN_USAGE k ' +
    'ON BINARY k.TABLE_SCHEMA = BINARY t.TABLE_SCHEMA AND BINARY k.TABLE_NAME = BINARY t.TABLE_NAME ' +
    'AND k.REFERENCED_TABLE_NAME IS NOT NULL WHERE BINARY t.TABLE_SCHEMA = BINARY ? AND BINARY t.TABLE_NAME = BINARY ? ' +
    'AND t.TABLE_TYPE = \'BASE TABLE\' AND t.ENGINE = \'InnoDB\' ORDER BY `database`, `table` LIMIT ' + (mysqlDataTransferLimits.viewDependencies + 1),
    [database, table]);
  if (!rows.length) throw Error('未找到可读取的 InnoDB 表「' + table + '」');
  if (rows.length > mysqlDataTransferLimits.viewDependencies) throw Error('表「' + table + '」引用的父表超过 128 个');
  return rows.flatMap(row => row.database === null || row.table === null ? [] : [{ database: row.database, table: row.table }]);
}

/** 同一次可取消目录任务读取一层依赖，最多返回传输预览支持的对象范围。 */
export async function readMysqlTransferDependencies(context: StructureTaskContext, input: MysqlDataTransferDependenciesInput): Promise<MysqlDataTransferDependencies> {
  const { database, objects, includeTriggers } = input;
  const views = await readTransferViewReferences(context, database, objects.filter(object => object.kind === 'view').map(object => object.table));
  const triggers = includeTriggers ? await readMysqlTriggerReferences(context, input, objects.filter(object => object.kind === 'table').map(object => object.table)) : undefined;
  const result: MysqlDataTransferDependencies = [];
  const references = new Set<string>();
  for (const object of objects) {
    const related = object.kind === 'view' ? views.get(object.table)! : await readParents(context, database, object.table);
    const triggerReferences = [...triggers?.get(object.table)?.values() ?? []];
    for (const ref of related) references.add(mysqlDataTransferTableKey(ref));
    for (const ref of triggerReferences) references.add(mysqlDataTransferTableKey(ref));
    if (references.size > mysqlDataTransferLimits.viewDependencies) throw Error('所选对象直接引用的对象超过 128 个');
    result.push({ ...object, references: related, ...(triggerReferences.length ? { triggerReferences } : {}) });
  }
  return result;
}
