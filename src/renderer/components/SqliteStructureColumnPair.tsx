import { sqliteStructureBatchZh as batch, sqliteStructureCompareZh as text } from '../locales/sqliteStructureCompare.zh-CN';
import { sqlitePairedColumnAttributes, type SqlitePairedColumnAttribute, type SqlitePairedColumnValues } from '../sqliteStructureColumnsCompare';

interface Props {
  table?: string;
  column: string;
  targets: readonly string[];
  pairs?: ReadonlyMap<string, string>;
  editing: boolean;
  disabled: boolean;
  attributes?: SqlitePairedColumnValues;
  selectedAttributes?: ReadonlySet<SqlitePairedColumnAttribute>;
  attributesDisabled: boolean;
  onAttributeChange(attribute: SqlitePairedColumnAttribute, checked: boolean): void;
  onToggle(): void;
  onChange(target: string): void;
}

/** 仅为正在编辑的字段渲染候选列表，避免宽表逐行重复创建全部选项。 */
export function SqliteStructureColumnPair({ table, column, targets, pairs, editing, disabled, attributes,
  selectedAttributes, attributesDisabled, onAttributeChange, onToggle, onChange }: Props) {
  const selected = pairs?.get(column) ?? '';
  const used = editing ? new Set(pairs?.values()) : undefined;
  return <div>
    <button type="button" aria-label={table === undefined ? text.openColumnPair(column) : batch.openColumnPair(table, column)}
      aria-expanded={editing} disabled={disabled} onClick={onToggle}>{text.chooseColumnPair}</button>
    {editing && <select aria-label={table === undefined ? text.pairColumn(column) : batch.pairColumn(table, column)}
      value={selected} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value="">{text.pairColumnNone}</option>
      {targets.map(name => <option key={name} value={name} disabled={name !== selected && used?.has(name)}>{name}</option>)}
    </select>}
    {selected && attributes && sqlitePairedColumnAttributes.filter(attribute => attributes[attribute] !== undefined).map(attribute => <label key={attribute} className="inline-field">
      <input type="checkbox" aria-label={text.pairedAttributeName(attribute, column, table)} checked={selectedAttributes?.has(attribute) ?? false}
        disabled={disabled || attributesDisabled} onChange={event => onAttributeChange(attribute, event.target.checked)}/>
      {attribute === 'nullable' ? text.pairedNullability(attributes.nullable === true) : text.pairedAttribute(attribute)}
    </label>)}
  </div>;
}
