import { useState } from 'react';
import type { ComparePair } from '../../shared/dataCompareBatch';
import { mysqlBackupTableName } from '../../shared/mysqlDatabaseBackup';
import { mysqlDataTransferLimits } from '../../shared/mysqlDataTransfer';
import type { SchemaCompareCatalogueObject } from '../../shared/schemaCompare';
import { schemaCompareBatchZh as text } from '../locales/schemaCompareBatch.zh-CN';
import { Field } from './ui';

const pageSize = 50;
const categories = ['sourceOnly', 'targetOnly', 'conflicts', 'commonViews'] as const;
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
  compareViews(views: string[]): void;
}) {
  const [category, setCategory] = useState<Category>('sourceOnly');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<string[]>([]);
  const [left, right] = catalogue;
  const views = new Set(left.filter(object => object.view).map(object => object.name));
  const commonViews = right.filter(object => object.view && views.has(object.name)).map(object => object.name);
  const source = differences(left, right, new Set(pairs.map(pair => pair.source)));
  const target = differences(right, left, new Set(pairs.map(pair => pair.target)));
  const names = { sourceOnly: source.missing, targetOnly: target.missing, conflicts: [...new Set([...source.conflicts, ...target.conflicts])], commonViews };
  const comparing = category === 'commonViews';
  const candidates = new Set(comparing ? commonViews : source.missing);
  const selected = selection.filter(name => candidates.has(name));
  const selectedViews = selected.filter(name => views.has(name));
  const selectedNames = new Set(selected.map(name => name.toLowerCase()));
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
          setCategory(event.target.value as Category); setPage(0);
        }}>{categories.map(value => <option key={value} value={value}>{text[value](names[value].length)}</option>)}</select></Field>
        <Field label={text.filterDifferences}><input type="search" aria-label={text.filterDifferences} value={filter} onChange={event => {
          setFilter(event.target.value); setPage(0);
        }}/></Field>
      </div>
      {!matching.length ? <p>{text.noDifferences}</p> : <ul>{matching.slice(current * pageSize, (current + 1) * pageSize).map(name => {
        const checked = selected.includes(name), supported = mysqlBackupTableName.safeParse(name).success;
        return <li key={name}>{category === 'sourceOnly' || comparing ? <label>
          <input type="checkbox" checked={checked} disabled={!supported || !checked && (selected.length >= limit || selectedNames.has(name.toLowerCase()))}
            onChange={event => setSelection(event.target.checked ? [...selected, name] : selected.filter(value => value !== name))}/>
          {' '}{name}{views.has(name) && ' · ' + text.view}{!supported && ' · ' + text.cannotCreateName}
        </label> : name}</li>;
      })}</ul>}
      {pageCount > 1 && <div className="schema-compare-pair-actions">
        <button disabled={current === 0} onClick={() => setPage(current - 1)}>{text.previous}</button>
        <span>{text.page(current + 1, pageCount)}</span>
        <button disabled={current === pageCount - 1} onClick={() => setPage(current + 1)}>{text.next}</button>
      </div>}
      <div className="schema-compare-pair-actions">
        {comparing ? <button disabled={!selected.length} onClick={() => compareViews(selected)}>{text.compareViews}</button> :
          <button disabled={!selected.length} onClick={() => create(selected.filter(name => !views.has(name)), selectedViews)}>{selectedViews.length ? text.createObjects : text.create}</button>}
        <span>{text.selectedForCreation(selected.length, limit)}</span>
      </div>
    </fieldset>
  </details>;
}
