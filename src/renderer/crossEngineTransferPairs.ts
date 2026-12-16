import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { postgresNewIdentifier } from '../shared/postgresCreateTable';
import { parsePostgresCatalogName, postgresIdentifier } from '../shared/postgresSql';
import type { PostgresStructureCatalogueObject } from '../shared/postgresStructureCompare';
import type { SchemaCompareCatalogueObject } from '../shared/schemaCompare';

export type CrossEngineTablePair = { source: string; target: string };

/** 只建议短名唯一的普通表。已手动配置的表和目标名称继续保留原配对。 */
export function suggestCrossEnginePairs(postgres: readonly PostgresStructureCatalogueObject[], mysql: readonly SchemaCompareCatalogueObject[],
  { reverse, creating, schema, current }: { reverse: boolean; creating: boolean; schema: string; current: readonly CrossEngineTablePair[] }): CrossEngineTablePair[] {
  const postgresNames = new Map<string, string | undefined>();
  for (const entry of postgres) {
    // 父表会读取下级分区，自动配对时不同时加入叶分区。
    const qualified = entry.kind === 'table' && !entry.partition && parsePostgresCatalogName(entry.name);
    if (qualified) postgresNames.set(qualified.name, postgresNames.has(qualified.name) ? undefined : entry.name);
  }
  const mysqlTables = new Set(mysql.filter(item => item.innoDB).map(item => item.name));
  const targetKey = (name: string) => reverse ? name : name.toLowerCase();
  const sources = new Set(current.map(pair => pair.source));
  const targets = new Set(current.map(pair => targetKey(pair.target)));
  if (creating) for (const entry of reverse ? postgres : mysql) targets.add(targetKey(entry.name));
  const names = reverse ? mysqlTables : postgresNames.keys();
  const candidates: CrossEngineTablePair[] = [];
  for (const name of names) {
    if (!mysqlBackupTableName.safeParse(name).success) continue;
    const postgresTable = creating && reverse
      ? schema && postgresNewIdentifier.safeParse(name).success ? postgresIdentifier(schema) + '.' + postgresIdentifier(name) : undefined
      : postgresNames.get(name);
    if (!postgresTable || (!creating && !mysqlTables.has(name))) continue;
    const pair = reverse ? { source: name, target: postgresTable } : { source: postgresTable, target: name };
    if (sources.has(pair.source) || targets.has(targetKey(pair.target))) continue;
    candidates.push(pair);
    targets.add(targetKey(pair.target));
  }
  return candidates;
}

/** PostgreSQL 作为目标时，两类配对都使用选中的 schema，避免从其他 schema 借用同名表。 */
export function suggestCrossEngineMixedPairs(postgres: readonly PostgresStructureCatalogueObject[], mysql: readonly SchemaCompareCatalogueObject[],
  options: { reverse: boolean; schema: string; current: readonly CrossEngineTablePair[] }) {
  const catalogue = options.reverse ? postgres.filter(item => parsePostgresCatalogName(item.name)?.schema === options.schema) : postgres;
  const existing = suggestCrossEnginePairs(catalogue, mysql, { ...options, creating: false });
  const missing = suggestCrossEnginePairs(catalogue, mysql, { ...options, creating: true, current: [...options.current, ...existing] });
  return { existing, missing };
}
