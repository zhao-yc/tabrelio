export type RenamePair = { source: string; target: string };
export type RenameTable = {
  source: string; target: string;
  sources: readonly string[]; targets: readonly string[]; paired?: readonly RenamePair[];
  remaining: number;
  blocked?: 'unavailable' | 'selected' | 'saved' | 'staged';
};
export type RenameEdits = ReadonlyMap<string, readonly RenamePair[]>;

const free = (table: RenameTable, source: string) => !table.blocked && table.remaining > 0 &&
  !table.paired?.some(pair => pair.source === source);

/** 只按报告中的准确拼写分组。不同引擎各自判断字段是否为一端独有，不推测大小写或相似名称。 */
export function commonRenameNames(groups: readonly (readonly string[])[]) {
  const counts = new Map<string, number>();
  for (const group of groups) for (const name of new Set(group)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function renameSources(tables: readonly RenameTable[]) {
  return commonRenameNames(tables.map(table => table.targets.length > (table.paired?.length ?? 0) ?
    table.sources.filter(name => free(table, name)) : []));
}

/** 逐表例外不被批填覆盖。同一旧字段只能绑定一个新名称，编辑当前配对时允许保留原值。 */
export function renameChoices(table: RenameTable, source: string, edits: RenameEdits) {
  const changes = edits.get(table.source) ?? [];
  const current = changes.find(pair => pair.source === source)?.target ?? '';
  const used = new Set([...(table.paired ?? []), ...changes].filter(pair => pair.source !== source).map(pair => pair.target));
  const targets = table.targets.filter(name => name !== source && !used.has(name));
  const problem = table.blocked ?? (changes.length >= table.remaining && !current ? 'limit' :
    !source ? 'choose' : !table.sources.includes(source) ? 'missing' : !free(table, source) ? 'paired' :
    targets.length === 0 ? 'empty' : undefined);
  return { table, changes, current, problem, targets: problem ? [] : targets } as const;
}

export function setRename(edits: RenameEdits, table: string, source: string, target: string): RenameEdits {
  const next = new Map(edits);
  const choices = (next.get(table) ?? []).filter(pair => pair.source !== source);
  if (target) choices.push({ source, target });
  if (choices.length) next.set(table, choices);
  else next.delete(table);
  return next;
}

/** 范例只复用列名，不能把某一表的类型、默认值等选择带入别的表。 */
export function renameExamples(tables: readonly RenameTable[], edits: RenameEdits) {
  return tables.flatMap(table => {
    if (table.blocked && table.blocked !== 'staged') return [];
    const pairs = [...table.paired ?? [], ...edits.get(table.source) ?? []].map(({ source, target }) => ({ source, target }));
    return pairs.length ? [{ table: table.source, pairs }] : [];
  });
}

/** 范例必须整组适用。已有相同配对只保留，遇到一个例外就跳过该表，避免只改一半。 */
export function planRenameReuse(table: RenameTable, example: readonly RenamePair[], edits: RenameEdits):
  RenamePair[] | NonNullable<RenameTable['blocked']> | 'conflict' | 'incomplete' | 'matched' | 'limit' {
  if (table.blocked) return table.blocked;
  const changes = edits.get(table.source) ?? [];
  const existing = [...table.paired ?? [], ...changes];
  const names = new Map(existing.map(pair => [pair.source, pair.target]));
  const used = new Set(names.values());
  const sources = new Set(table.sources), targets = new Set(table.targets);
  const additions: RenamePair[] = [];
  for (const { source, target } of example) {
    if (names.get(source) === target) continue;
    if (names.has(source) || used.has(target)) return 'conflict';
    if (!sources.has(source) || !targets.has(target)) return 'incomplete';
    additions.push({ source, target });
  }
  if (!additions.length) return 'matched';
  if (changes.length + additions.length > table.remaining) return 'limit';
  return additions;
}

/** 先验证整份清单，拒绝重复表、隐藏的旧配对和超额项。由各引擎继续核对动作、快照和批次容量。 */
export function validRenames(tables: readonly RenameTable[], edits: RenameEdits) {
  if (!edits.size) return false;
  for (const [name, pairs] of edits) {
    const matches = tables.filter(table => table.source === name);
    if (matches.length !== 1 || !pairs.length || pairs.length > matches[0].remaining) return false;
    const taken = new Set(matches[0].paired?.flatMap(pair => [pair.source, pair.target]));
    for (const { source, target } of pairs) {
      if (taken.has(source) || taken.has(target) || source === target || !free(matches[0], source) ||
        !matches[0].sources.includes(source) || !matches[0].targets.includes(target)) return false;
      taken.add(source); taken.add(target);
    }
  }
  return true;
}
