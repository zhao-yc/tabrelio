import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PostgresRecordMatchPreviews } from '../../src/main/postgresRecordMatchPreviews';
import { postgresRecordMatchConfirmation, type PostgresRecordMatchPreviewInput, type PostgresTablePreview } from '../../src/shared/postgresTable';

function fixture() {
  let now = 0;
  const previews = new PostgresRecordMatchPreviews(() => now);
  const document = {}, key = { id: 'a'.repeat(64), name: '目标键', columns: ['c0'] };
  const scope = { connectionId: '连接', database: '目标库', table: '"public"."目标表"', tabId: '原表页', pageToken: randomUUID() };
  const input: PostgresRecordMatchPreviewInput = { ...scope, columns: ['c0'], rows: [[{ mode: 'text', value: '来源原值' }]], conflict: { mode: 'skip-existing', keyId: key.id } };
  const preview: PostgresTablePreview = { previewToken: randomUUID(), statements: ['预览SQL'], counts: { insert: 0, update: 0, delete: 0 },
    recordMatch: { key, rows: 1, mode: input.conflict.mode, confirmation: postgresRecordMatchConfirmation(scope), expiresAt: 30_000 } };
  const apply = { ...scope, previewToken: preview.previewToken, confirmedTarget: postgresRecordMatchConfirmation(scope) };
  return { previews, document, input, preview, apply, expire: () => { now += 30_000; } };
}

describe('PostgreSQL 暂存记录回执的预览归属', () => {
  it('同一文档和原表页只消费一次，拒绝换窗口、库表、确认名称及连接修订', () => {
    const { previews, document, input, preview, apply } = fixture();
    previews.remember(document, 7, input, preview);
    expect(() => previews.take({}, 7, apply)).toThrow();
    expect(() => previews.take(document, 8, apply)).toThrow();
    for (const patch of [{ table: '其它表' }, { pageToken: randomUUID() }, { confirmedTarget: '其它库.其它表' }])
      expect(() => previews.take(document, 7, { ...apply, ...patch })).toThrow();
    const binding = previews.take(document, 7, apply);
    expect(binding).toMatchObject({ table: input.table, rows: 1, mode: 'skip-existing' });
    expect(Object.keys(binding)).not.toContain('key');
    expect(JSON.stringify(binding)).not.toContain('预览SQL');
    expect(JSON.stringify(binding)).not.toContain('来源原值');
    expect(() => previews.take(document, 7, apply)).toThrow();
  });

  it('不登记矛盾回包，迟到释放不动新预览，超时和进程退出使旧能力失效', () => {
    const { previews, document, input, preview, apply, expire } = fixture();
    expect(() => previews.remember(document, 7, input, { ...preview, recordMatch: { ...preview.recordMatch!, rows: 2 } })).toThrow();
    previews.remember(document, 7, input, preview);
    const newer = { ...preview, previewToken: randomUUID() };
    previews.remember(document, 7, input, newer);
    previews.release(document, apply);
    const latest = { ...apply, previewToken: newer.previewToken };
    expect(previews.take(document, 7, latest).token).toBe(newer.previewToken);
    previews.remember(document, 7, input, newer);
    expire();
    expect(() => previews.take(document, 7, latest)).toThrow();
    previews.remember(document, 7, input, { ...newer, recordMatch: { ...newer.recordMatch!, expiresAt: 60_000 } });
    previews.clear();
    expect(() => previews.take(document, 7, latest)).toThrow();
  });
});
