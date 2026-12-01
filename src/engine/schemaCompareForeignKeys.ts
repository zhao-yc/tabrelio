import { createHash } from 'node:crypto';
import type { SchemaComparePreview } from '../shared/schemaCompare';
import { readSchemaComparisonTarget, readSchemaForeignKeyAvailability, type SchemaComparisonSnapshot } from './schemaCompare';
import { identifier, qualified } from './sql';
import { structureDocumentOf, type StructureTaskContext } from './structureDefinition';
import { readTableForeignKeyDefinition, type ParsedForeignKey } from './tableForeignKeyDefinition';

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

const readKeys = (snapshot: SchemaComparisonSnapshot) =>
  readTableForeignKeyDefinition(structureDocumentOf(snapshot), snapshot.target.database, snapshot.serverVersion);

/** 锁定父表以覆盖两次 ALTER 之间的写入和 DDL；自引用由目标表写锁覆盖。 */
export function schemaForeignKeyLockTables(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  statements: readonly Statement[]): string {
  const child = qualified(target.target.database, target.target.table);
  const oldNames = new Set(statements.filter(statement => statement.category === 'foreignKeys' && statement.destructive).map(statement => statement.name));
  const newNames = new Set(statements.filter(addsSchemaForeignKey).map(statement => statement.name));
  const keys = [...readKeys(target).foreignKeys.filter(key => key.name && oldNames.has(key.name)),
    ...readKeys(source).foreignKeys.filter(key => key.name && newNames.has(key.name))];
  const parents = new Set(keys.flatMap(key => key.parentTarget ? [qualified(key.parentTarget.database, key.parentTarget.table)] : []));
  parents.delete(child);
  return [child + ' WRITE', ...[...parents].sort().map(parent => parent + ' READ')].join(', ');
}

const semantics = (key: ParsedForeignKey) =>
  JSON.stringify([key.childColumnNames, key.parentTarget?.database, key.parentTarget?.table, key.parentColumnNames, key.onDelete, key.onUpdate]);

/** 原名已释放、临时名的真实引用和动作全部一致后，才可发送第二条 ALTER。 */
export async function assertSchemaForeignKeySwaps(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, statements: readonly Statement[]): Promise<void> {
  const actual = await readSchemaComparisonTarget(context, target.target), current = readKeys(actual), expected = readKeys(source);
  const swaps = statements.filter(statement => statement.foreignKeyReplacement);
  if (actual.identity !== target.identity || !current.complete || !expected.complete || swaps.some(statement => {
    const before = expected.foreignKeys.find(key => key.name === statement.name);
    const after = current.foreignKeys.find(key => key.name === statement.foreignKeyReplacement!.temporaryName);
    return !before || !after || before.opaqueReasons.length || after.opaqueReasons.length || semantics(before) !== semantics(after);
  })) throw Error('临时外键定义未能完整回读');
  const names = swaps.map(statement => statement.name);
  const availability = await readSchemaForeignKeyAvailability(context, target.target.database, names);
  if (names.some(name => availability?.[name] !== 'available')) throw Error('原外键名称未能重新确认为可用');
}
