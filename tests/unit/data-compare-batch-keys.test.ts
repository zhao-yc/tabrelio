import { describe, expect, it } from 'vitest';
import { applyBatchKeys, batchKeyPreview, suggestBatchKeys, type KeyPair } from '../../src/renderer/dataCompareBatchKeys';
import type { ComparePair } from '../../src/shared/dataCompareBatch';
import { dataCompareMappingLimit } from '../../src/shared/dataCompareMapping';

const key = (...columns: string[]) => ({ primary: false, columns, name: columns.join('.') });
const primary = (...columns: string[]) => ({ ...key(...columns), primary: true });
const field = (source: string, target = source, key = false) => ({ source, target, key });
const pair = { source: '订单', target: '历史' };
const left = { names: ['shop', 'sku', 'price'], keys: [key('shop', 'sku')] };
const right = { names: ['sku', 'shop', 'price'], keys: [key('sku', 'shop')] };
const preview = (row: KeyPair) => batchKeyPreview(row, suggestBatchKeys(row));

describe('多表集中选键', () => {
  it('按同一组列识别不同顺序的联合唯一键，按右侧顺序展示，重复索引只算一次', () => {
    const row = { pair, left: { ...left, keys: [...left.keys, ...right.keys] }, right };
    expect(preview(row)).toMatchObject({ recommended: true, ordered: false, keysOnly: false,
      mapping: [field('sku', 'sku', true), field('shop', 'shop', true), field('price')] });
  });

  it('业务键有歧义时不预选，两侧有共同主键时优先，不依据相同索引名猜测异名列', () => {
    const a = { ...left, keys: [...left.keys, primary('sku')] }, b = { ...right, keys: [...right.keys, key('sku')] };
    expect(preview({ pair, left: a, right: b })).toEqual({ issue: 'choose' });
    expect(suggestBatchKeys({ pair, left: a, right: { ...b, keys: [...b.keys, primary('sku')] } }).right).toEqual(primary('sku'));
    const renamed = { names: ['shop', 'code', 'price'], keys: [{ ...key('shop', 'code'), name: left.keys[0].name }] };
    expect(preview({ pair, left, right: renamed })).toEqual({ issue: 'choose' });
    expect(batchKeyPreview({ pair, left, right: renamed }, { left: left.keys[0], right: renamed.keys[0], includeNames: true }))
      .toMatchObject({ recommended: false, ordered: true });
  });

  it('尊重显式异名配对和已有字段范围，区分只有键与完整字段', () => {
    const mapped = { ...pair, mapping: [field('sku', 'code')] };
    const target = { names: ['code', 'shop', 'price'], keys: [key('code', 'shop')] };
    expect(preview({ pair: mapped, left, right: target })).toMatchObject({ recommended: false, keysOnly: true,
      omittedLeft: ['price'], omittedRight: ['price'], mapping: [field('sku', 'code', true), field('shop', 'shop', true)] });
    expect(preview({ pair: { ...mapped, mapping: [...mapped.mapping, field('price')] }, left, right: target }))
      .toMatchObject({ recommended: true, ordered: false });
    expect(preview({ pair: { ...pair, mapping: [field('price', 'sku')] }, left, right })).toEqual({ issue: 'choose' });
  });

  it('不折叠大小写或按分隔符猜测列名，单侧、漏列和超限不能成为完整建议', () => {
    const names = ['a,b', 'c', 'a', 'b,c', 'A', '__proto__'];
    expect(preview({ pair, left: { names, keys: [key('a,b', 'c')] }, right: { names, keys: [key('a', 'b,c')] } }))
      .toEqual({ issue: 'choose' });
    expect(preview({ pair, left, right: { ...right, names: [...right.names, 'SKU'] } }))
      .toMatchObject({ omittedRight: ['SKU'], keysOnly: false, recommended: false });
    expect(batchKeyPreview({ pair, left, right }, { includeNames: true, left: left.keys[0] })).toMatchObject({ recommended: false });
    const wide = { names: Array.from({ length: dataCompareMappingLimit + 1 }, (_, i) => String(i)), keys: [primary('0')] };
    expect(preview({ pair, left: wide, right: wide })).toEqual({ issue: 'limit', count: wide.names.length });
  });

  it('按原表对身份应用，保留筛选、同步范围、原匹配键及未选表对', () => {
    const mapped: ComparePair = { ...pair, filter: { column: 'price', text: '1' }, syncActions: ['insert'] };
    const keyed = { ...pair, mapping: [field('id', 'id', true)] }, other = { source: 'a', target: 'b' };
    const mapping = [field('sku', 'sku', true)];
    const next = applyBatchKeys([mapped, keyed, other], new Map<ComparePair, typeof mapping>([
      [mapped, mapping], [keyed, mapping], [{ ...other }, mapping],
    ]));
    expect(next[0]).toEqual({ ...mapped, mapping });
    expect(mapped.mapping).toBeUndefined();
    expect(next[1]).toBe(keyed);
    expect(next[2]).toBe(other);
  });
});
