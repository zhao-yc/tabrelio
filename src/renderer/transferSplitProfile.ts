import { mysqlDataTransferConfigurationSchema, mysqlDataTransferTableContents, mysqlDataTransferTargetNames,
  isMysqlDataTransferExistingTableMode, type MysqlDataTransferConfiguration } from '../shared/mysqlDataTransfer';
import { postgresTableTransferBatchConfigurationSchema, postgresTableTransferConfigurationSchema, postgresTableTransferCreatesTable,
  type PostgresTableTransferBatchConfiguration, type PostgresTableTransferConfiguration } from '../shared/postgresTableTransfer';
import { sqliteTableTransferConfigurationSchema, writesExistingSqliteTables, type SqliteTableTransferConfiguration } from '../shared/sqliteTableCreate';
import type { CompareScope } from '../shared/dataCompareBatch';
import { splitEntries, type TransferPairName } from './transferBatchSplit';

export type SplitSource =
  | { kind: 'sqlite'; configuration: SqliteTableTransferConfiguration }
  | { kind: 'postgres_batch'; configuration: PostgresTableTransferBatchConfiguration }
  | { kind: 'mysql'; configuration: MysqlDataTransferConfiguration };
export type SplitProfile = SplitSource | { kind: 'postgres'; configuration: PostgresTableTransferConfiguration };

/** 单表执行与另存使用同一份转换，逐表覆盖优先，保留目标替换范围及字段配对。 */
export function singlePostgresTransfer(batch: PostgresTableTransferBatchConfiguration) {
  if (batch.tables.length !== 1 || batch.views || batch.parentPairs || batch.viewReferencePairs) return;
  const [only] = batch.tables;
  if (postgresTableTransferCreatesTable(only.mode ?? batch.mode)) return;
  return postgresTableTransferConfigurationSchema.safeParse({
    source: { ...batch.source, table: only.source }, target: { ...batch.target, table: only.target },
    mode: only.mode ?? batch.mode, sourceFilter: only.sourceFilter, mapping: only.mapping, replacement: only.replacement,
  }).data;
}

/** 在切换到首批前从已预览的配置提取快照。名称、顺序、写入对象或校验不符时不能生成残缺方案。 */
export function pendingTransferProfile(full: SplitSource, pairs: TransferPairName[]): SplitProfile | undefined {
  const batch = full.kind === 'sqlite' ? full.configuration.copy : full.configuration;
  if (batch.views || pairs.length >= batch.tables.length) return;
  if (full.kind === 'sqlite') {
    const { copy } = full.configuration;
    if (copy.parentTables || copy.includeTriggers || copy.tables.some(table => !writesExistingSqliteTables(table.mode ?? copy.mode))) return;
  } else if (full.kind === 'postgres_batch') {
    const input = full.configuration;
    if (input.parentPairs || input.viewReferencePairs || input.tables.some(table => postgresTableTransferCreatesTable(table.mode ?? input.mode))) return;
  } else if ([...mysqlDataTransferTableContents(full.configuration).values()].some(mode => !isMysqlDataTransferExistingTableMode(mode))) return;
  const selected = projectExistingTables(full, pairs);
  if (selected?.kind !== 'postgres_batch' || pairs.length !== 1) return selected;
  const configuration = singlePostgresTransfer(selected.configuration);
  return configuration && { kind: 'postgres', configuration };
}

/** 按原顺序裁剪已有表及其逐表选项。混合方案不携带建表依赖，单表 PostgreSQL 草稿仍须通过单表契约。 */
export function projectExistingTables(full: SplitSource, pairs: TransferPairName[], target?: CompareScope): SplitSource | undefined {
  if (!pairs.length || new Set(pairs.map(pair => pair.source)).size !== pairs.length) return;
  if (full.kind === 'sqlite') {
    const { targetConnectionId, copy } = full.configuration;
    if (target && target.database !== 'main') return;
    const tables = splitEntries(copy.tables, pairs, table => table.source);
    if (!tables.length || tables.some((table, i) => table.name !== pairs[i].target || !writesExistingSqliteTables(table.mode ?? copy.mode))) return;
    const configuration = sqliteTableTransferConfigurationSchema.safeParse({ targetConnectionId: target?.connectionId ?? targetConnectionId,
      copy: { sourceConnectionId: copy.sourceConnectionId, mode: copy.mode, tables } }).data;
    return configuration && { kind: 'sqlite', configuration };
  }
  if (full.kind === 'postgres_batch') {
    const batch = full.configuration;
    const tables = splitEntries(batch.tables, pairs, table => table.source);
    if (!tables.length || tables.some((table, i) => table.target !== pairs[i].target || postgresTableTransferCreatesTable(table.mode ?? batch.mode))) return;
    const draft = { source: batch.source, target: target ?? batch.target, mode: batch.mode, tables };
    if (tables.length === 1) return singlePostgresTransfer(draft) && { kind: 'postgres_batch', configuration: structuredClone(draft) };
    const configuration = postgresTableTransferBatchConfigurationSchema.safeParse(draft).data;
    return configuration && { kind: 'postgres_batch', configuration };
  }
  const input = full.configuration;
  const modes = mysqlDataTransferTableContents(input);
  const tables = splitEntries(input.tables, pairs, name => name);
  const targets = mysqlDataTransferTargetNames(input);
  if (!tables.length || pairs.some(pair => targets.get(pair.source) !== pair.target || !isMysqlDataTransferExistingTableMode(modes.get(pair.source)))) return;
  // 各类覆盖项独立存放，必须按源表同步裁剪。空列表按配置契约省略。
  const kept = new Set(tables);
  function subset<T extends { table: string }>(items?: T[]) {
    const selected = items?.filter(item => kept.has(item.table));
    return selected?.length ? selected : undefined;
  }
  const tableNames = input.tableNames?.filter(item => kept.has(item.source));
  const configuration = mysqlDataTransferConfigurationSchema.safeParse({
    source: input.source, target: target ?? input.target, content: input.content, tables,
    tableNames: tableNames?.length ? tableNames : undefined, tableContents: subset(input.tableContents),
    mappings: subset(input.mappings), sourceFilters: subset(input.sourceFilters), targetFilters: subset(input.targetFilters),
  }).data;
  return configuration && { kind: 'mysql', configuration };
}
