import { createHmac } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint, type MysqlDataTransferFieldMapping,
  type MysqlDataTransferMatchKey, type MysqlDataTransferPrimaryMode } from '../shared/mysqlDataTransfer';
import { completionQuery } from './completionQuery';
import { crossSyncExpectedUpdate } from './crossEngineCompareSync';
import { readTransferRows, transferColumnExpression, transferInsertBatches, transferParameter, transferValuePlaceholder, writeTransferRows,
  type TransferContext, type TransferRows, type TransferRowTable, type TransferTable, type TransferValues } from './mysqlDataTransfer';
import type { ExistingTransferTarget } from './mysqlDataTransferExisting';
import { identifier, qualified } from './sql';
import { foreignKeyNamespaceRelationKey } from './tableForeignKeyNamespaceEvidence';
import { readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';
import type { StructureTaskContext } from './structureDefinition';

export interface MergeColumns {
  target: ExistingTransferTarget;
  mode: MysqlDataTransferPrimaryMode;
  keys: number[];
  targetKeys: number[];
  projection: number[];
  matchedSource: number[];
  matchedProjection: number[];
  update: number[];
  omitted: number[];
}
interface MergeRow {
  untouched?: string;
  retained?: string;
  projected?: string;
}
interface MergeFacts {
  before: TransferRows;
  matchedRows: number;
  insertedRows: number;
  retainedRows: number;
  skippedSourceRows?: number;
}
export interface MergeTargetState extends MergeFacts { rows: Map<string, MergeRow>; nullKeyRows: Map<string, number>; }
export interface MergeSelectedUpdate { fields: number[]; before?: TransferValues; }
type Budget = { rows: number; bytes: number };
const hash = (key: Buffer, values: TransferValues) => createHmac('sha256', key).update(JSON.stringify(values)).digest('base64');
const extract = (row: TransferValues, indexes: readonly number[]) => indexes.map(index => row[index]);

/** 默认使用完整主键配对，保持既有传输方案的行为。 */
function transferMergePrimary(table: TransferTable, selected: TransferRowTable): number[] {
  const key = table.indexes.find(index => index.kind === 'primary' && index.method === 'BTREE');
  if (!key?.parts.length || key.parts.some(part => part.prefixLength !== undefined || !part.columnName))
    throw Error('表「' + table.name + '」须有完整的主键才能合并');
  const indexes = key.parts.map(part => selected.columns.findIndex(column => column.name === part.columnName && !column.generated));
  if (indexes.some(index => index < 0)) throw Error('表「' + table.name + '」的全部主键字段都须参与映射');
  return indexes;
}

/** 显式选用目标唯一键时，源端按字段映射取其完整元组。 */
export function transferMergeSourceKey(table: TransferTable, selected: TransferRowTable, mapping?: MysqlDataTransferFieldMapping): number[] {
  if (!mapping?.matchKey) return transferMergePrimary(table, selected);
  const sourceByTarget = new Map(mapping.fields.map(field => [field.target, field.source]));
  const positions = mapping.matchKey.columns.map(name => selected.columns.findIndex(column => column.name === sourceByTarget.get(name)));
  if (positions.some(index => index < 0)) throw Error('表「' + table.name + '」的全部匹配键字段都须参与映射');
  return positions;
}

export function transferMergeKey(key: Buffer, row: TransferValues, indexes?: readonly number[]): string | undefined {
  const values = indexes ? extract(row, indexes) : row;
  if (values.includes(null)) return undefined;
  if (values.some(value => typeof value !== 'string')) throw Error('记录的匹配键值无法完整核对');
  return hash(key, values);
}

/** 核对明确选择的唯一键仍含相同的字段。默认主键配对允许两侧的字段顺序不同。 */
export function planTransferMerge(source: TransferTable, target: ExistingTransferTarget, mode: MysqlDataTransferPrimaryMode): MergeColumns {
  const selected = { ...target.write, name: source.name, columns: target.mapping.fields.flatMap(field => field.target === null ?
    [] : [source.columns.find(column => column.name === field.source)!]) };
  const keys = transferMergeSourceKey(source, selected, target.mapping);
  const projection = target.write.columns.map(column => target.table.columns.findIndex(actual => actual.name === column.name));
  const matched = keys.map(index => projection[index]);
  const { matchKey } = target.mapping;
  if (matchKey) {
    const index = target.table.indexes.find(candidate => candidate.name === matchKey.name && candidate.method === 'BTREE' &&
      (candidate.kind === 'primary' || candidate.kind === 'unique'));
    if (!index || index.parts.length !== matched.length || index.parts.some((part, slot) =>
      part.prefixLength !== undefined || part.columnName !== matchKey.columns[slot] ||
      target.table.columns[matched[slot]]?.name !== part.columnName || target.table.columns[matched[slot]]?.generated))
      throw Error('表「' + target.table.name + '」的匹配键已变化或缺少完整普通唯一索引，请重新选择');
  } else {
    const targetKeys = transferMergePrimary(target.table, target.table);
    if (targetKeys.length !== matched.length || matched.some(index => !targetKeys.includes(index)))
      throw Error('表「' + target.table.name + '」的主键须与源主键完整配对');
  }
  return mergeColumns(target, mode, keys, matched, projection);
}

/** 跨引擎来源可无主键；绑定的是已选目标索引及传输后的目标列序。 */
export function planTransferMergeTarget(target: MergeColumns['target'], mode: MysqlDataTransferPrimaryMode,
  selection?: MysqlDataTransferMatchKey): MergeColumns {
  const index = target.table.indexes.find(item => item.method === 'BTREE' && (selection ? item.name === selection.name &&
    (item.kind === 'primary' || item.kind === 'unique') : item.kind === 'primary'));
  const names = index?.parts.map(part => part.columnName);
  if (!names?.length || index?.parts.some(part => !part.columnName || part.prefixLength !== undefined) ||
    selection && (selection.columns.length !== names.length || selection.columns.some((name, slot) => names[slot] !== name)))
    throw Error('请选择目标表的完整主键或普通唯一索引');
  const keys = names.map(name => target.write.columns.findIndex(column => name === column.name && !column.generated));
  if (keys.includes(-1)) throw Error('目标匹配键的全部字段都须参与映射');
  const projection = target.write.columns.map(column => target.table.columns.findIndex(actual => actual.name === column.name));
  const plan = mergeColumns(target, mode, keys, keys.map(index => projection[index]), projection, true);
  if (mode === 'updateExisting' && !plan.update.length) throw Error('仅更新需要至少一个可更新的已映射非键字段');
  return plan;
}

/** 业务键可配对主键不同的行。更新时保留目标身份，新增仍用完整映射。 */
function mergeColumns(target: MergeColumns['target'], mode: MysqlDataTransferPrimaryMode, keys: number[], matched: number[], projection: number[],
  preserveAutoIncrement = false): MergeColumns {
  const protectedNames = new Set(target.table.indexes.find(index => index.kind === 'primary')?.parts.map(part => part.columnName));
  if (preserveAutoIncrement) for (const column of target.table.columns) if (column.autoIncrement) protectedNames.add(column.name);
  const matchedSource = target.write.columns.flatMap((column, index) =>
    !protectedNames.has(column.name) || keys.includes(index) ? [index] : []);
  const matchedProjection = matchedSource.map(index => projection[index]);
  return { target, mode, keys, targetKeys: matched, projection, matchedSource, matchedProjection,
    update: mode === 'insertMissing' ? [] : matchedSource.filter(index => !target.write.columns[index].generated && !keys.includes(index)),
    omitted: target.table.columns.flatMap((column, index) => column.generated || matchedProjection.includes(index) ? [] : [index]) };
}

/** 禁止合并改写有外键引用的非主键和生成列，避免事务内触发任何表外级联更新。 */
export async function assertTransferMergeBoundary(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint,
  plans: readonly MergeColumns[], facts: readonly MergeFacts[]): Promise<void> {
  const updated = plans.flatMap(({ target, update }, index) => !update.length || !facts[index].matchedRows ? [] :
    [[target.table.name, new Set([...update.map(slot => target.write.columns[slot].name),
      ...target.table.columns.filter(column => column.generated).map(column => column.name)].map(name => name.toLowerCase()))] as const]);
  if (!updated.length) return;
  const { evidence } = await readForeignKeyNamespace(context, { allowMacMode2: true, allowMysqlMode1: true });
  if (evidence.kind !== 'complete') throw Error('无法完整核对合并目标的入向外键');
  const byRelation = new Map(updated.map(([table, columns]) =>
    [foreignKeyNamespaceRelationKey(evidence.facts, { database: endpoint.database, table }), columns] as const));
  const outside = evidence.entries.find(key => {
    const columns = byRelation.get(foreignKeyNamespaceRelationKey(evidence.facts, key.parent));
    return key.parentColumns.some(column => columns?.has(column.toLowerCase()));
  });
  if (outside) throw Error('合并会更新外键「' + outside.name + '」引用的目标字段，未写入数据');
}

/** 预览只保留摘要和行数。执行用当前读锁定全表，并按匹配键记录写入及保留字段的验证证据。 */
export async function readTransferMergeTarget(context: TransferContext, endpoint: MysqlDataTransferEndpoint, plan: MergeColumns,
  incoming: ReadonlySet<string> | (() => Promise<ReadonlySet<string>>), key: Buffer, budget: Budget, lock = false,
  keyedFrom?: string): Promise<MergeTargetState> {
  const rows = new Map<string, MergeRow>();
  const nullKeyRows = new Map<string, number>();
  let matchingKeys = 0;
  const before = await readTransferRows(context, endpoint, plan.target.table, budget, key, {
    lock: lock ? 'update' : undefined, keyedFrom, async accept(row) {
      const identity = transferMergeKey(key, row, plan.targetKeys);
      if (identity === undefined) {
        // 可空唯一索引可以有多条 NULL 键。按整行有重集合保留这些原记录。
        if (lock) {
          const digest = hash(key, row);
          nullKeyRows.set(digest, (nullKeyRows.get(digest) ?? 0) + 1);
        }
        return;
      }
      if (rows.has(identity)) throw Error('合并目标含无法区分的匹配键值');
      // 仅新增时把所有原行作为整行保留证据，包括键已存在的来源行。
      const mayUpdate = plan.mode !== 'insertMissing' && (typeof incoming === 'function' || incoming.has(identity));
      rows.set(identity, !lock ? {} : {
        ...(typeof incoming === 'function' || !mayUpdate ? { untouched: hash(key, row) } : {}),
        ...(mayUpdate ? { retained: hash(key, extract(row, plan.omitted)) } : {}),
      });
    },
  });
  // 跨引擎写入先按索引范围取得当前读锁，再用目标原生键规则核对匹配关系。
  const keys = typeof incoming === 'function' ? await incoming() : incoming;
  for (const identity of keys) {
    const row = rows.get(identity);
    if (!row) continue;
    matchingKeys++;
    if (plan.mode !== 'insertMissing') delete row.untouched;
  }
  budget.rows -= before.records; budget.bytes -= before.bytes;
  const matchedRows = plan.mode === 'insertMissing' ? 0 : matchingKeys;
  const insertedRows = plan.mode === 'updateExisting' ? 0 : keys.size - matchingKeys;
  return { before, matchedRows, insertedRows, retainedRows: before.records - matchedRows, rows, nullKeyRows,
    ...(plan.mode !== 'merge' ? { skippedSourceRows: keys.size - matchedRows - insertedRows } : {}) };
}

export const transferMergeFacts = ({ rows: _rows, nullKeyRows: _nullKeyRows, ...facts }: MergeTargetState): MergeFacts => facts;

function mergeKeyInput(keyColumns: TransferRowTable['columns'], fields: TransferRowTable['columns'], rows: number) {
  const projection = [...keyColumns.map((column, index) => (['DOUBLE', 'FLOAT'].includes(column.typeName) ? '?' : 'CAST(? AS CHAR CHARACTER SET ascii)') + ' AS k' + index),
    ...fields.map((column, index) => transferValuePlaceholder(column) + ' AS v' + index)].join(', ');
  return '(' + Array<string>(rows).fill('SELECT ' + projection).join(' UNION ALL ') + ') AS incoming';
}

/** 用可索引的键条件定位记录，附加原值核对以防排序规则将不同字节视为同一记录。 */
function mergeKeyCondition(keyColumns: TransferRowTable['columns'], target: string) {
  return keyColumns.map((column, index) => {
    const original = target + '.' + identifier(column.name), incoming = 'incoming.k' + index;
    if (['DOUBLE', 'FLOAT'].includes(column.typeName)) return original + ' = ' + incoming;
    if (column.binary) return original + ' = UNHEX(' + incoming + ')';
    const exact = transferColumnExpression(original, column.typeName, column.binary) + ' = ' + incoming;
    const text = 'CONVERT(UNHEX(' + incoming + ') USING utf8mb4)';
    if (column.typeName === 'UUID') return original + ' = CAST(' + text + ' AS UUID) AND ' + exact;
    if (/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT)$/.test(column.typeName))
      return original + ' = CAST(' + text + ' AS DECIMAL(20,0)) AND ' + exact;
    if (column.typeName === 'CHAR' || column.typeName === 'VARCHAR') {
      const [, charset, collation] = JSON.parse(column.typeSignature) as unknown[];
      const name = /^[A-Za-z0-9_]+$/;
      if (typeof charset === 'string' && typeof collation === 'string' && name.test(charset) && name.test(collation))
        return original + ' = CONVERT(' + text + ' USING ' + charset + ') COLLATE ' + collation + ' AND ' + exact;
    }
    return exact;
  }).join(' AND ');
}

function mergeUpdate(plan: MergeColumns, endpoint: MysqlDataTransferEndpoint, rows: number, update = plan.update) {
  const { target, keys } = plan;
  const keyColumns = keys.map(index => target.write.columns[index]);
  const fields = update.map(index => target.write.columns[index]);
  const setters = fields.map((column, index) => 'dest.' + identifier(column.name) + ' = incoming.v' + index);
  const written = new Set(fields.map(column => column.name));
  // 自动更新时间也可能是主键。显式保留所有未写的自动时间，防止服务器移动匹配行的主键。
  for (const column of target.table.columns.filter(column => column.onUpdate && !written.has(column.name))) {
    const field = 'dest.' + identifier(column.name);
    setters.push(field + ' = ' + field);
  }
  return 'UPDATE ' + qualified(endpoint.database, target.table.name) + ' AS dest JOIN ' + mergeKeyInput(keyColumns, fields, rows) +
    ' ON ' + mergeKeyCondition(keyColumns, 'dest') + ' SET ' + setters.join(', ');
}

export function transferMergeUpdateSql(endpoint: MysqlDataTransferEndpoint, plan: MergeColumns): string | undefined {
  return plan.update.length ? mergeUpdate(plan, endpoint, 1) : undefined;
}

function mergeKeyParameters(plan: MergeColumns, row: TransferValues) {
  return plan.keys.map(index => {
    const column = plan.target.write.columns[index];
    return ['FLOAT', 'DOUBLE'].includes(column.typeName) ? transferParameter(column, row[index]) : row[index];
  });
}

function mergeUpdateStatement(endpoint: MysqlDataTransferEndpoint, plan: MergeColumns, updates: TransferValues[], columns = plan.update) {
  return { sql: mergeUpdate(plan, endpoint, updates.length, columns),
    parameters: updates.flatMap(row => [...mergeKeyParameters(plan, row),
      ...columns.map(index => transferParameter(plan.target.write.columns[index], row[index]))]) };
}

/** 所选差异按实际变化列生成独立语句。普通按键传输仍使用预先确定的整组映射列。 */
function transferMergeUpdates(endpoint: MysqlDataTransferEndpoint, plan: MergeColumns, rows: TransferValues[], key: Buffer,
  selected?: ReadonlyMap<string, MergeSelectedUpdate>) {
  if (!rows.length) return [];
  if (!selected) return [{ ...mergeUpdateStatement(endpoint, plan, rows), records: rows.length }];
  const groups = new Map<number[], TransferValues[]>();
  for (const row of rows) {
    const columns = selected.get(transferMergeKey(key, row, plan.keys)!)?.fields;
    if (!columns?.length) throw Error('所选记录的更新字段与预览不一致');
    const group = groups.get(columns);
    if (group) group.push(row);
    else groups.set(columns, [row]);
  }
  return [...groups].map(([columns, group]) => ({ ...mergeUpdateStatement(endpoint, plan, group, columns), records: group.length }));
}

export function transferMergeDeleteStatement(endpoint: MysqlDataTransferEndpoint, plan: MergeColumns, deletions: TransferValues[]) {
  const columns = plan.keys.map(index => plan.target.write.columns[index]);
  // 独立传输连接不使用默认库。单表 DELETE 的外层列直接限定库表，不依赖多表删除的别名解析。
  const target = qualified(endpoint.database, plan.target.table.name);
  return { sql: 'DELETE FROM ' + target + ' WHERE EXISTS (SELECT 1 FROM ' + mergeKeyInput(columns, [], deletions.length) +
    ' WHERE ' + mergeKeyCondition(columns, target) + ')', parameters: deletions.flatMap(row => mergeKeyParameters(plan, row)) };
}

/** 从预览已核对的原生键拆分批次，沿用正式写入的参数及转换，同时保留原匹配证据。 */
export function transferMergeReviewBatch(endpoint: MysqlDataTransferEndpoint, plan: MergeColumns, state: MergeTargetState,
  batch: TransferValues[], key: Buffer, selected?: ReadonlyMap<string, MergeSelectedUpdate>) {
  const inserts: TransferValues[] = [], updates: TransferValues[] = [];
  for (const row of batch) {
    const id = transferMergeKey(key, row, plan.keys);
    if (!id) throw Error('来源记录的匹配键含 NULL');
    if (state.rows.has(id)) {
      if (plan.update.length) updates.push(row);
    } else if (plan.mode !== 'updateExisting') inserts.push(row);
  }
  return [...transferMergeUpdates(endpoint, plan, updates, key, selected).map(({ sql, parameters }) => ({ sql, parameters })),
    ...[...transferInsertBatches(endpoint, plan.target.write, inserts)].map(({ sql, parameters }) => ({ sql, parameters }))];
}

export function verifyTransferMergeDeleteKeys(plan: MergeColumns, state: MergeTargetState, rows: TransferValues[], key: Buffer) {
  const ids = rows.map(row => {
    const id = transferMergeKey(key, row, plan.keys);
    if (!id || !state.rows.has(id)) throw Error('待删除记录的原始匹配键已变化，请重新核对');
    return id;
  });
  if (new Set(ids).size !== rows.length) throw Error('待删除记录的匹配键有重复值');
  return ids;
}

/** 使用已核对的目标原始键删除，再将这些键从事务内的保留行证据中移除。 */
export async function deleteTransferMergeRows(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, plan: MergeColumns,
  state: MergeTargetState, deletions: TransferValues[], key: Buffer, writing: () => void) {
  const ids = verifyTransferMergeDeleteKeys(plan, state, deletions, key);
  const { sql, parameters } = transferMergeDeleteStatement(endpoint, plan, deletions);
  const { rows } = await completionQuery<ResultSetHeader>(context.managed, context, sql, parameters, writing);
  if (rows.warningStatus !== 0 || rows.affectedRows !== ids.length) throw Error('实际删除记录数与同步预览不一致');
  for (const id of ids) state.rows.delete(id);
}

/** 先按已锁定的主键拆分 UPDATE 和 INSERT。其他唯一索引冲突由服务器拒绝。 */
export async function writeTransferMergeRows(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, plan: MergeColumns,
  state: MergeTargetState, batch: readonly TransferValues[], key: Buffer, writing: () => void,
  selected?: ReadonlyMap<string, MergeSelectedUpdate>): Promise<void> {
  const inserts: TransferValues[] = [], updates: TransferValues[] = [];
  for (const row of batch) {
    const id = transferMergeKey(key, row, plan.keys);
    if (id === undefined) throw Error('来源记录的匹配键含 NULL');
    const before = state.rows.get(id);
    if (before ? plan.mode === 'insertMissing' : plan.mode === 'updateExisting') continue;
    const update = before && selected?.get(id);
    const expected = update?.before ? crossSyncExpectedUpdate(row, update.fields, update.before) : row;
    const projected = hash(key, before ? extract(expected, plan.matchedSource) : row);
    if (!before) { inserts.push(row); state.rows.set(id, { projected }); continue; }
    if (before.untouched || before.projected) throw Error('合并的匹配键与预览不一致');
    before.projected = projected;
    if (plan.update.length) updates.push(row);
  }
  for (const { sql, parameters, records } of transferMergeUpdates(endpoint, plan, updates, key, selected)) {
    const { rows } = await completionQuery<ResultSetHeader>(context.managed, context, sql, parameters, writing);
    if (rows.warningStatus !== 0 || !Number.isSafeInteger(rows.affectedRows) || rows.affectedRows < 0 || rows.affectedRows > records)
      throw Error('按主键更新返回警告或记录数异常');
  }
  if (inserts.length) {
    writing();
    await writeTransferRows(context, endpoint, plan.target.write, inserts);
  }
}

/** 验证新增行及更新字段，核对所有目标独有记录和匹配行未映射的普通字段。 */
export async function verifyTransferMergeTarget(context: TransferContext, endpoint: MysqlDataTransferEndpoint, plan: MergeColumns,
  state: MergeTargetState, budget: Budget, key: Buffer, deleted = 0, keyedFrom?: string): Promise<void> {
  const { rows, nullKeyRows } = state;
  const expected = state.before.records + state.insertedRows - deleted;
  const result = await readTransferRows(context, endpoint, plan.target.table, budget, key, { lock: 'share', keyedFrom, async accept(row) {
    const id = transferMergeKey(key, row, plan.targetKeys);
    if (id === undefined) {
      const digest = hash(key, row), count = nullKeyRows.get(digest) ?? 0;
      if (count === 0) throw Error('匹配键含 NULL 的目标原行已变化');
      if (count === 1) nullKeyRows.delete(digest);
      else nullKeyRows.set(digest, count - 1);
      return;
    }
    const entry = rows.get(id);
    if (!entry || (entry.untouched ? entry.untouched !== hash(key, row) :
        entry.projected !== hash(key, extract(row, entry.retained === undefined ? plan.projection : plan.matchedProjection)) ||
        entry.retained !== undefined && entry.retained !== hash(key, extract(row, plan.omitted))))
      throw Error('按主键合并后的目标记录与预览不一致');
    rows.delete(id);
  } });
  if (rows.size || nullKeyRows.size || result.records !== expected) throw Error('按键传输后的记录数与预览不一致');
  budget.rows -= result.records; budget.bytes -= result.bytes;
}

export const newTransferMergeBudget = (): Budget => ({ rows: limits.rows, bytes: limits.bytes });
