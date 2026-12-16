import { postgresDdlLiteral } from './postgresCreateTable';

/** 保留预览顺序及 DDL 会话参数，先核对目标库名，再执行任何预览语句。 */
export function postgresStructureScript(database: string, statements: readonly string[]): string {
  const guard = postgresDdlLiteral([
    'BEGIN',
    `  IF pg_catalog.current_database()::text COLLATE pg_catalog."C" IS DISTINCT FROM ${postgresDdlLiteral(database)} THEN`,
    "    RAISE EXCEPTION '目标数据库与结构同步预览不一致';",
    '  END IF;',
    'END;',
  ].join('\n'));
  return [
    '-- Tabrelio PostgreSQL 结构同步',
    '-- 请在新的目标数据库连接中执行，先核对目标实例和当前结构。',
    'BEGIN;',
    'SET LOCAL search_path = pg_catalog;',
    'SET LOCAL standard_conforming_strings = on;',
    'SET LOCAL quote_all_identifiers = off;',
    "SET LOCAL lock_timeout = '5s';",
    "SET LOCAL statement_timeout = '120s';",
    `DO LANGUAGE plpgsql ${guard};`,
    '',
    ...statements.map(sql => sql + ';\n'),
    'COMMIT;',
    '',
  ].join('\n');
}
