import type { CompareScope } from '../shared/dataCompareBatch';
import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';
import { dataCompareMappingLimit, dataFieldMappingSchema } from '../shared/dataCompareMapping';
import { mysqlDataTransferFieldMappingSchema, mysqlDataTransferLimits } from '../shared/mysqlDataTransfer';
import { foldSqliteCompletionName as fold } from '../shared/sqliteCompletion';
import { sqliteTableExistingTransferLimits } from '../shared/sqliteTableCreate';
import { batchColumnsZh as common } from './locales/dataCompareBatchColumns.zh-CN';
import { transferColumnsZh as text } from './locales/transferBatchColumns.zh-CN';
import { invoke, uid } from './lib';

type Field = { source: string; target: string };
type Family = DataCompareProfileFamily;
export type TransferColumnTable = {
  source: string; target: string; policy: string; keyed: boolean; updateOnly: boolean; replacing: boolean;
  fields?: Field[]; explicitKey?: { name?: string; columns: string[] }; converted?: string[];
  mysqlSources?: string[]; editing?: boolean;
};
export type TransferDirectory = {
  names: string[]; primary: string[]; primaryName?: string; generated: string[]; keys?: { name: string; columns: string[] }[];
};
export type TransferColumnPair = {
  family: Family; pair: TransferColumnTable; left: TransferDirectory; right: TransferDirectory;
  fields: Field[]; keys: Set<string>; converted: Set<string>;
};
export type TransferColumnRule = { mode: 'keep' | 'exclude'; names: ReadonlySet<string> }
  | { mode: 'pair'; source: string; target: string } | { mode: 'copy'; template?: TransferColumnPair } | { mode: 'fill' } | { mode: 'common' };
/** matchKey 未提供时沿用逐表设置，null 明确恢复默认主键规则。 */
export type TransferColumnChange = {
  fields: Field[]; sources: string[]; matchKey?: { name: string; columns: string[] } | null;
};
type Plan = { issue: string } | { next: TransferColumnChange };

/** 只读目录。显式唯一键须与当前目标目录核对，按键写入的资格仍由原传输预览校验。 */
async function directory(family: Family, scope: CompareScope, table: string, explicit: boolean): Promise<TransferDirectory> {
  const endpoint = { ...scope, table };
  if (family === 'mysql') {
    const info = await invoke('mysql.dataTransfer.fields', { ...endpoint, taskId: uid() });
    if (info.objectKind !== 'table' || info.engine.toUpperCase() !== 'INNODB' || info.columns.length > mysqlDataTransferLimits.columns)
      throw Error(text.unavailable);
    return { names: info.columns.map(c => c.name), primary: info.primaryKey, primaryName: 'PRIMARY', keys: info.transferMatchKeys,
      generated: info.columns.filter(c => c.generated).map(c => c.name) };
  }
  if (family === 'postgresql' && explicit) {
    const info = await invoke('postgres.structure.read', { ...endpoint, includeCompareKeys: true });
    return { names: info.columns.map(c => c.name), primary: info.constraints.find(c => c.kind === 'p')?.keyColumns ?? [],
      primaryName: info.indexes.find(index => index.primary)?.name,
      generated: info.columns.filter(c => c.generation).map(c => c.name), keys: info.compareKeys };
  }
  const info = await invoke('metadata.tableElements', { ...endpoint, ...(explicit ? { sqliteTransferKeys: true as const } : {}) });
  return { names: info.columns.map(c => c.name), primary: info.columns.filter(c => c.primary).map(c => c.name),
    generated: info.columns.filter(c => c.generated).map(c => c.name), keys: info.sqliteTransferKeys };
}

/** 选择传输键时，即使之前未指定键也要从目标表读取可选索引。 */
export async function readTransferDirectories(family: Family, source: CompareScope, target: CompareScope,
  pair: TransferColumnTable, current: () => boolean, includeKeys: boolean) {
  if (!pair.target) throw Error(text.empty);
  if (pair.editing) throw Error(text.editing);
  const left = await directory(family, source, pair.source, false);
  if (!current()) return;
  const right = await directory(family, target, pair.target, includeKeys);
  if (current()) return { family, pair, left, right };
}

export async function readTransferColumns(family: Family, source: CompareScope, target: CompareScope,
  pair: TransferColumnTable, current: () => boolean) {
  const info = await readTransferDirectories(family, source, target, pair, current, !!pair.explicitKey);
  if (info) return prepareTransferColumns(family, pair, info.left, info.right);
}

/** SQLite 只折叠 ASCII 大小写，默认不复制生成列。外键转换由传输引擎独立计算，不参加普通字段配对。 */
export function prepareTransferColumns(family: Family, pair: TransferColumnTable,
  left: TransferDirectory, right: TransferDirectory): TransferColumnPair {
  const local = family === 'sqlite', normalize = local ? fold : (name: string) => name;
  const actual = (names: string[]) => new Map(names.map(name => [normalize(name), name]));
  const sources = actual(left.names), targets = actual(right.names);
  if (!sources.size || !targets.size || sources.size !== left.names.length || targets.size !== right.names.length) throw Error(text.unavailable);
  if (pair.mysqlSources && (pair.mysqlSources.length !== sources.size || new Set(pair.mysqlSources).size !== sources.size ||
      pair.mysqlSources.some(name => !sources.has(name)))) throw Error(text.changed);
  const converted = new Set(pair.converted?.map(name => targets.get(normalize(name)) ?? name));
  const key = pair.explicitKey;
  if (key && !right.keys?.some(index => index.columns.length === key.columns.length && (key.name === undefined
    ? index.columns.every(name => key.columns.includes(name))
    : index.name === key.name && index.columns.every((name, i) => name === key.columns[i])))) throw Error(text.key);
  const keys = new Set(pair.keyed ? key?.columns ?? right.primary : []);
  if (pair.keyed && !keys.size) throw Error(text.key);
  const fields = pair.fields ? pair.fields.map(({ source, target }) => ({
    source: sources.get(normalize(source)) ?? source, target: targets.get(normalize(target)) ?? target,
  })) : left.names.flatMap(source => {
    const target = targets.get(normalize(source));
    if (local && (left.generated.includes(source) || (key || converted.size) &&
        (!target || right.generated.includes(target) || key && right.primary.includes(target) && !keys.has(target)))) return [];
    // 默认映射中找不到的目标也须展示，不能在用户只排除另一列时顺带移除。
    return [{ source, target: target ?? source }];
  });
  return { family, pair, left, right, keys, converted, fields: fields.filter(field => !converted.has(field.target)) };
}

/** MySQL 预览需要完整来源目录，未选择的列也必须以 null 显式提交。 */
export function mysqlTransferFields({ fields, sources }: TransferColumnChange) {
  const targets = new Map(fields.map(field => [field.source, field.target]));
  return sources.map(source => ({ source, target: targets.get(source) ?? null }));
}

export function transferFieldIssue(row: TransferColumnPair, fields: Field[]): string | undefined {
  const { family, left, right, pair, keys, converted } = row;
  const max = family === 'postgresql' ? dataCompareMappingLimit :
    family === 'mysql' ? mysqlDataTransferLimits.columns : sqliteTableExistingTransferLimits.columns;
  if (fields.length + converted.size > max) return text.limit(max);
  const sources = new Set(left.names), targets = new Set(right.names), used = new Set(converted);
  for (const field of fields) {
    if (!sources.has(field.source)) return text.missingLeft(field.source);
    if (!targets.has(field.target) || family === 'sqlite' && right.generated.includes(field.target)) return text.missingRight(field.target);
    if (used.has(field.target)) return text.used(field.target);
    used.add(field.target);
  }
  if ([...keys].some(name => !used.has(name) || right.generated.includes(name))) return text.key;
  if (family === 'mysql' && pair.keyed && !pair.explicitKey && (left.primary.length !== keys.size ||
      left.primary.some(source => !fields.some(field => field.source === source && keys.has(field.target))))) return text.key;
  const writable = fields.filter(field => !right.generated.includes(field.target));
  if (!writable.length && !converted.size) return text.writable;
  if (pair.updateOnly && ![...writable.map(field => field.target), ...converted].some(name =>
    !keys.has(name) && !right.primary.includes(name))) return text.needData;
  if (family !== 'sqlite' && new Set(fields.map(field => field.source)).size !== fields.length) return text.conflict;
  if (family === 'postgresql' && !dataFieldMappingSchema.safeParse(fields.map(field =>
    ({ ...field, key: keys.has(field.target) }))).success) return text.conflict;
  if (family === 'mysql' && !mysqlDataTransferFieldMappingSchema.safeParse({ table: pair.source,
    fields: mysqlTransferFields({ fields, sources: left.names }), matchKey: pair.explicitKey }).success) return text.conflict;
}

/** 只替换普通字段。保持各表原有键列及来源，不因复制范例改变按键写入的定位方式。 */
export function planTransferColumns(row: TransferColumnPair, rule: TransferColumnRule): Plan {
  const { fields, keys, converted, left, right, family, pair } = row;
  let next: Field[];
  const locked = fields.filter(field => keys.has(field.target));
  if (rule.mode === 'copy') {
    const template = rule.template;
    if (!template || transferFieldIssue(template, template.fields)) return { issue: common.noTemplate };
    if (template === row) return { issue: common.templateSelf };
    if (template.pair.keyed !== pair.keyed) return { issue: text.mismatch };
    const ordinary = template.fields.filter(field => !template.keys.has(field.target));
    if (ordinary.some(field => keys.has(field.target) || converted.has(field.target) ||
        locked.some(key => key.source === field.source))) return { issue: text.locked };
    next = [...locked, ...ordinary];
  } else if (rule.mode === 'pair') {
    if (!rule.source || !rule.target) return { issue: text.choose };
    if (keys.has(rule.target) || converted.has(rule.target) || locked.some(key => key.source === rule.source)) return { issue: text.locked };
    if (right.generated.includes(rule.target)) return { issue: text.missingRight(rule.target) };
    next = fields.filter(field => field.source !== rule.source);
    if (fields.length - next.length > 1) return { issue: text.multiple };
    next.push({ source: rule.source, target: rule.target });
  } else if (rule.mode === 'fill' || rule.mode === 'common') {
    const normalize = family === 'sqlite' ? fold : (name: string) => name;
    const targets = new Map(right.names.map(name => [normalize(name), name]));
    // 只有明确选择同名交集才能移除其他配对。补齐不能借机覆盖异名列或复用已被键占用的来源。
    next = rule.mode === 'common' ? [...locked] : [...fields];
    const used = new Set([...next.map(field => field.target), ...converted]);
    const assigned = new Set(next.map(field => field.source));
    for (const source of left.names) {
      const target = targets.get(normalize(source));
      if (assigned.has(source) || !target || used.has(target) || right.generated.includes(target) || left.generated.includes(source) ||
          family === 'sqlite' && pair.explicitKey && right.primary.includes(target) && !keys.has(target)) continue;
      next.push({ source, target });
    }
  } else {
    if (!rule.names.size) return { issue: common.noColumns };
    if (rule.mode === 'exclude') {
      const key = locked.find(field => rule.names.has(field.source));
      if (key) return { issue: common.key(key.source) };
      next = fields.filter(field => !rule.names.has(field.source));
    } else {
      const available = new Set(fields.map(field => field.source));
      for (const name of rule.names) if (!available.has(name)) return { issue: text.noPair(name) };
      next = fields.filter(field => keys.has(field.target) || rule.names.has(field.source));
    }
  }
  const issue = transferFieldIssue(row, next);
  if (issue) return { issue };
  const previous = new Map(fields.map(field => [field.target, field.source]));
  if (fields.length === next.length && next.every(field => previous.get(field.target) === field.source)) return { issue: common.same };
  return { next: { fields: next.map(({ source, target }) => ({ source, target })), sources: left.names } };
}
