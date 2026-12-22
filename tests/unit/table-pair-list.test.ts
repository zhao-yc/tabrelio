import { describe, expect, it } from 'vitest';
import { emptyPairList, pairListLimits, planTablePairList, type PairList } from '../../src/renderer/tablePairList';
import { emptyTablePairRules, selectedTablePairs, tablePairDirectory, type TablePairRules } from '../../src/renderer/tablePairRules';

function plan(input: string, sources: string[], targets: string[], options: Partial<PairList> = {},
  rules: Partial<TablePairRules> = {}, postgres = false, sameScope = false, owners?: Map<string, string>) {
  return planTablePairList({ ...emptyPairList, input, ...options }, tablePairDirectory(sources, postgres).entries,
    tablePairDirectory(targets, postgres).entries, { ...emptyTablePairRules, ...rules }, postgres, sameScope, owners);
}

describe('从清单批量配对已有表', () => {
  it('按粘贴顺序提取目录实际名称，跳过标题、空行，保留空格、通配符及表格引号转义', () => {
    const { rows } = plan('\uFEFF来源\t目标\r\n\r\n"B\t新"\t"第""二"\n A%  \t"第\n一"\r\n',
      [' A%  ', 'B\t新'], ['第\n一', '第"二'], { header: true });
    expect(rows).toEqual([{ record: 2, source: 'B\t新', target: '第"二' }, { record: 3, source: ' A%  ', target: '第\n一' }]);
    expect(selectedTablePairs(rows, new Set([' A%  ', 'B\t新']), 2)).toEqual([
      { source: 'B\t新', target: '第"二' }, { source: ' A%  ', target: '第\n一' },
    ]);
  });

  it('CSV 含逗号、换行和双引号时按完整单元格匹配，不解释表达式和点号', () => {
    const { rows } = plan('"a,b","x""y"\n=1+1,db.t\n"多\n行",尾', ['a,b', '=1+1', '多\n行'],
      ['x"y', 'db.t', '尾'], { format: 'csv' });
    expect(rows).toEqual([{ source: 'a,b', target: 'x"y', record: 1 }, { source: '=1+1', target: 'db.t', record: 2 },
      { source: '多\n行', target: '尾', record: 3 }]);
  });

  it('列数错误、缺失、空名称、覆盖自动配对、同库自配都不能加入，只提交合法记录', () => {
    const { rows } = plan('a\tb\nc\tb\nx\td\na\te\nb\tb\na\t\na\td\tf\nb\n\td\nc\td',
      ['a', 'b', 'c'], ['b', 'd'], {}, {}, false, true, new Map([['b', 'a']]));
    expect(rows.map(row => row.issue)).toEqual([undefined, 'occupied', 'missingSource', 'missing', 'self', 'invalidPair',
      'invalidPair', 'invalidPair', 'invalidPair', undefined]);
    expect(selectedTablePairs(rows, new Set(['a', 'c']), 2)).toEqual([{ source: 'a', target: 'b' }, { source: 'c', target: 'd' }]);
    expect(selectedTablePairs(rows, new Set(['a', 'x']), 2)).toEqual([]);
  });

  it('整份清单先查重，跨页、同表不同写法、不同大小写都不能重复加入', () => {
    const items = Array.from({ length: 12 }, (_, i) => 'table_' + i);
    const { rows } = plan([...items.map(item => item + '\t' + item), 'TABLE_0\ttable_11', 'table_1\ttable_1'].join('\n'),
      items, items, {}, { ignoreCase: true });
    expect(rows[0].issue).toBe('repeatedSource');
    expect(rows[1].issue).toBe('repeatedSource');
    expect(rows[11].issue).toBe('duplicate');
    expect(rows[12].issue).toBe('duplicate');
    expect(rows[13].issue).toBe('repeatedSource');
    expect(selectedTablePairs(rows, new Set([items[0]]), 1)).toEqual([]);
  });

  it('英文忽略大小写仅作用于名称，遇到重名不能自行选取，目录中的原始拼写保留', () => {
    const { rows } = plan('a\tA\nb\tB\nc\tC\nÄ\tä', ['a', 'A', 'b', 'C', 'ä'], ['a', 'B', 'b', 'c', 'ä'],
      {}, { ignoreCase: true });
    expect(rows.map(row => row.issue)).toEqual(['ambiguousSource', 'ambiguous', undefined, 'missingSource']);
    expect(rows[2]).toEqual({ source: 'C', target: 'c', record: 3 });
  });

  it('PostgreSQL 两列短名必须唯一，限定两端 schema 后可精确解析，显式目标不能越过范围', () => {
    const a = ['"public"."x"', '"Sales"."x"'], b = ['"public"."y"', '"新库"."y"'];
    const pg = (value: string, rules: Partial<TablePairRules> = {}) => plan(value, a, b, {}, rules, true).rows[0];
    expect(pg('x\ty').issue).toBe('ambiguousSource');
    expect(pg('Sales.x\ty').issue).toBe('ambiguous');
    expect(pg('x\ty', { sourceSchema: 'Sales', targetSchema: '新库' })).toEqual({ record: 1, source: a[1], target: b[1] });
    expect(pg('sales.X\t新库.Y', { ignoreCase: true }).issue).toBe('missingSource');
    expect(pg('Sales.X\t新库.Y', { ignoreCase: true })).toEqual({ record: 1, source: a[1], target: b[1] });
    expect(pg('Sales.x\t新库.y', { targetSchema: 'public' }).issue).toBe('missing');
  });

  it('已配对或筛掉的表仍参与歧义检查，单列同范围目标不可用时不改配其他 schema', () => {
    const names = ['"public"."a"', '"other"."a"', '"public"."b"', '"other"."B"'];
    const left = tablePairDirectory(names, true, names.slice(1)).entries;
    const right = tablePairDirectory(names, true, [names[0], names[2]]).entries;
    const check = (input: string, sameName = false) => planTablePairList({ ...emptyPairList, input, sameName },
      left, right, { ...emptyTablePairRules, ignoreCase: true }, true, false).rows;
    const rows = check('a\tpublic.a\npublic.a\tpublic.b\nother.a\tb\nother.a\tother.b\nother.a\tpublic.b');
    expect(rows.map(row => row.issue)).toEqual(['ambiguousSource', 'unavailableSource', 'ambiguous', 'unavailableTarget', undefined]);
    expect(selectedTablePairs(rows, new Set([names[1]]), 1)).toEqual([{ source: names[1], target: names[2] }]);
    expect(check('other.a', true)[0].issue).toBe('unavailableTarget');
  });

  it('原样双引号保留 PostgreSQL 特殊标识符，拒绝将未知限定名回退为短名及同库别名自配', () => {
    const source = '"一.区"."含""引号"', target = '"二"."a.b"';
    const { rows } = plan(source + '\t' + target + '\npublic.a\tpublic.a\nbad.b\tpublic.a',
      [source, 'a', '"public"."bad.b"'], [target, '"public"."a"'], { format: 'literal' }, {}, true, true);
    expect(rows[0]).toEqual({ source, target, record: 1 });
    expect(rows[1].issue).toBe('self');
    expect(rows[2].issue).toBe('missingSource');
  });

  it('单列模式严格拒绝多余单元格，先在同 schema 内匹配，按目标范围允许跨 schema 同名表', () => {
    const left = ['"a"."t"'], right = ['"a"."t"', '"b"."t"'];
    const single = { sameName: true };
    expect(plan('a.t\nt\tt', left, right, single, {}, true).rows).toEqual([
      { source: left[0], target: right[0], record: 1 }, { source: 't', target: 't', issue: 'invalidSingle', record: 2 },
    ]);
    expect(plan('t', left, right, single, { targetSchema: 'b' }, true, true).rows[0].target).toBe(right[1]);
  });

  it('引号错误、无效文本或超出预算时整批拒绝，不把前几行静默当成完整清单', () => {
    for (const [value, error] of [['"abc', 'badQuotes'], ['"x"y', 'badQuotes'], ['\0', 'badText'], ['\uD800', 'badText'],
      ['x'.repeat(pairListLimits.characters), 'tooLarge'], ['a\tb\n'.repeat(pairListLimits.records), 'tooMany']]) {
      expect(plan('a\tb\n' + value, ['a'], ['b'])).toEqual({ rows: [], error });
    }
    const names = Array.from({ length: pairListLimits.records }, (_, i) => 't' + i);
    const { rows } = plan('名称\n' + names.join('\n'), names, names, { sameName: true, header: true });
    expect(rows).toHaveLength(names.length);
    expect(selectedTablePairs(rows, new Set(names.slice(-33)), 32)).toEqual([]);
    expect(selectedTablePairs(rows, new Set(names.slice(-32)), 32)).toHaveLength(32);
  });
});
