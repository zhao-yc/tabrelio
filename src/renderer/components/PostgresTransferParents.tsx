import { useState } from 'react';
import type { PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import { postgresIdentifier } from '../../shared/postgresSql';
import type { PostgresTableTransferEndpoint } from '../../shared/postgresTableTransfer';
import { errorMessage, invoke } from '../lib';
import { postgresTransferParentsZh as text } from '../locales/postgresTransferParents.zh-CN';
import { ErrorBox, Field } from './ui';

type Scope = Omit<PostgresTableTransferEndpoint, 'table'>;
type Catalogue = { parents: string[]; targets: string[]; truncated: boolean };

export function PostgresTransferParents({ source, target, tables, pairedSources = tables, creating, pairs, disabled, change }: {
  source: Scope;
  target: Scope;
  tables: readonly string[];
  pairedSources?: readonly string[];
  creating: readonly string[];
  pairs: readonly PostgresStructureTablePair[];
  disabled: boolean;
  change(pairs: PostgresStructureTablePair[]): void;
}) {
  const [catalogue, setCatalogue] = useState<Catalogue>();
  const [expanded, setExpanded] = useState(pairs.length > 0);
  const [search, setSearch] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const selected = new Map(pairs.map(pair => [pair.source, pair.target]));
  const parents = [...new Set([...(catalogue?.parents ?? []), ...selected.keys()])];
  const proposed = new Set(creating);

  /** 目录只在用户展开工作流后读取。按选中来源表核对外键，排除自引用和同批待建父表。 */
  async function load() {
    setRunning(true);
    setError('');
    try {
      const [structures, result] = await Promise.all([
        Promise.all(tables.map(table => invoke('postgres.structure.read', { ...source, table }))),
        invoke('postgres.foreignEdit.targets', { ...target, search: search.trim() }),
      ]);
      const pending = new Set(pairedSources);
      const references = structures.flatMap(structure => structure.constraints.flatMap(({ foreign }) =>
        foreign ? [postgresIdentifier(foreign.schema) + '.' + postgresIdentifier(foreign.table)] : []));
      const targets = result.targets.map(({ schema, name }) => postgresIdentifier(schema) + '.' + postgresIdentifier(name));
      setCatalogue({ parents: [...new Set(references.filter(name => !pending.has(name)))].sort(), targets, truncated: result.truncated });
    } catch (reason) {
      setError(errorMessage(reason));
    } finally { setRunning(false); }
  }

  function choose(source: string, target: string) {
    const next = pairs.filter(pair => pair.source !== source);
    change(target ? [...next, { source, target }] : next);
  }

  return <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{text.title}</summary>
    <p>{text.hint}</p>
    <div className="inline-field">
      <Field label={text.search}><input value={search} disabled={disabled || running} maxLength={256}
        onChange={event => setSearch(event.target.value)}/></Field>
      <button type="button" disabled={disabled || running} onClick={() => void load()}>{text.load}</button>
    </div>
    {running && <p role="status">{text.loading}</p>}
    {catalogue && !parents.length && <p>{text.empty}</p>}
    {catalogue?.truncated && <p>{text.truncated}</p>}
    {catalogue?.parents.length && !catalogue.targets.length ? <p>{text.noTargets}</p> : null}
    <ErrorBox message={error}/>
    {parents.map(name => {
      const current = selected.get(name) ?? '';
      const reserved = new Set(pairs.filter(pair => pair.source !== name).map(pair => pair.target));
      const choices = catalogue?.parents.includes(name)
        ? catalogue.targets.filter(table => !proposed.has(table) && !reserved.has(table)) : [];
      return <Field label={name} key={name}>
        <select aria-label={text.targetFor(name)} value={current} disabled={disabled || running} onChange={event => choose(name, event.target.value)}>
          <option value="">{text.original}</option>
          {current && !choices.includes(current) && <option value={current} disabled>{current}</option>}
          {choices.map(table => <option key={table}>{table}</option>)}
        </select>
      </Field>;
    })}
  </details>;
}
