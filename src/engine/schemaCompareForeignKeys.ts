import { createHash } from 'node:crypto';
import type { SchemaComparePreview } from '../shared/schemaCompare';
import { readSchemaComparisonTarget, readSchemaForeignKeyAvailability, type SchemaComparisonSnapshot } from './schemaCompare';
import { identifier, qualified } from './sql';
import { structureDocumentOf, type StructureTaskContext } from './structureDefinition';
import { readTableForeignKeyDefinition, type ParsedForeignKey } from './tableForeignKeyDefinition';
import { usesPortableSchemaDefinitions } from './schemaComparePortable';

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

/** 跨版本或跨系列比较只替换已明确配对的根库和自引用。不得将其它父表误配到目标子表自身。 */
export function schemaForeignKeyParentForTarget(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  parent: ParsedForeignKey['parentTarget']): ParsedForeignKey['parentTarget'] {
  if (!parent || !usesPortableSchemaDefinitions(source, target)) return parent;
  const equal = (snapshot: SchemaComparisonSnapshot, left: string, right: string) => left === right ||
    !!snapshot.namespace?.identifierCase && left.toLowerCase() === right.toLowerCase();
  const inSource = equal(source, parent.database, source.target.database);
  const self = inSource && equal(source, parent.table, source.target.table);
  const mapped = inSource ? { database: target.target.database, table: self ? target.target.table : parent.table } : parent;
  const mappedSelf = equal(target, mapped.database, target.target.database) && equal(target, mapped.table, target.target.table);
  return self === mappedSelf ? mapped : undefined;
}

/** InnoDB 中隐含或显式的 NO ACTION 与 RESTRICT 都立即拒绝违反引用的操作。 */
export const portableForeignKeyAction = (action: ParsedForeignKey['onDelete']) => action === 'NO ACTION' ? 'RESTRICT' : action;

export function portableForeignKeyParentKey(snapshot: SchemaComparisonSnapshot, parent: ParsedForeignKey['parentTarget']) {
  return parent && snapshot.namespace?.identifierCase ? { database: parent.database.toLowerCase(), table: parent.table.toLowerCase() } : parent;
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
  const portableDefinitions = usesPortableSchemaDefinitions(source, target);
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
