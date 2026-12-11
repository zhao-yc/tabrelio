import { useState } from 'react';
import type { ComparePair } from '../../shared/dataCompareBatch';
import { mysqlBackupTableName } from '../../shared/mysqlDatabaseBackup';
import { mysqlDataTransferLimits } from '../../shared/mysqlDataTransfer';
import type { SchemaCompareCatalogueObject } from '../../shared/schemaCompare';
import { schemaCompareBatchZh as text } from '../locales/schemaCompareBatch.zh-CN';
import { Field } from './ui';

const pageSize = 50;
const categories = ['sourceOnly', 'targetOnly', 'conflicts', 'viewPairs'] as const;
type Category = typeof categories[number];

/** 对象种类不一致、其它引擎表和仅大小写不同的名称都视为占用。 */
function differences(left: SchemaCompareCatalogueObject[], right: SchemaCompareCatalogueObject[], paired: Set<string>) {
  const exact = new Map(right.map(object => [object.name, object]));
  const names = new Set(right.map(object => object.name.toLowerCase()));
  const missing: string[] = [], conflicts: string[] = [];
  for (const { name, innoDB, view } of left) {
    if (!innoDB && !view || innoDB && paired.has(name) || (view ? exact.get(name)?.view : exact.get(name)?.innoDB)) continue;
    (names.has(name.toLowerCase()) ? conflicts : missing).push(name);
  }
  return { missing, conflicts };
}

export function SchemaCompareCatalogueDifferences({ catalogue, pairs, disabled, create, compareViews }: {
  catalogue: [SchemaCompareCatalogueObject[], SchemaCompareCatalogueObject[]];
  pairs: readonly ComparePair[];
  disabled: boolean;
  create(tables: string[], views: string[]): void;
  compareViews(views: ComparePair[]): void;
}) {
  const [category, setCategory] = useState<Category>('sourceOnly');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<string[]>([]);
  const [viewSelection, setViewSelection] = useState<string[]>([]);
  const [viewOverrides, setViewOverrides] = useState(() => new Map<string, string>());
  const [editingView, setEditingView] = useState('');
  const [left, right] = catalogue;
  const views = new Set(left.filter(object => object.view).map(object => object.name));
  const targetViews = right.filter(object => object.view && mysqlBackupTableName.safeParse(object.name).success).map(object => object.name);
  const targets = new Set(targetViews);
  const source = differences(left, right, new Set(pairs.map(pair => pair.source)));
  const target = differences(right, left, new Set(pairs.map(pair => pair.target)));
  const names = { sourceOnly: source.missing, targetOnly: target.missing, conflicts: [...new Set([...source.conflicts, ...target.conflicts])], viewPairs: [...views] };
  const comparing = category === 'viewPairs';
  const candidates = comparing ? views : new Set(source.missing);
  const selected = (comparing ? viewSelection : selection).filter(name => candidates.has(name));
  const setSelected = comparing ? setViewSelection : setSelection;
  const selectedViews = selected.filter(name => views.has(name));
  const selectedNames = new Set(selected.map(name => name.toLowerCase()));
  const targetFor = (name: string) => {
    const target = viewOverrides.get(name) ?? name;
    return targets.has(target) ? target : '';
  };
  const viewPairs = comparing ? selected.map(source => ({ source, target: targetFor(source) })) : [];
  const pairError = viewPairs.some(pair => !pair.target) ? text.viewTargetRequired :
    new Set(viewPairs.map(pair => pair.target.toLowerCase())).size !== viewPairs.length ? text.duplicateViewTarget : '';
  const matching = names[category].filter(name => name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const pageCount = Math.max(1, Math.ceil(matching.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const limit = mysqlDataTransferLimits.tables;

  return <details className="schema-compare-catalogue-differences">
    <summary>{text.catalogueDifferences} · {text.sourceOnly(source.missing.length)} · {text.targetOnly(target.missing.length)} · {text.conflicts(names.conflicts.length)}</summary>
    <fieldset disabled={disabled} className="schema-compare-catalogue-fields">
      <p>{text.catalogueScope}</p>
      <div className="schema-compare-pair-form">
        <Field label={text.catalogueCategory}><select aria-label={text.catalogueCategory} value={category} onChange={event => {
          setCategory(event.target.value as Category); setPage(0); setEditingView('');
        }}>{categories.map(value => <option key={value} value={value}>{text[value](names[value].length)}</option>)}</select></Field>
        <Field label={text.filterDifferences}><input type="search" aria-label={text.filterDifferences} value={filter} onChange={event => {
          setFilter(event.target.value); setPage(0);
        }}/></Field>
      </div>
      {!matching.length ? <p>{text.noDifferences}</p> : <ul>{matching.slice(current * pageSize, (current + 1) * pageSize).map(name => {
        const checked = selected.includes(name), supported = mysqlBackupTableName.safeParse(name).success;
        const targetView = comparing ? targetFor(name) : '';
        return <li key={name}>{category === 'sourceOnly' || comparing ? <><label>
          <input type="checkbox" checked={checked} disabled={!supported || !checked && (selected.length >= limit || selectedNames.has(name.toLowerCase()))}
            onChange={event => {
              const next = event.target.checked;
              setSelected(next ? [...selected, name] : selected.filter(value => value !== name));
              if (!next && editingView === name) setEditingView('');
            }}/>
          {' '}{name}{views.has(name) && ' · ' + text.view}{!supported && ' · ' + text.cannotCreateName}
        </label>{comparing && checked && <>
          {' '}<button type="button" aria-label={text.pairView(name)} aria-expanded={editingView === name}
            onClick={() => setEditingView(editingView === name ? '' : name)}>{targetView || text.chooseViewTarget}</button>
          {editingView === name && <Field label={text.viewTarget(name)}><select aria-label={text.viewTarget(name)}
            value={viewOverrides.has(name) ? targetView : ''} onChange={event => {
              const value = event.target.value;
              setViewOverrides(previous => {
                const next = new Map(previous);
                if (value) next.set(name, value); else next.delete(name);
                return next;
              });
            }}>
            <option value="">{text.automaticViewTarget}</option>
            {targetViews.map(target => <option key={target} value={target}>{target}</option>)}
          </select></Field>}
        </>}</> : name}</li>;
      })}</ul>}
      {pageCount > 1 && <div className="schema-compare-pair-actions">
        <button disabled={current === 0} onClick={() => setPage(current - 1)}>{text.previous}</button>
        <span>{text.page(current + 1, pageCount)}</span>
        <button disabled={current === pageCount - 1} onClick={() => setPage(current + 1)}>{text.next}</button>
      </div>}
      {pairError && <p role="alert">{pairError}</p>}
      <div className="schema-compare-pair-actions">
        {comparing ? <button disabled={!viewPairs.length || !!pairError} onClick={() => compareViews(viewPairs)}>{text.compareViews}</button> :
          <button disabled={!selected.length} onClick={() => create(selected.filter(name => !views.has(name)), selectedViews)}>{selectedViews.length ? text.createObjects : text.create}</button>}
        <span>{text.selectedForCreation(selected.length, limit)}</span>
      </div>
    </fieldset>
  </details>;
}
