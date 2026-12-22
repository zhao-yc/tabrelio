import type { ComparePair, CompareScope } from '../shared/dataCompareBatch';
import type { DataCompareMapping } from '../shared/dataCompareMapping';
import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';
import { readCompareIndexKeys, readDataCompareDirectory, type CompareIndexKey } from './dataCompareFields';
import { compareKeyPlan } from './dataCompareKeyPlan';

export type KeySide = { names: string[]; keys: CompareIndexKey[] };
export type KeyPair = { pair: ComparePair; left: KeySide; right: KeySide };
export type KeyChoice = { left?: CompareIndexKey; right?: CompareIndexKey; includeNames: boolean };

/** 批次逐表读取，一次最多读取一对表。关闭后仍由目录读取函数归还已拿到的句柄，不再发起下一步请求。 */
export async function readBatchKeyPair(family: DataCompareProfileFamily, source: CompareScope, target: CompareScope,
  pair: ComparePair, current: () => boolean): Promise<KeyPair | undefined> {
  async function read(scope: CompareScope, table: string) {
    const endpoint = { ...scope, table };
    const directory = await readDataCompareDirectory(family, endpoint);
    if (!current()) return;
    const keys = await readCompareIndexKeys(family, endpoint, directory);
    return { names: directory.names, keys };
  }
  const [left, right] = await Promise.allSettled([read(source, pair.source), read(target, pair.target)]);
  if (!current()) return;
  if (left.status === 'rejected') throw left.reason;
  if (right.status === 'rejected') throw right.reason;
  if (left.value && right.value) return { pair, left: left.value, right: right.value };
}

/** 按实际字段集合而非索引名匹配，忽略联合键顺序和同列重复索引。手工配对优先，禁止将已占用的目标列再次配给同名列。 */
export function suggestBatchKeys({ pair, left, right }: KeyPair): KeyChoice {
  const mapping = pair.mapping ?? [];
  const bySource = new Map(mapping.map(item => [item.source, item.target]));
  const claimed = new Set(bySource.values());
  const signature = (names: string[]) => JSON.stringify([...names].sort());
  const candidates = new Map<string, CompareIndexKey>();
  for (const key of left.keys) {
    if (key.columns.some(name => !bySource.has(name) && claimed.has(name))) continue;
    const id = signature(key.columns.map(name => bySource.get(name) ?? name));
    if (!candidates.has(id) || key.primary) candidates.set(id, key);
  }
  const matches = new Map<string, KeyChoice>();
  const includeNames = !mapping.length;
  for (const key of right.keys) {
    const id = signature(key.columns);
    const other = candidates.get(id);
    if (!other) continue;
    const choice = { left: other, right: key, includeNames };
    if (key.primary && other.primary) return choice;
    if (!matches.has(id) || key.primary) matches.set(id, choice);
  }
  // 只有一组共同键时可以建议它；多组业务唯一键之间不替用户猜测。
  return matches.size === 1 ? [...matches.values()][0] : { includeNames };
}

/** 展示完整投影边界。没有非键列、映射不完整或需按位置猜测时，必须手动勾选。 */
export function batchKeyPreview({ pair, left, right }: KeyPair, choice: KeyChoice) {
  const plan = compareKeyPlan(left.names, right.names, pair.mapping ?? [], choice.left, choice.right, choice.includeNames);
  if ('issue' in plan) return plan;
  const mapped = (side: 'source' | 'target', names: string[]) => {
    const used = new Set(plan.mapping.map(item => item[side]));
    return names.filter(name => !used.has(name));
  };
  const omittedLeft = mapped('source', left.names), omittedRight = mapped('target', right.names);
  const keysOnly = plan.mapping.every(item => item.key);
  const recommended = !!choice.left && !!choice.right && !keysOnly && !plan.ordered && !omittedLeft.length && !omittedRight.length;
  return { ...plan, keysOnly, omittedLeft, omittedRight, recommended };
}

/** 保留未选表对的对象身份，便于只清除改动表对的旧结果。同步动作与两侧筛选原样保留。 */
export function applyBatchKeys(pairs: ComparePair[], selected: ReadonlyMap<ComparePair, DataCompareMapping>) {
  return pairs.map(pair => {
    const mapping = selected.get(pair);
    return mapping && !pair.mapping?.some(item => item.key) ? { ...pair, mapping } : pair;
  });
}
