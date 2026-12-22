import type { ReactNode } from 'react';
import { dataCompareBatchConfigurationSchema, type ComparePair, type ComparePairEndpoints, type DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { sqliteCompareCondition } from '../shared/dataComparePairFilter';
import { mysqlDataTransferConfigurationSchema, type MysqlDataTransferConfiguration, type MysqlDataTransferFieldMapping } from '../shared/mysqlDataTransfer';
import { postgresTableTransferBatchConfigurationSchema, postgresTableTransferConfigurationSchema,
  type PostgresTableTransferBatchConfiguration, type PostgresTableTransferConfiguration } from '../shared/postgresTableTransfer';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import { sqliteTableTransferConfigurationSchema, type SqliteTableTransferConfiguration } from '../shared/sqliteTableCreate';
import { sqliteOutboundTransferConfigurationSchema, type SqliteOutboundTransferConfiguration } from '../shared/sqliteOutboundTransferProfiles';
import type { SqliteNetworkCompareInput, SqliteNetworkCompareScope } from '../shared/sqliteNetworkCompare';
import type { DataCompareMapping } from '../shared/dataCompareMapping';
import type { CompareIndexKey } from './dataCompareFields';
import { keyedTransferZh as keyedText } from './locales/dataCompareBatch.zh-CN';
import { sqliteNetworkImportDraftSchema, sqliteNetworkSourceWithFilter, type SqliteNetworkImportDraft } from '../shared/sqliteNetworkImportProfiles';

/** 从对象列表直接打开时尚无显式配对，须根据当前目录匹配同名字段。此类型只用于渲染层。 */
type ByName<T> = T extends unknown ? Omit<T, 'mapping' | 'conflict'> & { mapping?: never; conflict?: never } : never;
export type SqliteOutboundStart = SqliteOutboundTransferConfiguration | ByName<SqliteOutboundTransferConfiguration>;
export type SqliteInboundStart = SqliteNetworkImportDraft | ByName<SqliteNetworkImportDraft>;

export type ComparedTransferDraft =
  | { family: 'sqlite'; configuration: SqliteTableTransferConfiguration }
  | { family: 'mysql'; configuration: MysqlDataTransferConfiguration }
  | { family: 'postgresql'; configuration: PostgresTableTransferConfiguration }
  | { family: 'postgresql-batch'; configuration: PostgresTableTransferBatchConfiguration }
  | { family: 'sqlite-outbound'; configuration: SqliteOutboundStart }
  | { family: 'sqlite-inbound'; configuration: SqliteInboundStart };
export type ComparedSqliteTransferDraft = Extract<ComparedTransferDraft, { family: 'sqlite-outbound' | 'sqlite-inbound' }>;
export type RenderComparedTransfer = (draft: ComparedTransferDraft, back: () => void) => ReactNode;

function postgresName(value: string) {
  const relation = postgresRelationName(value);
  return postgresIdentifier(relation.schema) + '.' + postgresIdentifier(relation.name);
}

function networkSourceFilter(filter?: ComparePair['filter']) {
  return filter && 'text' in filter ? { mode: 'all' as const, rules: [{ column: filter.column, operator: 'CONTAINS' as const, value: filter.text }] } : undefined;
}

export type ComparedTransferKey = { pair: ComparePair; key: CompareIndexKey; mode?: ComparedWriteMode; sourceNames?: string[] };
export type ComparedWriteMode = 'merge' | 'update-existing' | 'skip-existing';
type KeyPlan = { mode: ComparedWriteMode; rows: ComparedTransferKey[] };
const mysqlModes = { merge: 'merge', 'update-existing': 'updateExisting', 'skip-existing': 'insertMissing' } as const;

/** MySQL 传输按完整来源目录核对字段变化。未参与比较投影的列须显式跳过，不能默认恢复其同名配对。 */
export function mysqlComparedFields(fields: MysqlDataTransferFieldMapping['fields'], sourceNames: string[]) {
  const configured = new Map(fields.map(field => [field.source, field.target]));
  const names = new Set(sourceNames);
  if (names.size !== sourceNames.length || configured.size !== fields.length || fields.some(field => !names.has(field.source)))
    throw Error(keyedText.missing);
  return sourceNames.map(source => ({ source, target: configured.get(source) ?? null }));
}

/** 比较可以按任意字段配对，写入只能领取目标完整键。默认比较要求两侧主键同名，不能自行改选业务键。 */
export function resolveComparedTransferKey(pair: ComparePair, sourcePrimary: string[], keys: CompareIndexKey[]): ComparedTransferKey {
  const names = pair.mapping ? pair.mapping.filter(field => field.key).map(field => field.target) : sourcePrimary;
  const matches = keys.filter(key => (pair.mapping || key.primary) && key.columns.length === names.length &&
    new Set(key.columns).size === names.length && names.every(name => key.columns.includes(name)));
  const primary = matches.find(key => key.primary);
  if (!names.length || new Set(names).size !== names.length || !matches.length) {
    throw Error(pair.mapping ? keyedText.noIndex(names) : keyedText.noPrimary);
  }
  if (!primary && matches.length > 1) throw Error(keyedText.ambiguous);
  return { pair, key: primary ?? matches[0] };
}

/** 只带入来源筛选和配对，目标核对条件不能充当传输写入或删除范围。按键草稿必须逐对绑定本次读取结果。 */
export function comparedTransferDraft(input: DataCompareBatchConfiguration, plan?: KeyPlan): ComparedTransferDraft {
  const { family, source, target, pairs } = input;
  if (plan && (plan.rows.length !== pairs.length || pairs.some((pair, i) => plan.rows[i]?.pair !== pair))) throw Error(keyedText.stale);
  // 单表没有独立的覆盖入口，缩小清单后须把该表最终选定的方式提升为草稿方式。
  const mode = plan ? (pairs.length === 1 ? plan.rows[0].mode ?? plan.mode : plan.mode) : 'append';
  // 明确选择和跟随默认值是两种设置，即便当前值相同，更改草稿默认方式后也不能混用。
  const override = (i: number) => pairs.length > 1 ? plan?.rows[i].mode : undefined;
  function namedKey(i: number) {
    const key = plan?.rows[i].key;
    // SQLite 行号主键没有索引名。MySQL 显式配对需绑定 PRIMARY，避免误用来源主键。
    if (!key || key.primary && (family === 'sqlite' || !pairs[i].mapping)) return {};
    return { matchKey: { name: key.name, columns: key.columns } };
  }
  if (family === 'sqlite') {
    return { family, configuration: sqliteTableTransferConfigurationSchema.parse({ targetConnectionId: target.connectionId,
      copy: { sourceConnectionId: source.connectionId, mode, tables: pairs.map((pair, i) => ({
        ...namedKey(i), ...(override(i) && { mode: override(i) }),
        source: pair.source, name: pair.target, columns: pair.mapping?.map(({ source, target: name }) => ({ source, name })),
        sourceFilter: pair.filter && sqliteCompareCondition({ column: pair.filter.column, value: pair.filter.value }),
      })) },
    }) };
  }
  if (family === 'mysql') {
    const mappings = pairs.flatMap((pair, i) => {
      if (!pair.mapping) return [];
      const names = plan?.rows[i].sourceNames;
      const fields = pair.mapping.map(({ source, target }) => ({ source, target }));
      return [{ table: pair.source, ...namedKey(i), fields: names ? mysqlComparedFields(fields, names) : fields }];
    });
    const tableContents = pairs.flatMap((pair, i) => {
      const selected = override(i);
      return selected ? [{ table: pair.source, content: mysqlModes[selected] }] : [];
    });
    const tableNames = pairs.filter(pair => pair.source !== pair.target).map(({ source, target }) => ({ source, target }));
    const sourceFilters = pairs.flatMap(pair => {
      const filter = networkSourceFilter(pair.filter);
      return filter ? [{ table: pair.source, filterMode: filter.mode, filters: filter.rules }] : [];
    });
    return { family, configuration: mysqlDataTransferConfigurationSchema.parse({ source, target, content: mode === 'append' ? mode : mysqlModes[mode], tables: pairs.map(pair => pair.source),
      ...(tableContents.length && { tableContents }),
      mappings: mappings.length ? mappings : undefined, tableNames: tableNames.length ? tableNames : undefined,
      sourceFilters: sourceFilters.length ? sourceFilters : undefined,
    }) };
  }
  const tables = pairs.map((pair, i) => ({ source: postgresName(pair.source), target: postgresName(pair.target),
    ...(override(i) && { mode: override(i) }),
    mapping: pair.mapping?.map(field => ({ ...field, key: !!plan && field.key })), sourceFilter: networkSourceFilter(pair.filter),
  }));
  if (tables.length === 1) {
    const [table] = tables;
    return { family, configuration: postgresTableTransferConfigurationSchema.parse({ source: { ...source, table: table.source },
      target: { ...target, table: table.target }, mode, mapping: table.mapping, sourceFilter: table.sourceFilter }) };
  }
  return { family: 'postgresql-batch', configuration: postgresTableTransferBatchConfigurationSchema.parse({ source, target, mode, tables }) };
}

export function singleTransferBatch(family: DataCompareBatchConfiguration['family'], { source, target, mapping, filter }: ComparePairEndpoints) {
  return dataCompareBatchConfigurationSchema.parse({ family,
    source: { connectionId: source.connectionId, database: source.database }, target: { connectionId: target.connectionId, database: target.database },
    pairs: [{ source: source.table, target: target.table, mapping, filter }],
  });
}

export function comparedSingleTransfer(family: DataCompareBatchConfiguration['family'], pair: ComparePairEndpoints) {
  return comparedTransferDraft(singleTransferBatch(family, pair));
}

/** 左侧 SQLite 条件限定来源。匹配键与右侧条件只用于比较，草稿仍由用户选择写入方式。 */
export function comparedSqliteOutboundTransfer(scope: SqliteNetworkCompareScope, mapping: DataCompareMapping,
  filter?: NonNullable<SqliteNetworkCompareInput['filters']>['sqlite']): ComparedTransferDraft {
  if (scope.sqliteSide !== 'source') throw Error('当前比较方向需要 SQLite 作为传输来源');
  const { connectionId, database, table } = scope.network;
  return { family: 'sqlite-outbound', configuration: sqliteOutboundTransferConfigurationSchema.parse({
    dialect: 'family' in scope.network ? 'mysql' : 'postgresql',
    source: { ...scope.sqlite, ...(filter ?? { mode: 'and', filters: [] }) }, target: { connectionId, database, table },
    mapping: mapping.map(({ source, target }) => ({ source, target })),
  }) };
}

/** 保留网络库的完整来源表达式，SQLite 目标侧筛选不参与导入。转换类型由导入检查补齐。 */
export function comparedSqliteInboundTransfer(scope: SqliteNetworkCompareScope, mapping: DataCompareMapping,
  filter?: NonNullable<SqliteNetworkCompareInput['filters']>['network']): ComparedTransferDraft {
  if (scope.sqliteSide !== 'target') throw Error('当前比较方向需要 SQLite 作为传输目标');
  return { family: 'sqlite-inbound', configuration: sqliteNetworkImportDraftSchema.parse({
    source: sqliteNetworkSourceWithFilter(scope.network, filter), target: scope.sqlite,
    mapping: mapping.map(({ source, target }) => ({ source, target })),
  }) };
}
