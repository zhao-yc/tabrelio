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
const remote: SqliteNetworkIndexCatalogue = { fingerprint: '0'.repeat(64), primaryIndexNames: [], columns: ['label', '备注', 'amount'], indexes: [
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

test('SQLite 来源按异名键列生成网络目标动作，并保留受保护的同名索引', () => {
  const named = (name: string): SqliteIndexesInspectOutput['indexes'][number] => ({ name, unique: false, origin: 'c', partial: false,
    sql: `CREATE INDEX "${name}" ON "items"("备注" DESC)`,
    keys: [{ seqno: 0, cid: 0, name: '备注', desc: true, collation: 'BINARY', key: true }] });
  const source = { ...local, readOnly: true, indexes: ['to_add', 'to_replace', 'to_keep'].map(named) };
  const destination = { ...remote, editStamp: 'f'.repeat(64), indexes: [index('to_replace', 'amount'),
    { ...index('to_keep', 'amount'), replacementProtected: true as const }] };
  const rows = compareSqliteNetworkIndexes(source, destination, 'source', [{ source: '备注', target: 'label', key: true }], 'postgresql');
  expect(rows.map(row => row.networkChange)).toEqual([
    { kind: 'replace', name: 'to_replace', unique: false, keys: [{ name: 'label', order: 'desc' }] },
    undefined,
    { kind: 'add', name: 'to_add', unique: false, keys: [{ name: 'label', order: 'desc' }] },
  ]);
  expect(rows.every(row => row.actions === undefined)).toBe(true);
});

test('显式唯一索引可双向同步，同时保护约束索引及唯一性不同的同名索引', () => {
  const owner = local.indexes[0];
  const implicit = { ...owner, name: 'implicit', origin: 'u' as const, sql: null };
  const destination = { ...remote, editStamp: '9'.repeat(64), indexes: [
    { ...index('owned', 'label'), unique: true }, { ...index('new_unique', 'label'), unique: true },
    { ...index('implicit', 'label'), unique: true },
  ] };
  const source = { ...local, indexes: [owner, implicit] };
  const inbound = compareSqliteNetworkIndexes(source, destination, 'target', mapping);
  expect(inbound.slice(0, 2).map(row => row.actions?.at(-1))).toEqual([
    { kind: 'create', design: { name: 'Owned', unique: true, keys: [{ kind: 'column', name: '备注', order: 'desc' }] } },
    { kind: 'create', design: { name: 'new_unique', unique: true, keys: [{ kind: 'column', name: '备注', order: 'desc' }] } },
  ]);
  expect(inbound[2]).toMatchObject({ status: 'review' });
  expect(inbound[2].actions).toBeUndefined();
  const outbound = compareSqliteNetworkIndexes(source, destination, 'source', [{ source: '备注', target: 'label', key: true }], 'postgresql');
  expect(outbound[0].networkChange).toEqual({ kind: 'replace', name: 'owned', unique: true, keys: [{ name: 'amount', order: 'asc' }] });
  expect(outbound[2].networkChange).toBeUndefined();
});

test('两个方向只允许删除来源目录确实缺失的普通索引，保护同名主键、唯一索引及专有属性', () => {
  const named = (name: string): SqliteIndexesInspectOutput['indexes'][number] => ({ ...local.indexes[0], name, unique: false,
    sql: `CREATE INDEX "${name}" ON "items"("amount")` });
  const sourceWithCombos = { ...local, indexes: [...local.indexes, named('extra'), named('pk_remote'),
    { ...named('pk_local'), unique: true, origin: 'pk' as const, sql: null }] };
  const destination = { ...remote, editStamp: '5'.repeat(64), primaryIndexNames: ['PK_Remote'], indexes: [index('extra_remote', 'label'),
    index('PK_Local', 'amount'), { ...index('special_remote', 'amount'), replacementProtected: true as const },
    { ...index('unique_remote', 'amount'), unique: true }] };
  const inbound = compareSqliteNetworkIndexes(sourceWithCombos, destination, 'target', mapping);
  expect(inbound.filter(row => row.actions?.some(action => action.kind === 'drop')).map(row => row.actions))
    .toEqual([[{ kind: 'drop', name: 'extra' }]]);
  expect(inbound.find(row => row.sqlite?.name === 'pk_remote')).toMatchObject({ status: 'review' });
  const outbound = compareSqliteNetworkIndexes(sourceWithCombos, destination, 'source', [{ source: '备注', target: 'label', key: true }], 'postgresql');
  expect(outbound.flatMap(row => row.networkChange?.kind === 'drop' ? [row.networkChange] : []))
    .toEqual([{ kind: 'drop', name: 'extra_remote' }]);
  expect(outbound.find(row => row.network?.name === 'PK_Local')).toMatchObject({ status: 'review' });
});
