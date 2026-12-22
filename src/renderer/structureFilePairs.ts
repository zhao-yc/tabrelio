import { structureCompareBatchReportFormat, type SavedStructureFile } from '../shared/structureCompareReport';
import { structureFileZh } from './locales/structureReportBrowser.zh-CN';

type Report = SavedStructureFile['report'];
type Side = { connection: string; database: string; connectionId: string; tables: readonly string[]; views?: readonly string[] };
export type PairDirectory = { engine: Report['engine']; source: Side; target: Side };
export type RestoredPair = { source: string; target: string };

function objects(report: Report) {
  if (report.format !== structureCompareBatchReportFormat) return report.objects;
  return report.comparisons.map((item, i) => {
    if (item.status !== 'compared') return { ...item, position: i + 1 };
    const { scope, source, target } = item.report;
    return { object: scope, source, target, position: i + 1 };
  });
}

/** 文件只有显示名称，不能用它切换连接。先按方向核对，再用目录中的原始全名检查一对一关系。 */
export function structureFilePairs(report: Report, directory: PairDirectory) {
  if (report.engine !== directory.engine) throw Error(structureFileZh.engine);
  const { source: left, target: right } = directory;
  const same = left.connectionId === right.connectionId && left.database === right.database;
  const accessible = (side: Side) => ({ table: new Set(side.tables), view: new Set(side.views) });
  const sources = accessible(left), targets = accessible(right);
  const entries = objects(report);
  const matches = (item: { connection: string; database: string }, side: Side) =>
    !!item.connection.trim() && item.connection === side.connection && item.database === side.database;
  const rows = entries.map(({ object, position, source, target }) => {
    const pair = { source: source.table, target: target.table };
    const reason = !matches(source, left) || !matches(target, right) ? 'route' :
      object !== 'table' && (object !== 'view' || directory.engine !== 'postgresql') ? 'unsupported' :
      same && pair.source === pair.target ? 'self' :
      !sources[object].has(pair.source) ? 'source' : !targets[object].has(pair.target) ? 'target' : undefined;
    return { position, source, target, pair, view: object === 'view', reason } as const;
  });
  // 两端任一对象被重复占用时，整组留给用户手工核对。不同连接的同名项不占用本次名额。
  return rows.map(row => {
    const duplicate = !row.reason && rows.some(other => !other.reason && other !== row &&
      (other.pair.source === row.pair.source || other.pair.target === row.pair.target));
    return { ...row, reason: duplicate ? 'duplicate' as const : row.reason };
  });
}

/** 只对照明确选中的对象，保留选摘中的原始定位信息。不能把未勾选对象误报为差异消失。 */
export function selectedStructureFile({ name, report }: SavedStructureFile, positions: ReadonlySet<number>): SavedStructureFile {
  return { name, report: report.format === structureCompareBatchReportFormat
    ? { ...report, comparisons: report.comparisons.filter((_, i) => positions.has(i + 1)) }
    : { ...report, objects: report.objects.filter(item => positions.has(item.position)) } };
}
