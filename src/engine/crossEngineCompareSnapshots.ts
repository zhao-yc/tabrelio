import { createHash, randomUUID } from 'node:crypto';
import { crossEngineCompareReportFormat, crossEngineCompareReportZh, type CrossEngineCompareReport, type CrossEngineCompareReportConnection,
  type CrossEngineCompareReportInput } from '../shared/crossEngineCompareReport';
import { dataCompareReportBytes } from '../shared/dataCompareReport';
import { createDataCompareKeyMatcher } from '../shared/dataCompareValues';
import { crossEngineBatchSides, crossEngineBatchWritableFields, crossEngineComparePageSize, crossEngineSyncByteLimit, crossEngineSyncLimit,
  type CrossEngineCompareBatchSelectionInput, type CrossEngineCompareBatchSelectionResult, type CrossEngineCompareFillInput,
  type CrossEngineCompareFillResult, type CrossEngineComparePage, type CrossEngineComparePageInput, type CrossEngineCompareSearch,
  type CrossEngineCompareRecord, type CrossEngineCompareRecordInput, type CrossEngineCompareSelectedRow, type CrossEngineCompareSelectionPageInput,
  type CrossEngineComparePreviousSelection, type CrossEngineTransferCompareResult,
  type CrossEngineSyncPreviewInput, type CrossEngineSyncRow, type CrossEngineTransferCompareInput, type CrossEngineTransferCompareTable } from '../shared/postgresMysqlTransfer';
import type { CrossSyncProof, CrossSyncSelection, CrossSyncTable } from './crossEngineCompareSync';
import type { TransferValues } from './mysqlDataTransfer';

export type CompareValueFormat = 'text' | 'mysql-enum-label' | 'mysql-binary' | 'mysql-float' | 'postgres-float' |
  { enumLabels: readonly string[] };
export interface PackedCompareRow { bytes: Buffer; copies: number; }
export interface CompareSideSnapshot { rows: PackedCompareRow[]; formats: CompareValueFormat[]; }
export interface PackedChangedRow { source: PackedCompareRow; target: PackedCompareRow; fieldIndexes: Uint8Array; }
type CompareTableSnapshot = { source: CompareSideSnapshot; target: CompareSideSnapshot; changed?: PackedChangedRow[]; sync?: CrossSyncProof; };
export interface CompletedCrossEngineCompare {
  tables: CrossEngineTransferCompareTable[]; details: CompareTableSnapshot[];
  input?: CrossEngineTransferCompareInput;
  syncKey?: string;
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
  if (format === 'mysql-enum-label') return value.subarray(1).toString('utf8');
  if (typeof format === 'object') {
    const ordinal = value.toString('ascii');
    return format.enumLabels[Number(ordinal) - 1] ?? '无效枚举值（序号 ' + ordinal + '）';
  }
  if (format === 'mysql-binary') return '0x' + value.toString('hex');
  if (format === 'mysql-float' || format === 'postgres-float') {
    const bytes = format === 'mysql-float' ? value : Buffer.from(value.toString('ascii'), 'hex');
    const number = bytes.readDoubleBE();
    return Object.is(number, -0) ? '-0' : String(number);
  }
  return value.toString('utf8');
}

/** 直接跳过未选字段，只解码可参与匹配的完整值，SQL NULL 不作为文本参与搜索。 */
function matchesFieldValue({ bytes }: PackedCompareRow, formats: CompareValueFormat[], query: string, fieldIndex?: number) {
  let offset = 0;
  for (let field = 0, end = fieldIndex === undefined ? formats.length : fieldIndex + 1; field < end; field++) {
    const length = bytes.readInt32LE(offset);
    if (length >= 0 && (fieldIndex === undefined || fieldIndex === field) &&
        decodeValue(bytes.subarray(offset + 4, offset + 4 + length), formats[field]).toLowerCase().includes(query)) return true;
    offset += 4 + Math.max(0, length);
  }
  return false;
}

function matchingKey(summary: CrossEngineTransferCompareTable, formats: CompareValueFormat[], query: string) {
  if (!summary.compareKey?.length) throw Error('按键搜索须先设置核对匹配键');
  const fields = summary.compareKey.map((name, position) => ({ field: summary.fields.findIndex(column => column.target === name), position }))
    .sort((left, right) => left.field - right.field);
  if (fields.some(({ field }) => field < 0 || field >= formats.length)) throw Error('核对匹配键已变化，请重新核对');
  const matches = createDataCompareKeyMatcher(query, (value: string) => value);
  const values = new Array<string>(fields.length);
  return ({ bytes }: PackedCompareRow) => {
    let offset = 0, column = 0;
    for (const { field, position } of fields) {
      for (; column < field; column++) offset += 4 + Math.max(0, bytes.readInt32LE(offset));
      const length = bytes.readInt32LE(offset);
      values[position] = length < 0 ? 'NULL' : decodeValue(bytes.subarray(offset + 4, offset + 4 + length), formats[field]);
    }
    return matches(values);
  };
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
type SelectionScope = Pick<CrossEngineCompareFillInput, 'tableIndex' | 'side'> & CrossEngineCompareSearch & {
  changedFieldSearch?: string; onlyUpdateFields?: number[];
};
const scopeId = ({ tableIndex, side }: SelectionScope) => `${tableIndex}/${side}`;
interface Snapshot extends CompletedCrossEngineCompare {
  owner: string;
  revision: number;
  reportRoute?: CompareReportRoute;
  timer: NodeJS.Timeout;
  filterMatches?: { tableIndex: number; side: CrossEngineSyncRow['side']; key: string; indexes: number[] };
}

function differenceRows(table: CompareTableSnapshot, side: CrossEngineSyncRow['side']) {
  return side === 'changed' ? table.changed ?? [] : table[side].rows;
}

type SelectionGroup = Pick<CrossEngineSyncRow, 'tableIndex' | 'side'> & {
  tableIdentity: string;
  positions: Map<string, { position: number; updateFields?: number[] } | null>;
};

function selectionScope(snapshot: CompletedCrossEngineCompare) {
  const input = snapshot.syncKey ? snapshot.input : undefined;
  if (input) return JSON.stringify([input.source, input.target, 'direction' in input, input.tables]);
}

function selectionTableIdentity(table: CompareTableSnapshot | undefined) {
  const proof = table?.sync;
  if (proof) return JSON.stringify([proof.sourceStamp, proof.stamp, proof.mysqlId]);
}

/** 用完整原值区分差异。更新必须核对源值、目标旧值和变化列，行号只用于查阅。 */
function differenceFingerprint(row: PackedCompareRow | PackedChangedRow) {
  const digest = (packed: PackedCompareRow) => createHash('sha256').update(packed.copies + ':').update(packed.bytes).digest('base64url');
  return 'fieldIndexes' in row ? `${digest(row.source)}.${digest(row.target)}.${row.fieldIndexes.join(',')}` : digest(row);
}

/** 释放原快照之前只取已选项的摘要，保持原有快照内存上限。 */
function selectionEvidence(previous: Snapshot | undefined, selected: readonly CrossEngineSyncRow[]) {
  const scope = previous && selectionScope(previous);
  if (!previous || !scope) return;
  const groups = new Map<string, SelectionGroup>();
  for (const [position, entry] of selected.entries()) {
    const { tableIndex, side, rowIndex } = entry;
    const table = previous.details[tableIndex], tableIdentity = selectionTableIdentity(table);
    const row = table && tableIdentity && differenceRows(table, side)[rowIndex];
    if (!row || !tableIdentity) continue;
    const id = scopeId(entry);
    let group = groups.get(id);
    if (!group) { group = { tableIndex, side, tableIdentity, positions: new Map() }; groups.set(id, group); }
    const fingerprint = differenceFingerprint(row);
    group.positions.set(fingerprint, group.positions.has(fingerprint) ? null : { position, updateFields: entry.updateFields });
  }
  return { scope, groups };
}

function restoreSelection(fresh: CompletedCrossEngineCompare, evidence: ReturnType<typeof selectionEvidence>): CrossEngineSyncRow[] {
  if (!evidence || selectionScope(fresh) !== evidence.scope) return [];
  const matched = new Map<number, CrossEngineSyncRow | null>();
  for (const { tableIndex, side, tableIdentity, positions } of evidence.groups.values()) {
    const table = fresh.details[tableIndex];
    if (selectionTableIdentity(table) !== tableIdentity) continue;
    for (const [rowIndex, row] of differenceRows(table, side).entries()) {
      const choice = positions.get(differenceFingerprint(row));
      if (choice) matched.set(choice.position, matched.has(choice.position) ? null : { tableIndex, side, rowIndex,
        ...(choice.updateFields ? { updateFields: choice.updateFields } : {}) });
    }
  }
  return [...matched].sort(([a], [b]) => a - b).flatMap(([, entry]) => entry ? [entry] : []);
}

function syncScope(snapshot: Snapshot, { tableIndex, side }: Pick<CrossEngineSyncRow, 'tableIndex' | 'side'>) {
  const table = snapshot.details[tableIndex], pair = snapshot.syncKey ? snapshot.input?.tables[tableIndex] : undefined;
  if (!table?.sync || !pair?.compareKey) throw Error('所选表须按键核对并能确认目标身份');
  return { table, proof: table.sync, pair, keys: pair.compareKey, rows: differenceRows(table, side) };
}

function syncableDifference(entry: PackedCompareRow | PackedChangedRow, proof: CrossSyncProof) {
  const writable = proof.comparison?.writable;
  return !writable || !('fieldIndexes' in entry) || entry.fieldIndexes.some(index => writable.includes(index));
}

/** 只写入选定字段中实际变化的可写字段。全部可写差异均命中时沿用默认的行选择和预算。 */
function selectUpdateFields(entry: CrossEngineSyncRow, row: PackedCompareRow | PackedChangedRow, proof: CrossSyncProof, fields?: number[]) {
  if (!fields || !('fieldIndexes' in row)) return entry;
  const writable = proof.comparison?.writable;
  const changed = [...row.fieldIndexes].filter(index => !writable || writable.includes(index));
  const included = changed.filter(index => fields.includes(index));
  if (!included.length) throw Error('此记录没有选定字段的可写差异');
  const next = included.length < changed.length ? included : undefined;
  const selected = entry.updateFields;
  if (next ? next.length === selected?.length && next.every((index, position) => index === selected[position]) : !selected) return entry;
  return { ...entry, updateFields: next };
}

/** 批选和预览按同一规则计量。筛选更新同时计入需要复核的目标原值。 */
function syncRow(entry: PackedCompareRow | PackedChangedRow | undefined, proof: CrossSyncProof, keepTarget = false) {
  if (!entry) throw Error('所选差异记录不存在，请重新核对');
  if (!syncableDifference(entry, proof)) throw Error('这条记录只有目标生成列存在差异，生成值由目标库计算');
  const comparison = proof.comparison;
  const size = (row: PackedCompareRow) => {
    if (!comparison) return row.bytes.length;
    const cells = packedCells(row, comparison.fields.length);
    return comparison.writable.reduce((total, index) => total + 4 + (cells[index]?.length ?? 0), 0);
  };
  if ('fieldIndexes' in entry) {
    const before = proof.targetFilter || keepTarget ? entry.target : undefined;
    return { row: entry.source, change: entry, bytes: size(entry.source) + (before ? size(before) : 0) };
  }
  return { row: entry, bytes: size(entry) };
}

/** 仅在当前引擎会话保留比较快照。翻页需绑定原窗口和连接修订，编辑、关闭及空闲均可释放。 */
export class CrossEngineCompareSnapshots {
  private readonly snapshots = new Map<string, Snapshot>();
  private running = false;

  async capture(owner: string, revision: number, read: () => Promise<CompletedCrossEngineCompare>,
    reportRoute?: CompareReportRoute, previousSelection?: CrossEngineComparePreviousSelection): Promise<CrossEngineTransferCompareResult> {
    if (this.running) throw Error('已有跨库数据核对任务正在运行');
    this.running = true;
    try {
      const evidence = previousSelection && this.previousEvidence(previousSelection, owner, revision);
      for (const [id, snapshot] of this.snapshots) if (snapshot.owner === owner) this.release(id, owner);
      // 给本次两端读流预留内存。命中空闲上限时释放最早的其他快照。
      if (this.snapshots.size >= snapshotLimit) this.remove(this.snapshots.keys().next().value!);
      const fresh = await read();
      const restored = previousSelection ? { restoredSelection: restoreSelection(fresh, evidence) } : {};
      const id = randomUUID(), timer = setTimeout(() => this.remove(id), idleTime).unref();
      this.snapshots.set(id, { ...fresh, owner, revision, reportRoute, timer });
      return { snapshotId: id, tables: fresh.tables, ...restored };
    } finally { this.running = false; }
  }

  page(input: CrossEngineComparePageInput, owner: string, revision: number): CrossEngineComparePage {
    const { snapshot, table, rows } = this.selection(input, owner, revision);
    const indexes = this.matchingIndexes(snapshot, input, rows, table);
    const groups = indexes?.length ?? rows.length;
    const start = input.page * crossEngineComparePageSize;
    if (start >= groups && input.page !== 0) throw Error('差异记录页超出范围');
    const records = Array.from({ length: Math.min(crossEngineComparePageSize, groups - start) }, (_, index) => {
      const rowIndex = indexes?.[start + index] ?? start + index;
      return previewDifference(rows[rowIndex], table, input.side, rowIndex);
    });
    return { groups, records };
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
  report({ snapshotId, tableIndex, scope }: CrossEngineCompareReportInput, owner: string, revision: number, maxBytes = dataCompareReportBytes) {
    const captured = this.get(snapshotId, owner, revision);
    const { tables, details, input, reportRoute } = captured;
    if (!input || !reportRoute) throw Error(expired);
    if (tableIndex !== undefined && !tables[tableIndex]) throw Error('核对表配对已变化，请重新核对');
    const selectedByTable = new Map<number, CrossEngineSyncRow[]>();
    let filtered: { side: CrossEngineSyncRow['side']; rows: ReturnType<typeof differenceRows>; matches?: number[] } | undefined;
    let reportScope: CrossEngineCompareReport['scope'];
    if (scope?.mode === 'filtered') {
      if (tableIndex === undefined) throw Error('请选择要导出的差异表');
      const { side } = scope, table = details[tableIndex];
      const rows = differenceRows(table, side);
      const matches = this.matchingIndexes(captured, { tableIndex, ...scope }, rows, table);
      filtered = { side, rows, matches };
      reportScope = { ...scope, groups: matches?.length ?? rows.length };
    } else if (scope?.mode === 'selected') {
      for (const entry of scope.rows) {
        const { rows } = syncScope(captured, entry);
        if (!rows[entry.rowIndex]) throw Error('所选差异记录不存在，请重新核对');
        const group = selectedByTable.get(entry.tableIndex);
        if (group) group.push(entry);
        else selectedByTable.set(entry.tableIndex, [entry]);
      }
      reportScope = { mode: 'selected', groups: scope.rows.length };
    }
    const indexes = tableIndex === undefined ? tables.flatMap((_, index) =>
      scope?.mode !== 'selected' || selectedByTable.has(index) ? [index] : []) : [tableIndex];
    const chunks: string[] = [];
    let bytes = 0;
    function append(chunk: string) {
      bytes += Buffer.byteLength(chunk, 'utf8');
      if (bytes > maxBytes) throw Error(crossEngineCompareReportZh.budget);
      chunks.push(chunk);
    }
    const header: Omit<CrossEngineCompareReport, 'tables'> = {
      format: crossEngineCompareReportFormat, version: 1, snapshot: 'separate',
      source: { ...reportRoute.source, database: input.source.database },
      target: { ...reportRoute.target, database: input.target.database },
      ...(reportScope ? { scope: reportScope } : {}),
    };
    append(JSON.stringify(header).slice(0, -1) + ',"tables":[');
    for (const [position, index] of indexes.entries()) {
      const { source, target, fields, equal, sourceOnly, targetOnly, changed, compareKey } = tables[index];
      const { filter, targetFilter } = input.tables[index];
      const snapshot = details[index];
      const metadata: Omit<CrossEngineCompareReport['tables'][number], 'differences'> = {
        source, target, fields, equal, sourceOnly, targetOnly, changed, filter, targetFilter,
        keyColumns: (compareKey ?? []).map(key => fields.find(field => field.target === key)!),
      };
      append((position ? ',' : '') + JSON.stringify(metadata).slice(0, -1) + ',"differences":[');
      let separator = '';
      const write = (side: CrossEngineSyncRow['side'], row: PackedCompareRow | PackedChangedRow, updateFields?: number[]) => {
        const difference: CrossEngineCompareReport['tables'][number]['differences'][number] = 'fieldIndexes' in row ? {
          side: 'changed', copies: row.source.copies, changedFields: [...row.fieldIndexes], ...(updateFields ? { updateFields } : {}),
          source: displayRow(row.source, snapshot.source.formats, 0, false).values,
          target: displayRow(row.target, snapshot.target.formats, 0, false).values,
        } : side === 'target' ? { side, copies: row.copies, target: displayRow(row, snapshot.target.formats, 0, false).values } :
          { side: 'source', copies: row.copies, source: displayRow(row, snapshot.source.formats, 0, false).values };
        append(separator + JSON.stringify(difference));
        separator = ',';
      };
      if (filtered) {
        const { side, rows, matches } = filtered;
        if (matches) for (const rowIndex of matches) write(side, rows[rowIndex]);
        else for (const row of rows) write(side, row);
      } else if (scope?.mode === 'selected') {
        for (const entry of selectedByTable.get(index)!) write(entry.side, differenceRows(snapshot, entry.side)[entry.rowIndex], entry.updateFields);
      } else {
        for (const side of ['source', 'target', 'changed'] as const)
          for (const row of differenceRows(snapshot, side)) write(side, row);
      }
      append(']}');
    }
    append(']}\n');
    return { json: chunks.join(''), tableCount: indexes.length };
  }

  /** 跨页补选当前表和类别的匹配项，仍按原始序号计量并保留范围外的勾选。 */
  fillSelection(input: CrossEngineCompareFillInput, owner: string, revision: number): CrossEngineCompareFillResult {
    const snapshot = this.get(input.snapshotId, owner, revision);
    let scope: SelectionScope = input;
    if (input.onlyChangedField) {
      const { tableIndex, changedFieldIndex: field } = input;
      const { proof } = syncScope(snapshot, input);
      if (field === undefined || snapshot.tables[tableIndex].readOnlyFields?.includes(field) ||
        proof.comparison && !proof.comparison.writable.includes(field)) throw Error('所筛选的字段不可写入，请重新选择');
      scope = { ...input, onlyUpdateFields: [field] };
    }
    const { added, remaining, updated } = this.adjustSelection(snapshot, [scope], input.selected, 'add');
    return { added, remaining, ...(updated ? { updated } : {}) };
  }

  /** 先按核对表对顺序，再按原有差异行顺序处理。各表共享原有的行数和原值预算。 */
  batchSelection(input: CrossEngineCompareBatchSelectionInput, owner: string, revision: number): CrossEngineCompareBatchSelectionResult {
    const snapshot = this.get(input.snapshotId, owner, revision);
    const sides = crossEngineBatchSides(input.category);
    const scopes: SelectionScope[] = [...input.tableIndexes].sort((left, right) => left - right).flatMap(tableIndex =>
      sides.map(side => ({
        tableIndex, side, keySearch: input.keySearch, valueSearch: input.valueSearch, changedFieldSearch: input.changedFieldSearch,
      })));
    const names = input.updateFieldNames && new Set(input.updateFieldNames);
    const matches = names ? scopes.flatMap(scope => {
      const { proof } = syncScope(snapshot, scope);
      const writable = proof.comparison?.writable;
      const onlyUpdateFields = crossEngineBatchWritableFields(snapshot.tables[scope.tableIndex]).flatMap(({ target, index }) =>
        names.has(target) && (!writable || writable.includes(index)) ? [index] : []);
      return onlyUpdateFields.length ? [{ ...scope, onlyUpdateFields }] : [];
    }) : scopes;
    return this.adjustSelection(snapshot, matches, input.selected, input.mode);
  }

  /** 先按各表的字段范围调整已选匹配项，再计入原值预算并补选。超预算时不返回部分改动。 */
  private adjustSelection(snapshot: Snapshot, scopes: readonly SelectionScope[], selected: readonly CrossEngineSyncRow[],
    mode: CrossEngineCompareBatchSelectionInput['mode']): CrossEngineCompareBatchSelectionResult {
    const markedByScope = new Map<string, Map<number, CrossEngineSyncRow>>();
    for (const entry of selected) {
      const id = scopeId(entry), marked = markedByScope.get(id) ?? new Map<number, CrossEngineSyncRow>();
      marked.set(entry.rowIndex, entry);
      markedByScope.set(id, marked);
    }
    const updated: CrossEngineSyncRow[] = [];
    const groups = scopes.map(scope => {
      const { proof, table, rows } = syncScope(snapshot, scope);
      let indexes = this.matchingIndexes(snapshot, scope, rows, table);
      if (proof.comparison && scope.side === 'changed') indexes = indexes ? indexes.filter(index => syncableDifference(rows[index], proof)) :
        rows.flatMap((row, index) => syncableDifference(row, proof) ? [index] : []);
      const marked = markedByScope.get(scopeId(scope));
      const selectedMatches = marked ? indexes ? indexes.filter(index => marked.has(index)) : [...marked.keys()] : [];
      if (mode === 'add' && scope.onlyUpdateFields && marked) for (const rowIndex of selectedMatches) {
        const entry = marked.get(rowIndex)!;
        const next = selectUpdateFields(entry, rows[rowIndex], proof, scope.onlyUpdateFields);
        if (next !== entry) {
          marked.set(rowIndex, next);
          updated.push(next);
        }
      }
      return { scope, proof, rows, indexes, marked, selectedMatches };
    });
    let bytes = 0;
    for (const marked of markedByScope.values()) for (const entry of marked.values()) {
      const { proof, rows } = syncScope(snapshot, entry);
      bytes += syncRow(rows[entry.rowIndex], proof, !!entry.updateFields).bytes;
      if (mode === 'add' && bytes > crossEngineSyncByteLimit) throw Error(selectionTooLarge);
    }
    const added: CrossEngineSyncRow[] = [], removed: CrossEngineSyncRow[] = [];
    let matched = 0, alreadySelected = 0;
    for (const { scope: { tableIndex, side, onlyUpdateFields }, proof, rows, indexes, marked, selectedMatches } of groups) {
      const count = indexes?.length ?? rows.length;
      matched += count;
      alreadySelected += selectedMatches.length;
      if (mode === 'remove') {
        for (const rowIndex of selectedMatches) removed.push({ tableIndex, side, rowIndex });
        continue;
      }
      for (let index = 0; index < count && selected.length + added.length < crossEngineSyncLimit; index++) {
        const rowIndex = indexes?.[index] ?? index;
        if (marked?.has(rowIndex)) continue;
        const row = rows[rowIndex], entry: CrossEngineSyncRow = { tableIndex, side, rowIndex };
        const next = selectUpdateFields(entry, row, proof, onlyUpdateFields);
        const size = syncRow(row, proof, !!next.updateFields).bytes;
        if (bytes + size > crossEngineSyncByteLimit) continue;
        bytes += size;
        added.push(next);
      }
    }
    return { added, removed, matched, remaining: matched - alreadySelected - added.length + removed.length,
      ...(updated.length ? { updated } : {}) };
  }

  /** 仅接收快照中的行号和字段位置，匹配键及写入值始终从已保存的原值读取。 */
  syncSelection(request: CrossEngineSyncPreviewInput, owner: string, revision: number) {
    const snapshot = this.get(request.selection.snapshotId, owner, revision);
    const { input, syncKey } = snapshot;
    if (!input || !syncKey) throw Error(expired);
    const sameEndpoint = (key: 'source' | 'target') => input[key].connectionId === request[key].connectionId && input[key].database === request[key].database;
    if (!sameEndpoint('source') || !sameEndpoint('target') || ('direction' in input) !== ('direction' in request)) throw Error(expired);
    const choices = new Map<number, CrossSyncTable>();
    let bytes = 0;
    for (const entry of request.selection.rows) {
      const { tableIndex, side, rowIndex } = entry;
      const { proof, pair, keys, rows } = syncScope(snapshot, entry);
      const { row, change, bytes: size } = syncRow(rows[rowIndex], proof, !!entry.updateFields);
      bytes += size;
      if (bytes > crossEngineSyncByteLimit) throw Error(selectionTooLarge);
      let choice = choices.get(tableIndex);
      if (!choice) {
        choice = { ...proof, keys, updates: [], inserted: 0, rows: [], before: [], deletions: [] };
        choices.set(tableIndex, choice);
      }
      const writable = proof.comparison?.writable;
      const mapped = writable ? writable.map(index => pair.fields[index]) : pair.fields;
      const project = (packed: PackedCompareRow) => {
        const values = unpackCompareHex(packed, pair.fields.length);
        return (writable ? writable.map(index => values[index]) : values).map(value => value?.toUpperCase() ?? null);
      };
      const values = project(row);
      (side === 'target' ? choice.deletions : choice.rows).push(values);
      if (change) {
        // 按同一组变化列合并语句。复用快照中的目标键原值，避免目标排序规则扩大更新范围。
        const changed = [...change.fieldIndexes].filter(index => !writable || writable.includes(index));
        const requested = entry.updateFields;
        if (requested?.some(index => !changed.includes(index))) throw Error('所选更新字段不在该记录的可写差异中，请重新核对');
        const included = requested ? changed.filter(index => requested.includes(index)) : changed;
        const fields = writable ? included.map(index => writable.indexOf(index)) : included;
        let group = choice.updates.find(update => update.fields.length === fields.length && update.fields.every((field, index) => field === fields[index]));
        if (!group) { group = { fields, records: [] }; choice.updates.push(group); }
        const original = project(change.target);
        const preserved = included.length < changed.length ? { position: choice.rows.length - 1, values: original } : undefined;
        group.records.push({ source: values, targetKey: keys.map(name => original[mapped.findIndex(field => field.target === name)]),
          ...(preserved ? { preserved } : {}) });
        if (proof.targetFilter) choice.before.push(original);
      } else if (side === 'source') choice.inserted++;
    }
    const selection: CrossSyncSelection = { targetKey: syncKey, tables: [...choices.values()] };
    const tables = [...choices.keys()].map(index => {
      const { source, target, fields } = input.tables[index], table = choices.get(index)!;
      return { source, target, fields: table.comparison?.writable.map(index => fields[index]) ?? fields,
        mode: table.updates.length ? 'merge' as const : 'skip-existing' as const };
    });
    return { selection, input: { source: input.source, target: input.target, taskId: request.taskId, tables,
      ...('direction' in input ? { direction: input.direction } : {}) } };
  }

  release(id: string, owner: string) {
    if (this.snapshots.get(id)?.owner === owner) this.remove(id);
  }

  clear() {
    for (const id of this.snapshots.keys()) this.remove(id);
  }

  private previousEvidence(input: CrossEngineComparePreviousSelection, owner: string, revision: number) {
    const previous = this.snapshots.get(input.snapshotId);
    if (previous?.owner === owner && previous.revision === revision) return selectionEvidence(previous, input.rows);
  }

  private selection(input: Pick<CrossEngineComparePageInput, 'snapshotId' | 'tableIndex' | 'side'>, owner: string, revision: number) {
    const snapshot = this.get(input.snapshotId, owner, revision);
    const table = snapshot.details[input.tableIndex];
    if (!table) throw Error('核对表配对已变化，请重新核对');
    const side = input.side === 'target' ? table.target : table.source;
    return { snapshot, table, rows: differenceRows(table, input.side), formats: side.formats };
  }

  /** 组合键、值和实际变化字段并保留原差异序号。每份快照只缓存最近一次筛选。 */
  private matchingIndexes(snapshot: Snapshot, { tableIndex, side, keySearch, valueSearch, changedFieldIndex, changedFieldSearch, onlyUpdateFields }: SelectionScope,
    rows: readonly (PackedCompareRow | PackedChangedRow)[], table: CompareTableSnapshot) {
    const keyQuery = keySearch?.trim().toLowerCase(), valueQuery = valueSearch?.query.trim().toLowerCase();
    const fieldQuery = changedFieldSearch?.trim().toLowerCase();
    const byChangedField = !!onlyUpdateFields || changedFieldIndex !== undefined || !!fieldQuery;
    if (!keyQuery && !valueQuery && !byChangedField) return;
    if (byChangedField && side !== 'changed') throw Error('按变化字段筛选须选择同键值不同');
    const { fieldIndex, endpoint } = valueSearch ?? {};
    const key = JSON.stringify([keyQuery, valueQuery, fieldIndex, endpoint, changedFieldIndex, fieldQuery, onlyUpdateFields]);
    const cached = snapshot.filterMatches;
    if (cached?.tableIndex === tableIndex && cached.side === side && cached.key === key) return cached.indexes;
    const summary = snapshot.tables[tableIndex], formats = table[side === 'target' ? 'target' : 'source'].formats;
    if (fieldIndex !== undefined && !summary.fields[fieldIndex]) throw Error('搜索字段已变化，请重新核对');
    if (changedFieldIndex !== undefined && !summary.fields[changedFieldIndex]) throw Error('所筛选的变化字段不存在，请重新核对');
    const restrictedFields = onlyUpdateFields ?? (changedFieldIndex === undefined ? undefined : [changedFieldIndex]);
    const wantedChanges = restrictedFields ? new Set(restrictedFields) : fieldQuery
      ? new Set(summary.fields.flatMap(({ target }, index) => target.toLowerCase().includes(fieldQuery) ? [index] : [])) : undefined;
    const matchesKey = keyQuery ? matchingKey(summary, formats, keyQuery) : undefined;
    const searchSource = side !== 'target' && endpoint !== 'target';
    const searchTarget = side !== 'source' && endpoint !== 'source';
    const indexes: number[] = [];
    for (const [rowIndex, row] of rows.entries()) {
      if (wantedChanges && !('fieldIndexes' in row && row.fieldIndexes.some(index => wantedChanges.has(index)))) continue;
      const source = 'fieldIndexes' in row ? row.source : row;
      if (matchesKey && !matchesKey(source)) continue;
      if (valueQuery && !(searchSource && matchesFieldValue(source, table.source.formats, valueQuery, fieldIndex) ||
          searchTarget && matchesFieldValue('fieldIndexes' in row ? row.target : row, table.target.formats, valueQuery, fieldIndex))) continue;
      indexes.push(rowIndex);
    }
    snapshot.filterMatches = { tableIndex, side, key, indexes };
    return indexes;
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
