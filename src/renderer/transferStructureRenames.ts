import type { DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { foldSqliteCompletionName as fold } from '../shared/sqliteCompletion';
import type { RenameLink } from './compareStructureRenames';
import type { RenamePair } from './structureBatchRenames';
import { comparisonTableName } from './structureDataCompare';
import { prepareTransferColumns, readTransferDirectories, transferFieldIssue, type TransferColumnTable, type TransferDirectory } from './transferBatchColumns';

type Batch = DataCompareBatchConfiguration;
export type TransferStructureRow = TransferColumnTable & { sourceColumns?: string[]; targetColumns?: string[] };
export type TransferRenameUpdate = {
  table: RenamePair; original: TransferStructureRow; fields: (RenamePair & { key: boolean })[]; filters: RenamePair[];
  rename(name: string): string;
};
export type TransferRenames = ReadonlyMap<string, TransferRenameUpdate>;

/** 只认本次选择的表对和显式一对一映射。SQLite 同一个来源可重复写到不同目标，不能据此猜测哪个目标应改名。 */
export function transferRenameSession(batch: Batch, rows: readonly TransferStructureRow[]) {
  const tableName = (name: string) => comparisonTableName(batch.family, name);
  const fieldName = batch.family === 'sqlite' ? fold : (name: string) => name;
  // 未勾选的行仍可能没有有效的目标名。先排除它们，避免解析 PostgreSQL 限定名时影响选中的行。
  const valid = rows.filter(row => row.source && row.target && !row.source.includes('\0') && !row.target.includes('\0'));
  const entries = batch.pairs.flatMap(table => {
    const matches = valid.filter(row => tableName(row.source) === table.source);
    const original = matches[0], mapping = original?.fields;
    if (matches.length !== 1 || tableName(original.target) !== table.target || !mapping?.length) return [];
    const keys = new Set(original.explicitKey?.columns.map(fieldName));
    const converted = new Set(original.converted?.map(fieldName));
    const sources = new Map<string, number>(), targets = new Map<string, number>();
    for (const field of mapping) {
      const left = fieldName(field.source), right = fieldName(field.target);
      sources.set(left, (sources.get(left) ?? 0) + 1);
      targets.set(right, (targets.get(right) ?? 0) + 1);
    }
    const fields = mapping.flatMap(({ source, target }) => {
      const left = fieldName(source), right = fieldName(target);
      if (!source || !target || left === right || converted.has(right) ||
          sources.get(left) !== 1 || targets.get(right) !== 1) return [];
      return [{ source, target, key: keys.has(right) }];
    });
    return fields.length ? [{ table, original, fields, completed: new Set<string>() }] : [];
  });
  const find = (pair: RenamePair) => entries.find(item => item.table.source === pair.source && item.table.target === pair.target);
  const link: RenameLink = {
    batch, origin: 'transfer', lookup: pair => find(pair)?.fields,
    implicitKey(pair) {
      const row = find(pair)?.original;
      return !!row?.keyed && !row.explicitKey;
    },
    verified(pair, applied) {
      const entry = find(pair);
      if (!entry) return;
      for (const field of entry.fields) {
        if (applied.some(item => item.target === field.target && item.source === field.source)) entry.completed.add(field.source);
      }
    },
  };

  /** 结构工具可分多次提交。只回填逐表核验成功、且与草稿原映射完全相同的改名。 */
  function updates(): TransferRenameUpdate[] {
    return entries.flatMap(({ table, original, fields, completed }) => {
      if (!completed.size) return [];
      const changes = fields.filter(item => completed.has(item.source));
      const names = new Map(changes.map(item => [fieldName(item.target), item.source]));
      const filters = changes.filter(item => original.targetColumns?.some(name => fieldName(name) === fieldName(item.target)));
      return [{ table, original, fields: changes, filters, rename: (name: string) => names.get(fieldName(name)) ?? name }];
    });
  }
  return { link, updates };
}

/** 按传输引擎原有的字段和索引规则重新核对，不能把重现的旧列、缺列或变更过的唯一键当作有效回执。 */
export function transferRenameCurrent(family: Batch['family'], update: TransferRenameUpdate, left: TransferDirectory, right: TransferDirectory) {
  const { original, rename } = update;
  const normalize = family === 'sqlite' ? fold : (name: string) => name;
  const source = new Set(left.names.map(normalize)), target = new Set(right.names.map(normalize));
  if (update.fields.some(item => target.has(normalize(item.target)) || !right.names.includes(item.source)) ||
      original.sourceColumns?.some(name => !source.has(normalize(name))) ||
      original.converted?.some(name => !target.has(normalize(name)))) return false;
  // 多条条件可作用于同一列，但不能让原本不同的两列在改名后合并。
  const columns = new Set(original.targetColumns?.map(normalize));
  const renamed = new Set(original.targetColumns?.map(name => normalize(rename(name))));
  if (columns.size !== renamed.size || [...renamed].some(name => !target.has(name))) return false;
  const pair = { ...original, fields: original.fields && renameTransferMapping(original.fields, update),
    explicitKey: renameTransferKey(original.explicitKey, update) };
  const prepared = prepareTransferColumns(family, pair, left, right);
  return !transferFieldIssue(prepared, prepared.fields);
}

export async function checkTransferRename(batch: Batch, update: TransferRenameUpdate, current: () => boolean) {
  const info = await readTransferDirectories(batch.family, batch.source, batch.target, update.original, current, !!update.original.explicitKey);
  return !!info && transferRenameCurrent(batch.family, update, info.left, info.right);
}

/** MySQL 跳过列使用 null，PostgreSQL 在映射上标记匹配键。两者都要保留原顺序和标记。 */
export function renameTransferMapping<T extends { target: string | null }>(fields: T[], update: TransferRenameUpdate): T[] {
  return fields.map(field => field.target === null ? field : { ...field, target: update.rename(field.target) });
}

export function renameTransferKey<T extends { columns: string[] }>(key: T | undefined, update: TransferRenameUpdate) {
  return key && { ...key, columns: key.columns.map(update.rename) };
}

/** 保留停用项、条件值和行身份，只替换目标字段名。 */
export function renameTargetFilters<T extends { column: string }>(rules: T[], update: TransferRenameUpdate): T[] {
  return rules.map(rule => ({ ...rule, column: update.rename(rule.column) }));
}
