import { describe, expect, it, vi } from 'vitest';
import { compareKeyPlan, unmatchedNames } from '../../src/renderer/dataCompareKeyPlan';
import { readCompareIndexKeys, readDataCompareDirectory } from '../../src/renderer/dataCompareFields';
import { mappedKeyNames, reverseDataCompareMapping } from '../../src/shared/dataCompareMapping';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../src/renderer/lib', () => ({ invoke, uid: () => '本次只读任务' }));

const key = (...columns: string[]) => ({ name: 'idx', primary: false, columns });
const pair = (source: string, target: string, key = false) => ({ source, target, key });
const endpoint = { connectionId: 'source', database: 'main', table: 'a.b' };

describe('按已读索引选择匹配键', () => {
  it('只指定目标键时优先沿用异名配对，按索引顺序补齐同名字段，保留原非键顺序', () => {
    const old = [pair('旧', '旧', true), pair('用户', '编号'), pair('额', '金额')];
    const plan = compareKeyPlan(['旧', '用户', '门店', '额', '备注', 'LEFT'], ['金额', '编号', '旧', '门店', '备注', 'left'],
      old, undefined, key('门店', '编号'), true);
    expect(plan).toEqual({ mapping: [pair('门店', '门店', true), pair('用户', '编号', true),
      pair('旧', '旧'), pair('额', '金额'), pair('备注', '备注')], ordered: false });
    expect(old).toEqual([pair('旧', '旧', true), pair('用户', '编号'), pair('额', '金额')]);
    if ('mapping' in plan) expect(mappedKeyNames(reverseDataCompareMapping(plan.mapping), 'target')).toEqual(['门店', '用户']);
  });

  it('只指定来源键不扩大原核对范围，列名按原字符匹配', () => {
    expect(compareKeyPlan(['a.b', '__proto__', 'v'], ['v', 'B', 'a.b'], [pair('__proto__', 'B')], key('__proto__', 'a.b'), undefined, false))
      .toEqual({ mapping: [pair('__proto__', 'B', true), pair('a.b', 'a.b', true)], ordered: false });
    expect(unmatchedNames(['a', 'A', 'B', 'c', 'd'], ['a', 'A', 'b', 'c', 'd'], [pair('A', 'c')])).toEqual(['a', 'd']);
    expect(compareKeyPlan(['A'], ['a'], [], key('A'), undefined, true)).toEqual({ issue: 'missing' });
  });

  it('两侧都选时先满足显式映射和精确同名，其余异名列按各自索引顺序建议', () => {
    const left = ['x', '店', 'y', '会员'], right = ['顾客', 'b', '店', 'a'];
    expect(compareKeyPlan(left, right, [pair('会员', '顾客')], key(...left), key(...right), false)).toEqual({
      mapping: [pair('会员', '顾客', true), pair('x', 'b', true), pair('店', '店', true), pair('y', 'a', true)], ordered: true,
    });
    expect(compareKeyPlan(['a', 'b'], ['b', 'a'], [], key('a', 'b'), key('b', 'a'), true))
      .toEqual({ mapping: [pair('b', 'b', true), pair('a', 'a', true)], ordered: false });
  });

  it('双向冲突、字段失效、键列数不一致及缺少选择时不提供可应用结果', () => {
    const fields = ['a', 'b', 'c'], previous = [pair('a', 'b')];
    for (const keys of [[key('a'), key('c')], [key('c'), key('b')], [key('b'), undefined], [undefined, key('a')]] as const)
      expect(compareKeyPlan(fields, fields, previous, keys[0], keys[1], false)).toEqual({ issue: 'conflict' });
    expect(compareKeyPlan(fields, fields, previous, key('a'), key('b', 'c'), true)).toEqual({ issue: 'length' });
    expect(compareKeyPlan(fields, fields, [pair('d', 'b')], key('c'), undefined, true)).toEqual({ issue: 'stale' });
    expect(compareKeyPlan(fields, fields, [], undefined, undefined, true)).toEqual({ issue: 'choose' });
  });

  it('宽表不截断键或普通列，用户可取消补齐以便分批核对', () => {
    const fields = Array.from({ length: 65 }, (_, index) => 'c' + index);
    const selected = key('c64', 'c0');
    expect(compareKeyPlan(fields, fields, [], undefined, selected, true)).toEqual({ issue: 'limit', count: 65 });
    expect(compareKeyPlan(fields, fields, [], undefined, selected, false)).toMatchObject({ mapping: [
      pair('c64', 'c64', true), pair('c0', 'c0', true),
    ] });
    expect(compareKeyPlan(fields, fields, [], key(...fields), undefined, false)).toEqual({ issue: 'limit', count: 65 });
  });
});

describe('匹配键目录只使用真实字段', () => {
  it('SQLite 复合主键序号、辅助列过滤、唯一约束和不可用索引，目录使用后逐项释放', async () => {
    const part = (seqno: number, name: string | null, cid: number, key = true) => ({ seqno, name, cid, key });
    const a = part(0, 'a', 0), b = part(1, 'b', 1);
    const index = { name: 'unq', unique: true, origin: 'u', keys: [b, a, part(2, null, -1, false)] };
    invoke.mockReset().mockResolvedValueOnce({ catalogueId: 'fields', columns: [
      { name: 'a', primaryKey: 2 }, { name: 'b', primaryKey: 1 }, { name: '隐藏', hidden: 1, primaryKey: 0 },
    ] }).mockResolvedValueOnce(undefined).mockResolvedValueOnce({ catalogueId: 'indexes', indexes: [
      index, { ...index, origin: 'pk' }, { ...index, partial: true }, { ...index, unique: false },
      { ...index, keys: [a, part(1, null, -2)] }, { ...index, keys: [a, part(1, 'a', 0)] },
      { ...index, keys: [a, part(1, '过期', 2)] }, { ...index, keys: [b] },
    ] }).mockResolvedValueOnce(undefined);
    const dir = await readDataCompareDirectory('sqlite', endpoint);
    expect(dir.names).toEqual(['a', 'b']);
    await expect(readCompareIndexKeys('sqlite', endpoint, dir)).resolves.toEqual([
      { name: '', primary: true, columns: ['b', 'a'] }, { name: 'unq', primary: false, columns: ['a', 'b'] },
    ]);
    expect(invoke.mock.calls[1]).toEqual(['sqlite.columns.release', { catalogueId: 'fields' }]);
    expect(invoke.mock.calls[3]).toEqual(['sqlite.indexes.release', { catalogueId: 'indexes' }]);
  });

  it('网络库只取引擎核对过的完整索引，按原端点查找并区分主键', async () => {
    const dir = { names: ['id', 'name'] };
    const valid = [{ name: 'name_unique', columns: ['name'] }, { name: 'pg_pk', columns: ['id'] }];
    invoke.mockReset().mockResolvedValueOnce({ indexes: [{ name: 'pg_pk', primary: true }], compareKeys: valid })
      .mockResolvedValueOnce({ indexes: valid, transferMatchKeys: [{ name: 'PRIMARY', columns: ['id'] }, key('name', 'dropped')] });
    expect(await readCompareIndexKeys('postgresql', endpoint, dir)).toEqual([
      { ...valid[1], primary: true }, { ...valid[0], primary: false },
    ]);
    expect(await readCompareIndexKeys('mysql', endpoint, dir)).toEqual([{ name: 'PRIMARY', columns: ['id'], primary: true }]);
    expect(invoke.mock.calls).toEqual([['postgres.structure.read', { ...endpoint, includeCompareKeys: true }],
      ['mysql.dataTransfer.fields', { ...endpoint, taskId: '本次只读任务' }]]);
  });
});
