import { mysqlDataTransferConfigurationSchema, mysqlDataTransferTableContents, mysqlDataTransferTargetNames,
  isMysqlDataTransferExistingTableMode, type MysqlDataTransferConfiguration } from '../shared/mysqlDataTransfer';
import { postgresTableTransferBatchConfigurationSchema, postgresTableTransferConfigurationSchema, postgresTableTransferCreatesTable,
  type PostgresTableTransferBatchConfiguration, type PostgresTableTransferConfiguration } from '../shared/postgresTableTransfer';
import { sqliteTableTransferConfigurationSchema, writesExistingSqliteTables, type SqliteTableTransferConfiguration } from '../shared/sqliteTableCreate';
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
  if (!pairs.length || new Set(pairs.map(pair => pair.source)).size !== pairs.length) return;
  if (full.kind === 'sqlite') {
    const { targetConnectionId, copy } = full.configuration;
    if (copy.views || copy.parentTables || copy.includeTriggers || pairs.length >= copy.tables.length ||
      copy.tables.some(table => !writesExistingSqliteTables(table.mode ?? copy.mode))) return;
    const tables = splitEntries(copy.tables, pairs, table => table.source);
    if (!tables.length || tables.some((table, i) => table.name !== pairs[i].target)) return;
    const configuration = sqliteTableTransferConfigurationSchema.safeParse({ targetConnectionId,
      copy: { sourceConnectionId: copy.sourceConnectionId, mode: copy.mode, tables } }).data;
    return configuration && { kind: 'sqlite', configuration };
  }
  if (full.kind === 'postgres_batch') {
    const batch = full.configuration;
    if (batch.views || batch.parentPairs || batch.viewReferencePairs || pairs.length >= batch.tables.length ||
      batch.tables.some(table => postgresTableTransferCreatesTable(table.mode ?? batch.mode))) return;
    const tables = splitEntries(batch.tables, pairs, table => table.source);
    if (!tables.length || tables.some((table, i) => table.target !== pairs[i].target)) return;
    const draft = { source: batch.source, target: batch.target, mode: batch.mode, tables };
    if (tables.length === 1) {
      const configuration = singlePostgresTransfer(draft);
      return configuration && { kind: 'postgres', configuration };
    }
    const configuration = postgresTableTransferBatchConfigurationSchema.safeParse(draft).data;
    return configuration && { kind: 'postgres_batch', configuration };
  }
  const input = full.configuration;
  if (input.views || pairs.length >= input.tables.length ||
    [...mysqlDataTransferTableContents(input).values()].some(mode => !isMysqlDataTransferExistingTableMode(mode))) return;
  const tables = splitEntries(input.tables, pairs, name => name);
  const targets = mysqlDataTransferTargetNames(input);
  if (!tables.length || pairs.some(pair => targets.get(pair.source) !== pair.target)) return;
  // 各类覆盖项独立存放，必须按源表同步裁剪。空列表按配置契约省略。
  const kept = new Set(tables);
  function subset<T extends { table: string }>(items?: T[]) {
    const selected = items?.filter(item => kept.has(item.table));
    return selected?.length ? selected : undefined;
  }
  const tableNames = input.tableNames?.filter(item => kept.has(item.source));
  const configuration = mysqlDataTransferConfigurationSchema.safeParse({
    source: input.source, target: input.target, content: input.content, tables,
    tableNames: tableNames?.length ? tableNames : undefined, tableContents: subset(input.tableContents),
    mappings: subset(input.mappings), sourceFilters: subset(input.sourceFilters), targetFilters: subset(input.targetFilters),
  }).data;
  return configuration && { kind: 'mysql', configuration };
}
