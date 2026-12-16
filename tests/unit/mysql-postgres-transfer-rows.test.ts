import { describe, expect, it } from 'vitest';
import { mysqlPostgresColumn, mysqlPostgresCopyLine, mysqlPostgresSourceColumn, mysqlPostgresSourceKeyWhere } from '../../src/engine/mysqlPostgresTransferRows';
import { postgresSyncDeletePredicate } from '../../src/engine/mysqlPostgresTransferKeyed';
import { crossSyncKeyCandidates } from '../../src/engine/crossEngineCompareSync';
import type { TransferRowTable } from '../../src/engine/mysqlDataTransfer';
import type { PostgresTableColumn } from '../../src/shared/postgresTable';
import { mysqlPostgresTransferPreviewSchema, postgresMysqlTransferPreviewSchema } from '../../src/shared/postgresMysqlTransfer';

const mysql = (typeName: string, binary = false): TransferRowTable['columns'][number] => ({
  name: '来源值', type: typeName, typeName, binary, expression: '', typeSignature: '', allowsOmission: true,
});

describe('跨引擎按键传输的 IPC 参数', () => {
  const taskId = '4fd15d0d-5015-4bdf-8e9a-9358b6baafbf';
  const postgres = { connectionId: 'pg', database: 'warehouse' }, mysql = { connectionId: 'mysql', database: 'sales' };
  const table = { source: 'orders', target: '"public"."orders"', mode: 'merge',
    fields: [{ source: 'id', target: 'id' }, { source: 'region', target: 'region' }] };
  const parse = (entries: unknown[]) => mysqlPostgresTransferPreviewSchema.safeParse({ taskId, direction: 'mysql-to-postgres',
    source: mysql, target: postgres, tables: entries }).success;

  it('反向匹配键必须由实际映射的完整列组成，已有模式仍可沿用原参数', () => {
    expect(parse([{ ...table, key: { name: 'business_key', columns: ['id', 'region'] } }])).toBe(true);
    expect(parse([{ ...table, mode: 'update-existing' }])).toBe(true);
    expect(parse([{ ...table, mode: 'append' }])).toBe(true);
    expect(parse([{ ...table, key: { name: 'business_key', columns: ['id', 'id'] } }])).toBe(false);
    expect(parse([{ ...table, key: { name: 'business_key', columns: ['other'] } }])).toBe(false);
    expect(parse([{ ...table, mode: 'append', key: { name: 'pk', columns: ['id'] } }])).toBe(false);
  });

  it('正向按键传输可与追加和新建目标同批', () => {
    const forward = { ...table, source: table.target, target: table.source };
    const parseForward = (entry: unknown) => postgresMysqlTransferPreviewSchema.safeParse({ taskId, source: postgres, target: mysql, tables: [entry] }).success;
    expect(parseForward(forward)).toBe(true);
    expect(parseForward({ ...forward, mode: 'append' })).toBe(true);
    expect(parseForward({ ...forward, mode: 'append', key: { name: 'pk', columns: ['id'] } })).toBe(false);
    const base = { taskId, source: postgres, target: mysql };
    expect(postgresMysqlTransferPreviewSchema.safeParse({ ...base, tables: [forward, { ...forward, target: 'other', mode: 'append' }] }).success).toBe(true);
    expect(postgresMysqlTransferPreviewSchema.safeParse({ ...base, tables: [forward, { ...forward, target: 'other', mode: 'create' }] }).success).toBe(true);
  });
});
const pg: PostgresTableColumn = { name: '目标值', type: 'text', key: 'c0', nullable: true, defaultValue: false, generated: false, primary: false, binary: false };
const hex = (value: string) => Buffer.from(value).toString('hex');

describe('MySQL／MariaDB 到 PostgreSQL 的原值投影', () => {
  it('保留有符号 TIME 时长，已有时刻列须满足范围及精度', () => {
    const source = { ...mysql('TIME'), type: 'TIME(6)' };
    const duration = mysqlPostgresColumn(source, { ...pg, type: 'interval(6)' }, '1186');
    expect(duration.convert(hex('-49:05:06.123400')).input).toBe('-49:05:06.1234');
    expect(duration.convert(hex('838:59:59.999999')).input).toBe('838:59:59.999999');
    const clock = mysqlPostgresColumn(source, { ...pg, type: 'time(3) without time zone' }, '1083');
    expect(clock.convert(hex('24:00:00.000000')).input).toBe('24:00:00');
    for (const value of ['-00:00:00.001000', '24:00:00.001000', '12:00:00.123456'])
      expect(() => clock.convert(hex(value))).toThrow('无法完整写入');
    expect(mysqlPostgresSourceKeyWhere([source], [clock], [[hex('24:00:00')]])).toContain('AS TIME(6)');
    expect(postgresSyncDeletePredicate([duration])).toContain('::pg_catalog.interval');
    expect(() => mysqlPostgresColumn(source, { ...pg, type: 'interval day' }, '1186')).toThrow('不支持无损传输');
  });

  it('回读真实枚举标签，区分合法空串、NULL 和错误序号 0', () => {
    const source = mysqlPostgresSourceColumn(mysql('ENUM'));
    const destination = { schema: '项目', name: '状态"值', labels: ['1', '', '😀'] };
    const field = mysqlPostgresColumn(source, pg, '20900', destination);
    expect(source.expression).toContain("IF(CAST(`来源值` AS UNSIGNED) = 0, '0', '1')");
    expect(field.cast).toBe('"项目"."状态""值"');
    expect(mysqlPostgresCopyLine([field, field, field, field], [null, hex('1'), hex('1😀'), hex('11')])).toBe('\\N\t\t😀\t1\n');
    expect(() => field.convert(hex('0'))).toThrow('错误序号 0');
    expect(() => field.convert(hex('1其它'))).toThrow('未声明的成员');
    expect(mysqlPostgresColumn(source, pg, '25').convert(hex('1其它')).input).toBe('其它');
    expect(mysqlPostgresSourceKeyWhere([source], [field], [[hex('😀')]])).toContain("HEX(CONVERT(`来源值` USING utf8mb4)) = 'F09F9880'");
    expect(postgresSyncDeletePredicate([field])).toContain('::"项目"."状态""值")');
  });

  it('以 PostgreSQL 回读的 UUID 作为匹配键，文本格式差异不改变键值', () => {
    const uuid = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    const source = mysql('VARCHAR'), native = mysql('UUID');
    const textField = mysqlPostgresColumn(source, pg, '2950'), nativeField = mysqlPostgresColumn(native, pg, '2950');
    for (const value of [uuid, uuid.toUpperCase(), uuid.replaceAll('-', ''), '{A0EE-BC99-9C0B4EF8-BB6D6BB9-BD380A11}'])
      expect(textField.convert(hex(value))).toEqual({ input: uuid });
    for (const invalid of ['', uuid + '\n', ' ' + uuid, '{' + uuid, uuid + '}', uuid.replace('a0ee', 'a-0ee'), uuid.replace('-', '--')])
      expect(() => textField.convert(hex(invalid))).toThrow('无法完整写入');
    expect(mysqlPostgresCopyLine([textField, nativeField], [null, hex(uuid)])).toBe('\\N\t' + uuid + '\n');
    expect(mysqlPostgresColumn(source, pg, '25').convert(hex(uuid.toUpperCase())).input).toBe(uuid.toUpperCase());
    expect(mysqlPostgresSourceKeyWhere([source], [textField], [[hex(uuid)]]))
      .toContain("LOWER(REPLACE(REPLACE(REPLACE(CONVERT(`来源值` USING utf8mb4), '-', ''), '{', ''), '}', '')) = 'a0eebc999c0b4ef8bb6d6bb9bd380a11'");
    expect(mysqlPostgresSourceKeyWhere([native], [nativeField], [[hex(uuid)]]))
      .toContain("`来源值` = CAST('" + uuid + "' AS UUID)");
    expect(mysqlPostgresSourceKeyWhere([source], [textField], [[hex("'非法")]])).toBeUndefined();
    const predicate = postgresSyncDeletePredicate([textField]);
    expect(predicate).toContain('::pg_catalog.uuid)');
    expect(predicate).toContain(`pg_catalog.convert_to((destination."目标值"::pg_catalog.text), 'UTF8') =`);
  });

  it('目标删除键同时保留可走索引的原生比较和原始字节校验', () => {
    const fields = [
      mysqlPostgresColumn(mysql('BIGINT'), { name: '原"编号' }, '1700'),
      mysqlPostgresColumn(mysql('VARBINARY', true), { name: 'payload' }, '17'),
      mysqlPostgresColumn(mysql('DOUBLE'), { name: 'floating' }, '701'),
      mysqlPostgresColumn(mysql('VARCHAR'), { name: 'account' }, '25'),
    ];
    const predicate = postgresSyncDeletePredicate(fields, new Map([['account', '"public"."case_insensitive"']]));
    expect(predicate).toContain(`destination."原""编号" OPERATOR(pg_catalog.=) (pg_catalog.convert_from(pg_catalog.decode(selected.encoded ->> 0, 'hex'), 'UTF8')::pg_catalog.numeric)`);
    expect(predicate).toContain(`destination."payload" OPERATOR(pg_catalog.=) (pg_catalog.convert_from(pg_catalog.decode(selected.encoded ->> 1, 'hex'), 'UTF8')::pg_catalog.bytea)`);
    expect(predicate).toContain(`pg_catalog.convert_to((destination."payload"::pg_catalog.text), 'UTF8') = pg_catalog.decode(selected.encoded ->> 1, 'hex')`);
    expect(predicate).toContain(`pg_catalog.decode(selected.encoded ->> 2, 'hex')`);
    expect(predicate).not.toContain(`destination."floating" OPERATOR`);
    expect(predicate).toContain(`destination."account" OPERATOR(pg_catalog.=) (pg_catalog.convert_from(pg_catalog.decode(selected.encoded ->> 3, 'hex'), 'UTF8')::pg_catalog.text COLLATE "public"."case_insensitive")`);
  });

  it('删除复查为大整数、字节及文本保留精确候选，无法限定的键沿用原读取', () => {
    const cols = [{ ...mysql('BIGINT'), name: 'id' }, { ...mysql('VARBINARY', true), name: 'payload' },
      { ...mysql('VARCHAR'), name: 'tag', typeSignature: JSON.stringify(['varchar(30)', 'utf8mb4', 'utf8mb4_bin']) }];
    const proof = ['18446744073709551615', '\\x00ff', "含有引号'"].map(hex);
    const fields = cols.map((column, index) => mysqlPostgresColumn(column, pg, ['1700', '17', '25'][index]));
    const where = mysqlPostgresSourceKeyWhere(cols, fields, [proof]);
    expect(where).toContain('`id` = 18446744073709551615');
    expect(where).toContain("`payload` = UNHEX('00ff')");
    expect(where).toContain("`tag` = CONVERT(UNHEX('" + proof[2] + "') USING utf8mb4) COLLATE utf8mb4_bin");
    expect(where).not.toContain("含有引号'");
    expect(crossSyncKeyCandidates([['31', '32'], ['33', '34']], value => value === '31' ? '字段 = 1' : undefined)).toBeUndefined();
  });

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
