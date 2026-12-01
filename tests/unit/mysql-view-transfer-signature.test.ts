import { expect, it } from 'vitest';
import { tableDefinitionTokens } from '../../src/engine/tableColumnDefinition';
import { portableViewSignature } from '../../src/engine/mysqlTransferViewSignature';

const signature = (sql: string) => portableViewSignature(tableDefinitionTokens(sql, {
  dialect: 'mysql', mode: { ansiQuotes: false, noBackslashEscapes: false },
}));

it('匹配原生视图对完整谓词和单列 COLLATE 的不同括号写法', () => {
  expect(signature("select `p`.`id` as `id` from `p` where ((`p`.`name` collate utf8mb4_bin) <> '')"))
    .toBe(signature("SELECT `p`.`id` AS `id` FROM `p` WHERE `p`.`name` COLLATE utf8mb4_bin <> ''"));
  expect(signature('select `p`.`id` AS `id` from (`p` join `q` on((`p`.`id` = `q`.`id`)))'))
    .toBe(signature('select `p`.`id` AS `id` from (`p` join `q` on(`p`.`id` = `q`.`id`))'));
});

it('保留运算优先级、子查询和列表的括号', () => {
  for (const [left, right] of [
    ['SELECT `id` FROM `p` WHERE (`a` OR `b`) AND `c`', 'SELECT `id` FROM `p` WHERE `a` OR `b` AND `c`'],
    ['SELECT (`a` + `b`) * `c` AS `total` FROM `p`', 'SELECT `a` + `b` * `c` AS `total` FROM `p`'],
    ['SELECT `id` FROM `p` WHERE (`a`,`b`) IN (SELECT `a`,`b` FROM `q`)', 'SELECT `id` FROM `p` WHERE (`b`,`a`) IN (SELECT `a`,`b` FROM `q`)'],
    ['SELECT (SELECT 1) AS `id`', 'SELECT 1 AS `id`'],
  ]) expect(signature(left)).not.toBe(signature(right));
});
