import { describe, expect, it } from 'vitest';
import { reverseComparePair, type ComparePair } from '../../src/shared/dataCompareBatch';
import { type DataComparePairFilter } from '../../src/shared/dataComparePairFilter';
import { applyBatchFilters, copyBatchFilter, planBatchFilter, type BatchFilterDraft } from '../../src/renderer/dataCompareBatchFilters';

const draft: BatchFilterDraft = { mode: 'set', column: '组织编号', targetColumn: '', kind: 'integer', value: '41', empty: false };
const pair: ComparePair = { source: '甲', target: '甲备份', syncActions: ['insert'],
  mapping: [{ source: '主键', target: '主键', key: true }, { source: '组织编号', target: '区域号', key: false }] };
const directory = { pair, left: ['主键', '组织编号', '区域号'], right: ['组织编号', '区域号', '主键'] };
const sqlite = { column: '组织编号', targetColumn: '区域号', value: { kind: 'integer' as const, value: '41' } };

describe('多表比较批量筛选', () => {
  it('优先显式列和各表原有字段映射，缺少原映射时不回落到错误的同名列', () => {
    expect(planBatchFilter('sqlite', directory, draft)).toEqual({ next: sqlite });
    expect(planBatchFilter('mysql', directory, { ...draft, targetColumn: '组织编号' }))
      .toEqual({ next: { column: '组织编号', targetColumn: '组织编号', text: '41' } });
    expect(planBatchFilter('postgresql', { ...directory, right: ['组织编号'] }, draft)).toEqual({ issue: 'missingRight', column: '区域号' });
    expect(planBatchFilter('postgresql', directory, { ...draft, column: '区域号' })).toEqual({ issue: 'claimed', column: '区域号' });
    expect(planBatchFilter('sqlite', { ...directory, left: ['组织编号 '] }, draft)).toEqual({ issue: 'missingLeft', column: '组织编号' });
  });

  it('沿用左侧条件不复制目标列，不做数值、空白、换行或通配符转换', () => {
    const source = { ...sqlite, value: { ...sqlite.value, value: '9223372036854775807' } };
    const copy = copyBatchFilter(source);
    const plain = { ...directory, pair: { ...pair, mapping: undefined } };
    expect(planBatchFilter('sqlite', plain, copy)).toEqual({ next: { column: source.column, value: source.value } });
    const text = ' %_*\n  ';
    expect(planBatchFilter('postgresql', directory, copyBatchFilter({ column: '组织编号', targetColumn: '原右列', text })))
      .toEqual({ next: { column: '组织编号', targetColumn: '区域号', text } });
    expect(planBatchFilter('mysql', directory, { ...draft, value: '', empty: true })).toEqual({ issue: 'invalid' });
  });

  it('只换值保持原来的异名列和存储类型，原条件优先于字段映射，禁止对空配置新增筛选', () => {
    const change = { ...draft, mode: 'replace' as const, value: 'FF00' };
    const filter = { column: '组织编号', value: { kind: 'blob' as const, value: 'AA' } };
    const entry = { ...directory, pair: { ...pair, filter } };
    expect(planBatchFilter('sqlite', entry, change)).toEqual({ next: { column: '组织编号', value: { kind: 'blob', value: 'FF00' } } });
    expect(planBatchFilter('sqlite', entry, { ...change, value: 'F' })).toEqual({ issue: 'invalid' });
    expect(planBatchFilter('mysql', directory, change)).toEqual({ issue: 'absent' });
    const network = { column: '主键', targetColumn: '区域号', text: '旧值' };
    expect(planBatchFilter('mysql', { ...directory, pair: { ...pair, filter: network } }, change)).toEqual({ next: { ...network, text: 'FF00' } });
  });

  it('SQLite 仅显式空文本和空字节可用，拒绝整数越界、非有限实数和半个字节', () => {
    for (const kind of ['text', 'blob'] as const) {
      expect(planBatchFilter('sqlite', directory, { ...draft, value: '', kind })).toEqual({ issue: 'enterValue' });
      const filter = { ...sqlite, value: { kind, value: '' } };
      expect(planBatchFilter('sqlite', directory, copyBatchFilter(filter))).toEqual({ next: filter });
    }
    for (const [kind, value] of [['integer', '9223372036854775808'], ['real', '1e1000'], ['blob', 'F']] as const) {
      expect(planBatchFilter('sqlite', directory, { ...draft, kind, value })).toEqual({ issue: 'invalid' });
    }
    expect(planBatchFilter('sqlite', directory, { ...draft, empty: true })).toEqual({ issue: 'invalid' });
  });

  it('相同条件不重复应用。清除只作用于选定的筛选，保留同步操作与字段映射', () => {
    const before = { ...pair, filter: sqlite };
    const other = { source: '乙', target: '乙备份', filter: sqlite };
    const clear = { ...draft, mode: 'clear' as const };
    expect(planBatchFilter('sqlite', { ...directory, pair: before }, draft)).toEqual({ issue: 'same' });
    expect(planBatchFilter('sqlite', directory, clear)).toEqual({ issue: 'absent' });
    expect(planBatchFilter('sqlite', { ...directory, pair: before }, clear)).toEqual({ next: undefined });
    const [changed, retained] = applyBatchFilters([before, other], new Map([[before, undefined]]));
    expect(changed).toEqual(pair);
    expect(changed).not.toHaveProperty('filter');
    expect(before.filter).toBe(sqlite);
    expect(retained).toBe(other);
  });

  it('旧表对混入选区时整批拒绝，合法应用的左右筛选列可跟随比较换向', () => {
    const other: ComparePair = { source: '乙', target: '乙备份' };
    const pairs = [pair, other];
    const selected = new Map<ComparePair, DataComparePairFilter | undefined>([[pair, sqlite], [{ ...other }, sqlite]]);
    expect(applyBatchFilters(pairs, selected)).toBe(pairs);
    const changed = applyBatchFilters(pairs, new Map([[pair, sqlite]]));
    expect(changed[1]).toBe(other);
    expect(reverseComparePair(changed[0]).filter).toEqual({ column: '区域号', targetColumn: '组织编号', value: sqlite.value });
  });
});
