import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as structure } from '../../src/shared/postgresStructureCompare';
import { postgresViewCompareZh as text } from '../../src/renderer/locales/postgresViewCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveStructureScript } from './structure-script-fixture';

test.skip(process.env.DBARK_POSTGRES_STRUCTURE_COMPARE_NATIVE !== '1', '仅运行隔离 PostgreSQL 视图同步');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

test('跨库同步或补建普通视图，保留目标授权并核对实际依赖', async ({}, info) => {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', destination = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT), targetPort = Number(process.env.DBARK_POSTGRES_TARGET_PORT ?? port);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) || info.retry || info.config.workers !== 1 ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || (destination !== database + '_target' && (targetPort === port || destination !== database)) ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || [port, targetPort].some(value => !Number.isInteger(value) || value <= 1024 || value > 65535) ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要本轮独占源码和 PostgreSQL 回环连接');
  const { page } = ownedDesktopResources(info);
  const options = { host: '127.0.0.1', user, password, connectionTimeoutMillis: 2000 };
  const left = new Client({ ...options, port, database });
  const right = new Client({ ...options, port: targetPort, database: destination });
  const base = '"public"."视图底表"', absent = '"public"."缺少的底表"';
  const layer = '"public"."数据视图"';
  const sourceView = '"来源 区"."原视图"', missingView = '"来源 区"."要补建的视图"';
  const targetView = '"目标 区"."被引用的视图"', newView = '"目标 区"."新视图"';
  const loopTarget = '"来源 区"."循环目标"', loopSource = '"来源 区"."循环来源"', incompatible = '"来源 区"."宽整数"';
  const reader = user + '_writer';
  try {
    await left.connect(); await right.connect();
    await left.query('CREATE SCHEMA "来源 区"; CREATE TABLE ' + base + '(id int PRIMARY KEY, note text);' +
      'CREATE VIEW ' + layer + ' AS SELECT id,note FROM ' + base + ';' +
      'CREATE TABLE ' + absent + '(id int); CREATE VIEW ' + sourceView + ' WITH (security_barrier=true) AS SELECT id,note FROM ' + layer + ' WHERE id>1;' +
      'CREATE VIEW ' + missingView + ' AS SELECT id FROM ' + absent + '; COMMENT ON VIEW ' + sourceView + " IS '来源备注';" +
      'CREATE VIEW ' + loopTarget + ' AS SELECT id FROM ' + base + '; CREATE VIEW "来源 区"."中间视图" AS SELECT id FROM ' + loopTarget + ';' +
      'CREATE VIEW ' + loopSource + ' AS SELECT id FROM "来源 区"."中间视图";' +
      'CREATE VIEW ' + incompatible + ' AS SELECT id::bigint AS id FROM ' + base + ';' +
      'GRANT USAGE ON SCHEMA "来源 区" TO ' + reader + '; GRANT SELECT ON ' + [sourceView, missingView, loopSource, incompatible].join(', ') + ' TO ' + reader);
    await right.query('CREATE SCHEMA "目标 区"; CREATE TABLE ' + base + '(id int PRIMARY KEY,note text); INSERT INTO ' + base + " VALUES(1,'旧'),(2,'新');" +
      'CREATE VIEW ' + layer + ' AS SELECT id,note FROM ' + base + ';' +
      'CREATE VIEW ' + targetView + ' WITH (security_invoker=true) AS SELECT id FROM ' + base + ' WHERE id=1;' +
      'CREATE VIEW "目标 区"."依赖目标" AS SELECT id FROM ' + targetView + '; GRANT SELECT ON ' + targetView + ' TO ' + reader + ';' +
      'COMMENT ON VIEW ' + targetView + " IS '目标备注'; COMMENT ON COLUMN " + targetView + ".id IS '原列备注'");
    const facts = async () => (await right.query('SELECT oid::text, relowner::text, relacl::text, reloptions, obj_description(oid) AS comment,' +
      ' col_description(oid,1) AS column_comment FROM pg_class WHERE oid=$1::regclass', [targetView])).rows[0];
    const original = await facts();
    const profile = (name: string, db: string, dbPort: number, login: string): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user: login, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('只读视图来源', database, port, reader), profile('视图目标连接', destination, targetPort, user), profile('来源所有者', database, port, user)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('视图窗口归属已变化'); })).click();
    await page.getByRole('dialog', { name: structure.title, exact: true }).getByRole('button', { name: text.open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [side, connection, db] of [[text.source, '只读视图来源', database], [text.target, '视图目标连接', destination]]) {
      await dialog.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await dialog.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    const sourceSelection = dialog.getByLabel(text.source + text.view, { exact: true });
    await sourceSelection.selectOption(sourceView);
    await dialog.getByLabel(text.target + text.view, { exact: true }).selectOption(targetView);
    const read = dialog.getByRole('button', { name: text.run, exact: true });
    const preview = dialog.getByRole('button', { name: text.preview, exact: true });
    const apply = dialog.getByRole('button', { name: text.apply, exact: true });
    const alert = dialog.getByRole('alert');
    const verifyPlan = async (target: string, statement: string) => {
      await preview.click();
      const review = dialog.getByRole('group', { name: text.statements, exact: true });
      await expect(review.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      await expect(review.locator('pre')).toContainText(statement);
      await expect(apply).toBeDisabled();
      await review.getByLabel(text.confirmation, { exact: true }).fill(destination + '.' + target);
      await expect(apply).toBeEnabled();
    };
    await read.click();
    await dialog.getByRole('checkbox', { name: text.actions.definition, exact: true }).check();
    await verifyPlan(targetView, 'CREATE OR REPLACE VIEW ' + targetView);
    await saveStructureScript(dialog.getByRole('group', { name: text.statements, exact: true }), info, '单视图同步.sql');
    await right.query('COMMENT ON VIEW ' + targetView + " IS '预览后变化'");
    await apply.click();
    await expect(alert).toContainText('视图结构已变化');
    expect((await right.query('SELECT id FROM ' + targetView)).rows).toEqual([{ id: 1 }]);
    await read.click();
    await dialog.getByRole('checkbox', { name: text.actions.definition, exact: true }).check();
    await verifyPlan(targetView, '"security_invoker"');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已同步并核对 1 项' })).toBeVisible();
    expect(await facts()).toEqual({ ...original, comment: '预览后变化' });
    expect((await right.query('SELECT * FROM ' + targetView)).rows).toEqual([{ id: 2, note: '新' }]);
    expect((await right.query('SELECT * FROM "目标 区"."依赖目标"')).rows).toEqual([{ id: 2 }]);
    await read.click();
    await dialog.getByRole('checkbox', { name: text.actions.options, exact: true }).check();
    await dialog.getByRole('checkbox', { name: text.actions.comment, exact: true }).check();
    await verifyPlan(targetView, '"security_barrier"');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已同步并核对 2 项' })).toBeVisible();
    const receipt = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task => task.kind === 'postgres.structureCompare.view.apply');
    expect(receipt).toMatchObject({ status: 'completed', structureSyncReceipt: {
      outcome: 'verified', viewSync: true, target: { table: targetView },
      tables: [{ table: targetView, kind: 'view', stage: 'verified', selected: 2, verified: 2, source: { table: sourceView } }],
    } });
    expect(await facts()).toEqual({ ...original, reloptions: ['security_barrier=true'], comment: '来源备注' });
    await read.click();
    await expect(dialog.getByText(text.noDiff, { exact: true })).toBeVisible();

    await sourceSelection.selectOption(missingView);
    await dialog.getByLabel(text.mode, { exact: true }).selectOption('create');
    await dialog.getByLabel(text.schema, { exact: true }).selectOption('目标 区');
    await dialog.getByLabel(text.viewName, { exact: true }).fill('新视图');
    await read.click();
    await dialog.getByRole('checkbox', { name: text.actions.create, exact: true }).check();
    await preview.click();
    await expect(alert).toContainText('缺少的底表');
    await right.query('CREATE TABLE ' + absent + '(id int); INSERT INTO ' + absent + ' VALUES(7)');
    await verifyPlan(newView, 'CREATE VIEW ' + newView);
    await right.query('DROP TABLE ' + absent + '; CREATE TABLE ' + absent + '(id int); INSERT INTO ' + absent + ' VALUES(8)');
    await apply.click();
    await expect(alert).toContainText('视图结构或依赖已变化');
    expect((await right.query('SELECT to_regclass($1) AS name', [newView])).rows).toEqual([{ name: null }]);
    await verifyPlan(newView, 'CREATE VIEW ' + newView);
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已同步并核对 1 项' })).toBeVisible();
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.structureCompare.view.apply' && task.structureSyncReceipt?.target.table === newView))
      .toMatchObject({ structureSyncReceipt: { outcome: 'verified', tables: [{ table: newView, kind: 'view', create: true, verified: 1 }] } });
    expect((await right.query('SELECT * FROM ' + newView)).rows).toEqual([{ id: 8 }]);

    await dialog.getByLabel(text.mode, { exact: true }).selectOption('existing');
    await dialog.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption({ label: '来源所有者' });
    await dialog.getByLabel(text.target + endpoint.database, { exact: true }).selectOption(database);
    await dialog.getByLabel(text.target + text.view, { exact: true }).selectOption(loopTarget);
    await sourceSelection.selectOption(loopSource);
    const definition = dialog.getByRole('checkbox', { name: text.actions.definition, exact: true });
    const originalLoopDefinition = (await left.query('SELECT pg_get_viewdef($1::regclass) AS definition', [loopTarget])).rows;
    await read.click();
    await definition.check();
    await preview.click();
    await expect(alert).toContainText('直接或间接引用自身');
    await expect(apply).toBeDisabled();
    expect((await left.query('SELECT pg_get_viewdef($1::regclass) AS definition', [loopTarget])).rows).toEqual(originalLoopDefinition);
    await sourceSelection.selectOption(incompatible);
    await read.click();
    await expect(definition).toBeDisabled();
    await expect(dialog.getByText(/目标已有输出列的名称/)).toBeVisible();
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([left.end(), right.end()]); }
});
