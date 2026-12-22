import { postgresDataCompareZh as text } from '../../shared/postgresDataCompare';
import { dataCompareProfilesZh } from '../locales/dataCompareProfiles.zh-CN';

type Endpoint = { connection: string; database: string; table: string };

/** 数据、字段和索引窗口在同一位置展示当前来源与写入目标。历史回执固定方向。 */
export function SqliteNetworkDirections({ source, target, disabled, onSwap }: {
  source: Endpoint; target: Endpoint; disabled: boolean; onSwap?(): void;
}) {
  return <div className={onSwap ? 'sqlite-network-directions' : 'sqlite-data-compare-pair'}>
    <strong>{text.source} · {source.connection} / {source.database} / {source.table}</strong>
    {onSwap && <button type="button" disabled={disabled} onClick={onSwap}>{dataCompareProfilesZh.swap}</button>}
    <strong>{text.target} · {target.connection} / {target.database} / {target.table}</strong>
  </div>;
}
