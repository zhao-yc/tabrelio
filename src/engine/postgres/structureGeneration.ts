import { postgresGenerationMinimum } from '../../shared/postgresCreateTable';
import { assertPostgresCheckExpression, postgresIdentifier } from '../../shared/postgresSql';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';

type Column = PostgresStructureResult['columns'][number];
type FormulaColumn = Pick<Column, 'name' | 'type' | 'generationExpression'>;
type GenerationChange = { mode: 's' | 'v'; operation: 'add' | 'replace'; minVersion: number } |
  { mode: 's'; operation: 'detach'; minVersion: number };
const budget = () => ({ rows: 2001, bytes: 2 * 1024 * 1024 });

/** 只使用 PostgreSQL 原位变更，保留字段位置及原有索引和约束的身份关系。 */
export function postgresStructureGenerationChange(source: Column, target: Column | undefined): GenerationChange | undefined {
  if (source.identity || target?.identity) return;
  if (!target) {
    if (!source.generation || !source.generationExpression) return;
    return { mode: source.generation, operation: 'add',
      minVersion: postgresGenerationMinimum(source.generation === 's' ? 'stored' : 'virtual') };
  }
  if (!target.generation || source.type !== target.type || source.collation !== target.collation) return;
  if (!source.generation && target.generation === 's') return { mode: 's', operation: 'detach', minVersion: 130000 };
  if (source.generation && source.generationExpression && source.generation === target.generation)
    return { mode: source.generation, operation: 'replace', minVersion: source.generation === 's' ? 170000 : 180000 };
}

/** 生成表达式依赖由原生目录解析，不能把 SQL 文本里的同名字符串当作字段引用。 */
export async function readPostgresGenerationInputs(connection: PostgresConnection, oid: string) {
  const result = await connection.query(`
    SELECT a.attname, COALESCE((
      SELECT pg_catalog.jsonb_agg(input.attname ORDER BY input.attnum)
      FROM pg_catalog.pg_attribute input
      WHERE input.attrelid=a.attrelid AND input.attnum>0 AND NOT input.attisdropped AND input.attnum<>a.attnum
        AND EXISTS (SELECT FROM pg_catalog.pg_depend dep
          WHERE dep.classid='pg_catalog.pg_attrdef'::regclass AND dep.objid=d.oid
            AND dep.refclassid='pg_catalog.pg_class'::regclass AND dep.refobjid=a.attrelid AND dep.refobjsubid=input.attnum)
    ), '[]'::jsonb)::text
    FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated<>''
  `, [oid], budget());
  if (result.truncated) throw Error('生成列依赖目录超过预算');
  const inputs = new Map<string, string[]>();
  for (const row of result.rows) {
    if (typeof row.c0 !== 'string' || typeof row.c1 !== 'string') throw Error('生成列依赖目录不完整');
    const names: unknown = JSON.parse(row.c1);
    if (!Array.isArray(names) || names.some(name => typeof name !== 'string')) throw Error('生成列依赖目录不完整');
    inputs.set(row.c0, names);
  }
  return inputs;
}

export function postgresGenerationFormula(column: FormulaColumn) {
  const expression = column.generationExpression;
  if (expression === null) throw Error('无法读取生成表达式 ' + column.name);
  assertPostgresCheckExpression(expression, '生成列');
  return expression;
}

/** 在同一目标事务核对整个列的计算值。强制行级安全不能令检查静默漏过目标记录。 */
export async function verifyPostgresGenerationValues(connection: PostgresConnection, table: string, columns: readonly FormulaColumn[], partitioned = false) {
  if (!columns.length) return;
  await connection.query('SET LOCAL row_security = off', undefined, budget());
  const canonical = (expression: string) => `(${expression})::pg_catalog.text COLLATE pg_catalog."C"`;
  const mismatches = columns.map(column => {
    const actual = canonical(postgresIdentifier(column.name));
    const expected = canonical(`(\n${postgresGenerationFormula(column)}\n)::${column.type}`);
    return `${actual} IS DISTINCT FROM ${expected}`;
  });
  const result = await connection.query(`
    SELECT EXISTS (SELECT 1 FROM ${partitioned ? '' : 'ONLY '}${table} WHERE ${mismatches.map(sql => '(' + sql + ')').join(' OR ')})
  `, undefined, budget(), undefined, 'extended');
  if (result.truncated || result.rows[0]?.c0 !== 'f') throw Error('目标生成列的计算值与预览不同，事务未提交');
}
