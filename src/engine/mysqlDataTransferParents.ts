import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { completionQuery } from './completionQuery';
import type { TransferTable } from './mysqlDataTransfer';
import { readSchemaComparisonTarget } from './schemaCompare';
import { qualified } from './sql';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { supportsForeignKeyParentIndex } from './tableForeignKeyDefinition';
import { foreignKeyNamespaceLimits } from './tableForeignKeyNamespaceEvidence';
import { readTableIndexDefinition } from './tableIndexDefinition';

export interface TransferParentProof {
  name: string;
  columns: { name: string; type: string; typeName: string; charset: string | null; collation: string | null }[];
  supportingKeys: string[][];
  tableId?: string;
}

/** 全局外键目录已经核对方言及名称规则，继续绑定同一目录中的原生表编号。 */
export async function readTransferTableId(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, name: string): Promise<string> {
  const catalogue = context.managed.status.dialect === 'mysql' ? 'INNODB_TABLES' : 'INNODB_SYS_TABLES';
  const nativeName = endpoint.database + '/' + name;
  const { rows } = await completionQuery<{ id: string; name: string }[]>(context.managed, context,
    'SELECT CAST(TABLE_ID AS CHAR) AS id, NAME AS name FROM information_schema.' + catalogue + ' WHERE BINARY NAME = BINARY ? LIMIT 2', [nativeName]);
  const id = rows[0]?.id;
  if (rows.length !== 1 || rows[0].name !== nativeName || typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id))
    throw Error('无法确认目标表 ' + name + ' 的物理身份');
  return id;
}

/** 只读未选入批次的父表。对比实际引用字段，允许目标父表有其它字段、索引和已有记录。 */
export async function readExistingTransferParents(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint,
  tables: readonly TransferTable[], source?: readonly TransferParentProof[], bindIdentity = false): Promise<TransferParentProof[]> {
  const selected = new Set(tables.map(table => table.name));
  const dependencies = tables.flatMap(table => table.foreignKeys.filter(key => !selected.has(key.parent)));
  if (dependencies.length > foreignKeyNamespaceLimits.candidates) throw Error('本批现有父表的外键数量超过名称核验上限');
  const names = [...new Set(dependencies.map(key => key.parent))].sort();
  if (names.length > limits.tables) throw Error('本批依赖的现有父表超过 ' + limits.tables + ' 张');
  const output: TransferParentProof[] = [];
  const lookup = async <T>(sql: string, values: string[]) => (await completionQuery<T>(context.managed, context, sql, values)).rows;
  for (const name of names) {
    const positions = dependencies.filter(key => key.parent === name).sort((left, right) => left.name.localeCompare(right.name));
    const relation = await lookup<{ kind: string; engine: string; partition: string | null }[]>(
      'SELECT t.TABLE_TYPE AS kind, t.ENGINE AS engine, p.PARTITION_NAME AS `partition` FROM information_schema.TABLES t ' +
      'JOIN information_schema.PARTITIONS p ON BINARY p.TABLE_SCHEMA = BINARY t.TABLE_SCHEMA AND BINARY p.TABLE_NAME = BINARY t.TABLE_NAME ' +
      'WHERE BINARY t.TABLE_SCHEMA = BINARY ? AND BINARY t.TABLE_NAME = BINARY ? LIMIT 2', [endpoint.database, name]);
    if (!relation.length && source) throw Error(`外键 ${positions[0].name} 未找到目标父表，需要同时选择父表 ${name}`);
    if (relation.length !== 1 || relation[0].kind !== 'BASE TABLE' || relation[0].engine !== 'InnoDB' || relation[0].partition !== null)
      throw Error('无法核对普通 InnoDB 父表 ' + name);
    // 事务内的空读取持有元数据锁。源端已有只读事务，目标端还会在数据事务中复核。
    await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(endpoint.database, name) + ' LIMIT 0');
    const snapshot = await readSchemaComparisonTarget(context, { ...endpoint, table: name });
    const document = structureDocumentOf(snapshot);
    const columnNames = [...new Set(positions.flatMap(key => key.parentColumns))].sort();
    const columns = columnNames.map(columnName => {
      const column = document.columns.find(item => item.name === columnName);
      const encoding = snapshot.encodings.find(item => item.name === columnName);
      if (!column?.type.known || !encoding || column.attributes.some(attribute => attribute.kind === 'generated'))
        throw Error(`无法确认父表 ${name} 的引用字段 ${columnName}`);
      const tokens = tableDefinitionTokens(column.type.raw, snapshot.context).map(token =>
        [token.kind, token.kind === 'word' ? token.value.toUpperCase() : token.value]);
      return { name: columnName, type: JSON.stringify(tokens), typeName: tokens[0]?.[1] ?? '', charset: encoding.charset, collation: encoding.collation };
    });
    const indexes = readTableIndexDefinition(document).indexes;
    const strict = snapshot.context.dialect === 'mysql' && /^8\.4\./.test(snapshot.serverVersion);
    const supportingKeys = positions.map(key => {
      const matching = indexes.filter(index => supportsForeignKeyParentIndex(index, key.parentColumns, strict));
      if (!matching.length) throw Error(`父表 ${name} 缺少外键 ${key.name} 所需的完整支持键`);
      return matching.map(index => index.rawSql).sort();
    });

    if (source) {
      const expected = source.find(parent => parent.name === name);
      if (!expected || JSON.stringify(expected.columns) !== JSON.stringify(columns))
        throw Error('目标父表 ' + name + ' 的引用字段类型或字符集与来源不一致');
    }
    // 目标父表绑定原生编号，可识别同名同定义的重建。
    const tableId = source || bindIdentity ? await readTransferTableId(context, endpoint, name) : undefined;
    output.push({ name, columns, supportingKeys, ...(tableId ? { tableId } : {}) });
  }
  return output;
}
