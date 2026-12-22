import type { CompareScope } from '../shared/dataCompareBatch';
import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';
import { foldSqliteCompletionName } from '../shared/sqliteCompletion';
import type { CompareIndexKey } from './dataCompareFields';
import { availableTransferKeys } from './comparedTransferReview';
import { transferKeysZh as text } from './locales/transferBatchKeys.zh-CN';
import { batchColumnsZh as common } from './locales/dataCompareBatchColumns.zh-CN';
import { prepareTransferColumns, readTransferDirectories, transferFieldIssue, type TransferColumnChange,
  type TransferColumnPair, type TransferColumnTable, type TransferDirectory } from './transferBatchColumns';

export type TransferKeyRow = TransferColumnPair & { candidates: CompareIndexKey[] };
type Bindings = ReadonlyMap<string, string>;
export type TransferKeyRule = {
  mode: keyof typeof text.modes;
  signature?: string;
  template?: { source: string; bindings: Bindings };
};
export type TransferKeyEdit = { key: CompareIndexKey; bindings?: Bindings };
export type KeyProposal = {
  key?: CompareIndexKey; bindings: Bindings; issue?: string; next?: TransferColumnChange; dropped?: string[];
};

/** 跨表只按完整列集查找。列名可能包含分隔符，不能用拼接的显示名称作为标识。 */
export function transferKeySignature(columns: readonly string[]) {
  return JSON.stringify([...columns].sort());
}

export function prepareTransferKeys(family: DataCompareProfileFamily, pair: TransferColumnTable,
  left: TransferDirectory, right: TransferDirectory): TransferKeyRow {
  if (!pair.keyed) throw Error(text.invalid);
  // 目标可以只有业务唯一键而没有主键，此时不能把尚未选择键的表挡在设置入口之外。
  const row = prepareTransferColumns(family, { ...pair, keyed: !!pair.explicitKey || !!right.primary.length }, left, right);
  const primary = transferKeySignature(right.primary);
  const keys: CompareIndexKey[] = (right.keys ?? []).map(index => ({ ...index,
    primary: family !== 'sqlite' && index.name === right.primaryName && transferKeySignature(index.columns) === primary }));
  if (family === 'sqlite' && right.primary.length) keys.unshift({ name: '', primary: true, columns: right.primary });
  const writable = new Set(right.names.filter(name => !right.generated.includes(name)));
  const candidates = availableTransferKeys(family, keys.filter(key => key.columns.length &&
    new Set(key.columns).size === key.columns.length && key.columns.every(name => writable.has(name))));
  return { ...row, pair, candidates };
}

export async function readTransferKeys(family: DataCompareProfileFamily, source: CompareScope, target: CompareScope,
  pair: TransferColumnTable, current: () => boolean) {
  const info = await readTransferDirectories(family, source, target, pair, current, true);
  if (info) return prepareTransferKeys(family, pair, info.left, info.right);
}

/** 同一组列可能有多个不同排序规则的唯一索引。只有明确逐表选定后才能绑定其中一个。 */
function chooseKey(row: TransferKeyRow, rule: TransferKeyRule, edit?: TransferKeyEdit) {
  if (edit) return row.candidates.includes(edit.key) ? edit.key : text.invalid;
  if (rule.mode === 'manual') return text.manual;
  if (rule.mode === 'primary' || rule.mode === 'reset') return row.candidates.find(item => item.primary) ?? text.missingPrimary;
  if (rule.mode === 'columns' && !rule.signature) return text.chooseSignature;
  const matches = row.candidates.filter(key => rule.mode === 'one' ? !key.primary : transferKeySignature(key.columns) === rule.signature);
  if (matches.length > 1) return text.ambiguous;
  return matches[0] ?? (rule.mode === 'one' ? text.noUnique : text.unavailable);
}

function sameKey(row: TransferKeyRow, matchKey: TransferColumnChange['matchKey']) {
  const previous = row.pair.explicitKey;
  if (!previous || !matchKey) return !previous && !matchKey;
  if (row.family === 'postgresql') return transferKeySignature(previous.columns) === transferKeySignature(matchKey.columns);
  return previous.name === matchKey.name && JSON.stringify(previous.columns) === JSON.stringify(matchKey.columns);
}

/** 改键时只替换键列。普通字段被占用时拒绝抢用。显式跳过其他主键列的操作必须单独显示给用户。 */
export function planTransferKey(row: TransferKeyRow, rule: TransferKeyRule, omitPrimary: boolean, edit?: TransferKeyEdit): KeyProposal {
  const key = chooseKey(row, rule, edit);
  const bindings = new Map<string, string>();
  if (typeof key === 'string') return { issue: key, bindings };
  const { family, fields, pair, right, left, converted } = row;
  const keys = new Set(key.columns);
  const copied = rule.mode === 'columns' && rule.signature === transferKeySignature(key.columns) ? rule.template?.bindings : undefined;
  const normalize = family === 'sqlite' ? foldSqliteCompletionName : (name: string) => name;
  const sources = new Map(left.names.map(name => [normalize(name), name]));
  const original = new Map(fields.map(field => [field.target, field.source]));
  for (const target of key.columns) {
    const source = edit?.bindings?.get(target) ?? copied?.get(target) ?? original.get(target) ?? sources.get(normalize(target)) ?? '';
    bindings.set(target, sources.get(normalize(source)) ?? source);
  }
  const fail = (issue: string): KeyProposal => ({ key, bindings, issue });
  if (key.columns.some(name => converted.has(name)) || omitPrimary && right.primary.some(name => converted.has(name))) return fail(text.converted);
  const retained = fields.filter(field => !keys.has(field.target) && !(omitPrimary && right.primary.includes(field.target)) &&
    // 默认配对会保留缺少同名目标的来源列。用户已明确将该列改配为键时才可去掉这项无效占位。
    (pair.fields || right.names.includes(field.target) || ![...bindings.values()].includes(field.source)));
  const taken = new Set(retained.map(field => field.source));
  for (const [target, source] of bindings) {
    if (!source || !left.names.includes(source)) return fail(text.missing(target));
    if (taken.has(source)) return fail(text.conflict(source));
    taken.add(source);
  }
  const mapped = [...bindings].map(([target, source]) => ({ target, source }));
  const nextFields = [...mapped, ...retained];
  // SQLite 主键没有可绑定的索引名。MySQL 显式 PRIMARY 与沿用两端默认主键的语义不同。
  const implicit = key.primary && (family === 'sqlite' || rule.mode === 'reset');
  const matchKey = implicit ? null : { name: key.name, columns: [...key.columns] };
  const issue = transferFieldIssue({ ...row, keys, pair: { ...pair, explicitKey: matchKey ?? undefined } }, nextFields);
  if (issue) return fail(issue);
  if (sameKey(row, matchKey) && fields.length === nextFields.length && nextFields.every(field => original.get(field.target) === field.source))
    return fail(common.same);
  const sent = new Set(nextFields.map(field => field.target));
  const dropped = fields.filter(field => !sent.has(field.target)).map(field => field.target);
  return { key, bindings, dropped, next: { matchKey, fields: nextFields, sources: left.names } };
}
