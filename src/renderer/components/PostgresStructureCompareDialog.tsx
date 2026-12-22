import { useEffect, useRef, useState } from 'react';
import type { PostgresStructureSavedColumnPair } from '../../shared/dataCompareProfiles';
import { postgresStructureColumnDifferenceId, postgresStructureCompareZh as text, postgresStructureRenameDifferences, postgresStructureSelectionLimit,
  type PostgresStructureColumnPair, type PostgresStructureCompareInput,
  type PostgresStructureComparison, type PostgresStructureSyncPreview } from '../../shared/postgresStructureCompare';
import { postgresNewIdentifier } from '../../shared/postgresCreateTable';
import { errorMessage, invoke, uid } from '../lib';
import { postgresStructureBatchZh as batchText } from '../locales/postgresStructureBatch.zh-CN';
import { postgresViewCompareZh as viewText } from '../locales/postgresViewCompare.zh-CN';
import { PostgresStructureBatchDialog } from './PostgresStructureBatchDialog';
import { ColumnDropEffects, PostgresTableStructureDifferences } from './PostgresStructureDifferences';
import { PostgresViewCompareDialog } from './PostgresViewCompareDialog';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';
import { useComparedRenames } from './ComparedStructure';
import { StructureScriptExport } from './StructureScriptExport';
import { StructureCompareReportExport } from './StructureCompareReportExport';
import { capturePostgresStructureReport } from '../structureCompareReport';
import { restorePostgresStructureColumnPairs } from '../postgresStructureRenameProfiles';
import type { DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';

type Endpoint = PostgresStructureCompareInput['source'];
type Sides = Pick<PostgresStructureCompareInput, 'source' | 'target' | 'tablePairs' | 'createTablePairs'> & { columnPairs?: PostgresStructureSavedColumnPair[] };
type Props = {
  connections: readonly { id: string; name: string }[];
  onClose(): void;
  onDirtyChange(value: boolean): void;
  onRefresh(id: string, renamed?: boolean): void;
};

export function PostgresStructureCompareDialog({ initialBatch, initialPair, ...props }: Props & { initialBatch?: DataCompareBatchConfiguration; initialPair?: Sides }) {
  const [batch, setBatch] = useState<Sides | undefined>(() => initialBatch && {
    source: { ...initialBatch.source, table: '' }, target: { ...initialBatch.target, table: '' },
  });
  const [seedPairs, setSeedPairs] = useState(initialBatch?.pairs);
  const [single, setSingle] = useState<Sides | undefined>(initialPair);
  const [views, setViews] = useState<Sides>();
  if (views) return <PostgresViewCompareDialog {...props} initial={views} onBack={() => { setSingle(views); setViews(undefined); }}/>;
  if (batch) return <PostgresStructureBatchDialog {...props} initial={batch} initialPairs={seedPairs}
    onSingle={sides => { setSingle(sides); setBatch(undefined); setSeedPairs(undefined); }}
  renderPair={(sides, back, invalidate, stage, staged) => <PostgresStructurePairDialog {...props} initial={sides} fixedPair onStage={stage} staged={staged}
      onClose={back} onUncertain={invalidate} onRefresh={(connectionId, renamed) => { invalidate(renamed); props.onRefresh(connectionId); }}/>}/>;
  return <PostgresStructurePairDialog {...props} initial={single} onBatch={setBatch} onViews={setViews}/>;
}

/** 编辑两端或同步选择会清除旧确认。提交期间保留原任务直至取得回执。 */
function PostgresStructurePairDialog({ connections, onClose, onDirtyChange, onRefresh, initial: sides, fixedPair, onBatch, onViews, onUncertain, onStage, staged }: Props & {
  initial?: Sides;
  fixedPair?: boolean;
  onBatch?(sides: Sides): void;
  onViews?(sides: Sides): void;
  onUncertain?(): void;
  onStage?(comparison: string, selected: string[], copyPartitions?: string[], columnPairs?: PostgresStructureColumnPair[]): void;
  staged?: { comparison: string; selected: string[]; copyPartitions?: string[]; columnPairs?: PostgresStructureColumnPair[] };
}) {
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', database: '', table: '' };
  const [source, setSource] = useState<Endpoint>(sides?.source ?? initial), [target, setTarget] = useState<Endpoint>(sides?.target ?? initial);
  const linked = useComparedRenames('postgresql', source, target);
  const [report, setReport] = useState<PostgresStructureComparison>();
  const [selected, setSelected] = useState<string[]>([]);
  const [copyPartitions, setCopyPartitions] = useState<string[]>([]);
  const [columnPairs, setColumnPairs] = useState<PostgresStructureColumnPair[]>([]);
  const [pairedSelected, setPairedSelected] = useState<string[]>([]);
  const [renameSource, setRenameSource] = useState(''), [renameTarget, setRenameTarget] = useState('');
  const [preview, setPreview] = useState<PostgresStructureSyncPreview>();
  const [confirmation, setConfirmation] = useState('');
  const [running, setRunning] = useState<'read' | 'preview' | 'apply'>();
  const [cancelling, setCancelling] = useState(false), [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const active = useRef<string | undefined>(undefined);
  const busy = !!running;
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);
  const ready = !!source.table && !!target.table;
  const disabled = busy || unknown;
  const renaming = columnPairs.length > 0;
  const pairedDifferences = renaming && report ? postgresStructureRenameDifferences(report.differences, columnPairs) : [];
  const availablePairedDifferences = pairedDifferences.map(row => row.requiresRenameType && !pairedSelected.includes(row.requiresRenameType)
    ? { ...row, blocked: text.renameDefaultRequiresType } : row);
  const chosen = renaming ? [...columnPairs.map(pair => postgresStructureColumnDifferenceId(pair.source)), ...pairedSelected] : selected;
  const partitionCopies = renaming ? [] : copyPartitions;
  const unmatched = report?.canRenameColumns ? report.differences.filter(row => row.category === 'column') : [];
  const renameSources = unmatched.filter(row => row.source !== undefined && row.target === undefined &&
    postgresNewIdentifier.safeParse(row.name).success && !columnPairs.some(pair => pair.source === row.name));
  const renameTargets = unmatched.filter(row => row.target !== undefined && row.source === undefined &&
    !columnPairs.some(pair => pair.target === row.name));
  const sourceColumn = renameSources.find(row => row.name === renameSource)?.name ?? renameSources[0]?.name ?? '';
  const targetColumn = renameTargets.find(row => row.name === renameTarget)?.name ?? renameTargets[0]?.name ?? '';

  function clearPreview() {
    setPreview(undefined); setConfirmation(''); setMessage(''); setError('');
  }
  function changeEndpoint(set: (value: Endpoint) => void, value: Endpoint) {
    if (active.current || unknown) return;
    set(value); setReport(undefined); setSelected([]); setCopyPartitions([]); setColumnPairs([]); setPairedSelected([]); clearPreview();
  }
  function changeColumnPairs(next: PostgresStructureColumnPair[]) {
    if (active.current || unknown) return;
    const available = new Set(postgresStructureRenameDifferences(report?.differences ?? [], next).filter(row => !row.blocked).map(row => row.id));
    setPairedSelected(current => current.filter(id => available.has(id)));
    clearPreview(); setColumnPairs(next); setRenameSource(''); setRenameTarget('');
  }
  function pickPairedAttribute(id: string, enabled: boolean) {
    if (active.current || unknown || !availablePairedDifferences.some(row => row.id === id && !row.blocked)) return;
    clearPreview();
    setPairedSelected(current => enabled ? columnPairs.length + current.length < postgresStructureSelectionLimit && !current.includes(id)
      ? [...current, id] : current : current.filter(key => key !== id &&
        !pairedDifferences.some(row => row.id === key && row.requiresRenameType === id)));
  }
  function pick(id: string, enabled: boolean) {
    if (active.current || unknown || (enabled && selected.length >= postgresStructureSelectionLimit)) return;
    clearPreview();
    setSelected(current => enabled ? [...current, id] : current.filter(key => key !== id));
    if (!enabled) setCopyPartitions(current => current.filter(key => key !== id));
  }
  function pickPartitionCopy(id: string, enabled: boolean) {
    if (active.current || unknown || !selected.includes(id)) return;
    clearPreview();
    setCopyPartitions(current => enabled ? [...new Set([...current, id])] : current.filter(key => key !== id));
  }
  async function run(operation: 'read' | 'preview' | 'apply') {
    if (active.current || unknown || !ready || (operation !== 'read' && (!report || !chosen.length || partitionCopies.length > 0)) ||
        (operation === 'apply' && (!preview || preview.confirmation !== confirmation))) return;
    const taskId = uid();
    active.current = taskId;
    setRunning(operation); clearPreview();
    const pair = { source, target, taskId, tablePairs: sides?.tablePairs };
    const input = { ...pair, comparison: report?.stamp ?? '', selected: chosen, ...(renaming ? { columnPairs } : {}) };
    try {
      if (operation === 'read') {
        setReport(undefined); setSelected([]); setCopyPartitions([]); setColumnPairs([]); setPairedSelected([]);
        const result = await invoke('postgres.structureCompare.read', { ...pair, ...(sides?.createTablePairs ? { createTablePairs: sides.createTablePairs } : {}) });
        setReport(result);
        const currentStage = staged?.comparison === result.stamp;
        if (currentStage) {
          setSelected(staged.columnPairs?.length ? [] : staged.selected);
          setCopyPartitions(staged.copyPartitions ?? []);
        }
        const saved = currentStage ? staged.columnPairs : sides?.columnPairs;
        if (saved?.length) {
          const columns = result.differences.filter(item => item.category === 'column');
          const sourceOnly = new Set(columns.filter(item => item.source !== undefined && item.target === undefined).map(item => item.name));
          const targetOnly = new Set(columns.filter(item => item.target !== undefined && item.source === undefined).map(item => item.name));
          const invalid = saved.find(pair => !sourceOnly.has(pair.source) || !targetOnly.has(pair.target));
          if (!result.canRenameColumns) setError(batchText.cannotRenameTarget(target.table));
          else if (invalid) setError(batchText.changedColumnPair(target.table, invalid.source, invalid.target));
          else {
            const restored = restorePostgresStructureColumnPairs(result.differences, saved);
            setColumnPairs(restored.pairs);
            if (currentStage) {
              const available = new Set(postgresStructureRenameDifferences(result.differences, restored.pairs).filter(row => !row.blocked).map(row => row.id));
              setPairedSelected(staged.selected.filter(id => available.has(id)));
            } else {
              setPairedSelected(restored.selected);
              if (restored.unavailable) setError(batchText.cannotRestoreColumnAttributes(target.table, restored.unavailable));
            }
          }
        }
      } else if (operation === 'preview') setPreview(await invoke('postgres.structureCompare.preview', input));
      else {
        const outcome = await invoke('postgres.structureCompare.apply', { ...input, token: preview!.token, confirmation });
        if (outcome.outcome === 'committed') {
          if (renaming) linked?.verified({ source: source.table, target: target.table }, columnPairs);
          setMessage(outcome.message); setReport(undefined); setSelected([]); setColumnPairs([]); setPairedSelected([]);
          onRefresh(target.connectionId, renaming);
        } else {
          setUnknown(outcome.outcome === 'unknown'); setError(outcome.message);
          if (outcome.outcome === 'unknown') onUncertain?.();
        }
      }
    } catch (reason) {
      setUnknown(operation === 'apply');
      if (operation === 'apply') onUncertain?.();
      setError((operation === 'apply' ? '请先核对目标结构。' : '') + errorMessage(reason));
    } finally {
      active.current = undefined; setRunning(undefined); setCancelling(false);
    }
  }
  async function cancel() {
    const taskId = active.current;
    if (!taskId || cancelling) return;
    setCancelling(true);
    try { await invoke('query.cancel', { taskId }); }
    catch (reason) { if (active.current === taskId) { setError(errorMessage(reason)); setCancelling(false); } }
  }

  return <Modal title={text.title} wide onClose={() => { if (!active.current) onClose(); }}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.direction}</p>
      {fixedPair ? <div className="form-grid">
        {([['source', source], ['target', target]] as const).map(([side, endpoint]) => <div key={side}>
          <strong>{text[side]}</strong><p>{connections.find(item => item.id === endpoint.connectionId)?.name ?? endpoint.connectionId}
            {' / '}{endpoint.database}{'.'}{endpoint.table}</p>
        </div>)}
      </div> : <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={disabled} dialect="postgres" value={source}
          change={value => changeEndpoint(setSource, value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={disabled} dialect="postgres" value={target}
          change={value => changeEndpoint(setTarget, value)}/>
      </div>}
      {report && <StructureCompareReportExport key={report.stamp} disabled={disabled} capture={() => capturePostgresStructureReport(source, target, connections, report)}/>}
      {(renaming || renameSources.length > 0 && renameTargets.length > 0) && <fieldset disabled={disabled}>
        <legend>{text.renameColumns}</legend>
        <p>{text.renameDescription}</p>
        {!!columnPairs.length && <ul>{columnPairs.map(pair => <li key={pair.source}>{pair.target} → {pair.source}{' '}
          <button type="button" aria-label={text.removeColumnPair(pair.source)}
            onClick={() => changeColumnPairs(columnPairs.filter(item => item !== pair))}>{batchText.removePlan}</button></li>)}</ul>}
        {!!renameSources.length && !!renameTargets.length && <div className="form-grid">
          <Field label={text.renameSourceColumn}><select aria-label={text.renameSourceColumn} value={sourceColumn} onChange={event => setRenameSource(event.target.value)}>
            {renameSources.map(row => <option key={row.name} value={row.name}>{row.name}</option>)}
          </select></Field>
          <Field label={text.renameTargetColumn}><select aria-label={text.renameTargetColumn} value={targetColumn} onChange={event => setRenameTarget(event.target.value)}>
            {renameTargets.map(row => <option key={row.name} value={row.name}>{row.name}</option>)}
          </select></Field>
          <button type="button" disabled={columnPairs.length + pairedSelected.length >= postgresStructureSelectionLimit}
            onClick={() => changeColumnPairs([...columnPairs, { source: sourceColumn, target: targetColumn }])}>{text.addColumnPair}</button>
        </div>}
      </fieldset>}
      {!!pairedDifferences.length && <fieldset>
        <legend>{text.renameAttributes}</legend>
        <PostgresTableStructureDifferences differences={availablePairedDifferences} selected={pairedSelected} disabled={disabled} pick={pickPairedAttribute}
          selectionLimit={postgresStructureSelectionLimit - columnPairs.length}/>
      </fieldset>}
      {report && !renaming && <PostgresTableStructureDifferences key={'differences-' + report.stamp} differences={report.differences} selected={selected} disabled={disabled} pick={pick}
        partitionPolicyScope={report.partitionPolicyScope}
        partitionCopies={onStage && { selected: copyPartitions, pick: pickPartitionCopy }}/>}
      {preview && <fieldset>
        <legend>{text.statements}</legend>
        <strong>{preview.confirmation}</strong>
        {!!preview.checkedColumns.length && <p>{text.checkedColumns} · {preview.checkedColumns.join('、')}</p>}
        {!!preview.generationEdits.length && <ul>
          {preview.generationEdits.map(edit => <li key={edit.name}>{edit.name} · {text.generationEffects[edit.effect]}</li>)}
        </ul>}
        {!!preview.columnDrops.length && <>
          <strong>{text.dropStoredValues}</strong>
          <ul>{preview.columnDrops.map(drop => <li key={drop.name}>{drop.name}<ColumnDropEffects drop={drop}/></li>)}</ul>
        </>}
        <pre className="pg-create-sql">{preview.statements.join(';\n\n') + ';'}</pre>
        <StructureScriptExport key={preview.token} disabled={disabled}
          save={() => invoke('postgres.structureCompare.exportSql', { token: preview.token })}/>
        <Field label={text.confirmation}><input aria-label={text.confirmation} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{running === 'apply' ? text.applying : text.comparing}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={onClose}>{fixedPair ? batchText.back : text.close}</button>
      {onBatch && <button disabled={disabled} onClick={() => onBatch({ source, target })}>{batchText.open}</button>}
      {onViews && <button disabled={disabled} onClick={() => onViews({ source, target })}>{viewText.open}</button>}
      {busy && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      <button disabled={disabled || !ready} onClick={() => void run('read')}>{text.run}</button>
      <button disabled={disabled || !report || !chosen.length || partitionCopies.length > 0} onClick={() => void run('preview')}>{text.preview}</button>
      {onStage && <button disabled={disabled || !report || !chosen.length} onClick={() => {
        if (!active.current && report) onStage(report.stamp, chosen, partitionCopies.length ? partitionCopies : undefined, renaming ? columnPairs : undefined);
      }}>{batchText.stage}</button>}
      <button className="primary" disabled={disabled || !preview || confirmation !== preview.confirmation} onClick={() => void run('apply')}>{text.apply}</button>
    </footer>
  </Modal>;
}
