import { randomUUID } from 'node:crypto';
import { crossEngineComparePageSize, type CrossEngineComparePage, type CrossEngineComparePageInput,
  type CrossEngineCompareRecord, type CrossEngineCompareRecordInput, type CrossEngineTransferCompareResult,
  type CrossEngineTransferCompareTable } from '../shared/postgresMysqlTransfer';
import type { TransferValues } from './mysqlDataTransfer';

export type CompareValueFormat = 'text' | 'mysql-binary' | 'mysql-float' | 'postgres-float';
export interface PackedCompareRow { bytes: Buffer; copies: number; }
export interface CompareSideSnapshot { rows: PackedCompareRow[]; formats: CompareValueFormat[]; }
type CompareTableSnapshot = { source: CompareSideSnapshot; target: CompareSideSnapshot };
export interface CompletedCrossEngineCompare { tables: CrossEngineTransferCompareTable[]; details: CompareTableSnapshot[]; }

const expired = '核对快照已失效，请重新核对';
const previewLength = 64;
const idleTime = 300_000;
const snapshotLimit = 2;

/** 十六进制转为原字节，每格四字节长度头。快照占用的字节数受原有读流预算约束。 */
export function countComparedRow(rows: Map<string, PackedCompareRow>, id: string, values: TransferValues) {
  const previous = rows.get(id);
  if (previous) { previous.copies++; return; }
  const buffer = Buffer.allocUnsafeSlow(values.reduce((total, value) => total + 4 + (value?.length ?? 0) / 2, 0));
  let offset = 0;
  for (const value of values) {
    const length = value === null ? -1 : value.length / 2;
    offset = buffer.writeInt32LE(length, offset);
    if (value !== null) offset += buffer.write(value, offset, length, 'hex');
  }
  rows.set(id, { bytes: buffer, copies: 1 });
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

function record({ rows, formats }: CompareSideSnapshot, rowIndex: number, preview: boolean) {
  const row = rows[rowIndex];
  if (!row) throw Error('此页的差异记录不存在');
  let offset = 0;
  const shortened: number[] = [];
  const values = formats.map((format, field) => {
    const length = row.bytes.readInt32LE(offset);
    offset += 4;
    if (length < 0) return null;
    const value = decodeValue(row.bytes.subarray(offset, offset + length), format);
    offset += length;
    if (!preview || value.length <= previewLength) return value;
    shortened.push(field);
    // 窄栏预览保留完整的 Unicode 字符。详情从同一条记录解码完整字段值。
    const prefix = value.slice(0, previewLength).replace(/[\uD800-\uDBFF]$/u, '');
    return prefix;
  });
  return { rowIndex, copies: row.copies, values, shortened };
}

interface Snapshot {
  owner: string;
  revision: number;
  details: CompareTableSnapshot[];
  timer: NodeJS.Timeout;
}

/** 仅在当前引擎会话保留比较快照。翻页需绑定原窗口和连接修订，编辑、关闭及空闲均可释放。 */
export class CrossEngineCompareSnapshots {
  private readonly snapshots = new Map<string, Snapshot>();
  private running = false;

  async capture(owner: string, revision: number, read: () => Promise<CompletedCrossEngineCompare>): Promise<CrossEngineTransferCompareResult> {
    if (this.running) throw Error('已有跨库数据核对任务正在运行');
    this.running = true;
    try {
      for (const [id, snapshot] of this.snapshots) if (snapshot.owner === owner) this.release(id, owner);
      // 给本次两端读流预留内存。命中空闲上限时释放最早的其他快照。
      if (this.snapshots.size >= snapshotLimit) this.remove(this.snapshots.keys().next().value!);
      const { tables, details } = await read();
      if (tables.every(table => !table.sourceOnly && !table.targetOnly)) return { tables };
      const id = randomUUID(), timer = setTimeout(() => this.remove(id), idleTime).unref();
      this.snapshots.set(id, { owner, revision, details, timer });
      return { snapshotId: id, tables };
    } finally { this.running = false; }
  }

  page(input: CrossEngineComparePageInput, owner: string, revision: number): CrossEngineComparePage {
    const side = this.side(input, owner, revision);
    const start = input.page * crossEngineComparePageSize;
    if (start >= side.rows.length && input.page !== 0) throw Error('差异记录页超出范围');
    return { groups: side.rows.length, records: side.rows.slice(start, start + crossEngineComparePageSize)
      .map((_, index) => record(side, start + index, true)) };
  }

  record(input: CrossEngineCompareRecordInput, owner: string, revision: number): CrossEngineCompareRecord {
    const { rowIndex, copies, values } = record(this.side(input, owner, revision), input.rowIndex, false);
    return { rowIndex, copies, values };
  }

  release(id: string, owner: string) {
    if (this.snapshots.get(id)?.owner === owner) this.remove(id);
  }

  clear() {
    for (const id of this.snapshots.keys()) this.remove(id);
  }

  private side(input: Pick<CrossEngineComparePageInput, 'snapshotId' | 'tableIndex' | 'side'>, owner: string, revision: number) {
    const snapshot = this.snapshots.get(input.snapshotId);
    if (!snapshot || snapshot.owner !== owner) throw Error(expired);
    if (snapshot.revision !== revision) { this.remove(input.snapshotId); throw Error(expired); }
    const side = snapshot.details[input.tableIndex]?.[input.side];
    if (!side) throw Error('核对表配对已变化，请重新核对');
    snapshot.timer.refresh();
    return side;
  }

  private remove(id: string) {
    const snapshot = this.snapshots.get(id);
    if (!snapshot) return;
    clearTimeout(snapshot.timer);
    this.snapshots.delete(id);
  }
}
