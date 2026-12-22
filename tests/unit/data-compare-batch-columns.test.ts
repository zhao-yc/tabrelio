import { describe, expect, it } from 'vitest';
import { dataCompareMappingLimit } from '../../src/shared/dataCompareMapping';
import { dataCompareBatchConfigurationSchema, reverseComparePair, type ComparePair } from '../../src/shared/dataCompareBatch';
import { applyBatchColumns, columnTemplate, planBatchColumns, type ColumnPair, type ColumnRule } from '../../src/renderer/dataCompareBatchColumns';
import { batchColumnsZh as text } from '../../src/renderer/locales/dataCompareBatchColumns.zh-CN';
import { dataCompareMappingZh as fields } from '../../src/renderer/locales/dataCompareMapping.zh-CN';

const id = { source: 'id', target: 'ref', key: true }, note = { source: 'note', target: 'label', key: false };
const time = { source: 'stamp', target: 'stamp', key: false };
const exclude: ColumnRule = { mode: 'exclude', names: new Set(['stamp']) };
const keep: ColumnRule = { mode: 'keep', names: new Set(['note']) };
function fixture() {
  const template: ColumnPair = {
    pair: { source: '甲', target: 'A', mapping: [id, note, time] },
    left: { names: ['id', 'note', 'stamp'] }, right: { names: ['ref', 'label', 'stamp'] },
  };
  const receiver: ColumnPair = {
    pair: { source: '乙', target: 'B', filter: { column: 'stamp', text: '2026' }, syncActions: ['update'] },
    left: { names: ['region', 'code', 'note', 'stamp'], primary: ['region', 'code'] },
    right: { names: ['region', 'code', 'label', 'stamp'], primary: ['code', 'region'] },
  };
  const regular: ColumnPair = { ...receiver, pair: { source: '丙', target: 'C' }, right: receiver.left };
  const rows = [template, receiver, regular];
  return { template, receiver, regular, rows, pairs: rows.map(row => row.pair) };
}

describe('按左侧列批量调整比较范围', () => {
  it('排除或只保留时原样保留异名字段、匹配键和次序，不把被排除的同名列加回来', () => {
    const { template, regular } = fixture();
    for (const rule of [exclude, keep]) {
      expect(planBatchColumns(template, rule)).toEqual({ next: [id, note] });
      expect(planBatchColumns(regular, rule)).toEqual({ next: [
        { source: 'region', target: 'region', key: true }, { source: 'code', target: 'code', key: true },
        { source: 'note', target: 'note', key: false },
      ] });
    }
    expect(planBatchColumns(template, { mode: 'exclude', names: new Set(['id', 'note']) })).toEqual({ issue: text.key('id') });
    expect(planBatchColumns(template, { mode: 'exclude', names: new Set(['note', 'stamp']) })).toEqual({ next: [id] });
    expect(planBatchColumns(template, { mode: 'keep', names: new Set(['note', '别列']) })).toEqual({ issue: text.missing(['别列']) });
    expect(planBatchColumns(template, { mode: 'exclude', names: new Set(['label']) })).toEqual({ issue: text.noMatch });
    expect(planBatchColumns(template, { mode: 'keep', names: new Set() })).toEqual({ issue: text.noColumns });
  });

  it('共同主键要求完整列集，不推断缺列、唯一键或未标记的手工键', () => {
    const { template, receiver, regular } = fixture();
    for (const primary of [[], ['region'], ['region', 'other'], ['region', 'region']])
      expect(planBatchColumns({ ...regular, right: { ...regular.right, primary } }, exclude)).toEqual({ issue: text.missingPrimary });
    expect(planBatchColumns(receiver, exclude)).toEqual({ issue: text.missingRight(['note']) });
    expect(planBatchColumns({ ...template, pair: { ...template.pair, mapping: [note, time] } }, keep)).toEqual({ issue: text.missingKey });
    expect(columnTemplate(receiver)).toBe(false);
    expect(columnTemplate(regular)).toBe(true);
    expect(columnTemplate({ pair: regular.pair, error: '已删除' })).toBe(false);
  });

  it('允许从宽表选择不超过上限的投影，超限绝不截断', () => {
    const names = Array.from({ length: dataCompareMappingLimit + 2 }, (_, i) => 'field' + i);
    const directory = { names, primary: [names[0]] };
    const row = { pair: { source: '宽', target: '宽表' }, left: directory, right: directory };
    expect(columnTemplate(row)).toBe(false);
    expect(planBatchColumns(row, { mode: 'exclude', names: new Set([names[1]]) }))
      .toEqual({ issue: fields.limit(names.length - 1, dataCompareMappingLimit) });
    const limited = planBatchColumns(row, { mode: 'keep', names: new Set(names.slice(3)) });
    expect('next' in limited && limited.next).toHaveLength(dataCompareMappingLimit);
  });

  it('复用可替换完整的异名键，也可保留本表联合键。冲突和部分匹配均拒绝', () => {
    const { template, receiver } = fixture();
    const copy = { mode: 'copy', template, keepKeys: false } as const;
    expect(planBatchColumns(template, copy)).toEqual({ issue: text.templateSelf });
    expect(planBatchColumns({ ...template, pair: receiver.pair }, copy)).toEqual({ next: [id, note, time] });
    expect(planBatchColumns(receiver, copy)).toEqual({ issue: text.missing(['id']) });
    const local = { ...copy, keepKeys: true };
    expect(planBatchColumns(receiver, local)).toEqual({ next: [
      { source: 'region', target: 'region', key: true }, { source: 'code', target: 'code', key: true }, note, time,
    ] });
    for (const key of [{ ...id, source: 'note' }, { ...id, target: 'label' }])
      expect(planBatchColumns({ ...receiver, pair: { ...receiver.pair, mapping: [key] } }, local)).toEqual({ issue: text.conflict });
  });

  it('补齐不会改绑已占用的同名列。恢复前核对主键、字段名和顺序', () => {
    const { template, regular, receiver } = fixture();
    const alias = { ...template, left: { names: ['id', 'note', 'label', 'stamp'] }, pair: { ...template.pair, mapping: [id, note] } };
    expect(planBatchColumns(alias, { mode: 'fill' })).toEqual({ next: [id, note, time] });
    expect(planBatchColumns(template, { mode: 'fill' })).toEqual({ issue: text.same });
    const pair = { ...regular.pair, mapping: [{ source: 'code', target: 'code', key: true }] };
    expect(planBatchColumns({ ...regular, pair }, { mode: 'reset' })).toEqual({ next: undefined });
    expect(planBatchColumns({ ...receiver, pair }, { mode: 'reset' })).toEqual({ issue: text.cannotReset });
    expect(planBatchColumns({ ...regular, pair, right: { ...regular.right, names: [...regular.right.names].reverse() } },
      { mode: 'reset' })).toEqual({ issue: text.cannotReset });
  });

  it('按表对身份整批应用，保留原筛选、逐表同步操作、排除范围和未选表对', () => {
    const { template, receiver, regular, pairs, rows } = fixture();
    const original = structuredClone(pairs);
    const copy = { mode: 'copy', template, keepKeys: true } as const;
    const next = applyBatchColumns(pairs, rows, copy, new Set([receiver.pair]));
    expect(next[0]).toBe(template.pair);
    expect(next[2]).toBe(regular.pair);
    expect(next[1].filter).toBe(receiver.pair.filter);
    expect(next[1].syncActions).toBe(receiver.pair.syncActions);
    const saved = dataCompareBatchConfigurationSchema.parse({ family: 'mysql', pairs: next, excludedSyncSources: ['丙'],
      source: { connectionId: 'left', database: 'source' }, target: { connectionId: 'right', database: 'target' } });
    expect(saved.excludedSyncSources).toEqual(['丙']);
    expect(reverseComparePair(saved.pairs[1]).mapping?.[2]).toEqual({ source: 'label', target: 'note', key: false });
    expect(pairs).toEqual(original);
    const clear = applyBatchColumns(pairs, rows, keep, new Set([regular.pair]));
    const reset = applyBatchColumns(clear, [template, receiver, { ...regular, pair: clear[2] }], { mode: 'reset' }, new Set([clear[2]]));
    expect(reset[2]).not.toHaveProperty('mapping');
  });

  it('行已过期、勾选项失效、范例过期和目录失败时不可部分应用', () => {
    const { template, regular, receiver, pairs, rows } = fixture();
    const selected = new Set<ComparePair>([regular.pair, template.pair]);
    expect(applyBatchColumns(pairs, [...rows].reverse(), keep, selected)).toBe(pairs);
    expect(applyBatchColumns(pairs, rows, keep, new Set([...selected, { ...receiver.pair }]))).toBe(pairs);
    expect(applyBatchColumns(pairs, rows, keep, new Set([...selected, receiver.pair]))).toBe(pairs);
    expect(applyBatchColumns(pairs, [{ pair: template.pair, error: '目录失效' }, receiver, regular], keep, selected)).toBe(pairs);
    expect(applyBatchColumns(pairs, rows, { mode: 'copy', template: { ...template }, keepKeys: true }, new Set([receiver.pair]))).toBe(pairs);
  });
});
