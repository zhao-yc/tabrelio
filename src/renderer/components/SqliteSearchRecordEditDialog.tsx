import { useEffect, useRef, useState } from 'react';
import { invoke, errorMessage, uid } from '../lib';
import { useWorkspace } from '../store';
import { SqliteTableEditor, type SqliteDraftRow, type SqliteEditView } from '../sqliteTableEditor';
import { sqliteResultOriginsZh as queryText } from '../locales/sqliteResultOrigins.zh-CN';
import { prepareSqliteDuplicate } from '../sqliteTableDuplicate';
import { dataSearchRecordsZh as text } from '../locales/dataSearchRecords.zh-CN';
import { SqliteTablePreviewDialog, SqliteTableValueDialog } from './SqliteTableEditDialog';
import { sqliteQueryRecordIndices, type SqliteQueryRecordInput } from '../../shared/sqliteTableBrowse';
import type { SqliteTableQuery } from '../sqliteTableBrowser';
import type { SqliteEditBatch } from '../sqliteEditWorkspace';
import { sqliteFilteredUpdateField, type SqliteFillField } from '../sqliteTableFill';
import { SqliteTableFillDialog } from './SqliteTableFillDialog';
import { sqliteFilteredDeleteZh as filteredDeleteText } from '../locales/sqliteFilteredDelete.zh-CN';
import { sqliteFilteredUpdateZh as filteredUpdateText } from '../locales/sqliteFilteredUpdate.zh-CN';
import { stageSqliteQueryRangeFill, type SqliteQueryRangeFill } from '../sqliteQueryRangeFill';
import { stageSqliteQueryReplace, type SqliteQueryReplacePlan } from '../sqliteQueryReplace';
import { sqliteEditValueSchema, sqliteTableEditLimits, sqliteTableEditPreviewSchema, type SqliteOriginalValue, type SqliteTableChange } from '../../shared/sqliteTableEdit';
import { SqliteQueryInlineCellEditor, type SqliteQueryInlineCell } from './SqliteQueryInlineCellEditor';
import { SqlitePasteRangeDialog } from './SqlitePasteRangeDialog';
import { sqliteRangePastePlanValues, type SqlitePasteAnchor } from '../sqliteTableRangePaste';
import type { SqliteClipboardSource } from '../sqliteTableClipboard';
import type { GridPasteShape } from '../gridRangePaste';
import { sqliteTableRangePasteZh as pasteText } from '../locales/sqliteTableRangePaste.zh-CN';
import { ErrorBox, Modal, Spinner } from './ui';

interface BaseProps {
  connectionId: string;
  table: string;
  focusColumn?: string;
  onDirty(value: boolean): void;
  onDone(committed: boolean, unknown?: boolean): void;
}

export interface SqliteQueryRangePaste {
  columns: string[];
  shape: GridPasteShape;
  position: { row: number; column: number };
  source: SqliteClipboardSource;
}

type Props = BaseProps & ({ recordRef: string; queryRecord?: never; filteredWrite?: never; isCurrent?: never } |
  { recordRef?: never; queryRecord?: never; filteredWrite: { kind: 'delete' | 'update'; query: SqliteTableQuery; schemaKey: string; acquire(): { owns(): boolean; release(): boolean } }; isCurrent(): boolean } |
  { recordRef?: never; queryRecord: SqliteQueryRecordInput; filteredWrite?: never; isCurrent(): boolean; cell?: SqliteQueryInlineCell; rangeFill?: SqliteQueryRangeFill;
    rangePaste?: SqliteQueryRangePaste; rangeReplace?: SqliteQueryReplacePlan;
    deletePositions?: readonly number[]; duplicatePositions?: readonly number[]; visible?: boolean });

/** 只编辑已核验的原行，沿用表页签发的编辑快照和原有预览提交链。 */
export function SqliteSearchRecordEditDialog(props: Props) {
  const { connectionId, table, recordRef, queryRecord, filteredWrite, focusColumn } = props;
  const filteredUpdate = filteredWrite?.kind === 'update';
  const filteredText = filteredUpdate ? filteredUpdateText : filteredDeleteText;
  const operation = queryRecord && 'operation' in queryRecord ? queryRecord.operation : undefined;
  const inserting = operation === 'insert', duplicating = operation === 'duplicate';
  const cell = props.queryRecord ? props.cell : undefined;
  const rangeFill = props.queryRecord ? props.rangeFill : undefined;
  const rangePaste = props.queryRecord ? props.rangePaste : undefined;
  const rangeReplace = props.queryRecord ? props.rangeReplace : undefined;
  const deletePositions = props.queryRecord ? props.deletePositions : undefined;
  const duplicatePositions = props.queryRecord ? props.duplicatePositions : undefined;
  const [pasteAnchor, setPasteAnchor] = useState<SqlitePasteAnchor>();
  const typedConsumed = useRef(false);
  const labels = filteredWrite ? { title: filteredText.title, hint: filteredText.hint, discard: queryText.rangeDiscard, back: filteredText.cancel, stale: filteredText.stale }
    : inserting ? { title: queryText.insertOpen, hint: queryText.insertHint, discard: queryText.rangeDiscard, back: queryText.editBack, stale: queryText.editStale }
    : duplicating ? { title: queryText.duplicateTitle, hint: queryText.duplicateHint, discard: queryText.duplicateDiscard, back: queryText.editBack, stale: queryText.editStale }
    : deletePositions ? { title: queryText.deleteTitle, hint: queryText.deleteHint, discard: queryText.rangeDiscard, back: queryText.editBack, stale: queryText.editStale }
    : rangeReplace ? { title: queryText.replaceTitle, hint: queryText.replaceHint, discard: queryText.rangeDiscard, back: queryText.editBack, stale: queryText.editStale }
    : rangeFill || rangePaste ? { title: rangePaste ? pasteText.title : queryText.rangeTitle, hint: rangePaste ? queryText.pasteHint : queryText.rangeHint, discard: queryText.rangeDiscard, back: queryText.editBack, stale: queryText.editStale }
    : queryRecord ? { title: queryText.editRecord, hint: queryText.editHint, discard: queryText.editDiscard, back: queryText.editBack, stale: queryText.editStale }
    : { title: text.edit, hint: text.editHint, discard: text.editDiscard, back: text.editBack, stale: text.editStale };
  const callbacks = useRef(props); callbacks.current = props;
  const editor = useRef<SqliteTableEditor | undefined>(undefined);
  const filteredBatch = useRef<SqliteEditBatch | undefined>(undefined);
  const retainedFields = useRef<readonly SqliteFillField[] | undefined>(undefined);
  const [view, setView] = useState<SqliteEditView>(), [error, setError] = useState('');
  const [insertDraft, setInsertDraft] = useState<SqliteDraftRow>();
  const [copies, setCopies] = useState<{ rows: SqliteDraftRow[]; index: number; edited: boolean }>();
  const [loading, setLoading] = useState(true), [closing, setClosing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [applyAttempted, setApplyAttempted] = useState(false);
  const saved = useRef(false), closingRef = useRef(false), closeWork = useRef<Promise<void> | undefined>(undefined);
  const load = useRef<{ id: string; sent: boolean; pending: boolean; done: Promise<void> } | undefined>(undefined);
  const ticket = useRef({}).current;
  const report = (reason: unknown) => useWorkspace.getState().notify(errorMessage(reason), true);

  useEffect(() => {
    const start = useWorkspace.getState(), profile = start.connections.find(item => item.id === connectionId);
    const version = start.connectionVersions[connectionId] ?? 0;
    let live = true, invalid = false, busy: object | undefined;
    const read = { id: uid(), sent: false, pending: true, done: Promise.resolve() };
    load.current = read;
    const current = () => {
      const state = useWorkspace.getState();
      if (!profile || profile.dialect !== 'sqlite' || profile.sqlite.readOnly ||
          callbacks.current.isCurrent?.() === false || !state.connections.includes(profile) || (state.connectionVersions[connectionId] ?? 0) !== version) invalid = true;
      return live && !invalid && !closingRef.current;
    };
    const unsubscribe = useWorkspace.subscribe(() => { current(); editor.current?.observe(); });
    read.done = (async () => {
      try {
        await Promise.resolve();
        if (!live || closingRef.current) return;
        if (!current()) throw Error(labels.stale);
        const expectedCount = queryRecord ? sqliteQueryRecordIndices(queryRecord).length : 1;
        const limit = filteredWrite ? sqliteTableEditLimits.changes : Math.max(1, expectedCount);
        const query = filteredWrite?.query ?? { mode: 'and' as const, filters: [], sort: [] };
        if (filteredWrite && !query.filters.some(rule => rule.enabled !== false)) throw Error(labels.stale);
        const lease = filteredWrite?.acquire();
        const page = await (async () => {
          try {
            if (!current() || lease?.owns() === false) throw Error(labels.stale);
            read.sent = true;
            return await invoke('sqlite.tablePage', {
              ...query, connectionId, database: 'main', table, taskId: read.id,
              ...(queryRecord ? { queryRecord } : recordRef ? { searchRecordRef: recordRef } : {}), editing: true, offset: 0, limit,
            });
          } finally { lease?.release(); }
        })();
        if (page.edit?.kind !== 'editable') throw Error(page.edit?.reason ?? labels.stale);
        const release = () => invoke('sqlite.tableEdit.release', { snapshotId: page.edit?.kind === 'editable' ? page.edit.snapshotId : undefined });
        let accepted = false;
        try {
          const count = page.result.rows.length;
          if (!current() || page.target.connectionId !== connectionId || page.target.database !== 'main' ||
              page.target.table !== table || page.target.kind !== 'table' || page.edit.rows.length !== count ||
              (inserting ? !!page.edit.locator : !page.edit.locator))
            throw Error(labels.stale);
          if (filteredWrite) {
            if (page.schemaKey !== filteredWrite.schemaKey || page.offset !== 0 || page.limit !== limit) throw Error(labels.stale);
            if (page.hasMore || count > limit) throw Error(filteredText.limit);
            if (!count) throw Error(filteredText.empty);
          } else if (count !== expectedCount || page.hasMore) throw Error(labels.stale);
          const instance: SqliteTableEditor = new SqliteTableEditor(page, {
            current, active: () => editor.current === instance, available: () => !busy,
            acquire: () => {
              if (filteredWrite) return filteredWrite.acquire();
              if (busy) throw Error(text.editBusy);
              const owner = {}; busy = owner;
              return { owns: () => busy === owner, release: () => {
                if (busy !== owner) return false;
                busy = undefined; return true;
              } };
            },
            id: uid, now: Date.now, changed: next => { if (live) setView(next); },
            dirty: value => { if (live) callbacks.current.onDirty(value || !!retainedFields.current); },
            batch: () => filteredBatch.current,
            preview: input => invoke('sqlite.tableEdit.preview', input), apply: input => invoke('sqlite.tableEdit.apply', input),
            release: input => invoke('sqlite.tableEdit.release', input), cancel: taskId => invoke('query.cancel', { taskId }),
            committed: () => {
              if (!live) return;
              useWorkspace.getState().notify(instance.view.message);
              callbacks.current.onDone(true);
            },
          });
          editor.current = instance;
          if (filteredUpdate) {
            accepted = true;
            setView(instance.view);
          } else if (rangeFill || deletePositions || filteredWrite || rangeReplace) {
            if (deletePositions || filteredWrite) {
              // 先暂存已核验的整批原行。预览和明确确认沿用编辑器的事务入口。
              if (deletePositions && deletePositions.length !== count || instance.removeRows(instance.view.rows.map(row => row.id)) !== count)
                throw Error(labels.stale);
            } else if (rangeReplace) {
              if (!stageSqliteQueryReplace(instance, rangeReplace)) throw Error(queryText.replaceNoChange);
            } else if (rangeFill && !stageSqliteQueryRangeFill(instance, rangeFill)) throw Error(queryText.rangeUnchanged);
            accepted = true;
            setPreview(true);
            void instance.preview();
          } else {
            if (inserting) setInsertDraft({ id: uid(), values: page.edit.columns.map(() => undefined), deleted: false });
            if (duplicating) {
              if (duplicatePositions?.length !== count) throw Error(labels.stale);
              const { rows } = instance.view;
              setCopies({ rows: rows.map(row => prepareSqliteDuplicate(page, rows, row, uid(), true).row), index: 0, edited: false });
            }
            if (rangePaste) {
              const edit = page.edit;
              const columns = rangePaste.columns.map(name => edit.columns.findIndex(column => column.name === name));
              if (columns.some(index => index < 0) || new Set(columns).size !== columns.length) throw Error(pasteText.anchorRequired);
              if (columns.some(index => edit.columns[index].generated)) throw Error(pasteText.generated);
              setPasteAnchor({ row: instance.view.rows[0], column: columns[0], columns });
            }
            accepted = true;
            instance.inputOpen(true);
          }
        } finally {
          if (!accepted) {
            editor.current = undefined;
            await release();
          }
        }
      } catch (reason) { if (live && !closingRef.current) setError(errorMessage(reason)); }
      finally { read.pending = false; if (live) setLoading(false); }
    })();
    return () => {
      live = false; unsubscribe();
      if (load.current === read) {
        if (read.sent && read.pending && !closingRef.current) void invoke('query.cancel', { taskId: read.id }).catch(report);
        editor.current?.dispose(); editor.current = undefined;
        filteredBatch.current = undefined; retainedFields.current = undefined;
        callbacks.current.onDirty(false);
      }
    };
  }, [connectionId, table, recordRef, queryRecord, filteredWrite, filteredUpdate, rangeFill, rangePaste, rangeReplace, deletePositions, duplicatePositions, inserting, duplicating]);

  function close() {
    if (closeWork.current || editor.current?.busy) return;
    const instance = editor.current;
    if (instance && (instance.view.unknown || copies?.edited || !deletePositions && !filteredWrite && instance.changes.length) && !window.confirm(labels.discard)) return;
    const read = load.current;
    closingRef.current = true; setClosing(true);
    const work = (async () => {
      try {
        if (read?.pending && read.sent) await invoke('query.cancel', { taskId: read.id });
        await read?.done;
        instance?.dispose();
        if (instance?.view.unknown) useWorkspace.getState().notify(instance.view.message, true);
        callbacks.current.onDone(false, instance?.view.unknown);
      } catch (reason) { closingRef.current = false; setClosing(false); setError(errorMessage(reason)); }
    })();
    closeWork.current = work;
    void work.finally(() => { if (closeWork.current === work) closeWork.current = undefined; });
  }

  const instance = editor.current;
  function stage(values: (SqliteOriginalValue | undefined)[]): boolean {
    const row = view?.rows[0];
    if (!instance || !instance.canEdit()) return false;
    if (row) instance.save(row.id, values);
    else if (inserting) instance.appendRows([values]);
    else return false;
    saved.current = true;
    typedConsumed.current = true;
    if (instance.changes.length) { setPreview(true); void instance.preview(); }
    else close();
    return true;
  }

  /** 筛选更新按确认的完整原行集合赋值，同值行也由原事务复核并执行。 */
  function stageFilteredUpdate(fields: readonly SqliteFillField[]): boolean {
    if (!filteredUpdate || !instance || !instance.canEdit()) return false;
    const { page: source, rows } = instance.view;
    const edit = source.edit;
    if (edit?.kind !== 'editable' || rows.length !== edit.rows.length || rows.some((row, index) => row.index !== index || row.deleted)) return false;
    const values = fields.map(({ column, value }) => {
      const field = edit.columns[column];
      if (!field || !sqliteFilteredUpdateField(source, field)) throw Error(labels.stale);
      return { column: field.name, value: sqliteEditValueSchema.parse(value) };
    });
    const changes = rows.map<SqliteTableChange>((_, row) => ({ kind: 'update', row, values }));
    const input = sqliteTableEditPreviewSchema.parse({ snapshotId: edit.snapshotId, taskId: 'sqlite-filtered-update', changes });
    const batch: SqliteEditBatch = {
      input: { snapshotId: input.snapshotId, changes: input.changes },
      current: () => filteredBatch.current === batch && editor.current === instance && instance.view.rows === rows && callbacks.current.isCurrent?.() === true,
    };
    retainedFields.current = fields;
    filteredBatch.current = batch;
    setApplyAttempted(false);
    setPreview(true);
    void instance.preview();
    return true;
  }

  if (view && instance && preview) return <SqliteTablePreviewDialog key={view.preview?.previewId ?? 'pending'} ticket={ticket} view={view}
    review={filteredWrite ? { title: labels.title, hint: labels.hint, details: filteredText.details,
      confirmation: filteredText.count, submit: filteredText.apply, close: filteredUpdate && !applyAttempted ? filteredUpdateText.editFields : labels.back,
      danger: filteredUpdate ? undefined : true, confirmCount: filteredWrite.kind }
      : deletePositions ? { title: labels.title, hint: labels.hint, details: queryText.deleteRows(deletePositions),
      confirmation: queryText.deleteConfirm, submit: queryText.deleteApply, danger: true }
      : duplicatePositions ? { title: labels.title, hint: labels.hint, details: queryText.duplicateRows(duplicatePositions),
        confirmation: queryText.duplicateConfirm, submit: queryText.duplicateApply, close: queryText.duplicateBack }
      : rangeReplace ? { title: labels.title, hint: labels.hint, details: queryText.replaceRows(rangeReplace.positions),
        confirmation: queryText.replaceConfirm, submit: queryText.replaceApply } : undefined}
    current={() => editor.current === instance && !closingRef.current}
    onApply={() => { if (filteredUpdate) setApplyAttempted(true); void instance.apply(); }} onStop={() => instance.stop()}
    onClose={() => {
      if (filteredUpdate && !applyAttempted && instance.canEdit()) {
        filteredBatch.current = undefined;
        instance.closePreview();
        setPreview(false);
        return;
      }
      if (rangeFill || rangePaste || rangeReplace || deletePositions || filteredWrite || !instance.view.valid || instance.view.unknown) { close(); return; }
      instance.closePreview();
      // 副本作为一次追加暂存。退回表单时撤销这一步，表单继续保留各条副本输入。
      if (copies) instance.undo();
      instance.inputOpen(true); saved.current = false; setPreview(false);
    }}/>;
  if (view && instance && filteredUpdate) return <SqliteTableFillDialog ticket={ticket} ownerId="sqlite-filtered-update"
    page={view.page} count={view.rows.length} allNew={false}
    review={{ title: filteredUpdateText.fieldsTitle, count: filteredUpdateText.fieldsCount(view.rows.length), hint: filteredUpdateText.fieldsHint,
      submit: filteredUpdateText.preview, initial: retainedFields.current }}
    current={() => editor.current === instance && !closingRef.current && instance.canEdit()}
    onSave={stageFilteredUpdate} onClose={() => { if (!filteredBatch.current) close(); }}/>;
  if (view && instance && copies && duplicatePositions) {
    const { rows, index } = copies, row = rows[index];
    const current = () => editor.current === instance && !closingRef.current && instance.canEdit();
    const replace = (values: SqliteDraftRow['values']) => rows.map((item, i) => i === index ? { ...item, values } : item);
    return <SqliteTableValueDialog key={row.id} ticket={ticket} page={view.page} row={row} duplicate
      duplicatePosition={queryText.duplicatePosition(duplicatePositions[index], index + 1, rows.length)}
      current={current}
      navigation={rows.length > 1 ? { ownerId: row.id, previous: index > 0, next: index + 1 < rows.length,
        move: (direction, values) => {
          const next = index + direction;
          if (!current() || !rows[next]) return false;
          setCopies({ rows: values ? replace(values) : rows, index: next, edited: copies.edited || !!values });
          return true;
        } } : undefined}
      onSave={values => {
        if (!current()) return false;
        const draft = replace(values);
        instance.appendRows(draft.map(item => item.values));
        setCopies({ rows: draft, index, edited: true });
        saved.current = true;
        setPreview(true);
        void instance.preview();
        return true;
      }}
      onClose={() => { if (!saved.current) close(); }}/>;
  }
  if (view && instance && rangePaste && pasteAnchor) return <SqlitePasteRangeDialog page={view.page} rows={view.rows} anchor={pasteAnchor}
    shape={rangePaste.shape} queryPosition={rangePaste.position} initial={rangePaste.source}
    current={() => editor.current === instance && instance.view.rows === view.rows && !closingRef.current && instance.canEdit()}
    onStage={plan => {
      // 先消费核验过的旧值／新值计划，再交表编辑器暂存，数据库写入仍须单独确认。
      const values = sqliteRangePastePlanValues(plan, view.page, view.rows, pasteAnchor);
      if (!instance.pasteCells(pasteAnchor.row.id, pasteAnchor.column, values, pasteAnchor.columns)) return false;
      saved.current = true;
      setPreview(true);
      void instance.preview();
      return true;
    }} onClose={() => { if (!saved.current) close(); }}/>;
  if (cell) {
    const columns = view?.page.edit?.kind === 'editable' ? view.page.edit.columns : [];
    const index = columns.findIndex(column => column.name === cell.column);
    const field = columns[index], row = view?.rows[0];
    const initial = field && !field.generated ? row?.values[index] : undefined;
    return <SqliteQueryInlineCellEditor cell={typedConsumed.current ? { ...cell, typed: undefined } : cell}
      initial={initial} nullable={field?.nullable ?? false} loading={loading || closing}
      error={error || (!loading && !initial ? queryText.inlineUnavailable : '')} visible={props.queryRecord ? props.visible !== false : false}
      onCancel={close} onStage={value => {
        if (!row || !initial || !cell.findAnchor()?.getClientRects().length) throw Error(labels.stale);
        // 只替换当前字段，未投影列及其原存储类继续使用独立读取的完整快照。
        const values = [...row.values];
        values[index] = value;
        if (!stage(values)) throw Error(labels.stale);
      }}/>;
  }
  const formRow = view?.rows[0] ?? insertDraft;
  if (view && instance && formRow) {
    const row = formRow;
    return <SqliteTableValueDialog ticket={ticket} page={view.page} row={row} initialFocus={focusColumn}
      current={() => editor.current === instance && !closingRef.current && instance.canEdit()}
      onSave={stage}
      onClose={() => { if (!saved.current) close(); }}/>;
  }
  return <Modal title={labels.title} onClose={close} wide>
    <div className="modal-content"><p>{labels.hint}</p>{loading && <Spinner text={closing ? text.closing : text.reading}/>}<ErrorBox message={error}/></div>
    <footer className="modal-footer"><button disabled={closing} onClick={close}>{labels.back}</button></footer>
  </Modal>;
}
