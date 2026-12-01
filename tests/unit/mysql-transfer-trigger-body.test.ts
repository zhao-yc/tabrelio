import { describe, expect, it } from 'vitest';
import { relocateMysqlTriggerBody } from '../../src/engine/mysqlTransferTriggerBody';

const context = { dialect: 'mysql' as const, mode: { ansiQuotes: false, noBackslashEscapes: true } };
const names = new Map([['ledger', 'copied_ledger'], ['audit_log', 'copied_audit']]);
const relocate = (body: string) => relocateMysqlTriggerBody(body, context, 'legacy', ref =>
  ref.database === 'legacy' && names.has(ref.table) ? { database: 'target', table: names.get(ref.table)! } : ref);

describe('触发器正文只重定位已核对的表引用', () => {
  it('保留复合语句、行别名、CASE 和包含表名的文本', () => {
    const body = "BEGIN IF NEW.id > 0 THEN INSERT INTO legacy.audit_log (id,tag) VALUES (NEW.id,'legacy.audit_log\\尾'); " +
      "ELSEIF NEW.id = 0 THEN UPDATE audit_log SET tag = CASE WHEN id = 0 THEN '零' ELSE tag END WHERE id = NEW.id; " +
      'ELSE DELETE FROM audit_log WHERE id = OLD.id; END IF; END';
    const result = relocate(body);
    expect(result.references).toEqual([{ source: { database: 'legacy', table: 'audit_log' }, privileges: ['DELETE', 'INSERT', 'UPDATE'] }]);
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

  it('识别跨库依赖和 REPLACE 所需权限，只使用明确提供的目标库名和表名', () => {
    const result = relocateMysqlTriggerBody('REPLACE INTO external.audit_log VALUES (NEW.id)', context, 'legacy', ref =>
      ref.database === 'external' && ref.table === 'audit_log' ? { database: 'archive', table: 'old_logs' } : ref);
    expect(result.references).toEqual([{ source: { database: 'external', table: 'audit_log' }, privileges: ['DELETE', 'INSERT'] }]);
    expect(result.body).toContain('`archive`.`old_logs`');
    expect(relocate('INSERT INTO notifications VALUES (NEW.id)').references).toEqual([
      { source: { database: 'legacy', table: 'notifications' }, privileges: ['INSERT'] },
    ]);
  });

  it('跨版本只提取可预编译片段，保持字面量并以参数代替 OLD 和 NEW 字段', () => {
    const source = "BEGIN IF NEW.id > OLD.id THEN SET NEW.tag = CONCAT(NEW.tag,'OLD.tag\\字面量'); " +
      "INSERT INTO legacy.audit_log (id,tag) VALUES (NEW.id,NEW.tag); ELSE " +
      "UPDATE legacy.audit_log SET tag = OLD.tag WHERE id = NEW.id; END IF; END";
    const target = { database: 'target', table: 'copied_audit' };
    const result = relocateMysqlTriggerBody(source, context, 'legacy', () => target, true);
    expect(result.compilations).toEqual([
      { sql: 'SELECT ? > ?' },
      { sql: "SELECT CONCAT(?,'OLD.tag\\字面量')" },
      { sql: 'INSERT INTO `target`.`copied_audit` (id,tag) VALUES (?,?)', table: target },
      { sql: 'UPDATE `target`.`copied_audit` SET tag = ? WHERE id = ?', table: target },
    ]);
    expect(result.body).toContain('NEW.tag');
    expect(result.signature).toBe(relocateMysqlTriggerBody(source, context, 'legacy', () => target).signature);
  });

  it('只改写显式 COLLATE 名称，预编译片段与实际正文沿用同一映射', () => {
    const source = "SET NEW.tag = CONCAT('COLLATE utf8mb4_bin', NEW.tag COLLATE utf8mb4_bin)";
    const result = relocateMysqlTriggerBody(source, context, 'target', undefined, true, {
      collations: new Map([['utf8mb4_bin', 'utf8mb4_unicode_ci']]),
    });
    expect(result.collationNames).toEqual(['utf8mb4_bin']);
    expect(result.body).toBe("SET NEW.tag = CONCAT('COLLATE utf8mb4_bin', NEW.tag COLLATE utf8mb4_unicode_ci)");
    expect(result.compilations).toEqual([{ sql: "SELECT CONCAT('COLLATE utf8mb4_bin', ? COLLATE utf8mb4_unicode_ci)" }]);
    const asciiSource = "SET NEW.short_code = CONCAT(NEW.short_code COLLATE ascii_bin, 'Z')";
    expect(relocateMysqlTriggerBody(asciiSource, context, 'target', undefined, true, {
      collations: new Map([['ascii_bin', 'ascii_bin']]), rowCharsets: new Map([['short_code', 'ascii']]),
    }).compilations).toEqual([{ sql: "SELECT CONCAT(CONVERT(? USING ascii) COLLATE ascii_bin, 'Z')" }]);
  });
});
