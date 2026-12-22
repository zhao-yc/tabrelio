import { describe, expect, it } from 'vitest';
import { batchColumnsZh as common } from '../../src/renderer/locales/dataCompareBatchColumns.zh-CN';
import { transferColumnsZh as text } from '../../src/renderer/locales/transferBatchColumns.zh-CN';
import { mysqlTransferFields, planTransferColumns, prepareTransferColumns, readTransferColumns, transferFieldIssue,
  type TransferColumnTable, type TransferDirectory } from '../../src/renderer/transferBatchColumns';

const table: TransferColumnTable = { source: 'orders', target: 'history', policy: '合并', keyed: true, updateOnly: false, replacing: false };
const directory = (names: string[], primary = ['id'], generated: string[] = []): TransferDirectory => ({ names, primary, generated });
const field = (source: string, target = source) => ({ source, target });
const columns = directory(['id', 'label', 'tag']);
const only = (...names: string[]) => ({ mode: 'keep' as const, names: new Set(names) });
const omit = (...names: string[]) => ({ mode: 'exclude' as const, names: new Set(names) });
const pair = (source: string, target: string) => ({ mode: 'pair' as const, source, target });

describe('批量设置传输字段', () => {
  it.each(['mysql', 'sqlite', 'postgresql'] as const)('%s 复用不改变各表的键，改配和补齐保留异名字段，排除不能破坏主键', family => {
    const from = directory(['id', 'note', 'tag']);
    const original = prepareTransferColumns(family, table, from, columns);
    expect(planTransferColumns(original, omit('tag'))).toEqual({ issue: text.missingRight('note') });
    const remap = planTransferColumns(original, pair('note', 'label'));
    expect(remap).toEqual({ next: { fields: [field('id'), field('tag'), field('note', 'label')], sources: from.names } });
    expect(planTransferColumns(original, pair('note', 'tag'))).toEqual({ issue: text.used('tag') });
    expect(planTransferColumns(original, pair('id', 'label'))).toEqual({ issue: text.locked });
    expect(planTransferColumns(original, omit('id'))).toEqual({ issue: common.key('id') });
    const template = prepareTransferColumns(family, { ...table, fields: [field('id'), field('note', 'label')] }, from, columns);
    const other = directory(['code', 'note', 'tag'], ['code']);
    const row = prepareTransferColumns(family, { ...table, source: 'other' }, other, directory(['code', 'label', 'tag'], ['code']));
    const result = planTransferColumns(row, { mode: 'copy', template });
    expect(result).toEqual({ next: { fields: [field('code'), field('note', 'label')], sources: other.names } });
    expect(planTransferColumns(template, { mode: 'fill' })).toEqual({ next: {
      fields: [field('id'), field('note', 'label'), field('tag')], sources: from.names,
    } });
    expect(planTransferColumns(template, only('tag'))).toEqual({ issue: text.noPair('tag') });
    expect(planTransferColumns(template, only('note'))).toEqual({ issue: common.same });
    expect(planTransferColumns(template, omit('note'))).toEqual({ next: { fields: [field('id')], sources: from.names } });
    expect(original.fields).toEqual([field('id'), field('note'), field('tag')]);
    expect(template.fields).toEqual([field('id'), field('note', 'label')]);
  });

  it('SQLite 只折叠 ASCII，同名配对跳过生成列，保留外键转换和非主键匹配规则', () => {
    const key = { name: 'by_code', columns: ['CODE'] };
    const left = directory(['id', 'code', 'note', 'owner', 'total'], ['id'], ['total']);
    const right = { ...directory(['id', 'CODE', 'Note', 'owner', 'total'], ['id'], ['total']), keys: [key] };
    const row = prepareTransferColumns('sqlite', { ...table, converted: ['OWNER'], explicitKey: key }, left, right);
    expect(row.fields).toEqual([field('code', 'CODE'), field('note', 'Note')]);
    expect(row.converted).toEqual(new Set(['owner']));
    expect(planTransferColumns(row, { mode: 'fill' })).toEqual({ issue: common.same });
    expect(planTransferColumns(row, pair('note', 'owner'))).toEqual({ issue: text.locked });
    expect(planTransferColumns(row, pair('note', 'total'))).toEqual({ issue: text.missingRight('total') });
    expect(planTransferColumns(row, only('note'))).toEqual({ issue: common.same });
    expect(() => prepareTransferColumns('sqlite', { ...table, explicitKey: key }, left, { ...right, keys: [] })).toThrow(text.key);
  });

  it('只传同名字段保留异名主键并去除多余列，单列改配不能覆盖 SQLite 的一对多映射', () => {
    const left = directory(['order_id', 'tag', 'extra', 'raw', 'total'], ['order_id'], ['total']);
    const right = directory(['id', 'Tag', 'memo', 'total']);
    const row = prepareTransferColumns('sqlite', { ...table, fields: [
      field('order_id', 'id'), field('raw', 'Tag'), field('raw', 'memo'),
    ] }, left, right);
    expect(planTransferColumns(row, pair('raw', 'memo'))).toEqual({ issue: text.multiple });
    expect(planTransferColumns(row, { mode: 'common' })).toEqual({ next: {
      fields: [field('order_id', 'id'), field('tag', 'Tag')], sources: left.names,
    } });
    const automatic = prepareTransferColumns('postgresql', { ...table, keyed: false }, directory(['id', 'x', 'y']), columns);
    expect(planTransferColumns(automatic, { mode: 'fill' })).toEqual({ issue: text.missingRight('x') });
    expect(planTransferColumns(automatic, { mode: 'common' })).toEqual({ next: { fields: [field('id')], sources: ['id', 'x', 'y'] } });
  });

  it('MySQL 显式提交被跳过的列，目录变化时拒绝沿用旧清单，默认两端主键须对应', () => {
    const row = prepareTransferColumns('mysql', table, columns, columns);
    const plan = planTransferColumns(row, only('tag'));
    if (!('next' in plan)) throw Error(plan.issue);
    expect(mysqlTransferFields(plan.next)).toEqual([field('id'), { source: 'label', target: null }, field('tag')]);
    expect(() => prepareTransferColumns('mysql', { ...table, mysqlSources: ['id', 'tag'] }, columns, columns)).toThrow(text.changed);
    const other = prepareTransferColumns('mysql', table, { ...columns, primary: ['tag'] }, columns);
    expect(planTransferColumns(other, only('tag'))).toEqual({ issue: text.key });
    const key = { name: 'business', columns: ['tag', 'label'] };
    const unique = prepareTransferColumns('mysql', { ...table, explicitKey: key }, columns, { ...columns, keys: [key] });
    expect(planTransferColumns(unique, omit('tag'))).toEqual({ issue: common.key('tag') });
    expect(planTransferColumns(unique, omit('id'))).toEqual({ next: { fields: [field('label'), field('tag')], sources: columns.names } });
  });

  it('PostgreSQL 自定义联合键按列集合保留，宽表可缩减到上限以内，禁止仅更新时仅剩匹配键', () => {
    const wide = directory(['id', 'shop', 'sku', ...Array.from({ length: 64 }, (_, index) => 'f' + index)]);
    const right = { ...wide, keys: [{ name: 'uk', columns: ['shop', 'sku'] }] };
    const row = prepareTransferColumns('postgresql', { ...table, updateOnly: true, explicitKey: { columns: ['sku', 'shop'] } }, wide, right);
    expect(transferFieldIssue(row, row.fields)).toBe(text.limit(64));
    expect(planTransferColumns(row, only('id'))).toEqual({ issue: text.needData });
    expect(planTransferColumns(row, only('f5'))).toEqual({ next: {
      fields: [field('shop'), field('sku'), field('f5')], sources: wide.names,
    } });
    expect(planTransferColumns(row, omit('sku'))).toEqual({ issue: common.key('sku') });
  });

  it('追加不能排空所有列，复制不能从按键写入暗中变成普通字段写入', () => {
    const plain = prepareTransferColumns('sqlite', { ...table, keyed: false }, columns, columns);
    const template = prepareTransferColumns('sqlite', table, columns, columns);
    expect(planTransferColumns(plain, omit(...columns.names))).toEqual({ issue: text.writable });
    expect(planTransferColumns(plain, { mode: 'copy', template })).toEqual({ issue: text.mismatch });
    expect(planTransferColumns(plain, only('label'))).toEqual({ next: { fields: [field('label')], sources: columns.names } });
  });

  it('不对未选目标或仍有逐表编辑的表读取目录', async () => {
    const scope = { connectionId: 'sample', database: 'main' };
    await expect(readTransferColumns('mysql', scope, scope, { ...table, editing: true }, () => true)).rejects.toThrow(text.editing);
    await expect(readTransferColumns('sqlite', scope, scope, { ...table, target: '' }, () => true)).rejects.toThrow(text.empty);
  });
});
