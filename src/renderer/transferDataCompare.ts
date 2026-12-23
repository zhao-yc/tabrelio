import type { ComparePair, CompareScope, DataCompareBatchDraft } from '../shared/dataCompareBatch';
import type { DataCompareMapping } from '../shared/dataCompareMapping';
import { postgresTableTransferCreatesTable, type PostgresTableTransferBatchConfiguration, type PostgresTableTransferBatchPreview,
  type PostgresTableTransferConfiguration, type PostgresTableTransferOutcome } from '../shared/postgresTableTransfer';
import { writesExistingSqliteTables, type SqliteTableCreatePreviewOutput, type SqliteTableTransferConfiguration } from '../shared/sqliteTableCreate';
import { isMysqlDataTransferExistingTableMode, mysqlDataTransferTableContents, mysqlDataTransferTargetNames,
  type MysqlDataTransferConfiguration, type MysqlDataTransferPreview, type MysqlDataTransferResult,
  type MysqlDataTransferRowFilter } from '../shared/mysqlDataTransfer';
import type { TransferImpact } from './transferBatchImpact';
import type { TransferReviewScope } from '../shared/transferCompareScope';
import { comparisonTableName } from './structureDataCompare';

export type { TransferReviewScope } from '../shared/transferCompareScope';
export type TransferReview = DataCompareBatchDraft & { transferScopes: ReadonlyMap<string, TransferReviewScope> };
type ReviewedPair = ComparePair & { transferScope?: TransferReviewScope };

export function postgresTransferReviewScope({ sourceFilter, replacement }: Pick<PostgresTableTransferConfiguration, 'sourceFilter' | 'replacement'>): TransferReviewScope {
  return { family: 'network', range: { sourceFilter, targetRange: replacement?.scope === 'filtered' ? replacement.filter : replacement?.scope === 'all' ? 'all' : 'keys' } };
}

/** 传输的键可能由目标默认推断。只有全部键字段已有配对时，才将它们标记为比较键。 */
export function transferFieldPairs(fields: readonly { source: string; target: string | null }[], keys: readonly string[] = []): DataCompareMapping | undefined {
  const completeKey = keys.every(key => fields.some(field => field.target === key));
  const mapped = fields.flatMap(({ source, target }) => target === null ? [] : [{ source, target, key: completeKey && keys.includes(target) }]);
  return mapped.length ? mapped : undefined;
}

/** 原筛选单独保存在核对工作区，整表比较、方案及写入预览不会继承。 */
export function transferredTableComparison(family: DataCompareBatchDraft['family'], source: CompareScope, target: CompareScope,
  pairs: readonly ReviewedPair[]): TransferReview | undefined {
  if (!pairs.length) return undefined;
  return { family, source: { connectionId: source.connectionId, database: source.database },
    target: { connectionId: target.connectionId, database: target.database },
    pairs: pairs.map(pair => ({ source: comparisonTableName(family, pair.source), target: comparisonTableName(family, pair.target), mapping: pair.mapping })),
    transferScopes: new Map(pairs.flatMap(pair => pair.transferScope ? [[comparisonTableName(family, pair.source), pair.transferScope]] : [])) };
}

/** MySQL 传输按来源表名保存两侧筛选。核对时保留原条件、范围与目标异名配对。 */
function mysqlTransferReviewScope(table: string, content: string | undefined, configuration: MysqlDataTransferConfiguration): TransferReviewScope | undefined {
  const filter = (filters?: MysqlDataTransferRowFilter[]) => {
    const selected = filters?.find(item => item.table === table);
    return selected && { rules: selected.filters, mode: selected.filterMode };
  };
  const targetRange = content === 'replaceRange' ? filter(configuration.targetFilters) : content === 'replace' ? 'all' : 'keys';
  if (!targetRange) return undefined;
  return { family: 'network', range: { sourceFilter: filter(configuration.sourceFilters), targetRange } };
}

/** 提交后使用实际回执，预览阶段只纳入已经存在的目标表。外键排序可能改变顺序，按两端名称绑定。 */
export function mysqlTransferComparison(configuration: MysqlDataTransferConfiguration, preview: MysqlDataTransferPreview,
  written?: MysqlDataTransferResult['tables']) {
  const modes = mysqlDataTransferTableContents(configuration), targets = mysqlDataTransferTargetNames(configuration);
  const configured = new Set(configuration.mappings?.map(mapping => mapping.table));
  const fields = new Map(preview.mappings?.filter(mapping => !written || configured.has(mapping.table)).map(mapping => [mapping.table, mapping]));
  const keys = new Map(preview.merge?.map(table => [table.name, table.keys]));
  const pairs = (written ?? preview.tables).flatMap(table => {
    const source = table.sourceName ?? table.name, mode = table.content ?? modes.get(source);
    if (table.kind === 'view' || targets.get(source) !== table.name ||
      ('rows' in table ? table.rows === null : !isMysqlDataTransferExistingTableMode(mode))) return [];
    const mapping = configured.has(source) || keys.has(table.name) ? fields.get(source) : undefined;
    return [{ source, target: table.name, mapping: mapping && transferFieldPairs(mapping.fields, keys.get(table.name)),
      transferScope: mysqlTransferReviewScope(source, mode, configuration) }];
  });
  return transferredTableComparison('mysql', configuration.source, configuration.target, pairs);
}

/** 预览中的新表尚不可读取。整表替换即使来源为空也要把目标范围交给只读比较。 */
export function sqliteTransferComparison({ copy, targetConnectionId }: SqliteTableTransferConfiguration, committed: boolean,
  rows?: SqliteTableCreatePreviewOutput['transferRows']) {
  const pairs = copy.tables.flatMap(pair => {
    const mode = pair.mode ?? copy.mode;
    if (mode === 'structure' || !committed && !writesExistingSqliteTables(mode)) return [];
    const resolved = rows?.find(row => row.source === pair.source && row.target === pair.name)?.compareFields;
    const mapping = resolved ?? (pair.columns && transferFieldPairs(
      pair.columns.map(({ source, name }) => ({ source, target: name })), pair.matchKey?.columns));
    return [{ source: pair.source, target: pair.name, mapping,
      transferScope: { family: 'sqlite' as const, range: { sourceFilter: pair.sourceFilter,
        targetRange: mode === 'replace' ? pair.targetFilter ?? 'all' as const : 'keys' as const } },
    }];
  });
  return transferredTableComparison('sqlite', { connectionId: copy.sourceConnectionId, database: 'main' },
    { connectionId: targetConnectionId, database: 'main' }, pairs);
}

/** 单表、多表和拆分后仅剩一张表都以预览解析出的目标键为准。 */
export function postgresPreviewComparison(config: PostgresTableTransferBatchConfiguration, preview: Pick<PostgresTableTransferBatchPreview, 'tables'>) {
  return transferredTableComparison('postgresql', config.source, config.target, preview.tables.flatMap(table => {
    const pair = config.tables.find(item => item.source === table.source && item.target === table.target);
    if (!pair || postgresTableTransferCreatesTable(pair.mode ?? config.mode)) return [];
    const fields = pair.mapping ?? table.defaultFields?.map(name => ({ source: name, target: name }));
    return [{ source: pair.source, target: pair.target, mapping: fields && transferFieldPairs(fields, table.merge?.columns),
      transferScope: postgresTransferReviewScope(pair) }];
  }));
}

export function existingImpacts(rows: TransferImpact[]) {
  return rows.filter(row => row.mode !== 'structure' && row.mode !== 'data');
}

/** 只带入当前显示的已有表，按明细顺序核对。任何范围或配对丢失都不能退化为整表比较。 */
export function inspectTransferRows(review: TransferReview, rows: TransferImpact[]) {
  const impacts = new Map<string, TransferImpact>(), scopes = new Map<string, TransferReviewScope>();
  const pairs: ComparePair[] = [];
  for (const row of existingImpacts(rows)) {
    const source = comparisonTableName(review.family, row.source), target = comparisonTableName(review.family, row.target);
    const pair = review.pairs.find(item => item.source === source && item.target === target);
    const scope = review.transferScopes.get(source);
    if (!pair || scopes.has(source) || !scope || scope.family !== (review.family === 'sqlite' ? 'sqlite' : 'network')) return;
    const { sourceFilter, targetRange } = scope.range;
    if (!!sourceFilter !== row.filtered || (row.mode === 'whole' ? targetRange !== 'all' :
      row.mode === 'range' ? typeof targetRange === 'string' : targetRange !== 'keys')) return;
    impacts.set(source, row); scopes.set(source, scope); pairs.push(pair);
  }
  if (pairs.length) return { ...review, pairs, transferScopes: scopes, impacts };
}

export function postgresTransferredTableComparison(source: CompareScope, target: CompareScope, outcome: PostgresTableTransferOutcome,
  mappings: ReadonlyMap<string, DataCompareMapping | undefined>, scopes?: ReadonlyMap<string, TransferReviewScope>): TransferReview | undefined {
  if (outcome.outcome !== 'committed') return undefined;
  return transferredTableComparison('postgresql', source, target, (outcome.transferredObjects ?? [])
    .filter(object => !object.view && object.records !== null)
    .map(object => ({ source: object.source, target: object.target, mapping: mappings.get(object.source), transferScope: scopes?.get(object.source) })));
}
