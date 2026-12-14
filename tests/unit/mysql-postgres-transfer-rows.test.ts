import { describe, expect, it } from 'vitest';
import { mysqlPostgresColumn, mysqlPostgresCopyLine } from '../../src/engine/mysqlPostgresTransferRows';
import type { TransferRowTable } from '../../src/engine/mysqlDataTransfer';
import type { PostgresTableColumn } from '../../src/shared/postgresTable';

const mysql = (typeName: string, binary = false): TransferRowTable['columns'][number] => ({
  name: '来源值', type: typeName, typeName, binary, expression: '', typeSignature: '', allowsOmission: true,
});
const pg: PostgresTableColumn = { name: '目标值', type: 'text', key: 'c0', nullable: true, defaultValue: false, generated: false, primary: false, binary: false };
const hex = (value: string) => Buffer.from(value).toString('hex');

describe('MySQL／MariaDB 到 PostgreSQL 的原值投影', () => {
  it('区分空值、空串、COPY 标记、控制符和二进制前缀', () => {
    const text = mysqlPostgresColumn(mysql('VARCHAR'), pg, '25');
    const binary = mysqlPostgresColumn(mysql('BLOB', true), pg, '17');
    expect(mysqlPostgresCopyLine([text, text, text, binary], [null, '', hex('\\N\t甲\n乙\r'), '00FF']))
      .toBe('\\N\t\t\\\\N\\t甲\\n乙\\r\t\\\\x00ff\n');
    expect(() => mysqlPostgresCopyLine([text], [hex('文本\0')])).toThrow('无法完整写入');
    expect(mysqlPostgresCopyLine([text], [hex('\uFEFF首字')])).toBe('\uFEFF首字\n');
  });

  it('保留无符号大整数、浮点位和 UTC 时间，并拦截不能保真的值', () => {
    const numeric = mysqlPostgresColumn(mysql('BIGINT'), pg, '1700');
    expect(numeric.convert(hex('18446744073709551615')).input).toBe('18446744073709551615');
    expect(() => mysqlPostgresColumn(mysql('BIGINT'), pg, '20').convert(hex('18446744073709551615'))).toThrow('无法完整写入');
    const decimal = mysqlPostgresColumn(mysql('DECIMAL'), pg, '1700');
    expect(decimal.convert(hex('9007199254740993.01234000')).input).toBe('9007199254740993.01234');
    const floating = mysqlPostgresColumn(mysql('DOUBLE'), pg, '701');
    expect(mysqlPostgresCopyLine([floating], ['8000000000000000'])).toBe('-0\t8000000000000000\n');
    expect(() => floating.convert('7FF0000000000000')).toThrow('无法完整写入');
    const time = mysqlPostgresColumn(mysql('TIMESTAMP'), pg, '1184');
    expect(time.convert(hex('2026-12-14 09:00:06.123000')).input).toBe('2026-12-14 09:00:06.123+00');
    expect(() => time.convert(hex('0000-00-00 00:00:00'))).toThrow('无法完整写入');
  });
});
