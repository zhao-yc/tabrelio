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

  it('允许新建并复制、仅建结构与已有表追加进入同一批次', () => {
    const result = postgresMysqlTransferPreviewSchema.safeParse({
      source: { connectionId: 'pg', database: 'source' }, target: { connectionId: 'mysql', database: 'target' },
      taskId: 'd3554f1f-0adc-4e2f-a22b-ef5cdb8f04e1', tables: [
        { source: '"public"."one"', target: 'one', mode: 'create', fields: [{ source: 'id', target: 'id' }] },
        { source: '"public"."two"', target: 'two', mode: 'create-structure', fields: [{ source: 'id', target: 'id' }] },
        { source: '"public"."three"', target: 'three', mode: 'append', fields: [{ source: 'id', target: 'id' }] },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('按定义顺序生成原生枚举，并拒绝目标会改写的标签', () => {
    const labels = ['待办', '1', '', "O'Reilly", '😀', 'a\\b'];
    expect(postgresMysqlCreateType('20100', 'public.state', mysql, labels)).toMatchObject({
      sql: "ENUM('待办', '1', '', 'O''Reilly', '😀', 'a\\\\b')", width: 1, enumLabels: labels,
    });
    expect(() => postgresMysqlCreateType('20100', 'public.state', mysql, ['有尾空格 '])).toThrow('无法在目标 ENUM 中完整保留');
    expect(() => postgresMysqlCreateType('20100', 'public.state', { ...mysql, emptyStringIsNull: true }, [''])).toThrow('无法在目标 ENUM 中完整保留');
  });
});
