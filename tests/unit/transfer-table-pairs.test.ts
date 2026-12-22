import { describe, expect, it } from 'vitest';
import { emptyTablePairRules, planTablePairs, tablePairDirectory } from '../../src/renderer/tablePairRules';
import { tablePairRulesZh as text } from '../../src/renderer/locales/tablePairRules.zh-CN';
import { transferPairScope } from '../../src/renderer/transferTablePairs';

const pair = (source: string, target: string) => ({ source, target });

describe('传输清单的批量配对范围', () => {
  it('SQLite 同文件不占用已选目标、来源表及外键转换读取的父表，表名只折叠 ASCII', () => {
    const names = ['in', 'out', 'PARENT', '甲', 'Ä', 'ä'];
    const scope = transferPairScope({ family: 'sqlite', sameScope: true, candidates: names,
      allTargets: names, reserved: [pair('IN', 'OUT')], sourceParents: ['parent'] });
    expect(scope.sources).toEqual(['PARENT', '甲', 'Ä', 'ä']);
    expect(scope.targets).toEqual(['甲', 'Ä', 'ä']);
    expect(scope.selectionError([pair('甲', 'PARENT')])).toBe(text.stalePair);
    expect(scope.selectionError([pair('Ä', 'ä')])).toBeUndefined();
  });

  it('同文件逐条可用的链式选择须按整批复核，顺序和筛选均不能改变禁写范围', () => {
    const names = ['a', 'b', 'c'];
    const common = { family: 'sqlite' as const, candidates: names, allTargets: names, reserved: [] };
    const { selectionError } = transferPairScope({ ...common, sameScope: true });
    const pairs = [pair('a', 'b'), pair('b', 'c')];
    expect(selectionError(pairs)).toBe(text.overlap('b'));
    expect(selectionError([...pairs].reverse())).toBe(text.overlap('b'));
    expect(selectionError([pairs[1]])).toBeUndefined();
    expect(transferPairScope({ ...common, sameScope: false }).selectionError(pairs)).toBeUndefined();
  });

  it('MySQL 和 MariaDB 在原名检索后仍按传输契约检查已有映射、同库自配和折叠重名', () => {
    const scope = transferPairScope({ family: 'mysql', sameScope: true, candidates: ['src', 'one', 'ONE', 'two'],
      allTargets: ['tgt', 'One', 'x', 'X'], reserved: [pair('SRC', 'TGT')] });
    expect(scope.sources).toEqual(['one', 'ONE', 'two']);
    expect(scope.targets).toEqual(['One', 'x', 'X']);
    expect(scope.selectionError([pair('one', 'One')])).toBe(text.sameTable('one'));
    expect(scope.selectionError([pair('one', 'x'), pair('ONE', 'X')])).toBe(text.repeated('ONE'));
    expect(scope.selectionError([pair('one', 'x'), pair('two', 'X')])).toBe(text.repeated('X'));
    expect(scope.selectionError([pair('one', 'X'), pair('two', 'One')])).toBeUndefined();
  });

  it('PostgreSQL 保留大小写与 schema，默认目标被占用时规则不能偷偷改配另一个 schema', () => {
    const a = '"public"."t"', b = '"public"."T"', c = '"backup"."t"';
    const allTargets = [a, b, c], candidates = [a, b];
    const scope = transferPairScope({ family: 'postgresql', sameScope: false, candidates, allTargets,
      reserved: [pair('"public"."other"', a)] });
    expect(scope.targets).toEqual([b, c]);
    const left = tablePairDirectory(scope.sources, true).entries;
    const right = tablePairDirectory(allTargets, true, scope.targets).entries;
    expect(planTablePairs(left, right, false, emptyTablePairRules)).toEqual([
      { ...pair(a, a), issue: 'unavailableTarget' }, pair(b, b),
    ]);
    expect(planTablePairs(left, right, false, { ...emptyTablePairRules, targetSchema: 'backup' })[0]).toEqual(pair(a, c));
    expect(scope.selectionError([pair(a, c), pair(b, b)])).toBeUndefined();
  });
});
