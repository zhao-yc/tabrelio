import { useEffect, useState } from 'react';
import { sameSqliteTableTransferMatchKey, type SqliteTableTransferMatchKey, type SqliteTransferForeignKey } from '../../shared/sqliteTableCreate';
import { errorMessage, invoke } from '../lib';
import { sqliteTableTransferZh as text } from '../locales/sqliteTableTransfer.zh-CN';
import type { TableElements } from '../../shared/tableElements';
import { SqliteTransferForeignKeys, type SqliteForeignKeyDraft } from './SqliteTransferForeignKeys';
import { ErrorBox, Field } from './ui';

export type SqliteTransferColumns = { source: string; name: string }[];
function foreignKeys(table: TableElements): SqliteTransferForeignKey[] {
  const keys = new Map<string, SqliteTransferForeignKey>();
  for (const { reference } of table.foreignKeys) if (reference) {
    const key = { table: reference.table, pairs: reference.pairs };
    keys.set(JSON.stringify(key), key);
  }
  return [...keys.values()];
}
const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

/** 只有用户编辑映射才提交字段清单。同名默认规则由Main依据原生目录独立编译。 */
export function SqliteTransferMapping({ source, target, sourceTable, targetTable, columns, onChange, allowMatchKey, matchKey, onMatchKey, sourceTables, targetTables, remaps, onRemaps }: {
  source: string; target: string; sourceTable: string; targetTable: string;
  columns?: SqliteTransferColumns; onChange(value: SqliteTransferColumns | undefined): void;
  sourceTables: readonly string[]; targetTables: readonly string[];
  remaps: SqliteForeignKeyDraft[]; onRemaps(value: SqliteForeignKeyDraft[]): void;
  allowMatchKey: boolean; matchKey?: SqliteTableTransferMatchKey; onMatchKey(value: SqliteTableTransferMatchKey | undefined): void;
}) {
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<{ key: string; source: string[]; defaults: string[]; target: { name: string; primary: boolean }[]; keys: SqliteTableTransferMatchKey[]; sourceKeys: SqliteTransferForeignKey[]; targetKeys: SqliteTransferForeignKey[] }>();
  const [error, setError] = useState('');
  const key = JSON.stringify([source, sourceTable, target, targetTable, allowMatchKey]);
  useEffect(() => {
    if (!open) return;
    let current = true;
    setError('');
    void Promise.all([
      invoke('metadata.tableElements', { connectionId: source, database: 'main', table: sourceTable }),
      invoke('metadata.tableElements', { connectionId: target, database: 'main', table: targetTable, ...(allowMatchKey ? { sqliteTransferKeys: true } : {}) }),
    ]).then(([left, right]) => {
      if (current) setFields({ key, source: left.columns.map(column => column.name), defaults: left.columns.filter(column => !column.generated).map(column => column.name),
        target: right.columns.filter(column => !column.generated), keys: right.sqliteTransferKeys ?? [],
        sourceKeys: foreignKeys(left), targetKeys: foreignKeys(right) });
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [key, open]);
  const visible = fields?.key === key ? fields : undefined;
  const staleKey = !!matchKey && !visible?.keys.some(key => sameSqliteTableTransferMatchKey(key, matchKey));
  const selected = new Map(columns?.map(pair => [pair.name, pair.source]) ?? visible?.target.flatMap(({ name, primary }) => {
    if (matchKey && primary && !matchKey.columns.includes(name)) return [];
    const matched = visible.defaults.find(column => fold(column) === fold(name));
    return matched ? [[name, matched] as const] : [];
  }));
  const converted = new Set(remaps.flatMap(item => item.target.pairs.map(pair => fold(pair.local))));
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{text.mapping(sourceTable)}</summary>
    {error ? <ErrorBox message={error}/> : !visible ? open && <p role="status">{text.mappingLoading}</p> : <>
      {allowMatchKey && <Field label={text.matchKey(sourceTable)}>
        <select aria-label={text.matchKey(sourceTable)} value={staleKey ? 'stale' : matchKey ? 'key:' + matchKey.name : ''}
          onChange={event => onMatchKey(visible.keys.find(key => 'key:' + key.name === event.target.value))}>
          <option value="">{text.primaryKey}</option>
          {staleKey && <option value="stale" disabled>{text.matchKeyUnavailable}</option>}
          {visible.keys.map(key => <option key={key.name} value={'key:' + key.name}>{text.uniqueKey(key.name, key.columns)}</option>)}
        </select>
      </Field>}
      {matchKey && <p>{text.uniqueKeyHint}</p>}
      <SqliteTransferForeignKeys source={source} target={target} sourceTables={sourceTables} targetTables={targetTables}
        sourceKeys={visible.sourceKeys} targetKeys={visible.targetKeys} drafts={remaps} onChange={onRemaps}/>
      {visible.target.map(({ name }) => <Field key={name} label={name}><select aria-label={text.mapColumn(sourceTable, name)} value={converted.has(fold(name)) ? '' : selected.get(name) ?? ''} disabled={converted.has(fold(name))} onChange={event => {
        if (event.target.value) selected.set(name, event.target.value); else selected.delete(name);
        onChange([...selected].map(([name, source]) => ({ source, name })));
      }}><option value="">{converted.has(fold(name)) ? text.convertedForeignKey : text.skipColumn}</option>{visible.source.map(column => <option key={column} value={column}>{column}</option>)}</select></Field>)}
      {columns?.length === 0 && !remaps.length && <p role="alert">{text.mappingRequired}</p>}
      {columns && <button type="button" onClick={() => onChange(undefined)}>{text.resetMapping}</button>}
    </>}
  </details>;
}
