import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { dataSyncSqlReviewSchema } from '../../src/shared/dataSyncSqlReview';
import { dataSyncSqlReviewText } from '../../src/shared/dataSyncSqlReviewText';
import { crossSyncReviewGroups } from '../../src/engine/crossEngineCompareSync';

describe('数据同步 SQL 审阅稿', () => {
  it('只接收预览编号和当前批次的唯一记录序号', () => {
    const single = { mode: 'single', family: 'sqlite', previewId: randomUUID() };
    const batch = { ...single, mode: 'batch', family: 'postgres', selected: [1999, 0] };
    const cross = { mode: 'cross-engine', previewId: randomUUID() };
    expect(dataSyncSqlReviewSchema.parse(single)).toEqual(single);
    expect(dataSyncSqlReviewSchema.parse(batch)).toEqual(batch);
    expect(dataSyncSqlReviewSchema.parse(cross)).toEqual(cross);
    for (const input of [
      { ...single, sql: 'DELETE FROM target' }, { ...single, path: '/tmp/review.sql' },
      { ...single, selected: [0] }, { ...batch, selected: [] }, { ...batch, selected: [0, 0] },
      { ...batch, selected: [2000] }, { ...batch, selected: Array.from({ length: 101 }, (_, index) => index) },
      { ...cross, reverse: true }, { ...cross, selected: [0] }, { ...cross, owner: '另一个文档' },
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

  it('按批次依赖顺序列出跨库增删改，并保留 PostgreSQL COPY 文本的字节', () => {
    const copyText = ['9007199254740993\t\\\\x00ff\t\\N\t多\\n行\n', '2\t\t\\\\N\t值\u2028\n'];
    const command = (sql: string) => ({ sql, parameters: [] });
    const groups = crossSyncReviewGroups([
      { table: '子表', preparation: [{ ...command('COPY 临时子表 FROM STDIN'), copyText }], deletes: [command('删除子表')], writes: [command('写入子表')] },
      { table: '父表', deletes: [command('删除父表')], writes: [command('写入父表')] },
    ], [1, 0]);
    expect(groups.map(group => group.table)).toEqual(['暂存 · 子表', '删除 · 子表', '删除 · 父表', '写入 · 父表', '写入 · 子表']);
    const script = dataSyncSqlReviewText('PostgreSQL 库', groups, 'MariaDB\n库');
    expect(script).toContain('-- 跨库同步方向 MariaDB\n-- 库 → PostgreSQL 库');
    expect(script.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
    const line = script.split('\n').find(line => line.startsWith('-- COPY 文本 ['));
    expect(JSON.parse(line!.slice('-- COPY 文本 '.length))).toEqual(copyText);
  });
});
