import { describe, expect, it } from 'vitest';
import { mysqlSqliteColumnDefault, postgresSqliteColumnDefault } from '../../src/engine/sqliteNetworkColumnDefaults';
import type { TableDefinitionContext } from '../../src/shared/tableColumnPatches';

const mysql: TableDefinitionContext = { dialect: 'mysql', mode: { ansiQuotes: false, noBackslashEscapes: false } };

describe('网络库常量默认值的 SQLite 存储投影', () => {
  it('扩大 PostgreSQL 整数列后仍识别原宽度常量，拒绝越界、反向缩窄和嵌套运算', () => {
    expect(postgresSqliteColumnDefault("'-21'::integer", '20', 'bigint')).toEqual({ kind: 'integer', value: '-21' });
    expect(postgresSqliteColumnDefault("'-32768'::smallint", '23', 'integer')).toEqual({ kind: 'integer', value: '-32768' });
    expect(postgresSqliteColumnDefault("'32768'::smallint", '20', 'bigint')).toBeUndefined();
    expect(postgresSqliteColumnDefault("'2147483648'::integer", '20', 'bigint')).toBeUndefined();
    expect(postgresSqliteColumnDefault("'1'::bigint", '23', 'integer')).toBeUndefined();
    expect(postgresSqliteColumnDefault("('1'::integer + 1)", '20', 'bigint')).toBeUndefined();
  });

  it('使用实际浮点精度、定点数小数位和原始二进制字节', () => {
    expect(postgresSqliteColumnDefault("'0.1'::real", '700', 'real')).toEqual({ kind: 'real', value: Math.fround(0.1).toExponential() });
    expect(postgresSqliteColumnDefault('12.34', '1700', 'numeric(30,12)')).toEqual({ kind: 'text', value: '12.340000000000' });
    expect(postgresSqliteColumnDefault("'\\x00ff80'::bytea", '17', 'bytea')).toEqual({ kind: 'blob', value: '00ff80' });
    expect(mysqlSqliteColumnDefault({ kind: 'literal', valueType: 'text', value: '18446744073709551615' },
      { type: 'BIGINT UNSIGNED', typeName: 'BIGINT', binary: false }, mysql)).toEqual({ kind: 'text', value: '18446744073709551615' });
    expect(mysqlSqliteColumnDefault({ kind: 'expression', sql: '(0x00ff80)' },
      { type: 'BLOB', typeName: 'BLOB', binary: true }, mysql)).toEqual({ kind: 'blob', value: '00ff80' });
  });

  it('函数默认值和无法核对的文字引导器留在只读比较中', () => {
    expect(postgresSqliteColumnDefault("decode('00ff80','hex')", '17', 'bytea')).toBeUndefined();
    expect(postgresSqliteColumnDefault('now()', '1184', 'timestamp with time zone')).toBeUndefined();
    expect(postgresSqliteColumnDefault("'0.1'::real", '701', 'double precision')).toBeUndefined();
    expect(postgresSqliteColumnDefault("'ab'::character varying(1)", '1043', 'character varying(10)')).toBeUndefined();
    expect(mysqlSqliteColumnDefault({ kind: 'expression', sql: "(concat('a','b'))" },
      { type: 'TEXT', typeName: 'TEXT', binary: false }, mysql)).toBeUndefined();
    expect(mysqlSqliteColumnDefault({ kind: 'expression', sql: "(_utf8mb4'甲')" },
      { type: 'TEXT', typeName: 'TEXT', binary: false, characterEncoding: { charset: 'latin1' } }, mysql)).toBeUndefined();
  });
});
