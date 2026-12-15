import { Buffer } from 'node:buffer';

export interface DataSyncSqlReviewGroup {
  table: string;
  statements: { sql: string; parameters: readonly unknown[] }[];
}

/** 原始参数保持类型和序号。数据库标识符可含换行，每行都须重新加 SQL 注释前缀。 */
export function dataSyncSqlReviewText(database: string, groups: readonly DataSyncSqlReviewGroup[]): string {
  const comment = (text: string) => text.split(/\r\n|[\r\n\u0085\u2028\u2029]/u).map(line => '-- ' + line).join('\n');
  const parameters = (values: readonly unknown[]) => JSON.stringify(values.map(value => {
    if (Buffer.isBuffer(value)) return { type: 'binary', base64: value.toString('base64') };
    if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0)))
      return { type: 'number', value: Object.is(value, -0) ? '-0' : String(value) };
    return value;
  })).replace(/[\u0085\u2028\u2029]/gu, character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
  return [
    comment('数据同步 SQL 审阅稿'),
    comment('右侧数据库 ' + database),
    comment('参数按占位序号列出。应用内提交时执行实时校验、事务及外键依赖排序。'),
    ...groups.flatMap(group => ['', comment('目标 ' + group.table), ...group.statements.flatMap(statement => [
      comment(statement.sql), comment('绑定参数 ' + parameters(statement.parameters)),
    ])]),
    '',
  ].join('\n');
}
