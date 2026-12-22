import { describe, expect, it } from 'vitest';
import { committedTransferReview, confirmedNetworkCreation, existingTransferReview, transferReviewCurrent,
  networkCreatedReview, sqliteCreatedReview } from '../../src/renderer/sqliteTransferReview';
import { sqliteOutboundTransferConfigurationSchema } from '../../src/shared/sqliteOutboundTransferProfiles';
import { sqliteNetworkImportConfigurationSchema } from '../../src/shared/sqliteNetworkImportProfiles';
import { dataCompareMappingLimit } from '../../src/shared/dataCompareMapping';
import { sqliteMysqlCreatePreviewSchema } from '../../src/shared/sqliteMysqlTableCreate';
import { sqliteNetworkCompareSchema } from '../../src/shared/sqliteNetworkCompare';
import { sqlitePostgresCreateConfirmation, sqlitePostgresCreatePreviewSchema } from '../../src/shared/sqlitePostgresTableCreate';
import type { SqliteDatabaseTableDraft, SqliteTableCreatePreviewOutput } from '../../src/shared/sqliteTableCreate';

const versions = { sqlite: 2, network: 4 };
const integer = { column: 'flag', operator: 'eq', value: { kind: 'integer', value: '9223372036854775807' } };
const request = {
  taskId: '04def0e9-0682-421a-90df-00d294ae8273', mode: 'data', connectionId: 'remote', database: 'db',
  source: { connectionId: 'local', table: 'source', mode: 'or', filters: [integer, { ...integer, enabled: false }] },
  columns: [{ source: 'id', name: 'new_id' }, { source: 'label', name: 'note' }, { source: 'sort', name: 'new_sort' }],
  primaryKey: ['new_sort', 'new_id'],
};
const mysql = sqliteMysqlCreatePreviewSchema.parse({ ...request, table: 'New_Table' });
const preview = { confirmation: 'db.new_table', records: 0 };
const draft: SqliteDatabaseTableDraft = {
  name: 'copy', mode: 'data', source: { family: 'mysql', connectionId: 'remote', database: 'db', table: 'orders',
    filter: { table: 'orders', filterMode: 'all', group: { mode: 'all', children: [0, { mode: 'any', children: [1, 2] }] },
      filters: ['1', '2', '3'].map(value => ({ column: 'picked', operator: '=' as const, value })) } },
  fields: [{ source: 'memo', target: '备注' }, { source: 'id', target: '编号', primary: true }],
};
const local: SqliteTableCreatePreviewOutput = {
  previewId: 'ticket', target: { database: 'main', connectionId: 'local', table: 'copy' }, confirmation: 'main.copy',
  expiresAt: '2030-01-01T00:00:00Z', sql: ['CREATE TABLE copy (编号 INTEGER PRIMARY KEY, 备注 TEXT)'],
  warnings: [], databaseTransfer: { rows: 0 },
};

describe('已有表跨库传输后的只读核对草稿', () => {
  const outgoing = sqliteOutboundTransferConfigurationSchema.parse({
    dialect: 'postgresql', source: { ...request.source, database: 'main' },
    target: { connectionId: 'remote', database: 'db', table: '"sales"."north.orders"' },
    mapping: request.columns.map(column => ({ source: column.source, target: column.name })),
  });
  const incoming = sqliteNetworkImportConfigurationSchema.parse({ source: draft.source, target: local.target,
    mapping: [{ source: 'memo', target: '备注', kind: 'text' }, { source: 'id', target: '编号', kind: 'integer' }] });

  it('使用确认时的联合唯一键顺序和来源筛选，跳过的记录只计入快照', () => {
    const review = existingTransferReview({ ...outgoing, conflict: { mode: 'skip-existing',
      key: { name: 'unq', columns: ['new_sort', 'note'] } } }, 5, versions, ['new_id'])!;
    expect(review.pair.network).toEqual(outgoing.target);
    expect(review.keysFrom).toBe('sqlite');
    expect(review.mapping.map(item => [item.source, item.target, item.key])).toEqual([
      ['sort', 'new_sort', true], ['label', 'note', true], ['id', 'new_id', false],
    ]);
    expect(review.filters).toEqual({ sqlite: { filters: [integer], mode: 'or' } });
    const counts = { inserted: 2, skippedExisting: 3, skippedMissing: 0, matchedUpdates: 0 };
    expect(committedTransferReview(review, 2, counts)).toMatchObject({ affected: 2, rows: 5, fields: 3 });
    expect(committedTransferReview(review, 5)).toBeUndefined();
    expect(committedTransferReview(review, 5, counts)).toBeUndefined();
    expect(committedTransferReview(review, 2, { ...counts, skippedExisting: 2 })).toBeUndefined();
    expect(committedTransferReview(review, 2, { ...counts, inserted: 1, matchedUpdates: 1 })).toBeUndefined();
  });

  it('反向只使用网络库的分组，保留筛选专用列，按所选 SQLite 唯一键核对', () => {
    const next = existingTransferReview({ ...incoming, conflict: { mode: 'update-existing',
      key: { id: 'unique:u', name: 'u', parts: [{ name: '备注', collation: 'NOCASE' }] } } }, 3, versions, ['编号'])!;
    const review = committedTransferReview(next, 0, { inserted: 0, matchedUpdates: 0, skippedExisting: 0, skippedMissing: 3 })!;
    expect(review.mapping).toEqual([{ source: 'memo', target: '备注', key: true }, { source: 'id', target: '编号', key: false }]);
    expect(review.keysFrom).toBe('network');
    expect(review.filters?.network?.group).toEqual(draft.source.filter?.group);
    expect(review.pair).toEqual({ sqliteSide: 'target', network: { family: 'mysql', connectionId: 'remote',
      database: 'db', table: 'orders' }, sqlite: local.target });
    expect(sqliteNetworkCompareSchema.safeParse({ ...review.pair, taskId: 'review', keysFrom: review.keysFrom,
      mapping: review.mapping, filters: review.filters }).success).toBe(true);
    expect(transferReviewCurrent(review, { local: 3, remote: 4 })).toBe(false);
    expect(transferReviewCurrent(review, { local: 2, remote: 5 })).toBe(false);
  });

  it('只勾选完整主键，拒绝重复来源、未配对的冲突键以及不一致的追加回执', () => {
    const review = existingTransferReview(incoming, 3, versions, ['编号', '分区'])!;
    expect(review.mapping.every(field => !field.key)).toBe(true);
    expect(committedTransferReview(review, 2)).toBeUndefined();
    expect(committedTransferReview(review, 3)?.affected).toBe(3);
    expect(existingTransferReview({ ...incoming, mapping: [...incoming.mapping,
      { source: 'memo', target: '另一个备注', kind: 'text' }] }, 3, versions)).toBeUndefined();
    expect(existingTransferReview({ ...outgoing, conflict: { mode: 'upsert',
      key: { name: 'unq', columns: ['absent'] } } }, 3, versions, ['new_id'])).toBeUndefined();
    const mysql = existingTransferReview({ ...outgoing, dialect: 'mysql', target: { ...outgoing.target, table: 'items' } },
      3, versions, ['new_sort', 'new_id'])!;
    expect(mysql.mapping.filter(field => field.key).map(field => field.source)).toEqual(['sort', 'id']);
    expect(mysql.pair.network).toMatchObject({ family: 'mysql', table: 'items' });
  });
});

describe('跨库新表传输后的只读核对草稿', () => {
  it('按目标联合主键顺序配对，保留带引号的完整名称和 SQLite 精确筛选值', () => {
    const pg = sqlitePostgresCreatePreviewSchema.parse({ ...request, schema: 'a.b', name: 'item"name' });
    const confirmation = sqlitePostgresCreateConfirmation(pg.schema, pg.name);
    const review = networkCreatedReview(pg, { confirmation, records: 7 }, versions)!;
    expect(review.pair).toEqual({ sqliteSide: 'source', sqlite: { connectionId: 'local', database: 'main', table: 'source' },
      network: { connectionId: 'remote', database: 'db', table: '"a.b"."item""name"' } });
    expect(review.mapping).toEqual([
      { source: 'sort', target: 'new_sort', key: true }, { source: 'id', target: 'new_id', key: true },
      { source: 'label', target: 'note', key: false },
    ]);
    expect(review.filters).toEqual({ sqlite: { filters: [integer], mode: 'or' } });
    expect(sqliteNetworkCompareSchema.safeParse({ ...review.pair, taskId: 'test', mapping: review.mapping, filters: review.filters }).success).toBe(true);
    expect(networkCreatedReview(pg, preview, versions)).toBeUndefined();
  });

  it('允许服务器规范化 MySQL 名称和零行提交，拒绝表、计数、状态或任一连接改变', () => {
    const review = networkCreatedReview(mysql, preview, versions)!;
    const committed = { outcome: 'committed' as const, table: 'new_table', message: '成功', copiedRows: '0' };
    expect(confirmedNetworkCreation(review, committed)).toBe(true);
    for (const outcome of ['notSent', 'unknown', 'rolledBack', 'notPublished', 'publishedUnverified'] as const) {
      expect(confirmedNetworkCreation(review, { ...committed, outcome })).toBe(false);
    }
    for (const change of [{ table: 'other' }, { copiedRows: '1' }, { copiedRows: undefined }]) {
      expect(confirmedNetworkCreation(review, { ...committed, ...change })).toBe(false);
    }
    expect(transferReviewCurrent(review, { local: 2, remote: 4 })).toBe(true);
    expect(transferReviewCurrent(review, { local: 3, remote: 4 })).toBe(false);
    expect(transferReviewCurrent(review, { local: 2, remote: 5 })).toBe(false);
    for (const confirmation of ['other.new_table', 'db.other']) {
      expect(networkCreatedReview(mysql, { confirmation, records: 0 }, versions)).toBeUndefined();
    }
  });

  it('迁入 SQLite 保留来源的分组和筛选专用列，草稿不含预览令牌或 SQL', () => {
    const review = sqliteCreatedReview(draft, local, versions)!;
    expect(review).toEqual({ versions, rows: 0, fields: 2, pair: { sqliteSide: 'target', sqlite: local.target,
      network: { connectionId: 'remote', database: 'db', table: 'orders', family: 'mysql' } },
      mapping: [{ source: 'id', target: '编号', key: true }, { source: 'memo', target: '备注', key: false }],
      filters: { network: { mode: 'all', group: draft.source.filter?.group,
        rules: ['1', '2', '3'].map(value => ({ column: 'picked', operator: '=', value })) } } });
    expect(sqliteNetworkCompareSchema.safeParse({ ...review.pair, taskId: 'test', mapping: review.mapping, filters: review.filters }).success).toBe(true);
  });

  it('PostgreSQL 来源全部停用时不传筛选，新表没有主键时禁止直接执行', () => {
    const review = sqliteCreatedReview({ ...draft, fields: [{ source: 'memo', target: '备注' }],
      source: { connectionId: 'remote', database: 'db', table: '"public"."orders"',
        filter: { mode: 'any', rules: [{ column: 'id', operator: '=', value: '1', enabled: false }] } } }, local, versions)!;
    expect(review.mapping).toEqual([{ source: 'memo', target: '备注', key: false }]);
    expect(review.filters).toBeUndefined();
    expect(sqliteNetworkCompareSchema.safeParse({ ...review.pair, taskId: 'test', mapping: review.mapping }).success).toBe(false);
  });

  it('超出比较字段上限只带完整键，无键宽表须自行配对', () => {
    const columns = Array.from({ length: dataCompareMappingLimit }, (_, i) => ({ name: 'n' + i, source: 's' + i }));
    const wide = { ...mysql, columns: [...columns, ...mysql.columns] };
    expect(networkCreatedReview({ ...mysql, columns, primaryKey: [] }, preview, versions)?.mapping).toHaveLength(dataCompareMappingLimit);
    const review = networkCreatedReview(wide, preview, versions)!;
    expect(review.fields).toBe(columns.length + 3);
    expect(review.mapping.map(item => item.target)).toEqual(mysql.primaryKey);
    expect(networkCreatedReview({ ...wide, primaryKey: [] }, preview, versions)?.mapping).toEqual([]);
    expect(networkCreatedReview({ ...wide, primaryKey: ['missing'] }, preview, versions)).toBeUndefined();
  });

  it('仅结构、未确认行数、无映射或目标不符时不提供入口', () => {
    expect(networkCreatedReview({ ...mysql, mode: 'structure' }, preview, versions)).toBeUndefined();
    expect(networkCreatedReview(mysql, { ...preview, records: -1 }, versions)).toBeUndefined();
    expect(sqliteCreatedReview({ ...draft, mode: 'structure' }, local, versions)).toBeUndefined();
    expect(sqliteCreatedReview({ ...draft, fields: undefined }, local, versions)).toBeUndefined();
    expect(sqliteCreatedReview({ ...draft, name: 'other' }, local, versions)).toBeUndefined();
    expect(sqliteCreatedReview(draft, { ...local, databaseTransfer: { rows: null } }, versions)).toBeUndefined();
    expect(sqliteCreatedReview(draft, { ...local, databaseTransfer: undefined }, versions)).toBeUndefined();
  });
});
