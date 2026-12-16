import { describe, expect, it } from 'vitest';
import { crossEngineJsonProof } from '../../src/engine/crossEngineJson';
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
