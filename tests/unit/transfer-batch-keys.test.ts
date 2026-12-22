import { describe, expect, it } from 'vitest';
import { planTransferKey, prepareTransferKeys, transferKeySignature, type TransferKeyRule } from '../../src/renderer/transferBatchKeys';
import { mysqlTransferFields, type TransferColumnTable, type TransferDirectory } from '../../src/renderer/transferBatchColumns';
import { transferKeysZh as text } from '../../src/renderer/locales/transferBatchKeys.zh-CN';
import { transferColumnsZh as columns } from '../../src/renderer/locales/transferBatchColumns.zh-CN';
import { batchColumnsZh as common } from '../../src/renderer/locales/dataCompareBatchColumns.zh-CN';

const pair: TransferColumnTable = {
  source: 'stock', target: 'history', keyed: true, updateOnly: false, replacing: false, policy: '合并',
};
const field = (source: string, target = source) => ({ source, target });
const one: TransferKeyRule = { mode: 'one' };
const pk = { name: 'PRIMARY', columns: ['id'] }, index = { name: 'by_product', columns: ['shop', 'sku'] };
const left: TransferDirectory = { names: ['id', 'shop', 'code', 'note'], primary: ['id'], generated: [] };
const right: TransferDirectory = {
  names: ['id', 'shop', 'sku', 'note'], primary: ['id'], primaryName: pk.name, keys: [pk, index], generated: [],
};

describe('已有表传输的批量匹配键', () => {
  it.each(['sqlite', 'mysql', 'postgresql'] as const)('%s 不按位置猜键，复用按完整字段集合找键，使用接收表的名称和顺序', family => {
    const row = prepareTransferKeys(family, pair, left, { ...right, keys: [index] });
    const draft = planTransferKey(row, one, false);
    expect(draft.issue).toBe(text.missing('sku'));
    const bindings = new Map(draft.bindings).set('sku', 'code');
    const plan = planTransferKey(row, one, false, { key: draft.key!, bindings });
    expect(plan.next?.matchKey).toEqual(index);
    expect(plan.next?.fields).toEqual([field('shop'), field('code', 'sku'), field('id'), field('note')]);
    const reversed = { name: 'each_stock', columns: ['sku', 'shop'] };
    const other = prepareTransferKeys(family, { ...pair, source: 'second' }, left, { ...right, keys: [reversed] });
    const rule: TransferKeyRule = { mode: 'columns', signature: transferKeySignature(index.columns), template: { source: 'stock', bindings } };
    const copied = planTransferKey(other, rule, true);
    expect(copied.next?.matchKey).toEqual(reversed);
    expect(copied.next?.fields).toEqual([field('code', 'sku'), field('shop'), field('note')]);
    expect(copied.dropped).toEqual(['id', 'code']);
    expect(planTransferKey(other, rule, false, { key: draft.key! }).issue).toBe(text.invalid);
    expect(planTransferKey(other, { mode: 'columns', signature: transferKeySignature(['sku']) }, false).issue).toBe(text.unavailable);
    expect(row.fields).toEqual(left.names.map(name => field(name)));
    expect(left.names).toEqual(['id', 'shop', 'code', 'note']);
  });

  it('MySQL 目标 PRIMARY 允许按异名映射选取其他来源，恢复默认必须按两端主键对应', () => {
    const fields = [field('shop'), field('code', 'sku'), field('note', 'id')];
    const row = prepareTransferKeys('mysql', { ...pair, fields, explicitKey: index, mysqlSources: left.names }, left, right);
    const bound = planTransferKey(row, { mode: 'primary' }, false);
    expect(bound.next?.matchKey).toEqual(pk);
    expect(mysqlTransferFields(bound.next!)).toEqual([{ source: 'id', target: null }, field('shop'), field('code', 'sku'), field('note', 'id')]);
    expect(planTransferKey(row, { mode: 'reset' }, false).issue).toBe(columns.key);
    const complete = prepareTransferKeys('mysql', { ...pair, fields: [field('id'), field('shop'), field('code', 'sku')], explicitKey: index }, left, right);
    expect(planTransferKey(complete, { mode: 'reset' }, false).next?.matchKey).toBeNull();
    expect(planTransferKey(complete, one, false).issue).toBe(common.same);
  });

  it('同列有多个索引不自动选取。PostgreSQL 只按列集绑定，不公布无法区分的索引', () => {
    const duplicate = { name: 'another', columns: ['sku', 'shop'] };
    const target = { ...right, keys: [pk, index, duplicate] };
    const row = prepareTransferKeys('mysql', pair, right, target);
    expect(planTransferKey(row, one, false).issue).toBe(text.ambiguous);
    expect(planTransferKey(row, { mode: 'columns', signature: transferKeySignature(index.columns) }, false).issue).toBe(text.ambiguous);
    expect(planTransferKey(row, one, false, { key: row.candidates[2] }).next?.matchKey).toEqual(duplicate);
    const pg = prepareTransferKeys('postgresql', pair, right, target);
    expect(pg.candidates.map(key => key.name)).toEqual(['PRIMARY']);
    expect(planTransferKey(pg, one, false).issue).toBe(text.noUnique);
    expect(transferKeySignature(['a,b', 'c'])).not.toBe(transferKeySignature(['a', 'b,c']));
  });

  it('没有主键的目标仍可选择业务键。生成列、外键转换和已被普通字段占用的来源不能被半途改用', () => {
    const target = { ...right, keys: [index], primary: [] };
    const row = prepareTransferKeys('sqlite', pair, right, target);
    expect(planTransferKey(row, one, false).next?.matchKey).toEqual(index);
    expect(planTransferKey(row, { mode: 'primary' }, false).issue).toBe(text.missingPrimary);
    const converted = prepareTransferKeys('sqlite', { ...pair, converted: ['SKU'] }, right, target);
    expect(planTransferKey(converted, one, false).issue).toBe(text.converted);
    const generated = prepareTransferKeys('sqlite', pair, right, { ...target, generated: ['shop'] });
    expect(generated.candidates).toEqual([]);
    const bindings = new Map([['sku', 'note'], ['shop', 'shop']]);
    expect(planTransferKey(row, one, false, { key: row.candidates[0], bindings }).issue).toBe(text.conflict('note'));
    const duplicate = new Map([['sku', 'shop'], ['shop', 'shop']]);
    expect(planTransferKey(row, one, false, { key: row.candidates[0], bindings: duplicate }).issue).toBe(text.conflict('shop'));
  });

  it('显式跳过的普通字段不回流，更新需有非键列，清空键字段不能误用同名列', () => {
    const row = prepareTransferKeys('postgresql', { ...pair, updateOnly: true, fields: [field('id'), field('shop'), field('sku')] }, right, right);
    expect(planTransferKey(row, one, false).issue).toBe(columns.needData);
    const edit = { key: row.candidates[1], bindings: new Map([['sku', '']]) };
    expect(planTransferKey(row, one, false, edit).issue).toBe(text.missing('sku'));
    expect(() => prepareTransferKeys('postgresql', { ...pair, keyed: false }, right, right)).toThrow(text.invalid);
    expect(() => prepareTransferKeys('mysql', { ...pair, explicitKey: { ...index, name: 'old' } }, right, right)).toThrow(columns.key);
  });
});
