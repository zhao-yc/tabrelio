import { structureCompareExtractFormat, type StructureCompareBatchReport, type StructureCompareExtract,
  type StructureCompareReport } from '../shared/structureCompareReport';

type Entry = StructureCompareBatchReport['comparisons'][number];
type Difference = StructureCompareReport['differences'][number];
export type StructureDetail = {
  ordinal: number; pair: number; position: number; report: StructureCompareReport; row: Difference;
};
export type StructureDisplay = { row: Difference; report: Pick<StructureCompareReport, 'source' | 'target' | 'coverage' | 'viewDefinitions'> };
export type StructureFilter = {
  pair: string; category: string; status: '' | Difference['status'] | 'attention';
  name: string; definition: string; side: 'either' | 'source' | 'target';
};
export const initialStructureFilter: StructureFilter = {
  pair: '', category: '', status: '', name: '', definition: '', side: 'either',
};

/** 序号只属于这次捕获的报告。相同表名、同名索引或同一对象内的多种变更不得共用选择。 */
export function indexStructureReport(document: StructureCompareBatchReport) {
  const rows: StructureDetail[] = [], categories = new Set<string>();
  let detailPairs = 0;
  const objects = document.comparisons.map((entry: Entry, index) => {
    const pair = index + 1;
    const { source, target } = entry.status === 'compared' ? entry.report : entry;
    const view = entry.status === 'compared' ? entry.report.scope === 'view' : entry.object === 'view';
    if (entry.status === 'compared') {
      detailPairs++;
      entry.report.differences.forEach((row, i) => {
        categories.add(row.category);
        rows.push({ ordinal: rows.length, pair, position: i + 1, row, report: entry.report });
      });
    }
    return { entry, pair, source, target, view };
  });
  return { document, objects, detailPairs, rows, categories: [...categories] };
}

export function needsReview({ row, report }: StructureDetail) {
  return row.status === 'unknown' || !!row.blocked || !!row.reasons?.length || report.coverage?.comparable === false;
}

/** 视图定义保存在对象层。同一视图的选项、注释、定义按实际差异类别查找。 */
export function structureDefinition({ report, row }: StructureDisplay, side: 'source' | 'target') {
  const view = report.viewDefinitions?.[side];
  if (!view) return row[side]?.definition;
  if (row.name === 'comment') return view.comment;
  if (row.name === 'options') return JSON.stringify(view.options);
  return view.definition;
}

export function filterStructureRows(rows: StructureDetail[], filter: StructureFilter) {
  const name = filter.name.trim().toLowerCase(), definition = filter.definition.trim().toLowerCase();
  return rows.filter(item => {
    const { row, report, pair } = item;
    if ((filter.pair && String(pair) !== filter.pair) || (filter.category && row.category !== filter.category)) return false;
    if (filter.status === 'attention' ? !needsReview(item) : filter.status && row.status !== filter.status) return false;
    if (name && ![row.name, report.source.table, report.target.table].some(value => value.toLowerCase().includes(name))) return false;
    if (!definition) return true;
    const match = (side: 'source' | 'target') => structureDefinition(item, side)?.toLowerCase().includes(definition);
    return filter.side === 'either' ? match('source') || match('target') : match(filter.side);
  });
}

/** 选摘只保留对应视图属性。对照时使用完全相同的投影，区分未提供、空文本和 NULL。 */
export function structureExtractRow(item: StructureDetail): Difference {
  if (!item.report.viewDefinitions) return item.row;
  const part = (side: 'source' | 'target') => {
    const definition = structureDefinition(item, side);
    return definition === undefined ? undefined : { definition };
  };
  return { ...item.row, source: part('source'), target: part('target') };
}

/** 仅导出选中行及对应对象身份。省略无关表定义、忽略片段、检索词和任何同步依据。 */
export function extractStructureRows(index: ReturnType<typeof indexStructureReport>, rows: StructureDetail[],
  mode: StructureCompareExtract['mode']): StructureCompareExtract {
  const objects: StructureCompareExtract['objects'] = [];
  let last = -1;
  for (const item of rows) {
    const { ordinal, pair, position, report } = item;
    if (index.rows[ordinal] !== item || ordinal <= last) throw Error('结构差异选摘必须使用同一报告中的原顺序');
    last = ordinal;
    if (objects.at(-1)?.position !== pair) {
      objects.push({ object: report.scope === 'view' ? 'view' : 'table', source: report.source, target: report.target,
        ...(report.coverage?.comparable === false ? { incomplete: true } : {}),
        position: pair, total: report.differences.length, differences: [] });
    }
    objects[objects.length - 1].differences.push({ ...structureExtractRow(item), position });
  }
  if (!objects.length) throw Error('请选择要导出的结构差异');
  return { format: structureCompareExtractFormat, version: 1, mode, engine: index.document.engine,
    pairCount: index.objects.length, detailPairs: index.detailPairs, objects };
}
