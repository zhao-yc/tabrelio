import { describe, expect, it } from 'vitest';
import { dataCompareBatchConfigurationSchema } from '../../src/shared/dataCompareBatch';
import { dataCompareMappingLimit } from '../../src/shared/dataCompareMapping';
import { mysqlComparedFields } from '../../src/renderer/comparedTableTransfer';
import { addMatchingFields, checkedTransferFields, copyTransferFields, fieldBindings, startingFields, transferFieldCopies,
  transferProjection } from '../../src/renderer/comparedTransferFields';
import { reviewedTransferDraft, type KeyReviewRow } from '../../src/renderer/comparedTransferReview';
import { keyedTransferZh, transferFieldsZh as text } from '../../src/renderer/locales/dataCompareBatch.zh-CN';

const key = { primary: true, name: 'PRIMARY', columns: ['scope', 'ref'] };
const alternative = { primary: false, name: '另一张表的索引', columns: ['ref', 'scope'] };
const fields = [
  { source: 'region', target: 'scope', key: true }, { source: 'id', target: 'ref', key: true },
  { source: 'note', target: 'label', key: false },
];
const names = ['id', 'note', 'region', 'tag'];
const targets = ['ref', 'scope', 'label', 'tag'];
function fixture() {
  const input = dataCompareBatchConfigurationSchema.parse({ family: 'mysql',
    source: { connectionId: 'a', database: 'db' }, target: { connectionId: 'b', database: 'db' },
    pairs: [{ source: 'one', target: 'dest' }, { source: 'two', target: 'copy',
      filter: { column: 'tag', targetColumn: 'tag', text: '华北' } }, { source: 'other', target: 'skip' }] });
  const template: KeyReviewRow = { pair: input.pairs[0], keys: [key], sourcePrimary: ['id'], sourceNames: names, targetNames: targets,
    chosen: key, fields, mode: 'update-existing' };
  const other: KeyReviewRow = { pair: input.pairs[1], keys: [alternative], sourcePrimary: [], sourceNames: names, targetNames: targets,
    mode: 'skip-existing' };
  const invalid: KeyReviewRow = { ...other, pair: input.pairs[2], sourceNames: names.slice(1) };
  return { input, template, other, invalid, rows: [template, other, invalid] };
}

describe('本次传输编辑异名字段和复用配对', () => {
  it('已有配对不会被同名规则改写或重复占用，重新进入也保留明确省略的列', () => {
    const { template, other } = fixture();
    expect(startingFields(template, key)).toEqual(fieldBindings(fields));
    expect(startingFields(other, alternative)).toEqual(new Map([['tag', 'tag']]));
    const aliases = new Map([['tag', 'id'], ['ref', 'region']]);
    const row = { ...other, targetNames: [...targets, 'region', 'id', 'note'] };
    expect(addMatchingFields(row, aliases)).toEqual(new Map([['tag', 'id'], ['ref', 'region'], ['note', 'note']]));
    expect(aliases.size).toBe(2);
    expect(startingFields({ ...row, pair: { ...row.pair, mapping: fields } }, alternative)).toEqual(fieldBindings(fields));
  });

  it('只接受当前目录，并按索引重排完整键，不把省略列补回来', () => {
    const { other } = fixture();
    const bindings = fieldBindings(fields);
    expect(transferProjection(other, alternative, bindings)).toEqual({ mapping: [fields[1], fields[0], fields[2]] });
    expect(transferProjection(other, { ...alternative }, bindings)).toEqual({ issue: text.unavailable });
    expect(transferProjection(other, alternative, new Map([['ref', 'id']]))).toEqual({ issue: text.required(['scope']) });
    expect(transferProjection(other, alternative, new Map([...bindings, ['tag', 'id']]))).toEqual({ issue: text.duplicate });
    expect(transferProjection(other, alternative, new Map([...bindings, ['tag', 'missing']]))).toEqual({ issue: text.unavailable });
    expect(transferProjection(other, alternative, new Map([...bindings, ['missing', 'tag']]))).toEqual({ issue: text.unavailable });
    expect(() => checkedTransferFields(other, alternative, [...fields, fields[1]])).toThrow(text.unavailable);
    expect(() => checkedTransferFields(other, alternative, fields.map(item => ({ ...item, key: true })))).toThrow(text.unavailable);
  });

  it('宽表超限拒绝整份映射，选择上限以内的列后才允许应用', () => {
    const { other } = fixture();
    const columns = Array.from({ length: dataCompareMappingLimit + 1 }, (_, i) => 'col_' + i);
    const primary = { ...key, columns: [columns[0]] };
    const row = { ...other, keys: [primary], sourceNames: columns, targetNames: columns };
    const bindings = new Map(startingFields(row, primary));
    expect(transferProjection(row, primary, bindings)).toEqual({ issue: text.limit(columns.length, dataCompareMappingLimit) });
    bindings.delete(columns.at(-1)!);
    const projected = transferProjection(row, primary, bindings);
    expect('mapping' in projected && projected.mapping).toHaveLength(dataCompareMappingLimit);
  });

  it('复用按目标字段集合领取真实索引，缺列、重复索引和部分键均不强行匹配', () => {
    const { other, invalid } = fixture();
    expect(copyTransferFields(fields, other)).toEqual({ chosen: alternative, fields: [fields[1], fields[0], fields[2]] });
    expect(() => copyTransferFields(fields, invalid)).toThrow(text.missing(['id'], []));
    expect(() => copyTransferFields(fields, { ...invalid, targetNames: targets.slice(1) })).toThrow(text.missing(['id'], ['ref']));
    expect(() => copyTransferFields(fields, { ...other, keys: [alternative, { ...alternative, name: '同列' }] })).toThrow(keyedTransferZh.ambiguous);
    expect(() => copyTransferFields(fields, { ...other, keys: [{ ...alternative, columns: ['ref'] }] })).toThrow('完整');
  });

  it('仅替换明确勾选的配对，按各自的列序填入 MySQL 跳过项，保留各表筛选和方式', () => {
    const { input, template, other, invalid, rows } = fixture();
    const before = structuredClone(input);
    const excluded = new Set([invalid.pair]);
    const next = transferFieldCopies(rows, excluded, template, new Set([other]));
    expect(next[0]).toBe(template);
    expect(next[2]).toBe(invalid);
    const draft = reviewedTransferDraft(input, next, excluded, 'merge');
    const mapped = [{ source: 'id', target: 'ref' }, { source: 'note', target: 'label' },
      { source: 'region', target: 'scope' }, { source: 'tag', target: null }];
    expect(draft).toMatchObject({ family: 'mysql', configuration: {
      tables: ['one', 'two'], mappings: [{ table: 'one', fields: mapped, matchKey: { name: 'PRIMARY', columns: key.columns } },
        { table: 'two', fields: mapped, matchKey: { name: alternative.name, columns: alternative.columns } }],
      sourceFilters: [{ table: 'two', filters: [{ column: 'tag', value: '华北' }] }],
      tableContents: [{ table: 'one', content: 'updateExisting' }, { table: 'two', content: 'insertMissing' }],
    } });
    expect(input).toEqual(before);
    expect(other.chosen).toBeUndefined();
  });

  it('过期选择、排除项和任一失效都中止整次复用', () => {
    const { template, other, invalid, rows } = fixture();
    for (const checked of [[], [template], [{ ...other }], [other, invalid]]) {
      expect(() => transferFieldCopies(rows, new Set(), template, new Set(checked))).toThrow();
      expect(other.fields).toBeUndefined();
    }
    for (const row of [template, other])
      expect(() => transferFieldCopies(rows, new Set([row.pair]), template, new Set([other]))).toThrow(text.unavailable);
    expect(() => mysqlComparedFields(fields, names.slice(1))).toThrow(keyedTransferZh.missing);
    expect(() => mysqlComparedFields(fields, [...names, 'id'])).toThrow(keyedTransferZh.missing);
    expect(() => mysqlComparedFields([...fields, fields[0]], names)).toThrow(keyedTransferZh.missing);
  });
});
