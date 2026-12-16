import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { structureSyncReceiptZh as receiptText } from '../../src/shared/structureSyncReceipt';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as text } from '../../src/shared/postgresStructureCompare';
import { postgresTableTransferZh as transferText } from '../../src/shared/postgresTableTransfer';
import { postgresStructureBatchZh as batchText } from '../../src/renderer/locales/postgresStructureBatch.zh-CN';
import { schemaCompareBatchProfilesZh as profileText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { structureDifferenceSearchZh as searchText } from '../../src/renderer/locales/structureDifferenceSearch.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveStructureBatchReport, saveStructureReport } from './structure-report-fixture';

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
    const report = await saveStructureReport(modal, info);
    expect(report).toMatchObject({ engine: 'postgresql', scope: 'table',
      source: { connection: '比较来源', database, table: sourceTable },
      target: { connection: '同步目标', database: targetDatabase, table: targetTable } });
    expect(report.differences).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: 'column', name: 'feature', status: 'added' }),
      expect.objectContaining({ category: 'column', name: 'old', status: 'removed' }),
      expect.objectContaining({ category: 'default', name: 'secret_number', blocked: expect.stringContaining('依赖目标库尚未核对') }),
    ]));
    expect(await fingerprint()).toEqual(original);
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

    const typeTable = '"public"."列类型"';
    await left.query(`CREATE TABLE ${typeTable} (id int PRIMARY KEY,
      title varchar(4) COLLATE "C" DEFAULT '尾 ', price numeric(6,2) DEFAULT 10.25,
      units smallint, whole numeric(3,-2), fraction numeric(3,5), finite numeric(6,2), maximal bigint,
      wide bigint DEFAULT -2000, scaled numeric(8,4) DEFAULT 2.75)`);
    await right.query(`CREATE TABLE ${typeTable} (id int PRIMARY KEY,
      title text COLLATE "C" DEFAULT '尾 ', price numeric(20,6) DEFAULT 1234567.123456,
      units numeric, whole bigint, fraction numeric, finite numeric, maximal numeric(22,0), wide smallint DEFAULT -2000,
      scaled numeric(6,2) DEFAULT 1.234567);
      INSERT INTO ${typeTable} VALUES
        (1,'北🚢方 ',12.340000,-32768,-99900,0.00999,'NaN',9223372036854775807,-32768,98.76),
        (2,'',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`);
    await choose(text.target, '同步目标', targetDatabase, typeTable);
    await modal.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption('');
    await choose(text.source, '比较来源', database, typeTable);
    const conversions = ['title', 'price', 'units', 'whole', 'fraction', 'finite', 'maximal', 'wide', 'scaled'];
    const selectConversions = async (includeDefault: boolean) => {
      await compare.click();
      for (const field of conversions) await modal.getByRole('checkbox', { name: '字段定义 ' + field, exact: true }).check();
      if (includeDefault) await modal.getByRole('checkbox', { name: '默认值 price', exact: true }).check();
    };
    await selectConversions(false);
    const originalTypes = async () => (await right.query(`
      SELECT attname, format_type(atttypid, atttypmod) AS type
      FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped ORDER BY attnum
    `, [typeTable])).rows;
    const beforeConversion = await originalTypes();
    await preview.click();
    await expect(alert).toContainText('目标原默认值无法无损转换，请同批同步默认值：price');
    await modal.getByRole('checkbox', { name: '默认值 price', exact: true }).check();
    const corrupt = async (assignment: string) => right.query(`UPDATE ${typeTable} SET ${assignment} WHERE id=1`);
    // 包括超出长度的尾随空格、舍入、负小数位、极小有效范围和 64 位整数边界。
    const violations = [
      ["title='北🚢方  '", "title='北🚢方 '", '目标存量文本超出新长度：title'],
      ['price=12.345678', 'price=12.340000', '目标存量数值超出新范围或需要舍入：price'],
      ["units='NaN'", 'units=-32768', '目标存量数值超出新范围或需要舍入：units'],
      ['whole=-99901', 'whole=-99900', '目标存量数值超出新范围或需要舍入：whole'],
      ['fraction=0.01000', 'fraction=0.00999', '目标存量数值超出新范围或需要舍入：fraction'],
      ["finite='Infinity'", "finite='NaN'", '目标存量数值超出新范围或需要舍入：finite'],
      ['maximal=9223372036854775808', 'maximal=9223372036854775807', '目标存量数值超出新范围或需要舍入：maximal'],
    ] as const;
    for (const [invalid, repaired, message] of violations) {
      await corrupt(invalid);
      await preview.click();
      await expect(alert).toContainText(message);
      await expect(apply).toBeDisabled();
      expect(await originalTypes()).toEqual(beforeConversion);
      await corrupt(repaired);
    }
    const conversionPlan = async () => {
      await preview.click();
      await expect(modal.getByText(text.checkedColumns, { exact: false })).toContainText('title、price、units、whole、fraction、finite、maximal');
      await confirmation.fill(targetDatabase + '.' + typeTable);
      await expect(apply).toBeEnabled();
    };
    await conversionPlan();
    await corrupt('units=0.25');
    await apply.click();
    await expect(alert).toContainText('目标存量数值超出新范围或需要舍入：units');
    expect(await originalTypes()).toEqual(beforeConversion);
    await corrupt('units=-32768');

    // 表主也受 FORCE ROW LEVEL SECURITY 限制，隐藏不兼容行的预览必须失败。
    await corrupt("title='北🚢方  '");
    await right.query(`ALTER TABLE ${typeTable} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${typeTable} FORCE ROW LEVEL SECURITY;
      CREATE POLICY "可见范围" ON ${typeTable} FOR SELECT USING (id = 2)`);
    expect((await right.query(`SELECT id FROM ${typeTable}`)).rows).toEqual([{ id: 2 }]);
    await selectConversions(true);
    await preview.click();
    await expect(alert).toContainText(/row-level security policy/i);
    await expect(apply).toBeDisabled();
    expect(await originalTypes()).toEqual(beforeConversion);
    await right.query(`DROP POLICY "可见范围" ON ${typeTable};
      ALTER TABLE ${typeTable} NO FORCE ROW LEVEL SECURITY;
      ALTER TABLE ${typeTable} DISABLE ROW LEVEL SECURITY`);
    await corrupt("title='北🚢方 '");
    await selectConversions(true);
    await conversionPlan();
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('10 项');
    expect((await right.query(`SELECT title,price::text,units,whole::text,fraction::text,finite::text,maximal::text,wide::text,scaled::text
      FROM ${typeTable} ORDER BY id`)).rows).toEqual([
      { title: '北🚢方 ', price: '12.34', units: -32768, whole: '-99900', fraction: '0.00999', finite: 'NaN',
        maximal: '9223372036854775807', wide: '-32768', scaled: '98.7600' },
      { title: '', price: null, units: null, whole: null, fraction: null, finite: null, maximal: null, wide: null, scaled: null },
    ]);
    expect(await originalTypes()).toEqual([
      { attname: 'id', type: 'integer' }, { attname: 'title', type: 'character varying(4)' },
      { attname: 'price', type: 'numeric(6,2)' }, { attname: 'units', type: 'smallint' },
      { attname: 'whole', type: 'numeric(3,-2)' }, { attname: 'fraction', type: 'numeric(3,5)' },
      { attname: 'finite', type: 'numeric(6,2)' }, { attname: 'maximal', type: 'bigint' }, { attname: 'wide', type: 'bigint' },
      { attname: 'scaled', type: 'numeric(8,4)' },
    ]);
    expect((await right.query(`INSERT INTO ${typeTable}(id) VALUES (3) RETURNING title,price::text,wide::text,scaled::text`)).rows)
      .toEqual([{ title: '尾 ', price: '10.25', wide: '-2000', scaled: '1.2300' }]);

    const formulaTable = '"public"."生成公式"';
    await left.query(`CREATE TABLE ${formulaTable}(
      id int PRIMARY KEY, quantity int, weight int NOT NULL DEFAULT 0,
      total int GENERATED ALWAYS AS ((quantity % 2) + offset_amount + weight) STORED,
      forecast int GENERATED ALWAYS AS (quantity * 3) VIRTUAL, retired int DEFAULT 9,
      softness int GENERATED ALWAYS AS (NULLIF(quantity, 2)) STORED,
      local_only int GENERATED ALWAYS AS (quantity + public.source_struct_default()) STORED,
      combined int GENERATED ALWAYS AS (quantity + offset_amount) STORED, offset_amount int NOT NULL DEFAULT 4,
      finish_note text DEFAULT '跟随原顺序');
      CREATE UNIQUE INDEX "公式唯一" ON ${formulaTable}(total)`);
    await right.query(`CREATE TABLE ${formulaTable}(
      id int PRIMARY KEY, quantity int, weight smallint NOT NULL DEFAULT 0,
      total int GENERATED ALWAYS AS (quantity + 10) STORED,
      forecast int GENERATED ALWAYS AS (quantity * 2) VIRTUAL,
      retired int GENERATED ALWAYS AS (quantity + 5) STORED,
      softness int GENERATED ALWAYS AS (quantity + 3) STORED NOT NULL,
      local_only int GENERATED ALWAYS AS (quantity + 8) STORED);
      CREATE UNIQUE INDEX "公式唯一" ON ${formulaTable}(total);
      INSERT INTO ${formulaTable}(id,quantity) VALUES (1,2),(2,4)`);
    await modal.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption('');
    await modal.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption('');
    await choose(text.source, '比较来源', database, formulaTable);
    await choose(text.target, '同步目标', targetDatabase, formulaTable);
    await compare.click();
    const chooseFormula = (name: string) => modal.getByRole('checkbox', { name, exact: true }).check();
    await chooseFormula('默认值 retired');
    await preview.click();
    await expect(alert).toContainText('请一并选择转为普通字段的生成列 retired');
    await chooseFormula('字段定义 retired');
    await chooseFormula('字段定义 total');
    await preview.click();
    await expect(alert).toContainText('请一并选择生成列依赖字段 weight');
    await chooseFormula('字段定义 weight');
    await preview.click();
    await expect(alert).toContainText('请一并选择生成列依赖字段 offset_amount');
    for (const name of ['字段定义 offset_amount', '字段定义 forecast', '字段定义 softness', '可空性 softness', '字段定义 combined', '字段定义 finish_note'])
      await chooseFormula(name);
    const customFormula = modal.getByRole('row').filter({ has: page.getByRole('cell', { name: 'local_only', exact: true }) });
    await expect(customFormula).toContainText('依赖目标库尚未核对');
    const originalGeneration = async () => (await right.query(`
      SELECT a.attname, a.attgenerated, a.attnotnull, format_type(a.atttypid,a.atttypmod),
        pg_get_expr(d.adbin,d.adrelid) AS definition FROM pg_attribute a
      LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum
    `, [formulaTable])).rows;
    const beforeGeneration = await originalGeneration();
    const formulaPlan = async () => {
      await preview.click();
      await expect(modal.getByText('total · ' + text.generationEffects.stored, { exact: true })).toBeVisible();
      await expect(modal.getByText('forecast · ' + text.generationEffects.virtual, { exact: true })).toBeVisible();
      await expect(modal.getByText('retired · ' + text.generationEffects.detach, { exact: true })).toBeVisible();
      await confirmation.fill(targetDatabase + '.' + formulaTable);
      await expect(apply).toBeEnabled();
    };
    await formulaPlan();
    await apply.click();
    await expect(alert).toContainText(/could not create unique index "公式唯一"|duplicate key/i);
    await expect(alert).toContainText('目标事务未提交');
    expect(await originalGeneration()).toEqual(beforeGeneration);
    expect((await right.query(`SELECT id,total,forecast,retired FROM ${formulaTable} ORDER BY id`)).rows).toEqual([
      { id: 1, total: 12, forecast: 4, retired: 7 }, { id: 2, total: 14, forecast: 8, retired: 9 },
    ]);
    await right.query(`UPDATE ${formulaTable} SET quantity=5 WHERE id=2`);
    await formulaPlan();
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('10 项');
    expect((await originalGeneration()).slice(-3).map(row => row.attname)).toEqual(['offset_amount', 'combined', 'finish_note']);
    const readFormulas = 'SELECT id,total,forecast,retired,softness,combined,local_only FROM ' + formulaTable;
    expect((await right.query(readFormulas + ' ORDER BY id')).rows).toEqual([
      { id: 1, total: 4, forecast: 6, retired: 7, softness: null, combined: 6, local_only: 10 },
      { id: 2, total: 5, forecast: 15, retired: 10, softness: 5, combined: 9, local_only: 13 },
    ]);
    await right.query(`UPDATE ${formulaTable} SET quantity=6 WHERE id=1;
      INSERT INTO ${formulaTable}(id,quantity,offset_amount) VALUES(3,7,100)`);
    expect((await right.query(readFormulas + ' WHERE id IN (1,3) ORDER BY id')).rows).toEqual([
      { id: 1, total: 4, forecast: 18, retired: 7, softness: 6, combined: 10, local_only: 14 },
      { id: 3, total: 101, forecast: 21, retired: 9, softness: 7, combined: 107, local_only: 15 },
    ]);
    await expect(right.query(`INSERT INTO ${formulaTable}(id,quantity) VALUES(4,8)`)).rejects.toThrow(/duplicate key/i);
    await compare.click();
    await expect(customFormula).toContainText('依赖目标库尚未核对');
    await expect(modal.getByRole('checkbox', { name: '字段定义 total', exact: true })).toHaveCount(0);

    const dropTable = '"public"."删列范围"';
    await left.query(`CREATE TABLE ${dropTable}(id int PRIMARY KEY, keep text NOT NULL,
      retained_formula int GENERATED ALWAYS AS (id * 3) STORED);
      CREATE INDEX "删列索引" ON ${dropTable}(id)`);
    await right.query(`CREATE TABLE ${dropTable}(id int PRIMARY KEY, keep text,
      retained_formula int GENERATED ALWAYS AS (retire + 2) STORED,
      retire int CONSTRAINT "删列非空" NOT NULL DEFAULT 7,
      dependent int GENERATED ALWAYS AS (retire * 2) STORED,
      serial_cut serial, identity_cut int GENERATED ALWAYS AS IDENTITY,
      protected int UNIQUE, stats_extra int, shared_owner int, shared_reference int,
      CONSTRAINT "删列检查" CHECK (retire > 0));
      COMMENT ON COLUMN ${dropTable}.retire IS '待删备注';
      CREATE INDEX "删列索引" ON ${dropTable}((retire + 1)) WHERE retire > 1;
      CREATE VIEW public."保留视图" AS SELECT protected FROM ${dropTable};
      CREATE TABLE public."引用表"(parent_id int REFERENCES ${dropTable}(protected));
      CREATE STATISTICS public."保留统计" (dependencies) ON stats_extra, keep FROM ${dropTable};
      CREATE SEQUENCE public."共用序列" OWNED BY ${dropTable}.shared_owner;
      ALTER TABLE ${dropTable} ALTER COLUMN shared_owner SET DEFAULT nextval('public."共用序列"'),
        ALTER COLUMN shared_reference SET DEFAULT nextval('public."共用序列"');
      INSERT INTO ${dropTable}(id, protected, stats_extra) VALUES (1,31,12);
      INSERT INTO public."引用表" VALUES (31)`);
    const sequence = async (field: string) => (await right.query('SELECT pg_get_serial_sequence($1,$2) AS name', [dropTable, field])).rows[0].name;
    const removedSequences = [await sequence('serial_cut'), await sequence('identity_cut')];
    expect(removedSequences.every(name => typeof name === 'string')).toBe(true);
    const readDropFixture = () => right.query(`SELECT * FROM ${dropTable} ORDER BY id`).then(result => result.rows);
    const beforeDrop = await readDropFixture();
    const row = (name: string) => modal.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
    const checkDrop = (name: string) => modal.getByRole('checkbox', { name, exact: true }).check();
    const dropSelection = ['字段定义 retire', '字段定义 dependent', '字段定义 retained_formula', '字段定义 serial_cut',
      '字段定义 identity_cut', '索引 删列索引', '约束 删列检查', '可空性 keep'];
    await modal.getByLabel(text.source + endpoint.connection, { exact: true }).selectOption('');
    await modal.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption('');
    await choose(text.source, '比较来源', database, dropTable);
    await choose(text.target, '同步目标', targetDatabase, dropTable);
    await compare.click();
    await expect(row('protected')).toContainText('保留视图');
    await expect(row('protected')).toContainText('引用表');
    await expect(row('stats_extra')).toContainText('保留统计');
    await expect(row('shared_owner')).toContainText('共用序列');
    for (const name of ['protected', 'stats_extra', 'shared_owner']) await expect(row(name).getByRole('checkbox')).toHaveCount(0);
    await checkDrop(dropSelection[0]);
    await preview.click();
    await expect(alert).toContainText(/删除字段 retire 前请一并选择/);
    for (const name of ['dependent', 'retained_formula', '删列索引', '删列检查']) await expect(alert).toContainText(name);
    for (const name of dropSelection.slice(1)) await checkDrop(name);
    const dropPlan = async () => {
      await preview.click();
      await expect(modal.getByText(text.dropStoredValues, { exact: true })).toBeVisible();
      await expect(modal.getByText(/所属序列.*serial_cut/).last()).toBeVisible();
      await expect(modal.getByText(/所属序列.*identity_cut/).last()).toBeVisible();
      const sql = await modal.getByRole('group', { name: text.statements }).locator('pre').innerText();
      const drop = sql.indexOf('DROP COLUMN "retire" RESTRICT');
      expect(drop).toBeGreaterThan(0);
      for (const prefix of ['DROP COLUMN "dependent" RESTRICT', 'DROP CONSTRAINT "删列检查" RESTRICT',
        'DROP INDEX "public"."删列索引" RESTRICT', 'ALTER COLUMN "retained_formula" SET EXPRESSION']) {
        expect(sql.indexOf(prefix)).toBeGreaterThanOrEqual(0);
        expect(sql.indexOf(prefix)).toBeLessThan(drop);
      }
      await expect(apply).toBeDisabled();
      await confirmation.fill(targetDatabase + '.' + dropTable);
      await expect(apply).toBeEnabled();
    };
    await dropPlan();
    expect(await readDropFixture()).toEqual(beforeDrop);
    await right.query(`CREATE VIEW public."新依赖" AS SELECT retire FROM ${dropTable}`);
    await apply.click();
    await expect(alert).toContainText(text.stale);
    expect(await readDropFixture()).toEqual(beforeDrop);
    await right.query('DROP VIEW public."新依赖"');
    await compare.click();
    for (const name of dropSelection) await checkDrop(name);
    await dropPlan();
    await apply.click();
    await expect(alert).toContainText(/contains null values/i);
    expect(await readDropFixture()).toEqual(beforeDrop);
    for (const field of ['serial_cut', 'identity_cut']) expect(await sequence(field)).toBe(removedSequences[field === 'serial_cut' ? 0 : 1]);
    await right.query(`UPDATE ${dropTable} SET keep='仍在' WHERE id=1`);
    await dropPlan();
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('8 项');
    expect(await readDropFixture()).toEqual([{ id: 1, keep: '仍在', retained_formula: 3, protected: 31, stats_extra: 12, shared_owner: 1, shared_reference: 2 }]);
    for (const name of removedSequences) {
      expect((await right.query('SELECT to_regclass($1) AS ref', [name])).rows[0].ref).toBeNull();
    }
    expect((await right.query('SELECT * FROM public."保留视图"')).rows).toEqual([{ protected: 31 }]);
    expect((await right.query('SELECT * FROM public."引用表"')).rows).toEqual([{ parent_id: 31 }]);
    expect((await right.query('SELECT pg_get_indexdef(\'public."删列索引"\'::regclass) AS definition')).rows[0].definition).toContain('(id)');
    expect((await right.query('SELECT stxname FROM pg_statistic_ext WHERE stxrelid=$1::regclass', [dropTable])).rows).toEqual([{ stxname: '保留统计' }]);

    const batchMain = '"public"."批量流水"';
    const crossSource = '"public"."批量账目"', crossTarget = '"对照 区"."批量账目"';
    const manualSource = '"public"."批量源记录"', manualTarget = '"public"."批量目标记录"';
    await left.query(`CREATE SCHEMA "重名 区";
      CREATE TABLE ${batchMain}(id int PRIMARY KEY, marker text NOT NULL DEFAULT '来源标记');
      CREATE TABLE ${crossSource}(id int PRIMARY KEY, label text);
      CREATE TABLE ${manualSource}(id int PRIMARY KEY);
      CREATE TABLE public."批量重名"(id int); CREATE TABLE "重名 区"."批量重名"(id int)`);
    await right.query(`CREATE SCHEMA "对照 区";
      CREATE TABLE ${batchMain}(id int PRIMARY KEY); INSERT INTO ${batchMain} VALUES (1);
      CREATE TABLE ${crossTarget}(id int PRIMARY KEY); INSERT INTO ${crossTarget} VALUES (7);
      CREATE TABLE ${manualTarget}(id int PRIMARY KEY);
      CREATE TABLE "对照 区"."批量重名"(id int)`);
    await modal.getByRole('button', { name: batchText.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    const batchRow = (table: string) => batch.getByRole('row').filter({ has: page.getByRole('cell', { name: table, exact: true }) });
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    await expect(batch.getByText(batchText.pairCount(1, 32), { exact: false })).toBeVisible();
    await batchRow(dropTable).getByRole('button', { name: batchText.remove, exact: true }).click();
    await batch.getByLabel(batchText.filter, { exact: true }).fill('批量');
    await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption(manualSource);
    await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption(manualTarget);
    await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    await batch.getByRole('button', { name: batchText.pairSame, exact: true }).click();
    await expect(batch.getByText(batchText.pairCount(3, 32), { exact: false })).toBeVisible();
    await expect(batchRow(crossSource)).toContainText(crossTarget);
    await expect(batch.getByRole('row').filter({ hasText: '批量重名' })).toHaveCount(0);
    await expect(batch.getByLabel(batchText.sourceTable, { exact: true }).getByRole('option', { name: manualSource, exact: true })).toHaveCount(0);
    // 目录读完之后目标表消失时，保留该对的错误并继续读取后续表。
    await right.query(`DROP TABLE ${manualTarget}`);
    const runBatch = batch.getByRole('button', { name: batchText.run, exact: true });
    await runBatch.click();
    await expect(batch.getByRole('status')).toHaveText(batchText.finished);
    await expect(batchRow(manualSource)).toContainText(batchText.failed);
    await expect(batchRow(batchMain)).toContainText(batchText.counts(1, 1));
    await expect(batchRow(crossSource)).toContainText(batchText.counts(1, 1));
    const batchReport = await saveStructureBatchReport(batch, info, true);
    expect(batchReport.comparisons).toHaveLength(3);
    expect(batchReport.comparisons[0]).toMatchObject({ status: 'failed', source: { table: manualSource }, target: { table: manualTarget } });
    expect(batchReport.comparisons).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: 'compared', report: expect.objectContaining({ source: { connection: '比较来源', database, table: crossSource },
        target: { connection: '同步目标', database: targetDatabase, table: crossTarget } }) }),
      expect.objectContaining({ status: 'compared', report: expect.objectContaining({ source: { connection: '比较来源', database, table: batchMain },
        differences: [expect.objectContaining({ category: 'column', name: 'marker', status: 'added' })] }) }),
    ]));
    await expect(right.query(`SELECT marker FROM ${batchMain}`)).rejects.toThrow(/does not exist/i);

    const differenceName = batch.getByLabel(searchText.name, { exact: true });
    const chooseMatches = batch.getByRole('button', { name: batchText.selectFilteredDifferences, exact: true });
    const clearMatches = batch.getByRole('button', { name: batchText.clearFilteredDifferences, exact: true });
    await batch.getByLabel(batchText.differenceCategory, { exact: true }).selectOption('column');
    await differenceName.fill(' LABEL ');
    await expect(batch.getByText(searchText.matches(1), { exact: false })).toBeVisible();
    await chooseMatches.click();
    await differenceName.fill('marker');
    await expect(clearMatches).toBeDisabled();
    await chooseMatches.click();
    await clearMatches.click();
    await differenceName.fill('');
    await expect(batch.getByText(batchText.selectedFilteredDifferences(1), { exact: true })).toBeVisible();
    await clearMatches.click();

    await batchRow(batchMain).getByRole('button', { name: batchText.inspect, exact: true }).click();
    await expect(batch).toHaveCount(0);
    await compare.click();
    await modal.getByRole('checkbox', { name: '字段定义 marker', exact: true }).check();
    await preview.click();
    await expect(modal.getByText(targetDatabase + '.' + batchMain, { exact: true }).last()).toBeVisible();
    await expect(apply).toBeDisabled();
    await confirmation.fill(targetDatabase + '.' + batchMain);
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已同步并核对' })).toContainText('1 项');
    expect((await right.query(`SELECT id,marker FROM ${batchMain}`)).rows).toEqual([{ id: 1, marker: '来源标记' }]);
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.structureCompare.apply' && task.structureSyncReceipt?.target.table === batchMain))
      .toMatchObject({ status: 'completed', structureSyncReceipt: { mode: 'single', outcome: 'verified', target: {
        connection: '同步目标', dialect: 'postgresql', database: targetDatabase, table: batchMain,
      }, tables: [{ table: batchMain, selected: 1, verified: 1, stage: 'verified' }] } });
    expect((await right.query(`SELECT * FROM ${crossTarget}`)).rows).toEqual([{ id: 7 }]);
    await modal.getByRole('button', { name: batchText.back, exact: true }).click();
    await expect(batch.getByRole('status')).toHaveText(batchText.stale);
    await expect(batchRow(batchMain)).toContainText(batchText.pending);
    await right.query(`CREATE TABLE ${manualTarget}(id int PRIMARY KEY)`);
    await runBatch.click();
    await expect(batch.getByRole('status')).toHaveText(batchText.finished);
    await expect(batchRow(batchMain)).toContainText(batchText.same);
    await expect(batchRow(crossSource)).toContainText(batchText.counts(1, 1));

    const parentTable = '"public"."联动父"', childTable = '"public"."联动子"';
    const pairedParent = '"对照 区"."联动汇总"', parentKey = '"对照 区"."联动唯一"';
    const oldSource = '"public"."联动既有源"', oldTarget = '"对照 区"."联动既有目标"';
    await left.query(`CREATE TABLE ${parentTable}(id int CONSTRAINT "联动主键" PRIMARY KEY, code int CONSTRAINT "联动唯一" UNIQUE);
      CREATE TABLE ${oldSource}(code int CONSTRAINT "联动既有唯一" UNIQUE);
      CREATE TABLE ${childTable}(id int PRIMARY KEY, parent_code int CONSTRAINT "联动外键" REFERENCES ${parentTable}(code),
        existing_code int CONSTRAINT "联动既有外键" REFERENCES ${oldSource}(code) ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED,
        marker text NOT NULL DEFAULT '批量标记')`);
    await right.query(`CREATE TABLE ${pairedParent}(id int CONSTRAINT "联动主键" PRIMARY KEY, code int);
      CREATE TABLE ${parentTable}(id int PRIMARY KEY, code int UNIQUE);
      CREATE TABLE ${oldTarget}(code int CONSTRAINT "联动既有唯一" UNIQUE);
      CREATE TABLE ${childTable}(id int PRIMARY KEY, parent_code int, existing_code int);
      INSERT INTO ${pairedParent} VALUES (1,20); INSERT INTO ${parentTable} VALUES (1,99),(2,20);
      INSERT INTO ${oldTarget} VALUES(25); INSERT INTO ${childTable} VALUES (1,99,25)`);
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    await expect(batch.getByRole('button', { name: batchText.load, exact: true })).toBeEnabled();
    await batch.getByLabel(batchText.filter, { exact: true }).fill('联动');
    const addPair = async (source: string, target: string) => {
      await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption(source);
      await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption(target);
      await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    };
    await addPair(parentTable, pairedParent);
    await addPair(oldSource, oldTarget);
    await batch.getByRole('button', { name: batchText.pairSame, exact: true }).click();
    const stage = async (table: string, changes: string[]) => {
      await batchRow(table).getByRole('button', { name: batchText.inspect, exact: true }).click();
      await compare.click();
      for (const change of changes) await modal.getByRole('checkbox', { name: change, exact: true }).check();
      await modal.getByRole('button', { name: batchText.stage, exact: true }).click();
    };
    await stage(childTable, ['字段定义 marker', '约束 联动外键', '约束 联动既有外键']);
    await stage(parentTable, ['约束 联动唯一']);
    const batchPreview = batch.getByRole('group', { name: batchText.batchSql });
    const applyBatch = batch.getByRole('button', { name: batchText.batchApply, exact: true });
    const batchPlan = async () => {
      await batch.getByRole('button', { name: batchText.batchPlan, exact: true }).click();
      const sql = await batchPreview.locator('pre').innerText();
      const parent = sql.indexOf('ADD CONSTRAINT "联动唯一" UNIQUE');
      expect(parent).toBeGreaterThanOrEqual(0);
      expect(sql.indexOf('ADD CONSTRAINT "联动外键" FOREIGN KEY')).toBeGreaterThan(parent);
      expect(sql).toContain(`REFERENCES ${pairedParent}(code)`);
      expect(sql).toContain(`REFERENCES ${oldTarget}(code) ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED`);
      expect(sql).not.toContain(`REFERENCES ${parentTable}(code)`);
      await expect(applyBatch).toBeDisabled();
      await batchPreview.getByLabel(batchText.batchConfirm, { exact: true }).fill(targetDatabase);
      await expect(applyBatch).toBeEnabled();
    };
    const untouched = async () => {
      expect((await right.query(`SELECT * FROM ${childTable}`)).rows).toEqual([{ id: 1, parent_code: 99, existing_code: 25 }]);
      expect((await right.query('SELECT to_regclass($1) AS ref', [parentKey])).rows[0].ref).toBeNull();
    };
    await batchPlan();
    await batchRow(oldSource).getByRole('button', { name: batchText.remove, exact: true }).click();
    await expect(batchPreview).toHaveCount(0);
    await batch.getByRole('button', { name: batchText.batchPlan, exact: true }).click();
    await expect(batch.getByRole('alert')).toContainText(text.stale);
    await addPair(oldSource, oldTarget);
    await batchPlan();
    await untouched();
    await right.query(`COMMENT ON TABLE ${pairedParent} IS '预览后新增注释'`);
    await applyBatch.click();
    await expect(batch.getByRole('alert')).toContainText(text.stale);
    await untouched();
    await right.query(`COMMENT ON TABLE ${pairedParent} IS NULL`);
    await batchPlan();
    await applyBatch.click();
    await expect(batch.getByRole('alert')).toContainText(/foreign key constraint/i);
    await untouched();
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.structureCompare.batch.apply')).toMatchObject({ status: 'failed', structureSyncReceipt: {
      outcome: 'not-committed', tables: expect.arrayContaining([
        expect.objectContaining({ table: childTable, stage: 'not-committed', selected: 3, verified: 0 }),
        expect.objectContaining({ table: pairedParent, stage: 'not-committed', selected: 1, verified: 0 }),
      ]),
    } });
    await right.query(`UPDATE ${childTable} SET parent_code=20 WHERE id=1`);
    await batchPlan();
    await applyBatch.click();
    await expect(batch.getByRole('status')).toContainText('已同步并核对 4 项');
    const batchReceipt = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.structureCompare.batch.apply' && task.structureSyncReceipt?.outcome === 'verified');
    expect(batchReceipt).toMatchObject({ status: 'completed', structureSyncReceipt: { tables: expect.arrayContaining([
      expect.objectContaining({ table: childTable, stage: 'verified', selected: 3, verified: 3 }),
      expect.objectContaining({ table: pairedParent, stage: 'verified', selected: 1, verified: 1 }),
    ]) } });
    expect((await right.query(`SELECT * FROM ${childTable}`)).rows).toEqual([{ id: 1, parent_code: 20, existing_code: 25, marker: '批量标记' }]);
    expect((await right.query(`SELECT confrelid=$1::regclass AS parent_matches, conindid=$2::regclass AS key_matches
      FROM pg_constraint WHERE conrelid=$3::regclass AND conname='联动外键'`,
    [pairedParent, parentKey, childTable])).rows).toEqual([{ parent_matches: true, key_matches: true }]);
    expect((await right.query(`SELECT confrelid=$1::regclass AS parent_matches, condeferrable, condeferred, confupdtype
      FROM pg_constraint WHERE conrelid=$2::regclass AND conname='联动既有外键'`, [oldTarget, childTable])).rows)
      .toEqual([{ parent_matches: true, condeferrable: true, condeferred: true, confupdtype: 'c' }]);
    await expect(batch.getByRole('group', { name: batchText.batchTitle })).toHaveCount(0);
    await runBatch.click();
    await expect(batch.getByRole('status')).toHaveText(batchText.finished);
    await expect(batchRow(childTable)).toContainText(batchText.same);
    await expect(batchRow(parentTable)).toContainText(batchText.same);

    const emptySource = '"public"."补建空表"', emptyDestination = '"对照 区"."补建空表"';
    const dataSource = '"public"."补建流水"', dataDestination = '"对照 区"."补建流水"';
    await left.query(`CREATE TABLE ${emptySource}(id int PRIMARY KEY, note text);
      INSERT INTO ${emptySource} VALUES (1,'仅保留结构');
      INSERT INTO ${parentTable} VALUES (11,20),(12,99);
      CREATE TABLE ${dataSource}(id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        parent_code int CONSTRAINT "补建关联" REFERENCES ${parentTable}(code) ON UPDATE CASCADE, note text);
      INSERT INTO ${dataSource}(parent_code,note) VALUES (20,'保留'),(99,'过滤');`);
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    await expect(batch.getByRole('button', { name: batchText.load, exact: true })).toBeEnabled();
    await batch.getByLabel(batchText.filter, { exact: true }).fill('补建');
    const createMissing = async (name: string) => {
      const sourceOnly = batch.locator('details').filter({ has: page.getByText(/^目标目录未见（/) });
      if (await sourceOnly.getAttribute('open') === null) await sourceOnly.getByText(/^目标目录未见（/).click();
      await sourceOnly.getByRole('button', { name: batchText.createMissingFor(name), exact: true }).click();
    };
    const create = page.getByRole('dialog', { name: transferText.createFromComparison, exact: true });
    const creationMode = create.getByLabel(transferText.mode, { exact: true });
    const previewCreation = create.getByRole('button', { name: transferText.preview, exact: true });
    const applyCreation = create.getByRole('button', { name: transferText.applyCreate, exact: true });
    const chooseCreateSchema = () => create.getByLabel(transferText.createSchema, { exact: true }).selectOption('对照 区');
    const creationPlan = async (table: string) => {
      await previewCreation.click();
      await expect(create.getByText(targetDatabase + '.' + table, { exact: true })).toBeVisible();
      await expect(applyCreation).toBeDisabled();
      await create.getByLabel(transferText.confirm, { exact: true }).fill(targetDatabase + '.' + table);
      await expect(applyCreation).toBeEnabled();
    };
    const createdTable = async (table: string) => (await right.query('SELECT to_regclass($1) AS ref', [table])).rows[0].ref;
    await createMissing(emptySource);
    await expect(creationMode).toHaveValue('create-structure');
    await expect(create.getByLabel(transferText.createName, { exact: true })).toHaveValue('补建空表');
    await chooseCreateSchema();
    await creationPlan(emptyDestination);
    expect(await createdTable(emptyDestination)).toBeNull();
    await right.query(`CREATE TABLE ${emptyDestination}(original text); INSERT INTO ${emptyDestination} VALUES ('原有目标')`);
    await applyCreation.click();
    await expect(create.getByRole('alert')).toContainText('目标 schema 已存在同名关系');
    expect((await right.query(`SELECT * FROM ${emptyDestination}`)).rows).toEqual([{ original: '原有目标' }]);
    await right.query(`DROP TABLE ${emptyDestination}`);
    await creationPlan(emptyDestination);
    await applyCreation.click();
    await expect(create.getByRole('status').filter({ hasText: '已确认新建目标空表' })).toBeVisible();
    expect((await right.query(`SELECT * FROM ${emptyDestination}`)).rows).toEqual([]);
    await expect(previewCreation).toBeDisabled();
    await create.getByRole('button', { name: transferText.backToComparison, exact: true }).click();
    await expect(batchRow(emptySource)).toContainText(emptyDestination);

    await createMissing(dataSource);
    await chooseCreateSchema();
    await creationMode.selectOption('create-data');
    await creationPlan(dataDestination);
    await create.getByText(transferText.sql, { exact: true }).click();
    await expect(create.locator('pre')).toContainText(`REFERENCES ${pairedParent}(code) ON UPDATE CASCADE`);
    await applyCreation.click();
    await expect(create.getByRole('alert')).toContainText(/foreign key constraint/i);
    expect(await createdTable(dataDestination)).toBeNull();
    await create.getByText(transferText.sourceFilter, { exact: true }).click();
    const filterForm = create.locator('form.filter-rule-form');
    await filterForm.getByLabel(zh.table.text009).selectOption('id');
    await filterForm.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await filterForm.getByLabel(zh.table.text011).fill('1');
    await filterForm.locator('button[type="submit"]').click();
    await creationPlan(dataDestination);
    await applyCreation.click();
    await expect(create.getByRole('status').filter({ hasText: '已确认新建目标表并核对' })).toContainText('1 行');
    expect((await right.query(`SELECT * FROM ${dataDestination}`)).rows).toEqual([{ id: 1, parent_code: 20, note: '保留' }]);
    expect((await right.query(`SELECT confrelid=$1::regclass AS parent_matches FROM pg_constraint
      WHERE conrelid=$2::regclass AND conname='补建关联'`, [pairedParent, dataDestination])).rows).toEqual([{ parent_matches: true }]);
    await create.getByRole('button', { name: transferText.backToComparison, exact: true }).click();
    await expect(batchRow(dataSource)).toContainText(dataDestination);
    await runBatch.click();
    await expect(batch.getByRole('status')).toHaveText(batchText.finished);
    await expect(batchRow(emptySource)).toContainText(batchText.same);
    await expect(batchRow(dataSource)).toContainText(batchText.same);

    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    const profileName = '补建后的异名表对照';
    const openProfiles = async () => {
      if (await profiles.getAttribute('open') === null) await profiles.getByText(profileText.title, { exact: true }).click();
    };
    await openProfiles();
    await profiles.getByLabel(profileText.name, { exact: true }).fill(profileName);
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await batch.getByRole('button', { name: batchText.swap, exact: true }).click();
    await expect(batch.getByLabel(batchText.source + endpoint.database, { exact: true })).toHaveValue(targetDatabase);
    await expect(batch.getByLabel(batchText.target + endpoint.database, { exact: true })).toHaveValue(database);
    await expect(batchRow(emptyDestination)).toContainText(emptySource);
    await expect(batchRow(emptyDestination)).toContainText(batchText.pending);
    await right.query(`ALTER TABLE ${emptyDestination} ADD COLUMN profile_probe integer`);
    await stage(emptyDestination, ['字段定义 profile_probe']);
    const stagedGroup = batch.getByRole('group', { name: batchText.batchTitle });
    await expect(stagedGroup).toBeVisible();
    await openProfiles();
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption(profileName);
    const applyProfile = profiles.getByRole('button', { name: profileText.apply, exact: true });
    await right.query(`ALTER TABLE ${dataDestination} RENAME TO "暂不在目录"`);
    await applyProfile.click();
    await expect(profiles.getByRole('alert')).toContainText(batchText.unavailableProfile(dataSource, dataDestination));
    await expect(batchRow(dataDestination)).toContainText(dataSource);
    await expect(stagedGroup).toBeVisible();
    await right.query('ALTER TABLE "对照 区"."暂不在目录" RENAME TO "补建流水"');
    await applyProfile.click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(batch.getByLabel(batchText.source + endpoint.database, { exact: true })).toHaveValue(database);
    await expect(batch.getByLabel(batchText.target + endpoint.database, { exact: true })).toHaveValue(targetDatabase);
    await expect(batchRow(dataSource)).toContainText(dataDestination);
    await expect(batchRow(dataSource)).toContainText(batchText.pending);
    await expect(stagedGroup).toHaveCount(0);
    expect((await left.query('SELECT * FROM ' + emptySource)).rows).toEqual([{ id: 1, note: '仅保留结构' }]);
    await right.query(`ALTER TABLE ${emptyDestination} DROP COLUMN profile_probe`);
    await runBatch.click();
    await expect(batch.getByRole('status')).toHaveText(batchText.finished);
    await expect(batchRow(dataSource)).toContainText(batchText.same);
    await batch.getByRole('button', { name: batchText.single, exact: true }).click();
    await expect(modal.getByLabel(text.source + endpoint.database, { exact: true })).toHaveValue(database);
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await page.reload();
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task => task.id === batchReceipt?.id)?.structureSyncReceipt)
      .toEqual(batchReceipt?.structureSyncReceipt);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
    const history = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true });
    const entries = history.locator('article').filter({ hasText: receiptText.verified }).filter({ hasText: childTable });
    await entries.getByText(receiptText.detail, { exact: true }).click();
    await expect(entries.getByRole('row').filter({ hasText: childTable })).toContainText('3 / 3');
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end(), blocker.end()]); }
});
