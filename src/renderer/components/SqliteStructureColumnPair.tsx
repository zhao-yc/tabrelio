import { sqliteStructureBatchZh as batch, sqliteStructureCompareZh as text } from '../locales/sqliteStructureCompare.zh-CN';

interface Props {
  table?: string;
  column: string;
  targets: readonly string[];
  pairs?: ReadonlyMap<string, string>;
  editing: boolean;
  disabled: boolean;
  nullability?: { nullable: boolean; checked: boolean; disabled: boolean; onChange(checked: boolean): void };
  defaultValue?: { checked: boolean; disabled: boolean; onChange(checked: boolean): void };
  onToggle(): void;
  onChange(target: string): void;
}

/** 仅为正在编辑的字段渲染候选列表，避免宽表逐行重复创建全部选项。 */
export function SqliteStructureColumnPair({ table, column, targets, pairs, editing, disabled, nullability, defaultValue, onToggle, onChange }: Props) {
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
    {selected && nullability && <label className="inline-field">
      <input type="checkbox" aria-label={text.pairedNullabilityName(column, table)} checked={nullability.checked}
        disabled={disabled || nullability.disabled} onChange={event => nullability.onChange(event.target.checked)}/>
      {text.pairedNullability(nullability.nullable)}
    </label>}
    {selected && defaultValue && <label className="inline-field">
      <input type="checkbox" aria-label={text.pairedDefaultName(column, table)} checked={defaultValue.checked}
        disabled={disabled || defaultValue.disabled} onChange={event => defaultValue.onChange(event.target.checked)}/>
      {text.pairedDefault}
    </label>}
  </div>;
}
