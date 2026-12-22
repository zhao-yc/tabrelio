import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { postgresNewIdentifier } from '../shared/postgresCreateTable';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import { sqliteTableCopyDraftSchema } from '../shared/sqliteTableCreate';
import { applyTableNameRule, type TablePairRules } from './tablePairRules';

export type NewDestination = { name: string; schema?: string };
export type CreationName = NewDestination & { source: string; view?: boolean };
export type TransferNames = {
  family: 'sqlite' | 'mysql' | 'postgresql'; rows: CreationName[]; schemas?: readonly string[]; reserved: string[];
};
export type NameEdits = ReadonlyMap<string, NewDestination>;
type Issue = 'invalid' | 'schema' | 'duplicate' | 'reserved' | 'occupied' | 'source';

/** 每次从来源短名计算，保留当前目标 schema。反复套用同一规则不会累加前后缀。 */
export function suggestTransferName(row: CreationName, current: NewDestination, rules: TablePairRules) {
  const qualified = row.schema !== undefined;
  const name = applyTableNameRule(qualified ? postgresRelationName(row.source).name : row.source, rules);
  if (name === undefined) return;
  return qualified ? { name, schema: rules.targetSchema || current.schema } : { name };
}

export function editTransferName(edits: NameEdits, row: CreationName, destination: NewDestination) {
  const next = new Map(edits);
  if (destination.name === row.name && destination.schema === row.schema) next.delete(row.source);
  else next.set(row.source, { name: destination.name, schema: destination.schema });
  return next;
}

function validate(family: TransferNames['family'], name: string) {
  if (family === 'sqlite') return sqliteTableCopyDraftSchema.shape.name.safeParse(name).success;
  if (family === 'mysql') return mysqlBackupTableName.safeParse(name).success && !/[\uD800-\uDFFF]/u.test(name);
  return postgresNewIdentifier.safeParse(name).success;
}

/** 按最终整批清单检查。允许两个待建对象交换名称，禁止占用已有表写入目标或外部依赖。 */
export function reviewTransferNames({ family, rows, schemas, reserved }: TransferNames, edits: NameEdits, occupied: string[] = []) {
  const key = (name: string) => family === 'sqlite' ? name.replace(/[A-Z]/g, c => c.toLowerCase()) :
    family === 'mysql' ? name.toLowerCase() : name;
  const held = new Set(reserved.map(key)), taken = new Set(occupied.map(key));
  const names = new Map<string, number>();
  const prepared = rows.map(row => {
    const { name, schema } = edits.get(row.source) ?? row;
    let issue: Issue | undefined;
    if (rows.some(other => row !== other && key(row.source) === key(other.source))) issue = 'source';
    else if (!validate(family, name)) issue = 'invalid';
    else if (family === 'postgresql' && (!schema || !schemas?.includes(schema) || !postgresNewIdentifier.safeParse(schema).success ||
      schema.startsWith('pg_') || schema === 'information_schema')) issue = 'schema';
    const full = issue ? '' : family === 'postgresql' ? postgresIdentifier(schema!) + '.' + postgresIdentifier(name) : name;
    if (full) names.set(key(full), (names.get(key(full)) ?? 0) + 1);
    return { row, name, schema, full, issue };
  });
  return prepared.map(item => {
    const id = key(item.full);
    const issue: Issue | undefined = item.issue ?? ((names.get(id) ?? 0) > 1 ? 'duplicate' :
      held.has(id) ? 'reserved' : taken.has(id) ? 'occupied' : undefined);
    return { ...item, issue };
  });
}
