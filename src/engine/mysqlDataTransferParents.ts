import { mysqlDataTransferLimits as limits, mysqlDataTransferTableKey, type MysqlDataTransferEndpoint, type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import { completionQuery } from './completionQuery';
import type { TransferTable } from './mysqlDataTransfer';
import { readSchemaComparisonTarget } from './schemaCompare';
import { qualified } from './sql';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { supportsForeignKeyParentIndex } from './tableForeignKeyDefinition';
import { foreignKeyNamespaceLimits } from './tableForeignKeyNamespaceEvidence';
import { readTableIndexDefinition } from './tableIndexDefinition';
import { innoDbNativeTableName } from './schemaCompareRowFormat';
import { portableTransferType } from './mysqlTransferPortableTable';

export interface TransferParentProof extends MysqlDataTransferTableReference {
  columns: { name: string; type: string; typeName: string; charset: string | null; collation: string | null; portableType?: string }[];
  supportingKeys: string[][];
  tableId?: string;
}

/** 全局外键目录已经核对方言及名称规则，继续绑定同一目录中的原生表编号。 */
export async function readTransferTableId(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, name: string): Promise<string> {
  const catalogue = context.managed.status.dialect === 'mysql' ? 'INNODB_TABLES' : 'INNODB_SYS_TABLES';
  const nativeName = innoDbNativeTableName(endpoint.database, name);
  if (!nativeName) throw Error('无法确认目标表 ' + name + ' 的原生目录名称');
  const { rows } = await completionQuery<{ id: string; name: string }[]>(context.managed, context,
    'SELECT CAST(TABLE_ID AS CHAR) AS id, NAME AS name FROM information_schema.' + catalogue + ' WHERE BINARY NAME = BINARY ? LIMIT 2', [nativeName]);
  const id = rows[0]?.id;
  if (rows.length !== 1 || rows[0].name !== nativeName || typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id))
    throw Error('无法确认目标表 ' + name + ' 的物理身份');
  return id;
}

/** 只读未选入批次的父表。对比实际引用字段，允许目标父表有其它字段、索引和已有记录。 */
export async function readExistingTransferParents(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint,
  tables: readonly TransferTable[], source?: readonly TransferParentProof[], bindIdentity = false, crossFamily = false): Promise<TransferParentProof[]> {
  const selected = new Set(tables.map(table => mysqlDataTransferTableKey({ database: endpoint.database, table: table.name })));
  const dependencies = tables.flatMap(table => table.foreignKeys.filter(key => !selected.has(mysqlDataTransferTableKey(key.parent))));
  if (dependencies.length > foreignKeyNamespaceLimits.candidates) throw Error('本批现有父表的外键数量超过名称核验上限');
  const names = [...new Set(dependencies.map(key => mysqlDataTransferTableKey(key.parent)))].sort();
  if (names.length > limits.tables) throw Error('本批依赖的现有父表超过 ' + limits.tables + ' 张');
  const output: TransferParentProof[] = [];
  const sourceParents = new Map(source?.map(parent => [mysqlDataTransferTableKey(parent), parent]));
  const lookup = async <T>(sql: string, values: string[]) => (await completionQuery<T>(context.managed, context, sql, values)).rows;
  for (const keyName of names) {
    const positions = dependencies.filter(key => mysqlDataTransferTableKey(key.parent) === keyName)
      .sort((left, right) => left.name.localeCompare(right.name));
    const parent = positions[0].parent;
    const name = parent.database === endpoint.database ? parent.table : parent.database + '.' + parent.table;
    const parentEndpoint = { ...endpoint, database: parent.database };
    const relation = await lookup<{ kind: string; engine: string; partition: string | null }[]>(
      'SELECT t.TABLE_TYPE AS kind, t.ENGINE AS engine, p.PARTITION_NAME AS `partition` FROM information_schema.TABLES t ' +
      'JOIN information_schema.PARTITIONS p ON BINARY p.TABLE_SCHEMA = BINARY t.TABLE_SCHEMA AND BINARY p.TABLE_NAME = BINARY t.TABLE_NAME ' +
      'WHERE BINARY t.TABLE_SCHEMA = BINARY ? AND BINARY t.TABLE_NAME = BINARY ? LIMIT 2', [parent.database, parent.table]);
    if (!relation.length && source) {
      if (parent.database === endpoint.database && positions[0].sourceParent?.table === parent.table)
        throw Error(`外键 ${positions[0].name} 未找到目标父表，需要同时选择父表 ${name}`);
      throw Error(`外键 ${positions[0].name} 未找到目标父表 ${name}`);
    }
    if (relation.length !== 1 || relation[0].kind !== 'BASE TABLE' || relation[0].engine !== 'InnoDB' || relation[0].partition !== null)
      throw Error('无法核对普通 InnoDB 父表 ' + name);
    // 事务内的空读取持有元数据锁。源端已有只读事务，目标端还会在数据事务中复核。
    await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(parent.database, parent.table) + ' LIMIT 0');
    const snapshot = await readSchemaComparisonTarget(context, { ...parentEndpoint, table: parent.table });
    const document = structureDocumentOf(snapshot);
    const columnNames = [...new Set(positions.flatMap(key => key.parentColumns))].sort();
    const columns = columnNames.map(columnName => {
      const column = document.columns.find(item => item.name === columnName);
      const encoding = snapshot.encodings.find(item => item.name === columnName);
      if (!column?.type.known || !encoding || column.attributes.some(attribute => attribute.kind === 'generated'))
        throw Error(`无法确认父表 ${name} 的引用字段 ${columnName}`);
      const raw = tableDefinitionTokens(column.type.raw, snapshot.context);
      const tokens = raw.map(token => [token.kind, token.kind === 'word' ? token.value.toUpperCase() : token.value]);
      const typeName = tokens[0]?.[1] ?? '';
      return { name: columnName, type: JSON.stringify(tokens), typeName, charset: encoding.charset, collation: encoding.collation,
        ...(crossFamily ? { portableType: portableTransferType(column.type.raw, typeName, raw, encoding.charset) } : {}) };
    });
    const indexes = readTableIndexDefinition(document).indexes;
    const strict = snapshot.context.dialect === 'mysql' && /^8\.4\./.test(snapshot.serverVersion);
    const supportingKeys = positions.map(key => {
      const matching = indexes.filter(index => supportsForeignKeyParentIndex(index, key.parentColumns, strict));
      if (!matching.length) throw Error(`父表 ${name} 缺少外键 ${key.name} 所需的完整支持键`);
      return matching.map(index => index.rawSql).sort();
    });

    if (source) {
      // 多个源父表可映射到同一实际父表，按每条外键有序列范围核对相应来源。
      for (const key of positions) {
        const expected = key.sourceParent && sourceParents.get(mysqlDataTransferTableKey(key.sourceParent));
        if (!expected || key.parentColumns.some(columnName => {
          const left = expected.columns.find(column => column.name === columnName), right = columns.find(column => column.name === columnName);
          if (!crossFamily) return JSON.stringify(left) !== JSON.stringify(right);
          return left?.portableType === undefined || left.portableType !== right?.portableType ||
            left.charset !== right.charset || left.collation !== right.collation;
        }))
          throw Error('目标父表 ' + name + ' 的引用字段类型或字符集与来源不一致');
      }
    }
    // 目标父表绑定原生编号，可识别同名同定义的重建。
    const tableId = source || bindIdentity ? await readTransferTableId(context, parentEndpoint, parent.table) : undefined;
    output.push({ ...parent, columns, supportingKeys, ...(tableId ? { tableId } : {}) });
  }
  return output;
}
