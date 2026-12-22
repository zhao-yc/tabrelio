import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import type { DataCompareMapping as Mapping } from '../../shared/dataCompareMapping';
import type { SqliteColumnsInspectOutput, SqliteColumnsOutcome, SqliteColumnsTarget } from '../../shared/sqliteColumns';
import { sqliteColumnsLimits } from '../../shared/sqliteColumns';
import { tableColumnPatchLimits, type TableColumnPatchTarget } from '../../shared/tableColumnPatches';
import type { SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import type { SqliteNetworkStructureCatalogue } from '../../shared/sqliteNetworkStructure';
import { structureCompareReportFormat, type StructureCompareReport } from '../../shared/structureCompareReport';
import { errorMessage, invoke, uid } from '../lib';
import { postgresDataCompareZh } from '../../shared/postgresDataCompare';
import { sqliteNetworkStructureZh as text } from '../locales/sqliteNetworkStructure.zh-CN';
import { assertSqliteColumnsTargetAvailable } from '../sqliteColumnsAvailability';
import { sqliteColumnStructureKey } from '../sqliteStructureColumnsCompare';
import { compareSqliteNetworkStructure, sqliteNetworkPrimary, sqliteNetworkStructureDifferences, type SqliteNetworkColumnAddition, type SqliteNetworkStructureRow } from '../sqliteNetworkStructure';
import { useWorkspace } from '../store';
import { structureReportEndpoint } from '../structureCompareReport';
import { DataCompareMapping } from './DataCompareMapping';
import { SqliteColumnsDialog, sqliteColumnsServices, type SqliteColumnsServices } from './SqliteColumnsDialog';
import { SqliteNetworkColumnAddDialog } from './SqliteNetworkColumnAddDialog';
import { StructureCompareReportExport } from './StructureCompareReportExport';
import { ErrorBox, Modal } from './ui';
import '../sqliteDataCompare.css';

export type RenderSqliteNetworkStructure = (scope: SqliteNetworkCompareScope, mapping: Mapping, back: () => void, fromData?: boolean) => ReactNode;
type CataloguePair = { sqlite: SqliteColumnsInspectOutput; network: SqliteNetworkStructureCatalogue; versions: string };
type Draft = { additions: NonNullable<SqliteNetworkStructureRow['add']>[]; fingerprint: string; targetVersion: number; services: SqliteColumnsServices };

export function SqliteNetworkStructureDialog({ scope, initialMapping, connections, fromData, onClose, onDirtyChange, onApplied, onUncertain, onNetworkApplied }: {
  scope: SqliteNetworkCompareScope; initialMapping: Mapping; connections: readonly ConnectionProfile[]; fromData?: boolean;
  onClose(): void; onDirtyChange(dirty: boolean): void;
  onApplied(outcome: SqliteColumnsOutcome, version: number): void; onUncertain(target: SqliteColumnsTarget, version: number): void;
  onNetworkApplied(target: TableColumnPatchTarget, verified: boolean): void;
}) {
  const [mapping, setMapping] = useState(initialMapping);
  const [result, setResult] = useState<CataloguePair>();
  const [selected, setSelected] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [networkDraft, setNetworkDraft] = useState<SqliteNetworkColumnAddition[]>();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const alive = useRef(false), active = useRef<{ network: string; sqlite: string; cancelled: boolean }>(undefined);
  const { sqlite, network, sqliteSide } = scope;
  const [source, target] = sqliteSide === 'source' ? [sqlite, network] : [network, sqlite];
  const family = 'family' in network ? 'mysql' : 'postgresql';
  const versionKey = (versions: Record<string, number>) => JSON.stringify([versions[sqlite.connectionId] ?? 0, versions[network.connectionId] ?? 0]);
  const versions = useWorkspace(state => versionKey(state.connectionVersions));
  const currentVersions = () => versionKey(useWorkspace.getState().connectionVersions);
  const stale = !!result && result.versions !== versions;
  const back = fromData ? text.close : text.choose;
  const [left, right] = [structureReportEndpoint(source, connections), structureReportEndpoint(target, connections)];
  let rows: SqliteNetworkStructureRow[] = [], mappingError = '';
  if (result && !stale) try { rows = compareSqliteNetworkStructure(result.sqlite, result.network, sqliteSide, mapping, family); }
  catch (reason) { mappingError = errorMessage(reason); }
  const primary = sqliteNetworkPrimary(rows);
  const canAdd = rows.some(row => row.add || row.networkAdd);
  const selectionLimit = sqliteSide === 'target' ? sqliteColumnsLimits.actions : family === 'mysql' ? tableColumnPatchLimits.patches : 16;

  /** 两侧读取与释放成对进行。任何一侧失效都不交付半份报告。 */
  async function read() {
    if (active.current) return;
    const job = { network: uid(), sqlite: uid(), cancelled: false }, at = currentVersions();
    active.current = job; setBusy(true); setError(''); setResult(undefined); setSelected([]);
    try {
      const [local, remote] = await Promise.allSettled([
        invoke('sqlite.columns.inspect', { ...sqlite, taskId: job.sqlite }),
        invoke('sqlite.networkStructure.inspect', { ...scope, taskId: job.network }),
      ]);
      if (local.status === 'fulfilled') await sqliteColumnsServices.release({ catalogueId: local.value.catalogueId });
      if (!alive.current || job.cancelled) return;
      if (at !== currentVersions()) throw Error(text.routesChanged);
      if (local.status === 'rejected') throw local.reason;
      if (remote.status === 'rejected') throw remote.reason;
      setResult({ sqlite: local.value, network: remote.value, versions: at });
    } catch (reason) { if (alive.current && !job.cancelled) setError(errorMessage(reason)); }
    finally { active.current = undefined; if (alive.current) setBusy(false); }
  }

  function cancel() {
    const job = active.current;
    if (!job || job.cancelled) return;
    job.cancelled = true;
    void Promise.allSettled([invoke('query.cancel', { taskId: job.sqlite }), invoke('sqlite.compareData.cancel', { taskId: job.network })]);
  }

  useEffect(() => {
    alive.current = true;
    // 等待本轮挂载稳定后再读取，避免开发模式先清理再挂载时发出两套检查。
    let open = true;
    queueMicrotask(() => { if (open) void read(); });
    return () => { open = false; alive.current = false; cancel(); };
  }, []);

  function captureReport(): StructureCompareReport {
    if (!result || stale || mappingError) throw Error(text.routesChanged);
    const dialect = connections.find(item => item.id === network.connectionId)?.dialect;
    return { format: structureCompareReportFormat, version: 1, engine: 'sqlite-network', scope: 'columns',
      source: left, target: right, sqliteNetwork: { sqliteSide, networkDialect: dialect === 'mariadb' ? dialect : family },
      differences: sqliteNetworkStructureDifferences(rows), coverage: { comparable: true,
        same: rows.filter(row => !row.changes.length).length, ignored: [...text.ignored], ignoredFragments: [] },
    };
  }

  function prepareDraft() {
    if (!result || busy || stale) return;
    if (sqliteSide === 'source') {
      const additions = rows.flatMap(row => row.networkAdd && selected.includes(row.networkAdd.name) ? [row.networkAdd] : []);
      if (additions.length) setNetworkDraft(additions);
      return;
    }
    const additions = rows.flatMap(row => row.add && selected.includes(row.add.column.name) ? [row.add] : []);
    if (!additions.length) return;
    try {
      assertSqliteColumnsTargetAvailable(sqlite, useWorkspace.getState());
      const baseline = sqliteColumnStructureKey(result.sqlite);
      setDraft({ additions, fingerprint: result.network.fingerprint, targetVersion: useWorkspace.getState().connectionVersions[sqlite.connectionId] ?? 0,
        services: { ...sqliteColumnsServices,
          async inspect(input) {
            const latest = await sqliteColumnsServices.inspect(input);
            if (baseline !== sqliteColumnStructureKey(latest)) {
              await sqliteColumnsServices.release({ catalogueId: latest.catalogueId });
              throw Error(text.targetChanged);
            }
            return latest;
          },
          cancel: taskId => Promise.all([invoke('sqlite.compareData.cancel', { taskId }), sqliteColumnsServices.cancel(taskId)]),
        },
      });
    } catch (reason) { setError(errorMessage(reason)); }
  }

  if (networkDraft && result) {
    const { connectionId, database, table } = network;
    const endpoint = { connectionId, database, table };
    return <SqliteNetworkColumnAddDialog target={endpoint} family={family} additions={networkDraft}
      assertCurrent={() => { if (result.versions !== currentVersions()) throw Error(text.routesChanged); }}
      verifySource={async () => {
        const latest = await sqliteColumnsServices.inspect({ ...sqlite, taskId: uid() });
        await sqliteColumnsServices.release({ catalogueId: latest.catalogueId });
        if (sqliteColumnStructureKey(latest) !== sqliteColumnStructureKey(result.sqlite)) throw Error(text.sqliteSourceChanged);
      }} verifyTarget={async () => {
        const latest = await invoke('sqlite.networkStructure.inspect', { ...scope, taskId: uid() });
        if (latest.fingerprint !== result.network.fingerprint) throw Error(text.networkTargetChanged);
      }} onDirtyChange={onDirtyChange} onApplied={verified => onNetworkApplied(endpoint, verified)}
      onClose={() => { setNetworkDraft(undefined); void read(); }}/>;
  }

  if (draft) return <SqliteColumnsDialog target={sqlite} targetVersion={draft.targetVersion} initialAdditions={draft.additions}
    services={draft.services} beforeWriteCheck={async taskId => {
      assertSqliteColumnsTargetAvailable(sqlite, useWorkspace.getState());
      if (!result || result.versions !== currentVersions()) throw Error(text.routesChanged);
      const latest = await invoke('sqlite.networkStructure.inspect', { ...scope, taskId });
      if (latest.fingerprint !== draft.fingerprint) throw Error(text.sourceChanged);
      assertSqliteColumnsTargetAvailable(sqlite, useWorkspace.getState());
    }} onDirtyChange={onDirtyChange} onApplied={onApplied} onExecutionUncertain={() => onUncertain(sqlite, draft.targetVersion)}
    onClose={() => { setDraft(undefined); void read(); }}/>;

  return <Modal title={text.title} wide onClose={() => { if (!active.current) onClose(); }}>
    <div className="modal-content sqlite-data-compare">
      <div className="sqlite-data-compare-pair"><strong>{postgresDataCompareZh.source} · {left.connection} / {left.database} / {left.table}</strong>
        <strong>{postgresDataCompareZh.target} · {right.connection} / {right.database} / {right.table}</strong></div>
      <p>{text.coverage}</p>
      {sqliteSide === 'target' && result && !result.sqlite.readOnly && <p>{text.addHint}</p>}
      {sqliteSide === 'source' && canAdd && <p>{text.networkAddHint}</p>}
      {busy && <p role="status">{text.loading}</p>}
      <ErrorBox message={error || mappingError || (stale ? text.routesChanged : '')}/>
      {result && !stale && <>
        <DataCompareMapping source={source} target={target} family={sqliteSide === 'source' ? 'sqlite' : family}
          targetFamily={sqliteSide === 'target' ? 'sqlite' : family} mapping={mapping} disabled={busy} showMatchKey={false}
          change={next => { setMapping(next); setSelected([]); }}/>
        {!!rows.length && <>
          <p>{text.primary} · {primary.source.join('，') || text.noPrimary} → {primary.target.join('，') || text.noPrimary}</p>
          <table aria-label={text.fields}>
            <thead><tr><th>{postgresDataCompareZh.source}</th><th>{postgresDataCompareZh.target}</th><th>{text.projection}</th><th>{text.fields}</th>
              {canAdd && <th>{text.add}</th>}</tr></thead>
            <tbody>{rows.map(row => {
              const addition = row.add?.column.name ?? row.networkAdd?.name;
              return <tr key={JSON.stringify([row.source?.name, row.target?.name])}>
              <td>{row.source ? `${row.source.name} · ${row.source.declaredType || '—'}` : '—'}</td>
              <td>{row.target ? `${row.target.name} · ${row.target.declaredType || '—'}` : '—'}</td>
              <td>{row.network?.sqliteType ?? '—'}</td><td>{row.changes.join('、') || text.same}</td>
              {canAdd && <td>{addition && <input type="checkbox" aria-label={text.addField(addition)}
                disabled={selected.length >= selectionLimit && !selected.includes(addition)}
                checked={selected.includes(addition)} onChange={event => {
                  setSelected(event.target.checked ? [...selected, addition] : selected.filter(value => value !== addition));
                }}/>}</td>}
              </tr>;
            })}</tbody>
          </table>
          <StructureCompareReportExport capture={captureReport} disabled={busy}/>
        </>}
      </>}
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={() => void read()}>{text.read}</button>
      {busy && <button onClick={cancel}>{text.cancel}</button>}
      {canAdd && <button className="primary" disabled={busy || !selected.length} onClick={prepareDraft}>
        {sqliteSide === 'source' ? text.openNetworkDraft : text.openDraft}</button>}
      <button disabled={busy} onClick={onClose}>{back}</button>
    </footer>
  </Modal>;
}
