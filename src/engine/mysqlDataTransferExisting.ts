import type { MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { completionQuery } from './completionQuery';
import { matchesTransferDefinition, readTransferTable, type TransferRows, type TransferTable } from './mysqlDataTransfer';
import { readTransferTableId } from './mysqlDataTransferParents';
import { qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { resultInsertTriggerVisibility } from './tableFilteredUpdateProtocol';

/** 复用已有表前按目录、触发器可见性、完整定义和原生表编号绑定目标。执行路径先取得事务内 MDL。 */
export async function readExistingTransferTargets(context: StructureTaskContext, source: MysqlDataTransferEndpoint, target: MysqlDataTransferEndpoint,
  definitions: readonly TransferTable[], mode: 'append' | 'replace', lock: boolean): Promise<string[]> {
  const operation = mode === 'replace' ? '替换' : '追加';
  const raw = (await structureTaskQuery<Record<string, unknown>[]>(context, 'SHOW GRANTS')).rows;
  if (raw.length > 256) throw Error('无法核对' + operation + '目标的触发器权限');
  let bytes = 0;
  const grants = raw.map(row => {
    const values = Object.values(row);
    if (values.length !== 1 || typeof values[0] !== 'string') throw Error('无法核对' + operation + '目标的触发器权限');
    bytes += Buffer.byteLength(values[0]);
    if (bytes > 512 * 1024) throw Error(operation + '目标的权限目录超过核验上限');
    return values[0];
  });
  const ids: string[] = [];
  for (const table of definitions) {
    const parameters = [target.database, table.name];
    const { rows } = await completionQuery<{ kind: string; engine: string }[]>(context.managed, context,
      'SELECT TABLE_TYPE AS kind, ENGINE AS engine FROM information_schema.TABLES WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? LIMIT 2', parameters);
    if (rows.length !== 1 || rows[0].kind !== 'BASE TABLE' || rows[0].engine !== 'InnoDB')
      throw Error(operation + '目标必须是已存在的同名 InnoDB 表 ' + table.name);
    if (lock) await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(target.database, table.name) + ' LIMIT 0');
    const actual = await readTransferTable(context, target, table.name);
    if (!table.serverIdentity || !actual.serverIdentity || table.serverIdentity === actual.serverIdentity && source.database.toLowerCase() === target.database.toLowerCase())
      throw Error('无法区分源表与目标表，未' + operation + '数据');
    if (actual.mode !== table.mode || !actual.safeDefaults || !matchesTransferDefinition(table, actual))
      throw Error(operation + '目标表的定义与源表不一致或含未支持的默认表达式 ' + table.name);
    const visible = resultInsertTriggerVisibility(grants, { ...target, table: table.name }, actual.context);
    if (!visible) throw Error('无法完整读取' + operation + '目标表的触发器目录 ' + table.name);
    const triggers = (await completionQuery<unknown[]>(context.managed, context,
      'SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE BINARY EVENT_OBJECT_SCHEMA = BINARY ? AND BINARY EVENT_OBJECT_TABLE = BINARY ? LIMIT 1', parameters)).rows;
    if (triggers.length) throw Error(operation + '目标表含触发器 ' + table.name);
    ids.push(await readTransferTableId(context, target, table.name));
  }
  return ids;
}

/** 目标回读应等于旧记录和源记录的有重集合，重复的相同行也应逐次计入。 */
export function appendTransferSummary(existing: TransferRows, incoming: TransferRows): TransferRows {
  const sum = BigInt.asUintN(256, BigInt('0x' + existing.digest) + BigInt('0x' + incoming.digest));
  return { records: existing.records + incoming.records, bytes: existing.bytes + incoming.bytes, digest: sum.toString(16) };
}
