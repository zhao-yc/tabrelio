import type { ConnectionProfile } from '../shared/contracts';
import type { ComparePairEndpoints, DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { sqliteNetworkCompareScopeSchema, type SqliteNetworkCompareScope } from '../shared/sqliteNetworkCompare';
import { comparedSingleTransfer, type ComparedTransferDraft } from './comparedTableTransfer';
import { comparisonTableBatch, comparisonTableName } from './structureDataCompare';

type Family = DataCompareBatchConfiguration['family'];
type Endpoint = ComparePairEndpoints['source'];
export type SidebarTable = {
  family: Family;
  dialect: ConnectionProfile['dialect'];
  endpoint: Endpoint;
  revision: number;
  connection: string;
  readOnly: boolean;
};
export type SidebarTool = 'data' | 'structure' | 'transfer';
export type SidebarTableRequest =
  | { kind: 'data'; family: Family; pair: ComparePairEndpoints }
  | { kind: 'structure'; family: Family; pair: ComparePairEndpoints }
  | { kind: 'transfer'; draft: ComparedTransferDraft }
  | { kind: 'sqlite-network'; action: 'data' | 'structure'; scope: SqliteNetworkCompareScope }
  | { kind: 'cross'; action: SidebarTool; pair: ComparePairEndpoints & { reverse: boolean } };

/** 标记只保存界面所需的名称和版本，不持有原节点、连接配置、凭据或表数据。 */
export function sidebarTable(profile: ConnectionProfile, database: string, name: string, revision: number): SidebarTable | undefined {
  if (profile.pendingFiles?.length || !database || !name || profile.dialect === 'sqlite' &&
      (database !== 'main' || !profile.sqlite.filePath)) return;
  const family = profile.dialect === 'mariadb' ? 'mysql' : profile.dialect;
  return { family, dialect: profile.dialect, connection: profile.name, revision,
    readOnly: profile.dialect === 'sqlite' && !!profile.sqlite.readOnly,
    endpoint: { connectionId: profile.id, database, table: comparisonTableName(family, name) } };
}

export function currentSidebarTable(table: SidebarTable, state: {
  connections: readonly ConnectionProfile[]; connectionVersions: Record<string, number>;
}) {
  const { connectionId, database, table: name } = table.endpoint;
  const profile = state.connections.find(item => item.id === connectionId);
  if (!profile || profile.dialect !== table.dialect || profile.name !== table.connection ||
      (state.connectionVersions[connectionId] ?? 0) !== table.revision) return false;
  const current = sidebarTable(profile, database, name, table.revision);
  return current?.family === table.family && current.readOnly === table.readOnly;
}

export function sameSidebarTable(left: SidebarTable, right: SidebarTable) {
  const { connectionId, database, table } = left.endpoint;
  return connectionId === right.endpoint.connectionId && database === right.endpoint.database && table === right.endpoint.table;
}

/** 连接、库、表始终分开传递。复用工具原有合同，目标是只读 SQLite 时仍允许查看差异。 */
export function sidebarTableRequest(left: SidebarTable, right: SidebarTable, action: SidebarTool): SidebarTableRequest | undefined {
  if (sameSidebarTable(left, right) || action === 'transfer' && right.readOnly) return;
  const source = left.endpoint, target = right.endpoint;
  if (left.family === right.family) {
    const family = left.family;
    const batch = comparisonTableBatch(family, source, target, [{ source: source.table, target: target.table }]);
    if (!batch) return;
    if (action !== 'transfer') return { kind: action, family, pair: { source, target } };
    return { kind: action, draft: comparedSingleTransfer(family, { source, target }) };
  }
  if (left.family !== 'sqlite' && right.family !== 'sqlite')
    return { kind: 'cross', action, pair: { source, target, reverse: left.family === 'mysql' } };
  const outbound = left.family === 'sqlite';
  const remote = outbound ? right : left;
  const scope = sqliteNetworkCompareScopeSchema.safeParse({
    sqliteSide: outbound ? 'source' : 'target', sqlite: outbound ? source : target,
    network: remote.family === 'mysql' ? { ...remote.endpoint, family: 'mysql' } : remote.endpoint,
  }).data;
  if (!scope) return;
  if (action !== 'transfer') return { kind: 'sqlite-network', action, scope };
  if (!outbound) return { kind: action, draft: { family: 'sqlite-inbound', configuration: { source: scope.network, target: scope.sqlite } } };
  const route = { source: { ...scope.sqlite, mode: 'and' as const, filters: [] }, target };
  return { kind: action, draft: { family: 'sqlite-outbound', configuration: 'family' in scope.network
    ? { ...route, dialect: 'mysql' } : { ...route, dialect: 'postgresql' } } };
}
