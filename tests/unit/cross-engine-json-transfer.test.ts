import { describe, expect, it } from 'vitest';
import { crossEngineJsonProof } from '../../src/engine/crossEngineJson';
import { mysqlJsonDefaultSql, readMysqlHexJsonDefault, readMysqlJsonDefault, readPostgresJsonDefault } from '../../src/engine/crossEngineJsonDefaults';
import type { TransferRowTable } from '../../src/engine/mysqlDataTransfer';
import { mysqlPostgresColumn } from '../../src/engine/mysqlPostgresTransferRows';
import { postgresMysqlColumn } from '../../src/engine/postgresMysqlTransferRows';

const json: TransferRowTable['columns'][number] = {
  name: '文档', typeName: 'JSON', type: 'JSON', binary: false, expression: '', typeSignature: '', allowsOmission: true,
};
const hex = (value: string) => Buffer.from(value, 'utf8').toString('hex');

describe('跨引擎 JSON 原值核对', () => {
  it('允许对象键顺序与数字写法变化，区分超出 JavaScript 精确范围的相邻数字', () => {
    const original = '{"z":18446744073709551615,"a":[9007199254740993,0.01250,null,"😀"]}';
    const ordered = '{"a":[9.007199254740993e15,1.25e-2,null,"\\uD83D\\uDE00"],"z":18446744073709551615}';
    expect(crossEngineJsonProof(original)).toBe(crossEngineJsonProof(ordered));
    expect(crossEngineJsonProof(original)).not.toBe(crossEngineJsonProof(original.replace('9007199254740993', '9007199254740992')));
    expect(crossEngineJsonProof('[-0,1]')).not.toBe(crossEngineJsonProof('[0,1]'));
    expect(crossEngineJsonProof('[1,2]')).not.toBe(crossEngineJsonProof('[2,1]'));
  });

  it('拒绝二进制 JSON 不支持的文档，普通 JSON 保留重复成员和原文', () => {
    const withDuplicates = '{"a":[{"x":1,"\\u0078":2}]}';
    const jsonb = mysqlPostgresColumn(json, { name: '目标' }, '3802');
    expect(() => jsonb.convert(hex(withDuplicates))).toThrow('重复');
    expect(() => jsonb.convert(hex('{"x":"\\u0000"}'))).toThrow('Unicode');
    expect(() => jsonb.convert(hex('[-0.0]'))).toThrow('负零');
    expect(mysqlPostgresColumn(json, { name: '目标' }, '114').convert(hex(withDuplicates)).input).toBe(withDuplicates);
    expect(postgresMysqlColumn('114', '来源', json).convert(hex(withDuplicates))).toBe(hex(withDuplicates).toUpperCase());
  });
});

describe('跨引擎 JSON 常量默认值', () => {
  const context = { dialect: 'mysql', mode: { noBackslashEscapes: false, ansiQuotes: false } } as const;
  it('按确定的字面量还原 Unicode、反斜杠和 SQL 引号，区分 JSON null 与 SQL NULL', () => {
    const source = '{ "s":"a\'😀\\\\b", "key":9007199254740993 }';
    expect(readMysqlHexJsonDefault(mysqlJsonDefaultSql(source))).toBe(source);
    expect(readPostgresJsonDefault("'" + source.replaceAll("'", "''") + "'::json", 'json')).toBe(source);
    expect(readPostgresJsonDefault("'null'::jsonb", 'jsonb')).toBe('null');
    expect(readPostgresJsonDefault('NULL::jsonb', 'jsonb')).toBeUndefined();
    expect(readMysqlJsonDefault({ kind: 'expression', sql: '(JSON_OBJECT())' }, context)).toBe('{}');
  });

  it('只接受完整常量语法和有效字节，保留目录转码不确定的默认值供手工核对', () => {
    expect(readMysqlHexJsonDefault('(CONVERT(0xff USING utf8mb4))')).toBeUndefined();
    expect(readMysqlJsonDefault({ kind: 'expression', sql: "(JSON_OBJECT('a', NOW()))" }, context)).toBeUndefined();
    expect(readMysqlJsonDefault({ kind: 'expression', sql: "(_utf8mb4'{\"s\":\"????\"}')" }, context)).toBeUndefined();
    expect(readMysqlJsonDefault({ kind: 'expression', sql: "('_utf8mb4' '{}')" }, context)).toBeUndefined();
  });
});
