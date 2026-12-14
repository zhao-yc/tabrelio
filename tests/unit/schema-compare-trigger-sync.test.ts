import { describe, expect, it } from 'vitest';
import { compareSchemaSnapshots } from '../../src/engine/schemaCompareProjection';
import { planSchemaTriggerAdditions } from '../../src/engine/schemaCompareTriggerSync';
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
    const plan = planSchemaTriggerAdditions(source, target, report(), ['last', 'first']);
    expect(plan.definitions.map(item => [item.name, item.position])).toEqual([['first', 1], ['last', 3]]);
    expect(plan.definitions[0].sql).toContain('FOR EACH ROW PRECEDES `anchor`');
    expect(plan.definitions[0].sql).toContain('INSERT INTO `target`.`audit_copy`');
    expect(plan.definitions[1].sql).toContain('FOR EACH ROW\n');
    expect(plan.dependencies).toEqual([{ source: { database: 'source', table: 'audit' }, target: { database: 'target', table: 'audit_copy' }, privileges: ['INSERT'] }]);
    expect(plan.finalOrder.get('AFTER INSERT')).toEqual(['first', 'anchor', 'last']);
  });

  it('拒绝覆盖已有触发器和无法按来源定位的同组目标触发器', () => {
    const { source, target, report } = fixture();
    expect(() => planSchemaTriggerAdditions(source, target, report(), ['anchor'])).toThrow('目标缺少');
    target.triggers!.definitions.push(trigger('unpaired', 2));
    expect(() => planSchemaTriggerAdditions(source, target, report(), ['first'])).toThrow('触发器顺序不能沿用');
  });

  it('无法核对库外引用或写回触发表时不生成 CREATE', () => {
    const { source, target, report } = fixture();
    source.triggers!.definitions[0] = trigger('first', 1, 'INSERT INTO other.audit VALUES (NEW.id)');
    expect(() => planSchemaTriggerAdditions(source, target, report(), ['first'])).toThrow('缺少可核对的目标配对');
    source.triggers!.definitions[0] = trigger('first', 1, 'INSERT INTO subject VALUES (NEW.id)');
    expect(() => planSchemaTriggerAdditions(source, target, report(), ['first'])).toThrow('写入触发表自身');
  });
});
