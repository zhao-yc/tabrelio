import { describe, expect, it } from 'vitest';
import { compareSqliteSourceToNetwork, matchSqliteNetworkRows, mysqlSqliteSyncCodec, postgresSqliteSyncCodec, SqliteNetworkMatch } from '../../src/engine/sqliteNetworkSync';
import type { SqliteValue } from '../../src/shared/sqliteInsertLiteral';

const check = () => {};

describe('从 SQLite 比较结果同步到网络数据库', () => {
  it('用目标原行位置定位更新，完整保留大整数和二进制值', () => {
    const id = '9007199254740993';
    const before = { type: 'binary', base64: 'ABE=' } as const;
    const after = { type: 'binary', base64: 'AP+A' } as const;
    const values: SqliteValue[] = [{ type: 'integer', value: id }, '新值', after];
    const result = compareSqliteSourceToNetwork([values], {
      keys: ['ref'],
      columns: [{ name: 'ref', type: 'bigint' }, { name: 'label', type: 'varchar(40)' }, { name: 'payload', type: 'varbinary(16)' }],
      rows: [[id, '原值', before]],
    }, [{ source: 'id', target: 'ref', key: true }, { source: '备注', target: 'label', key: false }, { source: 'bytes', target: 'payload', key: false }],
    ['bigint', 'varchar(40)', 'varbinary(16)'].map(mysqlSqliteSyncCodec), check);

    expect(result?.output.keyColumns).toEqual(['id']);
    expect(result?.output.differences).toEqual([{ kind: 'different', key: [values[0]], cells: [
      { column: 1, source: '新值', target: '原值' }, { column: 2, source: after, target: before },
    ] }]);
    expect(result?.rows).toEqual([{ position: 0, after: [id, '新值', after] }]);
  });

  it('保留不同符号的零并禁止两条差异使用同一个目标键', () => {
    const result = compareSqliteSourceToNetwork([[{ type: 'real', value: '0' }]], {
      keys: ['ref'], columns: [{ name: 'ref', type: 'double precision' }], rows: [['-0']],
    }, [{ source: 'id', target: 'ref', key: true }], [postgresSqliteSyncCodec('701')], check);

    expect(result?.output.counts).toEqual({ 'source-only': 1, 'target-only': 1, different: 0 });
    expect(result?.rows).toBeUndefined();
  });

  it('保留 PostgreSQL 无法存储的 SQLite 文本差异，但不给出写入凭据', () => {
    const result = compareSqliteSourceToNetwork([[{ type: 'integer', value: '7' }, '甲\0乙']], {
      keys: ['ref'], columns: [{ name: 'ref', type: 'integer' }, { name: 'label', type: 'text' }], rows: [['7', '原值']],
    }, [{ source: 'id', target: 'ref', key: true }, { source: '备注', target: 'label', key: false }],
    [postgresSqliteSyncCodec('23'), postgresSqliteSyncCodec('25')], check);

    expect(result?.output.differences[0]?.cells).toEqual([{ column: 1, source: '甲\0乙', target: '原值' }]);
    expect(result?.rows).toBeUndefined();
  });

  it('回传两侧命中键，并避免同键但未命中的记录被当作新增或删除', async () => {
    const left = { type: 'integer', value: '9007199254740993' } as const, right = { type: 'integer', value: '-2' } as const;
    const target = { keys: ['ref'], columns: [{ name: 'ref', type: 'bigint' }, { name: 'state', type: 'text' }], rows: [[right.value, '右侧命中']] };
    const mapping = [{ source: 'id', target: 'ref', key: true }, { source: '状态', target: 'state', key: false }];
    const codecs = [mysqlSqliteSyncCodec('bigint'), mysqlSqliteSyncCodec('text')];
    const result = await matchSqliteNetworkRows([[left, '左侧命中']], target, mapping, codecs, check, async scope => {
      expect([...scope.values()]).toEqual([[left.value], [right.value]]);
      return { ...target, rows: [[left.value, '右侧未命中'], ...target.rows] };
    }, async keys => {
      expect(keys).toEqual([[left], [right]]);
      return [[left, '左侧命中'], [right, '左侧未命中']];
    });

    expect(result && compareSqliteSourceToNetwork(result.source, result.target, mapping, codecs, check)?.output.counts)
      .toEqual({ 'source-only': 0, 'target-only': 0, different: 2 });
  });

  it('取消会释放等待 SQLite 回读的事务，且迟到数据不能恢复比较', async () => {
    const match = new SqliteNetworkMatch('filtered-task', 1);
    const pending = match.readSource([['键']]);
    expect(await match.readScope()).toEqual([['键']]);
    match.close();
    await expect(pending).rejects.toThrow('SQLite 筛选同步已取消或超时');
    expect(() => match.receive([['键']])).toThrow('原读取已结束');
  });
});
