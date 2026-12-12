import { useMemo, useState } from 'react';
import { postgresStructureCreationPairSchema, type PostgresStructureCatalogueObject } from '../../shared/postgresStructureCompare';
import { postgresViewPairSchema } from '../../shared/postgresViewCompare';
import { postgresStructureBatchZh as text } from '../locales/postgresStructureBatch.zh-CN';
import { Field } from './ui';

const categories = ['matched', 'sourceOnly', 'targetOnly', 'conflicts'] as const;
type Category = typeof categories[number];
type Kind = PostgresStructureCatalogueObject['kind'];
type Row = { name: string; source?: Kind; target?: Kind };
export type PostgresDirectoryCandidate = { name: string; kind: 'table' | 'view'; create: boolean };
export type PostgresDirectoryCapacity = { tables: number; creations: number; views: number };
export type PostgresStructureCatalogue = [PostgresStructureCatalogueObject[], PostgresStructureCatalogueObject[]];

/** 仅按限定名匹配。已有手动配对占用的行保留其方向，单侧名称仍与另一侧的完整目录核对。 */
export function postgresDirectoryDifferences([source, target]: PostgresStructureCatalogue,
  usedSource: ReadonlySet<string>, usedTarget: ReadonlySet<string>): Record<Category, Row[]> {
  const from = new Map(source.map(object => [object.name, object.kind]));
  const to = new Map(target.map(object => [object.name, object.kind]));
  const rows: Record<Category, Row[]> = { matched: [], sourceOnly: [], targetOnly: [], conflicts: [] };
  for (const name of new Set([...from.keys(), ...to.keys()])) {
    const left = from.get(name), right = to.get(name), row = { name, source: left, target: right };
    const availableLeft = left && left !== 'occupied' && !usedSource.has(name);
    const availableRight = right && right !== 'occupied' && !usedTarget.has(name);
    if (availableLeft && availableRight && left === right) rows.matched.push(row);
    else if (availableLeft && !right) rows.sourceOnly.push(row);
    else if (availableRight && !left) rows.targetOnly.push(row);
    else if ((availableLeft || availableRight) && left !== right) rows.conflicts.push(row);
  }
  return rows;
}

function candidate({ name, source }: Row, create: boolean): PostgresDirectoryCandidate | undefined {
  if (!source || source === 'occupied') return;
  const pair = { source: name, target: name };
  if (create && !(source === 'table' ? postgresStructureCreationPairSchema.safeParse(pair).success :
    postgresViewPairSchema.safeParse({ ...pair, create }).success)) return;
  return { name, kind: source, create };
}

export function PostgresStructureCatalogueDifferences({ rows, filter, capacity, disabled, add }: {
  rows: Record<Category, Row[]>;
  filter: string;
  capacity: PostgresDirectoryCapacity;
  disabled: boolean;
  add(items: PostgresDirectoryCandidate[]): Promise<boolean>;
}) {
  const [category, setCategory] = useState<Category>('matched');
  const [position, setPosition] = useState<{ filter: string; page: number }>();
  const [choices, setChoices] = useState<string[]>([]);
  const pageSize = 50;
  const actions = useMemo(() => new Map([...rows.matched.map(row => candidate(row, false)), ...rows.sourceOnly.map(row => candidate(row, true))]
    .flatMap(item => item ? [[item.name, item] as const] : [])), [rows]);
  const selected = choices.flatMap(name => actions.get(name) ?? []);
  const chosen = new Set(selected.map(item => item.name));
  const visible = rows[category].filter(row => row.name.toLowerCase().includes(filter));
  const page = position?.filter === filter ? position.page : 0;
  const current = Math.min(page, Math.max(0, Math.ceil(visible.length / pageSize) - 1));
  const pageRows = visible.slice(current * pageSize, (current + 1) * pageSize);
  const shown = category === 'matched' || category === 'sourceOnly';
  const remaining = { ...capacity };
  for (const { kind, create } of selected) {
    if (kind === 'view') remaining.views--;
    else { remaining.tables--; if (create) remaining.creations--; }
  }

  function withCandidates(candidates: PostgresDirectoryCandidate[]) {
    const room = { ...remaining };
    const accepted: string[] = [];
    for (const { name, kind, create } of candidates) {
      if (chosen.has(name)) continue;
      if (kind === 'view') {
        if (room.views > 0) { room.views--; accepted.push(name); }
      } else if (room.tables > 0 && (!create || room.creations > 0)) {
        room.tables--;
        if (create) room.creations--;
        accepted.push(name);
      }
    }
    return accepted;
  }

  const pageChoices = withCandidates(pageRows.flatMap(row => actions.get(row.name) ?? []));
  return <details className="schema-compare-catalogue-differences">
    <summary>{text.objectCatalogue} · {text.objectCategories.matched} {rows.matched.length} · {text.objectCategories.sourceOnly} {rows.sourceOnly.length} · {text.objectCategories.conflicts} {rows.conflicts.length}</summary>
    <fieldset className="schema-compare-catalogue-fields" disabled={disabled}>
      <Field label={text.catalogueCategory}><select aria-label={text.catalogueCategory} value={category} onChange={event => {
        setCategory(event.target.value as Category); setPosition(undefined);
      }}>{categories.map(value => <option key={value} value={value}>{text.objectCategories[value]}（{rows[value].length}）</option>)}</select></Field>
      {shown && <div className="inline-field">
        <button type="button" disabled={!pageChoices.length} onClick={() => setChoices([...chosen, ...pageChoices])}>{text.selectObjectPage}</button>
        <button type="button" disabled={!chosen.size} onClick={() => setChoices([])}>{text.clearObjects}</button>
      </div>}
      {!pageRows.length ? <p>{text.noDifferences}</p> : <ul>{pageRows.map(row => {
        const option = actions.get(row.name);
        const label = row.name + ' · ' + (category === 'conflicts' ? text.objectTypes(row.source, row.target) : text.objectKind[(row.source ?? row.target)!]);
        return <li key={row.name}>{shown && option ? <label><input type="checkbox" checked={chosen.has(row.name)}
          disabled={!chosen.has(row.name) && !withCandidates([option]).length} onChange={event => setChoices(event.target.checked
            ? [...chosen, row.name] : [...chosen].filter(name => name !== row.name))}/> {label}</label> : label}</li>;
      })}</ul>}
      {visible.length > pageSize && <div className="inline-field">
        <button type="button" disabled={current === 0} onClick={() => setPosition({ filter, page: current - 1 })}>{text.previous}</button>
        <span>{text.page(current + 1, Math.ceil(visible.length / pageSize))}</span>
        <button type="button" disabled={(current + 1) * pageSize >= visible.length} onClick={() => setPosition({ filter, page: current + 1 })}>{text.next}</button>
      </div>}
      <div className="inline-field">
        <button type="button" disabled={!selected.length} onClick={async () => { if (await add(selected)) setChoices([]); }}>{text.addCatalogueObjects}</button>
        <span>{text.selectedObjects(selected.length)}</span>
      </div>
    </fieldset>
  </details>;
}
