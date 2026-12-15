import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresTableTransferZh as text } from '../../src/shared/postgresTableTransfer';
import { dataCompareMappingZh as mappingText } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { postgresDataTransferProfilesZh as profileText } from '../../src/renderer/locales/postgresDataTransferProfiles.zh-CN';
import { postgresTransferParentsZh as parentText } from '../../src/renderer/locales/postgresTransferParents.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_TABLE_TRANSFER_NATIVE !== '1', '仅运行本轮隔离 PostgreSQL 数据传输');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

test('跨 PostgreSQL 数据库传输，核对新建、映射、按键写入、筛选、替换和取消', async ({}, info) => {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', targetDatabase = process.env.DBARK_POSTGRES_COMPARE_TARGET;
  const user = process.env.DBARK_POSTGRES_TEST_USER ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  const targetPort = Number(process.env.DBARK_POSTGRES_TARGET_PORT ?? port);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) || info.retry || info.config.workers !== 1 ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || (targetDatabase !== database + '_target' && (targetPort === port || targetDatabase !== database)) ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || [port, targetPort].some(value => !Number.isInteger(value) || value <= 1024 || value > 65535) ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要本轮独占源码和 PostgreSQL 回环连接');
  const { page } = ownedDesktopResources(info);
  const options = { host: '127.0.0.1', user, password, connectionTimeoutMillis: 2000 };
  const left = new Client({ ...options, port, database });
  const right = new Client({ ...options, port: targetPort, database: targetDatabase });
  const writer = user + '_writer';
  const rightWriter = new Client({ ...options, user: writer, port: targetPort, database: targetDatabase });
  const blocker = new Client({ ...options, port: targetPort, database: targetDatabase });
  const qualified = '"public"."台账"';
  try {
    await left.connect(); await right.connect(); await rightWriter.connect(); await blocker.connect();
    const createTarget = (table: string, extra: string) => `CREATE TABLE ${table} (
      raw bytea, id bigint GENERATED ALWAYS AS IDENTITY (START WITH 17) PRIMARY KEY,
      note text, amount numeric(40,18), derived integer GENERATED ALWAYS AS (length(note)${extra}) STORED,
      local_note text NOT NULL DEFAULT '目标默认值')`;
    await left.query(`CREATE TABLE ${qualified} (id bigint PRIMARY KEY, amount numeric(40,18), raw bytea, note text,
      derived integer GENERATED ALWAYS AS (length(note)) STORED)`);
    await left.query(`INSERT INTO ${qualified}(id,amount,raw,note) VALUES
      (1,-9007199254740993.000000000000000018,decode('00ff80','hex'),$1),
      (9223372036854775807,0,decode('','hex'),NULL)`, ['中文🚢\t\\换行\n尾']);
    await right.query(createTarget(qualified, ''));
    await right.query(createTarget('"public"."公式不同"', '+1'));
    await right.query(`INSERT INTO ${qualified}(id,local_note) OVERRIDING SYSTEM VALUE VALUES(7,'原目标行')`);
    await left.query('CREATE TABLE public."重复数据"(note text); INSERT INTO public."重复数据" VALUES (NULL),(NULL),(\'\'),(\'重复\'),(\'重复\')');
    await left.query('INSERT INTO public."重复数据" VALUES (pg_catalog.repeat($1, 350000))', ['流']);
    await right.query('CREATE TABLE public."重复数据"(note text)');
    await left.query('CREATE TABLE public."外键子表"(id integer); INSERT INTO public."外键子表" VALUES (1),(2)');
    await right.query('CREATE TABLE public."外键父表"(id integer PRIMARY KEY); INSERT INTO public."外键父表" VALUES (1); ' +
      'CREATE TABLE public."外键子表"(id integer REFERENCES public."外键父表"(id) DEFERRABLE INITIALLY DEFERRED)');
    await left.query(`CREATE TABLE public."供货记录"(item_id bigint, region text, sku text, price numeric(30,6), ignored text);
      INSERT INTO public."供货记录" VALUES (1,'东区','A-1',9007199254740993.000018,'不参与传输'),(2,'东区','B-2',0.250000,'不参与传输')`);
    await right.query(`CREATE TABLE public."映射追加"(id bigint, amount numeric(30,6), local_note text DEFAULT '默认补齐');
      CREATE TABLE public."合并台账"(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        tenant text COLLATE "C" NOT NULL, sku text NOT NULL, amount numeric(30,6), local_note text DEFAULT '新增默认',
        CONSTRAINT business_key UNIQUE(tenant,sku));
      INSERT INTO public."合并台账"(id,tenant,sku,amount,local_note) OVERRIDING SYSTEM VALUE
      VALUES (901,'东区','A-1',1,'保留原值'),(700,'西区','Z-9',9,'范围外')`);
    const batch = '"public"."筛选批次"', updateTable = '"public"."限定更新"', missingTable = '"public"."限定补入"';
    const filteredAppend = '"public"."筛选追加"', marker = "北区\\O'Reilly";
    const replaceTable = '"public"."待替换台账"', guardedTable = '"public"."级联父表"';
    await left.query(`CREATE TABLE ${batch}(id integer PRIMARY KEY, amount numeric(9,2), selector text)`);
    await left.query(`INSERT INTO ${batch} VALUES
      (101,1.25,$1),(102,2.50,$1),(103,3.75,'外区'),(104,4.00,NULL),(105,5.50,$1)`, [marker]);
    for (const name of [updateTable, missingTable, filteredAppend]) {
      await right.query(`CREATE TABLE ${name}(id integer PRIMARY KEY, amount numeric(9,2), local_note text DEFAULT '目标默认')`);
    }
    for (const name of [updateTable, missingTable]) {
      await right.query(`INSERT INTO ${name} VALUES (101,8.00,'已有'),(103,9.00,'范围外')`);
    }
    await right.query(`CREATE TABLE ${replaceTable}(id integer PRIMARY KEY, amount numeric(9,2) CHECK (amount >= 0),
      local_note text DEFAULT '目标默认');
      INSERT INTO ${replaceTable} VALUES (100,8.00,'已过期'),(101,8.50,'待替换'),(103,9.00,'范围外');
      CREATE TABLE ${guardedTable}(id integer PRIMARY KEY, amount numeric(9,2));
      CREATE TABLE public."级联子表"(parent integer REFERENCES ${guardedTable}(id) ON DELETE CASCADE);
      INSERT INTO ${guardedTable} VALUES (100,8.00);
      INSERT INTO public."级联子表" VALUES (100)`);

    const portable = '"public"."便携\'明细"', parent = '"public"."便携父项"';
    const receiveSchema = '接收 区', emptyCopy = '"接收 区"."空结构"', dataCopy = '"接收 区"."数据副本"';
    const mappedParent = '"接收 区"."已登记父项"';
    const triggerFunction = 'public."迁移标注"';
    const triggerSql = `CREATE OR REPLACE FUNCTION ${triggerFunction}() RETURNS trigger LANGUAGE plpgsql AS $body$
      BEGIN NEW.local_note := TG_ARGV[0] || ':' || NEW.local_note; RETURN NEW; END;
    $body$`;
    await left.query(`CREATE TABLE ${parent}(code integer PRIMARY KEY);
      INSERT INTO ${parent} VALUES (7);
      CREATE TABLE ${portable}(id bigint GENERATED ALWAYS AS IDENTITY (START WITH 7 INCREMENT BY 3) PRIMARY KEY,
        ticket bigserial UNIQUE, amount numeric(30,8) NOT NULL DEFAULT 0, raw bytea, note text COLLATE "C",
        calculated integer GENERATED ALWAYS AS (length(note)) STORED, local_note text DEFAULT '原默认 nextval(',
        parent_id bigint REFERENCES ${portable}(id), parent_code integer REFERENCES ${parent}(code),
        CONSTRAINT positive_amount CHECK (amount >= 0));
      CREATE INDEX "便携索引" ON ${portable}(lower(note)) WHERE note IS NOT NULL;
      COMMENT ON INDEX public."便携索引" IS '索引注释';
      COMMENT ON CONSTRAINT positive_amount ON ${portable} IS '金额条件';
      COMMENT ON COLUMN ${portable}.amount IS '金额';
      COMMENT ON TABLE ${portable} IS '整表说明';
      INSERT INTO ${portable}(amount,raw,note,parent_id,parent_code) VALUES
        (9007199254740993.00000001,decode('00ff','hex'),'北',NULL,7),(0,NULL,'南',7,7),(3,NULL,NULL,NULL,7);
      CREATE FUNCTION public.transfer_local_default() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1';
      CREATE TABLE public."本地定义"(value integer DEFAULT public.transfer_local_default())`);
    await left.query(`${triggerSql};
      CREATE TRIGGER "导入标注" BEFORE INSERT ON ${portable} FOR EACH ROW
        WHEN (NEW.amount >= 0) EXECUTE FUNCTION ${triggerFunction}('迁移''标注');
      COMMENT ON TRIGGER "导入标注" ON ${portable} IS '只标注后续新行';
      CREATE TRIGGER "停用标注" BEFORE INSERT ON ${portable} FOR EACH ROW EXECUTE FUNCTION ${triggerFunction}('停用');
      ALTER TABLE ONLY ${portable} DISABLE TRIGGER "停用标注"`);
    await right.query(`CREATE TABLE ${parent}(code integer PRIMARY KEY);
      CREATE SCHEMA "接收 区";
      CREATE TABLE ${mappedParent}(code integer PRIMARY KEY);
      GRANT USAGE, CREATE ON SCHEMA "接收 区" TO ${writer};
      GRANT REFERENCES ON TABLE ${parent} TO ${writer};
      GRANT REFERENCES(code) ON TABLE ${mappedParent} TO ${writer}`);
    await left.query('GRANT SELECT, INSERT ON TABLE ' + qualified + ' TO ' + writer);
    await right.query('GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA public TO ' + writer);
    await right.query('GRANT UPDATE ON TABLE public."合并台账" TO ' + writer);
    await right.query(`GRANT UPDATE ON TABLE ${updateTable} TO ${writer}; REVOKE INSERT ON TABLE ${updateTable} FROM ${writer}`);
    await right.query(`GRANT DELETE ON TABLE ${replaceTable}, ${guardedTable} TO ${writer}`);
    expect((await right.query(`SELECT has_table_privilege($1,$2,'SELECT') AS readable,
      has_column_privilege($1,$2,'code','REFERENCES') AS referable`, [writer, mappedParent])).rows)
      .toEqual([{ readable: false, referable: true }]);
    const privileges = async (name: string) => (await right.query(
      "SELECT has_table_privilege($1,$2,'INSERT') AS insert, has_table_privilege($1,$2,'UPDATE') AS update", [writer, name])).rows[0];
    expect(await privileges(updateTable)).toEqual({ insert: false, update: true });
    expect(await privileges(missingTable)).toEqual({ insert: true, update: false });
    const profile = (name: string, db: string, dbPort: number, login: string): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort, database: db, user: login, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const profile of profiles) await window.dbark.invoke('connections.save', profile);
    }, [profile('传输来源连接', database, port, user), profile('传输目标连接', targetDatabase!, targetPort, writer), profile('来源物理别名', database, port, writer)]);
    await page.reload();
    const openTransfer = async () => (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('传输窗口归属已变化'); })).click();
    await openTransfer();
    const modal = page.getByRole('dialog', { name: text.title, exact: true });
    const profiles = modal.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    const openProfiles = async () => {
      if (await profiles.getAttribute('open') === null) await profiles.getByText(profileText.title, { exact: true }).click();
    };
    const saveProfile = async (name: string) => {
      await openProfiles();
      await profiles.getByLabel(profileText.name, { exact: true }).fill(name);
      await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
      await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    };
    const loadProfile = async (name: string) => {
      await openProfiles();
      await profiles.getByLabel(profileText.select, { exact: true }).selectOption(name);
      await profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    };
    const choose = async (side: string, connection: string, db: string, table: string) => {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(table);
    };
    const preview = modal.getByRole('button', { name: text.preview, exact: true });
    const apply = modal.getByRole('button', { name: text.apply, exact: true });
    const confirmation = modal.getByLabel(text.confirm, { exact: true });
    const plan = async (count: number, table: string) => {
      await preview.click();
      await expect(modal.getByText(new RegExp(text.rows(count)))).toBeVisible();
      await expect(apply).toBeDisabled();
      await confirmation.fill(targetDatabase + '.' + table);
      await expect(apply).toBeEnabled();
    };
    const contents = async (client: Client) => (await client.query(
      `SELECT id::text, amount::text, encode(raw,'hex') AS raw, note, derived FROM ${qualified} ORDER BY id`)).rows;
    const originalRows = await contents(left), originalTarget = await contents(right);
    await choose(text.source, '传输来源连接', database, qualified);
    await choose(text.target, '来源物理别名', database, qualified);
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText('来源和目标指向同一张');
    await choose(text.target, '传输目标连接', targetDatabase!, qualified);
    await plan(2, qualified);
    expect(await contents(right)).toEqual(originalTarget);
    await confirmation.fill('错误目标');
    await expect(apply).toBeDisabled();
    await confirmation.fill(targetDatabase + '.' + qualified);

    // 持有目标写锁，确认已阻塞后取消，只允许本轮独占会话终止。
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE ' + qualified + ' IN SHARE ROW EXCLUSIVE MODE');
    await apply.click();
    await expect.poll(async () => Number((await blocker.query(`
      SELECT count(*) FROM pg_catalog.pg_locks WHERE relation=$1::regclass AND mode='RowExclusiveLock' AND NOT granted
    `, [qualified])).rows[0].count)).toBe(1);
    await modal.getByRole('button', { name: text.cancel, exact: true }).click();
    await expect(modal.getByRole('alert')).toContainText('已取消，目标事务未提交');
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.tableTransfer.apply')).toMatchObject({ status: 'cancelled', dataTransferReceipt: {
      kind: 'postgresql-single', outcome: 'not-committed', tables: [],
    } });
    await blocker.query('ROLLBACK');
    expect(await contents(right)).toEqual(originalTarget);

    await plan(2, qualified);
    await left.query(`UPDATE ${qualified} SET raw=decode('00ff81','hex') WHERE id=1`);
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText('来源记录已变化，请重新预览');
    expect(await contents(right)).toEqual(originalTarget);
    await left.query(`UPDATE ${qualified} SET raw=decode('00ff80','hex') WHERE id=1`);

    await plan(2, qualified);
    await apply.click();
    await expect(modal.getByRole('status')).toContainText('已确认追加并核对 2 行');
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'completed')).toMatchObject({
      kind: 'postgres.tableTransfer.apply', status: 'completed', progress: 100, dataTransferReceipt: {
        source: { connection: '传输来源连接', database }, target: { connection: '传输目标连接', database: targetDatabase },
        tables: [{ name: qualified, sourceName: qualified, structure: 'existing', rows: 2 }],
      },
    });
    const expected = [originalRows[0], originalTarget[0], originalRows[1]];
    expect(await contents(right)).toEqual(expected);
    expect(await contents(left)).toEqual(originalRows);
    expect((await right.query(`SELECT local_note FROM ${qualified} ORDER BY id`)).rows.map(row => row.local_note))
      .toEqual(['目标默认值', '原目标行', '目标默认值']);
    const sequence = (await right.query('SELECT pg_catalog.pg_get_serial_sequence($1, $2) AS name', [qualified, 'id'])).rows[0].name;
    expect((await right.query('SELECT last_value::text, is_called FROM ' + sequence)).rows[0]).toEqual({ last_value: '17', is_called: false });

    await plan(2, qualified);
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText(/duplicate key/i);
    expect(await contents(right)).toEqual(expected);
    await choose(text.target, '传输目标连接', targetDatabase!, '"public"."公式不同"');
    await plan(2, '"public"."公式不同"');
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText('字段值或行数与来源不同');
    expect((await right.query('SELECT count(*)::int AS n FROM public."公式不同"')).rows[0].n).toBe(0);

    await choose(text.source, '传输来源连接', database, '"public"."重复数据"');
    await choose(text.target, '传输目标连接', targetDatabase!, '"public"."重复数据"');
    await plan(6, '"public"."重复数据"');
    await right.query('ALTER TABLE public."重复数据" ADD COLUMN 额外 TEXT');
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText('表结构已变化');
    expect((await right.query('SELECT count(*)::int AS n FROM public."重复数据"')).rows[0].n).toBe(0);
    await plan(6, '"public"."重复数据"');
    await apply.click();
    await expect(modal.getByRole('status')).toContainText('已确认追加并核对 6 行');
    expect((await right.query('SELECT note,count(*)::int AS n FROM public."重复数据" WHERE coalesce(length(note),0)<10 GROUP BY note ORDER BY note NULLS FIRST')).rows)
      .toEqual([{ note: null, n: 2 }, { note: '', n: 1 }, { note: '重复', n: 2 }]);
    const largeRow = (await right.query('SELECT length(note) AS characters, octet_length(note) AS bytes, md5(note) AS digest FROM public."重复数据" WHERE length(note)>=10')).rows;
    expect(largeRow).toEqual([{
      characters: 350000, bytes: 1050000,
      digest: (await left.query('SELECT md5(note) AS digest FROM public."重复数据" WHERE length(note)>=10')).rows[0].digest,
    }]);
    const child = '"public"."外键子表"';
    await choose(text.source, '传输来源连接', database, child);
    await choose(text.target, '传输目标连接', targetDatabase!, child);
    await plan(2, child);
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText(/目标事务未提交.*foreign key/i);
    expect((await right.query('SELECT count(*)::int AS n FROM ' + child)).rows[0].n).toBe(0);

    const transferMode = modal.getByLabel(text.mode, { exact: true });
    const applyMerge = modal.getByRole('button', { name: text.applyMerge, exact: true });
    const mergePlan = async (table: string, inserted: number, updated: number, skipped = 0) => {
      const summary = text.counts({ inserted, matchedUpdates: updated, skippedExisting: skipped, skippedMissing: 0 });
      await preview.click();
      await expect(modal.getByText(new RegExp(summary))).toBeVisible();
      await confirmation.fill(targetDatabase + '.' + table);
      await expect(applyMerge).toBeEnabled();
    };
    await choose(text.source, '传输来源连接', database, qualified);
    await choose(text.target, '传输目标连接', targetDatabase!, qualified);
    await right.query('GRANT UPDATE ON TABLE ' + qualified + ' TO ' + writer);
    await transferMode.selectOption('merge');
    await mergePlan(qualified, 0, 2);
    await applyMerge.click();
    await expect(modal.getByRole('status')).toContainText('已确认合并');
    expect(await contents(right)).toEqual(expected);

    const appendTable = '"public"."映射追加"', supplier = '"public"."供货记录"', ledger = '"public"."合并台账"';
    const mapField = async (source: string, target: string, key = false) => {
      await modal.getByLabel(mappingText.source, { exact: true }).selectOption(source);
      await modal.getByLabel(mappingText.target, { exact: true }).selectOption(target);
      await modal.getByRole('button', { name: mappingText.add, exact: true }).click();
      if (key) await modal.getByRole('checkbox', { name: mappingText.key + ' ' + source, exact: true }).check();
    };
    await choose(text.source, '传输来源连接', database, supplier);
    await choose(text.target, '传输目标连接', targetDatabase!, appendTable);
    await transferMode.selectOption('append');
    await modal.getByText(text.mapping, { exact: true }).click();
    await mapField('item_id', 'id');
    await mapField('price', 'amount');
    await plan(2, appendTable);
    await left.query(`UPDATE ${supplier} SET ignored='未映射字段已修改' WHERE item_id=1`);
    await apply.click();
    await expect(modal.getByRole('status')).toContainText('已确认追加并核对 2 行');
    expect((await right.query('SELECT id::text,amount::text,local_note FROM ' + appendTable + ' ORDER BY id')).rows).toEqual([
      { id: '1', amount: '9007199254740993.000018', local_note: '默认补齐' }, { id: '2', amount: '0.250000', local_note: '默认补齐' },
    ]);

    await choose(text.target, '传输目标连接', targetDatabase!, ledger);
    await transferMode.selectOption('merge');
    await modal.getByText(text.mapping, { exact: true }).click();
    await mapField('item_id', 'id');
    await mapField('region', 'tenant', true);
    await mapField('sku', 'sku', true);
    await mapField('price', 'amount');
    const mergedRows = async () => (await right.query('SELECT id::text,tenant,sku,amount::text,local_note FROM ' + ledger + ' ORDER BY id')).rows;
    const originalLedger = await mergedRows();
    await mergePlan(ledger, 1, 1);
    await expect(modal.getByText(text.matchKey + ' business_key（tenant，sku）', { exact: true })).toBeVisible();
    const insertTarget = `INSERT INTO ${ledger}(id,tenant,sku) OVERRIDING SYSTEM VALUE VALUES`;
    await right.query(insertTarget + "(902,'东区','B-2')");
    await applyMerge.click();
    await expect(modal.getByRole('alert')).toContainText('预计新增或匹配行数已变化');
    await right.query('DELETE FROM ' + ledger + ' WHERE id=902');
    expect(await mergedRows()).toEqual(originalLedger);
    await mergePlan(ledger, 1, 1);
    await right.query(insertTarget + "(2,'西区','冲突键')");
    const conflicting = await mergedRows();
    await applyMerge.click();
    await expect(modal.getByRole('alert')).toContainText(/duplicate key/i);
    expect(await mergedRows()).toEqual(conflicting);
    await right.query('DELETE FROM ' + ledger + ' WHERE id=2');
    await mergePlan(ledger, 1, 1);
    await applyMerge.click();
    await expect(modal.getByRole('status')).toContainText('新增 1 行 · 更新 1 行');
    expect(await mergedRows()).toEqual([
      { id: '2', tenant: '东区', sku: 'B-2', amount: '0.250000', local_note: '新增默认' },
      originalLedger[0],
      { id: '901', tenant: '东区', sku: 'A-1', amount: '9007199254740993.000018', local_note: '保留原值' },
    ]);
    await left.query(`INSERT INTO ${supplier} VALUES (30,'东区','A-1',3,NULL)`);
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText(/duplicate key|unique index/i);
    await left.query('DELETE FROM ' + supplier + ' WHERE item_id=30');
    await left.query(`UPDATE ${supplier} SET sku=NULL WHERE item_id=2`);
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText(/contains null values/i);
    await expect(applyMerge).toBeDisabled();
    await left.query(`UPDATE ${supplier} SET sku='B-2' WHERE item_id=2`);
    const currentLedger = await mergedRows();
    for (const source of ['item_id', 'price']) {
      await modal.getByRole('row').filter({ has: page.getByRole('cell', { name: source, exact: true }) })
        .getByRole('button', { name: mappingText.remove, exact: true }).click();
    }
    await mergePlan(ledger, 0, 0, 2);
    await applyMerge.click();
    await expect(modal.getByRole('status')).toContainText('保留已有 2 行');
    expect(await mergedRows()).toEqual(currentLedger);

    const readBatch = async (name: string) => (await right.query(`SELECT id, amount::text, local_note FROM ${name} ORDER BY id`)).rows;
    const mapBatch = async (key: boolean) => {
      await modal.getByText(text.mapping, { exact: true }).click();
      await mapField('id', 'id', key);
      await mapField('amount', 'amount');
    };
    await choose(text.source, '传输来源连接', database, batch);
    await choose(text.target, '传输目标连接', targetDatabase!, updateTable);
    await transferMode.selectOption('update-existing');
    await mapBatch(true);
    await modal.getByText(text.sourceFilter, { exact: true }).click();
    const filterPanel = modal.getByText(text.sourceFilter, { exact: true }).locator('..');
    const filterForm = filterPanel.locator('form.filter-rule-form');
    const addRule = async (field: string, operator: string, value: string, form = filterForm) => {
      await form.getByLabel(zh.table.text009).selectOption(field);
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption(operator);
      await form.getByLabel(zh.table.text011).fill(value);
      await form.locator('button[type="submit"]').click();
    };
    // 筛选字段不参与写入。引号和反斜杠经由来源条件匹配原值。
    await addRule('selector', '=', marker);
    await addRule('id', '<', '103');
    const scopedPlan = async (name: string, button: typeof apply, counts: Parameters<typeof text.counts>[0]) => {
      await preview.click();
      await expect(modal.getByText(text.filteredRows(2), { exact: true })).toBeVisible();
      await expect(modal.getByText(text.counts(counts), { exact: false })).toBeVisible();
      await expect(button).toBeDisabled();
      await confirmation.fill(targetDatabase + '.' + name);
      await expect(button).toBeEnabled();
    };
    const applyUpdate = modal.getByRole('button', { name: text.applyUpdate, exact: true });
    const updatedCounts = { inserted: 0, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 1 };
    const updateBefore = await readBatch(updateTable);
    await scopedPlan(updateTable, applyUpdate, updatedCounts);
    await left.query(`UPDATE ${batch} SET selector='变化' WHERE id=102`);
    await applyUpdate.click();
    await expect(modal.getByRole('alert')).toContainText('来源行数或表结构已变化');
    expect(await readBatch(updateTable)).toEqual(updateBefore);
    await left.query(`UPDATE ${batch} SET selector=$1 WHERE id=102`, [marker]);
    await scopedPlan(updateTable, applyUpdate, updatedCounts);
    await applyUpdate.click();
    const transferResult = modal.getByRole('status').filter({ hasText: '已确认传输' });
    await expect(transferResult).toContainText(text.counts(updatedCounts));
    expect(await readBatch(updateTable)).toEqual([
      { id: 101, amount: '1.25', local_note: '已有' }, { id: 103, amount: '9.00', local_note: '范围外' },
    ]);

    await choose(text.target, '传输目标连接', targetDatabase!, missingTable);
    await transferMode.selectOption('skip-existing');
    await mapBatch(true);
    const applyMissing = modal.getByRole('button', { name: text.applyMissing, exact: true });
    const supplementedCounts = { inserted: 1, matchedUpdates: 0, skippedExisting: 1, skippedMissing: 0 };
    await scopedPlan(missingTable, applyMissing, supplementedCounts);
    await applyMissing.click();
    await expect(transferResult).toContainText(text.counts(supplementedCounts));
    expect(await readBatch(missingTable)).toEqual([
      { id: 101, amount: '8.00', local_note: '已有' },
      { id: 102, amount: '2.50', local_note: '目标默认' },
      { id: 103, amount: '9.00', local_note: '范围外' },
    ]);

    await choose(text.target, '传输目标连接', targetDatabase!, filteredAppend);
    await transferMode.selectOption('append');
    await mapBatch(false);
    await plan(2, filteredAppend);
    await expect(modal.getByText(text.filteredRows(2), { exact: true })).toBeVisible();
    await left.query(`UPDATE ${batch} SET amount=31.75 WHERE id=103`);
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认追加' })).toContainText('已确认追加并核对 2 行');
    await left.query(`UPDATE ${batch} SET amount=3.75 WHERE id=103`);
    expect(await readBatch(filteredAppend)).toEqual([
      { id: 101, amount: '1.25', local_note: '目标默认' }, { id: 102, amount: '2.50', local_note: '目标默认' },
    ]);

    await transferMode.selectOption('replace');
    const replacementScope = modal.getByLabel(text.targetScope, { exact: true });
    const applyReplace = modal.getByRole('button', { name: text.applyReplace, exact: true });
    await expect(preview).toBeDisabled();
    await replacementScope.selectOption('all');
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText('目标表需要当前传输方式对应的读取和写入权限');
    await choose(text.target, '传输目标连接', targetDatabase!, replaceTable);
    await expect(preview).toBeDisabled();
    await mapBatch(false);
    await replacementScope.selectOption('filtered');
    await modal.getByText(text.targetFilter, { exact: true }).click();
    const targetFilterPanel = modal.getByText(text.targetFilter, { exact: true }).locator('..');
    const targetFilterForm = targetFilterPanel.locator('form.filter-rule-form');
    await addRule('id', '<', '102', targetFilterForm);
    const replacementPlan = async (name: string, deleted: number, written: number) => {
      await preview.click();
      await expect(modal.getByText(text.replacementRows(deleted, written), { exact: false })).toBeVisible();
      await expect(applyReplace).toBeDisabled();
      await confirmation.fill(targetDatabase + '.' + name);
      await expect(applyReplace).toBeEnabled();
    };
    const originalReplacement = await readBatch(replaceTable);
    await replacementPlan(replaceTable, 2, 2);
    await applyReplace.click();
    await expect(modal.getByRole('alert')).toContainText('有写入记录不满足目标筛选条件');
    expect(await readBatch(replaceTable)).toEqual(originalReplacement);

    await targetFilterPanel.locator('button.filter-chip-edit').click();
    await targetFilterForm.getByLabel(zh.table.text011).fill('103');
    await targetFilterForm.locator('button[type="submit"]').click();
    await replacementPlan(replaceTable, 2, 2);
    await saveProfile('按条件回补');
    await transferMode.selectOption('append');
    await loadProfile('按条件回补');
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(transferMode).toHaveValue('replace');
    await expect(replacementScope).toHaveValue('filtered');
    await expect(confirmation).toHaveCount(0);
    await expect(applyReplace).toBeDisabled();
    expect(await readBatch(replaceTable)).toEqual(originalReplacement);
    await replacementPlan(replaceTable, 2, 2);
    // 行数相同但任一侧范围内的行版本变化，旧预览仍须失效。
    await right.query(`UPDATE ${replaceTable} SET amount=8.75 WHERE id=101`);
    const updatedReplacement = await readBatch(replaceTable);
    await applyReplace.click();
    await expect(modal.getByRole('alert')).toContainText('待替换的目标记录已变化');
    expect(await readBatch(replaceTable)).toEqual(updatedReplacement);
    await replacementPlan(replaceTable, 2, 2);
    await left.query(`UPDATE ${batch} SET amount=-1 WHERE id=101`);
    await applyReplace.click();
    await expect(modal.getByRole('alert')).toContainText('来源记录已变化');
    expect(await readBatch(replaceTable)).toEqual(updatedReplacement);
    await replacementPlan(replaceTable, 2, 2);
    await applyReplace.click();
    await expect(modal.getByRole('alert')).toContainText(/check constraint/i);
    expect(await readBatch(replaceTable)).toEqual(updatedReplacement);
    await left.query(`UPDATE ${batch} SET amount=1.25 WHERE id=101`);
    await replacementPlan(replaceTable, 2, 2);
    await right.query(`UPDATE ${replaceTable} SET local_note='范围外已改' WHERE id=103`);
    await applyReplace.click();
    const replaced = modal.getByRole('status').filter({ hasText: '已确认替换' });
    await expect(replaced).toContainText(text.replacementRows(2, 2));
    const transferredRows = await readBatch(filteredAppend);
    expect(await readBatch(replaceTable)).toEqual([
      ...transferredRows, { id: 103, amount: '9.00', local_note: '范围外已改' },
    ]);

    await replacementScope.selectOption('all');
    await replacementPlan(replaceTable, 3, 2);
    await applyReplace.click();
    await expect(replaced).toContainText(text.replacementRows(3, 2));
    expect(await readBatch(replaceTable)).toEqual(transferredRows);
    await modal.getByText(text.sourceFilter, { exact: true }).click();
    await addRule('id', '<', '101');
    await replacementPlan(replaceTable, 2, 0);
    await applyReplace.click();
    await expect(replaced).toContainText(text.replacementRows(2, 0));
    expect(await readBatch(replaceTable)).toEqual([]);
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.tables.some(table => table.name === replaceTable && table.replacedRows === 2 && table.rows === 0)))
      .toMatchObject({ status: 'completed', dataTransferReceipt: { outcome: 'completed' } });

    await choose(text.target, '传输目标连接', targetDatabase!, guardedTable);
    await replacementScope.selectOption('all');
    await mapBatch(false);
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText('目标存在可能级联删除');
    expect((await right.query('SELECT parent FROM public."级联子表"')).rows).toEqual([{ parent: 100 }]);

    await choose(text.source, '传输来源连接', database, portable);
    await transferMode.selectOption('create-structure');
    const schemaSelect = modal.getByLabel(text.createSchema, { exact: true });
    const newName = modal.getByLabel(text.createName, { exact: true });
    const applyCreate = modal.getByRole('button', { name: text.applyCreate, exact: true });
    const creationPlan = async (table: string, rows: number, structureOnly = false) => {
      await preview.click();
      await expect(modal.getByText(text.creationRows(rows, structureOnly), { exact: false })).toBeVisible();
      await expect(applyCreate).toBeDisabled();
      await confirmation.fill(targetDatabase + '.' + table);
      await expect(applyCreate).toBeEnabled();
    };
    const relationExists = async (table: string) =>
      (await rightWriter.query('SELECT to_regclass($1) IS NOT NULL AS present', [table])).rows[0].present;
    await schemaSelect.selectOption(receiveSchema);
    await newName.fill('空结构');
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText('未找到可执行的零声明参数函数');
    expect(await relationExists(emptyCopy)).toBe(false);
    await right.query(`${triggerSql}; REVOKE EXECUTE ON FUNCTION ${triggerFunction}() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION ${triggerFunction}() TO ${writer}`);
    await creationPlan(emptyCopy, 0, true);
    expect(await relationExists(emptyCopy)).toBe(false);
    await left.query(`COMMENT ON TABLE ${portable} IS '更改预览定义'`);
    await applyCreate.click();
    await expect(modal.getByRole('alert')).toContainText('来源行数或表结构已变化');
    expect(await relationExists(emptyCopy)).toBe(false);
    await left.query(`COMMENT ON TABLE ${portable} IS '整表说明'`);
    await creationPlan(emptyCopy, 0, true);
    await applyCreate.click();
    await expect(modal.getByRole('status')).toContainText('已确认新建目标空表');
    expect((await rightWriter.query(`SELECT count(*)::int AS n FROM ${emptyCopy}`)).rows[0].n).toBe(0);
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.tables.some(table => table.name === emptyCopy)))
      .toMatchObject({ dataTransferReceipt: { outcome: 'completed', tables: [{ structure: 'created', rows: null }] } });
    const readTriggers = async (table: string) => (await right.query(`
      SELECT tgname AS name, tgenabled AS mode, obj_description(oid,'pg_trigger') AS comment,
        tgfoid=$2::regprocedure AS bound FROM pg_trigger WHERE tgrelid=$1::regclass AND NOT tgisinternal ORDER BY tgname`,
    [table, triggerFunction + '()'])).rows;
    const expectedTriggers = expect.arrayContaining([
      { name: '导入标注', mode: 'O', comment: '只标注后续新行', bound: true },
      { name: '停用标注', mode: 'D', comment: null, bound: true },
    ]);
    expect(await readTriggers(emptyCopy)).toEqual(expectedTriggers);
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText('目标 schema 已存在同名关系');

    await transferMode.selectOption('create-data');
    await newName.fill('数据副本');
    await modal.getByText(text.sourceFilter, { exact: true }).click();
    await addRule('id', '<=', '10');
    await modal.getByText(parentText.title, { exact: true }).click();
    await modal.getByLabel(parentText.search, { exact: true }).fill('已登记');
    await modal.getByRole('button', { name: parentText.load, exact: true }).click();
    const mappedParentSelect = modal.getByLabel(parentText.targetFor(parent), { exact: true });
    await mappedParentSelect.selectOption(mappedParent);
    await expect(modal.getByLabel(parentText.targetFor(portable), { exact: true })).toHaveCount(0);
    const targetObjects = async () => (await rightWriter.query(
      'SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 ORDER BY c.relname', [receiveSchema])).rows;
    const emptyObjects = await targetObjects();
    await creationPlan(dataCopy, 2);
    await saveProfile('筛选后新建副本');
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await openTransfer();
    await loadProfile('筛选后新建副本');
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(transferMode).toHaveValue('create-data');
    await expect(schemaSelect).toHaveValue(receiveSchema);
    await expect(newName).toHaveValue('数据副本');
    await expect(mappedParentSelect).toHaveValue(mappedParent);
    await expect(applyCreate).toBeDisabled();
    expect(await relationExists(dataCopy)).toBe(false);
    await creationPlan(dataCopy, 2);
    await applyCreate.click();
    await expect(modal.getByRole('alert')).toContainText(/foreign key constraint/i);
    expect(await targetObjects()).toEqual(emptyObjects);
    await right.query(`INSERT INTO ${mappedParent} VALUES (7)`);
    await creationPlan(dataCopy, 2);
    await right.query(`ALTER TABLE ${mappedParent} RENAME TO "原登记父项";
      CREATE TABLE ${mappedParent}(code integer PRIMARY KEY);
      INSERT INTO ${mappedParent} VALUES (7);
      GRANT REFERENCES(code) ON TABLE ${mappedParent} TO ${writer}`);
    await applyCreate.click();
    await expect(modal.getByRole('alert')).toContainText('来源行数或表结构已变化');
    expect(await relationExists(dataCopy)).toBe(false);
    await creationPlan(dataCopy, 2);
    await right.query(triggerSql.replace("|| ':' ||", "|| '/' ||"));
    await applyCreate.click();
    await expect(modal.getByRole('alert')).toContainText('目标触发器函数定义与来源不同');
    expect(await relationExists(dataCopy)).toBe(false);
    await right.query(triggerSql);
    await creationPlan(dataCopy, 2);
    await applyCreate.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认新建目标表' })).toContainText('已确认新建目标表并核对 2 行');
    const selectData = 'SELECT id::text,ticket::text,amount::text,encode(raw,\'hex\'),note,calculated,local_note,parent_id::text,parent_code FROM ';
    expect((await rightWriter.query(selectData + dataCopy + ' ORDER BY id')).rows).toEqual(
      (await left.query(selectData + portable + ' WHERE id <= 10 ORDER BY id')).rows);
    expect((await right.query(`SELECT confrelid=$2::regclass AS matches
      FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f' AND confrelid<>conrelid`, [dataCopy, mappedParent])).rows)
      .toEqual([{ matches: true }]);
    expect((await right.query(`SELECT * FROM ${parent}`)).rows).toEqual([]);
    const actualTriggers = await readTriggers(dataCopy);
    expect(actualTriggers).toHaveLength(2);
    expect(actualTriggers).toEqual(expectedTriggers);
    expect((await rightWriter.query(`INSERT INTO ${dataCopy}(note,parent_id,parent_code) VALUES ('新',7,7)
      RETURNING id::text,ticket::text,amount::text,local_note,calculated`)).rows[0])
      .toEqual({ id: '13', ticket: '3', amount: '0.00000000', local_note: "迁移'标注:原默认 nextval(", calculated: 1 });
    expect((await rightWriter.query('SELECT obj_description($1::regclass) AS comment', [dataCopy])).rows[0].comment).toBe('整表说明');
    await choose(text.source, '传输来源连接', database, '"public"."本地定义"');
    await newName.fill('不可移植');
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText('来源定义依赖自定义类型、排序规则、函数或其他数据库对象');
    expect(await relationExists('"接收 区"."不可移植"')).toBe(false);
    await left.query(`ALTER TABLE ${portable} RENAME TO "方案来源异名"`);
    await loadProfile('筛选后新建副本');
    await expect(profiles.getByRole('alert')).toContainText(profileText.sourceMissing);
    await expect(newName).toHaveValue('不可移植');
    await expect(applyCreate).toBeDisabled();
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end(), rightWriter.end(), blocker.end()]); }
});
