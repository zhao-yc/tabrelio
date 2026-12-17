import { describe, expect, it } from 'vitest';
import { dataCompareBatchConfigurationSchema } from '../../src/shared/dataCompareBatch';
import { postgresTransferReviewScope, postgresTransferredTableComparison, transferFieldPairs } from '../../src/renderer/transferDataCompare';
import { postgresDataCompareSchema } from '../../src/shared/postgresDataCompare';
import { dataTransferReceiptSchema } from '../../src/shared/dataTransferReceipt';
import { bindTransferReceiptReview, transferReceiptReview } from '../../src/renderer/transferReceiptReview';
import { collectSqliteComparisonValues } from '../../src/engine/sqliteTransferSnapshot';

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

describe('从任务中心回执重新核对传输表', () => {
  const mysql = { id: 'left', name: '改名后的连接', dialect: 'mysql' as const, group: '', color: '', host: 'localhost', port: 3306, user: 'test' };
  const mariadb = { ...mysql, id: 'right', dialect: 'mariadb' as const };
  const receipt = dataTransferReceiptSchema.parse({ kind: 'mysql-family', outcome: 'completed', dataOutcome: 'committed',
    source: { connection: '原来源', database: 'before', dialect: 'mysql' },
    target: { connection: '原目标', database: 'after', dialect: 'mariadb' },
    tables: [
      { name: 'archive', sourceName: 'orders', structure: 'created', rows: 6 },
      { name: 'empty', structure: 'existing', rows: 0 },
      { name: 'structure_only', structure: 'created', rows: null },
      { name: 'summary', kind: 'view', structure: 'created', rows: null },
      { name: 'unverified', structure: 'unverified', rows: 4 },
    ] });

  it('恢复已提交的异名和零行表对，要求按原方言显式绑定当前连接', () => {
    const review = transferReceiptReview(receipt)!;
    expect(bindTransferReceiptReview(review, mysql, mariadb)).toEqual({ family: 'mysql',
      source: { connectionId: 'left', database: 'before' }, target: { connectionId: 'right', database: 'after' },
      pairs: [{ source: 'orders', target: 'archive' }, { source: 'empty', target: 'empty' }],
    });
    expect(bindTransferReceiptReview(review, mariadb, mysql)).toBeUndefined();
    expect(bindTransferReceiptReview(review, mysql, { ...mariadb, pendingFiles: ['tlsCa'] })).toBeUndefined();
    expect(transferReceiptReview({ ...receipt, outcome: 'unknown' })).toBeUndefined();
    expect(transferReceiptReview({ ...receipt, tables: receipt.tables.filter(table => table.rows === null) })).toBeUndefined();
  });

  it('保留 PostgreSQL 限定名称，允许同库异名表但拦截表与自身比较', () => {
    const postgres = { ...mysql, dialect: 'postgresql' as const };
    const endpoint = { connection: '原配置', database: 'store', dialect: 'postgresql' as const };
    const pg = dataTransferReceiptSchema.parse({ kind: 'postgresql-single', outcome: 'completed', source: endpoint, target: endpoint,
      tables: [{ name: '"a.b"."to"', sourceName: 'orders', structure: 'existing', rows: 1 }] });
    expect(bindTransferReceiptReview(transferReceiptReview(pg)!, postgres, postgres)).toMatchObject({
      pairs: [{ source: '"public"."orders"', target: '"a.b"."to"' }],
    });
    const self = { ...pg, tables: [{ ...pg.tables[0], name: '"public"."orders"' }] };
    expect(bindTransferReceiptReview(transferReceiptReview(self)!, postgres, postgres)).toBeUndefined();
  });

  it('跨引擎保留明确的异名表和数据零行回执，跳过身份或数据范围不明确的旧记录', () => {
    const postgres = { ...mysql, id: 'pg', dialect: 'postgresql' as const };
    const cross = dataTransferReceiptSchema.parse({ kind: 'cross-engine', outcome: 'completed',
      source: { ...receipt.source, dialect: 'postgresql' }, target: receipt.target,
      tables: [
        { name: 'archive', sourceName: '"Ops"."orders"', structure: 'created', rows: 6 },
        { name: 'empty', sourceName: 'empty', structure: 'created', content: 'all', rows: 0 },
        { name: 'ambiguous', sourceName: 'old', structure: 'created', rows: 0 },
        { name: 'structure_only', sourceName: 'shape', structure: 'created', content: 'schema', rows: null },
        { name: 'missing_source', structure: 'existing', rows: 4 },
      ] });
    const review = transferReceiptReview(cross)!;
    expect(bindTransferReceiptReview(review, postgres, mariadb)).toEqual({
      source: { connectionId: 'pg', database: 'before' }, target: { connectionId: 'right', database: 'after' },
      tables: [{ source: '"Ops"."orders"', target: 'archive' }, { source: '"public"."empty"', target: 'empty' }],
    });
    const reverse = { ...cross, source: cross.target, target: cross.source,
      tables: [{ name: '"Ops"."orders"', sourceName: 'archive', structure: 'existing' as const, rows: 3 }] };
    expect(bindTransferReceiptReview(transferReceiptReview(reverse)!, mariadb, postgres)).toMatchObject({
      direction: 'mysql-to-postgres', tables: [{ source: 'archive', target: '"Ops"."orders"' }],
    });
  });

  it('重新绑定 SQLite 与网络库时保留方向、库名和原始异名对象', () => {
    const sqlite = { id: 'file', name: 'SQLite', dialect: 'sqlite' as const, group: '', color: '', sqlite: { readOnly: true, busyTimeoutMs: 1000 } };
    const postgres = { ...mysql, id: 'pg', dialect: 'postgresql' as const };
    const cross = dataTransferReceiptSchema.parse({ kind: 'cross-engine', outcome: 'completed',
      source: { ...receipt.source, dialect: 'postgresql' }, target: { connection: '本地', database: 'main', dialect: 'sqlite' },
      tables: [{ name: '本地归档', sourceName: '"Ops"."orders"', structure: 'created', rows: 0 }],
    });
    expect(bindTransferReceiptReview(transferReceiptReview(cross)!, postgres, sqlite)).toEqual({
      sqliteSide: 'target', sqlite: { connectionId: 'file', database: 'main', table: '本地归档' },
      network: { connectionId: 'pg', database: 'before', table: '"Ops"."orders"' },
    });
    const toMysql = { ...cross, kind: 'sqlite-mysql-create' as const, source: cross.target, target: receipt.target,
      tables: [{ ...cross.tables[0], name: 'orders', sourceName: '本地归档', rows: 2 }] };
    expect(bindTransferReceiptReview(transferReceiptReview(toMysql)!, sqlite, mariadb)).toEqual({
      sqliteSide: 'source', sqlite: { connectionId: 'file', database: 'main', table: '本地归档' },
      network: { connectionId: 'right', database: 'after', table: 'orders', family: 'mysql' },
    });
    expect(transferReceiptReview({ ...cross, tables: [{ ...cross.tables[0], sourceName: undefined }] })).toBeUndefined();
  });
});

it('网络快照的选定字段按 SQLite 存储类型投影，精确值不经隐式数值转换', () => {
  const rows = collectSqliteComparisonValues(['id', 'money', 'data', 'reading', 'active'], ['integer', 'text', 'blob-hex', 'real', 'boolean']);
  rows.append({ id: '9007199254740993', money: '1234567890123456.123456789012', data: '00ff', reading: '-0', active: 'true' });
  expect(rows.values).toEqual([[{ type: 'integer', value: '9007199254740993' }, '1234567890123456.123456789012',
    { type: 'binary', base64: 'AP8=' }, { type: 'real', value: '-0' }, { type: 'integer', value: '1' }]]);
  expect(() => rows.append({ id: '9223372036854775808' })).toThrow('无法精确表示');
  expect(rows.values).toHaveLength(1);
});
