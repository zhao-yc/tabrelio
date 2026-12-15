import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { dataSyncSqlReviewSchema } from '../../src/shared/dataSyncSqlReview';
import { dataSyncSqlReviewText } from '../../src/shared/dataSyncSqlReviewText';

describe('数据同步 SQL 审阅稿', () => {
  it('只接收预览编号和当前批次的唯一记录序号', () => {
    const single = { mode: 'single', family: 'sqlite', previewId: randomUUID() };
    const batch = { ...single, mode: 'batch', family: 'postgres', selected: [1999, 0] };
    expect(dataSyncSqlReviewSchema.parse(single)).toEqual(single);
    expect(dataSyncSqlReviewSchema.parse(batch)).toEqual(batch);
    for (const input of [
      { ...single, sql: 'DELETE FROM target' }, { ...single, path: '/tmp/review.sql' },
      { ...single, selected: [0] }, { ...batch, selected: [] }, { ...batch, selected: [0, 0] },
      { ...batch, selected: [2000] }, { ...batch, selected: Array.from({ length: 101 }, (_, index) => index) },
    ]) expect(dataSyncSqlReviewSchema.safeParse(input).success).toBe(false);
  });

  it('注释多行标识符并保留二进制、整数与空值的绑定顺序', () => {
    const script = dataSyncSqlReviewText('右侧\r\n名称', [{ table: 'main.多\u2028行', statements: [{
      sql: 'INSERT INTO "多\n行" VALUES ($1, $2, $3, $4, $5)',
      parameters: ['9223372036854775807', Buffer.from([0, 255]), null, { type: 'integer', value: '-9223372036854775808' }, '多\n行\u2029值'],
    }] }]);
    expect(script).toContain('-- INSERT INTO "多\n-- 行" VALUES');
    expect(script).toContain('-- 右侧数据库 右侧\n-- 名称');
    expect(script).toContain('-- 目标 main.多\n-- 行');
    expect(script.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
    const parameters = script.split('\n').find(line => line.startsWith('-- 绑定参数 '));
    expect(parameters).toBeDefined();
    expect(JSON.parse(parameters!.slice('-- 绑定参数 '.length))).toEqual([
      '9223372036854775807', { type: 'binary', base64: 'AP8=' }, null,
      { type: 'integer', value: '-9223372036854775808' }, '多\n行\u2029值',
    ]);
  });
});
