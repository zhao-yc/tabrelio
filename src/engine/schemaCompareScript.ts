import type { SchemaComparisonSnapshot } from './schemaCompare';
import { identifier, stringLiteral } from './sql';

type MysqlScriptTarget = Pick<SchemaComparisonSnapshot, 'normalizedMode'> & {
  target: Pick<SchemaComparisonSnapshot['target'], 'database'>;
  context: Pick<SchemaComparisonSnapshot['context'], 'dialect'>;
};

/** 用目标方言的解析模式回放原计划，保留约束检查及自增列已有的零值。 */
export function mysqlStructureScript(target: MysqlScriptTarget, statements: readonly string[], requireStrictMode: boolean): string {
  if (!/^[A-Z0-9_,]*$/i.test(target.normalizedMode)) throw Error('目标 SQL 模式无效，请重新比较');
  const mode = [...new Set([...target.normalizedMode.split(',').filter(Boolean), 'STRICT_ALL_TABLES', 'NO_AUTO_VALUE_ON_ZERO'])].join(',');
  return [
    '-- Tabrelio MySQL / MariaDB 结构同步',
    '-- 请新开目标实例连接，核对目标库的当前结构和数据，遇错停止执行。',
    '-- DDL 会隐式提交，发生错误前已成功的 ALTER 可能保留。',
    'SET NAMES utf8mb4 COLLATE utf8mb4_bin;',
    'USE ' + identifier(target.target.database) + ';',
    'SET SESSION sql_mode = ' + stringLiteral(mode, true) + ';',
    'SET SESSION foreign_key_checks = 1, unique_checks = 1;',
    ...(target.context.dialect === 'mariadb' ? ['SET SESSION check_constraint_checks = ON;'] : []),
    'SET SESSION lock_wait_timeout = 10;',
    // ON 时恰好一行。用 SELECT 抛出标量子查询行数错误，避免 MariaDB 的 DO 将错误降为警告。
    ...(requireStrictMode ? [
      '-- 以下检查要求当前会话已开启 InnoDB 严格模式。',
      'SELECT (SELECT 1 FROM (SELECT 1 AS n UNION ALL SELECT 2) AS tabrelio_require_innodb_strict_mode',
      '  WHERE @@SESSION.innodb_strict_mode = 0 OR n = 1) AS innodb_strict_mode_checked;',
    ] : []),
    '',
    ...statements.map(sql => sql + '\n'),
  ].join('\n');
}
