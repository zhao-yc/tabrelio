import { structureCompareBatchReportFormat, type SavedStructureFile, type StructureCompareExtract } from '../shared/structureCompareReport';
import { compareAfterSync, groupStructureItems, reliableStructurePair, structurePairKey, structureSignature,
  type RecheckState } from './structureAfterSync';
import { indexStructureReport, structureExtractRow, type StructureDetail } from './structureReportBrowser';
import { structureFileZh as text } from './locales/structureReportBrowser.zh-CN';

type Index = ReturnType<typeof indexStructureReport>;
type SavedItem = Pick<StructureDetail, 'row' | 'position' | 'pair'> & {
  report: Pick<StructureDetail['report'], 'source' | 'target'>;
};
export type StructureFileRow = { state: RecheckState; before?: SavedItem; current?: StructureDetail; item: SavedItem };
type ExtractPair = StructureCompareExtract['objects'][number];
const fileKey = (item: ExtractPair) => structurePairKey({ ...item, view: item.object === 'view' });
const itemKey = (row: StructureDetail['row']) => JSON.stringify([row.category, row.name]);

/** 文件只含连接显示名，必须向用户展示两端供再次核对。缺失名称或服务端版本变化时禁止补选。 */
function sameEndpoints(a: SavedItem['report'], b: SavedItem['report']) {
  return !!a.source.connection && !!a.target.connection &&
    a.source.version === b.source.version && a.target.version === b.target.version;
}

/** 选摘省略了未导出项，不能据此推断本次多出的差异。按对象分组，避免把长连接名拷贝到每一行键。 */
function compareExtract(file: StructureCompareExtract, index: Index) {
  const old = groupStructureItems(file.objects, fileKey);
  const pairs = groupStructureItems(index.objects, structurePairKey);
  const currentRows = groupStructureItems(index.rows, item => String(item.pair));
  const rows: StructureFileRow[] = [];
  let incomplete = 0;
  for (const object of file.objects) {
    const key = fileKey(object), candidates = pairs.get(key);
    const pair = candidates?.length === 1 ? candidates[0] : undefined;
    const reliable = !!pair && old.get(key)?.length === 1 && !object.incomplete &&
      sameEndpoints(object, pair) && reliableStructurePair(pair);
    if (!reliable) incomplete++;
    const entries = groupStructureItems(object.differences, itemKey);
    const matches = groupStructureItems(pair && reliable ? currentRows.get(String(pair.pair)) ?? [] : [], item => itemKey(item.row));
    for (const { position, ...row } of object.differences) {
      const before = { report: object, row, pair: object.position, position };
      const hits = matches.get(itemKey(row));
      const unique = reliable && entries.get(itemKey(row))?.length === 1 && (!hits || hits.length === 1);
      const current = unique ? hits?.[0] : undefined;
      // 视图定义及新建操作还依赖输出列等未写入选摘的属性，完整报告可以核对这些属性。
      const partialView = object.object === 'view' && row.name !== 'comment' && row.name !== 'options';
      const state = !unique || partialView || row.status === 'unknown' || current?.row.status === 'unknown' ? 'uncertain' :
        !current ? 'gone' : structureSignature(row) === structureSignature(structureExtractRow(current)) ? 'remaining' : 'changed';
      rows.push({ before, current, state, item: before });
    }
  }
  return { rows, incomplete };
}

/** 全报告沿用同步复查的核对规则。只有本次索引中的原始引用可以进入后续核对，文件序号仅供定位。 */
export function reviewStructureFile(file: SavedStructureFile['report'], index: Index) {
  if (file.engine !== index.document.engine) throw Error(text.engine);
  if (file.format !== structureCompareBatchReportFormat) return compareExtract(file, index);
  const review = compareAfterSync(file, index.document);
  const rows = review.rows.map(({ before, after, state, item }): StructureFileRow => {
    const current = after && index.rows[after.ordinal];
    if (before && current && (before.report.scope !== current.report.scope || !sameEndpoints(before.report, current.report))) state = 'uncertain';
    return { state, item, before, current };
  });
  return { rows, incomplete: review.incomplete };
}
