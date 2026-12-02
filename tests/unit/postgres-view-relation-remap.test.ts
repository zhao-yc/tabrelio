import { expect, it } from 'vitest';
import { postgresViewQueryShape, remapPostgresViewRelations } from '../../src/engine/postgres/viewRelationRemap';

const source = '"来源 区"."订单"', target = '"归档 区"."订单副本"';
const mapping = new Map([[source, target]]);

it('按原生字节位置改写 Unicode 关系和限定字段，保留同名文本及 ONLY 边界', async () => {
  const definition = `SELECT '来源 区.订单', ${source}.id FROM ONLY (${source})`;
  expect(await remapPostgresViewRelations(definition, mapping)).toBe(
    `SELECT '来源 区.订单', "订单".id FROM ONLY (${target}) AS "订单"`);
});

it('保留显式别名和同名 CTE，迁移 schema 时保持字段的完整限定名', async () => {
  const definition = `WITH "订单" AS (SELECT 1 AS id) SELECT p.id,c.id FROM ${source} AS p CROSS JOIN "订单" AS c`;
  expect(await remapPostgresViewRelations(definition, mapping)).toBe(
    `WITH "订单" AS (SELECT 1 AS id) SELECT p.id,c.id FROM ${target} AS p CROSS JOIN "订单" AS c`);
  const moved = '"归档 区"."订单"';
  expect(await remapPostgresViewRelations(`SELECT ${source}.id FROM ${source}`, new Map([[source, moved]])))
    .toBe(`SELECT ${moved}.id FROM ${moved}`);
});

it('拒绝可能改变相关查询中同名限定字段归属的改写', async () => {
  const definition = `SELECT (SELECT ${source}.id FROM "其他 区"."订单") FROM ${source}`;
  await expect(remapPostgresViewRelations(definition, mapping)).rejects.toThrow('限定名存在歧义');
  await expect(remapPostgresViewRelations('SELECT 1', mapping)).rejects.toThrow('部分异名依赖');
});

it('语法回读忽略布局和引号，保留常量及表达式', async () => {
  const definition = await postgresViewQueryShape("SELECT a.id + 7, '原值' FROM public.tab AS a");
  expect(await postgresViewQueryShape('SELECT "a"."id"+7,\'原值\'\nFROM "public"."tab" "a";')).toBe(definition);
  expect(await postgresViewQueryShape("SELECT a.id + 8, '原值' FROM public.tab AS a")).not.toBe(definition);
});
