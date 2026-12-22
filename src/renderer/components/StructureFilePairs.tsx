import { useLayoutEffect, useRef, useState } from 'react';
import type { SavedStructureFile, StructureCompareBatchReport } from '../../shared/structureCompareReport';
import { errorMessage, invoke } from '../lib';
import { useWorkspace } from '../store';
import { structureBrowserZh as common, structureFileZh as files, structurePairsZh as text } from '../locales/structureReportBrowser.zh-CN';
import { selectedStructureFile, structureFilePairs, type PairDirectory, type RestoredPair } from '../structureFilePairs';
import { sameStructureScope, type useStructureBrowser } from './StructureReportBrowser';
import { fileMode } from './StructureFileReview';
import { ErrorBox, Modal } from './ui';

type Endpoint = Omit<PairDirectory['source'], 'connection'>;
type Options = {
  engine: PairDirectory['engine']; source: Endpoint; target: Endpoint; catalogue?: object; disabled: boolean;
  connections: readonly { id: string; name: string }[]; tableLimit: number; viewLimit?: number;
  browser: ReturnType<typeof useStructureBrowser>; capture(): StructureCompareBatchReport;
  replace(tables: RestoredPair[], views: RestoredPair[]): void; compare(): Promise<boolean | undefined>;
  error(message: string): void;
};
type Batch = { file: SavedStructureFile; scope: readonly unknown[] };
type Preview = Batch & { rows: ReturnType<typeof structureFilePairs>; original: readonly unknown[] };

function PairPicker({ preview, directory, stale, tableLimit, viewLimit = 0, close, apply }: {
  preview: Preview; directory: PairDirectory; stale: boolean; tableLimit: number; viewLimit?: number;
  close(): void; apply(chosen: Preview['rows']): void;
}) {
  const { rows, file } = preview, { source, target } = directory;
  const [picked, setPicked] = useState(new Set<number>()), [approved, setApproved] = useState(false);
  const [search, setSearch] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const query = search.trim().toLowerCase();
  const visible = rows.filter(row => !query || [row.pair.source, row.pair.target].some(name => name.toLowerCase().includes(query)));
  const eligible = visible.filter(row => !row.reason);
  const chosen = rows.filter(row => !row.reason && picked.has(row.position));
  const views = chosen.filter(row => row.view).length;
  const overflow = views > viewLimit || chosen.length - views > tableLimit;
  const hidden = chosen.length - eligible.filter(row => picked.has(row.position)).length;
  function mark(next: Set<number>) { setPicked(next); setApproved(false); }
  return <Modal title={text.title} onClose={close} initialFocus={input} wide>
    <div className="modal-content structure-browser">
      <div className="structure-browse-tools structure-file-heading">
        <strong>{file.name} · {files.modes[fileMode(file)]}</strong>
        <span>{source.connection} / {source.database} → {target.connection} / {target.database}</span>
        <strong role="status">{text.counts(rows.length, rows.filter(row => !row.reason).length, chosen.length)}</strong>
      </div>
      <p>{text.hint}</p>
      <div className="structure-browse-tools structure-file-search">
        <input ref={input} type="search" aria-label={text.search} placeholder={text.search} value={search}
          onChange={event => setSearch(event.target.value)}/>
        <button disabled={stale || eligible.every(row => picked.has(row.position))}
          onClick={() => mark(new Set([...picked, ...eligible.map(row => row.position)]))}>{text.choose}</button>
        <button disabled={!picked.size} onClick={() => mark(new Set())}>{text.clear}</button>
      </div>
      <div className="structure-browse-list">
        <table aria-label={text.rows}>
          <thead><tr><th>{text.source}</th><th>{text.target}</th><th>{text.state}</th></tr></thead>
          <tbody>{visible.map(({ position, view, source, target, reason }) => <tr key={position} data-open={picked.has(position)}>
            <td><label><input type="checkbox" aria-label={text.select(position)} disabled={stale || !!reason}
              checked={picked.has(position)} onChange={event => {
                const next = new Set(picked);
                if (event.target.checked) next.add(position); else next.delete(position);
                mark(next);
              }}/>{view ? common.view : common.table} · {source.table}</label>
              {reason === 'route' && <small>{source.connection} / {source.database}</small>}</td>
            <td>{target.table}{reason === 'route' && <div><small>{target.connection} / {target.database}</small></div>}</td>
            <td className={reason ? 'warning-text' : undefined}>{reason ? text.reasons[reason] : text.ready}</td>
          </tr>)}</tbody>
        </table>
        {!visible.length && <p>{common.noRows}</p>}
      </div>
      <ErrorBox message={stale ? text.stale : overflow ? text.limit(tableLimit, viewLimit) : hidden ? text.hidden(hidden) : ''}/>
      <label className="warning-text"><input type="checkbox" disabled={stale || !chosen.length || !!hidden || overflow}
        checked={approved} onChange={event => setApproved(event.target.checked)}/> {text.replace}</label>
    </div>
    <footer className="modal-footer">
      <button onClick={close}>{text.cancel}</button>
      <button className="primary" disabled={stale || !approved || !chosen.length || overflow || !!hidden}
        onClick={() => apply(chosen)}>{text.run}</button>
    </footer>
  </Modal>;
}

/** 先提交本次配对再读库，完成后用新一轮渲染中的报告和同步能力打开核对，避免捕获旧清单。 */
export function useStructureFilePairs(options: Options) {
  const { engine, source, target, connections, catalogue, disabled, browser, error } = options;
  const versions = useWorkspace(state => state.connectionVersions);
  const endpoint = (value: Endpoint) => ({ ...value, connection: connections.find(c => c.id === value.connectionId)?.name ?? '' });
  const directory = { engine, source: endpoint(source), target: endpoint(target) };
  const scope = [catalogue, engine, ...[directory.source, directory.target].flatMap(side =>
    [side.connectionId, versions[side.connectionId], side.connection, side.database])];
  const button = useRef<HTMLButtonElement>(null);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [pending, setPending] = useState<Batch & { review: boolean }>();
  const stale = disabled || !catalogue || !!preview &&
    (!sameStructureScope(preview.scope, scope) || !sameStructureScope(preview.original, browser.scope));
  async function open() {
    if (loading || stale || pending) return;
    setLoading(true);
    try {
      if ([directory.source, directory.target].some(side =>
        !side.connection || connections.some(c => c.id !== side.connectionId && c.name === side.connection))) throw Error(text.ambiguous);
      const file = await invoke('structureCompare.report.open', {});
      if (file) setPreview({ file, scope, original: browser.scope, rows: structureFilePairs(file.report, directory) });
    } catch (reason) { error(errorMessage(reason)); }
    finally { setLoading(false); }
  }
  function apply(rows: Preview['rows']) {
    if (!preview || stale || !rows.length) return;
    const file = selectedStructureFile(preview.file, new Set(rows.map(row => row.position)));
    options.replace(rows.filter(row => !row.view).map(row => row.pair), rows.filter(row => row.view).map(row => row.pair));
    setPreview(undefined); setPending({ scope, file, review: false });
  }
  useLayoutEffect(() => {
    if (!pending) return;
    setPending(undefined);
    if (disabled || !button.current || !sameStructureScope(pending.scope, scope)) { error(text.stale); return; }
    if (pending.review) {
      try { browser.browse(options.capture(), button.current, pending.file); }
      catch (reason) { error(errorMessage(reason)); }
      return;
    }
    void options.compare().then(success => {
      if (success) setPending({ ...pending, review: true });
    }).catch(reason => error(errorMessage(reason)));
  }, [pending]);
  return {
    button: <button type="button" ref={button} disabled={loading || !catalogue || disabled || !!pending}
      onClick={open}>{loading ? files.loading : text.open}</button>,
    dialog: preview && <PairPicker preview={preview} directory={directory} stale={stale} apply={apply} close={() => setPreview(undefined)}
      tableLimit={options.tableLimit} viewLimit={options.viewLimit}/>,
  };
}
