import { useEffect, useRef, useState } from 'react';
import { sqliteJsonbConvertOutputSchema, sqliteJsonbLimits } from '../../shared/sqliteJsonb';
import { errorMessage, invoke } from '../lib';
import { sqliteJsonbZh as text } from '../locales/sqliteJsonb.zh-CN';
import { BoundedRecordTextarea } from './BoundedRecordTextarea';
import { ErrorBox } from './ui';

const budget = { units: sqliteJsonbLimits.inputBytes, bytes: sqliteJsonbLimits.inputBytes, message: text.inputLimit };

/** 显式按 SQLite JSONB 查看原字节，确认后仅替换准确字段的十六进制缓冲。 */
export function SqliteJsonbPanel({ base64, current, onApply, onPending }: {
  base64?: string; current(): boolean; onApply?(hex: string): boolean; onPending?(token: object, pending: boolean): void;
}) {
  const callbacks = useRef({ current, onApply, onPending });
  callbacks.current = { current, onApply, onPending };
  const lease = useRef<object | undefined>(undefined), applying = useRef(false);
  const [reading, setReading] = useState(!!base64), [saving, setSaving] = useState(false);
  const [original, setOriginal] = useState(''), [document, setDocument] = useState(''), [error, setError] = useState('');
  useEffect(() => {
    const token = {};
    lease.current = token;
    const live = () => lease.current === token && callbacks.current.current();
    if (base64) void invoke('sqlite.jsonb.convert', { action: 'decode', base64 }).then(raw => {
      if (!live()) return;
      const result = sqliteJsonbConvertOutputSchema.parse(raw);
      if (result.action !== 'decode') throw Error(text.invalidReply);
      setOriginal(result.text);
      setDocument(result.text);
    }).catch(reason => { if (live()) setError(errorMessage(reason)); })
      .finally(() => { if (lease.current === token) setReading(false); });
    return () => {
      if (lease.current === token) lease.current = undefined;
      callbacks.current.onPending?.(token, false);
    };
  }, [base64]);

  function change(value: string) {
    const token = lease.current;
    if (!token || reading || applying.current || !current() || !onApply) return;
    setDocument(value);
    onPending?.(token, value !== original);
    setError('');
  }

  async function apply() {
    const token = lease.current;
    if (!token || reading || applying.current || !current() || !onApply || document === original) return;
    applying.current = true;
    setSaving(true);
    setError('');
    const live = () => lease.current === token && callbacks.current.current();
    try {
      const raw = await invoke('sqlite.jsonb.convert', { action: 'encode', text: document });
      if (!live()) return;
      const result = sqliteJsonbConvertOutputSchema.parse(raw);
      if (result.action !== 'encode') throw Error(text.invalidReply);
      if (callbacks.current.onApply?.(result.hex)) callbacks.current.onPending?.(token, false);
    } catch (reason) { if (live()) setError(errorMessage(reason)); }
    finally {
      applying.current = false;
      if (lease.current === token) setSaving(false);
    }
  }

  return <>
    {reading || saving ? <p role="status">{reading ? text.reading : text.applying}</p> : null}
    {!reading && (onApply ? <>
      <p>{text.hint}</p>
      <BoundedRecordTextarea aria-label={text.document} className="binary-text" value={document} readOnly={saving}
        spellCheck={false} inputIdentity={base64} budget={budget} onValueChange={change}/>
      <div className="binary-modes">
        <button type="button" disabled={saving || !document || document === original} onClick={() => void apply()}>{text.apply}</button>
        <button type="button" disabled={saving || document === original} onClick={() => change(original)}>{text.discard}</button>
      </div>
    </> : document && <textarea aria-label={text.document} className="binary-text" spellCheck={false} readOnly value={document}/>)}
    <ErrorBox message={error}/>
  </>;
}
