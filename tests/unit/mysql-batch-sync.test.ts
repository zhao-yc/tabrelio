import { describe, expect, it, vi } from 'vitest';
import { validateCommand } from '../../src/shared/validation';
import { MysqlCompareBudgetError, readMysqlCompareKeys, type MysqlCompareContext } from '../../src/engine/mysqlCompareRows';

const request = {
  source: { connectionId: 'mysql', database: 'db' },
  target: { connectionId: 'mariadb', database: 'db' },
  taskId: '31f0759b-9e09-4eb3-ac92-a1b50f6000d3',
  pairs: [{ source: 'a', target: 'x.y' }, { source: 'b', target: 'y' }],
  actions: ['insert', 'update'],
};

describe('MySQL／MariaDB 多表同步合同', () => {
  it('限定一个右侧库，允许目录中带点号的原始表名', () => {
    expect(validateCommand('mysql.compareData.batchPreview', request)).toEqual(request);
    expect(validateCommand('mysql.compareData.batchPreview', { ...request, target: request.source })).toBeDefined();
    const mapped = { ...request, pairs: [{ ...request.pairs[0], mapping: [
      { source: 'code', target: 'identifier', key: true }, { source: 'raw', target: 'payload', key: false },
    ] }, request.pairs[1]] };
    expect(validateCommand('mysql.compareData.batchPreview', mapped)).toEqual(mapped);
    const single = { ...mapped, pairs: [mapped.pairs[0]] };
    expect(validateCommand('mysql.compareData.batchPreview', single)).toEqual(single);
  });

  it('拒绝来源目标重叠、重复操作以及注入的同步范围', () => {
    for (const input of [
      { ...request, target: { ...request.target, table: 'x.y' } },
      { ...request, pairs: [request.pairs[0], { source: 'b', target: 'x.y' }] },
      { ...request, target: request.source, pairs: [request.pairs[0], { source: 'b', target: 'a' }] },
      { ...request, pairs: [{ ...request.pairs[0], mapping: [] }, request.pairs[1]] },
      { ...request, pairs: [] },
      { ...request, actions: ['delete', 'delete'] },
      { ...request, owner: '伪造窗口' },
    ]) expect(() => validateCommand('mysql.compareData.batchPreview', input)).toThrow();
    const apply = { taskId: request.taskId, previewId: request.taskId, confirmation: '`db`.`x.y` 等 2 张表' };
    expect(validateCommand('mysql.compareData.batchApply', apply)).toEqual(apply);
    expect(() => validateCommand('mysql.compareData.batchApply', { ...apply, target: request.target })).toThrow();
  });
});

describe('MySQL／MariaDB 按键回读', () => {
  it('分批回读共享字节预算，并把原行字节和列名一起计入', async () => {
    const columns = [{ name: 'id', type: 'int' }, { name: 'note', type: 'longtext' }];
    const keys = new Map(Array.from({ length: 129 }, (_, id) => [JSON.stringify([id]), [id]]));
    const note = 'x'.repeat(4 * 1024 * 1024);
    const page = vi.fn().mockResolvedValueOnce({ columns, rows: [{ id: 0, note }], hasMore: false })
      .mockResolvedValueOnce({ columns, rows: [{ id: 128, note }], hasMore: false });
    const context = { page, commandStarted: () => () => {}, checkCancelled: () => {} } as unknown as MysqlCompareContext;
    await expect(readMysqlCompareKeys(context, { ...request.target, table: 'items' }, columns, ['id'], keys))
      .rejects.toBeInstanceOf(MysqlCompareBudgetError);
    expect(page.mock.calls.map(([sql, params]) => [sql.match(/LIMIT \d+$/)?.[0], params.length])).toEqual([
      ['LIMIT 10001', 128], ['LIMIT 10000', 1],
    ]);
  });
});
