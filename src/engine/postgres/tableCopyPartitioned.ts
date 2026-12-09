import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresTableCopyInput } from '../../shared/postgresTableCopy';
import type { PostgresConnection } from './connection';
import { readPostgresCopyRelation } from './tableCopy';
import { preparePostgresTransferCreate } from './tableTransferCreate';

/** 分区树沿用新建传输的目录计划。表内数据由同库服务器快照读写，无需经过客户端。 */
export async function preparePostgresPartitionCopy(connection: PostgresConnection, input: PostgresTableCopyInput,
  original: Awaited<ReturnType<typeof readPostgresCopyRelation>>) {
  const { schema, name } = postgresRelationName(input.source);
  const source = quote(schema) + '.' + quote(name), table = quote(input.schema) + '.' + quote(input.name);
  const data = input.mode === 'data';
  const lock = 'LOCK TABLE ' + source + ' IN ACCESS SHARE MODE';
  const compile = (current: PostgresConnection) =>
    preparePostgresTransferCreate(current, current, source, original.oid, table, data, () => {}, { copy: input });
  const plan = await compile(connection);
  if (!plan.verifySourcePartitions) throw Error('来源分区父表已变化');
  const writable = plan.columns.filter(column => !column.generation).map(column => quote(column.name));
  if (data && !writable.length) throw Error('来源没有可复制的基础字段');
  const fields = writable.join(', ');
  const override = plan.columns.some(column => column.identity) ? ' OVERRIDING SYSTEM VALUE' : '';
  const statements = [...plan.beforeData, ...(data ? [
    'SET LOCAL row_security = off', `INSERT INTO ${table} (${fields})${override} SELECT ${fields} FROM ${source}`,
  ] : []), ...plan.afterData, ...plan.foreignSql, ...plan.triggerSql, ...plan.advance, ...plan.policySql];
  if (Buffer.byteLength(statements.join(';\n')) > 2 * 1024 * 1024) throw Error('分区复制预览超过 2 MiB');
  let executing: typeof plan | undefined;
  return {
    table, lock, statements, preparedStamp: plan.schemaOid, readCommitted: true as const, protocol: 'extended' as const,
    statementTimeout: '120s' as const, success: 'PostgreSQL 分区表副本已确认创建',
    commands: statements.map(statement => statement.startsWith('WITH ') ? { tag: 'SELECT', rows: 1 } : { tag: statement.split(' ', 1)[0] }),
    async preflight(current: PostgresConnection) {
      const relation = await readPostgresCopyRelation(current, input);
      if (relation.oid !== original.oid || relation.stamp !== original.stamp || relation.kind !== 'p')
        throw Error('来源表结构已变化，请重新预览');
      const actual = await compile(current);
      if (actual.stamp !== plan.stamp) throw Error('来源分区或目标目录已变化，请重新预览');
      executing = actual;
      return actual.schemaOid;
    },
    async verify(current: PostgresConnection, _schemaOid: string, insertedRows?: number) {
      if (!executing) throw Error('复制目录预检未完成');
      await executing.verify();
      await executing.verifyPolicies();
      if (data) {
        const count = await current.query('SELECT pg_catalog.count(*)::text FROM ' + table, undefined, { rows: 1, bytes: 4096 });
        if (!Number.isSafeInteger(insertedRows) || count.rows[0]?.c0 !== String(insertedRows))
          throw Error('实际分区副本行数与服务器插入回执不同，未提交');
      }
      const relation = await readPostgresCopyRelation(current, input);
      if (relation.oid !== original.oid || relation.stamp !== original.stamp || relation.kind !== 'p')
        throw Error('来源表结构在复制期间变化，未提交');
      await executing.verifySourcePartitions?.();
    },
  };
}
