import { afterEach, describe, expect, it, vi } from 'vitest';
import { compareSchemaSnapshots } from '../../src/engine/schemaCompareProjection';
import { applySchemaTriggerChanges, planSchemaTriggerChanges } from '../../src/engine/schemaCompareTriggerSync';
import * as transfer from '../../src/engine/mysqlDataTransferTriggers';
import * as catalogue from '../../src/engine/mysqlTriggerCatalogue';
import * as reads from '../../src/engine/schemaCompare';
import * as structure from '../../src/engine/structureDefinition';
import type { SchemaCompareResult } from '../../src/shared/schemaCompare';
import { comparisonSnapshot } from './schema-compare-fixtures';

function trigger(name: string, order: number, body = 'INSERT INTO audit VALUES (NEW.id)') {
  return { name, order, body, bodyKey: body, event: 'INSERT', timing: 'AFTER', definer: 'user@%', sqlMode: 'STRICT_TRANS_TABLES',
    charset: 'utf8mb4', collation: 'utf8mb4_bin', databaseCollation: 'utf8mb4_bin' };
}

function fixture() {
  const source = comparisonSnapshot('`id` int NOT NULL', 'subject', 'source');
  const target = comparisonSnapshot('`id` int NOT NULL', 'archive', 'target');
  source.parentPairs = [{ source: 'subject', target: 'archive' }, { source: 'audit', target: 'audit_copy' }];
  source.triggers = { definitions: [trigger('first', 1), trigger('anchor', 2), trigger('last', 3)] };
  target.triggers = { definitions: [trigger('anchor', 1, 'INSERT INTO audit_copy VALUES (NEW.id)')] };
  const report = (): SchemaCompareResult => ({ ...compareSchemaSnapshots(source, target), snapshotId: 's', comparisonStamp: 'st', expiresAt: '' });
  return { source, target, report };
}

describe('已有表触发器补建计划', () => {
  it('按来源顺序插入，沿用目标锚点和清单中的异名依赖', () => {
    const { source, target, report } = fixture();
    const plan = planSchemaTriggerChanges(source, target, report(), ['last', 'first']);
    const installs = plan.steps.flatMap(step => step.action === 'drop' ? [] : [step.install]);
    expect(installs.map(item => [item.name, item.position])).toEqual([['first', 1], ['last', 3]]);
    expect(installs[0].sql).toContain('FOR EACH ROW PRECEDES `anchor`');
    expect(installs[0].sql).toContain('INSERT INTO `target`.`audit_copy`');
    expect(installs[1].sql).toContain('FOR EACH ROW\n');
    expect(plan.dependencies).toEqual([{ source: { database: 'source', table: 'audit' }, target: { database: 'target', table: 'audit_copy' }, privileges: ['INSERT'] }]);
    expect(plan.finalOrder.get('AFTER INSERT')).toEqual(['first', 'anchor', 'last']);
  });

  it('拒绝未知选择和无法按来源定位的同组目标触发器', () => {
    const { source, target, report } = fixture();
    expect(() => planSchemaTriggerChanges(source, target, report(), ['other'])).toThrow('可同步的触发器差异');
    target.triggers!.definitions.push(trigger('unpaired', 2));
    expect(() => planSchemaTriggerChanges(source, target, report(), ['first'])).toThrow('触发器顺序不能沿用');
  });

  it('无法核对库外引用或写回触发表时不生成 CREATE', () => {
    const { source, target, report } = fixture();
    source.triggers!.definitions[0] = trigger('first', 1, 'INSERT INTO other.audit VALUES (NEW.id)');
    expect(() => planSchemaTriggerChanges(source, target, report(), ['first'])).toThrow('缺少可核对的目标配对');
    source.triggers!.definitions[0] = trigger('first', 1, 'INSERT INTO subject VALUES (NEW.id)');
    expect(() => planSchemaTriggerChanges(source, target, report(), ['first'])).toThrow('写入触发表自身');
  });

  it.each(['mysql', 'mariadb'] as const)('为 %s 生成同名替换、旧定义恢复和显式移除方案', dialect => {
    const { source, target, report } = fixture();
    target.context.dialect = dialect;
    target.serverVersion = dialect === 'mysql' ? '8.4.11' : '11.4.13';
    target.triggers!.definitions.push(trigger('retired', 2, 'INSERT INTO audit_copy VALUES (NEW.id + 5)'));
    source.triggers!.definitions[1] = trigger('anchor', 2, 'INSERT INTO audit VALUES (NEW.id + 1)');
    const plan = planSchemaTriggerChanges(source, target, report(), ['anchor', 'retired', 'first']);
    expect(plan.steps.map(step => [step.name, step.action])).toEqual([['retired', 'drop'], ['first', 'add'], ['anchor', 'replace']]);
    const replacement = plan.steps[2];
    expect(replacement).toMatchObject({ action: 'replace', install: { position: 2 }, restore: { position: 1, sourceDefiner: 'user@%' } });
    if (replacement.action !== 'replace') throw Error('应生成替换项');
    expect(replacement.install.sql).toMatch(dialect === 'mysql' ? /^CREATE TRIGGER/ : /^CREATE OR REPLACE TRIGGER/);
    expect(replacement.dropSql).toBe(dialect === 'mysql' ? 'DROP TRIGGER `target`.`anchor`' : undefined);
    expect(replacement.restore.sql).toContain('INSERT INTO audit_copy VALUES (NEW.id)');
    expect(replacement.restore.sql).toContain('PRECEDES `first`');
    expect(plan.finalOrder.get('AFTER INSERT')).toEqual(['first', 'anchor']);
  });

  it('保留未选的目标独有项与同名正文替换的位置，定义者单独不同的行留给审阅', () => {
    const { source, target, report } = fixture();
    source.triggers!.definitions = [trigger('anchor', 1, 'INSERT INTO audit VALUES (NEW.id + 1)')];
    target.triggers!.definitions.push(trigger('unpaired', 2));
    const plan = planSchemaTriggerChanges(source, target, report(), ['anchor']);
    expect(plan.steps[0]).toMatchObject({ action: 'replace', install: { position: 1, sql: expect.stringContaining('PRECEDES `unpaired`') } });
    expect(plan.finalOrder.get('AFTER INSERT')).toEqual(['anchor', 'unpaired']);
    source.triggers!.definitions = [{ ...trigger('anchor', 1), definer: 'other@%' }];
    expect(() => planSchemaTriggerChanges(source, target, report(), ['anchor'])).toThrow('可同步的触发器差异');
  });
});

describe('MySQL 替换后的恢复', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([true, false])('只在确认空缺时恢复旧定义，名称仍占用时停止发送 DDL（空缺=%s）', async empty => {
    const { source, target, report } = fixture();
    source.triggers!.definitions = [trigger('anchor', 1, 'INSERT INTO audit VALUES (NEW.id + 1)')];
    const plan = planSchemaTriggerChanges(source, target, report(), ['anchor']);
    const context = { managed: { broken: false }, checkCancelled: () => {} } as structure.StructureTaskContext;
    vi.spyOn(reads, 'readSchemaComparisonTarget').mockResolvedValue(target);
    const sql = vi.spyOn(structure, 'structureTaskQuery').mockImplementation(async (_context, _sql, sent) => {
      sent?.();
      return { rows: { warningStatus: 0 }, fields: [] } as Awaited<ReturnType<typeof structure.structureTaskQuery>>;
    });
    vi.spyOn(transfer, 'checkTransferTriggerSession').mockResolvedValue({ account: 'user@%', mode: target.context,
      grants: ['GRANT ALL PRIVILEGES ON *.* TO `user`@`%`'] });
    vi.spyOn(transfer, 'assertNewTriggerNames').mockResolvedValue(undefined);
    vi.spyOn(transfer, 'checkTransferTriggerDependencies').mockResolvedValue([]);
    vi.spyOn(transfer, 'assertTransferTriggerCompilations').mockResolvedValue(undefined);
    vi.spyOn(transfer, 'assertTransferTriggerWritten').mockRejectedValue(Error('同名对象的正文与旧定义不同'));
    vi.spyOn(catalogue, 'triggerRows').mockResolvedValueOnce([]).mockResolvedValue(empty ? [] : [{ ...trigger('anchor', 1),
      tableName: target.target.table, position: 1 }]);
    const writes = vi.spyOn(transfer, 'writeTransferTrigger').mockImplementationOnce(async (_context, _target, _trigger, _tables, _account, sent) => {
      sent();
      throw Error('新触发器创建失败');
    }).mockResolvedValue(undefined);
    const result = await applySchemaTriggerChanges(context, target, plan, [], false, () => {}, () => {});
    expect(sql.mock.calls.map(call => call[1])).toContain('DROP TRIGGER `target`.`anchor`');
    expect(sql.mock.calls.at(-1)?.[1]).toBe('UNLOCK TABLES');
    expect(result).toMatchObject({ status: 'unverified', changed: 0 });
    expect(writes).toHaveBeenCalledTimes(empty ? 2 : 1);
    if (empty) {
      expect(writes.mock.calls[1][2].sql).toContain('INSERT INTO audit_copy VALUES (NEW.id)');
      expect(result.message).toContain('原定义已恢复并回读确认');
    } else expect(result.message).toContain('请重新比较实际定义');
  });
});
