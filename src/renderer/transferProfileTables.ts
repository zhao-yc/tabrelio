import type { CompareScope } from '../shared/dataCompareBatch';
import { isMysqlDataTransferExistingTableMode, mysqlDataTransferTableContents, mysqlDataTransferTargetNames } from '../shared/mysqlDataTransfer';
import { postgresTableTransferCreatesTable } from '../shared/postgresTableTransfer';
import { foldSqliteCompletionName } from '../shared/sqliteCompletion';
import { writesExistingSqliteTables } from '../shared/sqliteTableCreate';
import { impactMode, type TransferImpact } from './transferBatchImpact';
import type { TransferPairName } from './transferBatchSplit';
import { projectExistingTables, type SplitSource } from './transferSplitProfile';

type Row = Pick<TransferImpact, 'source' | 'target' | 'mode' | 'filtered'>;
type Inventory = { source: CompareScope; target: CompareScope; rows: Row[]; omitted: number; sources: string[] };

/** 展示写入范围和缺失状态即可，不将筛选值、文件路径或连接凭据复制到表格。 */
export function profileTableList(input: SplitSource): Inventory {
  const rows: Row[] = [];
  if (input.kind === 'sqlite') {
    const { copy, targetConnectionId } = input.configuration;
    for (const table of copy.tables) {
      const mode = table.mode ?? copy.mode;
      if (writesExistingSqliteTables(mode)) rows.push({ source: table.source, target: table.name,
        mode: impactMode(mode, !!table.targetFilter), filtered: !!table.sourceFilter });
    }
    return { source: { connectionId: copy.sourceConnectionId, database: 'main' }, target: { connectionId: targetConnectionId, database: 'main' },
      rows, omitted: copy.tables.length - rows.length + (copy.views?.length ?? 0), sources: copy.tables.map(table => table.source) };
  }
  if (input.kind === 'postgres_batch') {
    const { source, target, tables, mode, views } = input.configuration;
    for (const table of tables) {
      const write = table.mode ?? mode;
      if (!postgresTableTransferCreatesTable(write)) rows.push({ source: table.source, target: table.target,
        mode: impactMode(write, table.replacement?.scope === 'filtered'), filtered: !!table.sourceFilter });
    }
    return { source, target, rows, omitted: tables.length - rows.length + (views?.length ?? 0), sources: tables.map(table => table.source) };
  }
  const plan = input.configuration;
  const targets = mysqlDataTransferTargetNames(plan), contents = mysqlDataTransferTableContents(plan);
  const filtered = new Set(plan.sourceFilters?.map(item => item.table));
  for (const source of plan.tables) {
    const mode = contents.get(source);
    if (isMysqlDataTransferExistingTableMode(mode)) rows.push({ source, target: targets.get(source)!, mode: impactMode(mode), filtered: filtered.has(source) });
  }
  return { source: plan.source, target: plan.target, rows, omitted: plan.tables.length - rows.length + (plan.views?.length ?? 0), sources: plan.tables };
}

/** 目标换到来源库时，连本次未勾选的来源也不能覆盖，否则后续载入原方案可能读取已改写的数据。 */
export function profileTableConflicts(kind: SplitSource['kind'], inventory: Inventory, target: CompareScope) {
  const key = kind === 'sqlite' ? foldSqliteCompletionName : kind === 'mysql' ? (name: string) => name.toLowerCase() : (name: string) => name;
  const same = inventory.source.connectionId === target.connectionId && key(inventory.source.database) === key(target.database);
  const sources = new Set(same ? inventory.sources.map(key) : []);
  return (name: string) => sources.has(key(name));
}

export function selectProfileTables(full: SplitSource, pairs: TransferPairName[], target: CompareScope) {
  const conflict = profileTableConflicts(full.kind, profileTableList(full), target);
  if (pairs.some(pair => conflict(pair.target))) return;
  return projectExistingTables(full, pairs, target);
}
