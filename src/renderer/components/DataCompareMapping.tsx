import { useEffect, useState } from 'react';
import { dataCompareMappingLimit, type DataCompareMapping as Mapping } from '../../shared/dataCompareMapping';
import type { DataCompareProfileFamily } from '../../shared/dataCompareProfiles';
import type { PostgresDataCompareEndpoint as Endpoint } from '../../shared/postgresDataCompare';
import { postgresTableTransferUsesKey, postgresTableTransferZh as transferText, type PostgresTableTransferMode } from '../../shared/postgresTableTransfer';
import { errorMessage } from '../lib';
import { readDataCompareDirectory, type CompareDirectory } from '../dataCompareFields';
import { unmatchedNames } from '../dataCompareKeyPlan';
import { useWorkspace } from '../store';
import { DataCompareKeyPicker } from './DataCompareKeyPicker';
import { dataCompareMappingZh as text } from '../locales/dataCompareMapping.zh-CN';
import { ErrorBox, Field } from './ui';

interface Props {
  family: DataCompareProfileFamily; source: Endpoint; target: Endpoint; disabled: boolean;
  targetFamily?: DataCompareProfileFamily; mapping: Mapping; change(next: Mapping): void; inline?: boolean;
  transferMode?: PostgresTableTransferMode; showMatchKey?: boolean;
}

/** 端点或连接版本变化时撤销旧的字段目录和未应用的索引建议，覆盖同名表切换和比较换向。 */
export function DataCompareMapping(props: Props) {
  const versions = useWorkspace(state => state.connectionVersions);
  const identity = ({ connectionId, database, table }: Endpoint) => [connectionId, versions[connectionId] ?? 0, database, table];
  const key = JSON.stringify([props.family, props.targetFamily, identity(props.source), identity(props.target)]);
  return <MappingEditor key={key} {...props}/>;
}

function MappingEditor({ family, targetFamily = family, source, target, disabled, mapping, change, inline = false, transferMode, showMatchKey = true }: Props) {
  const showKey = showMatchKey && (!transferMode || postgresTableTransferUsesKey(transferMode));
  const [opened, setOpened] = useState(inline);
  const [directories, setDirectories] = useState<[CompareDirectory, CompareDirectory]>();
  const [readKeys, setReadKeys] = useState(false);
  const [revision, setRevision] = useState(0);
  const columns = directories && [directories[0].names, directories[1].names];
  const network = family !== targetFamily && showKey;
  const suggestSameName = showKey && !transferMode;
  const [error, setError] = useState('');
  const [left, setLeft] = useState(''), [right, setRight] = useState('');
  const { connectionId: leftId, database: leftDb, table: leftTable } = source;
  const { connectionId: rightId, database: rightDb, table: rightTable } = target;

  useEffect(() => {
    if (!opened) return;
    let current = true;
    void Promise.all([
      readDataCompareDirectory(family, { connectionId: leftId, database: leftDb, table: leftTable }),
      readDataCompareDirectory(targetFamily, { connectionId: rightId, database: rightDb, table: rightTable }),
    ]).then(result => { if (current) setDirectories(result); })
      .catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [opened, revision, family, targetFamily, leftId, leftDb, leftTable, rightId, rightDb, rightTable]);

  function refresh() {
    setDirectories(undefined); setError(''); setLeft(''); setRight(''); setRevision(value => value + 1);
  }
  const matches = suggestSameName && columns ? unmatchedNames(columns[0], columns[1], mapping) : [];

  const content = <>
    <p className="muted small">{transferMode ? transferText.mappingHint : network ? text.networkHint : text.hint}{showKey && ' '}
      {showKey && (transferMode ? transferText.keyHint : text.keyRequirement)}</p>
    {!columns && !error && <p>{text.loading}</p>}
    <fieldset className="sqlite-data-compare-endpoint" disabled={disabled}>
      {columns && <div className="data-compare-pair-fields">
        <Field label={text.source}><select aria-label={text.source} value={left} onChange={event => setLeft(event.target.value)}>
          <option value="">—</option>{columns[0].filter(name => !mapping.some(item => item.source === name)).map(name => <option key={name} value={name}>{name}</option>)}
        </select></Field>
        <Field label={text.target}><select aria-label={text.target} value={right} onChange={event => setRight(event.target.value)}>
          <option value="">—</option>{columns[1].filter(name => !mapping.some(item => item.target === name)).map(name => <option key={name} value={name}>{name}</option>)}
        </select></Field>
        <button disabled={!left || !right || mapping.length >= dataCompareMappingLimit ||
          mapping.some(item => item.source === left || item.target === right)} onClick={() => {
          change([...mapping, { source: left, target: right, key: false }]); setLeft(''); setRight('');
        }}>{text.add}</button>
        {suggestSameName && <button type="button" disabled={!matches.length || mapping.length + matches.length > dataCompareMappingLimit}
          onClick={() => { change([...mapping, ...matches.map(name => ({ source: name, target: name, key: false }))]); setLeft(''); setRight(''); }}>
          {text.matchSameName}
        </button>}
        {showKey && <button type="button" aria-expanded={readKeys} onClick={() => setReadKeys(value => !value)}>
          {readKeys ? text.foldKeys : text.readKeys}
        </button>}
      </div>}
      {directories && showKey && readKeys && <DataCompareKeyPicker source={{ family, endpoint: source, directory: directories[0] }}
        target={{ family: targetFamily, endpoint: target, directory: directories[1] }}
        mapping={mapping} transfer={!!transferMode} refresh={refresh}
        apply={next => {
          if (disabled) return;
          change(next); setLeft(''); setRight(''); setReadKeys(false);
        }}/>}
      {error && <button type="button" onClick={refresh}>{text.retry}</button>}
      {!!mapping.length && <>
        <table><thead><tr><th>{text.source}</th><th>{text.target}</th>{showKey && <th>{text.key}</th>}<th>{text.remove}</th></tr></thead>
          <tbody>{mapping.map((item, index) => <tr key={item.source}>
            <td>{item.source}</td><td>{item.target}</td>
            {showKey && <td><input type="checkbox" aria-label={text.key + ' ' + item.source} checked={item.key}
              onChange={event => change(mapping.map((pair, i) => i === index ? { ...pair, key: event.target.checked } : pair))}/></td>}
            <td><button onClick={() => change(mapping.filter((_, i) => i !== index))}>{text.remove}</button></td>
          </tr>)}</tbody>
        </table>
        <button onClick={() => change([])}>{transferMode ? transferText.resetMapping : network ? text.clear : text.reset}</button>
      </>}
    </fieldset>
    <ErrorBox message={error}/>
  </>;
  return inline ? content : <details onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>{transferMode ? transferText.mapping : text.title}</summary>
    {content}
  </details>;
}
