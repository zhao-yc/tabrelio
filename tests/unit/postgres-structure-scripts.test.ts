import { randomUUID } from 'node:crypto';
import { parse } from 'libpg-query';
import { describe, expect, it, vi } from 'vitest';
import { PostgresStructureScripts } from '../../src/main/postgresStructureScripts';
import { postgresStructureScript } from '../../src/shared/postgresStructureScript';
import { postgresDdlLiteral } from '../../src/shared/postgresCreateTable';
import { postgresTableTransferLimits } from '../../src/shared/postgresTableTransfer';
import { validateCommand } from '../../src/shared/validation';

describe('PostgreSQL 结构同步 SQL 另存', () => {
  it('只接受预览令牌', () => {
    const token = randomUUID();
    expect(validateCommand('postgres.structureCompare.exportSql', { token })).toEqual({ token });
    expect(() => validateCommand('postgres.structureCompare.exportSql', { token, sql: 'SELECT 1' })).toThrow();
    expect(() => validateCommand('postgres.structureCompare.exportSql', { token, path: 'script.sql' })).toThrow();
  });

  it('只读取当前文档与连接修订的预览，旧请求迟到后无法恢复令牌', () => {
    const cache = new PostgresStructureScripts(), document = {};
    const target = { connectionId: 'target', database: '仓库' };
    const late = cache.begin(document, 4, 'source', target);
    const latest = cache.begin(document, 4, 'source', target);
    const token = randomUUID(), oldToken = randomUUID(), sql = ['ALTER TABLE public.stock ADD COLUMN amount integer'];
    latest(token, sql);
    late(oldToken, ['SELECT 1']);
    sql[0] = 'SELECT 2';
    expect(cache.read(document, token, 4)).toMatchObject({ sourceConnectionId: 'source', targetConnectionId: 'target',
      database: '仓库', statements: ['ALTER TABLE public.stock ADD COLUMN amount integer'] });
    expect(() => cache.read(document, oldToken, 4)).toThrow('预览已过期或变更');
    expect(() => cache.read({}, token, 4)).toThrow('预览已过期或变更');
    expect(() => cache.read(document, token, 5)).toThrow('预览已过期或变更');
    cache.begin(document, 4, 'source', target);
    expect(() => cache.read(document, token, 4)).toThrow('预览已过期或变更');
  });

  it('同一预览可以再次另存，过期则必须重新生成', () => {
    vi.useFakeTimers();
    try {
      const cache = new PostgresStructureScripts(), document = {}, token = randomUUID();
      cache.begin(document, 0, 'source', { connectionId: 'target', database: 'db' })(token, ['SELECT 1']);
      const read = () => cache.read(document, token, 0);
      expect(read()).toBe(read());
      vi.advanceTimersByTime(postgresTableTransferLimits.lifetimeMs);
      expect(read).toThrow('预览已过期或变更');
    } finally { vi.useRealTimers(); }
  });

  it('目标名称只能进入库名匹配字符串，保留同一事务内 SQL 的顺序', async () => {
    const database = "一号'\\库\n; -- ";
    const statements = ['ALTER TABLE public.stock ADD COLUMN amount integer', 'COMMENT ON COLUMN public.stock.amount IS E\'采购量\''];
    const script = postgresStructureScript(database, statements);
    const statementsTree = (await parse(script)).stmts ?? [];
    expect(statementsTree.map(({ stmt }) => Object.keys(stmt ?? {})[0])).toEqual([
      'TransactionStmt', 'VariableSetStmt', 'VariableSetStmt', 'VariableSetStmt', 'VariableSetStmt', 'VariableSetStmt',
      'DoStmt', 'AlterTableStmt', 'CommentStmt', 'TransactionStmt',
    ]);
    const guard = (statementsTree[6].stmt as { DoStmt: { args: { DefElem: { arg: { String: { sval: string } } } }[] } }).DoStmt;
    expect(guard.args.at(-1)?.DefElem.arg.String.sval).toContain('IS DISTINCT FROM ' + postgresDdlLiteral(database));
    expect(script).toContain(statements.join(';\n\n') + ';\n\nCOMMIT;\n');
  });
});
