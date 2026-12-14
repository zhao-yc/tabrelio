import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text } from '../../src/shared/postgresStructureCompare';
import type { PostgresTableTransferPreview } from '../../src/shared/postgresTableTransfer';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_PG_PARTITION_TRIGGER_SYNC_NATIVE !== '1', '需要本轮独占 PostgreSQL 分区触发器同步实例');
test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });

test('同步分区父表触发器并保留子分区的模式覆盖和独立定义', async ({}, info) => {
  test.setTimeout(120000);
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
    process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
    !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
    !Number.isInteger(port) || port <= 1024 || port > 65535 || info.retry || info.config.workers !== 1)
    throw Error('需要本轮独占回环 PostgreSQL 实例');
  const { page } = ownedDesktopResources(info);
  const config = { database, user: database, password, host: '127.0.0.1', port };
  const reader = new Client({ ...config, connectionTimeoutMillis: 5000 });
  const source = '"trigger_origin"."parent_src"', target = '"public"."trigger_parent_dst"';
  const mid = '"public"."trigger_branch_dst"', left = '"public"."trigger_left_dst"', right = '"public"."trigger_right_dst"';
  try {
    await reader.connect();
    await reader.query(`
      CREATE SCHEMA trigger_origin;
      CREATE TABLE public.partition_statement_log (name text);
      CREATE FUNCTION public.partition_mirror_note() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
          NEW.note := TG_ARGV[0] || ':' || COALESCE(NEW.note, '');
          RETURN NEW;
        END; $$;
      CREATE FUNCTION public.partition_record_statement() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN INSERT INTO public.partition_statement_log VALUES (TG_TABLE_NAME); RETURN NULL; END; $$;
      CREATE TABLE ${source} (id int, lane text, note text, extra text) PARTITION BY RANGE(id);
      CREATE TABLE trigger_origin.branch_src PARTITION OF ${source} FOR VALUES FROM (0) TO (100) PARTITION BY LIST(lane);
      CREATE TABLE trigger_origin.left_src PARTITION OF trigger_origin.branch_src FOR VALUES IN ('a');
      CREATE TABLE trigger_origin.right_src PARTITION OF ${source} FOR VALUES FROM (100) TO (200);
      CREATE TABLE ${target} (id int, lane text, note text) PARTITION BY RANGE(id);
      CREATE TABLE ${mid} PARTITION OF ${target} FOR VALUES FROM (0) TO (100) PARTITION BY LIST(lane);
      CREATE TABLE ${left} PARTITION OF ${mid} FOR VALUES IN ('a');
      CREATE TABLE ${right} PARTITION OF ${target} FOR VALUES FROM (100) TO (200);
      INSERT INTO ${target} VALUES (1,'a','原有左'),(100,'b','原有右');
      CREATE TRIGGER clone_me BEFORE INSERT OR UPDATE OF note ON ${source} FOR EACH ROW
        WHEN (NEW.note IS NOT NULL) EXECUTE FUNCTION public.partition_mirror_note('新');
      ALTER TABLE ${source} ENABLE ALWAYS TRIGGER clone_me;
      COMMENT ON TRIGGER clone_me ON ${source} IS '来源备注';
      CREATE TRIGGER clone_me BEFORE INSERT ON ${target} FOR EACH ROW EXECUTE FUNCTION public.partition_mirror_note('旧');
      ALTER TABLE ONLY ${mid} DISABLE TRIGGER clone_me;
      ALTER TABLE ONLY ${left} ENABLE REPLICA TRIGGER clone_me;
      COMMENT ON TRIGGER clone_me ON ${left} IS '叶片备注';
      CREATE TRIGGER audit_extra BEFORE UPDATE OF extra ON ${source} FOR EACH ROW
        WHEN (NEW.extra IS NOT NULL) EXECUTE FUNCTION public.partition_mirror_note('额外');
      CREATE TRIGGER unwanted BEFORE DELETE ON ${target} FOR EACH ROW EXECUTE FUNCTION public.partition_mirror_note('待删除');
      CREATE TRIGGER conflict BEFORE UPDATE OF note ON ${source} FOR EACH ROW EXECUTE FUNCTION public.partition_mirror_note('来源');
      CREATE TRIGGER conflict BEFORE UPDATE OF lane ON ${right} FOR EACH ROW EXECUTE FUNCTION public.partition_mirror_note('目标独立');
      CREATE TRIGGER level_change AFTER INSERT ON ${target} FOR EACH ROW
        EXECUTE FUNCTION public.partition_record_statement();
      CREATE TRIGGER level_change AFTER INSERT ON ${source} FOR EACH STATEMENT
        EXECUTE FUNCTION public.partition_record_statement();
    `);
    const profile = { ...config, id: '', name: '分区触发器同步隔离库', dialect: 'postgresql', group: '', color: '#123456',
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
    const confirmation = modal.getByLabel(text.confirmation, { exact: true });
    const triggerFamily = async (name: string) => (await reader.query(`
      SELECT c.relname AS relation, g.oid::text AS oid, g.tgparentid::text AS parent, g.tgenabled AS mode,
        pg_get_triggerdef(g.oid) AS definition, obj_description(g.oid, 'pg_trigger') AS comment
      FROM pg_trigger g JOIN pg_class c ON c.oid=g.tgrelid JOIN pg_partition_tree($1::regclass) t ON t.relid=c.oid
      WHERE g.tgname=$2 ORDER BY c.relname`, [target, name])).rows;
    const rows = async () => (await reader.query(`SELECT id,note FROM ${target} ORDER BY id`)).rows;
    const original = await triggerFamily('clone_me'), local = await triggerFamily('conflict'), originalRows = await rows();
    const compareAndSelect = async () => {
      await action(text.run).click();
      await expect(modal.getByText('目标子分区已有同名独立触发器', { exact: true })).toBeVisible();
      for (const name of ['字段定义 extra', '触发器 clone_me', '触发器 audit_extra', '触发器 unwanted', '触发器 level_change'])
        await modal.getByRole('checkbox', { name, exact: true }).check();
      await action(text.preview).click();
      await expect(confirmation).toBeVisible();
    };
    await compareAndSelect();
    const sql = await modal.getByRole('group', { name: text.statements }).locator('pre').innerText();
    await reader.query(`BEGIN;
      DROP TRIGGER clone_me ON ${target};
      CREATE TRIGGER clone_me BEFORE UPDATE OF lane ON ${right} FOR EACH ROW EXECUTE FUNCTION public.partition_mirror_note('预览后同名');`);
    await expect(reader.query(sql)).rejects.toThrow('目标子分区已有同名独立触发器');
    await reader.query('ROLLBACK');
    expect(await triggerFamily('clone_me')).toEqual(original);

    await reader.query(`ALTER TABLE ONLY ${left} ENABLE TRIGGER clone_me`);
    await confirmation.fill(database + '.' + target);
    await action(text.apply).click();
    await expect(modal.getByRole('alert')).toContainText(text.stale);
    expect(await rows()).toEqual(originalRows);
    await reader.query(`ALTER TABLE ONLY ${left} ENABLE REPLICA TRIGGER clone_me`);
    await compareAndSelect();
    await confirmation.fill(database + '.' + target);
    await action(text.apply).click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('5 项');

    const cloned = await triggerFamily('clone_me');
    expect(cloned.map(({ oid, parent }) => ({ oid, parent }))).toEqual(original.map(({ oid, parent }) => ({ oid, parent })));
    expect(cloned.map(({ relation, mode, comment }) => [relation, mode, comment])).toEqual([
      ['trigger_branch_dst', 'D', null], ['trigger_left_dst', 'R', '叶片备注'],
      ['trigger_parent_dst', 'A', '来源备注'], ['trigger_right_dst', 'A', null],
    ]);
    expect(cloned.every(item => item.definition.includes("partition_mirror_note('新')"))).toBe(true);
    expect(await triggerFamily('conflict')).toEqual(local);
    expect(await triggerFamily('unwanted')).toEqual([]);
    expect((await triggerFamily('audit_extra')).map(item => item.relation)).toEqual(cloned.map(item => item.relation));
    expect(await triggerFamily('level_change')).toEqual([expect.objectContaining({
      relation: 'trigger_parent_dst', definition: expect.stringContaining('FOR EACH STATEMENT'),
    })]);
    expect(await rows()).toEqual(originalRows);
    expect((await reader.query('SELECT count(*)::int AS n FROM public.partition_statement_log')).rows).toEqual([{ n: 0 }]);
    expect((await reader.query(`INSERT INTO ${target}(id,lane,note) VALUES (102,'b','写入') RETURNING note`)).rows)
      .toEqual([{ note: '新:写入' }]);
    expect((await reader.query(`INSERT INTO ${left}(id,lane,note) VALUES (2,'a','直接写入') RETURNING note`)).rows)
      .toEqual([{ note: '直接写入' }]);
    expect((await reader.query(`UPDATE ${left} SET extra='填入' WHERE id=2 RETURNING note`)).rows)
      .toEqual([{ note: '额外:直接写入' }]);
    expect((await reader.query('SELECT name FROM public.partition_statement_log')).rows).toEqual([{ name: 'trigger_parent_dst' }]);

    await reader.query(`ALTER TABLE ONLY ${source} DISABLE TRIGGER clone_me`);
    await action(text.run).click();
    await modal.getByRole('checkbox', { name: '触发器 clone_me', exact: true }).check();
    await action(text.preview).click();
    await expect(confirmation).toBeVisible();
    await confirmation.fill(database + '.' + target);
    await action(text.apply).click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('1 项');
    expect(await triggerFamily('clone_me')).toEqual(cloned.map(item => ({
      ...item, mode: item.relation === 'trigger_left_dst' ? 'R' : 'D',
    })));
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await reader.end(); }
});

test('跨实例迁移分区树的独立触发器及克隆状态，完整复制历史行', async ({}, info) => {
  test.skip(process.env.DBARK_PG_PARTITION_TRIGGER_TRANSFER_NATIVE !== '1', '需要同轮隔离的 PostgreSQL 来源与目标实例');
  test.setTimeout(120000);
  const configs = (['SOURCE', 'TARGET'] as const).map(side => {
    const prefix = 'DBARK_PG_POLICY_' + side;
    const database = process.env[prefix + '_DATABASE'] ?? '', password = process.env[prefix + '_PASSWORD'] ?? '';
    const port = Number(process.env[prefix + '_PORT']);
    if (!/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535)
      throw Error('需要独占的 PostgreSQL 回环连接');
    return { host: '127.0.0.1', port, database, user: database, password, connectionTimeoutMillis: 5000 };
  });
  const [left, right] = configs;
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
      process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(left.database) || right.database !== left.database + '_target' ||
      left.port === right.port || left.password === right.password || info.retry || info.config.workers !== 1)
    throw Error('需要两套同批隔离的 PostgreSQL 实例');
  const { page } = ownedDesktopResources(info);
  const origin = new Client(left), destination = new Client(right);
  const source = '"public"."trigger_tree"', target = '"public"."trigger_copy"';
  const routine = `CREATE OR REPLACE FUNCTION public.transfer_trigger_note() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN NEW.note := NEW.note || TG_ARGV[0]; RETURN NEW; END $$`;
  try {
    await origin.connect(); await destination.connect();
    await origin.query(`${routine};
      CREATE TABLE ${source} (id int, lane text, note text) PARTITION BY RANGE(id);
      CREATE TABLE public.trigger_middle PARTITION OF ${source} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(lane);
      CREATE TABLE public.trigger_leaf PARTITION OF public.trigger_middle DEFAULT;
      CREATE TABLE public.trigger_hot PARTITION OF ${source} DEFAULT;
      INSERT INTO ${source} VALUES (1,'a','冷区历史'),(11,'b','热区历史');
      CREATE TRIGGER root_note BEFORE INSERT ON ${source} FOR EACH ROW EXECUTE FUNCTION public.transfer_trigger_note('R');
      CREATE TRIGGER middle_note BEFORE INSERT ON public.trigger_middle FOR EACH ROW EXECUTE FUNCTION public.transfer_trigger_note('M');
      CREATE TRIGGER leaf_note BEFORE INSERT ON public.trigger_leaf FOR EACH ROW
        WHEN (NEW.note IS NOT NULL) EXECUTE FUNCTION public.transfer_trigger_note('L');
      ALTER TABLE ONLY ${source} ENABLE ALWAYS TRIGGER root_note;
      ALTER TABLE ONLY public.trigger_middle ENABLE REPLICA TRIGGER root_note;
      ALTER TABLE ONLY public.trigger_leaf DISABLE TRIGGER root_note;
      COMMENT ON TRIGGER root_note ON public.trigger_leaf IS '叶分区根触发器备注';
      COMMENT ON TRIGGER middle_note ON public.trigger_middle IS '中间分区独立规则';`);
    const profiles = configs.map(({ database, host, port, user, password }, index): PostgresConnectionProfile => ({
      id: '', name: index ? '分区触发器迁移目标' : '分区触发器迁移来源', dialect: 'postgresql', group: '', color: '#123456',
      database, host, port, user, password, rememberPassword: false,
    }));
    const [sourceId, targetId] = await page.evaluate(async inputs => {
      const ids = [];
      for (const model of inputs) ids.push((await window.dbark.invoke('connections.save', model)).id);
      return ids;
    }, profiles);
    const input = { source: { connectionId: sourceId, database: left.database, table: source },
      target: { connectionId: targetId, database: right.database, table: target }, mode: 'create-data' as const };
    const preview = () => page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.preview', { ...input, taskId: crypto.randomUUID() }), input);
    const apply = (plan: PostgresTableTransferPreview) => page.evaluate(({ input, token, confirmation }) =>
      window.dbark.invoke('postgres.tableTransfer.apply', { ...input, taskId: crypto.randomUUID(), token, confirmation }),
      { input, token: plan.token, confirmation: plan.confirmation });
    const exists = async () => (await destination.query('SELECT to_regclass($1) IS NOT NULL AS present', [target])).rows[0].present;
    await expect(preview()).rejects.toThrow('未找到可执行的零声明参数函数');
    expect(await exists()).toBe(false);
    await destination.query(routine);
    const before = await preview();
    expect(before.rows).toBe(2);
    expect(before.sql.match(/CREATE TRIGGER /g)).toHaveLength(3);
    expect(before.sql.indexOf('CREATE TRIGGER')).toBeGreaterThan(before.sql.indexOf('INSERT INTO ' + target));
    await origin.query(`COMMENT ON TRIGGER root_note ON public.trigger_leaf IS '预览后更新备注'`);
    expect(await apply(before)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    expect(await exists()).toBe(false);
    const result = await apply(await preview());
    expect(result, result.message).toMatchObject({ outcome: 'committed', affected: 2 });
    expect((await destination.query(`SELECT id,note FROM ${target} ORDER BY id`)).rows)
      .toEqual([{ id: 1, note: '冷区历史' }, { id: 11, note: '热区历史' }]);
    const actual = (await destination.query(`
      SELECT t.tgname AS name, t.tgparentid<>0 AS clone, t.tgenabled AS mode, p.level,
        t.tgfoid='public.transfer_trigger_note()'::regprocedure AS bound,
        obj_description(t.oid,'pg_trigger') AS comment,
        (t.tgparentid=0 OR ancestor.tgrelid=p.parentrelid) AS direct_parent
      FROM pg_partition_tree($1::regclass) p JOIN pg_trigger t ON t.tgrelid=p.relid
      LEFT JOIN pg_trigger ancestor ON ancestor.oid=t.tgparentid
      WHERE NOT t.tgisinternal ORDER BY name,p.level,mode`, [target])).rows;
    expect(actual).toEqual([
      { name: 'leaf_note', clone: false, mode: 'O', level: 2, bound: true, comment: null, direct_parent: true },
      { name: 'middle_note', clone: false, mode: 'O', level: 1, bound: true, comment: '中间分区独立规则', direct_parent: true },
      { name: 'middle_note', clone: true, mode: 'O', level: 2, bound: true, comment: null, direct_parent: true },
      { name: 'root_note', clone: false, mode: 'A', level: 0, bound: true, comment: null, direct_parent: true },
      { name: 'root_note', clone: true, mode: 'O', level: 1, bound: true, comment: null, direct_parent: true },
      { name: 'root_note', clone: true, mode: 'R', level: 1, bound: true, comment: null, direct_parent: true },
      { name: 'root_note', clone: true, mode: 'D', level: 2, bound: true, comment: '预览后更新备注', direct_parent: true },
    ]);
    expect((await destination.query(`INSERT INTO ${target} VALUES (2,'a','新'),(12,'b','新') RETURNING id,note`)).rows)
      .toEqual([{ id: 2, note: '新LM' }, { id: 12, note: '新R' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await Promise.all([origin.end(), destination.end()]);
  }
});
