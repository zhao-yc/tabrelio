import { describe, expect, it } from 'vitest';
import { transferBatchFiltersZh as text } from '../../src/renderer/locales/transferBatchFilters.zh-CN';
import { cloneSourceFilter, mysqlSourceFiltersFit, planSourceFilter, type FilterTable,
  type NetworkSourceFilter } from '../../src/renderer/transferBatchFilters';
import type { SqliteTransferFilterDraft } from '../../src/renderer/components/SqliteTransferFilter';

const row: FilterTable = { source: 'sales', target: 'archive', policy: '追加', replacing: false };
const local: SqliteTransferFilterDraft = { mode: 'or', filters: [
  { id: 'id1', column: 'owner', operator: 'in', kind: 'integer', value: '9007199254740993', values: ['9007199254740993', '0'] },
  { id: 'id2', column: 'raw', operator: 'oneOf', kind: 'text', value: '', enabled: false,
    selectedValues: [{ kind: 'null' }, { kind: 'blob', value: '00ff' }] },
] };
const remote: NetworkSourceFilter = { mode: 'any', filters: [
  { column: 'owner', operator: 'IN', values: ['北', '南'] },
  { column: 'count', operator: 'BETWEEN', values: ['0', '100'], enabled: false },
] };

describe('批量设置多表传输的来源条件', () => {
  it('SQLite 保留列表中精确整数、NULL、二进制和停用状态，每份草稿分配独立行号', () => {
    let i = 0;
    const copy = cloneSourceFilter(local, () => 'copy' + i++);
    expect(copy.filters.map(item => item.id)).toEqual(['copy0', 'copy1']);
    expect(planSourceFilter('sqlite', row, ['owner', 'raw'], 'fill', copy)).toEqual({ next: copy });
    expect(planSourceFilter('sqlite', { ...row, current: local }, ['owner', 'raw'], 'replace', copy)).toEqual({ issue: text.same });
    copy.filters[0].values![0] = '42';
    copy.filters[1].selectedValues!.pop();
    expect(local.filters[0].values).toEqual(['9007199254740993', '0']);
    expect(local.filters[1].selectedValues).toHaveLength(2);
  });

  it('SQLite 拒绝越界整数和不完整区间，不能忽略停用条件引用的缺列', () => {
    const plan = (draft: SqliteTransferFilterDraft) => planSourceFilter('sqlite', row, ['owner'], 'fill', draft);
    expect(plan(local)).toEqual({ issue: text.missing('raw') });
    expect(plan({ mode: 'and', filters: [{ ...local.filters[0], values: ['9223372036854775808'] }] })).toEqual({ issue: text.invalid });
    expect(plan({ mode: 'and', filters: [{ ...local.filters[0], operator: 'between' }] })).toEqual({ issue: text.invalid });
  });

  it.each(['mysql', 'postgresql'] as const)('%s 对每张表单独改配异名字段，禁止隐式合列或漏掉缺列', family => {
    const plan = (aliases?: Map<string, string>) => planSourceFilter(family, row, ['Owner', 'count'], 'fill', remote, aliases);
    expect(plan()).toEqual({ issue: text.missing('owner') });
    expect(plan(new Map([['owner', 'count']]))).toEqual({ issue: text.collapsed });
    expect(plan(new Map([['owner', 'Owner']]))).toEqual({ next: { mode: 'any', filters: [
      { ...remote.filters[0], column: 'Owner' }, remote.filters[1],
    ] } });
    expect(remote.filters[0].column).toBe('owner');
    expect(planSourceFilter(family, row, ['owner', 'count'], 'replace', { mode: 'all', filters: [
      { ...remote.filters[0], operator: 'BETWEEN', values: ['1'] },
    ] })).toEqual({ issue: text.invalid });
  });

  it('只填空白保护已有停用条件，清除须显式指定，不能把停用全部条件解释为传输整表', () => {
    const paused: NetworkSourceFilter = { mode: 'all', filters: [remote.filters[1]] };
    const used = { ...row, current: paused, replacing: true };
    const fields = ['owner', 'count'];
    expect(planSourceFilter('mysql', used, fields, 'fill', remote)).toEqual({ issue: text.existing });
    expect(planSourceFilter('mysql', used, fields, 'replace', remote)).toEqual({ next: remote });
    expect(planSourceFilter('mysql', used, fields, 'replace', paused)).toEqual({ issue: text.enable });
    expect(planSourceFilter('mysql', used, fields, 'clear', paused)).toEqual({ next: undefined });
    expect(planSourceFilter('mysql', row, fields, 'clear', remote)).toEqual({ issue: text.empty });
    expect(planSourceFilter('mysql', used, [], 'clear', remote)).toEqual({ issue: text.noFields });
  });

  it('MySQL 总字节数包含未选表的原值，替换或清除不重复计算旧条件', () => {
    const current: NetworkSourceFilter = { mode: 'all', filters: [{ column: 'tag', operator: '=', value: '南'.repeat(3000) }] };
    const rows = Array.from({ length: 32 }, (_, i) => ({ ...row, source: 's' + i, current: i < 28 ? current : undefined }));
    expect(mysqlSourceFiltersFit(rows, new Map([['s0', current]]))).toBe(true);
    expect(mysqlSourceFiltersFit(rows, new Map([['s28', current], ['s29', current]]))).toBe(false);
    expect(mysqlSourceFiltersFit(rows, new Map([['s28', current], ['s29', current], ['s0', undefined], ['s1', undefined]]))).toBe(true);
  });
});
