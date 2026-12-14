import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text } from '../../src/shared/postgresStructureCompare';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_PG_PARTITION_POLICY_SYNC_NATIVE !== '1', '需要本轮独占 PostgreSQL 分区行级策略同步实例');
test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });

test('分别同步分区父表、中间分区和叶分区的行级策略，验证直接访问权限', async ({}, info) => {
  test.setTimeout(120000);
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const memberPassword = process.env.DBARK_PG_POLICY_READER_PASSWORD ?? '', port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
    process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
    !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || ![password, memberPassword].every(value => /^[a-f0-9]{64}$/.test(value)) ||
    password === memberPassword || !Number.isInteger(port) || port <= 1024 || port > 65535 || info.retry || info.config.workers !== 1)
    throw Error('需要本轮独占回环 PostgreSQL 实例和普通权限验证角色');
  const { page } = ownedDesktopResources(info);
  const config = { database, user: database, password, host: '127.0.0.1', port };
  const member = database + '_reader';
  const owner = new Client({ ...config, connectionTimeoutMillis: 5000 });
  const client = new Client({ ...config, user: member, password: memberPassword, connectionTimeoutMillis: 5000 });
  const source = '"policy_origin"."parent_src"', target = '"public"."policy_parent_dst"';
  const sourceMid = '"policy_origin"."mid_src"', mid = '"public"."policy_mid_dst"';
  const sourceLeft = '"policy_origin"."left_src"', left = '"public"."policy_left_dst"', right = '"public"."policy_right_dst"';
  try {
    await owner.connect();
    await client.connect();
    for (const connection of [owner, client])
      expect((await connection.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows)
        .toEqual([{ rolsuper: false, rolbypassrls: false }]);
    await owner.query(`
      CREATE SCHEMA policy_origin;
      CREATE TABLE ${source} (id int, lane text, tenant int NOT NULL, extra text NOT NULL DEFAULT 'ok') PARTITION BY RANGE(id);
      CREATE TABLE ${sourceMid} PARTITION OF ${source} FOR VALUES FROM (0) TO (100) PARTITION BY LIST(lane);
      CREATE TABLE ${sourceLeft} PARTITION OF ${sourceMid} FOR VALUES IN ('a');
      CREATE TABLE policy_origin.right_src PARTITION OF ${source} FOR VALUES FROM (100) TO (200);
      CREATE TABLE policy_origin.protected_src PARTITION OF ${source} FOR VALUES FROM (200) TO (300);
      CREATE POLICY protected_scope ON policy_origin.protected_src TO ${member} USING (tenant=8);
      ALTER TABLE policy_origin.protected_src ENABLE ROW LEVEL SECURITY;
      CREATE POLICY parent_scope ON ${source} TO ${member} USING (tenant=1) WITH CHECK (tenant=1 AND extra='ok');
      ALTER TABLE ONLY ${source} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ONLY ${source} FORCE ROW LEVEL SECURITY;
      CREATE POLICY middle_scope ON ${sourceMid} TO ${member} USING (tenant=3);
      ALTER TABLE ONLY ${sourceMid} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ONLY ${sourceMid} FORCE ROW LEVEL SECURITY;
      CREATE POLICY leaf_scope ON ${sourceLeft} TO ${member} USING (tenant=2) WITH CHECK (tenant=2);
      COMMENT ON POLICY leaf_scope ON ${sourceLeft} IS '叶分区来源权限';
      ALTER TABLE ${sourceLeft} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${sourceLeft} FORCE ROW LEVEL SECURITY;

      CREATE TABLE ${target} (id int, lane text, tenant int NOT NULL) PARTITION BY RANGE(id);
      CREATE TABLE ${mid} PARTITION OF ${target} FOR VALUES FROM (0) TO (100) PARTITION BY LIST(lane);
      CREATE TABLE ${left} PARTITION OF ${mid} FOR VALUES IN ('a');
      CREATE TABLE ${right} PARTITION OF ${target} FOR VALUES FROM (100) TO (200);
      INSERT INTO ${target} VALUES (1,'a',1),(2,'a',2),(3,'a',3),(4,'a',9),(100,'b',1),(102,'b',4);
      GRANT SELECT, INSERT ON ${target}, ${mid}, ${left}, ${right} TO ${member};
      CREATE POLICY retained_delete ON ${target} FOR DELETE TO PUBLIC USING (false);
      CREATE POLICY leaf_scope ON ${left} TO ${member} USING (tenant=9) WITH CHECK (tenant=9);
      ALTER TABLE ${left} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${left} FORCE ROW LEVEL SECURITY;
      CREATE POLICY right_scope ON ${right} TO ${member} USING (tenant=4);
      ALTER TABLE ${right} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${right} FORCE ROW LEVEL SECURITY;
    `);
    const policies = async (table: string) => (await owner.query(`
      SELECT p.oid::text, p.polname AS name, p.polroles::text AS roles,
        pg_get_expr(p.polqual,p.polrelid) AS using, pg_get_expr(p.polwithcheck,p.polrelid) AS check,
        obj_description(p.oid,'pg_policy') AS comment
      FROM pg_policy p WHERE polrelid=$1::regclass ORDER BY polname`, [table])).rows;
    const flags = async (table: string) => (await owner.query(`
      SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class WHERE oid=$1::regclass`, [table])).rows[0];
    const visible = async (table: string) => (await client.query(`SELECT id FROM ${table} ORDER BY id`)).rows.map(row => row.id);
    const originalRight = await policies(right), originalLeft = await policies(left), retained = (await policies(target))[0];
    const profile = { ...config, id: '', name: '分区行级策略隔离库', dialect: 'postgresql', group: '', color: '#123456',
      rememberPassword: false } satisfies PostgresConnectionProfile;
    const connectionId = await page.evaluate(async input => (await window.dbark.invoke('connections.save', input)).id, profile);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const modal = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [side, table] of [[text.source, source], [text.target, target]]) {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption(connectionId);
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(database);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(table);
    }
    const action = (name: string) => modal.getByRole('button', { name, exact: true });
    const select = (name: string) => modal.getByRole('checkbox', { name, exact: true }).check();
    const confirmation = modal.getByLabel(text.confirmation, { exact: true });
    await action(text.run).click();
    await expect(modal.getByText(text.partitionPolicyScope, { exact: true })).toBeVisible();
    await select('行级策略 parent_scope');
    await select('行级安全状态');
    await action(text.preview).click();
    await expect(modal.getByRole('alert')).toContainText('请一并同步策略引用字段 extra');
    await select('字段定义 extra');
    await action(text.preview).click();
    await expect(confirmation).toBeVisible();
    await confirmation.fill(database + '.' + target);
    await action(text.apply).click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('3 项');
    expect(await flags(target)).toEqual({ enabled: true, forced: true });
    expect(await visible(target)).toEqual([1, 100]);
    expect(await visible(mid)).toEqual([1, 2, 3, 4]);
    expect(await visible(left)).toEqual([4]);
    expect(await visible(right)).toEqual([102]);
    expect((await owner.query(`SELECT id FROM ${target}`)).rows).toEqual([]);
    await client.query(`INSERT INTO ${target}(id,lane,tenant) VALUES (5,'a',1)`);
    await expect(client.query(`INSERT INTO ${target}(id,lane,tenant) VALUES (6,'a',2)`)).rejects.toMatchObject({ code: '42501' });
    await client.query(`INSERT INTO ${left}(id,lane,tenant) VALUES (6,'a',9)`);
    await expect(client.query(`INSERT INTO ${left}(id,lane,tenant) VALUES (7,'a',2)`)).rejects.toMatchObject({ code: '42501' });
    expect(await policies(left)).toEqual(originalLeft);
    expect(await policies(right)).toEqual(originalRight);

    await action(text.run).click();
    await expect(modal.getByText('待补建的来源分区含独立行级安全设置', { exact: true })).toBeVisible();
    await owner.query(`ALTER TABLE ${source} ADD COLUMN batch_note text DEFAULT 'ok';
      ALTER POLICY middle_scope ON ${sourceMid} USING (tenant=3 AND batch_note='ok')`);

    const pairs = [{ source, target }, { source: sourceMid, target: mid }, { source: sourceLeft, target: left }];
    const batchPreview = () => page.evaluate(async ({ connectionId, database, pairs }) => {
      const scope = { connectionId, database };
      const tables = [];
      for (const [index, pair] of pairs.entries()) {
        const result = await window.dbark.invoke('postgres.structureCompare.read', {
          source: { ...scope, table: pair.source }, target: { ...scope, table: pair.target }, tablePairs: pairs, taskId: crypto.randomUUID(),
        });
        const selected = result.differences.filter(diff => index === 0 ? diff.category === 'column' && diff.name === 'batch_note'
          : diff.category === 'row-security' || diff.category === 'policy').map(diff => diff.id);
        tables.push({ ...pair, comparison: result.stamp, selected });
      }
      const input = { source: scope, target: scope, tables, tablePairs: pairs, taskId: crypto.randomUUID() };
      return { input, plan: await window.dbark.invoke('postgres.structureCompare.batch.preview', input) };
    }, { connectionId, database, pairs });
    const applyBatch = (ready: Awaited<ReturnType<typeof batchPreview>>) =>
      page.evaluate(({ input, plan }) => window.dbark.invoke('postgres.structureCompare.batch.apply', {
        ...input, token: plan.token, confirmation: plan.confirmation, taskId: crypto.randomUUID(),
      }), ready);
    const before = await batchPreview();
    await owner.query(`COMMENT ON POLICY leaf_scope ON ${left} IS '预览后修改叶分区';`);
    expect(await applyBatch(before)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining(text.stale) });
    expect(await flags(mid)).toEqual({ enabled: false, forced: false });
    expect((await owner.query("SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attname='batch_note'", [target])).rows).toEqual([]);

    const committed = await applyBatch(await batchPreview());
    expect(committed, committed.message).toMatchObject({ outcome: 'committed', affected: 4 });
    expect(await flags(mid)).toEqual({ enabled: true, forced: true });
    expect(await visible(target)).toEqual([1, 5, 100]);
    expect(await visible(mid)).toEqual([3]);
    expect(await visible(left)).toEqual([2]);
    expect(await visible(right)).toEqual([102]);
    expect((await policies(left))[0]).toMatchObject({ oid: originalLeft[0].oid, comment: '叶分区来源权限' });
    expect(await policies(right)).toEqual(originalRight);
    expect((await policies(target)).find(item => item.name === retained.name)).toEqual(retained);
    expect((await owner.query(`
      SELECT count(*)::int AS n FROM pg_partition_tree($1::regclass) p
      JOIN pg_attribute a ON a.attrelid=p.relid AND a.attname='batch_note'`, [target])).rows).toEqual([{ n: 4 }]);
    await client.query(`INSERT INTO ${left}(id,lane,tenant) VALUES (7,'a',2)`);
    await expect(client.query(`INSERT INTO ${left}(id,lane,tenant) VALUES (8,'a',9)`)).rejects.toMatchObject({ code: '42501' });
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await Promise.all([owner.end(), client.end()]);
  }
});
