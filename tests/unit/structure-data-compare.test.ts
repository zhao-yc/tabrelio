import { describe, expect, it } from 'vitest';
import { comparisonTableBatch, currentStructureDataComparison, structureDataComparison } from '../../src/renderer/structureDataCompare';

describe('从结构同步进入数据比较', () => {
  const source = { connectionId: 'left', database: '源库' };
  const target = { connectionId: 'right', database: '目标库' };

  it('按原配对顺序提取已核验的表，保留异名目标且不携带结构筛选', () => {
    const pairs = [{ source: 'alpha', target: 'a_copy', columnPairs: [{ source: 'left_col', target: 'right_col' }] },
      { source: 'beta', target: 'b_copy' }, { source: 'gamma', target: 'c_copy' }];
    expect(structureDataComparison('mysql', source, target, pairs, ['c_copy', 'a_copy', '其他对象'])).toEqual({
      family: 'mysql', source, target, pairs: [{ source: 'alpha', target: 'a_copy' }, { source: 'gamma', target: 'c_copy' }],
    });
    expect(structureDataComparison('mysql', source, target, pairs, [])).toBeUndefined();
  });

  it('归一 PostgreSQL 目录名，保留跨 schema 的标识符及引号', () => {
    const configuration = structureDataComparison('postgresql', source, target, [{ source: '表"甲', target: '"归 档"."表""乙"' }],
      ['"归 档"."表""乙"']);
    expect(configuration?.pairs).toEqual([{ source: '"public"."表""甲"', target: '"归 档"."表""乙"' }]);
    expect(currentStructureDataComparison(configuration, source, target)).toBe(configuration);
    expect(currentStructureDataComparison(configuration, target, source)).toBeUndefined();
    expect(currentStructureDataComparison(configuration, source, { ...target, database: '新版' })).toBeUndefined();
  });

  it('拒绝无法形成唯一配对的回执范围', () => {
    const left = { connectionId: 'left', database: 'main' }, right = { connectionId: 'right', database: 'main' };
    expect(structureDataComparison('sqlite', left, right, [{ source: 'table_a', target: 'archived' },
      { source: 'table_b', target: 'archived' }], ['archived'])).toBeUndefined();
    expect(structureDataComparison('sqlite', left, left, [{ source: 'self', target: 'self' }], ['self'])).toBeUndefined();
  });

  it('从数据比较带入全部表对而不把筛选、比较键或同步操作解释成结构设置', () => {
    const pairs = [{ source: 'alpha', target: 'archive', mapping: [{ source: 'key_left', target: 'key_right', key: true }],
      filter: { column: 'key_left', text: '样本' }, syncActions: ['update'] }, { source: 'beta', target: 'backup' }];
    expect(comparisonTableBatch('mysql', source, target, pairs)).toEqual({ family: 'mysql', source, target,
      pairs: [{ source: 'alpha', target: 'archive' }, { source: 'beta', target: 'backup' }] });
  });
});
