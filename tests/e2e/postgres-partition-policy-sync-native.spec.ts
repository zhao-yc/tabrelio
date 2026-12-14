import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text, type PostgresStructureBatchPreviewInput } from '../../src/shared/postgresStructureCompare';
import type { PostgresTableTransferInput, PostgresTableTransferPreview } from '../../src/shared/postgresTableTransfer';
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
      CREATE FUNCTION public.note_on_attached_leaf() RETURNS trigger LANGUAGE plpgsql
        AS $$BEGIN NEW.extra := NEW.extra || '-leaf'; RETURN NEW; END$$;
      CREATE TRIGGER mark_attached_leaf BEFORE INSERT ON policy_origin.protected_src FOR EACH ROW
        EXECUTE FUNCTION public.note_on_attached_leaf();
      CREATE POLICY protected_scope ON policy_origin.protected_src TO ${member} USING (tenant=8);
      ALTER TABLE ONLY policy_origin.protected_src ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ONLY policy_origin.protected_src FORCE ROW LEVEL SECURITY;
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
    await select('分区 "policy_origin"."protected_src"');
    await action(text.preview).click();
    await expect(modal.getByRole('group', { name: text.statements, exact: true }).locator('pre'))
      .toContainText(/CREATE TRIGGER "mark_attached_leaf"[\s\S]*CREATE POLICY "protected_scope"/);
    await confirmation.fill(database + '.' + target);
    await action(text.apply).click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('1 项');
    const added = (await owner.query(`
      SELECT pg_catalog.format('%I.%I', n.nspname, c.relname) AS name
      FROM pg_partition_tree($1::regclass) t JOIN pg_class c ON c.oid=t.relid JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_policy p ON p.polrelid=c.oid WHERE p.polname='protected_scope'`, [target])).rows[0].name;
    expect(await flags(added)).toEqual({ enabled: true, forced: true });
    await owner.query(`GRANT SELECT, INSERT ON ${added} TO ${member}`);
    await client.query(`INSERT INTO ${added}(id,lane,tenant) VALUES (201,'b',8)`);
    await expect(client.query(`INSERT INTO ${added}(id,lane,tenant) VALUES (202,'b',1)`)).rejects.toMatchObject({ code: '42501' });
    expect((await client.query(`SELECT id,extra FROM ${added} ORDER BY id`)).rows).toEqual([{ id: 201, extra: 'ok-leaf' }]);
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
      JOIN pg_attribute a ON a.attrelid=p.relid AND a.attname='batch_note'`, [target])).rows).toEqual([{ n: 5 }]);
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

test('跨实例迁移分区树，保留各访问层的策略和历史数据', async ({}, info) => {
  test.setTimeout(120000);
  const sourceDatabase = process.env.DBARK_PG_POLICY_SOURCE_DATABASE ?? '';
  const targetDatabase = process.env.DBARK_PG_POLICY_TARGET_DATABASE ?? '';
  const profiles = (['SOURCE', 'TARGET'] as const).map(side => {
    const database = side === 'SOURCE' ? sourceDatabase : targetDatabase;
    const port = Number(process.env[`DBARK_PG_POLICY_${side}_PORT`]);
    const password = process.env[`DBARK_PG_POLICY_${side}_PASSWORD`] ?? '';
    if (!Number.isInteger(port) || port <= 1024 || port > 65535 || !/^[a-f0-9]{64}$/.test(password))
      throw Error('需要同一轮独占的两套 PostgreSQL 实例');
    return { host: '127.0.0.1', database, user: database, password, port, connectionTimeoutMillis: 5000 };
  });
  const readerPassword = process.env.DBARK_PG_POLICY_READER_PASSWORD ?? '';
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
      process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(sourceDatabase) || targetDatabase !== sourceDatabase + '_target' ||
      profiles[0].port === profiles[1].port || !/^[a-f0-9]{64}$/.test(readerPassword) || info.retry || info.config.workers !== 1)
    throw Error('需要独占回环实例及目标读写角色');
  const role = sourceDatabase + '_reader', local = sourceDatabase + '_local';
  const [origin, destination] = profiles.map(profile => new Client(profile));
  const member = new Client({ ...profiles[1], user: role, password: readerPassword });
  const { page } = ownedDesktopResources(info);
  const source = '"public"."scope_tree"', middle = '"public"."scope_middle"', leaf = '"public"."scope_leaf"';
  const dormant = '"public"."scope_dormant"', auxiliary = '"public"."scope_auxiliary"';
  const target = '"public"."scope_migrated"', structure = '"public"."scope_structure"', sibling = '"public"."scope_auxiliary_copy"';
  try {
    await origin.connect(); await destination.connect(); await member.connect();
    expect((await member.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows)
      .toEqual([{ rolsuper: false, rolbypassrls: false }]);
    await origin.query(`
      CREATE TABLE ${source} (id int, lane text, tenant int NOT NULL) PARTITION BY RANGE(id);
      CREATE TABLE ${middle} PARTITION OF ${source} FOR VALUES FROM (0) TO (100) PARTITION BY LIST(lane);
      CREATE TABLE ${leaf} PARTITION OF ${middle} FOR VALUES IN ('a');
      CREATE TABLE ${dormant} PARTITION OF ${source} DEFAULT;
      INSERT INTO ${source} VALUES (1,'a',1),(2,'a',2),(3,'a',3),(101,'b',1),(102,'b',2);
      CREATE POLICY entry_root ON ${source} TO ${role} USING (tenant=1);
      ALTER TABLE ONLY ${source} ENABLE ROW LEVEL SECURITY;
      CREATE POLICY entry_middle ON ${middle} TO ${role} USING (tenant=3);
      ALTER TABLE ONLY ${middle} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ONLY ${middle} FORCE ROW LEVEL SECURITY;
      CREATE POLICY entry_leaf ON ${leaf} TO ${local} USING (tenant=2) WITH CHECK (tenant=2);
      ALTER TABLE ONLY ${leaf} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ONLY ${leaf} FORCE ROW LEVEL SECURITY;
      CREATE POLICY future_entry ON ${dormant} FOR SELECT TO ${role} USING (tenant=1);
      CREATE TABLE ${auxiliary} (id int);
    `);
    const [left, right] = await page.evaluate(async models => {
      const ids = [];
      for (const model of models) ids.push((await window.dbark.invoke('connections.save', model)).id);
      return ids;
    }, profiles.map((profile, index): PostgresConnectionProfile => ({
      id: '', name: index === 0 ? '分区策略迁移来源' : '分区策略迁移目标', dialect: 'postgresql', group: '', color: '#123456',
      host: profile.host, port: profile.port, database: profile.database, user: profile.user, password: profile.password, rememberPassword: false,
    })));
    const from = { connectionId: left, database: sourceDatabase }, to = { connectionId: right, database: targetDatabase };
    const request = { source: { ...from, table: source }, target: { ...to, table: target }, mode: 'create-data' } as const;
    const prepare = () => page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.preview', { ...input, taskId: crypto.randomUUID() }),
      request satisfies Omit<PostgresTableTransferInput, 'taskId'>);
    const apply = (preview: PostgresTableTransferPreview) => page.evaluate(({ input, token, confirmation }) =>
      window.dbark.invoke('postgres.tableTransfer.apply', { ...input, taskId: crypto.randomUUID(), token, confirmation }),
      { input: request, token: preview.token, confirmation: preview.confirmation });
    const exists = async () => (await destination.query('SELECT to_regclass($1) IS NOT NULL AS present', [target])).rows[0].present;
    await expect(prepare()).rejects.toThrow(/策略角色不存在/);
    expect(await exists()).toBe(false);
    await origin.query(`ALTER POLICY entry_leaf ON ${leaf} TO ${role}`);
    const previous = await prepare();
    expect(previous.rows).toBe(5);
    expect(previous.sql.indexOf('CREATE POLICY "entry_leaf"')).toBeGreaterThan(previous.sql.indexOf('INSERT INTO ' + target));
    await origin.query(`COMMENT ON POLICY entry_leaf ON ${leaf} IS '迁移后核对';`);
    expect(await apply(previous)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    expect(await exists()).toBe(false);
    const committed = await apply(await prepare());
    expect(committed, committed.message).toMatchObject({ outcome: 'committed', affected: 5 });
    const catalogue = async (table: string) => (await destination.query(`
      SELECT pg_catalog.format('%I.%I', n.nspname, c.relname) AS relation,
        c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced, p.polname AS name,
        p.polroles::text AS roles, pg_catalog.obj_description(p.oid,'pg_policy') AS comment
      FROM pg_partition_tree($1::regclass) t JOIN pg_class c ON t.relid=c.oid JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_policy p ON p.polrelid=c.oid ORDER BY p.polname`, [table])).rows;
    const roleOid = (await destination.query('SELECT oid::text FROM pg_roles WHERE rolname=$1', [role])).rows[0].oid;
    expect((await origin.query('SELECT oid::text FROM pg_roles WHERE rolname=$1', [role])).rows[0].oid).not.toBe(roleOid);
    const expected = [
      { name: 'entry_leaf', roles: '{' + roleOid + '}', enabled: true, forced: true, comment: '迁移后核对' },
      { name: 'entry_middle', roles: '{' + roleOid + '}', enabled: true, forced: true, comment: null },
      { name: 'entry_root', roles: '{' + roleOid + '}', enabled: true, forced: false, comment: null },
      { name: 'future_entry', roles: '{' + roleOid + '}', enabled: false, forced: false, comment: null },
    ];
    const copied = await catalogue(target);
    expect(copied.map(({ relation: _relation, ...policy }) => policy)).toEqual(expected);
    await destination.query(`GRANT SELECT, INSERT ON ${copied.map(({ relation }) => relation).join(', ')} TO ${role}`);
    const visible = async (table: string) => (await member.query(`SELECT id FROM ${table} ORDER BY id`)).rows.map(row => row.id);
    const [targetLeaf, targetMiddle, targetRoot, targetDormant] = copied.map(({ relation }) => relation);
    expect(await visible(targetRoot)).toEqual([1, 101]);
    expect(await visible(targetMiddle)).toEqual([3]);
    expect(await visible(targetLeaf)).toEqual([2]);
    expect(await visible(targetDormant)).toEqual([101, 102]);
    await member.query(`INSERT INTO ${targetLeaf} VALUES (4,'a',2)`);
    await expect(member.query(`INSERT INTO ${targetLeaf} VALUES (5,'a',1)`)).rejects.toMatchObject({ code: '42501' });

    const batch: Omit<PostgresStructureBatchPreviewInput, 'taskId'> = {
      source: from, target: to, tables: [], createTables: [{ source, target: structure }, { source: auxiliary, target: sibling }],
    };
    const preview = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.preview',
      { ...input, taskId: crypto.randomUUID() }), batch);
    const result = await page.evaluate(({ input, token, confirmation }) => window.dbark.invoke('postgres.structureCompare.batch.apply',
      { ...input, taskId: crypto.randomUUID(), token, confirmation }), { input: batch, token: preview.token, confirmation: preview.confirmation });
    expect(result, result.message).toMatchObject({ outcome: 'committed' });
    expect((await catalogue(structure)).map(({ relation: _relation, ...policy }) => policy)).toEqual(expected);
    expect((await destination.query(`SELECT * FROM ${structure}`)).rows).toEqual([]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await Promise.all([origin.end(), destination.end(), member.end()]);
  }
});
