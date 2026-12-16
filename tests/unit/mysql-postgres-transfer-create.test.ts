import { describe, expect, it } from 'vitest';
import { mysqlPostgresCreateType } from '../../src/engine/mysqlPostgresTransferCreate';

const origin = (typeName: string, type: string, binary = false) => ({ name: '来源', typeName, type, binary });

describe('跨引擎新建 PostgreSQL 表的类型推导', () => {
  it('保留无符号范围和超出序列容量的大整数', () => {
    expect(mysqlPostgresCreateType(origin('INT', 'int unsigned'))).toMatchObject({
      sql: 'bigint', oid: '20', range: ['0', '4294967295'], identityMax: '4294967295',
    });
    expect(mysqlPostgresCreateType(origin('BIGINT', 'bigint unsigned'))).toEqual({
      sql: 'numeric(20,0)', display: 'numeric(20,0)', oid: '1700', range: ['0', '18446744073709551615'],
    });
    expect(mysqlPostgresCreateType(origin('MEDIUMINT', 'mediumint(8)'))).toMatchObject({
      sql: 'integer', range: ['-8388608', '8388607'], identityMax: '8388607',
    });
  });

  it('保留定点数和时间精度，将 JSON 作为原文 JSON 类型', () => {
    expect(mysqlPostgresCreateType(origin('DECIMAL', 'decimal(30,8) unsigned'))).toMatchObject({
      sql: 'numeric(30,8)', range: ['0', '9999999999999999999999.99999999'],
    });
    expect(mysqlPostgresCreateType(origin('TIMESTAMP', 'timestamp(6)'))).toMatchObject({
      sql: 'timestamptz(6)', display: 'timestamp(6) with time zone', oid: '1184',
    });
    expect(mysqlPostgresCreateType(origin('JSON', 'longtext'))).toMatchObject({ sql: 'json', oid: '114' });
    expect(mysqlPostgresCreateType(origin('UUID', 'uuid'))).toEqual({ sql: 'uuid', display: 'uuid', oid: '2950' });
    expect(() => mysqlPostgresCreateType(origin('ENUM', "enum('待结算','已结算')"))).toThrow('无法转换');
  });
});
