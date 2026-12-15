import { Client } from 'pg';
import type { Locator } from '@playwright/test';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text } from '../../src/shared/postgresStructureCompare';
import { postgresStructureBatchProfilesZh as profileText, postgresStructureBatchZh as batchText } from '../../src/renderer/locales/postgresStructureBatch.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_STRUCTURE_RENAME_NATIVE !== '1', '仅使用本轮隔离 PostgreSQL 库');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('PostgreSQL 单表和批量结构同步原位改名并保留数据与依赖', async ({}, info) => {
  test.setTimeout(120000);
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', targetDatabase = process.env.DBARK_POSTGRES_TRANSFER_DATABASE ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) || info.retry || info.config.workers !== 1 ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || targetDatabase !== database + '_target' || user !== database ||
      !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535 ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要本轮独占源码和回环 PostgreSQL');
  const { page } = ownedDesktopResources(info);
  const connection = { host: '127.0.0.1', port, user, password, connectionTimeoutMillis: 2000 };
  const left = new Client({ ...connection, database }), right = new Client({ ...connection, database: targetDatabase });
  const single = '"public"."rename_single"', parent = '"public"."rename_batch_parent"', child = '"public"."rename_batch_child"';
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${single}(id integer PRIMARY KEY, "新 名" text, qty integer NOT NULL DEFAULT 42, new_label varchar(8) DEFAULT '来源值');
      COMMENT ON COLUMN ${single}.qty IS '来源数量';
      CREATE TABLE ${parent}(new_code integer PRIMARY KEY DEFAULT 17);
      CREATE TABLE ${child}(parent_code integer, CONSTRAINT batch_parent_fk FOREIGN KEY (parent_code) REFERENCES ${parent}(new_code))`);
    await right.query(`CREATE TABLE ${single}(id integer PRIMARY KEY, "旧 名" text NOT NULL DEFAULT '留用', old_qty bigint DEFAULT 7,
        old_label text DEFAULT '目标值', CONSTRAINT original_label_check CHECK (old_label IS NOT NULL));
      CREATE UNIQUE INDEX original_name_key ON ${single}("旧 名");
      CREATE INDEX original_label_idx ON ${single}(old_label);
      COMMENT ON INDEX original_label_idx IS '保留索引备注';
      COMMENT ON COLUMN ${single}."旧 名" IS '原目标备注';
      COMMENT ON COLUMN ${single}.old_qty IS '目标数量';
      INSERT INTO ${single}(id, "旧 名", old_qty) VALUES (1, '保留数据', NULL);
      CREATE VIEW public.rename_view AS SELECT "旧 名" AS stable_name FROM ${single};
      CREATE TABLE public.ref_original(value text REFERENCES ${single}("旧 名"));
      INSERT INTO public.ref_original VALUES ('保留数据');
      CREATE TABLE ${parent}(old_code smallint PRIMARY KEY); INSERT INTO ${parent} VALUES (7);
      CREATE TABLE ${child}(parent_code integer); INSERT INTO ${child} VALUES (99)`);
    const profile = (name: string, db: string): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: connection.host, port, user, password,
      database: db, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('改名来源', database), profile('改名目标', targetDatabase)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const modal = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [side, name, db] of [[text.source, '改名来源', database], [text.target, '改名目标', targetDatabase]]) {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: name });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(single);
    }
    const button = (scope: Locator, name: string) => scope.getByRole('button', { name, exact: true });
    const compare = () => button(modal, text.run).click();
    async function pair(source: string, target: string) {
      await modal.getByLabel(text.renameSourceColumn, { exact: true }).selectOption(source);
      await modal.getByLabel(text.renameTargetColumn, { exact: true }).selectOption(target);
      await button(modal, text.addColumnPair).click();
    }
    const column = async () => (await right.query(`SELECT attnum, attname, attnotnull, atthasdef, col_description(attrelid, attnum) AS comment
      FROM pg_attribute WHERE attrelid=$1::regclass AND attnum=2`, [single])).rows[0];
    const dependency = async () => (await right.query("SELECT 'public.original_name_key'::regclass::oid AS index_oid, 'public.rename_view'::regclass::oid AS view_oid, oid AS fk_oid FROM pg_constraint WHERE conrelid='public.ref_original'::regclass")).rows[0];
    const original = await column(), identities = await dependency();
    await compare();
    await pair('新 名', '旧 名');
    await pair('qty', 'old_qty');
    await pair('new_label', 'old_label');
    const fieldAttribute = (category: 'column-type' | 'default' | 'nullability' | 'column-comment', name: string) =>
      modal.getByRole('checkbox', { name: `${text.categories[category]} ${name}`, exact: true });
    const qtyType = fieldAttribute('column-type', 'qty'), qtyDefault = fieldAttribute('default', 'qty');
    const qtyDefaultRow = modal.getByRole('row').filter({ has: page.getByRole('cell', { name: 'qty', exact: true }) })
      .filter({ has: page.getByRole('cell', { name: text.categories.default, exact: true }) });
    await expect(qtyDefaultRow).toContainText(text.renameDefaultRequiresType);
    await expect(qtyDefault).toHaveCount(0);
    await qtyType.check();
    await qtyDefault.check();
    await qtyType.uncheck();
    await expect(qtyDefaultRow).toContainText(text.renameDefaultRequiresType);
    await expect(qtyDefault).toHaveCount(0);
    await qtyType.check();
    await expect(qtyDefault).not.toBeChecked();
    await fieldAttribute('column-type', 'new_label').check();
    for (const category of ['default', 'nullability', 'column-comment'] as const)
      await fieldAttribute(category, 'qty').check();
    const applyPaired = async (afterPreview?: () => Promise<unknown>) => {
      await button(modal, text.preview).click();
      const sql = modal.getByRole('group', { name: text.statements, exact: true }).locator('pre');
      await expect(sql).toContainText(`ALTER TABLE ONLY ${single} RENAME COLUMN "旧 名" TO "新 名";`);
      await expect(sql).toContainText('ALTER COLUMN "new_label" TYPE pg_catalog.varchar(8)');
      expect(await sql.innerText()).toContain(`ALTER TABLE ONLY ${single} ALTER COLUMN "qty" SET DEFAULT (42);`);
      expect(await sql.innerText()).toContain(`ALTER TABLE ONLY ${single} ALTER COLUMN "qty" SET NOT NULL;`);
      expect(await sql.innerText()).toContain(`COMMENT ON COLUMN ${single}."qty" IS E'来源数量';`);
      await modal.getByLabel(text.confirmation, { exact: true }).fill(targetDatabase + '.' + single);
      await afterPreview?.();
      await button(modal, text.apply).click();
    };
    await applyPaired(() => right.query(`UPDATE ${single} SET old_label='12345678 '`));
    await expect(modal.getByRole('alert')).toContainText('目标存量文本超出新长度：new_label');
    expect((await right.query(`SELECT old_label FROM ${single}`)).rows).toEqual([{ old_label: '12345678 ' }]);
    await right.query(`UPDATE ${single} SET old_label='原始文本'`);
    await applyPaired();
    await expect(modal.getByRole('alert')).toContainText(/null values/i);
    expect(await column()).toEqual(original);
    expect(await dependency()).toEqual(identities);
    expect((await right.query(`SELECT old_qty FROM ${single}`)).rows).toEqual([{ old_qty: null }]);
    await right.query(`UPDATE ${single} SET old_qty = 19`);
    await applyPaired();
    await expect(modal.getByRole('status')).toContainText('已同步并核对 8 项');
    expect(await column()).toEqual({ ...original, attname: '新 名' });
    expect(await dependency()).toEqual(identities);
    expect((await right.query('SELECT stable_name FROM public.rename_view')).rows).toEqual([{ stable_name: '保留数据' }]);
    expect((await right.query(`SELECT qty FROM ${single} WHERE id=1`)).rows).toEqual([{ qty: 19 }]);
    expect((await right.query(`SELECT new_label, pg_typeof(new_label)::text AS type FROM ${single} WHERE id=1`)).rows)
      .toEqual([{ new_label: '原始文本', type: 'character varying' }]);
    expect((await right.query(`INSERT INTO ${single}(id) VALUES (2) RETURNING "新 名", qty, new_label`)).rows)
      .toEqual([{ '新 名': '留用', qty: 42, new_label: '目标值' }]);
    expect((await right.query("SELECT obj_description('original_label_idx'::regclass, 'pg_class') AS comment")).rows)
      .toEqual([{ comment: '保留索引备注' }]);
    await expect(right.query(`UPDATE ${single} SET new_label=NULL WHERE id=1`)).rejects.toMatchObject({ code: '23514' });
    expect((await right.query(`SELECT attnotnull, col_description(attrelid, attnum) AS comment FROM pg_attribute WHERE attrelid=$1::regclass AND attname='qty'`, [single])).rows)
      .toEqual([{ attnotnull: true, comment: '来源数量' }]);

    await button(modal, batchText.open).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    await button(batch, batchText.load).click();
    await batch.getByLabel(batchText.filter, { exact: true }).fill('rename_batch_');
    await button(batch, batchText.pairSame).click();
    for (const table of [child, parent]) {
      const row = batch.getByRole('row').filter({ has: page.getByRole('cell', { name: table, exact: true }) });
      await button(row, batchText.inspect).click();
      await compare();
      if (table === parent) {
        await pair('new_code', 'old_code');
        await fieldAttribute('column-type', 'new_code').check();
        await fieldAttribute('default', 'new_code').check();
      } else await modal.getByRole('checkbox', { name: '约束 batch_parent_fk', exact: true }).check();
      await button(modal, batchText.stage).click();
    }
    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('重复同步字段改名');
    await button(profiles, profileText.add).click();
    await expect(profiles.getByLabel(profileText.select, { exact: true })).toHaveValue('重复同步字段改名');
    await right.query(`ALTER TABLE ${parent} RENAME COLUMN old_code TO drifted_code`);
    await button(profiles, profileText.apply).click();
    await expect(profiles.getByRole('alert')).toContainText(batchText.changedColumnPair(parent, 'new_code', 'old_code'));
    await expect(button(batch, batchText.batchPlan)).toBeEnabled();
    await right.query(`ALTER TABLE ${parent} RENAME COLUMN drifted_code TO old_code`);
    await button(profiles, profileText.apply).click();
    await expect(profiles).toContainText(profileText.applied);
    await expect(button(batch, batchText.batchPlan)).toHaveCount(0);
    await button(batch, batchText.swap).click();
    await expect(batch.getByLabel(batchText.source + endpoint.database, { exact: true })).toHaveValue(targetDatabase);
    await button(batch, batchText.swap).click();
    await expect(batch.getByLabel(batchText.source + endpoint.database, { exact: true })).toHaveValue(database);
    await button(batch, batchText.run).click();
    await button(batch, batchText.stageSavedColumnPairs).click();
    await expect(batch.getByText('old_code → new_code', { exact: false }).last()).toBeVisible();
    const parentRow = batch.getByRole('row').filter({ has: page.getByRole('cell', { name: parent, exact: true }) });
    await button(parentRow, batchText.inspect).click();
    await compare();
    await expect(fieldAttribute('column-type', 'new_code')).toBeChecked();
    const defaultValue = modal.getByRole('checkbox', { name: `${text.categories.default} new_code`, exact: true });
    await expect(defaultValue).toBeChecked();
    await button(modal, batchText.stage).click();
    await button(parentRow, batchText.inspect).click();
    await compare();
    await expect(defaultValue).toBeChecked();
    await button(modal, batchText.stage).click();
    const childRow = batch.getByRole('row').filter({ has: page.getByRole('cell', { name: child, exact: true }) });
    await button(childRow, batchText.inspect).click();
    await compare();
    await modal.getByRole('checkbox', { name: '约束 batch_parent_fk', exact: true }).check();
    await button(modal, batchText.stage).click();
    const batchPreview = batch.getByRole('group', { name: batchText.batchSql });
    const applyBatch = () => button(batch, batchText.batchApply).click();
    const plan = async () => {
      await button(batch, batchText.batchPlan).click();
      const sql = await batchPreview.locator('pre').innerText();
      const rename = sql.indexOf(`ALTER TABLE ONLY ${parent} RENAME COLUMN "old_code" TO "new_code"`);
      const changeType = sql.indexOf(`ALTER TABLE ONLY ${parent} ALTER COLUMN "new_code" TYPE integer`);
      const setDefault = sql.indexOf(`ALTER TABLE ONLY ${parent} ALTER COLUMN "new_code" SET DEFAULT (17)`);
      expect(rename).toBeGreaterThanOrEqual(0);
      expect(changeType).toBeGreaterThan(rename);
      expect(setDefault).toBeGreaterThan(changeType);
      expect(sql.indexOf('ADD CONSTRAINT "batch_parent_fk"')).toBeGreaterThan(setDefault);
      await batchPreview.getByLabel(batchText.batchConfirm, { exact: true }).fill(targetDatabase);
    };
    const parentUnchanged = async () => expect((await right.query(`SELECT old_code FROM ${parent}`)).rows).toEqual([{ old_code: 7 }]);
    await plan();
    await right.query(`COMMENT ON TABLE ${parent} IS '预览后变化'`);
    await applyBatch();
    await expect(batch.getByRole('alert')).toContainText(text.stale);
    await parentUnchanged();
    await right.query(`COMMENT ON TABLE ${parent} IS NULL`);
    await plan();
    await applyBatch();
    await expect(batch.getByRole('alert')).toContainText(/foreign key constraint/i);
    await parentUnchanged();
    await right.query(`UPDATE ${child} SET parent_code = 7`);
    await plan();
    await applyBatch();
    await expect(batch.getByRole('status')).toContainText('已同步并核对');
    expect((await right.query(`SELECT new_code FROM ${parent}`)).rows).toEqual([{ new_code: 7 }]);
    expect((await right.query(`INSERT INTO ${parent} DEFAULT VALUES RETURNING new_code`)).rows).toEqual([{ new_code: 17 }]);
    const [foreign] = (await right.query("SELECT pg_get_constraintdef(oid) AS sql FROM pg_constraint WHERE conname='batch_parent_fk'")).rows;
    expect(foreign.sql).toContain('REFERENCES rename_batch_parent(new_code)');
    await expect(right.query(`INSERT INTO ${child} VALUES (99)`)).rejects.toMatchObject({ code: '23503' });
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([left.end(), right.end()]); }
});
