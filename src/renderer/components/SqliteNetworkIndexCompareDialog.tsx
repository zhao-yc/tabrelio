import { useEffect, useMemo, useRef, useState } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import type { DataCompareMapping } from '../../shared/dataCompareMapping';
import { sqliteIndexesLimits, type SqliteIndexesInspectOutput, type SqliteIndexesTarget } from '../../shared/sqliteIndexes';
import type { SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import type { SqliteNetworkIndexCatalogue } from '../../shared/sqliteNetworkStructure';
import { tableIndexPatchLimits } from '../../shared/tableIndexPatches';
import type { TableIndexPatchTarget } from '../../shared/tableIndexTasks';
import { postgresDataCompareZh } from '../../shared/postgresDataCompare';
import { structureCompareReportFormat, type StructureCompareReport } from '../../shared/structureCompareReport';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteNetworkIndexesZh as text, sqliteNetworkStructureZh as structureText } from '../locales/sqliteNetworkStructure.zh-CN';
import { assertSqliteIndexesTargetAvailable } from '../sqliteIndexesAvailability';
import { compareSqliteNetworkIndexes, sqliteIndexCatalogueKey, type SqliteNetworkIndexChange, type SqliteNetworkIndexRow } from '../sqliteNetworkIndexes';
import { useWorkspace } from '../store';
import { structureReportEndpoint } from '../structureCompareReport';
import { SqliteIndexesDialog, sqliteIndexesServices, type SqliteIndexesSelection, type SqliteIndexesServices } from './SqliteIndexesDialog';
import { SqliteNetworkIndexSyncDialog } from './SqliteNetworkIndexSyncDialog';
import { StructureCompareReportExport } from './StructureCompareReportExport';
import { ErrorBox, Modal } from './ui';

type Result = { local: SqliteIndexesInspectOutput; network: SqliteNetworkIndexCatalogue; versions: string };
type Draft = { kind: 'sqlite'; target: SqliteIndexesTarget; version: number; selection: SqliteIndexesSelection; services: SqliteIndexesServices }
  | { kind: 'network'; target: TableIndexPatchTarget; changes: SqliteNetworkIndexChange[]; editStamp: string };

export function SqliteNetworkIndexCompareDialog({ scope, mapping, connections, onClose, onDirtyChange, onIndexFinished, onNetworkApplied }: {
  scope: SqliteNetworkCompareScope; mapping: DataCompareMapping; connections: readonly ConnectionProfile[];
  onClose(): void; onDirtyChange(dirty: boolean): void;
  onIndexFinished(target: SqliteIndexesTarget, version: number, verified: boolean): void;
  onNetworkApplied(target: TableIndexPatchTarget, verified: boolean): void;
}) {
  const { sqlite, network, sqliteSide } = scope, inbound = sqliteSide === 'target';
  const family = 'family' in network ? 'mysql' : 'postgresql';
  const [result, setResult] = useState<Result>(), [draft, setDraft] = useState<Draft>();
  const [selected, setSelected] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const alive = useRef(false), active = useRef<{ local: string; network: string; cancelled: boolean }>(undefined);
  const versionKey = (versions: Record<string, number>) => JSON.stringify([versions[sqlite.connectionId] ?? 0, versions[network.connectionId] ?? 0]);
  const versions = useWorkspace(state => versionKey(state.connectionVersions));
  const currentVersions = () => versionKey(useWorkspace.getState().connectionVersions);
  const stale = !!result && result.versions !== versions;
  const [left, right] = (inbound ? [network, sqlite] : [sqlite, network]).map(endpoint => structureReportEndpoint(endpoint, connections));
  const { rows, mappingError } = useMemo(() => {
    try { return { rows: result && !stale ? compareSqliteNetworkIndexes(result.local, result.network, sqliteSide, mapping, family) : [], mappingError: '' }; }
    catch (reason) { return { rows: [], mappingError: errorMessage(reason) }; }
  }, [result, stale, sqliteSide, mapping, family]);
  const selectionName = (row: SqliteNetworkIndexRow) => inbound ? (row.network ?? row.sqlite)?.name : (row.sqlite ?? row.network)?.name;
  const actionCount = (row: SqliteNetworkIndexRow) => inbound ? row.actions?.length ?? 0
    : row.networkChange ? family === 'postgresql' && row.networkChange.kind === 'replace' ? 2 : 1 : 0;
  const actionLimit = inbound ? sqliteIndexesLimits.actions : family === 'postgresql' ? 16 : tableIndexPatchLimits.patches;
  const selectedRows = rows.filter(row => actionCount(row) && selected.includes(selectionName(row) ?? ''));
  const usedActions = selectedRows.reduce((count, row) => count + actionCount(row), 0);

  async function read() {
    if (active.current) return;
    const task = { local: uid(), network: uid(), cancelled: false }, at = currentVersions();
    active.current = task; setBusy(true); setError(''); setResult(undefined); setSelected([]);
    try {
      const [local, remote] = await Promise.allSettled([
        sqliteIndexesServices.inspect({ ...sqlite, includeStructure: true, taskId: task.local }),
        invoke('sqlite.networkIndexes.inspect', { ...scope, taskId: task.network }),
      ]);
      if (local.status === 'fulfilled') await sqliteIndexesServices.release({ catalogueId: local.value.catalogueId });
      if (!alive.current || task.cancelled) return;
      if (at !== currentVersions()) throw Error(structureText.routesChanged);
      if (local.status === 'rejected') throw local.reason;
      if (remote.status === 'rejected') throw remote.reason;
      setResult({ local: local.value, network: remote.value, versions: at });
    } catch (reason) { if (alive.current && !task.cancelled) setError(errorMessage(reason)); }
    finally { active.current = undefined; if (alive.current) setBusy(false); }
  }

  function cancel() {
    const task = active.current;
    if (!task || task.cancelled) return;
    task.cancelled = true;
    void Promise.allSettled([sqliteIndexesServices.cancel(task.local), invoke('sqlite.compareData.cancel', { taskId: task.network })]);
  }

  useEffect(() => {
    alive.current = true;
    let open = true;
    queueMicrotask(() => { if (open) void read(); });
    return () => { open = false; alive.current = false; cancel(); };
  }, []);

  function captureReport(): StructureCompareReport {
    if (!result || result.versions !== currentVersions() || mappingError) throw Error(structureText.routesChanged);
    const dialect = connections.find(profile => profile.id === network.connectionId)?.dialect;
    if (dialect !== 'mysql' && dialect !== 'mariadb' && dialect !== 'postgresql') throw Error(structureText.routesChanged);
    return { format: structureCompareReportFormat, version: 1, engine: 'sqlite-network', scope: 'indexes', source: left, target: right,
      sqliteNetwork: { sqliteSide, networkDialect: dialect }, coverage: { comparable: true, same: rows.filter(row => row.status === 'same').length,
        ignored: [...text.ignored], ignoredFragments: [] }, differences: rows.flatMap(row => {
        if (row.status === 'same') return [];
        const [source, target] = inbound ? [row.network, row.sqlite] : [row.sqlite, row.network];
        const fragment = (index: NonNullable<typeof source>) => ({ definition: 'definition' in index ? index.definition : index.sql });
        return [{ category: 'indexes', name: (source ?? target)!.name,
          status: row.status === 'review' ? 'unknown' : !target ? 'added' : !source ? 'removed' : 'changed',
          ...(source ? { source: fragment(source) } : {}), ...(target ? { target: fragment(target) } : {}),
          ...(row.status === 'review' ? { blocked: text.manual } : {}) }];
      }) };
  }

  function prepare() {
    if (!result || result.versions !== currentVersions() || busy || !usedActions || usedActions > actionLimit) return;
    if (!inbound) {
      if (!result.network.editStamp) return;
      const changes = selectedRows.flatMap(row => row.networkChange ? [row.networkChange] : []);
      const { connectionId, database, table } = network;
      setDraft({ kind: 'network', target: { connectionId, database, table }, changes, editStamp: result.network.editStamp });
      return;
    }
    try {
      const workspace = useWorkspace.getState();
      assertSqliteIndexesTargetAvailable(sqlite, workspace);
      const baseline = sqliteIndexCatalogueKey(result.local);
      const selection = selectedRows.flatMap(row => row.actions ? [{
        label: row.sqlite ? row.network ? text.replace(row.sqlite.name) : text.removal(row.sqlite.name) : text.addition(row.network!.name),
        actions: row.actions,
      }] : []);
      setDraft({ kind: 'sqlite', target: { ...sqlite }, version: workspace.connectionVersions[sqlite.connectionId] ?? 0, selection,
        services: { ...sqliteIndexesServices,
          async inspect(input) {
            const latest = await sqliteIndexesServices.inspect({ ...input, includeStructure: true });
            if (sqliteIndexCatalogueKey(latest) !== baseline) {
              await sqliteIndexesServices.release({ catalogueId: latest.catalogueId });
              throw Error(text.targetChanged);
            }
            return latest;
          },
          cancel: taskId => Promise.all([invoke('sqlite.compareData.cancel', { taskId }), sqliteIndexesServices.cancel(taskId)]),
        },
      });
    } catch (reason) { setError(errorMessage(reason)); }
  }

  if (draft?.kind === 'network' && result) return <SqliteNetworkIndexSyncDialog target={draft.target} family={family}
    editStamp={draft.editStamp} changes={draft.changes}
    assertCurrent={() => { if (result.versions !== currentVersions()) throw Error(structureText.routesChanged); }}
    verifySource={async () => {
      const latest = await sqliteIndexesServices.inspect({ ...sqlite, includeStructure: true, taskId: uid() });
      await sqliteIndexesServices.release({ catalogueId: latest.catalogueId });
      if (sqliteIndexCatalogueKey(latest) !== sqliteIndexCatalogueKey(result.local)) throw Error(text.sqliteSourceChanged);
    }} verifyTarget={async () => {
      const latest = await invoke('sqlite.networkIndexes.inspect', { ...scope, taskId: uid() });
      if (latest.fingerprint !== result.network.fingerprint || latest.editStamp !== draft.editStamp) throw Error(text.networkTargetChanged);
    }} onDirtyChange={onDirtyChange} onApplied={verified => onNetworkApplied(draft.target, verified && result.versions === currentVersions())}
    onClose={() => { setDraft(undefined); void read(); }}/>;

  if (draft?.kind === 'sqlite' && result) return <SqliteIndexesDialog target={draft.target} targetVersion={draft.version} services={draft.services}
    selection={draft.selection} beforeWriteCheck={async taskId => {
      if (result.versions !== currentVersions()) throw Error(structureText.routesChanged);
      assertSqliteIndexesTargetAvailable(sqlite, useWorkspace.getState());
      const latest = await invoke('sqlite.networkIndexes.inspect', { ...scope, taskId });
      if (result.versions !== currentVersions()) throw Error(structureText.routesChanged);
      if (latest.fingerprint !== result.network.fingerprint) throw Error(text.sourceChanged);
      assertSqliteIndexesTargetAvailable(sqlite, useWorkspace.getState());
    }} onDirtyChange={onDirtyChange} onApplied={(outcome, version) => onIndexFinished(outcome.target, version,
      outcome.outcome === 'committed' && outcome.fact.commitAcknowledged && outcome.definitionVerified === true)}
    onExecutionUncertain={() => onIndexFinished(draft.target, draft.version, false)} onClose={() => { setDraft(undefined); void read(); }}/>;

  return <Modal title={text.title} wide onClose={() => { if (!active.current) onClose(); }}>
    <div className="modal-content sqlite-data-compare">
      <div className="sqlite-data-compare-pair"><strong>{postgresDataCompareZh.source} · {left.connection} / {left.database} / {left.table}</strong>
        <strong>{postgresDataCompareZh.target} · {right.connection} / {right.database} / {right.table}</strong></div>
      <p>{text.coverage}</p><p>{inbound && result?.local.readOnly ? text.readOnly : !inbound && result && !result.network.editStamp ? text.networkReadOnly : text.scope}</p>
      {busy && <p role="status">{text.loading}</p>}
      <ErrorBox message={error || mappingError || (stale ? structureText.routesChanged : '')}/>
      {result && !stale && !mappingError && (rows.length ? <table aria-label={text.index}>
        <thead><tr><th>{text.index}</th><th>{text.status}</th><th>{text.select}</th></tr></thead>
        <tbody>{rows.map(row => {
          const name = (inbound ? row.network?.name ?? row.sqlite?.name : row.sqlite?.name ?? row.network?.name)!;
          const onlySource = row.status === (inbound ? 'networkOnly' : 'sqliteOnly');
          const onlyTarget = row.status === (inbound ? 'sqliteOnly' : 'networkOnly');
          const status = row.status === 'same' ? text.same : row.status === 'changed' ? text.changed : row.status === 'review' ? text.manual
            : onlySource ? text.sourceOnly : text.targetOnly;
          const eligible = actionCount(row), choice = selectionName(row);
          const checked = !!choice && selected.includes(choice);
          const uniqueness = row.sqlite && row.network && row.sqlite.unique !== row.network.unique ? text.uniquenessDiffers
            : (row.sqlite ?? row.network)?.unique ? text.unique : undefined;
          return <tr key={JSON.stringify([row.sqlite?.name, row.network?.name])}>
            <td><strong>{name}</strong>{uniqueness && <span> · {uniqueness}</span>}<details><summary>{text.definition}</summary>
              {row.network && <pre>{row.network.definition}</pre>}
              {row.sqlite && <pre>{row.sqlite.sql ?? text.automatic}</pre>}
            </details></td>
            <td>{status}{!eligible && (onlySource || onlyTarget || row.status === 'changed') && ` · ${text.manual}`}</td>
            <td>{!!eligible && choice && <label><input type="checkbox" checked={checked} aria-label={onlyTarget ? text.removal(choice) : text.selected(choice)}
              disabled={!checked && usedActions + eligible > actionLimit}
              onChange={event => setSelected(event.target.checked ? [...selected, choice] : selected.filter(value => value !== choice))}/>{onlyTarget && ` ${text.remove}`}</label>}</td>
          </tr>;
        })}</tbody>
      </table> : <p>{text.none}</p>)}
      {result && !stale && !mappingError && <StructureCompareReportExport capture={captureReport} disabled={busy}/>}
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={() => void read()}>{text.read}</button>
      {busy && <button onClick={cancel}>{structureText.cancel}</button>}
      <button className="primary" disabled={busy || stale || !usedActions} onClick={prepare}>{text.preview}</button>
      <button disabled={busy} onClick={onClose}>{text.back}</button>
    </footer>
  </Modal>;
}
