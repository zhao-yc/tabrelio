import { describe, expect, it } from 'vitest';
import { captureDataCompareSelection, dataCompareSelectionStamp, restoreDataCompareSelection } from '../../src/engine/dataCompareSelectionEvidence';
import { validateCommand } from '../../src/shared/validation';

const snapshotId = '31f0759b-9e09-4eb3-ac92-a1b50f6000d3';
const layout = { columns: ['id', 'note'], originalColumns: ['id', 'note', 'other'], writableFields: [1] };
const stamp = dataCompareSelectionStamp('同一表对与筛选', layout, '目标目录');
const insert = (key: string) => ({ after: [key, null] });
const update = (key: string, other: string) => ({ before: [key, '', other], after: [key, null], version: { tid: key } });

describe('重新比较恢复同步勾选', () => {
  it('重排原序号，保留字段范围，并排除未映射目标原值已变化的记录', () => {
    const keep = update('9007199254740993', '隐藏原值'), drop = update('9007199254740994', '旧原值');
    const evidence = captureDataCompareSelection({ snapshotId, selected: [0, 1, 2], updateFields: [
      { rowIndex: 0, fields: [1] }, { rowIndex: 1, fields: [1] },
    ] }, stamp, [keep, drop, insert('b')], layout);
    const restored = restoreDataCompareSelection(evidence, stamp, [insert('a'), insert('b'), { ...keep }, update('9007199254740994', '新原值')]);
    expect(restored).toEqual({ selected: [1, 2], updateFields: [{ rowIndex: 2, fields: [1] }] });
    expect(restoreDataCompareSelection(evidence, dataCompareSelectionStamp('不同筛选', layout, '目标目录'), [keep])).toEqual({ selected: [] });
    expect(restoreDataCompareSelection(evidence, dataCompareSelectionStamp('同一表对与筛选', layout, '新目录'), [keep])).toEqual({ selected: [] });
  });

  it('拒绝重复匹配、版本变化及恢复无效字段选择', () => {
    const row = update('a', '隐藏原值');
    const evidence = captureDataCompareSelection({ snapshotId, selected: [0, 1, 2], updateFields: [{ rowIndex: 2, fields: [0] }] }, stamp,
      [row, insert('b'), update('c', '隐藏原值')], layout);
    const restored = restoreDataCompareSelection(evidence, stamp, [
      { ...row, version: { tid: '不同版本' } }, insert('b'), insert('b'), update('c', '隐藏原值'),
    ]);
    expect(restored).toEqual({ selected: [] });
  });

  it('三个比较入口接受带旧快照的原序号范围，并拒绝重复或越界字段掩码', () => {
    const source = { connectionId: 'left', database: 'main', table: 'a' }, target = { connectionId: 'right', database: 'main', table: 'b' };
    for (const command of ['sqlite.compareData', 'postgres.compareData', 'mysql.compareData'] as const) {
      const options = { source, target, taskId: snapshotId, ...(command === 'sqlite.compareData' ? { filters: [], mode: 'and' } : {}) };
      const previousSelection = { snapshotId, selected: [1, 2], updateFields: [{ rowIndex: 2, fields: [4] }] };
      expect(validateCommand(command, { ...options, previousSelection })).toMatchObject({ previousSelection });
      expect(() => validateCommand(command, { ...options, previousSelection: { ...previousSelection, selected: [1, 1] } })).toThrow();
      expect(() => validateCommand(command, { ...options, previousSelection: { ...previousSelection, selected: [1, 20000] } })).toThrow();
    }
  });
});
