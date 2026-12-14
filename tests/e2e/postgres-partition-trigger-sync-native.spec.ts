import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text } from '../../src/shared/postgresStructureCompare';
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
