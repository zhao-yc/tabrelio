import { describe, expect, it } from 'vitest';
import { postgresMysqlCreateType } from '../../src/engine/postgresMysqlTransferCreate';
import { postgresMysqlTransferPreviewSchema } from '../../src/shared/postgresMysqlTransfer';

const mysql = { dialect: 'mysql' as const, pageSize: 16384, noBackslashEscapes: false };

describe('PostgreSQL 批量新建 InnoDB 表', () => {
  it('保留可表示的范围与精度，超出目标精度时保留原文', () => {
    expect(postgresMysqlCreateType('20', 'bigint', mysql)).toMatchObject({ sql: 'BIGINT', kind: 'BIGINT' });
    expect(postgresMysqlCreateType('1700', 'numeric(40,30)', mysql)).toMatchObject({ sql: 'DECIMAL(40,30)' });
    expect(postgresMysqlCreateType('1700', 'numeric(40,32)', mysql)).toMatchObject({ sql: 'LONGTEXT' });
    expect(postgresMysqlCreateType('1700', 'numeric(40,32)', { ...mysql, dialect: 'mariadb' })).toMatchObject({ sql: 'DECIMAL(40,32)' });
    expect(postgresMysqlCreateType('1184', 'timestamp(4) with time zone', mysql)).toMatchObject({ sql: 'DATETIME(4)', note: expect.stringContaining('UTC') });
    expect(postgresMysqlCreateType('114', 'json', mysql)).toMatchObject({ sql: 'LONGTEXT' });
    expect(() => postgresMysqlCreateType('99999', 'unknown', mysql)).toThrow('无法映射');
  });

  it('允许新建与仅结构同批，禁止把已有表追加混入正式名称发布', () => {
    const make = (mode: 'append' | 'create-structure') => postgresMysqlTransferPreviewSchema.safeParse({
      source: { connectionId: 'pg', database: 'source' }, target: { connectionId: 'mysql', database: 'target' },
      taskId: 'd3554f1f-0adc-4e2f-a22b-ef5cdb8f04e1', tables: [
        { source: '"public"."one"', target: 'one', mode: 'create', fields: [{ source: 'id', target: 'id' }] },
        { source: '"public"."two"', target: 'two', mode, fields: [{ source: 'id', target: 'id' }] },
      ],
    });
    expect(make('create-structure').success).toBe(true);
    expect(make('append').success).toBe(false);
  });
});
