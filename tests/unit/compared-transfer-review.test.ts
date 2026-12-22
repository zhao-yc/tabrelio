import { describe, expect, it } from 'vitest';
import { availableTransferKeys, reviewedTransferDraft, transferKeyPlan, type KeyReadResult,
  type KeyReviewRow } from '../../src/renderer/comparedTransferReview';
import { dataCompareBatchConfigurationSchema, type ComparePair, type DataCompareBatchConfiguration } from '../../src/shared/dataCompareBatch';
import { keyedTransferZh as text } from '../../src/renderer/locales/dataCompareBatch.zh-CN';

const primary = { name: 'PRIMARY', primary: true, columns: ['id'] };
const unique = { name: '业务号', primary: false, columns: ['region', 'code'] };
const aliases = [{ source: 'pk', target: 'id', key: true }, { source: 'ref', target: 'code', key: false },
  { source: 'note', target: 'label', key: false }];

function review(family: DataCompareBatchConfiguration['family']) {
  const input = dataCompareBatchConfigurationSchema.parse({ family, source: { connectionId: 'left', database: 'main' },
    target: { connectionId: 'right', database: 'main' }, excludedSyncSources: ['skip'], pairs: [
      { source: 'src', target: 'dest', mapping: aliases, filter: { column: 'note', targetColumn: 'label',
        ...(family === 'sqlite' ? { value: { kind: 'text', value: '筛选' } } : { text: '筛选' }) } },
      { source: 'skip', target: 'ignore' }, { source: 'extra', target: 'extra_copy' },
    ] });
  const [first, skip, last] = input.pairs;
  const row: KeyReviewRow = { pair: first, sourceNames: ['pk', 'ref', 'note', 'region', 'unused'],
    targetNames: ['id', 'region', 'code', 'label', 'unused'], sourcePrimary: ['pk'], keys: [primary, unique],
    original: primary, chosen: unique, mode: 'update-existing' };
  const other: KeyReviewRow = { pair: last, sourceNames: ['region', 'code', 'id', 'private'], targetNames: ['id', 'other'],
    sourcePrimary: ['id'], keys: [primary], original: primary, mode: 'skip-existing' };
  const rows: KeyReadResult[] = [row, { pair: skip, error: '目录已移除' }, other];
  return { input, row, other, rows, skip };
}

describe('按表设置传输草稿', () => {
  it('补齐缺少的同名键，保留别名，原键降为普通字段，已手工设定时不夹带额外同名字段', () => {
    const { row } = review('mysql');
    expect(transferKeyPlan(row, unique)).toMatchObject({ mapping: [
      { source: 'region', target: 'region', key: true }, { source: 'ref', target: 'code', key: true },
      { source: 'pk', target: 'id', key: false }, { source: 'note', target: 'label', key: false },
    ] });
    const original = row.pair.mapping!;
    expect(original).toEqual(aliases);
    expect(transferKeyPlan({ ...row, sourceNames: ['pk', 'ref', 'note'] }, unique)).toEqual({ issue: 'missing' });
    expect(transferKeyPlan({ ...row, pair: { ...row.pair, mapping: [...original, { source: 'region', target: 'unused', key: false }] } },
      unique)).toEqual({ issue: 'conflict' });
  });

  it('自动配对改用其他目标键，仅带入同名字段且不猜测异名映射', () => {
    const { other } = review('sqlite');
    expect(transferKeyPlan({ ...other, targetNames: ['code', 'id', 'region', 'other'] }, unique)).toMatchObject({ mapping: [
      { source: 'region', target: 'region', key: true }, { source: 'code', target: 'code', key: true },
      { source: 'id', target: 'id', key: false },
    ] });
  });

  it('同列的两个具名索引只有能绑定索引名的窗口可分辨', () => {
    const keys = [primary, unique, { ...unique, name: '另一索引', columns: ['code', 'region'] }];
    expect(availableTransferKeys('mysql', keys)).toEqual(keys);
    expect(availableTransferKeys('sqlite', keys)).toEqual(keys);
    expect(availableTransferKeys('postgresql', keys)).toEqual([primary]);
  });

  it('未明确排除失败项、全未选、清单错位、索引或字段过期均不能打开草稿', () => {
    const { input, rows, row, other, skip } = review('mysql');
    expect(() => reviewedTransferDraft(input, rows, new Set(), 'merge')).toThrow(text.blocked);
    for (const excluded of [new Set<ComparePair>(input.pairs), new Set<ComparePair>([skip, { ...other.pair }])])
      expect(() => reviewedTransferDraft(input, rows, excluded, 'merge')).toThrow(text.stale);
    for (const invalid of [rows.slice(1), [...rows].reverse(), [{ ...row, chosen: { ...unique } }, rows[1], other],
      [{ ...row, sourceNames: [] }, rows[1], other]]) {
      expect(() => reviewedTransferDraft(input, invalid, new Set([skip]), 'merge')).toThrow(text.stale);
    }
  });

  it.each(['mysql', 'postgresql', 'sqlite'] as const)('%s 只为勾选的表保留逐表方式，保留原顺序、来源筛选和比较设置', family => {
    const { input, rows, skip } = review(family);
    const snapshot = structuredClone(input);
    const draft = reviewedTransferDraft(input, rows, new Set([skip]), 'merge');
    if (family === 'mysql') {
      expect(draft).toMatchObject({ family, configuration: { tables: ['src', 'extra'], content: 'merge',
        tableContents: [{ table: 'src', content: 'updateExisting' }, { table: 'extra', content: 'insertMissing' }],
        mappings: [{ table: 'src', matchKey: { name: unique.name, columns: unique.columns } }],
        sourceFilters: [{ table: 'src', filters: [{ column: 'note', value: '筛选' }] }] } });
    } else if (family === 'sqlite') {
      expect(draft).toMatchObject({ family, configuration: { copy: { mode: 'merge', tables: [
        { name: 'dest', mode: 'update-existing', matchKey: { name: unique.name, columns: unique.columns },
          sourceFilter: { filters: [{ column: 'note', value: { value: '筛选' } }] } },
        { name: 'extra_copy', mode: 'skip-existing' },
      ] } } });
    } else {
      expect(draft).toMatchObject({ family: 'postgresql-batch', configuration: { mode: 'merge', tables: [
        { target: '"public"."dest"', mode: 'update-existing', sourceFilter: { rules: [{ column: 'note', value: '筛选' }] },
          mapping: [{ target: 'region', key: true }, { target: 'code', key: true }, { target: 'id', key: false }, { target: 'label', key: false }] },
        { target: '"public"."extra_copy"', mode: 'skip-existing' },
      ] } });
    }
    expect(input).toEqual(snapshot);
  });

  it('手动选择与默认相同的方式仍须保留，跟随默认的表不产生覆盖', () => {
    const { input, row, rows, skip, other } = review('mysql');
    const selected = [row, rows[1], { ...other, mode: undefined }];
    expect(reviewedTransferDraft(input, selected, new Set([skip]), 'update-existing')).toMatchObject({
      configuration: { content: 'updateExisting', tableContents: [{ table: 'src', content: 'updateExisting' }] },
    });
  });

  it.each(['mysql', 'postgresql', 'sqlite'] as const)('%s 筛到单表时提升该表方式，不残留批量覆盖', family => {
    const { input, rows, skip, other } = review(family);
    const draft = reviewedTransferDraft(input, rows, new Set([skip, other.pair]), 'merge');
    if (family === 'mysql') {
      expect(draft).toMatchObject({ family, configuration: { content: 'updateExisting', tables: ['src'] } });
      expect(draft).not.toHaveProperty('configuration.tableContents');
    } else if (family === 'postgresql') {
      expect(draft).toMatchObject({ family, configuration: { mode: 'update-existing' } });
    } else {
      expect(draft).toMatchObject({ family, configuration: { copy: { mode: 'update-existing' } } });
      expect(draft).not.toHaveProperty('configuration.copy.tables.0.mode');
    }
  });
});
