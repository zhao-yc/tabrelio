import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { parsePostgresCatalogName, postgresIdentifier } from '../../shared/postgresSql';
import { postgresStructureCreationPairSchema, type PostgresStructureCatalogueObject, type PostgresStructureSchemaPair,
  type PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import { postgresViewPairSchema } from '../../shared/postgresViewCompare';
import { postgresStructureBatchZh as text } from '../locales/postgresStructureBatch.zh-CN';
import { Field } from './ui';

const categories = ['matched', 'sourceOnly', 'targetOnly', 'conflicts'] as const;
type Category = typeof categories[number];
type Kind = PostgresStructureCatalogueObject['kind'];
type Row = { name: string; targetName?: string; source?: Kind; target?: Kind; sourcePartition?: true };
export type PostgresDirectoryCandidate = { source: string; target: string; kind: 'table' | 'view'; create: boolean };
export type PostgresDirectoryCapacity = { tables: number; creations: number; views: number };
export type PostgresDirectorySelection = { category: Category; choices: string[]; open: boolean };
export type PostgresStructureCatalogue = [PostgresStructureCatalogueObject[], PostgresStructureCatalogueObject[]];

const qualified = (schema: string, name: string) => postgresIdentifier(schema) + '.' + postgresIdentifier(name);

function schemaObjects(objects: readonly PostgresStructureCatalogueObject[], schema?: string) {
  return new Map(objects.flatMap(({ name, kind }) => {
    if (schema === undefined) return [[name, kind] as const];
    const parts = parsePostgresCatalogName(name);
    return parts?.schema === schema ? [[parts.name, kind] as const] : [];
  }));
}

/** 占用查询用对端 schema 的实际限定名，不能把来源 schema 原样送到目标去查。 */
export function postgresDirectoryCounterparts(objects: PostgresStructureCatalogueObject[], ownSchema?: string, oppositeSchema?: string) {
  return oppositeSchema === undefined ? objects.map(item => item.name)
    : [...schemaObjects(objects, ownSchema).keys()].map(name => qualified(oppositeSchema, name));
}

/** 默认按限定名，指定 schema 后按短名。已有配对仍按各侧的实际限定名排除。 */
export function postgresDirectoryDifferences([source, target]: PostgresStructureCatalogue,
  usedSource: ReadonlySet<string>, usedTarget: ReadonlySet<string>, schemas?: PostgresStructureSchemaPair): Record<Category, Row[]> {
  const from = schemaObjects(source, schemas?.source), to = schemaObjects(target, schemas?.target);
  const partitions = new Set(source.filter(item => item.partition).map(item => item.name));
  const rows: Record<Category, Row[]> = { matched: [], sourceOnly: [], targetOnly: [], conflicts: [] };
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    const name = schemas ? qualified(schemas.source, key) : key;
    const destination = schemas ? qualified(schemas.target, key) : key;
    const left = from.get(key), right = to.get(key);
    const row: Row = { name, ...(name === destination ? {} : { targetName: destination }), source: left, target: right,
      ...(partitions.has(name) ? { sourcePartition: true } : {}) };
    const availableLeft = left && left !== 'occupied' && !usedSource.has(name);
    const availableRight = right && right !== 'occupied' && !usedTarget.has(destination);
    if (availableLeft && availableRight && left === right) rows.matched.push(row);
    else if (availableLeft && !right) rows.sourceOnly.push(row);
    else if (availableRight && !left) rows.targetOnly.push(row);
    else if ((availableLeft || availableRight) && left !== right) rows.conflicts.push(row);
  }
  return rows;
}

function candidate({ name, targetName, source, sourcePartition }: Row, create: boolean): PostgresDirectoryCandidate | undefined {
  if (!source || source === 'occupied' || create && sourcePartition) return;
  const pair = { source: name, target: targetName ?? name };
  if (create && !(source === 'table' ? postgresStructureCreationPairSchema.safeParse(pair).success :
    postgresViewPairSchema.safeParse({ ...pair, create }).success)) return;
  return { ...pair, kind: source, create };
}

export function PostgresStructureCatalogueDifferences({ rows, filter, capacity, disabled, selection, changeSelection, includeDependencies, configure, add }: {
  rows: Record<Category, Row[]>;
  filter: string;
  capacity: PostgresDirectoryCapacity;
  disabled: boolean;
  selection: PostgresDirectorySelection;
  changeSelection: Dispatch<SetStateAction<PostgresDirectorySelection>>;
  includeDependencies(selected: PostgresDirectoryCandidate[], candidates: ReadonlyMap<string, PostgresDirectoryCandidate>): void;
  configure(tables: PostgresStructureTablePair[]): void;
  add(items: PostgresDirectoryCandidate[]): Promise<boolean>;
}) {
  const { category, choices } = selection;
  const [position, setPosition] = useState<{ filter: string; page: number }>();
  const setChoices = (choices: string[]) => changeSelection(current => ({ ...current, choices }));
  const pageSize = 50;
  const actions = useMemo(() => new Map([...rows.matched.map(row => candidate(row, false)), ...rows.sourceOnly.map(row => candidate(row, true))]
    .flatMap(item => item ? [[item.source, item] as const] : [])), [rows]);
  const selected = choices.flatMap(name => actions.get(name) ?? []);
  const missingTables = selected.filter(item => item.kind === 'table' && item.create).map(({ source, target }) => ({ source, target }));
  const chosen = new Set(selected.map(item => item.source));
  const visible = rows[category].filter(row => row.name.toLowerCase().includes(filter) || row.targetName?.toLowerCase().includes(filter));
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
    for (const { source: name, kind, create } of candidates) {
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
  return <details className="schema-compare-catalogue-differences" open={selection.open} onToggle={event => {
    const open = event.currentTarget.open;
    changeSelection(current => open === current.open ? current : { ...current, open });
  }}>
    <summary>{text.objectCatalogue} · {text.objectCategories.matched} {rows.matched.length} · {text.objectCategories.sourceOnly} {rows.sourceOnly.length} · {text.objectCategories.conflicts} {rows.conflicts.length}</summary>
    <fieldset className="schema-compare-catalogue-fields" disabled={disabled}>
      <Field label={text.catalogueCategory}><select aria-label={text.catalogueCategory} value={category} onChange={event => {
        const category = event.target.value as Category;
        changeSelection(current => ({ ...current, category })); setPosition(undefined);
      }}>{categories.map(value => <option key={value} value={value}>{text.objectCategories[value]}（{rows[value].length}）</option>)}</select></Field>
      {shown && <div className="inline-field">
        <button type="button" disabled={!pageChoices.length} onClick={() => setChoices([...chosen, ...pageChoices])}>{text.selectObjectPage}</button>
        <button type="button" disabled={!chosen.size} onClick={() => setChoices([])}>{text.clearObjects}</button>
      </div>}
      {!pageRows.length ? <p>{text.noDifferences}</p> : <ul>{pageRows.map(row => {
        const option = actions.get(row.name);
        const names = row.targetName ? category === 'targetOnly' ? row.targetName : `${row.name} → ${row.targetName}` : row.name;
        const label = names + ' · ' + (category === 'conflicts' ? text.objectTypes(row.source, row.target)
          : category === 'sourceOnly' && row.sourcePartition ? text.partitionRequiresRoot : text.objectKind[(row.source ?? row.target)!]);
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
        <button type="button" disabled={!selected.length} onClick={() => includeDependencies(selected, actions)}>{text.includeDependencies}</button>
        {missingTables.length > 0 && <button type="button" onClick={() => configure(missingTables)}>{text.configureCreation(missingTables.length)}</button>}
        <span>{text.selectedObjects(selected.length)}</span>
      </div>
    </fieldset>
  </details>;
}
