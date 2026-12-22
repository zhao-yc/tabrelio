import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dataCompareMappingLimit, type DataCompareMapping } from '../../shared/dataCompareMapping';
import type { DataCompareProfileFamily } from '../../shared/dataCompareProfiles';
import type { PostgresDataCompareEndpoint as Endpoint } from '../../shared/postgresDataCompare';
import { readCompareIndexKeys, type CompareDirectory, type CompareIndexKey } from '../dataCompareFields';
import { compareKeyPlan } from '../dataCompareKeyPlan';
import { errorMessage } from '../lib';
import { dataCompareMappingZh as text } from '../locales/dataCompareMapping.zh-CN';
import { ErrorBox, Field } from './ui';

type Side = { family: DataCompareProfileFamily; endpoint: Endpoint; directory: CompareDirectory };
type Choices = { left: CompareIndexKey[]; right: CompareIndexKey[]; errors: string[] };

export function indexKeySelect(label: string, keys: CompareIndexKey[], value: string, change: (next: string) => void, transfer = false) {
  return <Field label={label}><select aria-label={label} disabled={!keys.length} value={value} onChange={event => change(event.target.value)}>
    <option value="">{keys.length ? transfer ? text.chooseTarget : text.automatic : text.noKey}</option>
    {keys.map((key, i) => <option key={i} value={i}>{text.keyName(key.primary, key.name, key.columns)}</option>)}
  </select></Field>;
}

export function KeyPlanSummary({ plan, transfer }: { plan: ReturnType<typeof compareKeyPlan>; transfer?: boolean }) {
  if ('issue' in plan) return <div>{plan.issue === 'limit' ? text.limit(plan.count, dataCompareMappingLimit)
    : plan.issue === 'choose' && transfer ? text.chooseTarget : text[plan.issue]}</div>;
  return <>
    <div>{text.plan(plan.mapping.filter(pair => pair.key).map(pair => pair.source + ' → ' + pair.target).join('，'), plan.mapping.length)}</div>
    {plan.ordered && <strong>{text.ordered}</strong>}
  </>;
}

/** 打开建议时读取一次。换表、连接版本变化或刷新字段时由上层卸载，旧目录回包不可重建选键状态。 */
export function DataCompareKeyPicker({ source, target, mapping, transfer, apply, refresh }: {
  source: Side; target: Side; mapping: DataCompareMapping; transfer: boolean;
  apply(next: DataCompareMapping): void; refresh(): void;
}) {
  const [choices, setChoices] = useState<Choices>();
  const panel = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(''), [right, setRight] = useState('');
  const [includeNames, setIncludeNames] = useState(!mapping.length);
  useEffect(() => {
    let alive = true;
    const read = (side: Side) => readCompareIndexKeys(side.family, side.endpoint, side.directory);
    void Promise.allSettled([transfer ? Promise.resolve([]) : read(source), read(target)]).then(([a, b]) => {
      if (!alive) return;
      const errors: string[] = [];
      const collect = (result: PromiseSettledResult<CompareIndexKey[]>, label: string) => {
        if (result.status === 'fulfilled') return result.value;
        errors.push(label + ' · ' + errorMessage(result.reason));
        return [];
      };
      const left = collect(a, text.sourceKey), right = collect(b, text.targetKey);
      setChoices({ left, right, errors });
      // 只有未配对时才建议主键。用户仍须核对字段并主动应用，绝不依据名称猜测唯一索引。
      if (!mapping.length) {
        if (right[0]?.primary) setRight('0');
        else if (left[0]?.primary) setLeft('0');
      }
    });
    return () => { alive = false; };
  }, []);
  // 索引到达或更换键后，确保配对提示与应用按钮一同可见，不抢占键盘焦点。
  useLayoutEffect(() => {
    if (choices) panel.current?.scrollIntoView?.({ block: 'nearest' });
  }, [choices, left, right, includeNames]);
  if (!choices) return <p role="status">{text.readingKeys}</p>;

  const plan = compareKeyPlan(source.directory.names, target.directory.names, mapping,
    left ? choices.left[Number(left)] : undefined, right ? choices.right[Number(right)] : undefined, includeNames);
  const hasChoices = !!(choices.left.length || choices.right.length);
  return <div className="data-compare-key-picker" ref={panel}>
    {choices.errors.map(message => <ErrorBox key={message} message={message}/>)}
    {hasChoices ? <>
      <div className="sqlite-data-compare-pair">
        {!transfer && indexKeySelect(text.sourceKey, choices.left, left, setLeft)}
        {indexKeySelect(text.targetKey, choices.right, right, setRight, transfer)}
      </div>
      <label><input type="checkbox" checked={includeNames} onChange={event => setIncludeNames(event.target.checked)}/>{text.includeNames}</label>
      {transfer && <small>{text.transferCheck}</small>}
      <KeyPlanSummary plan={plan} transfer={transfer}/>
      {'mapping' in plan && mapping.some(pair => pair.key) && <small>{text.replaceKey}</small>}
    </> : !choices.errors.length && <div>{text.noKey}</div>}
    <div className="inline-field">
      {hasChoices && <button type="button" disabled={'issue' in plan}
        onClick={() => { if ('mapping' in plan) apply(plan.mapping); }}>{text.useKey}</button>}
      <button type="button" onClick={refresh}>{text.refresh}</button>
    </div>
  </div>;
}
