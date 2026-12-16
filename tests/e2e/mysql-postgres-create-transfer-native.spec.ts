import { Client } from 'pg';
import mysql from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { mysqlPostgresTransferTitle, postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 MySQL／MariaDB 和 PostgreSQL 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('跨引擎同批建表、配对外键及追加，验证并发占名与整批 DDL/DML 回滚', async ({}, info) => {
  test.setTimeout(120000);
  const name = process.env.DBARK_TRANSFER_DATABASE ?? '', mysqlDb = name + '_target';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
  const pgPort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), mysqlPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
      info.config.workers !== 1 || info.retry || !/^tabrelio_xfer_[a-f0-9]{12}$/.test(name) || !/^[a-f0-9]{64}$/.test(password) ||
      (dialect !== 'mysql' && dialect !== 'mariadb') || pgPort === mysqlPort ||
      [pgPort, mysqlPort].some(port => !Number.isInteger(port) || port < 1025 || port > 65535)) throw Error('需要本轮独占回环数据库');
  const { page } = ownedDesktopResources(info);
  const login = { host: '127.0.0.1', user: name, password };
  const target = new Client({ ...login, database: name, port: pgPort });
  let source: Awaited<ReturnType<typeof mysql.createConnection>> | undefined;
  try {
    await target.connect();
    source = await mysql.createConnection({ ...login, database: mysqlDb, port: mysqlPort, charset: 'utf8mb4_bin' });
    const enumType = "ENUM('待办','1','😀','') CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";
    await source.query(`CREATE TABLE mk_supplier (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      label VARCHAR(32) NOT NULL DEFAULT '工厂' COMMENT '公司名称', UNIQUE KEY supplier_label (label),
      state ${enumType} NOT NULL DEFAULT '😀', UNIQUE KEY supplier_state (state)) ENGINE=InnoDB COMMENT='上游供应商'`);
    await source.query("INSERT INTO mk_supplier (id,label,state) VALUES (7,'甲','1'),(8,'乙','')");
    await source.query('ALTER TABLE mk_supplier AUTO_INCREMENT=42');
    await source.query(`CREATE TABLE mk_shipment (id INT PRIMARY KEY, supplier_id INT UNSIGNED NOT NULL, flags BIT(5),
      amount DECIMAL(30,8) NOT NULL DEFAULT 0, raw VARBINARY(8), data JSON, state ${enumType},
      KEY shipment_amount (amount), CONSTRAINT nonnegative_amount CHECK (amount >= 0.00),
      CONSTRAINT known_shipment CHECK (id IN (91, 92, 93)),
      CONSTRAINT mk_supplier_fk FOREIGN KEY (supplier_id) REFERENCES mk_supplier(id) ON DELETE CASCADE,
      CONSTRAINT mk_supplier_state_fk FOREIGN KEY (state) REFERENCES mk_supplier(state)) ENGINE=InnoDB`);
    await source.query(`INSERT INTO mk_shipment VALUES (91,7,b'10001',9007199254740993.01234000,X'00FF','{"count":9007199254740993}','1'),
      (92,8,b'00101',0,X'',NULL,NULL)`);
    const template = 'CREATE TABLE mk_template (id INT PRIMARY KEY, label VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin, ' +
      "created_at DATETIME(3) DEFAULT (UTC_TIMESTAMP(3)), CONSTRAINT present_label CHECK (label IS NOT NULL), " +
      "CONSTRAINT known_label CHECK (label IN ('此行不会复制', '仅结构')), ";
    await source.query(template + (dialect === 'mysql' ?
      'CONSTRAINT inactive_id CHECK (id > 0) NOT ENFORCED) ENGINE=InnoDB' :
      'CONSTRAINT manual_id CHECK (id + 1 > 0)) ENGINE=InnoDB'));
    await source.query("INSERT INTO mk_template(id,label) VALUES (17,'此行不会复制')");
    await source.query('CREATE TABLE mk_seed (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('INSERT INTO mk_seed VALUES (2)');
    await source.query('CREATE TABLE mk_ref_parent (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('CREATE TABLE mk_dep_base (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('CREATE TABLE mk_dep_mid (id INT PRIMARY KEY, base_id INT, FOREIGN KEY (base_id) REFERENCES mk_dep_base(id)) ENGINE=InnoDB');
    await source.query(`CREATE TABLE mk_ref_child (id INT PRIMARY KEY, parent_id INT, middle_id INT,
      FOREIGN KEY (parent_id) REFERENCES mk_ref_parent(id), FOREIGN KEY (middle_id) REFERENCES mk_dep_mid(id)) ENGINE=InnoDB`);
    await source.query('INSERT INTO mk_ref_parent VALUES (10), (11)');
    await source.query('INSERT INTO mk_dep_base VALUES (50), (51)');
    await source.query('INSERT INTO mk_dep_mid VALUES (20,50)');
    await source.query('INSERT INTO mk_ref_child VALUES (101,10,20)');
    await target.query('CREATE TABLE public.mk_existing (id int PRIMARY KEY); INSERT INTO public.mk_existing VALUES (1)');
    await target.query(`CREATE TABLE public.mk_ref_destination (owner_id int PRIMARY KEY, label text NOT NULL);
      INSERT INTO public.mk_ref_destination VALUES (10,'目标父键');
      CREATE FUNCTION public.reject_ref_inserts() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '父表禁止插入'; END $$;
      CREATE TRIGGER reject_ref BEFORE INSERT ON public.mk_ref_destination FOR EACH ROW EXECUTE FUNCTION public.reject_ref_inserts();`);
    for (const name of ['mk_bulk_alpha', 'mk_bulk_beta', 'mk_bulk_taken'])
      await source.query('CREATE TABLE ?? (id INT PRIMARY KEY) ENGINE=InnoDB', [name]);
    await source.query('INSERT INTO mk_bulk_alpha VALUES (18)');
    await target.query('CREATE SEQUENCE public.mk_bulk_taken');
    const profiles: ConnectionProfile[] = [
      { ...login, database: mysqlDb, port: mysqlPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
      { ...login, database: name, port: pgPort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
    ];
    const ids = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const profile of profiles) ids.push((await window.dbark.invoke('connections.save', profile)).id);
      return ids;
    }, profiles);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
    await page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true }).getByLabel(text.direction).selectOption('reverse');
    const dialog = page.getByRole('dialog', { name: mysqlPostgresTransferTitle, exact: true });
    await dialog.getByLabel(text.mysqlSource + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel(text.postgresTarget + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await dialog.getByLabel(text.mysqlSource + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await dialog.getByLabel(text.postgresTarget + endpoint.database, { exact: true }).selectOption(name);
    await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('create-structure');
    await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption('public');
    await dialog.getByRole('button', { name: text.suggestPairs, exact: true }).click();
    const suggested = dialog.getByRole('group', { name: text.suggestedPairs, exact: true });
    await suggested.getByRole('searchbox', { name: text.filterPairs, exact: true }).fill('mk_bulk_');
    await expect(suggested.getByRole('checkbox')).toHaveCount(2);
    await expect(suggested.getByText('mk_bulk_taken')).toHaveCount(0);
    await suggested.getByRole('button', { name: text.selectMatchingPairs, exact: true }).click();
    await suggested.getByRole('button', { name: text.addSuggestedPairs(2), exact: true }).click();
    await dialog.getByRole('button', { name: text.previewTransfer, exact: true }).click();
    await expect(dialog.getByRole('region', { name: text.previewTransfer })).toContainText('mk_bulk_beta');
    await dialog.getByRole('button', { name: text.applyTransfer, exact: true }).click();
    await expect(dialog.getByRole('status')).toContainText(text.created(2, 0));
    expect((await target.query(`SELECT relname, relkind::text FROM pg_class WHERE relname LIKE 'mk_bulk_%' AND relkind IN ('r','S') ORDER BY relname`)).rows)
      .toEqual([{ relname: 'mk_bulk_alpha', relkind: 'r' }, { relname: 'mk_bulk_beta', relkind: 'r' }, { relname: 'mk_bulk_taken', relkind: 'S' }]);
    expect((await target.query('SELECT id FROM public.mk_bulk_alpha UNION ALL SELECT id FROM public.mk_bulk_beta')).rows).toEqual([]);
    for (const name of ['mk_bulk_alpha', 'mk_bulk_beta'])
      await dialog.getByRole('button', { name: text.remove + ' "public"."' + name + '"', exact: true }).click();
    await target.query(`CREATE SCHEMA paired;
      CREATE TABLE paired.mk_bulk_alpha(id int PRIMARY KEY);
      INSERT INTO paired.mk_bulk_alpha VALUES (100);
      CREATE TABLE public.mk_dep_base(id int PRIMARY KEY);
      INSERT INTO public.mk_dep_base VALUES (900);
      CREATE TABLE paired.mk_dep_base(id int PRIMARY KEY, label text NOT NULL);
      INSERT INTO paired.mk_dep_base VALUES (50,'指定 schema 内的父表');
      CREATE SEQUENCE paired.mk_bulk_taken;`);
    await source.query('INSERT INTO mk_bulk_beta VALUES (19)');
    await dialog.getByLabel(text.targetMode, { exact: true }).selectOption('append');
    await dialog.getByRole('button', { name: text.suggestPairs, exact: true }).click();
    await suggested.getByRole('searchbox', { name: text.filterPairs, exact: true }).fill('mk_bulk_alpha');
    await expect(suggested.getByRole('checkbox')).toHaveCount(0);
    await suggested.getByLabel(text.suggestionSchema).selectOption('paired');
    await suggested.getByRole('checkbox', { name: 'mk_bulk_alpha → "paired"."mk_bulk_alpha"', exact: true }).check();
    await suggested.getByLabel(text.suggestionMode).selectOption('create');
    await expect(suggested.getByLabel(text.suggestionSchema)).toHaveValue('paired');
    await expect(suggested.getByRole('button', { name: text.addSuggestedPairs(0), exact: true })).toBeDisabled();
    await suggested.getByRole('searchbox', { name: text.filterPairs, exact: true }).fill('mk_bulk_');
    await expect(suggested.getByRole('checkbox', { name: `mk_bulk_alpha → "paired"."mk_bulk_alpha" · ${text.append}`, exact: true })).toBeVisible();
    await expect(suggested.getByRole('checkbox', { name: `mk_bulk_beta → "paired"."mk_bulk_beta" · ${text.create}`, exact: true })).toBeVisible();
    await expect(suggested.getByRole('checkbox')).toHaveCount(2);
    await suggested.getByRole('button', { name: text.selectMatchingPairs, exact: true }).click();
    await suggested.getByRole('button', { name: text.addSuggestedPairs(2), exact: true }).click();
    await dialog.getByRole('button', { name: text.previewTransfer, exact: true }).click();
    await dialog.getByRole('button', { name: text.applyTransfer, exact: true }).click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.created(1, 2));
    expect((await target.query('SELECT id FROM paired.mk_bulk_alpha ORDER BY id')).rows).toEqual([{ id: 18 }, { id: 100 }]);
    expect((await target.query('SELECT id FROM paired.mk_bulk_beta')).rows).toEqual([{ id: 19 }]);
    expect((await target.query('SELECT id FROM public.mk_bulk_beta')).rows).toEqual([]);
    for (const table of ['mk_bulk_alpha', 'mk_bulk_beta'])
      await dialog.getByRole('button', { name: `${text.remove} "paired"."${table}"`, exact: true }).click();
    const add = async (from: string, to: string, mode: 'append' | 'create' | 'create-structure' | 'reference', targetSchema = 'public') => {
      const qualified = `"${targetSchema}"."${to}"`;
      await dialog.getByLabel(text.targetMode, { exact: true }).selectOption(mode);
      await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption(from);
      if (mode === 'append' || mode === 'reference') await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption(qualified);
      else {
        await dialog.getByLabel(text.targetSchema, { exact: true }).selectOption(targetSchema);
        await dialog.getByLabel(text.targetTableName, { exact: true }).fill(to);
      }
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await expect(dialog.getByRole('button', { name: `${text.remove} ${qualified}`, exact: true })).toBeVisible();
    };
    await add('mk_shipment', 'mk_shipment_in', 'create');
    await add('mk_supplier', 'mk_supplier_in', 'create');
    await add('mk_template', 'mk_template_in', 'create-structure');
    await add('mk_seed', 'mk_existing', 'append');
    await dialog.getByLabel('"public"."mk_supplier_in" id ' + text.targetField, { exact: true }).fill('supplier_key');
    await dialog.getByLabel('"public"."mk_shipment_in" amount ' + text.targetField, { exact: true }).fill('net_amount');
    const filter = dialog.locator('details').filter({ hasText: '→ "public"."mk_supplier_in"' }).getByText(text.filter, { exact: true });
    await filter.click();
    const form = filter.locator('..').locator('form.filter-rule-form');
    await form.getByLabel(zh.table.text009).selectOption('id');
    await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await form.getByLabel(zh.table.text011).fill('7');
    await form.locator('button[type="submit"]').click();
    const review = dialog.getByRole('button', { name: text.previewTransfer, exact: true });
    const submit = dialog.getByRole('button', { name: text.applyTransfer, exact: true });
    const outcome = dialog.getByRole('alert');
    const preview = async () => {
      await review.click();
      await expect.poll(async () => await submit.isVisible() ? '就绪' : (await outcome.allTextContents()).join('；'), { timeout: 18000 }).toBe('就绪');
    };
    await preview();
    await expect(dialog.locator('pre').filter({ hasText: 'CREATE TABLE "public"."mk_supplier_in"' })).toContainText('AS ENUM (');
    await expect(dialog.locator('pre').filter({ hasText: 'FOREIGN KEY ("supplier_id")' })).toContainText('"mk_supplier_in" ("supplier_key")');
    await expect(dialog.locator('pre').filter({ hasText: 'CREATE TABLE "public"."mk_shipment_in"' })).toContainText('"net_amount" >= 0');
    const manualCheck = dialect === 'mysql' ? 'inactive_id' : 'manual_id';
    await expect(dialog.getByText('来源 CHECK「' + manualCheck + '」需要在目标重新配置', { exact: true })).toBeVisible();
    await target.query('CREATE TABLE public.mk_supplier_in (guard int)');
    await submit.click();
    await expect(outcome).toContainText('同名关系');
    expect((await target.query('SELECT column_name FROM information_schema.columns WHERE table_name=\'mk_supplier_in\'')).rows).toEqual([{ column_name: 'guard' }]);
    await target.query('DROP TABLE public.mk_supplier_in');
    await preview();
    await submit.click();
    await expect(outcome).toContainText('本次建表也已回滚');
    expect((await target.query(`SELECT count(*) FROM pg_catalog.pg_class WHERE relname IN ('mk_supplier_in','mk_shipment_in','mk_template_in')`)).rows)
      .toEqual([{ count: '0' }]);
    expect((await target.query('SELECT id FROM public.mk_existing ORDER BY id')).rows).toEqual([{ id: 1 }]);
    await filter.locator('..').locator('.filter-chip-remove').click();
    await preview();
    await submit.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.created(3, 5));
    expect((await target.query(`SELECT supplier_key, label FROM public.mk_supplier_in ORDER BY supplier_key`)).rows)
      .toEqual([{ supplier_key: '7', label: '甲' }, { supplier_key: '8', label: '乙' }]);
    expect((await target.query(`INSERT INTO public.mk_supplier_in DEFAULT VALUES RETURNING supplier_key, label, state::text`)).rows)
      .toEqual([{ supplier_key: '42', label: '工厂', state: '😀' }]);
    expect((await target.query("SELECT enum_range(state)::text[] AS labels FROM public.mk_supplier_in LIMIT 1")).rows)
      .toEqual([{ labels: ['待办', '1', '😀', ''] }]);
    expect((await target.query("SELECT state::text FROM public.mk_supplier_in ORDER BY supplier_key")).rows)
      .toEqual([{ state: '1' }, { state: '' }, { state: '😀' }]);
    expect((await target.query("SELECT state::text FROM public.mk_shipment_in ORDER BY id")).rows)
      .toEqual([{ state: '1' }, { state: null }]);
    expect((await target.query(`SELECT id,flags::text,net_amount::text AS amount,encode(raw,'hex') AS raw,data::text FROM public.mk_shipment_in ORDER BY id`)).rows)
      .toEqual([{ id: 91, flags: '10001', amount: '9007199254740993.01234000', raw: '00ff', data: expect.stringContaining('9007199254740993') },
        { id: 92, flags: '00101', amount: '0.00000000', raw: '', data: null }]);
    expect((await target.query('SELECT id FROM public.mk_template_in')).rows).toEqual([]);
    await expect(target.query('INSERT INTO public.mk_shipment_in(id,supplier_id,net_amount) VALUES (93,7,-0.00000001)')).rejects.toMatchObject({ code: '23514' });
    await expect(target.query('INSERT INTO public.mk_shipment_in(id,supplier_id,net_amount) VALUES (94,7,0)')).rejects.toMatchObject({ code: '23514' });
    await expect(target.query('INSERT INTO public.mk_template_in(id,label) VALUES (1,NULL)')).rejects.toMatchObject({ code: '23514' });
    await target.query("SET TIME ZONE 'Asia/Kolkata'");
    await expect(target.query("INSERT INTO public.mk_template_in(id,label) VALUES (1,'其它状态')")).rejects.toMatchObject({ code: '23514' });
    await target.query("INSERT INTO public.mk_template_in(id,label) VALUES (-2,'仅结构 ')");
    expect((await target.query(`SELECT ABS(EXTRACT(EPOCH FROM (created_at-timezone('UTC', statement_timestamp())))) < 30 AS utc_default
      FROM public.mk_template_in`)).rows).toEqual([{ utc_default: true }]);
    expect((await target.query('SELECT id FROM public.mk_existing ORDER BY id')).rows).toEqual([{ id: 1 }, { id: 2 }]);
    expect((await target.query("SELECT obj_description('public.mk_supplier_in'::regclass) AS comment")).rows).toEqual([{ comment: '上游供应商' }]);
    for (const table of ['mk_shipment_in', 'mk_supplier_in', 'mk_template_in', 'mk_existing'])
      await dialog.getByRole('button', { name: `${text.remove} "public"."${table}"`, exact: true }).click();
    await add('mk_ref_parent', 'mk_ref_destination', 'reference');
    await dialog.getByLabel(`"public"."mk_ref_destination" id ${text.targetField}`, { exact: true }).selectOption('owner_id');
    await add('mk_ref_child', 'mk_ref_child_copy', 'create', 'paired');
    await dialog.getByRole('button', { name: text.includeParents, exact: true }).click();
    await expect(dialog.getByText(text.parentsAdded(1, 1), { exact: true })).toBeVisible();
    await preview();
    await expect(dialog.getByRole('row').filter({ hasText: '→ "public"."mk_ref_destination"' })).toContainText(text.reference);
    await expect(dialog.locator('pre').filter({ hasText: 'FOREIGN KEY ("parent_id")' })).toContainText('"mk_ref_destination" ("owner_id")');
    await expect(dialog.locator('pre').filter({ hasText: 'FOREIGN KEY ("base_id")' })).toContainText('"paired"."mk_dep_base" ("id")');
    await submit.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.created(2, 2));
    expect((await target.query('SELECT owner_id, label FROM public.mk_ref_destination')).rows).toEqual([{ owner_id: 10, label: '目标父键' }]);
    expect((await target.query('SELECT id FROM public.mk_dep_base')).rows).toEqual([{ id: 900 }]);
    expect((await target.query('SELECT id, label FROM paired.mk_dep_base')).rows).toEqual([{ id: 50, label: '指定 schema 内的父表' }]);
    expect((await target.query('SELECT id, base_id FROM paired.mk_dep_mid')).rows).toEqual([{ id: 20, base_id: 50 }]);
    expect((await target.query('SELECT id, parent_id, middle_id FROM paired.mk_ref_child_copy')).rows).toEqual([{ id: 101, parent_id: 10, middle_id: 20 }]);
    await expect(target.query('INSERT INTO paired.mk_ref_child_copy VALUES (102,11,20)')).rejects.toMatchObject({ code: '23503' });
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await source?.end(); await target.end(); }
  await confirmOwnedDesktopExit(info);
});
