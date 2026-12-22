import { describe, expect, it } from 'vitest';
import { emptyTablePairRules, planTablePairs, selectedTablePairs, tablePairDirectory,
  type TablePairRules } from '../../src/renderer/tablePairRules';

const plan = (a: string[], b: string[], rules: Partial<TablePairRules> = {}, postgres = false, sameScope = false,
  owners?: Map<string, string>) => planTablePairs(tablePairDirectory(a, postgres).entries, tablePairDirectory(b, postgres).entries,
  sameScope, { ...emptyTablePairRules, ...rules }, owners);

describe('已有表名配对预览', () => {
  it('只按字面值替换一次前后缀，保留大小写、空格、通配符和包含点号的真实表名', () => {
    const source = ' [a].%订单 O_ _old', target = '新.订单 O_ _bak';
    expect(plan([source, source, source.trim(), 'xx' + source], [target],
      { sourcePrefix: ' [a].%', sourceSuffix: '_old', targetPrefix: '新.', targetSuffix: '_bak' })).toEqual([{ source, target }]);
    expect(plan(['abc'], ['x'], { sourcePrefix: 'ab', sourceSuffix: 'bc', targetPrefix: 'x' })).toEqual([]);
    expect(plan(['a'], ['B'], { sourcePrefix: 'a', targetPrefix: 'B' })).toEqual([{ source: 'a', target: 'B' }]);
  });

  it('限定 PostgreSQL schema，按真实短名改前后缀，不拆分带引号、句点和换行的名称', () => {
    const source = '"甲.区"."x_行\n""号"', target = '"乙""区"."行\n""号_bak"';
    const left = [source, '"public"."x_行\n""号"'];
    const right = ['"另一库"."行\n""号_bak"', target];
    expect(tablePairDirectory(left, true).schemas).toEqual(['public', '甲.区']);
    expect(plan(left, right, { sourceSchema: '甲.区', targetSchema: '乙"区', sourcePrefix: 'x_', targetSuffix: '_bak' }, true))
      .toEqual([{ source, target }]);
    expect(plan(left, right, { sourcePrefix: 'x_', targetSuffix: '_bak' }, true).map(row => row.issue))
      .toEqual(['ambiguous', 'ambiguous']);
  });

  it('优先同 schema，短名回退时不自动领取有多个来源的目标，不能把旧名与完整名指向的同一张表互比', () => {
    const q = (schema: string) => '"' + schema + '"."a"';
    expect(plan([q('一')], [q('二'), q('一')], {}, true)).toEqual([{ source: q('一'), target: q('一') }]);
    expect(plan([q('一')], [q('二')], {}, true)).toEqual([{ source: q('一'), target: q('二') }]);
    expect(plan([q('一'), q('三')], [q('二')], {}, true).map(row => row.issue)).toEqual(['duplicate', 'duplicate']);
    expect(plan(['a'], [q('public')], {}, true, true)[0].issue).toBe('self');
    expect(plan([q('一')], [q('二'), q('一')], { targetSchema: '二' }, true, true)).toEqual([{ source: q('一'), target: q('二') }]);
    expect(plan([q('一')], [q('二')], { targetSchema: '三' }, true)[0].issue).toBe('missing');
  });

  it('只在明确开启时忽略英文大小写，不能模糊匹配 Unicode 或改写目录名称', () => {
    expect(plan(['a'], ['A'])[0].issue).toBe('missing');
    expect(plan(['Ä'], ['ä'], { ignoreCase: true })[0].issue).toBe('missing');
    expect(plan(['DEV_a_Z'], ['bak_A'], { sourcePrefix: 'dev_', sourceSuffix: '_z', targetPrefix: 'BAK_', ignoreCase: true }))
      .toEqual([{ source: 'DEV_a_Z', target: 'bak_A' }]);
    expect(plan(['a'], ['a', 'A'], { ignoreCase: true })[0].issue).toBe('ambiguous');
    expect(plan(['a', 'A', 'b'], ['A', 'b'], { ignoreCase: true }).map(row => row.issue)).toEqual(['duplicate', 'duplicate', undefined]);
  });

  it('同库允许按规则寻找备份表，SQLite 自动配对和已分配目标不能被其他表抢占', () => {
    const names = ['原表', '原表_备份'];
    expect(plan(names, names, {}, false, true).every(row => row.issue === 'self')).toBe(true);
    expect(plan(names, names, { targetSuffix: '_备份' }, false, true)[0]).toEqual({ source: '原表', target: '原表_备份' });
    const owners = new Map([['原表_备份', '原表_备份']]);
    expect(plan(names, names, { targetSuffix: '_备份' }, false, false, owners)[0].issue).toBe('occupied');
    expect(plan(names, names, {}, false, false, owners)[1].issue).toBeUndefined();
  });

  it('上万张表保留跨页选择的原目录顺序，超量、已失效或冲突时不会部分返回', () => {
    const names = Array.from({ length: 10_000 }, (_, i) => '表' + i);
    const rows = plan(names, names);
    const selected = new Set(['表9999', '表2']);
    expect(selectedTablePairs(rows, selected, 2)).toEqual([rows[2], rows.at(-1)]);
    expect(selectedTablePairs(rows, selected, 1)).toEqual([]);
    expect(selectedTablePairs(rows.slice(0, 50), selected, 2)).toEqual([]);
    expect(selectedTablePairs([rows[2], { ...rows[9999], target: '表2' }], selected, 2)).toEqual([]);
    expect(selectedTablePairs([rows[2], { ...rows[9999], issue: 'missing' }], selected, 2)).toEqual([]);
  });
});
