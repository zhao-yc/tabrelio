import { randomUUID } from 'node:crypto';
import { crossEngineCompareReportFormat, crossEngineCompareReportZh, type CrossEngineCompareReport, type CrossEngineCompareReportConnection,
  type CrossEngineCompareReportInput } from '../shared/crossEngineCompareReport';
import { dataCompareReportBytes } from '../shared/dataCompareReport';
import { crossEngineComparePageSize, crossEngineSyncByteLimit, crossEngineSyncLimit, type CrossEngineCompareFillInput,
  type CrossEngineCompareFillResult, type CrossEngineComparePage, type CrossEngineComparePageInput,
  type CrossEngineCompareRecord, type CrossEngineCompareRecordInput, type CrossEngineCompareSelectedRow, type CrossEngineCompareSelectionPageInput,
  type CrossEngineTransferCompareResult,
  type CrossEngineSyncPreviewInput, type CrossEngineSyncRow, type CrossEngineTransferCompareInput, type CrossEngineTransferCompareTable } from '../shared/postgresMysqlTransfer';
import type { CrossSyncProof, CrossSyncSelection, CrossSyncTable } from './crossEngineCompareSync';
import type { TransferValues } from './mysqlDataTransfer';

export type CompareValueFormat = 'text' | 'mysql-binary' | 'mysql-float' | 'postgres-float';
export interface PackedCompareRow { bytes: Buffer; copies: number; }
export interface CompareSideSnapshot { rows: PackedCompareRow[]; formats: CompareValueFormat[]; }
export interface PackedChangedRow { source: PackedCompareRow; target: PackedCompareRow; fieldIndexes: Uint8Array; }
type CompareTableSnapshot = { source: CompareSideSnapshot; target: CompareSideSnapshot; changed?: PackedChangedRow[]; sync?: CrossSyncProof; };
export interface CompletedCrossEngineCompare {
  tables: CrossEngineTransferCompareTable[]; details: CompareTableSnapshot[];
  sync?: { input: CrossEngineTransferCompareInput; targetKey: string };
}

const expired = '核对快照已失效，请重新核对';
const selectionTooLarge = '所选差异超过 1 MiB，请分批同步';
const previewLength = 64;
const idleTime = 300_000;
const snapshotLimit = 2;

/** 十六进制转为原字节，每格四字节长度头。快照占用的字节数受原有读流预算约束。 */
export function packCompareRow(values: TransferValues): PackedCompareRow {
  const buffer = Buffer.allocUnsafeSlow(values.reduce((total, value) => total + 4 + (value?.length ?? 0) / 2, 0));
  let offset = 0;
  for (const value of values) {
    const length = value === null ? -1 : value.length / 2;
    offset = buffer.writeInt32LE(length, offset);
    if (value !== null) offset += buffer.write(value, offset, length, 'hex');
  }
  return { bytes: buffer, copies: 1 };
}

export function countComparedRow(rows: Map<string, PackedCompareRow>, id: string, values: TransferValues) {
  const previous = rows.get(id);
  if (previous) previous.copies++;
  else rows.set(id, packCompareRow(values));
}

function packedCells(row: PackedCompareRow, width: number) {
  let offset = 0;
  return Array.from({ length: width }, () => {
    const length = row.bytes.readInt32LE(offset);
    offset += 4;
    if (length < 0) return null;
    const cell = row.bytes.subarray(offset, offset + length);
    offset += length;
    return cell;
  });
}

/** 同键时才回读来源字段的比较值，避免为全部记录重复保存规范值。 */
export function unpackCompareHex(row: PackedCompareRow, width: number): TransferValues {
  return packedCells(row, width).map(cell => cell === null ? null : cell.toString('hex'));
}

function decodeValue(value: Buffer, format: CompareValueFormat): string {
  if (format === 'mysql-binary') return '0x' + value.toString('hex');
  if (format === 'mysql-float' || format === 'postgres-float') {
    const bytes = format === 'mysql-float' ? value : Buffer.from(value.toString('ascii'), 'hex');
    const number = bytes.readDoubleBE();
    return Object.is(number, -0) ? '-0' : String(number);
  }
  return value.toString('utf8');
}

function displayRow(row: PackedCompareRow, formats: CompareValueFormat[], rowIndex: number, preview: boolean) {
  const shortened: number[] = [];
  const values = packedCells(row, formats.length).map((cell, field) => {
    if (cell === null) return null;
    const value = decodeValue(cell, formats[field]);
    if (!preview || value.length <= previewLength) return value;
    shortened.push(field);
    // 窄栏预览保留完整的 Unicode 字符。详情从同一条记录解码完整字段值。
    const prefix = value.slice(0, previewLength).replace(/[\uD800-\uDBFF]$/u, '');
    return prefix;
  });
  return { rowIndex, copies: row.copies, values, shortened };
}

function previewDifference(row: PackedCompareRow | PackedChangedRow, table: CompareTableSnapshot, side: CrossEngineSyncRow['side'], rowIndex: number) {
  if ('fieldIndexes' in row) return { ...displayRow(row.source, table.source.formats, rowIndex, true), fieldIndexes: [...row.fieldIndexes] };
  return displayRow(row, table[side === 'target' ? 'target' : 'source'].formats, rowIndex, true);
}

type CompareReportRoute = { source: CrossEngineCompareReportConnection; target: CrossEngineCompareReportConnection };
interface Snapshot extends CompletedCrossEngineCompare {
  owner: string;
  revision: number;
  reportRoute?: CompareReportRoute;
  timer: NodeJS.Timeout;
}

function differenceRows(table: CompareTableSnapshot, side: CrossEngineSyncRow['side']) {
  return side === 'changed' ? table.changed ?? [] : table[side].rows;
}

function syncScope(snapshot: Snapshot, { tableIndex, side }: Pick<CrossEngineSyncRow, 'tableIndex' | 'side'>) {
  const table = snapshot.details[tableIndex], pair = snapshot.sync?.input.tables[tableIndex];
  if (!table?.sync || !pair?.compareKey) throw Error('所选表须按键核对并能确认目标身份');
  return { table, proof: table.sync, pair, keys: pair.compareKey, rows: differenceRows(table, side) };
}

/** 批选和预览按同一规则计量。筛选更新同时计入需要复核的目标原值。 */
function syncRow(entry: PackedCompareRow | PackedChangedRow | undefined, proof: CrossSyncProof) {
  if (!entry) throw Error('所选差异记录不存在，请重新核对');
  if ('fieldIndexes' in entry) {
    const before = proof.targetFilter ? entry.target : undefined;
    return { row: entry.source, before, changedFields: entry.fieldIndexes, bytes: entry.source.bytes.length + (before?.bytes.length ?? 0) };
  }
  return { row: entry, bytes: entry.bytes.length };
}

/** 仅在当前引擎会话保留比较快照。翻页需绑定原窗口和连接修订，编辑、关闭及空闲均可释放。 */
export class CrossEngineCompareSnapshots {
  private readonly snapshots = new Map<string, Snapshot>();
  private running = false;

  async capture(owner: string, revision: number, read: () => Promise<CompletedCrossEngineCompare>,
    reportRoute?: CompareReportRoute): Promise<CrossEngineTransferCompareResult> {
    if (this.running) throw Error('已有跨库数据核对任务正在运行');
    this.running = true;
    try {
      for (const [id, snapshot] of this.snapshots) if (snapshot.owner === owner) this.release(id, owner);
      // 给本次两端读流预留内存。命中空闲上限时释放最早的其他快照。
      if (this.snapshots.size >= snapshotLimit) this.remove(this.snapshots.keys().next().value!);
      const { tables, details, sync } = await read();
      const id = randomUUID(), timer = setTimeout(() => this.remove(id), idleTime).unref();
      this.snapshots.set(id, { owner, revision, tables, details, sync, reportRoute, timer });
      return { snapshotId: id, tables };
    } finally { this.running = false; }
  }

  page(input: CrossEngineComparePageInput, owner: string, revision: number): CrossEngineComparePage {
    const { table, rows } = this.selection(input, owner, revision);
    const start = input.page * crossEngineComparePageSize;
    if (start >= rows.length && input.page !== 0) throw Error('差异记录页超出范围');
    return { groups: rows.length, records: rows.slice(start, start + crossEngineComparePageSize)
      .map((row, index) => previewDifference(row, table, input.side, start + index)) };
  }

  /** 复用核对快照，仅返回本页选中记录的字段摘要。完整原值由记录详情读取。 */
  selectionPage(input: CrossEngineCompareSelectionPageInput, owner: string, revision: number): CrossEngineCompareSelectedRow[] {
    const snapshot = this.get(input.snapshotId, owner, revision);
    const start = input.page * crossEngineComparePageSize;
    if (start >= input.rows.length) throw Error('已选差异页超出范围');
    return input.rows.slice(start, start + crossEngineComparePageSize).map(entry => {
      const { table, rows } = syncScope(snapshot, entry);
      const row = rows[entry.rowIndex];
      if (!row) throw Error('所选差异记录不存在，请重新核对');
      return { ...previewDifference(row, table, entry.side, entry.rowIndex), tableIndex: entry.tableIndex, side: entry.side };
    });
  }

  record(input: CrossEngineCompareRecordInput, owner: string, revision: number): CrossEngineCompareRecord {
    const { table, rows, formats } = this.selection(input, owner, revision);
    const row = rows[input.rowIndex];
    if (!row) throw Error('此页的差异记录不存在');
    if ('fieldIndexes' in row) {
      const { rowIndex, copies, values } = displayRow(row.source, table.source.formats, input.rowIndex, false);
      const target = displayRow(row.target, table.target.formats, input.rowIndex, false);
      return { rowIndex, copies, values, change: { targetValues: target.values, fieldIndexes: [...row.fieldIndexes] } };
    }
    const { rowIndex, copies, values } = displayRow(row, formats, input.rowIndex, false);
    return { rowIndex, copies, values };
  }

  /** 直接从原快照逐行编码完整值，达到字节上限即拒绝整份报告。 */
  report({ snapshotId, tableIndex }: CrossEngineCompareReportInput, owner: string, revision: number, maxBytes = dataCompareReportBytes) {
    const { tables, details, sync, reportRoute } = this.get(snapshotId, owner, revision);
    if (!sync || !reportRoute) throw Error(expired);
    if (tableIndex !== undefined && !tables[tableIndex]) throw Error('核对表配对已变化，请重新核对');
    const indexes = tableIndex === undefined ? tables.map((_, index) => index) : [tableIndex];
    const chunks: string[] = [];
    let bytes = 0;
    function append(chunk: string) {
      bytes += Buffer.byteLength(chunk, 'utf8');
      if (bytes > maxBytes) throw Error(crossEngineCompareReportZh.budget);
      chunks.push(chunk);
    }
    const header: Omit<CrossEngineCompareReport, 'tables'> = {
      format: crossEngineCompareReportFormat, version: 1, snapshot: 'separate',
      source: { ...reportRoute.source, database: sync.input.source.database },
      target: { ...reportRoute.target, database: sync.input.target.database },
    };
    append(JSON.stringify(header).slice(0, -1) + ',"tables":[');
    for (const [position, index] of indexes.entries()) {
      const { source, target, fields, equal, sourceOnly, targetOnly, changed, compareKey } = tables[index];
      const { filter, targetFilter } = sync.input.tables[index];
      const snapshot = details[index];
      const metadata: Omit<CrossEngineCompareReport['tables'][number], 'differences'> = {
        source, target, fields, equal, sourceOnly, targetOnly, changed, filter, targetFilter,
        keyColumns: (compareKey ?? []).map(key => fields.find(field => field.target === key)!),
      };
      append((position ? ',' : '') + JSON.stringify(metadata).slice(0, -1) + ',"differences":[');
      let separator = '';
      const write = (row: CrossEngineCompareReport['tables'][number]['differences'][number]) => {
        append(separator + JSON.stringify(row));
        separator = ',';
      };
      for (const row of snapshot.source.rows) write({ side: 'source', copies: row.copies, source: displayRow(row, snapshot.source.formats, 0, false).values });
      for (const row of snapshot.target.rows) write({ side: 'target', copies: row.copies, target: displayRow(row, snapshot.target.formats, 0, false).values });
      for (const row of snapshot.changed ?? []) write({
        side: 'changed', copies: row.source.copies, changedFields: [...row.fieldIndexes],
        source: displayRow(row.source, snapshot.source.formats, 0, false).values,
        target: displayRow(row.target, snapshot.target.formats, 0, false).values,
      });
      append(']}');
    }
    append(']}\n');
    return { json: chunks.join(''), tableCount: indexes.length };
  }

  /** 从当前表和类别跨页补选。仅返回位置，跳过放不下的行，保留原勾选。 */
  fillSelection(input: CrossEngineCompareFillInput, owner: string, revision: number): CrossEngineCompareFillResult {
    const { snapshotId, tableIndex, side, selected } = input;
    const snapshot = this.get(snapshotId, owner, revision);
    const { proof, rows } = syncScope(snapshot, input);
    const marked = new Set<number>();
    let bytes = 0;
    for (const entry of selected) {
      const scope = syncScope(snapshot, entry);
      bytes += syncRow(scope.rows[entry.rowIndex], scope.proof).bytes;
      if (bytes > crossEngineSyncByteLimit) throw Error(selectionTooLarge);
      if (entry.tableIndex === tableIndex && entry.side === side) marked.add(entry.rowIndex);
    }
    const added: CrossEngineSyncRow[] = [];
    for (let rowIndex = 0; rowIndex < rows.length && selected.length + added.length < crossEngineSyncLimit; rowIndex++) {
      if (marked.has(rowIndex)) continue;
      const size = syncRow(rows[rowIndex], proof).bytes;
      if (bytes + size > crossEngineSyncByteLimit) continue;
      bytes += size;
      added.push({ tableIndex, side, rowIndex });
    }
    return { added, remaining: rows.length - marked.size - added.length };
  }

  /** 将行位置解析为引擎保存的原值，不从界面接收字段、匹配键或写入内容。 */
  syncSelection(request: CrossEngineSyncPreviewInput, owner: string, revision: number) {
    const id = request.selection.snapshotId, snapshot = this.get(id, owner, revision), sync = snapshot.sync;
    const sameEndpoint = (key: 'source' | 'target') => sync?.input[key].connectionId === request[key].connectionId &&
      sync.input[key].database === request[key].database;
    if (!sync || !sameEndpoint('source') || !sameEndpoint('target') || ('direction' in sync.input) !== ('direction' in request)) throw Error(expired);
    const choices = new Map<number, CrossSyncTable>();
    let bytes = 0;
    for (const entry of request.selection.rows) {
      const { tableIndex, side, rowIndex } = entry;
      const { proof, pair, keys, rows } = syncScope(snapshot, entry);
      const { row, before, changedFields, bytes: size } = syncRow(rows[rowIndex], proof);
      bytes += size;
      if (bytes > crossEngineSyncByteLimit) throw Error(selectionTooLarge);
      let choice = choices.get(tableIndex);
      if (!choice) {
        choice = { ...proof, keys, changedFields: [], inserted: 0, rows: [], before: [], deletions: [] };
        choices.set(tableIndex, choice);
      }
      if (changedFields) {
        for (const index of changedFields) {
          const name = pair.fields[index].target;
          if (!choice.changedFields.includes(name)) choice.changedFields.push(name);
        }
      } else if (side === 'source') choice.inserted++;
      const values = unpackCompareHex(row, pair.fields.length).map(value => value?.toUpperCase() ?? null);
      (side === 'target' ? choice.deletions : choice.rows).push(values);
      if (before) choice.before.push(unpackCompareHex(before, pair.fields.length).map(value => value?.toUpperCase() ?? null));
    }
    const selection: CrossSyncSelection = { targetKey: sync.targetKey, tables: [...choices.values()] };
    const tables = [...choices.keys()].map(index => {
      const { source, target, fields } = sync.input.tables[index], table = choices.get(index)!;
      return { source, target, fields, mode: table.changedFields.length ? 'merge' as const : 'skip-existing' as const };
    });
    return { selection, input: { source: sync.input.source, target: sync.input.target, taskId: request.taskId, tables,
      ...('direction' in sync.input ? { direction: sync.input.direction } : {}) } };
  }

  release(id: string, owner: string) {
    if (this.snapshots.get(id)?.owner === owner) this.remove(id);
  }

  clear() {
    for (const id of this.snapshots.keys()) this.remove(id);
  }

  private selection(input: Pick<CrossEngineComparePageInput, 'snapshotId' | 'tableIndex' | 'side'>, owner: string, revision: number) {
    const snapshot = this.get(input.snapshotId, owner, revision);
    const table = snapshot.details[input.tableIndex];
    if (!table) throw Error('核对表配对已变化，请重新核对');
    const side = input.side === 'target' ? table.target : table.source;
    return { table, rows: differenceRows(table, input.side), formats: side.formats };
  }

  private get(id: string, owner: string, revision: number) {
    const snapshot = this.snapshots.get(id);
    if (!snapshot || snapshot.owner !== owner) throw Error(expired);
    if (snapshot.revision !== revision) { this.remove(id); throw Error(expired); }
    snapshot.timer.refresh();
    return snapshot;
  }

  private remove(id: string) {
    const snapshot = this.snapshots.get(id);
    if (!snapshot) return;
    clearTimeout(snapshot.timer);
    this.snapshots.delete(id);
  }
}
