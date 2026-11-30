import { readFile, stat } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MysqlDataTransferStaging } from '../../src/engine/mysqlDataTransferStaging';
import { TableFilteredUpdateSpool } from '../../src/engine/tableFilteredUpdateSpool';
import { readTransferRows, type TransferContext, type TransferTable } from '../../src/engine/mysqlDataTransfer';

vi.mock('../../src/engine/mysqlDataTransfer', () => ({ readTransferRows: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

describe('数据传输的加密分块暂存', () => {
  it('多个分块保留重复行和空值，落盘内容不含原值，任务结束清理私有文件', async () => {
    const create = vi.spyOn(TableFilteredUpdateSpool, 'create');
    const marker = Buffer.from('数据传输加密暂存的测试原值').toString('hex').toUpperCase();
    const rows = Array.from({ length: 107 }, (_, index) => [index === 106 ? '' : marker, null]);
    const summary = { records: rows.length, digest: '测试摘要', bytes: 106 * marker.length + 107 * 16 };
    const reader = vi.mocked(readTransferRows);
    reader.mockImplementationOnce(async (_context, _endpoint, _table, _budget, _digestKey, options) => {
      for (const row of rows) await options!.accept!(row, (row[0]?.length ?? 0) + 16);
      return summary;
    });
    const checkCancelled = vi.fn(), context = { checkCancelled } as unknown as TransferContext;
    const table = { columns: [{ name: 'one' }, { name: 'two' }] } as TransferTable;
    const staging = new MysqlDataTransferStaging();
    let path: string | undefined;
    try {
      expect(await staging.stage(context, { connectionId: 's', database: 'db' }, table, { rows: 1000, bytes: 1024 * 1024 })).toEqual(summary);
      const file = await create.mock.results[0].value;
      path = file.path;
      expect(await readFile(file.path, 'utf8')).not.toContain(marker);
      const read = [];
      for await (const batch of staging.read(0, table, summary, checkCancelled)) read.push(batch);
      expect(read.map(batch => batch.length)).toEqual([100, 7]);
      expect(read.flat()).toEqual(rows);
    } finally {
      await staging.dispose();
    }
    expect(staging.digestKey.every(value => value === 0)).toBe(true);
    expect(path).toBeDefined();
    await expect(stat(path!)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
