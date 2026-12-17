import { useState } from 'react';
import { crossEngineRebuiltIndexes, crossEngineStoredGeneration, crossEngineMissingParents, crossEngineStructureChangeConflict, crossEngineStructureChangeLimit,
  crossEngineStructureDependencies, crossEngineStructureReviewOnly,
  isCrossEngineMysqlForeignReplacement, isCrossEngineStructureTypeChange,
  crossEngineStructureRenameStatements, crossEngineStructureStatements, type CrossEngineStructurePlan,
  type CrossEngineStructureColumn, type CrossEngineStructureComparison, type CrossEngineStructureIndexOrder,
  type CrossEngineStructureKey, type CrossEngineStructureForeignKey, type CrossEngineStructureCheck } from '../../shared/crossEngineStructureCompare';
import type { CrossEngineStructureConfirmation, CrossEngineStructureTableSelection } from '../../shared/postgresMysqlTransfer';
import { crossEngineStructureReportZh as reportText } from '../../shared/crossEngineStructureReport';
import { structureScriptExportZh as scriptText } from '../../shared/structureScriptExport';
import { chooseCrossEngineStructureDifferences, matchesCrossEngineDifference,
  type CrossEngineDifferenceCategory } from '../crossEngineStructureSelection';
import { crossEngineStructureZh as text } from '../locales/crossEngineStructure.zh-CN';

const dropConfirmations = [
  ['drop-column', 'dropColumnsConfirmed', text.confirmDropColumns],
  ['drop-index', 'dropIndexesConfirmed', text.confirmDropIndexes],
  ['drop-constraint', 'dropConstraintsConfirmed', text.confirmDropConstraints],
] as const;
type DropConfirmations = Omit<CrossEngineStructureConfirmation, 'confirmation'>;

function ConfirmDrops({ required, value, locked, onChange }: {
  required: (typeof dropConfirmations)[number][]; value: DropConfirmations; locked?: boolean;
  onChange(value: DropConfirmations): void;
}) {
  return required.map(([kind, key, label]) => <label key={kind}>
    <input type="checkbox" checked={!!value[key]} disabled={locked}
      onChange={event => onChange({ ...value, [key]: event.target.checked ? true : undefined })}/>{label}
  </label>);
}

function ColumnDefinition({ column }: { column?: CrossEngineStructureColumn }) {
  if (!column) return text.none;
  return <>
    <strong>{column.name}</strong> <code>{column.type}</code>
    <div>{text.columnOrder(column.position)} · {column.nullable ? text.nullable : text.nonNull}
      {column.generated && ' · ' + text.generated}{column.identity && ' · ' + text.identity}</div>
    {column.defaultValue && <div>{text.fieldDefault} <code>{column.defaultValue.kind === 'manual' ? text.manualDefault :
      column.defaultValue.kind === 'timestamp' ? text.timestampDefault(column.defaultValue) :
        column.defaultValue.kind === 'text' ? JSON.stringify(column.defaultValue.value) : column.defaultValue.value}</code></div>}
    {column.comment && <div>{column.comment}</div>}
  </>;
}

function orderedColumns(columns: string[], order?: CrossEngineStructureIndexOrder[]) {
  return columns.map((name, index) => order?.[index] ? name + ' ' + order[index].direction.toUpperCase() : name).join('、');
}

function KeyColumns({ value }: { value?: CrossEngineStructureKey }) {
  return value ? <><div>{value.name}</div><code>{orderedColumns(value.columns, value.order) || text.expression}</code></> : text.none;
}

function ForeignColumns({ value, projected = false }: { value?: CrossEngineStructureForeignKey; projected?: boolean }) {
  return value ? <>{!projected && <div>{value.name}</div>}
    <code>{value.columns.join('、')} → {value.parent} ({value.parentColumns.join('、')})</code>
    <div>{text.foreignActions(value.onDelete, value.onUpdate)}</div>
    {value.validated === false && <div>{text.foreignNotValidated}</div>}</> : text.none;
}

function CheckDefinition({ value }: { value?: CrossEngineStructureCheck }) {
  if (!value) return text.none;
  const status = value.enforced === false ? text.checkDisabled : value.enforced === null ? text.checkEnforcement :
    value.validated === false ? text.checkNotValidated : '';
  return <><div>{value.name}{status && ' · ' + status}</div>
    <code>{value.expression}</code></>;
}

function RebuildIndexesNotice({ plan, selected }: { plan: CrossEngineStructurePlan; selected: readonly string[] }) {
  const indexes = crossEngineRebuiltIndexes(plan.fields.filter(field => selected.includes(field.id)));
  return indexes.length ? <p>{text.enumRebuildIndexes} <code>{indexes.join('、')}</code></p> : null;
}

function GenerationReview({ plan, selected }: { plan: CrossEngineStructurePlan; selected: readonly string[] }) {
  const changes = plan.fields.filter(field => field.kind === 'generation').filter(field => selected.includes(field.id));
  return changes.map(field => <div key={field.id}>
    <p>{text.currentGeneration(field.target)} <code>{field.before}</code></p>
    <p>{text.nextGeneration(field.target)} <code>{field.generation.expression}</code></p>
  </div>);
}

function SyncColumns({ plan, locked, selected, visible, onSelect, onSave, onApply }: {
  plan: CrossEngineStructurePlan; locked: boolean; selected: string[]; visible?: ReadonlySet<string>;
  onSelect(selected: string[]): void; onSave(): void; onApply(selected: string[], confirmation: CrossEngineStructureConfirmation): void;
}) {
  const [review, setReview] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [confirmedDrops, setConfirmedDrops] = useState<DropConfirmations>({});
  const hasCreation = plan.fields[0]?.kind === 'create';
  const hasAddition = plan.fields.some(field => field.kind === 'add');
  const hasRename = plan.fields.some(field => field.kind === 'rename-column');
  const reorder = plan.fields.find(field => field.kind === 'reorder-columns');
  const hasDrop = plan.fields.some(field => field.kind === 'drop-column');
  const hasDropIndexes = plan.fields.some(field => field.kind === 'drop-index');
  const hasDropConstraints = plan.fields.some(field => field.kind === 'drop-constraint');
  const requiredDrops = dropConfirmations.filter(([kind]) => plan.fields.some(field => field.kind === kind && selected.includes(field.id)));
  const hasDefault = plan.fields.some(field => field.kind === 'default');
  const hasTimeDefault = plan.fields.some(field => field.kind === 'default' && field.value?.kind === 'timestamp');
  const hasNullability = plan.fields.some(field => field.kind === 'nullability');
  const hasNarrowing = plan.fields.some(field => field.kind === 'narrow');
  const hasEnum = plan.fields.some(field => field.kind === 'enum-members');
  const hasGenerationChange = plan.fields.some(field => field.kind === 'generation');
  const hasEnumAlignment = plan.fields.some(field => field.kind === 'enum-members' && !field.members.append);
  const hasCapacity = hasNarrowing || plan.fields.some(field => field.kind === 'widen');
  const hasConversion = plan.fields.some(field => field.kind === 'convert');
  const reviewOnly = crossEngineStructureReviewOnly(selected);
  const hasComments = plan.fields.some(field => field.kind === 'column-comment' || field.kind === 'table-comment');
  const hasKeys = plan.fields.some(field => field.kind === 'key' && field.key !== 'index');
  const hasIndexes = plan.fields.some(field => field.kind === 'key' && field.key === 'index');
  const hasForeign = plan.fields.some(field => field.kind === 'foreign');
  const hasChecks = plan.fields.some(field => field.kind === 'check');
  const headings = [hasCreation && text.createMissing, hasAddition && text.addMissing, hasRename && text.renameColumns, hasDrop && text.dropExtra,
    reorder && text.reorderColumns,
    hasDropIndexes && text.dropExtraIndexes, hasDropConstraints && text.dropExtraConstraints, hasDefault && text.syncDefaults,
    hasNullability && text.syncNullability, hasCapacity && text.syncCapacity, hasEnum && text.syncEnums,
    hasConversion && text.syncNumericTypes, hasGenerationChange && text.syncGeneration, hasComments && text.syncComments,
    hasKeys && text.syncKeys, hasIndexes && text.syncIndexes, hasForeign && text.syncForeignKeys, hasChecks && text.syncChecks].filter(Boolean);
  const heading = headings.length > 1 ? text.syncFields : headings[0];
  const sync = hasRename || reorder || hasDrop || hasDropIndexes || hasDropConstraints || hasDefault || hasNullability || hasCapacity || hasEnum || hasConversion || hasComments ||
    hasGenerationChange || hasKeys || hasIndexes || hasForeign || hasChecks;
  const missingParents = crossEngineMissingParents(plan, selected, new Set());
  const conflict = crossEngineStructureChangeConflict(plan, selected);
  return <details>
    <summary>{heading}</summary>
    {plan.fields.some(field => field.kind === 'add' && !field.generation) && <p>{text.additionScope}</p>}
    {plan.fields.some(field => field.kind === 'add' && field.generation) && <p>{text.storedGenerationScope}</p>}
    {hasGenerationChange && <p>{text.replaceGenerationScope}</p>}
    {hasRename && plan.mysql && <p>{text.mysqlRenameScope}</p>}
    {reorder && <p>{text.reorderColumnScope}{reorder.algorithm === 'INPLACE' && ' ' + text.mysqlReorderRebuild}</p>}
    {hasDrop && plan.mysql && <p>{text.mysqlDropColumnScope}</p>}
    {hasDefault && <p>{text.defaultScope}</p>}
    {hasTimeDefault && <p>{text.timestampDefaultScope}</p>}
    {hasNullability && <p>{plan.mysql ? text.mysqlNullabilityScope + ' ' : ''}{text.nullabilityScope}</p>}
    {(hasCapacity || hasConversion || hasEnum) && <p>{plan.mysql ? text.mysqlCapacityScope : text.postgresCapacityScope}</p>}
    {hasEnumAlignment && <p>{text.enumMembersScope}</p>}
    {hasNarrowing && <p>{text.narrowScope}</p>}
    {hasConversion && <p>{text.convertScope}</p>}
    {hasComments && plan.mysql && <p>{text.mysqlCommentScope}</p>}
    {hasKeys && <p>{text.keyScope}</p>}
    {hasIndexes && <p>{text.indexScope}</p>}
    {hasForeign && <p>{plan.mysql ? text.mysqlForeignScope : text.foreignScope}</p>}
    {hasChecks && <p>{plan.mysql ? text.mysqlCheckScope : text.checkScope}</p>}
    <fieldset className="cross-compare-record" disabled={locked}>
      <div className="cross-compare-key-fields">{plan.fields.filter(field => !visible || visible.has(field.id)).map(field => {
        const next = new Set([...selected, field.id, ...crossEngineStructureDependencies(field)]);
        return <label key={field.id}>
          <input type="checkbox" checked={selected.includes(field.id)}
            disabled={!selected.includes(field.id) && next.size > crossEngineStructureChangeLimit}
            onChange={event => {
              if (event.target.checked) onSelect([...next]);
              else {
                const deselect = new Set([field.id, ...plan.fields.filter(operation => crossEngineStructureDependencies(operation).includes(field.id)).map(operation => operation.id)]);
                onSelect(selected.filter(id => !deselect.has(id)));
              }
              setReview(false); setConfirmation(''); setConfirmedDrops({});
            }}/>
          {field.kind === 'drop-column' ? text.dropColumn(field.target) : field.kind === 'drop-index' ? text.dropIndex(field.target) :
            field.kind === 'drop-constraint' ? (field.constraint === 'foreign' ? text.dropForeignKey(field.target) : text.dropCheck(field.target)) :
            field.kind === 'rename-column' ? text.renameColumn(field.from, field.target) : field.kind === 'reorder-columns' ? text.reorderColumns :
            field.kind === 'create' ? text.createTable(field.target) :
            field.name === field.target ? field.target : field.name + ' → ' + field.target}
          {field.kind === 'default' && <span>· {field.value ? text.setDefault : text.dropDefault}{field.requires?.length ?
            `（${field.requires.some(id => id.startsWith('convert:')) ? text.defaultRequiresConversion :
              field.requires.some(id => id.startsWith('narrow:')) ?
              text.defaultRequiresNarrowing : text.defaultRequiresWidening}）` : ''}</span>}
          {field.kind === 'nullability' && <span>· {field.nullable ? text.allowNull : text.requireValue}</span>}
          {field.kind === 'enum-members' ? <span>· {field.members.append ? text.appendEnum : text.alignEnum}{' '}
            <code>{field.members.labels.slice(field.members.append ? field.members.before.length : 0).map(label => JSON.stringify(label)).join('、')}</code>
          </span> : isCrossEngineStructureTypeChange(field) &&
            <span>· {{ widen: text.widenTo, narrow: text.narrowTo, convert: text.convertTo }[field.kind]} <code>{field.type}</code></span>}
          {isCrossEngineStructureTypeChange(field) && field.replacementDefault && !field.replacementDefault.retain &&
            <span>{field.kind === 'enum-members' && field.replacementDefault.value?.kind === 'text' ? text.enumSetDefault(field.replacementDefault.value.value) :
              field.replacementDefault.value ? text.resizeSetSourceDefault : text.resizeDropDefault}</span>}
          {field.kind === 'column-comment' && <span>· {field.value ? text.setColumnComment : text.clearColumnComment}</span>}
          {field.kind === 'add' && field.generation && <span>· {text.addStoredGenerated}</span>}
          {field.kind === 'generation' && <span>· {text.replaceGeneration}</span>}
          {field.kind === 'table-comment' && <span>{field.value ? text.setTableComment : text.clearTableComment}</span>}
          {field.kind === 'key' && <span>· {field.key === 'index' ? field.replace ? text.replaceIndex : text.addIndex :
            field.key === 'primary' ? field.replace ? text.replacePrimary : text.addPrimary :
              field.replace ? text.replaceUnique : text.addUnique} <code>{orderedColumns(field.columns, field.order)}</code></span>}
          {field.kind === 'drop-index' && <span>· <code>{orderedColumns(field.columns)}</code></span>}
          {field.kind === 'drop-constraint' && <span>· <code>{field.constraint === 'foreign' ?
            orderedColumns(field.columns) + ' → ' + field.parent : field.expression}</code></span>}
          {field.kind === 'foreign' && <span>· {field.action === 'validate' ? text.validateForeignKey :
            field.rewireFrom ? text.rewireForeign : field.action === 'replace' ? text.replaceForeignActions : text.addForeignKey}
            {field.rewireFrom && <> <code>{field.rewireFrom.parent}</code> →</>} <code>{field.definition.parent}</code></span>}
          {field.kind === 'check' && <span>· {text.checkActions[field.action]} <code>{field.expression}</code></span>}
        </label>;
      })}</div>
      {conflict && <p role="alert">{conflict}</p>}
      <button type="button" disabled={!selected.length || !!conflict}
        onClick={() => setReview(true)}>{hasCreation ? text.previewCreation : sync ? text.previewSync : text.previewAddition}</button>
      {review && <>
        <RebuildIndexesNotice plan={plan} selected={selected}/>
        <GenerationReview plan={plan} selected={selected}/>
        {plan.fields.some(field => field.copyTable && !crossEngineStoredGeneration(field) && selected.includes(field.id)) &&
          <p>{text.jsonDefaultCopyScope}</p>}
        {plan.mysql && plan.fields.some(field => crossEngineStoredGeneration(field) && selected.includes(field.id)) &&
          <p>{text.mysqlStoredGenerationScope}</p>}
        {plan.fields.some(field => field.kind === 'foreign' && field.rewireFrom && selected.includes(field.id)) && <p>{text.rewireForeignScope}</p>}
        {plan.fields.some(field => isCrossEngineMysqlForeignReplacement(field) && selected.includes(field.id)) && <p>{text.mysqlForeignSwapScope}</p>}
        <pre>{crossEngineStructureStatements(plan, selected).join(';\n\n') + ';'}</pre>
        {!!missingParents.length && <p>{text.missingParents(missingParents)}</p>}
        <button type="button" disabled={!!missingParents.length} onClick={onSave}>{reviewOnly ? text.exportReview : scriptText.exportSql}</button>
        <label>{text.confirmTarget} <code>{plan.confirmation}</code>
          <input aria-label={text.confirmTarget} value={confirmation} autoComplete="off" spellCheck={false}
            onChange={event => setConfirmation(event.target.value)}/>
        </label>
        <ConfirmDrops required={requiredDrops} value={confirmedDrops} onChange={setConfirmedDrops}/>
        <button type="button" className="primary" disabled={confirmation !== plan.confirmation || !!missingParents.length ||
          requiredDrops.some(([, key]) => !confirmedDrops[key])}
          onClick={() => onApply(selected, { confirmation, ...confirmedDrops })}>{hasCreation ? text.applyCreation : sync ? text.applySync : text.applyAddition}</button>
      </>}
    </fieldset>
  </details>;
}

export function CrossEngineStructureResults({ result, direction, targetDatabase, locked: busy, reverseScope, chosen, refreshRequired,
  onRefresh, onChoose, onReverse, onOriginal, originalLabel = text.originalCompare, onClose, onSave, onSaveReport, onApply, onBatchApply }: {
  result: CrossEngineStructureComparison; direction: string; targetDatabase: string; locked: boolean; onClose(): void;
  reverseScope: { indexes: number[]; together: boolean };
  chosen: ReadonlyMap<string, string[]>;
  refreshRequired: boolean;
  onRefresh(): void;
  onChoose(selection: ReadonlyMap<string, string[]>): void;
  onReverse(index?: number): void;
  onOriginal?(): void;
  originalLabel?: string;
  onSave(selections: CrossEngineStructureTableSelection[]): void;
  onSaveReport(index?: number): void;
  onApply(index: number, selected: string[], confirmation: CrossEngineStructureConfirmation): void;
  onBatchApply(selections: CrossEngineStructureTableSelection[], confirmation: CrossEngineStructureConfirmation): void;
}) {
  const locked = busy || refreshRequired;
  const [open, setOpen] = useState(0);
  const [differencesOnly, setDifferencesOnly] = useState(true);
  const [batchReview, setBatchReview] = useState(false);
  const [batchConfirmation, setBatchConfirmation] = useState('');
  const [batchConfirmedDrops, setBatchConfirmedDrops] = useState<DropConfirmations>({});
  const [tableFilter, setTableFilter] = useState('');
  const [operationSearch, setOperationSearch] = useState('');
  const [bulkCategory, setBulkCategory] = useState<CrossEngineDifferenceCategory>('all');
  const [bulkFeedback, setBulkFeedback] = useState<{ message: string; error?: boolean }>();
  const [bulkRevision, setBulkRevision] = useState(0);
  const [reverseIndex, setReverseIndex] = useState(reverseScope.together ? '' : String(reverseScope.indexes[0] ?? ''));
  const filter = tableFilter.trim().toLowerCase();
  const query = operationSearch.trim().toLowerCase();
  const filtered = result.tables.map((table, index) => ({ table, index }))
    .filter(({ table }) => !filter || [table.source, table.target].some(name => name.toLowerCase().includes(filter)))
    .map(pair => ({ ...pair, matches: pair.table.plan?.fields.filter(field => matchesCrossEngineDifference(field, bulkCategory, query)) ?? [] }))
    .filter(pair => !query || pair.matches.length);
  const matching = filtered.flatMap(({ table: { plan }, matches }) => plan
    ? matches.map(field => !!chosen.get(plan.stamp)?.includes(field.id)) : []);
  const clearReview = () => { setBatchReview(false); setBatchConfirmation(''); setBatchConfirmedDrops({}); };
  const selectMatching = (selecting: boolean) => {
    const scope = new Set(filtered.map(({ index }) => index));
    const change = chooseCrossEngineStructureDifferences(result.tables, chosen, scope, bulkCategory, selecting, query);
    if ('error' in change) {
      setBulkFeedback({ message: text.bulkError(change.error, change.table, crossEngineStructureChangeLimit), error: true });
      return;
    }
    setBulkFeedback({ message: selecting ? text.bulkSelected(change.changed, change.dependencies) :
      text.bulkCleared(change.changed, change.dependencies) });
    if (change.changed) {
      onChoose(change.selection);
      setBulkRevision(value => value + 1);
      clearReview();
    }
  };
  const reviewed = result.tables.flatMap(({ plan }, tableIndex) => {
    const selected = plan && chosen.get(plan.stamp);
    return plan && selected?.length ? [{ plan, selection: { tableIndex, stamp: plan.stamp, selected } }] : [];
  });
  const availableDrops = dropConfirmations.filter(([kind]) => result.tables.some(({ plan }) => plan?.fields.some(field => field.kind === kind)));
  const availableRename = result.tables.some(({ plan }) => plan?.fields.some(field => field.kind === 'rename-column'));
  const availableReorder = result.tables.some(({ plan }) => plan?.fields.some(field => field.kind === 'reorder-columns'));
  const rebuildingForOrder = reviewed.some(({ plan, selection }) => plan.fields.some(field =>
    field.kind === 'reorder-columns' && field.algorithm === 'INPLACE' && selection.selected.includes(field.id)));
  const batchRenames = reviewed.flatMap(({ plan, selection }) =>
    crossEngineStructureRenameStatements(plan, selection.selected));
  const batchRequiredDrops = dropConfirmations.filter(([kind]) => reviewed.some(({ plan, selection }) =>
    plan.fields.some(field => field.kind === kind && selection.selected.includes(field.id))));
  const batchReviewOnly = reviewed.some(({ selection }) => crossEngineStructureReviewOnly(selection.selected));
  const batchConflict = reviewed.map(({ plan, selection }) => crossEngineStructureChangeConflict(plan, selection.selected)).find(Boolean);
  const creating = new Set(reviewed.filter(({ plan }) => plan.fields[0]?.kind === 'create').map(({ selection }) => result.tables[selection.tableIndex].target));
  const missingParents = [...new Set(reviewed.flatMap(({ plan, selection }) => crossEngineMissingParents(plan, selection.selected, creating)))];
  const selectedOutside = reviewed.reduce((total, item) => total + item.selection.selected.length, 0) - matching.filter(Boolean).length;
  const matchingPair = query ? filtered.find(pair => pair.index === open) ?? filtered[0] : undefined;
  const tableIndex = matchingPair?.index ?? open;
  const table = result.tables[tableIndex];
  const visible = matchingPair && new Set(matchingPair.matches.map(field => field.id));
  const plan = table.plan;
  const selected = plan && chosen.get(plan.stamp) || [];
  const columns = table.columns.filter(column => !differencesOnly || column.changes.length);
  const keys = table.keys.filter(key => !differencesOnly || key.status !== 'same');
  const foreign = (table.foreignKeys ?? []).filter(key => !differencesOnly || key.status !== 'same');
  const checks = (table.checks ?? []).filter(check => !differencesOnly || check.status !== 'same');
  const showComment = !differencesOnly || table.sourceComment !== table.targetComment;
  return <section className="cross-compare-details" aria-label={text.title}>
    <div className="schema-compare-pair-actions">
      <strong>{text.title}</strong>
      <button type="button" disabled={busy} onClick={onRefresh}>{text.refreshComparison}</button>
      <button type="button" disabled={locked || !result.reportId} onClick={() => onSaveReport()}>{reportText.save}</button>
      <button type="button" disabled={busy} onClick={onClose}>{text.close}</button>
    </div>
    {refreshRequired && !busy && <p role="status">{text.refreshRequired}</p>}
    <p>{direction}</p>
    <p>{text.scope}</p>
    <div className="schema-compare-pair-actions">
      {reverseScope.indexes.length > 1 && <label>{text.reverseCompareScope} <select aria-label={text.reverseCompareScope}
        disabled={locked} value={reverseIndex} onChange={event => setReverseIndex(event.target.value)}>
        {reverseScope.together && <option value="">{text.reverseExistingPairs}</option>}
        {reverseScope.indexes.map(index => <option key={index} value={index}>
          {result.tables[index].source} → {result.tables[index].target}
        </option>)}
      </select></label>}
      <button type="button" disabled={locked || !reverseScope.indexes.length}
        onClick={() => onReverse(reverseIndex ? Number(reverseIndex) : undefined)}>{text.reverseCompare}</button>
      {onOriginal && <button type="button" disabled={busy} onClick={onOriginal}>{originalLabel}</button>}
    </div>
    {reverseScope.indexes.length < result.tables.length &&
      <p>{text.reverseSkippedCreations(result.tables.length - reverseScope.indexes.length)}</p>}
    {reverseScope.indexes.length > 1 && !reverseScope.together && <p>{text.reverseCompareSingle}</p>}
    <fieldset disabled={locked} className="cross-compare-record">
        <legend>{text.bulkSelection}</legend>
        <div className="schema-compare-pair-actions">
          {result.tables.length > 1 && <label>{text.filterTables} <input type="search" value={tableFilter} aria-label={text.filterTables}
            onChange={event => { setTableFilter(event.target.value); setBulkFeedback(undefined); }}/></label>}
          <label>{text.searchOperations} <input type="search" value={operationSearch} aria-label={text.searchOperations}
            onChange={event => { setOperationSearch(event.target.value); setBulkFeedback(undefined); }}/></label>
          <label>{text.differenceCategory} <select value={bulkCategory} aria-label={text.differenceCategory}
            onChange={event => { setBulkCategory(event.target.value as CrossEngineDifferenceCategory); setBulkFeedback(undefined); }}>
            {Object.entries(text.bulkCategories).filter(([key]) => (availableRename || key !== 'rename-column') &&
              (availableReorder || key !== 'reorder-columns') &&
              (!key.startsWith('drop-') || availableDrops.some(([kind]) => kind === key)))
              .map(([key, label]) => <option key={key} value={key}>{(availableDrops.length || availableRename || availableReorder) && key === 'all' ?
                text.bulkRegularChanges : label}</option>)}
          </select></label>
          <button type="button" disabled={!matching.length} onClick={() => selectMatching(true)}>{text.selectMatchedChanges}</button>
          <button type="button" disabled={!matching.some(Boolean)} onClick={() => selectMatching(false)}>{text.clearMatchedChanges}</button>
        </div>
        {query && <p aria-live="polite">{text.operationMatches(matching.length, selectedOutside)}</p>}
        {bulkFeedback && <p role={bulkFeedback.error ? 'alert' : 'status'}>{bulkFeedback.message}</p>}
    </fieldset>
    {result.tables.length > 1 && <>
      {!!filtered.length ? <div className="schema-compare-results">
        <table><thead><tr><th>{text.table}</th><th>{text.columnDifferences}</th><th>{text.constraintDifferences}</th><th>{text.tableComment}</th><th>{text.selectedChanges}</th>{query && <th>{text.operationMatchColumn}</th>}</tr></thead>
          <tbody>{filtered.map(({ table: pair, index, matches }) => <tr key={pair.target}>
            <th scope="row"><button type="button" aria-label={`${text.selectTable} ${pair.target}`} aria-pressed={tableIndex === index} disabled={locked}
              onClick={() => setOpen(index)}>{pair.source} → {pair.target}</button></th>
            <td>{pair.creation ? text.targetMissing : pair.columns.filter(column => column.changes.length).length}</td>
            <td>{[...pair.keys, ...(pair.foreignKeys ?? []), ...(pair.checks ?? [])].filter(item => item.status !== 'same').length}</td>
            <td>{pair.sourceComment === pair.targetComment ? text.same : text.different}</td>
            <td>{pair.plan && chosen.get(pair.plan.stamp)?.length || text.none}</td>
            {query && <td>{matches.length}</td>}
          </tr>)}</tbody>
        </table>
      </div> : !query && <p>{text.noMatchingTables}</p>}
    </>}
    {reviewed.length > 1 && <>
      {batchConflict && <p role="alert">{batchConflict}</p>}
      <button type="button" disabled={locked || !!batchConflict} aria-expanded={batchReview} onClick={() => {
        setBatchReview(value => !value); setBatchConfirmation(''); setBatchConfirmedDrops({});
      }}>{text.previewBatchSql}</button>
      {batchReview && <section aria-label={text.batchSqlTitle}>
        {rebuildingForOrder && <p>{text.mysqlReorderRebuild}</p>}
        {reviewed.some(({ plan, selection }) => plan.fields.some(field => field.copyTable && !crossEngineStoredGeneration(field) &&
          selection.selected.includes(field.id))) && <p>{text.jsonDefaultCopyScope}</p>}
        {reviewed.some(({ plan, selection }) => plan.fields.some(field => crossEngineStoredGeneration(field) &&
          selection.selected.includes(field.id))) && <p>{reviewed[0].plan.mysql ? text.mysqlStoredGenerationScope : text.storedGenerationScope}</p>}
        <p>{text.batchSqlScope(reviewed.length, reviewed[0].plan.mysql)}</p>
        {!!creating.size && <p>{reviewed[0].plan.mysql ? text.mysqlCreationBatchOrder : text.creationBatchOrder}</p>}
        {reviewed.map(({ plan, selection }) => {
          const notes = result.tables[selection.tableIndex].creation?.notes;
          const sql = crossEngineStructureStatements(plan, selection.selected, { deferColumnRenames: true });
          return <div key={plan.stamp}>
            <strong>{plan.confirmation}</strong>
            <RebuildIndexesNotice plan={plan} selected={selection.selected}/>
            <GenerationReview plan={plan} selected={selection.selected}/>
            {!!notes?.length && <ul>{notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
            {plan.fields.some(field => field.kind === 'foreign' && field.rewireFrom && selection.selected.includes(field.id)) && <p>{text.rewireForeignScope}</p>}
            {plan.fields.some(field => isCrossEngineMysqlForeignReplacement(field) && selection.selected.includes(field.id)) && <p>{text.mysqlForeignSwapScope}</p>}
            {!!sql.length && <pre>{sql.join(';\n\n') + ';'}</pre>}
          </div>;
        })}
        {!!batchRenames.length && <><p>{text.renameScope}</p><pre>{batchRenames.join(';\n\n') + ';'}</pre></>}
        {!!missingParents.length && <p>{text.missingParents(missingParents)}</p>}
        <button type="button" disabled={locked || !!missingParents.length}
          onClick={() => onSave(reviewed.map(item => item.selection))}>{batchReviewOnly ? text.exportReview : text.exportBatchSql}</button>
        <label>{text.confirmBatchDatabase} <code>{targetDatabase}</code>
          <input aria-label={text.confirmBatchDatabase} value={batchConfirmation} disabled={locked} autoComplete="off" spellCheck={false}
            onChange={event => setBatchConfirmation(event.target.value)}/>
        </label>
        <ConfirmDrops required={batchRequiredDrops} value={batchConfirmedDrops} locked={locked} onChange={setBatchConfirmedDrops}/>
        <button type="button" className="primary" disabled={locked || batchConfirmation !== targetDatabase || !!missingParents.length ||
          batchRequiredDrops.some(([, key]) => !batchConfirmedDrops[key])}
          onClick={() => onBatchApply(reviewed.map(item => item.selection), { confirmation: batchConfirmation,
            ...batchConfirmedDrops })}>{text.applyBatch}</button>
      </section>}
    </>}
    {(!query || matchingPair) && <><div className="schema-compare-pair-actions">
      <strong>{table.source} → {table.target}</strong>
      <label><input type="checkbox" checked={differencesOnly} onChange={event => setDifferencesOnly(event.target.checked)}/>{text.onlyDifferences}</label>
      {result.tables.length > 1 && <button type="button" disabled={locked || !result.reportId}
        onClick={() => onSaveReport(tableIndex)}>{reportText.saveTable}</button>}
    </div>
    {table.columnOrderIssue && <p>{table.columnOrderIssue}</p>}
    {table.creation && <>
      <p>{text.targetMissing}</p>
      {!!table.creation.notes.length && <ul>{table.creation.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
    </>}
    {plan && <SyncColumns key={plan.stamp + ':' + bulkRevision} plan={plan} locked={locked} selected={selected} visible={visible}
      onSelect={ids => {
        const next = new Map(chosen);
        if (ids.length) next.set(plan.stamp, ids);
        else next.delete(plan.stamp);
        onChoose(next);
        setBulkFeedback(undefined);
        clearReview();
      }} onSave={() => onSave([{ tableIndex, stamp: plan.stamp, selected }])}
      onApply={(selected, confirmation) => onApply(tableIndex, selected, confirmation)}/>}
    {showComment && <div><strong>{text.tableComment}</strong> · {text.source} {table.sourceComment || text.none} · {text.target} {table.targetComment || text.none}</div>}
    {(columns.length || keys.length || foreign.length || checks.length) ? <div className="schema-compare-results cross-compare-grid">
      {!!columns.length && <table aria-label={text.columnDifferences}>
        <thead><tr><th>{text.source}</th><th>{text.expected}</th><th>{text.target}</th><th>{text.differences}</th></tr></thead>
        <tbody>{columns.map(column => <tr key={column.source ? 'source/' + column.source.name : 'target/' + column.target?.name}>
          <td><ColumnDefinition column={column.source}/></td>
          <td>{column.expectedType ? <code>{column.expectedName} {column.expectedType}</code> : text.none}{column.note && <div>{column.note}</div>}</td>
          <td><ColumnDefinition column={column.target}/></td>
          <td>{column.changes.length ? column.changes.map(change => text.columnChanges[change]).join('、') : text.same}</td>
        </tr>)}</tbody>
      </table>}
      {!!keys.length && <table aria-label={text.keyDifferences}>
        <thead><tr><th>{text.key}</th><th>{text.source}</th><th>{text.expected}</th><th>{text.target}</th><th>{text.differences}</th></tr></thead>
        <tbody>{keys.map(key => <tr key={key.source ? 'source/' + key.source.name : 'target/' + key.target?.name}>
          <td>{text[key.kind]}</td><td><KeyColumns value={key.source}/></td>
          <td><code>{key.expectedColumns ? orderedColumns(key.expectedColumns, key.expectedOrder) : text.none}</code>
            {key.nativeNullOrder && <div>{text.nativeNullOrder}</div>}</td>
          <td><KeyColumns value={key.target}/></td><td>{text.keyStatus[key.status]}{key.syncUnavailable && <div>{text.keyUnavailable[key.syncUnavailable]}</div>}</td>
        </tr>)}</tbody>
      </table>}
      {!!foreign.length && <table aria-label={text.foreignDifferences}>
        <thead><tr><th>{text.source}</th><th>{text.expected}</th><th>{text.target}</th><th>{text.differences}</th></tr></thead>
        <tbody>{foreign.map(key => <tr key={key.source ? 'source/' + key.source.name : 'target/' + key.target?.name}>
          <td><ForeignColumns value={key.source}/></td>
          <td><ForeignColumns value={key.expected} projected/></td>
          <td><ForeignColumns value={key.target}/></td>
          <td>{text.foreignStatus[key.status]}{key.reason && <div>{text.foreignUnavailable[key.reason]}</div>}</td>
        </tr>)}</tbody>
      </table>}
      {!!checks.length && <table aria-label={text.checkDifferences}>
        <thead><tr><th>{text.source}</th><th>{text.expected}</th><th>{text.target}</th><th>{text.differences}</th></tr></thead>
        <tbody>{checks.map((check, index) => <tr key={index}>
          <td><CheckDefinition value={check.source}/></td>
          <td><CheckDefinition value={check.expected}/></td>
          <td><CheckDefinition value={check.target}/></td>
          <td>{text.checkStatus[check.status]}{check.reason && <div>{text.checkUnavailable[check.reason]}</div>}</td>
        </tr>)}</tbody>
      </table>}
    </div> : !showComment && <p>{text.noDifferences}</p>}</>}
  </section>;
}
