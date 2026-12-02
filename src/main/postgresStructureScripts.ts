import { postgresDdlLiteral } from '../shared/postgresCreateTable';
import { postgresTableTransferLimits } from '../shared/postgresTableTransfer';

interface StructureScriptPreview {
  token: string;
  revision: number;
  sourceConnectionId: string;
  targetConnectionId: string;
  database: string;
  statements: readonly string[];
  expires: number;
}

/** 缓存引擎已返回的 SQL，同一文档的新操作使旧预览和迟到的响应一起失效。 */
export class PostgresStructureScripts {
  private readonly documents = new WeakMap<object, { preview?: StructureScriptPreview }>();

  begin(document: object, revision: number, sourceConnectionId: string, target: { connectionId: string; database: string }) {
    const slot: { preview?: StructureScriptPreview } = {};
    this.documents.set(document, slot);
    return (token: string, statements: readonly string[]) => {
      if (this.documents.get(document) !== slot) return;
      slot.preview = { token, revision, sourceConnectionId, targetConnectionId: target.connectionId,
        database: target.database, statements: [...statements], expires: Date.now() + postgresTableTransferLimits.lifetimeMs };
    };
  }

  read(document: object, token: string, revision: number): StructureScriptPreview {
    const preview = this.documents.get(document)?.preview;
    if (!preview || preview.token !== token || preview.revision !== revision || preview.expires <= Date.now())
      throw Error('结构同步预览已过期或变更，请重新预览');
    return preview;
  }
}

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
