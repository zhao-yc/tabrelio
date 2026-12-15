import { sqliteColumnsActionsSchema, sqlitePairedColumnAttributeSchema, type SqliteColumnsAction, type SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import { sqliteTableCreateColumnSchema, sqliteTableCreateDefaultSchema, type SqliteTableCreateColumn, type SqliteTableCreateDefault } from '../shared/sqliteTableCreate';
import { sqliteTableRebuildChangesSchema, sqliteTableRebuildGeneratedAdditionSchema,
  type SqliteTableRebuildAddition, type SqliteTableRebuildChange, type SqliteTableRebuildInspectOutput } from '../shared/sqliteTableRebuild';
import { inspectSqliteColumnDefault, inspectSqliteTableColumnDefinitions } from '../shared/sqliteTableRebuildPlan';

type Catalogue = SqliteColumnsInspectOutput;
type Column = Catalogue['columns'][number];
type Declaration = ReturnType<typeof inspectSqliteTableColumnDefinitions>[number];

export const sqlitePairedColumnAttributes = sqlitePairedColumnAttributeSchema.options;
export type SqlitePairedColumnAttribute = typeof sqlitePairedColumnAttributes[number];
export interface SqlitePairedColumnValues {
  declaredType?: string;
  collation?: SqliteTableRebuildChange['collation'];
  default?: SqliteTableCreateDefault;
  nullable?: boolean;
}
export type SqlitePairedColumnSelection = ReadonlyMap<string, ReadonlySet<SqlitePairedColumnAttribute>>;

export function selectSqlitePairedColumnAttribute(selection: SqlitePairedColumnSelection | undefined, column: string,
  attribute: SqlitePairedColumnAttribute, checked: boolean): SqlitePairedColumnSelection {
  const next = new Map(selection), attributes = new Set(next.get(column));
  if (checked) attributes.add(attribute); else attributes.delete(attribute);
  if (attributes.size) next.set(column, attributes); else next.delete(column);
  return next;
}

export interface SqliteColumnDifference {
  name: string;
  source?: string;
  target?: string;
  action?: SqliteColumnsAction;
  rebuild?: SqliteTableRebuildChange;
  addition?: SqliteTableRebuildAddition;
  requiredConstraints?: readonly string[];
  comparableAttributes?: SqlitePairedColumnValues;
  pairedAttributes?: SqlitePairedColumnValues;
}

const fold = (name: string) => name.replace(/[A-Z]/g, letter => letter.toLowerCase());

/** 配对候选来自完整字段差异；新名称沿用原生 ALTER 的字段名合同。 */
export function sqliteStructureColumnRenameChoices(differences: readonly SqliteColumnDifference[]) {
  return {
    sources: new Set(differences.filter(item => item.target === undefined &&
      sqliteTableCreateColumnSchema.shape.name.safeParse(item.name).success).map(item => item.name)),
    targets: differences.filter(item => item.source === undefined).map(item => item.name),
  };
}

/** 只按显式选中的来源独有字段和目标独有字段配对，已配对的目标不再显示删除操作。 */
export function sqliteStructureColumnRenames(differences: readonly SqliteColumnDifference[],
  pairs: ReadonlyMap<string, string>): readonly SqliteColumnDifference[] {
  if (!pairs.size) return differences;
  const targetOnly = new Map(differences.filter(item => item.source === undefined && item.target !== undefined).map(item => [item.name, item]));
  const paired = new Set<string>();
  const merged = differences.map(item => {
    const targetName = pairs.get(item.name);
    if (item.source === undefined || item.target !== undefined || targetName === undefined || paired.has(targetName)) return item;
    const target = targetOnly.get(targetName);
    if (!target) return item;
    const action = { kind: 'rename' as const, name: targetName, newName: item.name };
    if (!sqliteColumnsActionsSchema.safeParse([action]).success) return item;
    paired.add(targetName);
    const left = item.comparableAttributes, right = target.comparableAttributes;
    const pairedAttributes = left && right ? Object.fromEntries(sqlitePairedColumnAttributes.flatMap(key => {
      if (left[key] === undefined || right[key] === undefined) return [];
      const same = key === 'declaredType' ? fold(left[key]!) === fold(right[key]!) : JSON.stringify(left[key]) === JSON.stringify(right[key]);
      return same ? [] : [[key, left[key]]];
    })) as SqlitePairedColumnValues : undefined;
    return { name: item.name, source: item.source, target: target.target, action,
      ...(pairedAttributes && Object.keys(pairedAttributes).length ? { pairedAttributes } : {}) };
  });
  return merged.filter(item => !paired.has(item.name));
}

/** 原生 ALTER 使用改名后的准确字段名，两步进入同一个目标事务。 */
export function sqliteStructureColumnActions(change: SqliteColumnDifference, withNullability = false): SqliteColumnsAction[] {
  const { action, pairedAttributes } = change, pairedNullable = pairedAttributes?.nullable;
  if (!action) return [];
  if (withNullability && action.kind === 'rename' && pairedNullable !== undefined)
    return [action, { kind: 'nullable', name: action.newName, nullable: pairedNullable }];
  return [action];
}

export function sqlitePairedColumnNeedsRebuild(change: SqliteColumnDifference, selected?: ReadonlySet<SqlitePairedColumnAttribute>): boolean {
  return sqlitePairedColumnAttributes.some(key => key !== 'nullable' && selected?.has(key) && change.pairedAttributes?.[key] !== undefined);
}

/** 重建和逐值核对使用目标原名，实际改名由计划末尾的原生 ALTER 完成。 */
export function sqliteStructureColumnRebuildChanges(change: SqliteColumnDifference,
  selected?: ReadonlySet<SqlitePairedColumnAttribute>): SqliteTableRebuildChange[] {
  if (change.action?.kind !== 'rename') return change.rebuild ? [change.rebuild] : [];
  const values = change.pairedAttributes;
  const fallback = selected?.has('default') ? values?.default : undefined;
  const nullable = selected?.has('nullable') ? values?.nullable : undefined;
  const declaredType = selected?.has('declaredType') ? values?.declaredType : undefined;
  const collation = selected?.has('collation') ? values?.collation : undefined;
  if (!fallback && nullable === undefined && declaredType === undefined && collation === undefined) return [];
  return [{ column: change.action.name, ...(fallback ? { default: fallback } : {}),
    ...(declaredType !== undefined ? { declaredType } : {}), ...(collation ? { collation } : {}),
    ...(nullable !== undefined ? { notNull: !nullable } : {}) }];
}

export function sqliteStructureColumnAdditions(changes: readonly SqliteColumnDifference[]): SqliteTableRebuildAddition[] {
  return changes.flatMap(change => change.action?.kind === 'add' ? [change.action.column] : change.addition ? [change.addition] : []);
}

/** 绑定准确目标字段名，并标出同批必须勾选的新增字段。 */
export function sqliteStructureConstraintColumns(references: readonly string[], target: Catalogue, additions: readonly string[]) {
  const existing = new Map(target.columns.map(column => [fold(column.name), column.name]));
  const planned = new Map(additions.map(name => [fold(name), name]));
  const names = references.map(fold).map(name => existing.get(name) ?? planned.get(name));
  if (names.every(name => name !== undefined)) return { names, required: [...new Set(names.filter(name => !existing.has(fold(name))))] };
}

/** 共用字段和已选新增字段按来源相对顺序排列。目标独有字段保留原槽位及准确名称。 */
export function sqliteStructureColumnOrder(source: readonly string[], target: readonly string[], additions: readonly SqliteTableRebuildAddition[] = []) {
  const current = [...target, ...additions.map(column => column.name)];
  const byName = new Map(current.map(name => [fold(name), name]));
  const ordered = source.flatMap(name => {
    const match = byName.get(fold(name));
    return match === undefined ? [] : [match];
  });
  const matched = new Set(ordered);
  let index = 0;
  const desired = current.map(name => matched.has(name) ? ordered[index++] : name);
  return desired.some((name, index) => name !== current[index]) ? desired : undefined;
}

/** 从普通列目录切换到重建目录时复核同一表、字段和依赖。 */
export function sqliteColumnStructureKey(value: Catalogue | SqliteTableRebuildInspectOutput): string {
  return JSON.stringify([value.target, value.columns, value.tableSql, value.relatedObjects, value.strict, value.withoutRowid, value.readOnly]);
}

function describe(catalogue: Catalogue, separateConstraints = false) {
  let declarations: Declaration[];
  try { declarations = inspectSqliteTableColumnDefinitions({ table: catalogue.target.table, tableSql: catalogue.tableSql, columns: catalogue.columns }, separateConstraints); }
  catch { declarations = []; }
  return new Map(catalogue.columns.map((column, index) => [fold(column.name), { column, declaration: declarations[index] }]));
}

/** 比对原生属性以及有界的声明片段，普通列不能丢失原约束来换取可同步。 */
function plain(column: Column, declaration: Declaration | undefined): SqliteTableCreateColumn | undefined {
  if (!declaration?.simple || column.primaryKey !== 0 || column.hidden !== 0) return;
  const collation = declaration.collation;
  if (collation !== 'BINARY' && collation !== 'NOCASE' && collation !== 'RTRIM') return;
  const value = inspectSqliteColumnDefault(column.defaultSql);
  if (!value) return;
  const definition: SqliteTableCreateColumn = { name: column.name, declaredType: column.declaredType, nullable: !column.notNull, default: value, collation };
  if (sqliteTableCreateColumnSchema.safeParse(definition).success) return definition;
}

function attributes(column: Column) {
  return JSON.stringify([column.declaredType, column.notNull, column.defaultSql, column.primaryKey, column.hidden]);
}

function compatibleType(type: string, source: Catalogue, target: Catalogue): boolean {
  const upper = type.toUpperCase();
  // STRICT的ANY保持存储类型，普通表的ANY具有NUMERIC亲和性。
  return (!target.strict || ['INT', 'INTEGER', 'REAL', 'TEXT', 'BLOB', 'ANY'].includes(upper)) &&
    (upper !== 'ANY' || source.strict === target.strict);
}

/** 已有生成列的公式、存储方式和列声明可由同一次重建完整替换。 */
function existingGeneratedColumnChange(donor: Column, current: Column, donorCollation: 'BINARY' | 'NOCASE' | 'RTRIM', currentCollation: 'BINARY' | 'NOCASE' | 'RTRIM', donorGeneration: NonNullable<Declaration['generation']>, currentGeneration: NonNullable<Declaration['generation']> | undefined, source: Catalogue, target: Catalogue): SqliteTableRebuildChange | undefined {
  if (!compatibleType(donor.declaredType, source, target) || donor.primaryKey !== 0 || current.primaryKey !== 0 ||
    donor.hidden === 0 || currentGeneration && donorGeneration.storage === currentGeneration.storage &&
    donorGeneration.expression.trim() === currentGeneration.expression.trim() &&
    donorCollation === currentCollation && fold(donor.declaredType) === fold(current.declaredType) && donor.notNull === current.notNull)
    return;
  const generation = {
    declaredType: donor.declaredType, nullable: !donor.notNull,
    ...(donorCollation !== 'BINARY' ? { collation: donorCollation } : {}),
    generation: donorGeneration,
  };
  const change = { column: current.name, generation };
  if (sqliteTableRebuildChangesSchema.safeParse([change]).success) return change;
}

/** 来源普通列转为目标普通定义时保留目标原生成值，只移除目标生成属性。 */
function existingOrdinaryColumnChange(donor: Column, current: Column, donorCollation: 'BINARY' | 'NOCASE' | 'RTRIM', source: Catalogue, target: Catalogue): SqliteTableRebuildChange | undefined {
  if (!compatibleType(donor.declaredType, source, target) || donor.primaryKey !== 0 || current.primaryKey !== 0 || donor.hidden !== 0 || (current.hidden !== 2 && current.hidden !== 3)) return;
  const intended = inspectSqliteColumnDefault(donor.defaultSql);
  if (!intended) return;
  const ordinary = { declaredType: donor.declaredType, nullable: !donor.notNull, default: intended,
    ...(donorCollation !== 'BINARY' ? { collation: donorCollation } : {}) };
  const change = { column: current.name, ordinary };
  if (sqliteTableRebuildChangesSchema.safeParse([change]).success) return change;
}

/** 两端声明可分别核对。带约束字段只改准确的 COLLATE 名称，其它声明留给相应差异。 */
function existingColumnChange(donor: Column, current: Column, source: Catalogue, target: Catalogue,
  from: Declaration, to: Declaration): SqliteTableRebuildChange | undefined {
  if (donor.primaryKey !== 0 || current.primaryKey !== 0 || donor.hidden !== 0 || current.hidden !== 0 ||
    !compatibleType(donor.declaredType, source, target)) return;
  const intended = inspectSqliteColumnDefault(donor.defaultSql), present = inspectSqliteColumnDefault(current.defaultSql);
  const defaultChanged = donor.defaultSql !== current.defaultSql && (!intended || !present || JSON.stringify(intended) !== JSON.stringify(present));
  const fallback = defaultChanged ? sqliteTableCreateDefaultSchema.safeParse(intended) : undefined;
  if (fallback && !fallback.success) return;
  const change: SqliteTableRebuildChange = { column: current.name };
  if (from.collation !== to.collation) {
    const collation = sqliteTableCreateColumnSchema.shape.collation.safeParse(from.collation);
    const original = sqliteTableCreateColumnSchema.shape.collation.safeParse(to.collation);
    if (!collation.success || !original.success) return;
    change.collation = collation.data;
  }
  if (fold(donor.declaredType) !== fold(current.declaredType)) change.declaredType = donor.declaredType;
  if (fallback?.success) change.default = fallback.data;
  if (donor.notNull !== current.notNull) change.notNull = donor.notNull;
  if ((!from.simple || !to.simple) && (change.declaredType !== undefined || change.default !== undefined || change.notNull !== undefined)) return;
  if (sqliteTableRebuildChangesSchema.safeParse([change]).success) return change;
}

export function compareSqliteColumns(source: Catalogue, target: Catalogue, allowConstraintAdditions = false): SqliteColumnDifference[] {
  const left = describe(source), right = describe(target);
  const separated = allowConstraintAdditions && !target.readOnly && [...left.keys()].some(name => !right.has(name)) ? describe(source, true) : undefined;
  const differences: SqliteColumnDifference[] = [];
  for (const name of new Set([...left.keys(), ...right.keys()])) {
    const donor = left.get(name), current = right.get(name);
    let action: SqliteColumnsAction | undefined;
    let rebuild: SqliteTableRebuildChange | undefined;
    let addition: SqliteTableRebuildAddition | undefined;
    let requiredConstraints: string[] | undefined;
    const fromGeneration = donor?.declaration?.generation, toGeneration = current?.declaration?.generation;
    if (donor && current && fromGeneration && (toGeneration || current.declaration?.simple)) {
      rebuild = existingGeneratedColumnChange(donor.column, current.column, donor.declaration.collation as 'BINARY' | 'NOCASE' | 'RTRIM', current.declaration.collation as 'BINARY' | 'NOCASE' | 'RTRIM', fromGeneration, toGeneration, source, target);
    } else if (donor && current && !fromGeneration && toGeneration && donor.declaration?.simple) {
      rebuild = existingOrdinaryColumnChange(donor.column, current.column, donor.declaration.collation as 'BINARY' | 'NOCASE' | 'RTRIM', source, target);
    } else if (donor && current && donor.declaration && current.declaration) {
      rebuild = existingColumnChange(donor.column, current.column, source, target, donor.declaration, current.declaration);
      if (rebuild?.declaredType === undefined && rebuild?.default === undefined && rebuild?.collation === undefined && rebuild?.notNull !== undefined && target.capabilities.alterNullability)
        action = { kind: 'nullable', name: current.column.name, nullable: !rebuild.notNull };
      if (!rebuild && donor.declaration.simple && current.declaration.simple && donor.declaration.collation === current.declaration.collation &&
        fold(donor.column.declaredType) === fold(current.column.declaredType) && donor.column.notNull === current.column.notNull) {
        const leftDefault = inspectSqliteColumnDefault(donor.column.defaultSql), rightDefault = inspectSqliteColumnDefault(current.column.defaultSql);
        if (donor.column.defaultSql === current.column.defaultSql || leftDefault && rightDefault && JSON.stringify(leftDefault) === JSON.stringify(rightDefault)) continue;
      }
    }
    // 重建会规范化新增声明的布局，但表达式的原始内容、类型和计算方式保持。
    if (fromGeneration && toGeneration && donor && current &&
      fromGeneration.storage === toGeneration.storage && fromGeneration.expression.trim() === toGeneration.expression.trim() &&
      donor.declaration?.collation === current.declaration?.collation &&
      fold(donor.column.declaredType) === fold(current.column.declaredType) && donor.column.notNull === current.column.notNull &&
      compatibleType(donor.column.declaredType, source, target)) continue;
    if (donor && current && attributes(donor.column) === attributes(current.column) &&
      donor.declaration?.otherDefinition === current.declaration?.otherDefinition &&
      donor.declaration?.collation === current.declaration?.collation) continue;
    if (donor && !current) {
      const separatedDeclaration = separated?.get(name)?.declaration;
      requiredConstraints = separatedDeclaration?.requiredConstraints?.length ? separatedDeclaration.requiredConstraints : undefined;
      const declaration = requiredConstraints ? separatedDeclaration : donor.declaration;
      const column = requiredConstraints ? { ...donor.column, primaryKey: 0, notNull: declaration!.explicitNotNull! } : donor.column;
      const intended = plain(column, declaration);
      if (intended && compatibleType(intended.declaredType, source, target)) {
        const add = { kind: 'add' as const, column: intended };
        if (!requiredConstraints && sqliteColumnsActionsSchema.safeParse([add]).success) action = add;
        else addition = intended;
      } else if (declaration?.generation && compatibleType(column.declaredType, source, target)) {
        const generated = sqliteTableRebuildGeneratedAdditionSchema.safeParse({
          name: column.name, declaredType: column.declaredType, nullable: !column.notNull,
          collation: declaration.collation, generation: declaration.generation,
        });
        if (generated.success) addition = generated.data;
      }
    } else if (!donor && current?.declaration?.simple && current.column.primaryKey === 0) {
      action = { kind: 'drop', name: current.column.name };
    }
    const display = (value: typeof donor) => value?.declaration?.sql ?? (value && value.column.name + ' ' + value.column.declaredType +
      (value.column.notNull ? ' NOT NULL' : '') + (value.column.defaultSql === null ? '' : ' DEFAULT ' + value.column.defaultSql));
    const unmatched = donor && current ? undefined : donor ?? current;
    let comparableAttributes: SqlitePairedColumnValues | undefined;
    if (!target.readOnly && unmatched?.declaration && unmatched.column.primaryKey === 0 && unmatched.column.hidden === 0) {
      const { column, declaration } = unmatched;
      comparableAttributes = {};
      const collation = sqliteTableCreateColumnSchema.shape.collation.safeParse(declaration.collation);
      if (collation.success) comparableAttributes.collation = collation.data;
      // 类型、默认值与可空性沿用普通字段的声明边界。带约束字段只同步已识别的排序规则。
      if (declaration.simple) {
        const type = column.declaredType;
        if (current || compatibleType(type, source, target) && (type === '' || sqliteTableCreateColumnSchema.shape.declaredType.safeParse(type).success))
          comparableAttributes.declaredType = type;
        if (target.capabilities.alterNullability) comparableAttributes.nullable = !column.notNull;
        const fallback = sqliteTableCreateDefaultSchema.safeParse(inspectSqliteColumnDefault(column.defaultSql));
        if (fallback.success) comparableAttributes.default = fallback.data;
      }
    }
    differences.push({ name: donor?.column.name ?? current!.column.name, source: display(donor), target: display(current),
      action: target.readOnly ? undefined : action, rebuild: target.readOnly ? undefined : rebuild,
      ...(comparableAttributes && Object.keys(comparableAttributes).length ? { comparableAttributes } : {}),
      ...(addition && !target.readOnly ? { addition, ...(requiredConstraints ? { requiredConstraints } : {}) } : {}) });
  }
  return differences;
}
