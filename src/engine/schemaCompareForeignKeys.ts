import { createHash } from 'node:crypto';
import { schemaCompareLimits, type SchemaComparePreview } from '../shared/schemaCompare';
import { readSchemaComparisonTarget, readSchemaForeignKeyAvailability, type SchemaComparisonSnapshot } from './schemaCompare';
import { identifier, qualified } from './sql';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { readTableForeignKeyDefinition, supportsForeignKeyParentIndex, type ParsedForeignKey } from './tableForeignKeyDefinition';
import { usesPortableSchemaDefinitions } from './schemaComparePortable';
import { parseTableColumnDefinition, tableDefinitionTokens } from './tableColumnDefinition';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';

type Statement = SchemaComparePreview['statements'][number];
export const addsSchemaForeignKey = (statement: Statement): boolean =>
  statement.category === 'foreignKeys' && (!statement.destructive || !!statement.foreignKeyReplacement);

export const schemaForeignKeyTemporaryName = (target: SchemaComparisonSnapshot['target'], name: string): string =>
  'tabrelio_fk_' + createHash('sha256').update(JSON.stringify([target.database, target.table, name])).digest('hex').slice(0, 32);

export function schemaForeignKeyAddClause(key: ParsedForeignKey, name: string): string {
  const parent = key.parentTarget;
  if (!parent || !key.onDelete || !key.onUpdate) throw Error('外键引用或动作无法完整核对');
  return `ADD CONSTRAINT ${identifier(name)} FOREIGN KEY (${key.childColumnNames.map(identifier).join(', ')}) REFERENCES ${qualified(parent.database, parent.table)} (${key.parentColumnNames.map(identifier).join(', ')}) ON DELETE ${key.onDelete} ON UPDATE ${key.onUpdate}`;
}

/** 第一条 ALTER 用临时名称原子切换约束。第二条只恢复经目录确认已释放的原名称。 */
export function schemaForeignKeyFinalSql(prefix: string, statements: readonly Statement[]): string | undefined {
  const clauses = statements.flatMap(statement => statement.foreignKeyReplacement ? [statement.foreignKeyReplacement.finalClause] : []);
  if (clauses.length) return prefix + [...clauses, 'ALGORITHM=COPY', 'LOCK=SHARED'].join(',\n  ') + ';';
}

export const readSchemaCompareForeignKeys = (snapshot: SchemaComparisonSnapshot) =>
  readTableForeignKeyDefinition(structureDocumentOf(snapshot), snapshot.target.database, snapshot.serverVersion);

export function schemaForeignKeyTableNameKey(snapshot: SchemaComparisonSnapshot, name: string) {
  return snapshot.namespace?.identifierCase ? name.toLowerCase() : name;
}

export function schemaForeignKeyRelationKey(snapshot: SchemaComparisonSnapshot, relation: { database: string; table: string }) {
  return JSON.stringify([schemaForeignKeyTableNameKey(snapshot, relation.database), schemaForeignKeyTableNameKey(snapshot, relation.table)]);
}

export function schemaForeignKeyPairForSource(source: SchemaComparisonSnapshot, parent: ParsedForeignKey['parentTarget']) {
  if (!parent || schemaForeignKeyTableNameKey(source, parent.database) !== schemaForeignKeyTableNameKey(source, source.target.database)) return;
  const name = schemaForeignKeyTableNameKey(source, parent.table);
  return source.parentPairs?.find(pair => schemaForeignKeyTableNameKey(source, pair.source) === name);
}

/** 根库内优先使用明确配对。其它库的引用与既有单表路径都沿用原规则。 */
export function schemaForeignKeyParentForTarget(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  parent: ParsedForeignKey['parentTarget']): ParsedForeignKey['parentTarget'] {
  if (!parent) return;
  const pair = schemaForeignKeyPairForSource(source, parent);
  if (!pair && !usesPortableSchemaDefinitions(source, target)) return parent;
  const inSource = schemaForeignKeyTableNameKey(source, parent.database) === schemaForeignKeyTableNameKey(source, source.target.database);
  const self = schemaForeignKeyRelationKey(source, parent) === schemaForeignKeyRelationKey(source, source.target);
  const mapped = inSource ? { database: target.target.database, table: pair?.target ?? (self ? target.target.table : parent.table) } : parent;
  const mappedSelf = schemaForeignKeyRelationKey(target, mapped) === schemaForeignKeyRelationKey(target, target.target);
  return self === mappedSelf ? mapped : undefined;
}

/** InnoDB 中隐含或显式的 NO ACTION 与 RESTRICT 都立即拒绝违反引用的操作。 */
export const portableForeignKeyAction = (action: ParsedForeignKey['onDelete']) => action === 'NO ACTION' ? 'RESTRICT' : action;

export function portableForeignKeyParentKey(snapshot: SchemaComparisonSnapshot, parent: ParsedForeignKey['parentTarget']) {
  return parent && { database: schemaForeignKeyTableNameKey(snapshot, parent.database), table: schemaForeignKeyTableNameKey(snapshot, parent.table) };
}

/** 复核显式配对的父表是 InnoDB 基本表。已在批次计划校验最终父键的表，在发送子表 ALTER 前再核对实际索引。 */
export async function assertPairedSchemaForeignKeyParents(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, statements: readonly Statement[], plannedTables?: ReadonlySet<string>): Promise<void> {
  if (!source.parentPairs?.length) return;
  const names = new Set(statements.filter(addsSchemaForeignKey).map(statement => statement.name));
  if (!names.size) return;
  const parents = new Map<string, { table: string; database: string; keys: ParsedForeignKey[] }>();
  for (const key of readSchemaCompareForeignKeys(source).foreignKeys) {
    if (!key.name || !names.has(key.name) || !schemaForeignKeyPairForSource(source, key.parentTarget)) continue;
    const mapped = schemaForeignKeyParentForTarget(source, target, key.parentTarget);
    if (!mapped) throw Error('外键的父表配对无法核对，未发送 ALTER');
    const identity = schemaForeignKeyRelationKey(target, mapped);
    if (identity === schemaForeignKeyRelationKey(target, target.target)) continue;
    const entry = parents.get(identity);
    if (entry) entry.keys.push(key);
    else parents.set(identity, { ...mapped, keys: [key] });
  }
  for (const [identity, parent] of parents) {
    const sqlName = qualified(parent.database, parent.table);
    const unavailable = () => Error(`配对的目标父表 ${sqlName} 无法确认为 InnoDB 基本表，未发送 ALTER`);
    let definition: unknown;
    try { definition = (await structureTaskQuery<Record<string, unknown>[]>(context, `SHOW CREATE TABLE ${sqlName}`)).rows[0]?.['Create Table']; }
    catch { context.checkCancelled(); throw unavailable(); }
    if (typeof definition !== 'string' || Buffer.byteLength(definition) > schemaCompareLimits.definitionBytes) throw unavailable();
    const document = parseTableColumnDefinition(definition, target.context);
    const tokens = tableDefinitionTokens(document.tail.raw, target.context);
    if (schemaForeignKeyRelationKey(target, { database: document.database ?? parent.database, table: document.table }) !== identity ||
        !tokens.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'ENGINE' &&
          tokens[index + 1]?.value === '=' && tokens[index + 2]?.value.toUpperCase() === 'INNODB')) throw unavailable();
    if (plannedTables?.has(identity)) continue;
    const { indexes } = readSchemaCompareIndexes(document);
    const strict = target.context.dialect === 'mysql' && /^8\.4\./.test(target.serverVersion);
    if (parent.keys.some(key => !indexes.some(index => supportsForeignKeyParentIndex(index, key.parentColumnNames, strict))))
      throw Error(`配对的目标父表 ${sqlName} 缺少完整支持索引，未发送 ALTER`);
  }
}

/** 锁定父表以覆盖两次 ALTER 之间的写入和 DDL；自引用由目标表写锁覆盖。 */
export function schemaForeignKeyLockTables(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  statements: readonly Statement[]): string {
  const child = qualified(target.target.database, target.target.table);
  const oldNames = new Set(statements.filter(statement => statement.category === 'foreignKeys' && statement.destructive).map(statement => statement.name));
  const newNames = new Set(statements.filter(addsSchemaForeignKey).map(statement => statement.name));
  const keys = [...readSchemaCompareForeignKeys(target).foreignKeys.filter(key => key.name && oldNames.has(key.name)),
    ...readSchemaCompareForeignKeys(source).foreignKeys.filter(key => key.name && newNames.has(key.name)).map(key => ({
      ...key, parentTarget: schemaForeignKeyParentForTarget(source, target, key.parentTarget),
    }))];
  const parents = new Set(keys.flatMap(key => key.parentTarget ? [qualified(key.parentTarget.database, key.parentTarget.table)] : []));
  parents.delete(child);
  return [child + ' WRITE', ...[...parents].sort().map(parent => parent + ' READ')].join(', ');
}

const semantics = (key: ParsedForeignKey, target: SchemaComparisonSnapshot, portableDefinitions: boolean) =>
  JSON.stringify([key.childColumnNames, portableDefinitions ? portableForeignKeyParentKey(target, key.parentTarget) : key.parentTarget, key.parentColumnNames,
    portableDefinitions ? portableForeignKeyAction(key.onDelete) : key.onDelete,
    portableDefinitions ? portableForeignKeyAction(key.onUpdate) : key.onUpdate]);

/** 原名已释放、临时名的真实引用和动作全部一致后，才可发送第二条 ALTER。 */
export async function assertSchemaForeignKeySwaps(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, statements: readonly Statement[]): Promise<void> {
  const actual = await readSchemaComparisonTarget(context, target.target);
  const current = readSchemaCompareForeignKeys(actual), expected = readSchemaCompareForeignKeys(source);
  const portableDefinitions = usesPortableSchemaDefinitions(source, target) || !!source.parentPairs?.length;
  const swaps = statements.filter(statement => statement.foreignKeyReplacement);
  if (actual.identity !== target.identity || !current.complete || !expected.complete || swaps.some(statement => {
    const before = expected.foreignKeys.find(key => key.name === statement.name);
    const after = current.foreignKeys.find(key => key.name === statement.foreignKeyReplacement!.temporaryName);
    const parentTarget = before && schemaForeignKeyParentForTarget(source, target, before.parentTarget);
    return !before || !after || !parentTarget || before.opaqueReasons.length || after.opaqueReasons.length ||
      semantics({ ...before, parentTarget }, target, portableDefinitions) !== semantics(after, target, portableDefinitions);
  })) throw Error('临时外键定义未能完整回读');
  const names = swaps.map(statement => statement.name);
  const availability = await readSchemaForeignKeyAvailability(context, target.target.database, names);
  if (names.some(name => availability?.[name] !== 'available')) throw Error('原外键名称未能重新确认为可用');
}
