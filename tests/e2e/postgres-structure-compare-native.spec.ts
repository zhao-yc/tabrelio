import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text } from '../../src/shared/postgresStructureCompare';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_STRUCTURE_COMPARE_NATIVE !== '1', '仅运行本轮隔离 PostgreSQL 结构同步');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

test('PostgreSQL 跨库结构比较与同步保留未勾选定义，失败时回滚已执行 DDL', async ({}, info) => {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', targetDatabase = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT), targetPort = Number(process.env.DBARK_POSTGRES_TARGET_PORT ?? port);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) || info.retry || info.config.workers !== 1 ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || (targetDatabase !== database + '_target' && (targetPort === port || targetDatabase !== database)) ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || [port, targetPort].some(value => !Number.isInteger(value) || value <= 1024 || value > 65535) ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要本轮独占源码和 PostgreSQL 回环连接');
  const { page } = ownedDesktopResources(info);
  const options = { host: '127.0.0.1', user, password, connectionTimeoutMillis: 2000 };
  const left = new Client({ ...options, port, database });
  const right = new Client({ ...options, port: targetPort, database: targetDatabase });
  const blocker = new Client({ ...options, port: targetPort, database: targetDatabase });
  const sourceTable = '"public"."结构源"', targetTable = '"public"."结构目标"', parent = '"public"."结构父项"';
  try {
    await left.connect(); await right.connect(); await blocker.connect();
    for (const client of [left, right]) {
      await client.query(`CREATE TABLE ${parent}(id integer PRIMARY KEY); INSERT INTO ${parent} VALUES (7)`);
    }
    await left.query(`CREATE FUNCTION public.source_struct_default() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1';
      CREATE TABLE ${sourceTable}(
        id int CONSTRAINT structure_pk PRIMARY KEY, qty int NOT NULL DEFAULT 3, label varchar(30) DEFAULT '新',
        amount numeric(12,2), held text, secret_number int DEFAULT public.source_struct_default(), parent_id int, parent_code int,
        feature text NOT NULL DEFAULT '已启用', calculated int GENERATED ALWAYS AS (qty * 2) STORED,
        CONSTRAINT "数量约束" CHECK (qty >= 0),
        CONSTRAINT "外部引用" FOREIGN KEY (parent_code) REFERENCES ${parent}(id),
        CONSTRAINT "本表引用" FOREIGN KEY (parent_id) REFERENCES ${sourceTable}(id));
      CREATE INDEX "方法索引" ON ${sourceTable}(label DESC) WHERE label IS NOT NULL;
      COMMENT ON CONSTRAINT structure_pk ON ${sourceTable} IS '主键说明';
      COMMENT ON TABLE ${sourceTable} IS '来源表备注';
      COMMENT ON COLUMN ${sourceTable}.feature IS '新增字段备注';
      COMMENT ON COLUMN ${sourceTable}.held IS '来源字段说明'`);
    await right.query(`CREATE TABLE ${targetTable}(
        id int CONSTRAINT structure_pk PRIMARY KEY, qty int DEFAULT 1, label varchar(10) DEFAULT '旧',
        amount numeric(5,2), held text, secret_number int DEFAULT 2, parent_id int, parent_code int, old text,
        CONSTRAINT "数量约束" CHECK (qty >= -10));
      CREATE INDEX "方法索引" ON ${targetTable}(id);
      CREATE INDEX "额外索引" ON ${targetTable}(old);
      COMMENT ON TABLE ${targetTable} IS '原目标备注';
      COMMENT ON COLUMN ${targetTable}.held IS '原目标字段说明';
      INSERT INTO ${targetTable} VALUES (1,5,'保留',99.87,'目标行',2,NULL,7,'独有'),(2,NULL,'空数量',0,NULL,2,1,7,NULL)`);
    const writer = user + '_writer';
    await left.query('GRANT SELECT ON ' + sourceTable + ' TO ' + writer);
    await right.query('GRANT SELECT ON ' + targetTable + ' TO ' + writer);
    const profile = (name: string, db: string, dbPort: number, login = user): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort, database: db,
      user: login, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('比较来源', database, port), profile('同步目标', targetDatabase, targetPort),
      profile('来源别名', database, port, writer), profile('只读目标', targetDatabase, targetPort, writer)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('结构比较窗口归属已变化'); })).click();
    const modal = page.getByRole('dialog', { name: text.title, exact: true });
    const choose = async (side: string, connection: string, db: string, table: string) => {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(table);
    };
    const compare = modal.getByRole('button', { name: text.run, exact: true });
    const preview = modal.getByRole('button', { name: text.preview, exact: true });
    const apply = modal.getByRole('button', { name: text.apply, exact: true });
    const confirmation = modal.getByLabel(text.confirmation, { exact: true });
    const alert = modal.getByRole('alert');
    await choose(text.source, '比较来源', database, sourceTable);
    await choose(text.target, '来源别名', database, sourceTable);
    await compare.click();
    await expect(alert).toContainText('来源和目标指向同一张');
    await choose(text.target, '只读目标', targetDatabase, targetTable);
    await compare.click();
    await expect(modal.getByText('目标需要有结构修改权限的普通表', { exact: true }).first()).toBeVisible();
    await expect(preview).toBeDisabled();

    await choose(text.target, '同步目标', targetDatabase, targetTable);
    const optionsToSync = [
      '字段定义 feature', '字段定义 calculated', '字段定义 amount', '字段定义 label', '默认值 qty', '默认值 label', '可空性 qty',
      '约束 structure_pk', '约束 数量约束', '约束 外部引用', '约束 本表引用', '索引 方法索引', '索引 额外索引', '表备注',
    ];
    const select = async () => {
      await compare.click();
      for (const name of optionsToSync) await modal.getByRole('checkbox', { name, exact: true }).check();
      await expect(modal.getByRole('row').filter({ hasText: 'secret_number' })).toContainText('依赖目标库尚未核对');
      await expect(modal.getByRole('row').filter({ has: page.getByRole('cell', { name: 'old', exact: true }) })).toContainText('删除字段');
    };
    const plan = async () => {
      await preview.click();
      await expect(confirmation).toBeVisible();
      await expect(modal.getByText(/DROP INDEX .*额外索引/)).toBeVisible();
      await expect(modal.getByText(/DROP CONSTRAINT "structure_pk"/)).toHaveCount(0);
      await expect(apply).toBeDisabled();
      await confirmation.fill(targetDatabase + '.' + targetTable);
      await expect(apply).toBeEnabled();
    };
    const fingerprint = async () => (await right.query(`
      SELECT (SELECT pg_catalog.jsonb_agg(a.attname ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped) AS columns,
        (SELECT pg_catalog.jsonb_agg(pg_get_constraintdef(c.oid) ORDER BY c.conname) FROM pg_constraint c WHERE c.conrelid=$1::regclass) AS constraints,
        (SELECT pg_catalog.jsonb_agg(pg_get_indexdef(x.indexrelid) ORDER BY x.indexrelid) FROM pg_index x WHERE x.indrelid=$1::regclass) AS indexes,
        obj_description($1::regclass) AS comment
    `, [targetTable])).rows[0];
    const original = await fingerprint();
    await select();
    await plan();
    expect(await fingerprint()).toEqual(original);
    await apply.click();
    await expect(alert).toContainText(/contains null values/i);
    expect(await fingerprint()).toEqual(original);

    await right.query(`UPDATE ${targetTable} SET qty=2 WHERE id=2`);
    await plan();
    await right.query(`COMMENT ON COLUMN ${targetTable}.held IS '保留并发注释'`);
    await apply.click();
    await expect(alert).toContainText(text.stale);
    expect(await fingerprint()).toEqual(original);
    await select();
    await plan();

    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE ' + targetTable + ' IN ACCESS SHARE MODE');
    await apply.click();
    await expect.poll(async () => (await blocker.query(
      "SELECT count(*)::int AS n FROM pg_locks WHERE relation=$1::regclass AND mode='AccessExclusiveLock' AND NOT granted", [targetTable])).rows[0].n)
      .toBe(1);
    await modal.getByRole('button', { name: text.cancel, exact: true }).click();
    await expect(alert).toContainText('已取消，目标事务未提交');
    await blocker.query('ROLLBACK');
    expect(await fingerprint()).toEqual(original);

    await plan();
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText(String(optionsToSync.length) + ' 项');
    const committed = await fingerprint();
    expect(committed.comment).toBe('来源表备注');
    expect(committed.columns).toContain('feature');
    expect(committed.columns).toContain('old');
    expect(committed.indexes.join(' ')).toContain('label DESC');
    expect(committed.indexes.join(' ')).not.toContain('额外索引');
    expect(committed.constraints.join(' ')).toContain('qty >= 0');
    expect((await right.query(`SELECT qty,label,amount::text,old,feature,calculated FROM ${targetTable} WHERE id=1`)).rows).toEqual([
      { qty: 5, label: '保留', amount: '99.87', old: '独有', feature: '已启用', calculated: 10 },
    ]);
    expect((await right.query(`SELECT col_description($1::regclass, (
      SELECT attnum FROM pg_attribute WHERE attrelid=$1::regclass AND attname='held')) AS comment`, [targetTable])).rows[0].comment)
      .toBe('保留并发注释');
    await expect(right.query(`INSERT INTO ${targetTable}(id,parent_id,parent_code) VALUES (3,77,7)`)).rejects.toThrow(/foreign key constraint/i);
    expect((await right.query(`INSERT INTO ${targetTable}(id,parent_id,parent_code,amount) VALUES (3,1,7,99999999.01)
      RETURNING qty,label,amount::text,calculated`)).rows[0]).toEqual({ qty: 3, label: '新', amount: '99999999.01', calculated: 6 });
    await compare.click();
    await expect(modal.getByRole('row').filter({ has: page.getByRole('cell', { name: 'old', exact: true }) })).toContainText('删除字段');
    for (const name of optionsToSync) await expect(modal.getByRole('checkbox', { name, exact: true })).toHaveCount(0);

    const keySource = '"public"."键结构"', keyTarget = '"同库目标"."键结构"';
    await left.query(`CREATE SCHEMA "同库目标";
      CREATE TABLE ${keySource}(id int CONSTRAINT "目标主键" PRIMARY KEY, label text CONSTRAINT "目标唯一键" UNIQUE);
      CREATE TABLE ${keyTarget}(id int, label text);
      INSERT INTO ${keyTarget} VALUES (1,'保留')`);
    // 两表位于同一数据库的不同 schema。主键使用本批明确选中的非空变更。
    await choose(text.target, '比较来源', database, keyTarget);
    await modal.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption('');
    await choose(text.source, '比较来源', database, keySource);
    await compare.click();
    for (const name of ['可空性 id', '约束 目标主键', '约束 目标唯一键'])
      await modal.getByRole('checkbox', { name, exact: true }).check();
    await preview.click();
    await confirmation.fill(database + '.' + keyTarget);
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('3 项');
    expect((await left.query(`SELECT * FROM ${keyTarget}`)).rows).toEqual([{ id: 1, label: '保留' }]);
    await expect(left.query(`INSERT INTO ${keyTarget} VALUES (2,'保留')`)).rejects.toThrow(/duplicate key/i);
    await compare.click();
    await expect(modal.getByText(text.noDiff, { exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end(), blocker.end()]); }
});
