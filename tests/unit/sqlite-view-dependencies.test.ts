import { describe, expect, it } from 'vitest';
import { remapSqliteViewQuery, sqliteViewReferences } from '../../src/shared/viewReferences';

const main = (...tables: string[]) => tables.map(table => ({ database: 'main', table }));

describe('SQLite 已保存视图的直接引用', () => {
  it('按 SQLite 同级作用域处理前向 CTE、VALUES 与物化提示', () => {
    expect(sqliteViewReferences(`
      WITH a AS NOT MATERIALIZED (SELECT * FROM B),
           b AS MATERIALIZED (VALUES ((SELECT id FROM "源表"))),
           unused AS (SELECT id FROM main.[a])
      SELECT * FROM a
    `)).toEqual(main('源表', 'a'));
  });

  it('保留嵌套查询与 SQLite 引号规则，不从字符串或注释推断表名', () => {
    expect(sqliteViewReferences(`
      SELECT (SELECT x FROM '单引号表'), '-- FROM unknown'
      FROM [主.表] AS p INDEXED BY [索引]
      FULL OUTER JOIN (SELECT x FROM \`其他表\` NOT INDEXED) AS q ON p.x = q.x
      --FROM hidden
    `)).toEqual(main('单引号表', '主.表', '其他表'));
  });

  it('拒绝关系边界未知的表值函数、参数和批处理', () => {
    expect(() => sqliteViewReferences("SELECT * FROM json_each('[]')")).toThrow('视图表函数');
    expect(() => sqliteViewReferences('SELECT :arg FROM t')).toThrow();
    expect(() => sqliteViewReferences('SELECT 1; SELECT * FROM t')).toThrow();
  });
});

describe('SQLite 批量传输视图关系改写', () => {
  it('保留 CTE、限定列、显式别名和查询中的文字', () => {
    const query = `WITH shadow AS (VALUES(0))
      SELECT [源表].id, p.id, 'FROM 源表' FROM [源表] JOIN parent AS p ON p.id=[源表].id
      WHERE EXISTS (SELECT 1 FROM shadow)`;
    const names: Record<string, string> = { 源表: '新"表', parent: '新父表', shadow: '不可替换' };
    const rewritten = remapSqliteViewQuery(query, ({ table }) => names[table] ?? table);
    expect(rewritten).toBe(`WITH shadow AS (VALUES(0))
      SELECT [源表].id, p.id, 'FROM 源表' FROM "新""表" AS "源表" JOIN "新父表" AS p ON p.id=[源表].id
      WHERE EXISTS (SELECT 1 FROM shadow)`);
    expect(sqliteViewReferences(rewritten)).toEqual(main('新"表', '新父表'));
  });

  it('拦截被 CTE 遮蔽的目标新名', () => {
    expect(() => remapSqliteViewQuery('WITH trapped AS (VALUES(0)) SELECT * FROM origin', () => 'TRAPPED')).toThrow('公共表表达式同名');
  });
});
