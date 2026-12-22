import { expect, test } from 'vitest';
import type { SqliteIndexesInspectOutput } from '../../src/shared/sqliteIndexes';
import type { SqliteNetworkIndex, SqliteNetworkIndexCatalogue } from '../../src/shared/sqliteNetworkStructure';
import { compareSqliteNetworkIndexes } from '../../src/renderer/sqliteNetworkIndexes';

const local: SqliteIndexesInspectOutput = {
  catalogueId: 'local', expiresAt: '2026-12-23T00:00:00Z', target: { connectionId: 'local', database: 'main', table: 'items' },
  readOnly: false, columns: [{ name: '备注', declaredType: 'TEXT' }, { name: 'amount', declaredType: 'INTEGER' }],
  collations: ['BINARY', 'NOCASE'], indexes: [{ name: 'Owned', unique: true, origin: 'c', partial: false,
    sql: 'CREATE UNIQUE INDEX "Owned" ON "items"("amount")',
    keys: [{ seqno: 0, cid: 1, name: 'amount', desc: false, collation: 'BINARY', key: true }] }],
};
const index = (name: string, field: string): SqliteNetworkIndex => ({ name, unique: false, plain: true, method: 'btree',
  definition: `CREATE INDEX ${name} ON items (${field})`, parts: [{ name: field, order: 'desc' }] });
const remote: SqliteNetworkIndexCatalogue = { fingerprint: '0'.repeat(64), columns: ['label', '备注', 'amount'], indexes: [
  index('by_label', 'label'), index('by_other', '备注'), index('owned', 'label'), index('Dupe', 'label'), index('dupe', 'amount'),
] };
const mapping = [{ source: 'label', target: '备注', key: true }];

test('只用真实字段配对，禁止同名回退抢占目标列及覆盖唯一索引', () => {
  const rows = compareSqliteNetworkIndexes(local, remote, 'target', mapping);
  expect(rows[0]).toMatchObject({ status: 'networkOnly', actions: [
    { kind: 'create', design: { name: 'by_label', unique: false, keys: [{ kind: 'column', name: '备注', order: 'desc' }] } },
  ] });
  expect(rows[1].actions).toBeUndefined();
  for (const row of rows.slice(2)) {
    expect(row.status).toBe('review');
    expect(row.actions).toBeUndefined();
  }
});

test('换向比较仍沿用异名字段，在只读或网络库目标上不签发 SQLite 动作', () => {
  const next = { ...local, indexes: [...local.indexes, { name: 'by_label', unique: false, origin: 'c' as const, partial: false,
    sql: 'CREATE INDEX "by_label" ON "items"("备注" DESC)',
    keys: [{ seqno: 0, cid: 0, name: '备注', desc: true, collation: 'BINARY', key: true }] }] };
  expect(compareSqliteNetworkIndexes(next, remote, 'source', [{ source: '备注', target: 'label', key: true }])[0].status).toBe('same');
  expect(compareSqliteNetworkIndexes({ ...local, readOnly: true }, remote, 'target', mapping).every(row => !row.actions)).toBe(true);
});
