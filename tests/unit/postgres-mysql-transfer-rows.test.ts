import { describe, expect, it } from 'vitest';
import { postgresMysqlColumn } from '../../src/engine/postgresMysqlTransferRows';
import type { TransferRowTable } from '../../src/engine/mysqlDataTransfer';

const column = (typeName: string, type = typeName): TransferRowTable['columns'][number] => ({
  name: '目标值', typeName, type, binary: false, expression: '', typeSignature: '', allowsOmission: true,
});
const encoded = (value: string) => Buffer.from(value).toString('hex');
const decoded = (value: string) => Buffer.from(value, 'hex').toString();

describe('PostgreSQL 到 MySQL／MariaDB 的精确字段转换', () => {
  it('通过 PostgreSQL UUID 文本传入 MariaDB 原生 UUID 和已有字符列', () => {
    const uuid = '123e4567-e89b-12d3-a456-426655440000';
    for (const target of ['UUID', 'VARCHAR']) {
      const field = postgresMysqlColumn('2950', '来源', column(target));
      expect(field.sql).toContain(`"来源"::pg_catalog.text`);
      expect(decoded(field.convert(encoded(uuid)))).toBe(uuid);
    }
    expect(() => postgresMysqlColumn('25', '来源', column('UUID'))).toThrow('不支持无损追加');
  });

  it('按目标定义的成员顺序写入枚举，区分空串和含数字的标签', () => {
    const target = { ...column('ENUM'), enumLabels: ['完成', '1', '', '待办'] };
    const source = ['待办', '完成', '', '1', '仅来源'];
    const field = postgresMysqlColumn('20100', '状态', target, false, source);
    for (const [label, expected] of [['待办', '4'], ['完成', '1'], ['', '3'], ['1', '2']])
      expect(decoded(field.convert(encoded(label)))).toBe(expected);
    expect(() => field.convert(encoded('仅来源'))).toThrow('未声明的成员');
    expect(() => postgresMysqlColumn('20100', '状态', column('ENUM'), false, source)).toThrow('无法从目标目录完整核对');
    expect(decoded(postgresMysqlColumn('20100', '状态', column('TEXT'), false, source).convert(encoded('完成')))).toBe('完成');
  });

  it('保留大整数及定点数，拦截越界值和舍入', () => {
    const integer = postgresMysqlColumn('20', '来源', column('BIGINT')).convert;
    expect(decoded(integer(encoded('9223372036854775807')))).toBe('9223372036854775807');
    expect(() => postgresMysqlColumn('20', '来源', column('INT', 'INT UNSIGNED')).convert(encoded('-1'))).toThrow('无法完整写入');
    const decimal = postgresMysqlColumn('1700', '来源', column('DECIMAL', 'decimal(30,8)')).convert;
    expect(decoded(decimal(encoded('9007199254740993.01234')))).toBe('9007199254740993.01234000');
    expect(decoded(decimal(encoded('0.1200000000')))).toBe('0.12000000');
    expect(() => decimal(encoded('0.000000001'))).toThrow('无法完整写入');
    expect(() => decimal(encoded('NaN'))).toThrow('无法完整写入');
  });

  it('保留小数秒、负零位和二进制，拦截时间精度损失及非有限浮点值', () => {
    const datetime = postgresMysqlColumn('1114', '来源', column('DATETIME', 'datetime(3)')).convert;
    expect(decoded(datetime(encoded('2026-12-14 04:05:06.12')))).toBe('2026-12-14 04:05:06.120');
    expect(() => datetime(encoded('2026-12-14 04:05:06.123456'))).toThrow('无法完整写入');
    const double = postgresMysqlColumn('701', '来源', column('DOUBLE')).convert;
    expect(double('8000000000000000')).toBe('8000000000000000');
    expect(() => double('7ff0000000000000')).toThrow('无法完整写入');
    expect(postgresMysqlColumn('17', '来源', column('VARBINARY')).convert('00ff80')).toBe('00FF80');
    expect(() => postgresMysqlColumn('1184', '来源', column('DATETIME'))).toThrow('不支持无损追加');
  });

  it('将时刻和纯时分秒时长写入 TIME，并拒绝时区、日历间隔和可能舍入的值', () => {
    const target = column('TIME', 'time(6)');
    const clock = postgresMysqlColumn('1083', '时刻', target);
    const duration = postgresMysqlColumn('1186', '时长', target);
    expect(decoded(clock.convert(encoded('24:00:00')))).toBe('24:00:00.000000');
    expect(decoded(duration.convert(encoded('-49:05:06.1234')))).toBe('-49:05:06.123400');
    expect(() => duration.convert(encoded('1 day 01:00:00'))).toThrow('无法完整写入');
    expect(() => duration.convert(encoded('838:59:59.000001'))).toThrow('无法完整写入');
    expect(decoded(postgresMysqlColumn('1186', '时长', target, false, undefined, 'mariadb')
      .convert(encoded('838:59:59.999999')))).toBe('838:59:59.999999');
    expect(() => postgresMysqlColumn('1083', '时刻', column('TIME', 'TIME(3)')).convert(encoded('01:02:03.123456'))).toThrow('无法完整写入');
    expect(() => postgresMysqlColumn('1266', '带时区时刻', target)).toThrow('不支持无损追加');
  });
});
