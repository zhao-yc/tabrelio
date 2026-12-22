import { describe, expect, it } from 'vitest';
import { transferBatchFiltersZh as text, transferBatchRangesZh as range } from '../../src/renderer/locales/transferBatchFilters.zh-CN';
import { cloneSourceFilter, mysqlSourceFiltersFit, planSourceFilter, planTargetRange, type FilterTable,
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

describe('批量设置目标替换范围', () => {
  const target: FilterTable = { ...row, policy: '替换', replacing: true, scope: 'required' };
  const fields = ['buyer', 'amount', 'owner'];
  const mapping = [{ source: 'owner', target: 'buyer' }, { source: 'count', target: 'amount' }];
  const matched = { ...target, origin: remote, mapping };

  it.each(['mysql', 'postgresql'] as const)('%s 按来源配对转为独立目标条件，停用条件也不能偷换为同名字段', family => {
    const plan = planTargetRange(family, matched, fields, 'source', local);
    expect(plan).toEqual({ next: { mode: 'any', filters: [
      { ...remote.filters[0], column: 'buyer' }, { ...remote.filters[1], column: 'amount' },
    ] } });
    if (!('next' in plan) || !plan.next) throw Error('缺少目标条件');
    expect(plan.next.filters[0].values).not.toBe(remote.filters[0].values);
    expect(planTargetRange(family, matched, ['buyer'], 'source', remote)).toEqual({ issue: range.unmapped('count') });
    expect(planTargetRange(family, { ...matched, editing: true }, fields, 'source', remote)).toEqual({ issue: range.editing });
    expect(planTargetRange(family, { ...matched, current: plan.next, scope: 'filtered' }, fields, 'source', remote))
      .toEqual({ issue: text.same });
  });

  it('缺少来源条件或条件全部停用时，不能把转换解释为整表替换', () => {
    const paused: NetworkSourceFilter = { mode: 'all', filters: [remote.filters[1]] };
    for (const origin of [undefined, paused]) {
      expect(planTargetRange('mysql', { ...target, origin }, fields, 'source', remote)).toEqual({ issue: range.noOrigin });
    }
    expect(planTargetRange('postgresql', target, fields, 'replace', paused)).toEqual({ issue: text.enable });
    expect(planTargetRange('mysql', { ...target, current: paused }, fields, 'fill', remote)).toEqual({ issue: text.existing });
  });

  it('显式跳过、一列多用和未配对需逐列改选，禁止把两个来源条件合并到同一目标列', () => {
    for (const list of [[{ source: 'owner', target: null }, mapping[1]], [mapping[1]], [...mapping, { source: 'owner', target: 'owner' }]]) {
      const test = (name?: string) => planTargetRange('mysql', { ...matched, mapping: list }, fields, 'source', remote,
        name ? new Map([['owner', name]]) : undefined);
      expect(test()).toEqual({ issue: range.unmapped('owner') });
      expect(test('amount')).toEqual({ issue: text.collapsed });
      expect(test('buyer')).toHaveProperty('next.mode', 'any');
    }
  });

  it('SQLite 默认按真实目标列名配对，精确整数及混合值保留，外键转换禁止照抄值', () => {
    const input = { ...target, origin: local };
    const names = ['OWNER', 'Raw'];
    expect(planTargetRange('sqlite', input, names, 'source', remote)).toEqual({ next: { mode: 'or', filters: [
      { ...local.filters[0], column: 'OWNER' }, { ...local.filters[1], column: 'Raw' },
    ] } });
    expect(planTargetRange('sqlite', { ...input, converted: ['OWNER'] }, names, 'source', remote)).toEqual({ issue: range.converted });
    expect(planTargetRange('sqlite', input, names, 'source', remote, new Map([['owner', 'stale']]))).toEqual({ issue: text.missing('stale') });
  });

  it('只有明确选整表且目标可用时才移除条件，追加、新建、无目标与空目录均不能参与', () => {
    const clear = (item: FilterTable, names = fields) => planTargetRange('postgresql', item, names, 'whole', remote);
    expect(clear(row)).toEqual({ issue: range.notReplacing });
    expect(clear({ ...target, target: '' })).toEqual({ issue: range.noTarget });
    expect(clear(target, [])).toEqual({ issue: range.noFields });
    expect(clear({ ...target, scope: 'all' })).toEqual({ issue: range.whole });
    expect(clear(target)).toStrictEqual({ next: undefined });
    expect(clear({ ...target, scope: 'filtered', current: remote })).toStrictEqual({ next: undefined });
  });
});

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
