import { describe, expect, it } from 'vitest';
import { dataCompareBatchConfigurationSchema } from '../../src/shared/dataCompareBatch';
import { postgresTransferReviewScope, postgresTransferredTableComparison, transferFieldPairs } from '../../src/renderer/transferDataCompare';
import { postgresDataCompareSchema } from '../../src/shared/postgresDataCompare';

describe('从数据传输结果复核整表', () => {
  const source = { connectionId: 'left', database: '来源库' };
  const target = { connectionId: 'right', database: '归档库' };

  it('保留明确的联合键和异名字段，仅部分键映射时保留待配置草稿', () => {
    const fields = [{ source: 'id', target: 'item_id' }, { source: 'seq', target: 'item_seq' }, { source: 'retired', target: null }];
    expect(transferFieldPairs(fields, ['item_id', 'item_seq'])).toEqual([
      { source: 'id', target: 'item_id', key: true }, { source: 'seq', target: 'item_seq', key: true },
    ]);
    expect(transferFieldPairs(fields, ['item_id', '另一键列'])?.map(field => field.key)).toEqual([false, false]);
  });

  it('按提交结果带入零行的数据表，但排除仅建结构的对象和未确认提交的结果', () => {
    const outcome = { outcome: 'committed' as const, affected: 0, message: '已确认', transferredObjects: [
      { source: 'orders', target: '"归 档"."orders_archive"', records: 0 },
      { source: 'empty', target: 'empty_archive', records: null },
      { source: 'summary', target: 'summary_archive', records: null, view: true as const },
    ] };
    const fields = transferFieldPairs([{ source: 'id', target: 'item_id' }], ['item_id']);
    const mappings = new Map([['orders', fields]]);
    const draft = postgresTransferredTableComparison(source, target, outcome, mappings);
    expect(draft?.pairs).toEqual([{ source: '"public"."orders"', target: '"归 档"."orders_archive"', mapping: fields }]);
    const { transferScopes, ...wholeTableDraft } = draft!;
    expect(transferScopes.size).toBe(0);
    expect(dataCompareBatchConfigurationSchema.safeParse(wholeTableDraft).success).toBe(true);
    expect(postgresTransferredTableComparison(source, target, { ...outcome, outcome: 'unknown' }, mappings)).toBeUndefined();
  });

  it('保持来源和目标过滤语义，且传输范围只允许用于只读比较', () => {
    const sourceFilter = { rules: [{ column: 'region', operator: '=' as const, value: '南区' }], mode: 'all' as const };
    const targetFilter = { rules: [{ column: 'district', operator: '=' as const, value: '归档区' }], mode: 'all' as const };
    const scope = postgresTransferReviewScope({ sourceFilter, replacement: { scope: 'filtered', filter: targetFilter } });
    expect(scope.range).toEqual({ sourceFilter, targetRange: targetFilter });
    const input = { source: { ...source, table: 'orders' }, target: { ...target, table: 'orders' },
      taskId: '861394e6-59db-4a07-8afb-e56148983c57', transferScope: scope.range };
    expect(postgresDataCompareSchema.safeParse(input).success).toBe(false);
    expect(postgresDataCompareSchema.safeParse({ ...input, readOnly: true }).success).toBe(true);
    expect(postgresDataCompareSchema.safeParse({ ...input, readOnly: true, filter: { column: 'region', text: '北区' } }).success).toBe(false);
  });
});
