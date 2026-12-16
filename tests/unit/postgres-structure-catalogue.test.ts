import { expect, it, vi } from 'vitest';
import type { PostgresConnection } from '../../src/engine/postgres/connection';
import { readPostgresStructureCatalogue, readPostgresStructureSchemas } from '../../src/engine/postgres/structureCatalogue';

it('大量可见 schema 可以独立读取，并保留各自的建表权限', async () => {
  const rows = Array.from({ length: 1200 }, (_, index) => ({ c0: 'tenant_' + index, c1: index % 2 ? 't' : 'f' }));
  const query = vi.fn().mockResolvedValue({ rows, truncated: false });
  const schemas = await readPostgresStructureSchemas({ query } as unknown as PostgresConnection);
  expect(query.mock.calls[0][2].rows).toBeGreaterThanOrEqual(rows.length);
  expect(schemas).toHaveLength(rows.length);
  expect(schemas.slice(-2)).toEqual([{ name: 'tenant_1198', canCreate: false }, { name: 'tenant_1199', canCreate: true }]);
});

it('schema 作为绑定参数在目录查询中使用，精确保留含引号的限定名', async () => {
  const schema = '租户."号';
  const query = vi.fn().mockResolvedValue({ rows: [{ c0: schema, c1: 'orders', c2: 'table', c3: 't' }], truncated: false });
  const connection = { query } as unknown as PostgresConnection;
  expect(await readPostgresStructureCatalogue(connection, schema)).toEqual([
    { name: '"租户.""号"."orders"', kind: 'table', partition: true },
  ]);
  expect(query.mock.calls[0][0]).toContain('n.nspname::text = $1::text');
  expect(query.mock.calls[0][0]).not.toContain(schema);
  expect(query.mock.calls[0][1]).toEqual([schema]);
});
