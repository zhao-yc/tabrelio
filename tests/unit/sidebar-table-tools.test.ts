import { describe, expect, it } from 'vitest';
import type { ConnectionProfile, SqliteConnectionProfile } from '../../src/shared/contracts';
import { currentSidebarTable, sameSidebarTable, sidebarTable, sidebarTableRequest } from '../../src/renderer/sidebarTableTools';

const base = { id: 'local', name: '测试连接', group: '', color: '#123456' };
const local: SqliteConnectionProfile = { ...base, dialect: 'sqlite',
  sqlite: { filePath: '/private/only-local.sqlite', readOnly: false, busyTimeoutMs: 1000 } };
function connection(dialect: ConnectionProfile['dialect'], id: string): ConnectionProfile {
  return dialect === 'sqlite' ? { ...local, id } : { ...base, id, dialect,
    host: 'private.example', user: 'private-user', password: 'private-secret', port: 1234 };
}
const dialects = ['sqlite', 'postgresql', 'mysql', 'mariadb'] as const;
const sides = dialects.flatMap(a => dialects.map(b => [a, b] as const));
const endpoint = (dialect: ConnectionProfile['dialect'], id: string) => sidebarTable(connection(dialect, id),
  dialect === 'sqlite' ? 'main' : '库 名', dialect === 'postgresql' ? '"schema.1"."A""B"' : dialect === 'sqlite' ? 'A.B' : 'A B', 2)!;

describe('从对象树和中央列表打开表对', () => {
  it.each(sides)('%s → %s 分别沿用原始连接、数据库和表名，不继承任何凭据或写入确认', (a, b) => {
    const left = endpoint(a, 'L'), right = endpoint(b, 'R');
    const pair = { source: left.endpoint, target: right.endpoint };
    expect(left.endpoint.table).toBe(a === 'postgresql' ? '"schema.1"."A""B"' : a === 'sqlite' ? 'A.B' : 'A B');
    for (const action of ['data', 'structure', 'transfer'] as const) {
      const result = sidebarTableRequest(left, right, action)!;
      expect(result).toBeDefined();
      expect(JSON.stringify([left, right, result])).not.toMatch(/private|password|filePath|confirmation|confirmed|previewId|taskId/);
      if (left.family === right.family) {
        if (action !== 'transfer') expect(result).toEqual({ kind: action, family: left.family, pair });
        else if (a === 'sqlite') expect(result).toMatchObject({ kind: action, draft: { family: 'sqlite',
          configuration: { targetConnectionId: 'R', copy: { mode: 'append', sourceConnectionId: 'L', tables: [{ source: 'A.B', name: 'A.B' }] } } } });
        else if (a === 'postgresql') expect(result).toMatchObject({ kind: action, draft: { family: 'postgresql',
          configuration: { ...pair, mode: 'append' } } });
        else expect(result).toMatchObject({ kind: action, draft: { family: 'mysql', configuration: {
          source: { connectionId: 'L' }, target: { connectionId: 'R' }, tables: ['A B'], content: 'append' } } });
      } else if (a === 'sqlite' || b === 'sqlite') {
        const outbound = a === 'sqlite';
        if (action === 'transfer') expect(result).toMatchObject({ kind: action, draft: {
          family: outbound ? 'sqlite-outbound' : 'sqlite-inbound', configuration: pair } });
        else expect(result).toEqual({ kind: 'sqlite-network', action, scope: {
          sqliteSide: outbound ? 'source' : 'target', sqlite: outbound ? pair.source : pair.target,
          network: { ...(outbound ? pair.target : pair.source), ...([a, b].includes('postgresql') ? {} : { family: 'mysql' }) },
        } });
      } else expect(result).toEqual({ kind: 'cross', action, pair: { ...pair, reverse: a !== 'postgresql' } });
    }
  });

  it('旧式 PostgreSQL 名、同表自比、异库同名和不可用的连接', () => {
    const profile = connection('postgresql', 'pg'), left = sidebarTable(profile, 'one', 'a.b', 0)!;
    const same = sidebarTable(profile, 'one', '"public"."a.b"', 0)!;
    expect(sameSidebarTable(left, same)).toBe(true);
    for (const action of ['data', 'structure', 'transfer'] as const) expect(sidebarTableRequest(left, same, action)).toBeUndefined();
    const other = sidebarTable(profile, 'two', 'a.b', 0)!;
    expect(sidebarTableRequest(left, other, 'data')).toMatchObject({ pair: { target: { database: 'two' } } });
    const invalid = sidebarTable(connection('mysql', 'm'), 'db', 'a.b', 0)!;
    expect(sidebarTableRequest(endpoint('sqlite', 'left'), invalid, 'data')).toBeUndefined();
    expect(sidebarTable(local, 'temp', 't', 0)).toBeUndefined();
    expect(sidebarTable({ ...local, pendingFiles: ['sqliteDatabase'] }, 'main', 't', 0)).toBeUndefined();
    expect(sidebarTable({ ...local, sqlite: { ...local.sqlite, filePath: undefined } }, 'main', 't', 0)).toBeUndefined();
  });

  it('连接版本改变、删除、待补文件和只读目标不会复用原写入入口', () => {
    const source = sidebarTable(local, 'main', 't', 1)!;
    const state = { connectionVersions: { local: 1 }, connections: [local] };
    expect(currentSidebarTable(source, state)).toBe(true);
    expect(currentSidebarTable(source, { ...state, connectionVersions: { local: 2 } })).toBe(false);
    expect(currentSidebarTable(source, { ...state, connections: [] })).toBe(false);
    expect(currentSidebarTable(source, { ...state, connections: [{ ...local, name: '新名称' }] })).toBe(false);
    expect(currentSidebarTable(endpoint('mysql', 'remote'), {
      connections: [connection('mariadb', 'remote')], connectionVersions: { remote: 2 },
    })).toBe(false);
    expect(currentSidebarTable(source, { ...state, connections: [{ ...local, pendingFiles: ['sqliteDatabase'] }] })).toBe(false);
    const right = sidebarTable({ ...local, sqlite: { ...local.sqlite, readOnly: true } }, 'main', 't2', 1)!;
    expect(sidebarTableRequest(source, right, 'transfer')).toBeUndefined();
    expect(sidebarTableRequest(source, right, 'structure')).toBeDefined();
    expect(sidebarTableRequest(source, right, 'data')).toBeDefined();
  });
});
