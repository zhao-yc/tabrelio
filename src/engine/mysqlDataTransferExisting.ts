import { isMysqlDataTransferExistingTableMode, isMysqlDataTransferPrimaryMode, mysqlDataTransferLimits as limits,
  mysqlDataTransferTableContents, type MysqlDataTransferConfiguration, type MysqlDataTransferExistingMode, type MysqlDataTransferFieldMapping,
  type MysqlDataTransferEndpoint, type MysqlDataTransferPreview } from '../shared/mysqlDataTransfer';
import { completionQuery } from './completionQuery';
import { compatibleMysqlTransferModes, readTransferTable, transferCreateSql, type TransferRows, type TransferRowTable, type TransferTable } from './mysqlDataTransfer';
import { readTransferTableId } from './mysqlDataTransferParents';
import { qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { resultInsertTriggerVisibility } from './tableFilteredUpdateProtocol';

export interface ExistingTransferTarget {
  id: string;
  table: TransferTable;
  write: TransferRowTable;
  mapping: NonNullable<MysqlDataTransferPreview['mappings']>[number];
  requiredForInsert?: string;
}

export const transferWriteOperation: Record<MysqlDataTransferExistingMode, string> = {
  append: '追加', merge: '合并', updateExisting: '更新', insertMissing: '补入', replace: '替换', replaceRange: '替换',
};

/** 保持源字段顺序，与加密暂存、参数序号及目标回读的摘要一致。 */
export function selectTransferSourceColumns(table: TransferTable, mapping?: MysqlDataTransferFieldMapping): TransferRowTable {
  if (!mapping) return table;
  const fields = new Map(mapping.fields.map(field => [field.source, field.target]));
  if (fields.size !== table.columns.length || table.columns.some(column => !fields.has(column.name)))
    throw Error('表 ' + table.name + ' 的源字段目录已变化，请重新设置字段映射');
  return { name: table.name, dialect: table.dialect, columns: table.columns.filter(column => fields.get(column.name) !== null) };
}

/** 字段必须可无损回读。未写入的目标字段由服务器按已核对的默认规则赋值。 */
function mapExistingTransferTable(source: TransferTable, target: TransferTable, operation: string, mapping?: MysqlDataTransferFieldMapping,
  permitsUpdates = false) {
  const writable = selectTransferSourceColumns(source, mapping);
  const selectedTargets = new Map(mapping?.fields.map(field => [field.source, field.target]));
  const targets = new Map(target.columns.map(column => [column.name, column]));
  const used = new Set<string>();
  const crossFamily = source.dialect !== target.dialect;
  const mismatch = operation + '目标表的定义与源表不一致，表 ' + source.name + '：';
  const columns = writable.columns.map(column => {
    const name = mapping ? selectedTargets.get(column.name)! : column.name;
    const actual = name === null ? undefined : targets.get(name);
    if (!actual) throw Error(mismatch + '找不到字段「' + column.name + '」对应的目标字段，请检查字段映射');
    if (crossFamily ? column.crossFamilyType === undefined || column.crossFamilyType !== actual.crossFamilyType :
        column.typeSignature !== actual.typeSignature)
      throw Error(mismatch + '字段「' + column.name + '」与「' + actual.name + '」的类型或字符编码不同' + (crossFamily ? '，或不支持跨系列写入' : ''));
    used.add(actual.name);
    return actual;
  });
  const omitted = target.columns.filter(column => !used.has(column.name));
  if (columns.every(column => column.generated)) throw Error(mismatch + '至少需要映射一个可写的目标字段');
  const required = omitted.find(column => !column.allowsOmission);
  if (required && !permitsUpdates) throw Error(mismatch + '目标字段「' + required.name + '」没有默认值，必须映射');
  const names = new Map(writable.columns.map((column, i) => [column.name, columns[i].name]));
  const generatedFields = target.columns.filter(column => column.generated).map(column => column.name);
  return {
    write: { name: target.name, dialect: target.dialect, columns }, ...(required ? { requiredForInsert: required.name } : {}),
    mapping: { table: source.name, ...(source.name === target.name ? {} : { targetTable: target.name }),
      ...(mapping?.matchKey ? { matchKey: mapping.matchKey } : {}),
      fields: source.columns.map(column => ({ source: column.name, target: names.get(column.name) ?? null })),
      defaultFields: omitted.filter(column => !column.generated).map(column => column.name),
      ...(generatedFields.length ? { generatedFields } : {}) },
  };
}

export async function readTransferTargetGrants(context: StructureTaskContext, operation: string): Promise<string[]> {
  const raw = (await structureTaskQuery<Record<string, unknown>[]>(context, 'SHOW GRANTS')).rows;
  if (raw.length > 256) throw Error('无法核对' + operation + '目标的触发器权限');
  let bytes = 0;
  return raw.map(row => {
    const values = Object.values(row);
    if (values.length !== 1 || typeof values[0] !== 'string') throw Error('无法核对' + operation + '目标的触发器权限');
    bytes += Buffer.byteLength(values[0]);
    if (bytes > 512 * 1024) throw Error(operation + '目标的权限目录超过核验上限');
    return values[0];
  });
}

/** 读取已有目标时先取得 MDL，防止目录读取期间对象被替换。 */
async function readTransferExistingTable(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  name: string, operation: string, lock: boolean, lockedForeignKeys: boolean) {
  const parameters = [target.database, name];
  const assertInnoDb = async () => {
    const { rows } = await completionQuery<{ kind: string; engine: string }[]>(context.managed, context,
      'SELECT TABLE_TYPE AS kind, ENGINE AS engine FROM information_schema.TABLES WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? LIMIT 2', parameters);
    if (rows.length !== 1 || rows[0].kind !== 'BASE TABLE' || rows[0].engine !== 'InnoDB')
      throw Error(operation + '目标必须是已存在的 InnoDB 表 ' + name);
  };
  await assertInnoDb();
  if (lock) {
    await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(target.database, name) + ' LIMIT 0');
    await assertInnoDb();
  }
  // 调用方也可预先持有排他的 LOCK TABLES，此时同样允许原生外键目录复核。
  return readTransferTable(context, target, name, { lockedForeignKeys });
}

/** 父表只供外键引用，不需要证明其写入触发器为空。 */
export async function readTransferReferenceTarget(context: StructureTaskContext, target: MysqlDataTransferEndpoint, name: string) {
  const table = await readTransferExistingTable(context, target, name, '引用', true, true);
  return { table, id: await readTransferTableId(context, target, name) };
}

/** 写入已有目标仍须证明其物理身份和可见的空触发器目录。 */
export async function readTransferWriteTarget(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  name: string, operation: string, grants: string[], lock: boolean, lockedForeignKeys = false): Promise<{ table: TransferTable; id: string }> {
  const table = await readTransferExistingTable(context, target, name, operation, lock, lockedForeignKeys);
  if (!resultInsertTriggerVisibility(grants, { ...target, table: name }, table.context))
    throw Error('无法完整读取' + operation + '目标表的触发器目录 ' + name);
  const triggers = (await completionQuery<unknown[]>(context.managed, context,
    'SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE BINARY EVENT_OBJECT_SCHEMA = BINARY ? AND BINARY EVENT_OBJECT_TABLE = BINARY ? LIMIT 1', [target.database, name])).rows;
  if (triggers.length) throw Error(operation + '目标表含触发器 ' + name);
  return { table, id: await readTransferTableId(context, target, name) };
}

/** 复用已有表前核对两侧的物理身份、SQL 模式和字段投影。 */
export async function readExistingTransferTargets(context: StructureTaskContext,
  request: Pick<MysqlDataTransferConfiguration, 'source' | 'target' | 'mappings' | 'content' | 'tables' | 'tableContents'>,
  definitions: readonly TransferTable[], names: ReadonlyMap<string, string>, lock: boolean): Promise<ExistingTransferTarget[]> {
  const { source, target, mappings } = request;
  const modes = mysqlDataTransferTableContents(request);
  const batchAction = isMysqlDataTransferExistingTableMode(request.content) ? transferWriteOperation[request.content] : '写入';
  const grants = await readTransferTargetGrants(context, batchAction);
  const output: ExistingTransferTarget[] = [];
  const index = new Map(mappings?.map(mapping => [mapping.table, mapping]));
  let definitionBytes = 0;
  for (const table of definitions) {
    const mode = modes.get(table.name);
    if (!mode || !isMysqlDataTransferExistingTableMode(mode)) throw Error('缺少目标表的写入方式');
    const operation = transferWriteOperation[mode];
    const targetName = names.get(table.name)!;
    const { table: actual, id } = await readTransferWriteTarget(context, target, targetName, operation, grants, lock);
    if (!table.serverIdentity || !actual.serverIdentity || table.serverIdentity === actual.serverIdentity &&
        source.database.toLowerCase() === target.database.toLowerCase() && table.name.toLowerCase() === actual.name.toLowerCase())
      throw Error('无法区分源表与目标表，未' + operation + '数据');
    if (!compatibleMysqlTransferModes(table.mode, actual.mode, table.dialect !== actual.dialect) || !actual.safeDefaults)
      throw Error(operation + '目标 SQL 模式不同或含未支持的默认表达式 ' + table.name);
    definitionBytes += Buffer.byteLength(transferCreateSql(target, actual));
    if (definitionBytes > limits.definitionBytes) throw Error('所选目标表定义超过传输上限');
    const projected = mapExistingTransferTable(table, actual, operation, index.get(table.name), isMysqlDataTransferPrimaryMode(mode));
    output.push({ id, table: actual, ...projected });
  }
  return output;
}

/** 目标回读应等于旧记录和源记录的有重集合，重复的相同行也应逐次计入。 */
export function appendTransferSummary(existing: TransferRows, incoming: TransferRows): TransferRows {
  const sum = BigInt.asUintN(256, BigInt('0x' + existing.digest) + BigInt('0x' + incoming.digest));
  return { records: existing.records + incoming.records, bytes: existing.bytes + incoming.bytes, digest: sum.toString(16) };
}
