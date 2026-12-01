import { describe, expect, it } from 'vitest';
import { relocateMysqlTriggerBody } from '../../src/engine/mysqlTransferTriggerBody';

const context = { dialect: 'mysql' as const, mode: { ansiQuotes: false, noBackslashEscapes: true } };
const names = new Map([['ledger', 'copied_ledger'], ['audit_log', 'copied_audit']]);
const relocate = (body: string) => relocateMysqlTriggerBody(body, context, 'legacy', 'target', names);

describe('触发器正文只重定位已核对的表引用', () => {
  it('保留复合语句、行别名、CASE 和包含表名的文本', () => {
    const body = "BEGIN IF NEW.id > 0 THEN INSERT INTO legacy.audit_log (id,tag) VALUES (NEW.id,'legacy.audit_log\\尾'); " +
      "ELSEIF NEW.id = 0 THEN UPDATE audit_log SET tag = CASE WHEN id = 0 THEN '零' ELSE tag END WHERE id = NEW.id; " +
      'ELSE DELETE FROM audit_log WHERE id = OLD.id; END IF; END';
    const result = relocate(body);
    expect(result.references).toEqual(['audit_log']);
    expect(result.body.match(/`target`\.`copied_audit`/g)).toHaveLength(3);
    expect(result.body).toContain("'legacy.audit_log\\尾'");
    expect(result.signature).toBe(relocate(body + ';').signature);
  });

  it.each([
    'SET NEW.tag = (SELECT label FROM unrelated)',
    'SET NEW.tag = legacy.custom_function(NEW.tag)',
    'SET NEW.tag = custom_function(NEW.tag)',
    'SET @tag = NEW.tag',
    'CALL audit(NEW.id)',
    'BEGIN UPDATE audit_log SET tag = NEW.tag WHERE id = NEW.id; CALL later(); END',
  ])('识别不可核对的语句边界或隐藏依赖 %s', sql => {
    expect(() => relocate(sql)).toThrow('无法证明可迁移');
  });

  it('拒绝库外或没有随批迁移的表', () => {
    expect(() => relocate('DELETE FROM external.audit_log WHERE id = OLD.id')).toThrow('引用其它数据库');
    expect(() => relocate('INSERT INTO notifications VALUES (NEW.id)')).toThrow('加入同一传输批次');
  });
});
