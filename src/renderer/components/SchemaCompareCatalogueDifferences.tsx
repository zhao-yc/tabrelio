import { useState } from 'react';
import type { ComparePair } from '../../shared/dataCompareBatch';
import { batchPairLimit } from '../../shared/dataCompareBatch';
import type { SchemaCompareCreation } from '../../shared/dataCompareProfiles';
import { mysqlBackupTableName } from '../../shared/mysqlDatabaseBackup';
import { mysqlDataTransferLimits } from '../../shared/mysqlDataTransfer';
import type { SchemaCompareCatalogueObject } from '../../shared/schemaCompare';
import { mysqlDataTransferZh } from '../locales/mysqlDataTransfer.zh-CN';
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
    if (!innoDB && !view || paired.has(name) || (view ? exact.get(name)?.view : exact.get(name)?.innoDB)) continue;
    (names.has(name.toLowerCase()) ? conflicts : missing).push(name);
  }
  return { missing, conflicts };
}

/** 方案载入和执行入口都使用当前对象种类和名称，避免把补建自动改为覆盖。 */
export function mysqlStructureCreationIssue([left, right]: readonly [readonly SchemaCompareCatalogueObject[], readonly SchemaCompareCatalogueObject[]],
  creations: readonly SchemaCompareCreation[]): string | undefined {
  const sources = new Map(left.map(object => [object.name, object]));
  const occupied = new Set(right.map(object => object.name.toLowerCase()));
  const malformed = creations.some(item => !mysqlBackupTableName.safeParse(item.target).success);
  if (malformed || new Set(creations.map(item => item.target.toLowerCase())).size !== creations.length) return text.creationNameInvalid;
  for (const { source, target, kind } of creations) {
    const object = sources.get(source);
    if (!(kind === 'view' ? object?.view : object?.innoDB)) return text.creationSourceUnavailable(source);
    if (occupied.has(target.toLowerCase())) return text.creationTargetUnavailable(target);
  }
}

export function SchemaCompareCatalogueDifferences({ catalogue, pairs, viewPairs, creations, onCreationsChange, onViewPairsChange, disabled,
  includeDependencies, triggerOption, create, compareViews }: {
  catalogue: [SchemaCompareCatalogueObject[], SchemaCompareCatalogueObject[]];
  pairs: readonly ComparePair[];
  viewPairs: readonly ComparePair[];
  creations: readonly SchemaCompareCreation[];
  onCreationsChange(creations: SchemaCompareCreation[]): void;
  onViewPairsChange(views: ComparePair[]): void;
  disabled: boolean;
  includeDependencies?(): void;
  triggerOption?: { checked: boolean; onChange(checked: boolean): void };
  create(creations: readonly SchemaCompareCreation[]): void;
  compareViews(views: readonly ComparePair[]): void;
}) {
  const [categoryChoice, setCategory] = useState<Category>();
  const category = categoryChoice ?? (viewPairs.length ? 'viewPairs' : 'sourceOnly');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [uncheckedTargets, setUncheckedTargets] = useState(() => new Map<string, string>());
  const [editingView, setEditingView] = useState('');
  const [bulkError, setBulkError] = useState('');
  const [left, right] = catalogue;
  const views = new Set(left.filter(object => object.view).map(object => object.name));
  const targetViews = right.filter(object => object.view && mysqlBackupTableName.safeParse(object.name).success).map(object => object.name);
  const targets = new Set(targetViews);
  const existing = [...pairs, ...viewPairs.filter(pair => targets.has(pair.target))];
  const source = differences(left, right, new Set(existing.map(pair => pair.source)));
  const target = differences(right, left, new Set(existing.map(pair => pair.target)));
  const names = { sourceOnly: source.missing, targetOnly: target.missing, conflicts: [...new Set([...source.conflicts, ...target.conflicts])], viewPairs: [...views] };
  const comparing = category === 'viewPairs';
  const candidates = new Set([...source.missing, ...source.conflicts]);
  const selected = comparing ? viewPairs.map(pair => pair.source) : creations.map(item => item.source);
  const pending = new Set(creations.map(item => item.source.toLowerCase()));
  const pairedViews = new Set(viewPairs.map(item => item.source.toLowerCase()));
  const reservedViewTargets = new Set([...viewPairs, ...creations].map(item => item.target.toLowerCase()));
  const selectedViews = creations.filter(item => item.kind === 'view').length;
  const selectedNames = new Set(selected.map(name => name.toLowerCase()));
  const chosenTargets = new Map(viewPairs.map(pair => [pair.source, pair.target]));
  const pairError = viewPairs.some(pair => !views.has(pair.source) || !targets.has(pair.target)) ? text.viewTargetRequired :
    new Set(viewPairs.map(pair => pair.target.toLowerCase())).size !== viewPairs.length ? text.duplicateViewTarget : '';
  const matching = names[category].filter(name => name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const pageCount = Math.max(1, Math.ceil(matching.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const limit = mysqlDataTransferLimits.tables;
  const creationError = mysqlStructureCreationIssue(catalogue, creations);
  const selectionEnabled = category !== 'targetOnly';
  const selectedInFilter = new Set(matching.filter(name => comparing || candidates.has(name)));
  const canBulkAdd = (name: string) => {
    const key = name.toLowerCase();
    return !selectedNames.has(key) && (comparing ? targets.has(name) && !pending.has(key) && !reservedViewTargets.has(key)
      : candidates.has(name) && !pairedViews.has(key) && mysqlBackupTableName.safeParse(name).success);
  };

  /** 筛选范围独立于当前页。先计算整批预算和名称占用，再一次更新清单。 */
  function addFiltered() {
    if (disabled || !selectionEnabled) return;
    const names = matching.filter(canBulkAdd);
    if (!names.length) return;
    if (new Set(names.map(name => name.toLowerCase())).size !== names.length) { setBulkError(text.ambiguousBulkNames); return; }
    const newViews = names.filter(name => views.has(name)).length;
    if (selected.length + names.length > limit || viewPairs.length + selectedViews + newViews > limit ||
        pairs.length + creations.length - selectedViews + names.length - newViews > batchPairLimit) {
      setBulkError(text.creationLimit); return;
    }
    if (comparing) onViewPairsChange([...viewPairs, ...names.map(source => ({ source, target: source }))]);
    else onCreationsChange([...creations, ...names.map((source): SchemaCompareCreation => ({ source, target: source,
      kind: views.has(source) ? 'view' : 'table' }))]);
    setBulkError('');
  }

  function clearFiltered() {
    if (disabled || !selectionEnabled) return;
    if (comparing) {
      setUncheckedTargets(previous => new Map([...previous, ...viewPairs.filter(pair => selectedInFilter.has(pair.source))
        .map(pair => [pair.source, pair.target] as const)]));
      onViewPairsChange(viewPairs.filter(pair => !selectedInFilter.has(pair.source)));
      if (selectedInFilter.has(editingView)) setEditingView('');
    } else onCreationsChange(creations.filter(item => !selectedInFilter.has(item.source)));
    setBulkError('');
  }

  return <details className="schema-compare-catalogue-differences">
    <summary>{text.catalogueDifferences} · {text.sourceOnly(source.missing.length)} · {text.targetOnly(target.missing.length)} · {text.conflicts(names.conflicts.length)}</summary>
    <fieldset disabled={disabled} className="schema-compare-catalogue-fields">
      <p>{text.catalogueScope}</p>
      <div className="schema-compare-pair-form">
        <Field label={text.catalogueCategory}><select aria-label={text.catalogueCategory} value={category} onChange={event => {
          setCategory(event.target.value as Category); setPage(0); setEditingView(''); setBulkError('');
        }}>{categories.map(value => <option key={value} value={value}>{text[value](names[value].length)}</option>)}</select></Field>
        <Field label={text.filterDifferences}><input type="search" aria-label={text.filterDifferences} value={filter} onChange={event => {
          setFilter(event.target.value); setPage(0); setBulkError('');
        }}/></Field>
      </div>
      {selectionEnabled && <div className="schema-compare-pair-actions">
        <button type="button" disabled={!matching.some(canBulkAdd)} onClick={addFiltered}>{comparing ? text.pairFilteredViews : text.selectFilteredCreations}</button>
        <button type="button" disabled={!selected.some(name => selectedInFilter.has(name))} onClick={clearFiltered}>{text.clearFilteredObjects}</button>
      </div>}
      {bulkError && <p role="alert">{bulkError}</p>}
      {!matching.length ? <p>{text.noDifferences}</p> : <ul>{matching.slice(current * pageSize, (current + 1) * pageSize).map(name => {
        const checked = selected.includes(name), supported = mysqlBackupTableName.safeParse(name).success;
        const targetView = comparing ? chosenTargets.get(name) ?? '' : '';
        const targetAvailable = targets.has(targetView);
        const canCreate = candidates.has(name) && category !== 'targetOnly' && !comparing;
        const kindFull = views.has(name) ? viewPairs.length + selectedViews >= limit : pairs.length + creations.length - selectedViews >= batchPairLimit;
        const reserved = comparing ? pending.has(name.toLowerCase()) || viewPairs.length + selectedViews >= limit
          : pairedViews.has(name.toLowerCase()) || kindFull;
        return <li key={name}>{canCreate || comparing ? <><label>
          <input type="checkbox" checked={checked} disabled={!supported || !checked && (selected.length >= limit || selectedNames.has(name.toLowerCase()) || reserved)}
            onChange={event => {
              const next = event.target.checked;
              setBulkError('');
              if (comparing && next) {
                const remembered = uncheckedTargets.get(name);
                onViewPairsChange([...viewPairs, { source: name, target: remembered || (targets.has(name) ? name : '') }]);
              } else if (comparing) {
                setUncheckedTargets(previous => new Map(previous).set(name, targetView));
                onViewPairsChange(viewPairs.filter(pair => pair.source !== name));
              } else onCreationsChange(next ? [...creations, { source: name, target: name, kind: views.has(name) ? 'view' : 'table' }]
                : creations.filter(item => item.source !== name));
              if (!next && editingView === name) setEditingView('');
            }}/>
          {' '}{name}{views.has(name) && ' · ' + text.view}{!supported && ' · ' + text.cannotCreateName}
        </label>{comparing && checked && <>
          {' '}<button type="button" aria-label={text.pairView(name)} aria-expanded={editingView === name}
            onClick={() => setEditingView(editingView === name ? '' : name)}>{targetAvailable ? targetView : text.chooseViewTarget}</button>
          {editingView === name && <Field label={text.viewTarget(name)}><select aria-label={text.viewTarget(name)}
            value={targetAvailable && targetView !== name ? targetView : ''} onChange={event => {
              const target = event.target.value || (targets.has(name) ? name : '');
              onViewPairsChange(viewPairs.map(pair => pair.source === name ? { source: name, target } : pair));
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
      {comparing && pairError && <p role="alert">{pairError}</p>}
      {!comparing && creations.length > 0 && <fieldset><legend>{text.creationQueue}</legend>
        {triggerOption && <label><input type="checkbox" checked={triggerOption.checked}
          onChange={event => triggerOption.onChange(event.target.checked)}/> {mysqlDataTransferZh.includeTriggers}</label>}
        {creations.map(item => <div className="inline-field" key={item.source}>
          <Field label={text.creationTarget(item.source)}><input aria-label={text.creationTarget(item.source)} value={item.target}
            onChange={event => onCreationsChange(creations.map(other => other === item ? { ...other, target: event.target.value } : other))}/></Field>
          <button type="button" aria-label={text.removeCreation(item.source)}
            onClick={() => { setBulkError(''); onCreationsChange(creations.filter(other => other !== item)); }}>{text.remove}</button>
        </div>)}
        {creationError && <p role="alert">{creationError}</p>}
      </fieldset>}
      <div className="schema-compare-pair-actions">
        {!comparing && includeDependencies && <button type="button" disabled={!creations.length} onClick={includeDependencies}>{text.includeDependencies}</button>}
        {comparing ? <button disabled={!viewPairs.length || !!pairError} onClick={() => compareViews(viewPairs)}>{text.compareViews}</button> :
          <button disabled={!creations.length || !!creationError} onClick={() => create(creations)}>{selectedViews ? text.createObjects : text.create}</button>}
        <span>{text.selectedForCreation(selected.length, limit)}</span>
      </div>
    </fieldset>
  </details>;
}
