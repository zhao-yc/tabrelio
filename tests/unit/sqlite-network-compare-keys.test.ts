import { describe, expect, it, vi } from 'vitest';
import { readSqliteNetworkKeyScope, sqliteNetworkKeyPart } from '../../src/engine/sqliteNetworkCompareKeys';
import type { DataRow } from '../../src/shared/contracts';
import type { SqliteTableImportSourceKind } from '../../src/shared/sqliteTableImport';

const where = ' WHERE amount > 0';
const definition = { sourceColumns: ['number', 'label', 'amount'], kinds: ['real', 'text', 'integer'] as SqliteTableImportSourceKind[] };
const parts = [sqliteNetworkKeyPart('real', '`number`', 'mysql'), sqliteNetworkKeyPart('text', 'CAST(HEX(`label`) AS BINARY)', 'mysql')];
const negativeZero = { number: '-0', label: "北京'\0", amount: '2' };
const positiveZero = { ...negativeZero, number: '0', amount: '-1' };
const targetKey = { number: '3.5', label: '目标筛选键', amount: '0' };

function sourceRows(filtered: DataRow[], matched: DataRow[]) {
  return vi.fn(async (condition: string, _remaining: { rows: number; bytes: number }, accept: (row: DataRow) => void | Promise<void>) => {
    const rows = condition === where ? filtered : matched;
    for (const row of rows) await accept(row);
    return { rows: rows.length, bytes: 100 * rows.length };
  });
}

describe('SQLite 跨库筛选键回查', () => {
  it('合并两侧命中键，并用转换后的完整键排除 SQL 数值比较纳入的正零', async () => {
    const read = sourceRows([negativeZero], [negativeZero, positiveZero, targetKey]);
    const result = await readSqliteNetworkKeyScope({ columns: ['number', 'label'], keys: [[{ type: 'real', value: '3.5' }, targetKey.label]] },
      definition, parts, where, read, () => {});
    expect(result).toEqual([
      [{ type: 'real', value: '-0' }, negativeZero.label, { type: 'integer', value: '2' }],
      [{ type: 'real', value: '3.5' }, targetKey.label, { type: 'integer', value: '0' }],
    ]);
    expect(read.mock.calls[1][0]).toContain(Buffer.from(negativeZero.label).toString('hex').toUpperCase());
    expect(read.mock.calls[1][0]).not.toContain(negativeZero.label);
  });

  it('筛选外出现重键或同一快照的回查值不一致时拒绝结果', async () => {
    const lookup = { columns: ['number', 'label'], keys: [] };
    const changed = { ...negativeZero, amount: '-1' };
    await expect(readSqliteNetworkKeyScope(lookup, definition, parts, where, sourceRows([negativeZero], [negativeZero, changed]), () => {}))
      .rejects.toThrow('匹配键有重复值');
    await expect(readSqliteNetworkKeyScope(lookup, definition, parts, where, sourceRows([negativeZero], [changed]), () => {}))
      .rejects.toThrow('回查的原值不一致');
  });
});
