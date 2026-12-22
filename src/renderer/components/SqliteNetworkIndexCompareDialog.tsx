import { useEffect, useMemo, useRef, useState } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import type { DataCompareMapping } from '../../shared/dataCompareMapping';
import { sqliteIndexesLimits, type SqliteIndexesInspectOutput, type SqliteIndexesTarget } from '../../shared/sqliteIndexes';
import type { SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import type { SqliteNetworkIndexCatalogue } from '../../shared/sqliteNetworkStructure';
import { postgresDataCompareZh } from '../../shared/postgresDataCompare';
import { structureCompareReportFormat, type StructureCompareReport } from '../../shared/structureCompareReport';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteNetworkIndexesZh as text, sqliteNetworkStructureZh as structureText } from '../locales/sqliteNetworkStructure.zh-CN';
import { assertSqliteIndexesTargetAvailable } from '../sqliteIndexesAvailability';
import { compareSqliteNetworkIndexes, sqliteIndexCatalogueKey } from '../sqliteNetworkIndexes';
import { useWorkspace } from '../store';
import { structureReportEndpoint } from '../structureCompareReport';
import { SqliteIndexesDialog, sqliteIndexesServices, type SqliteIndexesSelection, type SqliteIndexesServices } from './SqliteIndexesDialog';
import { StructureCompareReportExport } from './StructureCompareReportExport';
import { ErrorBox, Modal } from './ui';

type Result = { local: SqliteIndexesInspectOutput; network: SqliteNetworkIndexCatalogue; versions: string };
type Draft = { target: SqliteIndexesTarget; version: number; selection: SqliteIndexesSelection; services: SqliteIndexesServices };

export function SqliteNetworkIndexCompareDialog({ scope, mapping, connections, onClose, onDirtyChange, onIndexFinished }: {
  scope: SqliteNetworkCompareScope; mapping: DataCompareMapping; connections: readonly ConnectionProfile[];
  onClose(): void; onDirtyChange(dirty: boolean): void;
  onIndexFinished(target: SqliteIndexesTarget, version: number, verified: boolean): void;
}) {
  const { sqlite, network, sqliteSide } = scope, inbound = sqliteSide === 'target';
  const [result, setResult] = useState<Result>(), [draft, setDraft] = useState<Draft>();
  const [selected, setSelected] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const alive = useRef(false), active = useRef<{ local: string; network: string; cancelled: boolean }>(undefined);
  const versionKey = (versions: Record<string, number>) => JSON.stringify([versions[sqlite.connectionId] ?? 0, versions[network.connectionId] ?? 0]);
  const versions = useWorkspace(state => versionKey(state.connectionVersions));
  const currentVersions = () => versionKey(useWorkspace.getState().connectionVersions);
  const stale = !!result && result.versions !== versions;
  const [left, right] = (inbound ? [network, sqlite] : [sqlite, network]).map(endpoint => structureReportEndpoint(endpoint, connections));
  const { rows, mappingError } = useMemo(() => {
    try { return { rows: result && !stale ? compareSqliteNetworkIndexes(result.local, result.network, sqliteSide, mapping) : [], mappingError: '' }; }
    catch (reason) { return { rows: [], mappingError: errorMessage(reason) }; }
  }, [result, stale, sqliteSide, mapping]);
  const usedActions = rows.reduce((count, row) => count + (row.network && selected.includes(row.network.name) ? row.actions?.length ?? 0 : 0), 0);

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
          status: !target ? 'added' : !source ? 'removed' : row.status === 'changed' ? 'changed' : 'unknown',
          ...(source ? { source: fragment(source) } : {}), ...(target ? { target: fragment(target) } : {}),
          ...(row.status === 'review' ? { blocked: text.manual } : {}) }];
      }) };
  }

  function prepare() {
    if (!result || stale || busy || !inbound || !usedActions || usedActions > sqliteIndexesLimits.actions) return;
    try {
      const workspace = useWorkspace.getState();
      assertSqliteIndexesTargetAvailable(sqlite, workspace);
      const baseline = sqliteIndexCatalogueKey(result.local);
      const selection = rows.flatMap(row => row.network && row.actions && selected.includes(row.network.name) ? [{
        label: row.sqlite ? text.replace(row.sqlite.name) : text.addition(row.network.name), actions: row.actions,
      }] : []);
      setDraft({ target: { ...sqlite }, version: workspace.connectionVersions[sqlite.connectionId] ?? 0, selection,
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

  if (draft && result) return <SqliteIndexesDialog target={draft.target} targetVersion={draft.version} services={draft.services}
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
      <p>{text.coverage}</p><p>{inbound ? result?.local.readOnly ? text.readOnly : text.localTarget : text.networkTarget}</p>
      {busy && <p role="status">{text.loading}</p>}
      <ErrorBox message={error || mappingError || (stale ? structureText.routesChanged : '')}/>
      {result && !stale && !mappingError && (rows.length ? <table aria-label={text.index}>
        <thead><tr><th>{text.index}</th><th>{text.status}</th>{inbound && <th>{text.select}</th>}</tr></thead>
        <tbody>{rows.map(row => {
          const name = (inbound ? row.network?.name ?? row.sqlite?.name : row.sqlite?.name ?? row.network?.name)!;
          const onlySource = row.status === (inbound ? 'networkOnly' : 'sqliteOnly');
          const status = row.status === 'same' ? text.same : row.status === 'changed' ? text.changed : row.status === 'review' ? text.manual
            : onlySource ? text.sourceOnly : text.targetOnly;
          const checked = !!row.network && selected.includes(row.network.name);
          return <tr key={JSON.stringify([row.sqlite?.name, row.network?.name])}>
            <td><strong>{name}</strong><details><summary>{text.definition}</summary>
              {row.network && <pre>{row.network.definition}</pre>}
              {row.sqlite && <pre>{row.sqlite.sql ?? text.automatic}</pre>}
            </details></td>
            <td>{status}{row.status === 'networkOnly' && (!row.network?.plain || inbound && !result.local.readOnly && !row.actions) && ` · ${text.manual}`}</td>
            {inbound && <td>{row.actions && row.network && <input type="checkbox" checked={checked} aria-label={text.selected(row.network.name)}
              disabled={!checked && usedActions + row.actions.length > sqliteIndexesLimits.actions}
              onChange={event => setSelected(event.target.checked ? [...selected, row.network!.name] : selected.filter(value => value !== row.network!.name))}/>}</td>}
          </tr>;
        })}</tbody>
      </table> : <p>{text.none}</p>)}
      {result && !stale && !mappingError && <StructureCompareReportExport capture={captureReport} disabled={busy}/>}
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={() => void read()}>{text.read}</button>
      {busy && <button onClick={cancel}>{structureText.cancel}</button>}
      {inbound && <button className="primary" disabled={busy || stale || !usedActions} onClick={prepare}>{text.preview}</button>}
      <button disabled={busy} onClick={onClose}>{text.back}</button>
    </footer>
  </Modal>;
}
