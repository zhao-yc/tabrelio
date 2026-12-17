import { createHash } from 'node:crypto';
import { crossEngineStructureChangeLimit, isCrossEngineStructureTypeChange, type CrossEngineStructureForeignAction, type CrossEngineStructureForeignDifference,
  type CrossEngineStructureForeignKey, type CrossEngineStructureKey, type CrossEngineStructureKeyDifference,
  type CrossEngineStructureOperation, type CrossEngineStructureReferencePair, type CrossEngineStructureTableComparison } from '../shared/crossEngineStructureCompare';
import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { postgresDdlLiteral, postgresNewIdentifier } from '../shared/postgresCreateTable';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import { identifier, qualified } from './sql';

export type CrossEngineForeignFact = CrossEngineStructureForeignKey & { database?: string; validatable?: true; replaceable?: true; comment?: string };
type Key = CrossEngineStructureKey & { kind: CrossEngineStructureKeyDifference['kind'] };
type Column = { name: string; type: string; nullable: boolean; charset?: string | null; collation?: string | null };
type Side = { dialect: 'postgresql' | 'mysql' | 'mariadb'; editable?: boolean; columns: Column[]; keys: Key[];
  foreignKeys?: CrossEngineForeignFact[]; mysqlChildKeys?: string[][]; mysqlForeignSwapNames?: ReadonlyMap<string, string>;
  keyNames?: string[]; stamp?: unknown };
export type CrossEngineForeignPair = { pair: CrossEngineStructureReferencePair; source: Side; target: Side; table: CrossEngineStructureTableComparison };
type Operation = Extract<CrossEngineStructureOperation, { kind: 'foreign' }>;
type Drop = Extract<CrossEngineStructureOperation, { kind: 'drop-constraint'; constraint: 'foreign' }>;

export const postgresCrossForeignAction = {
  a: 'NO ACTION', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL', d: 'SET DEFAULT',
} as const;

export const innodbCrossForeignAction = (value: CrossEngineStructureForeignAction) => value === 'NO ACTION' ? 'RESTRICT' : value;

export function crossEngineForeignParent(table: string, postgres: boolean) {
  if (!postgres) return table;
  const { schema, name } = postgresRelationName(table);
  return postgresIdentifier(schema) + '.' + postgresIdentifier(name);
}

export function crossEngineForeignIdentity(key: CrossEngineStructureForeignKey, postgres: boolean): string {
  const action = (value: CrossEngineStructureForeignAction) => postgres ? value : innodbCrossForeignAction(value);
  return JSON.stringify([key.parent, key.columns, key.parentColumns, action(key.onDelete), action(key.onUpdate)]);
}

const folded = (name: string, postgres: boolean) => postgres ? name : name.toLowerCase();
export const mysqlForeignColumnFamily = (type: string) => type.toLowerCase().replace(/^integer\b/, 'int')
  .replace(/^(tinyint|smallint|mediumint|int|bigint|(?:var)?char|(?:var)?binary)\(\d+\)/, '$1').replace(/\s+/g, '');

export const crossEngineForeignReferenceKey = (key: CrossEngineForeignFact) => JSON.stringify([key.database, key.parent, key.columns, key.parentColumns]);

function mappedColumn(pair: CrossEngineForeignPair, name: string) {
  const pg = pair.source.dialect === 'postgresql';
  return pair.table.columns.find(column => column.source && folded(column.source.name, pg) === folded(name, pg));
}

/** 比较、临时名核验和确认使用同一份有序父子映射，避免将其它外键误认成同一差异。 */
export function projectCrossEngineForeignKey(scope: { source: { database: string }; target: { database: string } },
  child: CrossEngineForeignPair, pairs: readonly CrossEngineForeignPair[], source: CrossEngineForeignFact) {
  const pg = child.target.dialect === 'postgresql';
  const sourceParent = (pair: CrossEngineForeignPair) => crossEngineForeignParent(pair.pair.source, !pg);
  const candidates = source.database !== undefined && source.database !== scope.source.database ? [] :
    sourceParent(child) === source.parent ? [child] : pairs.filter(pair => sourceParent(pair) === source.parent);
  const [parent] = candidates;
  if (candidates.length !== 1 || !pg && !parent.target.editable) return { reason: 'parent' as const };
  const local = source.columns.map(name => mappedColumn(child, name)?.expectedName);
  const remote = source.parentColumns.map(name => {
    const mapping = mappedColumn(parent, name);
    if (parent.pair.create) return parent.pair.fields?.find(field => field.source === name)?.target;
    return mapping?.target?.name ?? (parent === child ? mapping?.expectedName : undefined);
  });
  if (!local.every((name): name is string => !!name) || !remote.every((name): name is string => !!name))
    return { reason: 'fields' as const };
  return { parent, expected: { ...source, parent: crossEngineForeignParent(parent.pair.target, pg), columns: local, parentColumns: remote,
    database: pg ? undefined : scope.target.database } };
}

/** 已配置父表只有在唯一定位、且目标父键可验证时才进入计划。 */
export function planCrossEngineForeignKeys(scope: { source: { database: string }; target: { database: string } }, child: CrossEngineForeignPair,
  pairs: readonly CrossEngineForeignPair[], fields: readonly CrossEngineStructureOperation[]) {
  const pg = child.target.dialect === 'postgresql';
  const diffs: CrossEngineStructureForeignDifference[] = [];
  const selected: Operation[] = [];
  const drops: Drop[] = [];
  const references = new Set<CrossEngineForeignPair>();
  const targetForeign = child.target.foreignKeys ?? [];
  const names = new Set([...targetForeign.map(key => key.name), ...(pg ? child.target.keyNames ?? [] : [])].map(name => folded(name, pg)));
  const indexNames = new Set([...(child.target.keyNames ?? []), ...fields.filter(field => field.kind === 'key').map(field => field.target)].map(name => name.toLowerCase()));
  const matched = new Set<CrossEngineForeignFact>();
  const unproven = new Set<CrossEngineForeignFact>();
  const supports = new Map<string, NonNullable<Operation['support']>>();
  const newColumns = new Map(fields.filter(field => field.kind === 'add' || isCrossEngineStructureTypeChange(field))
    .map(field => [field.target, field]));
  const replaced = new Set(fields.filter(field => field.kind === 'key' && field.replace).map(field => field.target.toLowerCase()));
  const covers = (index: Key, columns: string[]) => index.portable && columns.every((name, position) =>
    folded(index.columns[position] ?? '', pg) === folded(name, pg) && index.order?.[position]?.direction !== 'desc');
  const compatibleNames = (left: string[], right: string[]) => left.length === right.length && left.every((name, index) => name === right[index]);
  // 未配对父表时，源外键仍可能对应同一组目标子列上的异名外键。
  const protectUnresolved = (source: CrossEngineForeignFact) => {
    const names = source.columns.map(name => mappedColumn(child, name)?.target?.name);
    for (const candidate of targetForeign) {
      if (!names.length || names.length === candidate.columns.length && names.every((name, position) =>
        name === undefined || candidate.columns.some(column => folded(name, pg) === folded(column, pg)))) unproven.add(candidate);
    }
  };

  for (const [index, source] of (child.source.foreignKeys ?? []).entries()) {
    const diff: CrossEngineStructureForeignDifference = { source, status: 'manual' };
    diffs.push(diff);
    const named = targetForeign.find(key => folded(key.name, pg) === folded(source.name, pg));
    if (named) { diff.target = named; matched.add(named); }
    if (!source.portable || !source.columns.length || source.columns.length !== source.parentColumns.length ||
        !pg && [source.onDelete, source.onUpdate].includes('SET DEFAULT')) {
      protectUnresolved(source); diff.reason = 'definition'; continue;
    }

    const projection = projectCrossEngineForeignKey(scope, child, pairs, source);
    if (!projection.parent) { protectUnresolved(source); diff.reason = projection.reason; continue; }
    const { parent, expected } = projection;
    const self = parent === child;
    const { columns: local, parentColumns: remote } = expected;
    diff.expected = expected;
    const expectedPairs = new Map(local.map((name, position) => [folded(name, pg), folded(remote[position], pg)]));
    for (const key of targetForeign) {
      if (folded(key.parent, pg) === folded(expected.parent, pg) && folded(key.database ?? '', pg) === folded(expected.database ?? '', pg) &&
          key.columns.length === local.length && key.parentColumns.length === remote.length && key.columns.every((name, position) =>
            expectedPairs.get(folded(name, pg)) === folded(key.parentColumns[position], pg))) unproven.add(key);
    }
    // 同名异定义可能额外限制目标数据。即使另有等价外键，也要保留同名冲突。
    const equivalent = (named ? [named] : targetForeign).filter(key => crossEngineForeignIdentity(key, pg) === crossEngineForeignIdentity(expected, pg) &&
      (pg || key.database === expected.database));
    const same = equivalent.find(key => key.portable);
    if (same) { diff.target = same; diff.status = 'same'; matched.add(same); continue; }
    const pending = pg ? equivalent.filter(key => key.validatable && key.validated === false) : [];
    if (pending.length > 1) { diff.reason = 'definition'; continue; }
    // 只有引用定义完全一样且目标约束可唯一定位时，才允许原位验证。父表仍绑定原计划和目录锁。
    if (pending.length === 1) {
      const target = pending[0];
      diff.target = target;
      diff.status = 'different';
      matched.add(target);
      if (selected.some(change => change.target === target.name)) continue;
      if (!child.target.editable) { diff.reason = 'definition'; continue; }
      selected.push({ kind: 'foreign', id: 'foreign:' + (index + 1), action: 'validate',
        name: source.name, target: target.name, definition: expected, requires: [], clause: 'VALIDATE CONSTRAINT ' + postgresIdentifier(target.name) });
      if (!self) references.add(parent);
      continue;
    }
    const linked = targetForeign.filter(key => crossEngineForeignReferenceKey(key) === crossEngineForeignReferenceKey(expected));
    const existing = named ?? (linked.length === 1 ? linked[0] : undefined);
    if (existing) {
      diff.target = existing;
      diff.status = existing.portable || existing.validatable ? 'different' : 'manual';
      matched.add(existing);
    }
    const temporaryName = existing && !pg ? child.target.mysqlForeignSwapNames?.get(existing.name) : undefined;
    const rewire = named && !linked.includes(named) ? named : undefined;
    let oldParent: CrossEngineForeignPair | undefined;
    // 只有同名差异才可改换引用关系。旧父表也要绑定已有配对并加入持锁复核范围。
    if (existing || linked.length) {
      if (!existing || !(pg ? existing.replaceable : existing.portable) || (rewire ? linked.length !== 0 : linked.length !== 1 || linked[0] !== existing) ||
          child.source.foreignKeys?.some(other => other !== source && crossEngineForeignReferenceKey(other) === crossEngineForeignReferenceKey(source)) ||
          selected.some(change => change.target === existing.name)) { diff.reason = 'definition'; continue; }
      if (rewire) {
        const all = [child, ...pairs.filter(pair => pair !== child)];
        const previous = pg || rewire.database === scope.target.database ? all.filter(pair => !pair.pair.create &&
          crossEngineForeignParent(pair.pair.target, pg) === rewire.parent && pair.target.editable) : [];
        if (previous.length !== 1) { diff.reason = 'old-parent'; continue; }
        oldParent = previous[0];
      }
      if (!pg && !temporaryName) { diff.reason = 'name'; continue; }
    } else diff.status = 'source-only';
    if (!child.target.editable || !pg && child.target.mysqlChildKeys === undefined) { diff.reason = 'definition'; continue; }
    if (!existing && (!(pg ? postgresNewIdentifier : mysqlBackupTableName).safeParse(source.name).success || names.has(folded(source.name, pg)))) {
      diff.reason = 'name'; continue;
    }

    const requires = new Set<string>();
    const plannedColumn = (side: Side, name: string, sameTable: boolean) => {
      const existing = side.columns.find(column => column.name === name);
      const change = sameTable ? newColumns.get(name) : undefined;
      if (existing) return { ...existing, change };
      return change?.kind === 'add' && change.type && !change.generation ? { name, type: change.type, nullable: false, charset: change.charset,
        collation: undefined, change } : undefined;
    };
    const columnsCompatible = local.every((name, position) => {
      const left = plannedColumn(child.target, name, true), right = plannedColumn(parent.target, remote[position], self);
      if (!left || !right) return false;
      if (left.change?.kind === 'add' && [source.onDelete, source.onUpdate].includes('SET NULL')) {
        const original = mappedColumn(child, source.columns[position])?.source;
        if (!original?.nullable) return false;
      } else if (!left.nullable && [source.onDelete, source.onUpdate].includes('SET NULL')) {
        const nullable = fields.find(field => field.kind === 'nullability' && field.target === name && field.nullable);
        if (!nullable) return false;
        requires.add(nullable.id);
      }
      for (const column of [left, right]) if (column.change?.kind === 'add') requires.add(column.change.id);
      if (pg) return true;
      if (left.charset && right.charset && (left.charset !== right.charset || left.collation && right.collation && left.collation !== right.collation)) return false;
      if (mysqlForeignColumnFamily(left.type) === mysqlForeignColumnFamily(right.type)) return true;
      const leftType = left.change?.type ?? left.type, rightType = right.change?.type ?? right.type;
      if (mysqlForeignColumnFamily(leftType) !== mysqlForeignColumnFamily(rightType)) return false;
      for (const column of [left, right]) if (isCrossEngineStructureTypeChange(column.change)) requires.add(column.change.id);
      return true;
    });
    if (!columnsCompatible) { diff.reason = 'fields'; continue; }

    const matchesParent = (columns: string[]) => pg ? columns.length === remote.length && remote.every(name => columns.includes(name)) : compatibleNames(columns, remote);
    if (!parent.target.keys.some(key => key.portable && key.kind !== 'index' && matchesParent(key.columns))) {
      const pending = self && fields.find(field => field.kind === 'key' && field.key !== 'index' && matchesParent(field.columns));
      if (!pending || pending.kind !== 'key') { diff.reason = 'parent-key'; continue; }
      requires.add(pending.id);
      pending.requires.forEach(id => requires.add(id));
    }
    let support: Operation['support'];
    const existingSupport = pg ? [] : child.target.keys.filter(key => covers(key, local) && !replaced.has(key.name.toLowerCase())).map(key => key.name);
    // 动作切换继续依赖原有支持索引。不能把服务器自动添索引当作两阶段恢复的前提。
    if (temporaryName && !rewire && !existingSupport.length) { diff.reason = 'definition'; continue; }
    if (!pg && !existingSupport.length) {
      const pending = fields.find(field => field.kind === 'key' && local.every((name, position) =>
        field.columns[position] === name && field.order?.[position]?.direction !== 'desc'));
      if (pending?.kind === 'key') {
        requires.add(pending.id);
        pending.requires.forEach(id => requires.add(id));
      } else {
        // 新支持索引可能替代另一个外键的隐式索引。保留其原定义，交由用户单独核对。
        if (child.target.mysqlChildKeys?.some(key => key.every((name, position) => local[position] === name))) { diff.reason = 'definition'; continue; }
        const key = JSON.stringify(local);
        support = supports.get(key);
        if (!support) {
          const base = 'tabrelio_fk_' + createHash('sha256').update(JSON.stringify([child.pair.target, local])).digest('hex').slice(0, 24);
          const name = [base, base + '_2'].find(candidate => !indexNames.has(candidate));
          if (!name) { diff.reason = 'name'; continue; }
          support = { name, columns: local, clause: 'ADD INDEX ' + identifier(name) + ' (' + local.map(identifier).join(', ') + ')' };
          supports.set(key, support);
          indexNames.add(name);
        }
      }
    }
    if (requires.size >= crossEngineStructureChangeLimit) { diff.reason = 'fields'; continue; }
    const quote = pg ? postgresIdentifier : identifier;
    const target = existing?.name ?? source.name;
    const quoted = quote(target);
    const targetParent = pg ? expected.parent : qualified(scope.target.database, expected.parent);
    const add = (name: string) => `ADD CONSTRAINT ${quote(name)} FOREIGN KEY (${local.map(quote).join(', ')}) ` +
      `REFERENCES ${targetParent} (${remote.map(quote).join(', ')}) ON DELETE ${source.onDelete} ON UPDATE ${source.onUpdate}`;
    const comment = existing?.comment === undefined ? undefined : 'COMMENT ON CONSTRAINT ' + quoted + ' ON ' +
      crossEngineForeignParent(child.pair.target, true) + ' IS ' + postgresDdlLiteral(existing.comment);
    const mysqlReplacement = temporaryName ? { temporaryName, finalClause: 'DROP FOREIGN KEY ' + quote(temporaryName) + ',\n  ' + add(target) } : undefined;
    const clause = temporaryName ? 'DROP FOREIGN KEY ' + quoted + ',\n  ' + add(temporaryName) :
      existing ? 'DROP CONSTRAINT ' + quoted + ' RESTRICT, ' + add(target) : add(target);
    selected.push({ kind: 'foreign', id: (rewire ? 'rewire-foreign:' : mysqlReplacement ? 'replace-foreign:' : 'foreign:') + (index + 1),
      action: existing ? 'replace' : 'add', name: source.name, target,
      definition: expected, requires: [...requires], support, comment,
      ...(rewire ? { rewireFrom: rewire } : {}),
      ...(existingSupport.length ? { existingSupport } : {}), clause, ...(mysqlReplacement ? { mysqlReplacement } : {}) });
    names.add(folded(target, pg));
    if (!self) references.add(parent);
    if (oldParent && oldParent !== child) references.add(oldParent);
  }
  for (const [index, target] of targetForeign.entries()) {
    if (matched.has(target)) continue;
    const portable = target.portable || pg && target.replaceable;
    const droppable = child.target.editable && !unproven.has(target) &&
      (pg ? !!target.replaceable && child.source.mysqlChildKeys !== undefined : target.portable && child.target.mysqlChildKeys !== undefined);
    diffs.push({ target, status: portable ? 'target-only' : 'manual', ...(portable && !droppable ? { reason: 'definition' as const } : {}) });
    if (!droppable) continue;
    const { name, columns, parent } = target;
    drops.push({ kind: 'drop-constraint', constraint: 'foreign', id: 'drop-foreign:' + (index + 1), name, target: name,
      columns, parent, clause: pg ? 'DROP CONSTRAINT ' + postgresIdentifier(name) + ' RESTRICT' : 'DROP FOREIGN KEY ' + identifier(name) });
  }
  return { diffs, selected, drops, references: [...references].sort((a, b) => a.pair.target.localeCompare(b.pair.target)) };
}
