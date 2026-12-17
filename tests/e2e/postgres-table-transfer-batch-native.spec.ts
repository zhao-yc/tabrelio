import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Locator, TestInfo } from '@playwright/test';
import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { dataTransferReceiptZh as receiptText } from '../../src/shared/dataTransferReceipt';
import type { PostgresStructureBatchPreviewInput, PostgresStructureComparison,
  PostgresStructureSyncPreview, PostgresStructureSyncPreviewInput } from '../../src/shared/postgresStructureCompare';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresTableTransferZh as single, type PostgresTableTransferBatchConfiguration, type PostgresTableTransferBatchInput,
  type PostgresTableTransferInput, type PostgresTableTransferPreview } from '../../src/shared/postgresTableTransfer';
import { dataCompareMappingZh as mappingText } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { dataCompareBatchZh as comparison } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { dataCompareBatchReportSchema, dataCompareReportZh as reportText } from '../../src/shared/dataCompareReport';
import { postgresBatchDataTransferProfilesZh as profileText } from '../../src/renderer/locales/postgresDataTransferProfiles.zh-CN';
import { postgresTableTransferBatchZh as text } from '../../src/renderer/locales/postgresTableTransferBatch.zh-CN';
import { postgresTransferParentsZh as parentText } from '../../src/renderer/locales/postgresTransferParents.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { setDataCompareReportPath } from './data-compare-report-file-fixture';

test.skip(process.env.DBARK_POSTGRES_TABLE_TRANSFER_NATIVE !== '1', '仅运行隔离 PostgreSQL 批量传输');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

function transferFixture(info: TestInfo) {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', target = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT), targetPort = Number(process.env.DBARK_POSTGRES_TARGET_PORT ?? port);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) || info.retry || info.config.workers !== 1 ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || (target !== database + '_target' && (targetPort === port || target !== database)) ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || [port, targetPort].some(value => !Number.isInteger(value) || value <= 1024 || value > 65535) ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要本轮独占源码和 PostgreSQL 回环连接');
  const { page } = ownedDesktopResources(info);
  const options = { host: '127.0.0.1', user, password, connectionTimeoutMillis: 2000 };
  const left = new Client({ ...options, port, database });
  const right = new Client({ ...options, port: targetPort, database: target });
  return { page, left, right, database, target, port, targetPort, user, password };
}

test('同批同步 PostgreSQL 父表字段、补建分区及复制历史记录', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const from = (name: string) => `"public"."projected_part_src_${name}"`;
  const to = (name: string) => `"public"."projected_part_tgt_${name}"`;
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    const tree = (name: typeof from, columns: string) => `
      CREATE TABLE ${name('root')} (bucket int, id int, mark text, ${columns}) PARTITION BY RANGE(bucket);
      CREATE TABLE ${name('mid')} PARTITION OF ${name('root')} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE ${name('keep')} PARTITION OF ${name('mid')} DEFAULT;
    `;
    await left.query(`${tree(from, `tag text DEFAULT '入口新', qty numeric(8,1) DEFAULT 4.4,
      label text NOT NULL DEFAULT '新标签', double_qty numeric GENERATED ALWAYS AS (qty * 2) STORED`)}
      ALTER TABLE ONLY ${from('mid')} ALTER COLUMN tag SET DEFAULT '来源分支', ALTER COLUMN qty SET DEFAULT 5.5;
      CREATE TABLE ${from('leaf')} PARTITION OF ${from('mid')} FOR VALUES IN (3);
      INSERT INTO ${from('leaf')}(bucket,id,tag,qty,label) VALUES (1,3,'历史',7.5,'迁移值');
    `);
    await right.query(`${tree(to, "tag text DEFAULT '入口旧', qty numeric(12,2) DEFAULT 1.00")}
      ALTER TABLE ONLY ${to('mid')} ALTER COLUMN tag SET DEFAULT '目标分支', ALTER COLUMN qty SET DEFAULT 2.50,
        ALTER COLUMN mark SET DEFAULT '目标标记';
      INSERT INTO ${to('root')}(bucket,id,qty) VALUES (1,2,2.00),(1,3,3.00);
    `);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const entry of profiles) saved.push((await window.dbark.invoke('connections.save', entry)).id);
      return saved;
    }, [profile('分区字段来源', database, port), profile('分区字段目标', target, targetPort)]);
    const source = { connectionId: ids[0], database }, destination = { connectionId: ids[1], database: target };
    const pair = { source: from('root'), target: to('root') };
    const pairInput = { source: { ...source, table: pair.source }, target: { ...destination, table: pair.target } };
    const compare = async () => {
      const report = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input),
        { ...pairInput, taskId: randomUUID() });
      const addition = report.differences.find(diff => diff.name === from('leaf') && diff.copyPartition);
      expect(addition).toBeDefined();
      const fields = addition!.partitionFields!;
      expect(fields.map(field => [field.category, field.name])).toEqual([
        ['default', 'tag'], ['column', 'qty'], ['default', 'qty'], ['column', 'label'], ['column', 'double_qty'],
      ]);
      return { report, partition: addition!.id, selected: [addition!.id, ...fields.map(field => field.id)] };
    };
    const { report, partition, selected } = await compare();
    const single = { ...pairInput, comparison: report.stamp, selected: [partition], taskId: randomUUID() };
    await expect(page.evaluate(input => window.dbark.invoke('postgres.structureCompare.preview', input), single))
      .rejects.toThrow('请一并选择父表字段差异');
    const plan = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.preview', input),
      { ...single, selected, taskId: randomUUID() });
    const create = plan.statements.findIndex(sql => sql.includes(`PARTITION OF ${to('mid')}`));
    const add = plan.statements.findIndex(sql => sql.includes('ADD COLUMN "label"'));
    expect(add).toBeGreaterThanOrEqual(0);
    expect(create).toBeGreaterThan(add);

    const preview = async () => {
      const { report, partition, selected } = await compare();
      const input = { source, target: destination, taskId: randomUUID(), tables: [{ ...pair, comparison: report.stamp, selected,
        copyPartitions: [partition] }] } satisfies PostgresStructureBatchPreviewInput;
      const plan = await page.evaluate(value => window.dbark.invoke('postgres.structureCompare.batch.preview', value), input);
      expect(plan.partitionCopies).toEqual([{ source: from('leaf'), target: expect.stringMatching(/^"public"\."tabrelio_part_/), rows: 1 }]);
      return { input, plan };
    };
    const apply = ({ input, plan }: Awaited<ReturnType<typeof preview>>) => page.evaluate(value =>
      window.dbark.invoke('postgres.structureCompare.batch.apply', value),
      { ...input, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    const original = (await right.query(`SELECT tableoid::text AS leaf,id,tag,qty::text FROM ${to('root')} ORDER BY id`)).rows;
    expect(await apply(await preview())).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('projected_part_tgt_keep') });
    expect((await right.query(`SELECT tableoid::text AS leaf,id,tag,qty::text FROM ${to('root')} ORDER BY id`)).rows).toEqual(original);
    await expect(right.query(`SELECT label FROM ${to('root')}`)).rejects.toMatchObject({ code: '42703' });
    await right.query(`DELETE FROM ${to('keep')} WHERE id=3`);

    const stale = await preview();
    await left.query(`UPDATE ${from('leaf')} SET label='最终来源' WHERE id=3`);
    expect(await apply(stale)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    const ready = await preview();
    const committed = await apply(ready);
    expect(committed, committed.message).toMatchObject({ outcome: 'committed', affected: 6, message: expect.stringContaining('已复制并核对 1 行') });
    expect((await right.query(`SELECT id,tag,qty::text,label,double_qty::text FROM ${to('root')} ORDER BY id`)).rows).toEqual([
      { id: 2, tag: '入口旧', qty: '2.0', label: '新标签', double_qty: '4.0' },
      { id: 3, tag: '历史', qty: '7.5', label: '最终来源', double_qty: '15.0' },
    ]);
    const insert = async (name: string, id: number) => (await right.query(
      `INSERT INTO ${name}(bucket,id) VALUES (1,$1) RETURNING tag,qty::text,label,double_qty::text,mark`, [id])).rows[0];
    expect(await insert(to('root'), 3)).toEqual({ tag: '入口新', qty: '4.4', label: '新标签', double_qty: '8.8', mark: null });
    expect(await insert(to('mid'), 2)).toEqual({ tag: '目标分支', qty: '2.5', label: '新标签', double_qty: '5.0', mark: '目标标记' });
    expect(await insert(ready.plan.partitionCopies![0].target, 3)).toEqual({ tag: '来源分支', qty: '5.5', label: '新标签', double_qty: '11.0', mark: null });
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('独立同步 PostgreSQL 子分区默认值和备注并协调父表字段变更', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const relation = (side: string, name: string) => '"public"."p_local_' + side + '_' + name + '"';
  const from = (name: string) => relation('source', name), to = (name: string) => relation('target', name);
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    const create = (name: typeof from, amount: string, label: string) => `
      CREATE TABLE ${name('root')} (bucket int, id int, tag text DEFAULT '${label}', amount ${amount} DEFAULT 10.0)
        PARTITION BY RANGE(bucket);
      CREATE TABLE ${name('mid')} PARTITION OF ${name('root')} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE ${name('leaf')} PARTITION OF ${name('mid')} FOR VALUES IN (1,2);
      CREATE TABLE ${name('keep')} PARTITION OF ${name('mid')} DEFAULT;
      CREATE TABLE ${name('outside')} PARTITION OF ${name('root')} DEFAULT;
    `;
    await left.query(`${create(from, 'numeric(10,1)', '父新')}
      ALTER TABLE ONLY ${from('mid')} ALTER COLUMN tag SET DEFAULT '中间新', ALTER COLUMN amount SET DEFAULT 22.2;
      ALTER TABLE ONLY ${from('leaf')} ALTER COLUMN tag DROP DEFAULT, ALTER COLUMN amount SET DEFAULT 33.3;
      COMMENT ON TABLE ${from('root')} IS '父表新版';
      COMMENT ON COLUMN ${from('mid')}.tag IS '中间分区标签';
      COMMENT ON TABLE ${from('leaf')} IS '叶分区新版';
    `);
    await right.query(`${create(to, 'numeric(12,2)', '父旧')}
      ALTER TABLE ONLY ${to('mid')} ALTER COLUMN tag SET DEFAULT '中间旧', ALTER COLUMN amount SET DEFAULT 20.00;
      ALTER TABLE ONLY ${to('leaf')} ALTER COLUMN tag SET DEFAULT '叶旧', ALTER COLUMN amount SET DEFAULT 30.00;
      ALTER TABLE ONLY ${to('keep')} ALTER COLUMN amount SET DEFAULT 44.00;
      ALTER TABLE ONLY ${to('outside')} ALTER COLUMN tag SET DEFAULT '旁路', ALTER COLUMN amount SET DEFAULT 40.00;
      COMMENT ON COLUMN ${to('leaf')}.tag IS '待移除的叶备注';
      COMMENT ON COLUMN ${to('keep')}.tag IS '保留兄弟分区备注';
      INSERT INTO ${to('root')}(bucket,id,amount) VALUES (1,1,73.10);
    `);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const model of profiles) saved.push((await window.dbark.invoke('connections.save', model)).id);
      return saved;
    }, [profile('本地属性来源', database, port), profile('本地属性目标', target, targetPort)]);
    const source = { connectionId: ids[0], database }, destination = { connectionId: ids[1], database: target };
    const leaf = { source: { ...source, table: from('leaf') }, target: { ...destination, table: to('leaf') } };
    const previewSingle = async (fields: string[]) => page.evaluate(async ({ leaf, fields }) => {
      const report = await window.dbark.invoke('postgres.structureCompare.read', { ...leaf, taskId: crypto.randomUUID() });
      const selected = report.differences.filter(diff => !diff.blocked && fields.includes(diff.id)).map(diff => diff.id);
      if (selected.length !== fields.length) throw Error('缺少子分区本地属性差异');
      const input = { ...leaf, comparison: report.stamp, selected, taskId: crypto.randomUUID() };
      return { input, plan: await window.dbark.invoke('postgres.structureCompare.preview', input) };
    }, { leaf, fields });
    const key = (...items: string[]) => JSON.stringify(items);
    await expect(previewSingle([key('default', 'amount')])).rejects.toThrow('同步默认值前请同步兼容的字段定义');
    const single = await previewSingle([key('default', 'tag'), key('column-comment', 'tag')]);
    expect(single.plan.statements).toEqual([
      `ALTER TABLE ONLY ${to('leaf')} ALTER COLUMN "tag" DROP DEFAULT`,
      `COMMENT ON COLUMN ${to('leaf')}."tag" IS NULL`,
    ]);
    const local = await page.evaluate(({ input, plan }) => window.dbark.invoke('postgres.structureCompare.apply', {
      ...input, taskId: crypto.randomUUID(), token: plan.token, confirmation: plan.confirmation,
    }), single);
    expect(local, local.message).toMatchObject({ outcome: 'committed', affected: 2 });
    expect((await right.query(`INSERT INTO ${to('leaf')}(bucket,id) VALUES (1,2) RETURNING tag,amount::text`)).rows)
      .toEqual([{ tag: null, amount: '30.00' }]);

    const names = ['leaf', 'mid', 'root'];
    const tablePairs = names.map(name => ({ source: from(name), target: to(name) }));
    const choices = [
      [key('default', 'amount'), key('table-comment', '')],
      [key('default', 'tag'), key('default', 'amount'), key('column-comment', 'tag')],
      [key('column', 'amount'), key('default', 'tag'), key('table-comment', '')],
    ];
    const preview = () => page.evaluate(async ({ source, destination, tablePairs, choices }) => {
      const tables = [];
      for (const [index, pair] of tablePairs.entries()) {
        const result = await window.dbark.invoke('postgres.structureCompare.read', {
          source: { ...source, table: pair.source }, target: { ...destination, table: pair.target }, tablePairs, taskId: crypto.randomUUID(),
        });
        const selected = result.differences.filter(diff => !diff.blocked && choices[index].includes(diff.id)).map(diff => diff.id);
        if (selected.length !== choices[index].length) throw Error('批量属性差异未完整列出');
        tables.push({ ...pair, comparison: result.stamp, selected });
      }
      const input = { source, target: destination, tablePairs, tables, taskId: crypto.randomUUID() };
      return { input, plan: await window.dbark.invoke('postgres.structureCompare.batch.preview', input) };
    }, { source, destination, tablePairs, choices });
    const apply = (ready: Awaited<ReturnType<typeof preview>>) => page.evaluate(({ input, plan }) =>
      window.dbark.invoke('postgres.structureCompare.batch.apply', { ...input, taskId: crypto.randomUUID(), token: plan.token,
        confirmation: plan.confirmation }), ready);
    const original = await preview();
    const sql = original.plan.statements.map(({ sql }) => sql).join('\n');
    expect(sql.indexOf(`ALTER TABLE ONLY ${to('mid')} ALTER COLUMN "amount" SET DEFAULT (22.2)`))
      .toBeGreaterThan(sql.indexOf(`ALTER TABLE ${to('root')} ALTER COLUMN "amount" TYPE`));
    await right.query(`COMMENT ON TABLE ${to('leaf')} IS '预览后更改'`);
    expect(await apply(original)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    expect((await right.query(`SELECT tag,amount::text FROM ${to('root')} WHERE id=1`)).rows)
      .toEqual([{ tag: '父旧', amount: '73.10' }]);

    const committed = await apply(await preview());
    expect(committed, committed.message).toMatchObject({ outcome: 'committed', affected: 8 });
    const inserted = async (name: string, bucket: number, id: number) => (await right.query(
      `INSERT INTO ${to(name)}(bucket,id) VALUES ($1,$2) RETURNING tag,amount::text`, [bucket, id])).rows;
    expect(await inserted('root', 1, 1)).toEqual([{ tag: '父新', amount: '10.0' }]);
    expect(await inserted('mid', 1, 4)).toEqual([{ tag: '中间新', amount: '22.2' }]);
    expect(await inserted('leaf', 1, 2)).toEqual([{ tag: null, amount: '33.3' }]);
    expect(await inserted('keep', 1, 5)).toEqual([{ tag: '父旧', amount: '44.0' }]);
    expect(await inserted('outside', 20, 1)).toEqual([{ tag: '旁路', amount: '40.0' }]);
    expect((await right.query(`SELECT tag,amount::text FROM ${to('root')} WHERE amount=73.1`)).rows)
      .toEqual([{ tag: '父旧', amount: '73.1' }]);
    expect((await right.query(`
      SELECT obj_description($1::regclass,'pg_class') AS root, obj_description($2::regclass,'pg_class') AS leaf,
        col_description($3::regclass,3) AS mid_tag, col_description($4::regclass,3) AS keep_tag`,
    [to('root'), to('leaf'), to('mid'), to('keep')])).rows)
      .toEqual([{ root: '父表新版', leaf: '叶分区新版', mid_tag: '中间分区标签', keep_tag: '保留兄弟分区备注' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('同步 PostgreSQL 子分区独立 CHECK 并核对继承范围', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const from = (name: string) => `"public"."local_check_src_${name}"`;
  const to = (name: string) => `"public"."local_check_tgt_${name}"`;
  const checkKey = (name: string) => JSON.stringify(['constraint', name]);
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    const tree = (name: typeof from) => `
      CREATE TABLE ${name('root')} (bucket int, id int, qty int) PARTITION BY RANGE(bucket);
      CREATE TABLE ${name('mid')} PARTITION OF ${name('root')} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE ${name('leaf')} PARTITION OF ${name('mid')} FOR VALUES IN (1);
      CREATE TABLE ${name('keep')} PARTITION OF ${name('mid')} DEFAULT;
      CREATE TABLE ${name('outside')} PARTITION OF ${name('root')} DEFAULT;
    `;
    await left.query(`${tree(from)}
      ALTER TABLE ${from('root')} ADD CONSTRAINT root_qty CHECK (qty >= 0);
      ALTER TABLE ${from('mid')} ADD CONSTRAINT mid_qty CHECK (qty > 0), ADD CONSTRAINT mid_extra CHECK (qty <> 17);
      ALTER TABLE ${from('leaf')} ADD CONSTRAINT leaf_cap CHECK (qty < 50), ADD CONSTRAINT leaf_extra CHECK (qty <> 13);
      COMMENT ON CONSTRAINT mid_qty ON ${from('mid')} IS '中间分区已验证';
      COMMENT ON CONSTRAINT leaf_cap ON ${from('leaf')} IS '叶分区上限';
    `);
    await right.query(`${tree(to)}
      INSERT INTO ${to('root')} VALUES (1,1,0), (1,2,2), (20,1,0);
      ALTER TABLE ${to('root')} ADD CONSTRAINT root_qty CHECK (qty >= -10);
      ALTER TABLE ${to('mid')} ADD CONSTRAINT mid_qty CHECK (qty > 0) NOT VALID;
      ALTER TABLE ${to('leaf')} ADD CONSTRAINT leaf_cap CHECK (qty < 100), ADD CONSTRAINT leaf_legacy CHECK (id > 0);
      ALTER TABLE ${to('keep')} ADD CONSTRAINT keep_qty CHECK (qty < 1000);
    `);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const entry of profiles) saved.push((await window.dbark.invoke('connections.save', entry)).id);
      return saved;
    }, [profile('分区约束来源', database, port), profile('分区约束目标', target, targetPort)]);
    const source = { connectionId: ids[0], database }, destination = { connectionId: ids[1], database: target };
    const pairs = ['leaf', 'mid', 'root'].map(name => ({ source: from(name), target: to(name) }));
    const pairInput = (index: number) => ({ source: { ...source, table: pairs[index].source },
      target: { ...destination, table: pairs[index].target }, taskId: randomUUID() });
    const read = (index: number) => page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), pairInput(index));
    const snapshot = async (name: string) => (await right.query(`
      SELECT conrelid::regclass::text AS relation, oid::text, convalidated AS validated, conislocal AS local,
        coninhcount AS inherited, obj_description(oid,'pg_constraint') AS note
      FROM pg_constraint WHERE conname=$1 AND contype='c' AND
        conrelid IN (SELECT relid FROM pg_partition_tree($2::regclass)) ORDER BY relation`, [name, to('root')])).rows;
    const midRun = async () => {
      const { stamp, differences } = await read(1);
      expect(differences.find(diff => diff.id === checkKey('mid_qty'))?.blocked).toBeUndefined();
      const input = { ...pairInput(1), comparison: stamp, selected: [checkKey('mid_qty')] };
      const plan = await page.evaluate(request => window.dbark.invoke('postgres.structureCompare.preview', request), input);
      expect(plan.statements).toEqual([
        `ALTER TABLE ${to('mid')} VALIDATE CONSTRAINT "mid_qty"`,
        `COMMENT ON CONSTRAINT "mid_qty" ON ${to('mid')} IS E'中间分区已验证'`,
      ]);
      return page.evaluate(request => window.dbark.invoke('postgres.structureCompare.apply', request),
        { ...input, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    };
    const original = await snapshot('mid_qty');
    expect(original).toHaveLength(3);
    expect(await midRun()).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('mid_qty') });
    expect(await snapshot('mid_qty')).toEqual(original);
    await right.query(`UPDATE ${to('leaf')} SET qty=1 WHERE qty=0`);
    const verified = await midRun();
    expect(verified, verified.message).toMatchObject({ outcome: 'committed', affected: 1 });
    expect(await snapshot('mid_qty')).toEqual(original.map(rule => ({ ...rule, validated: true, note: rule.local ? '中间分区已验证' : null })));
    const sibling = await snapshot('keep_qty');

    await right.query(`ALTER TABLE ${to('leaf')} ADD CONSTRAINT mid_extra CHECK (qty <> 17)`);
    expect((await read(1)).differences.find(diff => diff.id === checkKey('mid_extra'))?.blocked).toContain('同名');
    await right.query(`ALTER TABLE ${to('leaf')} DROP CONSTRAINT mid_extra`);
    expect((await read(0)).differences.find(diff => diff.id === checkKey('root_qty'))?.blocked).toContain('继承');
    const selected = [['leaf_cap', 'leaf_extra', 'leaf_legacy'], ['mid_extra'], ['root_qty']];
    const preview = async () => {
      const tables: PostgresStructureBatchPreviewInput['tables'] = [];
      for (const [index, pair] of pairs.entries()) {
        const report = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input),
          { ...pairInput(index), tablePairs: pairs });
        const entries = selected[index].map(checkKey);
        expect(report.differences.filter(diff => entries.includes(diff.id) && !diff.blocked)).toHaveLength(entries.length);
        tables.push({ ...pair, comparison: report.stamp, selected: entries });
      }
      const input = { source, target: destination, tables, tablePairs: pairs, taskId: randomUUID() };
      return { input, plan: await page.evaluate(request => window.dbark.invoke('postgres.structureCompare.batch.preview', request), input) };
    };
    const apply = ({ input, plan }: Awaited<ReturnType<typeof preview>>) => page.evaluate(request =>
      window.dbark.invoke('postgres.structureCompare.batch.apply', request),
      { ...input, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    const originalRoot = await snapshot('root_qty'), originalLeaf = await snapshot('leaf_cap');
    await right.query(`INSERT INTO ${to('leaf')} VALUES (1,1,75)`);
    expect(await apply(await preview())).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('leaf_cap') });
    expect(await snapshot('root_qty')).toEqual(originalRoot);
    expect(await snapshot('leaf_cap')).toEqual(originalLeaf);
    expect(await snapshot('mid_extra')).toEqual([]);
    await right.query(`DELETE FROM ${to('leaf')} WHERE qty=75`);
    const stale = await preview();
    await right.query(`COMMENT ON CONSTRAINT leaf_cap ON ${to('leaf')} IS '预览后更新'`);
    expect(await apply(stale)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    const applied = await apply(await preview());
    expect(applied, applied.message).toMatchObject({ outcome: 'committed', affected: 5 });
    expect(await snapshot('keep_qty')).toEqual(sibling);
    expect(await snapshot('leaf_legacy')).toEqual([]);
    expect(await snapshot('leaf_cap')).toEqual([expect.objectContaining({ relation: 'local_check_tgt_leaf', local: true, note: '叶分区上限' })]);
    expect((await snapshot('mid_extra')).map(rule => [rule.relation, rule.local, rule.inherited])).toEqual([
      ['local_check_tgt_keep', false, 1], ['local_check_tgt_leaf', false, 1], ['local_check_tgt_mid', true, 0],
    ]);
    expect((await right.query(`SELECT qty FROM ${to('root')} ORDER BY bucket,id`)).rows).toEqual([{ qty: 1 }, { qty: 2 }, { qty: 0 }]);
    await expect(right.query(`INSERT INTO ${to('root')} VALUES (1,1,51)`)).rejects.toMatchObject({ constraint: 'leaf_cap' });
    await expect(right.query(`INSERT INTO ${to('root')} VALUES (1,1,13)`)).rejects.toMatchObject({ constraint: 'leaf_extra' });
    await expect(right.query(`INSERT INTO ${to('root')} VALUES (1,2,17)`)).rejects.toMatchObject({ constraint: 'mid_extra' });
    await expect(right.query(`INSERT INTO ${to('root')} VALUES (20,2,-1)`)).rejects.toMatchObject({ constraint: 'root_qty' });
    expect((await right.query(`INSERT INTO ${to('root')} VALUES (1,2,60), (20,2,17)`)).rowCount).toBe(2);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('原位验证 PostgreSQL 普通表与分区表的 CHECK 和外键', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const names = (side: string) => ['flat', 'tree', 'lookup'].map(item => `"public"."verify_${side}_${item}"`);
  const [leftFlat, leftTree, leftLookup] = names('src'), [rightFlat, rightTree, rightLookup] = names('tgt');
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    const setup = async (client: Client, side: string, flat: string, tree: string, lookup: string, late: boolean) => {
      const state = late ? ' NOT VALID' : '';
      await client.query(`
        CREATE TABLE ${lookup}(id int PRIMARY KEY) PARTITION BY RANGE(id);
        CREATE TABLE verify_${side}_lookup_leaf PARTITION OF ${lookup} DEFAULT;
        INSERT INTO ${lookup} VALUES (7);
        CREATE TABLE ${flat}(qty int, item int);
        CREATE TABLE ${tree}(bucket int, qty int, item int) PARTITION BY RANGE(bucket);
        CREATE TABLE verify_${side}_branch PARTITION OF ${tree} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(bucket);
        CREATE TABLE verify_${side}_leaf PARTITION OF verify_${side}_branch DEFAULT;
        CREATE TABLE verify_${side}_default PARTITION OF ${tree} DEFAULT;
        INSERT INTO ${flat} VALUES (2,7);
        INSERT INTO ${tree} VALUES (1,3,${late ? 99 : 7}),(20,4,7);
        ALTER TABLE ${flat} ADD CONSTRAINT verify_flat_check CHECK (qty > 0)${state};
        ALTER TABLE ${tree} ADD CONSTRAINT verify_tree_check CHECK (qty > 0)${state};
        ALTER TABLE ${flat} ADD CONSTRAINT verify_flat_fk FOREIGN KEY (item) REFERENCES ${lookup}(id)${state};
        ALTER TABLE ${tree} ADD CONSTRAINT verify_tree_fk FOREIGN KEY (item) REFERENCES ${lookup}(id) DEFERRABLE${state};`);
    };
    await setup(left, 'src', leftFlat, leftTree, leftLookup, false);
    await setup(right, 'tgt', rightFlat, rightTree, rightLookup, true);
    await left.query(`COMMENT ON CONSTRAINT verify_tree_fk ON ${leftTree} IS '已核对历史数据'`);
    await right.query(`COMMENT ON CONSTRAINT verify_flat_check ON ${rightFlat} IS '等待核对'`);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile('验证约束来源', database, port), profile('验证约束目标', target, targetPort)]);
    await page.reload();
    const source = { connectionId: ids[0], database }, dest = { connectionId: ids[1], database: target };
    const tablePairs = [{ source: leftFlat, target: rightFlat }, { source: leftTree, target: rightTree }, { source: leftLookup, target: rightLookup }];
    const reports: PostgresStructureComparison[] = [];
    for (const pair of tablePairs.slice(0, 2)) reports.push(await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), {
      source: { ...source, table: pair.source }, target: { ...dest, table: pair.target }, tablePairs, taskId: randomUUID(),
    }));
    const tables = tablePairs.slice(0, 2).map((pair, index) => ({ ...pair, comparison: reports[index].stamp,
      selected: reports[index].differences.filter(item => item.category === 'constraint' && !item.blocked).map(item => item.id) }));
    expect(tables.map(table => table.selected.length)).toEqual([2, 2]);
    expect(reports.flatMap(report => report.differences.filter(item => item.category === 'constraint'))).toHaveLength(4);
    const batch = { source, target: dest, tables, tablePairs, taskId: randomUUID() } satisfies PostgresStructureBatchPreviewInput;
    const run = async () => {
      const plan = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.preview', input), { ...batch, taskId: randomUUID() });
      expect(plan.statements.filter(step => step.sql.includes('VALIDATE CONSTRAINT')).map(step => step.sql)).toEqual([
        `ALTER TABLE ONLY ${rightFlat} VALIDATE CONSTRAINT "verify_flat_check"`,
        `ALTER TABLE ${rightTree} VALIDATE CONSTRAINT "verify_tree_check"`,
        `ALTER TABLE ONLY ${rightFlat} VALIDATE CONSTRAINT "verify_flat_fk"`,
        `ALTER TABLE ${rightTree} VALIDATE CONSTRAINT "verify_tree_fk"`,
      ]);
      expect(plan.statements.some(step => /(?:ADD|DROP) CONSTRAINT/.test(step.sql))).toBe(false);
      return page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.apply', input),
        { ...batch, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    };
    const snapshot = async () => (await right.query(`
      WITH RECURSIVE family AS (
        SELECT c.* FROM pg_constraint c WHERE conrelid IN ($1::regclass,$2::regclass) AND conparentid=0 AND contype='f'
        UNION ALL
        SELECT c.* FROM family f JOIN pg_constraint c ON c.conparentid=f.oid
      ), members AS (
        SELECT * FROM family
        UNION ALL
        SELECT c.* FROM pg_constraint c WHERE contype='c' AND
          (conrelid=$1::regclass OR conrelid IN (SELECT relid FROM pg_partition_tree($2::regclass)))
      )
      SELECT oid::text,conrelid::text,conindid::text,conparentid::text,confrelid::text,conname,
        convalidated AS validated,contype='c' OR confrelid=$3::regclass AS checks_rows,
        obj_description(oid,'pg_constraint') AS note,
        (SELECT array_agg(t.oid::text ORDER BY t.oid) FROM pg_trigger t WHERE t.tgconstraint=members.oid) AS triggers
      FROM members ORDER BY oid`, [rightFlat, rightTree, rightLookup])).rows;
    const original = await snapshot();
    expect(original.filter(item => item.checks_rows)).toHaveLength(10);
    expect(original.filter(item => item.checks_rows).every(item => !item.validated)).toBe(true);
    expect(await run()).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('verify_tree_fk') });
    expect(await snapshot()).toEqual(original);
    await right.query(`UPDATE ${rightTree} SET item=7 WHERE bucket=1`);
    const applied = await run();
    expect(applied, applied.message).toMatchObject({ outcome: 'committed', affected: 4 });
    const actual = await snapshot();
    const identities = (rows: typeof actual) => rows.map(({ validated, note, ...identity }) => identity);
    expect(identities(actual)).toEqual(identities(original));
    expect(actual.every(item => item.validated)).toBe(true);
    expect(actual.filter(item => item.note).map(item => item.note)).toEqual(['已核对历史数据']);
    await expect(right.query(`INSERT INTO ${rightTree} VALUES (1,3,99)`)).rejects.toMatchObject({ code: '23503' });
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await left.end(); await right.end(); }
});

test('同步 PostgreSQL 分区表主键、唯一键与外键，核对按表配对和整批回滚', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const fromOwners = '"public"."分区账户来源"', toOwners = '"public"."分区账户目标"';
  const fromOrders = '"public"."分区订单来源"', toOrders = '"public"."分区订单目标"';
  const reference = 'public.p_rel_codes';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    const init = async (client: Client, owner: string, order: string, side: string) => client.query(`
      CREATE TABLE ${reference}(id int PRIMARY KEY);
      INSERT INTO ${reference} VALUES (7);
      CREATE TABLE ${owner}(region int NOT NULL, account int NOT NULL, previous int, code int) PARTITION BY RANGE(region);
      CREATE TABLE p_rel_${side}_owner_branch PARTITION OF ${owner} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(account);
      CREATE TABLE p_rel_${side}_owner_leaf PARTITION OF p_rel_${side}_owner_branch DEFAULT;
      CREATE TABLE p_rel_${side}_owner_default PARTITION OF ${owner} DEFAULT;
      CREATE TABLE ${order}(region int, sale int, owner int, audit int, legacy int) PARTITION BY RANGE(region);
      CREATE TABLE p_rel_${side}_order_branch PARTITION OF ${order} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(sale);
      CREATE TABLE p_rel_${side}_order_leaf PARTITION OF p_rel_${side}_order_branch DEFAULT;
      CREATE TABLE p_rel_${side}_order_default PARTITION OF ${order} DEFAULT;`);
    await init(left, fromOwners, fromOrders, 'src');
    await init(right, toOwners, toOrders, 'tgt');
    await left.query(`ALTER TABLE ${fromOwners} ADD CONSTRAINT p_rel_pk PRIMARY KEY(region,account);
      ALTER TABLE ${fromOwners} ADD CONSTRAINT p_rel_code_unique UNIQUE(region,account,code);
      ALTER TABLE ${fromOwners} ADD CONSTRAINT p_rel_self FOREIGN KEY(region,previous) REFERENCES ${fromOwners}(region,account) DEFERRABLE INITIALLY DEFERRED;
      ALTER TABLE ${fromOrders} ADD CONSTRAINT p_rel_owner FOREIGN KEY(region,owner) REFERENCES ${fromOwners}(region,account) ON UPDATE CASCADE;
      ALTER TABLE ${fromOrders} ADD CONSTRAINT p_rel_legacy FOREIGN KEY(legacy) REFERENCES ${reference}(id) NOT VALID;
      COMMENT ON CONSTRAINT p_rel_owner ON ${fromOrders} IS '来源配对外键';`);
    await right.query(`CREATE UNIQUE INDEX p_rel_local_unique ON p_rel_tgt_owner_leaf(region,account);
      ALTER TABLE ${toOrders} ADD CONSTRAINT p_rel_owner FOREIGN KEY(audit) REFERENCES ${reference}(id);
      ALTER TABLE ${toOrders} ADD CONSTRAINT p_rel_remove FOREIGN KEY(audit) REFERENCES ${reference}(id);
      INSERT INTO ${toOwners} VALUES (1,1,NULL,11),(20,1,NULL,2),(20,1,NULL,3);
      INSERT INTO ${toOrders} VALUES (1,1,99,7,99),(20,2,1,7,7);`);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile('关系约束来源', database, port), profile('关系约束目标', target, targetPort)]);
    await page.reload();
    const source = { connectionId: ids[0], database }, dest = { connectionId: ids[1], database: target };
    const pairs = [{ source: fromOwners, target: toOwners }, { source: fromOrders, target: toOrders }];
    const reports: PostgresStructureComparison[] = [];
    for (const pair of pairs) reports.push(await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), {
      source: { ...source, table: pair.source }, target: { ...dest, table: pair.target }, tablePairs: pairs, taskId: randomUUID(),
    }));
    expect(reports[1].differences.find(item => item.name === 'p_rel_owner')?.foreignBinding)
      .toEqual({ source: fromOwners, target: toOwners });
    const tables = pairs.map((pair, index) => ({ ...pair, comparison: reports[index].stamp,
      selected: reports[index].differences.filter(item => item.category === 'constraint' && !item.blocked).map(item => item.id) }));
    expect(tables.map(table => table.selected.length)).toEqual([3, 3]);
    const batch = { source, target: dest, tables, tablePairs: pairs, taskId: randomUUID() } satisfies PostgresStructureBatchPreviewInput;
    const run = async () => {
      const plan = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.preview', input), { ...batch, taskId: randomUUID() });
      const primary = plan.statements.findIndex(step => step.sql.includes('ADD CONSTRAINT "p_rel_pk"'));
      const foreign = plan.statements.findIndex(step => step.sql.includes('ADD CONSTRAINT "p_rel_owner"'));
      expect(primary).toBeGreaterThanOrEqual(0);
      expect(foreign).toBeGreaterThan(primary);
      expect(plan.statements[foreign].sql).toContain('REFERENCES ' + toOwners);
      return page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.apply', input),
        { ...batch, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    };
    const roots = async () => (await right.query(`SELECT conname AS name, oid::text, conrelid::text AS relation
      FROM pg_constraint WHERE conrelid IN ($1::regclass,$2::regclass) AND conparentid=0 AND contype IN ('p','u','f')
      ORDER BY conrelid,conname`, [toOwners, toOrders])).rows;
    const original = await roots();
    const localIndex = (await right.query("SELECT 'public.p_rel_local_unique'::regclass::oid::text AS oid")).rows[0].oid;
    expect(await run()).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('could not create unique index') });
    expect(await roots()).toEqual(original);
    await right.query(`DELETE FROM ${toOwners} WHERE region=20 AND code=3`);
    expect(await run()).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('p_rel_owner') });
    expect(await roots()).toEqual(original);
    await right.query(`UPDATE ${toOrders} SET owner=1 WHERE region=1`);
    expect(await run()).toMatchObject({ outcome: 'committed', affected: 6 });

    expect((await right.query(`SELECT c.oid::text, EXISTS(SELECT FROM pg_inherits WHERE inhrelid=c.oid) AS attached
      FROM pg_class c WHERE c.oid='public.p_rel_local_unique'::regclass`)).rows).toEqual([{ oid: localIndex, attached: false }]);
    const owners = await right.query(`SELECT conname, confrelid=$1::regclass AS self, condeferred AS deferred
      FROM pg_constraint WHERE conrelid=$1::regclass AND conparentid=0 AND conname='p_rel_self'`, [toOwners]);
    expect(owners.rows).toEqual([{ conname: 'p_rel_self', self: true, deferred: true }]);
    const legacy = await right.query(`SELECT c.conrelid=$1::regclass AS parent,c.convalidated AS validated
      FROM pg_constraint c WHERE c.contype='f' AND c.conname='p_rel_legacy' AND c.conrelid IN
        (SELECT relid FROM pg_partition_tree($1::regclass)) ORDER BY c.conrelid`, [toOrders]);
    expect(legacy.rows).toHaveLength(4);
    expect(legacy.rows.every(item => !item.validated)).toBe(true);
    expect((await right.query(`SELECT legacy FROM ${toOrders} WHERE region=1`)).rows).toEqual([{ legacy: 99 }]);
    await expect(right.query(`INSERT INTO ${toOrders} VALUES (1,3,1,7,99)`)).rejects.toMatchObject({ code: '23503' });
    await right.query(`UPDATE ${toOwners} SET account=4 WHERE region=1 AND account=1`);
    expect((await right.query(`SELECT owner FROM ${toOrders} WHERE region=1`)).rows).toEqual([{ owner: 4 }]);
    expect((await roots()).map(item => item.name).sort()).toEqual(['p_rel_code_unique','p_rel_legacy','p_rel_owner','p_rel_pk','p_rel_self']);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await left.end(); await right.end(); }
});

test('同步 PostgreSQL 子分区独立索引并保留等价本地索引', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const from = (name: string) => `"public"."local_index_src_${name}"`;
  const to = (name: string) => `"public"."local_index_tgt_${name}"`;
  const indexKey = (name: string) => JSON.stringify(['index', name]);
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    const tree = (name: typeof from) => `
      CREATE TABLE ${name('root')} (bucket int, id int, tag text, qty int) PARTITION BY RANGE(bucket);
      CREATE TABLE ${name('mid')} PARTITION OF ${name('root')} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE ${name('leaf')} PARTITION OF ${name('mid')} FOR VALUES IN (1);
      CREATE TABLE ${name('keep')} PARTITION OF ${name('mid')} DEFAULT;
      CREATE TABLE ${name('outside')} PARTITION OF ${name('root')} DEFAULT;
      CREATE INDEX leaf_note ON ${name('leaf')} (qty) INCLUDE (tag);
    `;
    await left.query(`${tree(from)}
      CREATE TABLE ${from('new')} PARTITION OF ${from('mid')} FOR VALUES IN (3);
      INSERT INTO ${from('root')} VALUES (1,3,'新分区',8);
      CREATE INDEX root_lookup ON ${from('root')} (tag);
      CREATE INDEX mid_qty ON ${from('mid')} (qty DESC) WHERE qty > 0;
      CREATE UNIQUE INDEX leaf_code ON ${from('leaf')} (tag) WHERE tag IS NOT NULL;
      COMMENT ON INDEX leaf_note IS '保留索引身份';
      COMMENT ON INDEX mid_qty IS '中间分区索引';
    `);
    await right.query(`${tree(to)}
      CREATE INDEX root_lookup ON ${to('root')} (id);
      CREATE INDEX mid_qty ON ${to('mid')} (qty) WHERE qty > -5;
      CREATE INDEX preserve_equivalent ON ${to('leaf')} (qty DESC) WHERE qty > 0;
      CREATE INDEX leaf_old ON ${to('leaf')} (id) WHERE tag IS NOT NULL;
      INSERT INTO ${to('root')} VALUES (1,1,'重号',1),(1,1,'重号',2),(1,2,'旁路',3),(11,1,'外部',4);
    `);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const entry of profiles) saved.push((await window.dbark.invoke('connections.save', entry)).id);
      return saved;
    }, [profile('分区索引来源', database, port), profile('分区索引目标', target, targetPort)]);
    const source = { connectionId: ids[0], database }, destination = { connectionId: ids[1], database: target };
    const pairs = ['leaf', 'mid', 'root'].map(name => ({ source: from(name), target: to(name) }));
    const pairInput = (index: number) => ({ source: { ...source, table: pairs[index].source },
      target: { ...destination, table: pairs[index].target }, taskId: randomUUID() });
    const snapshot = async () => (await right.query(`
      SELECT i.oid::text, i.relname AS name, x.indrelid::regclass::text AS relation,
        p.relname AS parent, pg_get_indexdef(i.oid) AS definition, obj_description(i.oid,'pg_class') AS note
      FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid LEFT JOIN pg_inherits h ON h.inhrelid=i.oid
      LEFT JOIN pg_class p ON p.oid=h.inhparent
      WHERE x.indrelid IN (SELECT relid FROM pg_partition_tree($1::regclass)) ORDER BY relation,name`, [to('root')])).rows;
    const baseline = await snapshot();
    const leafReport = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), pairInput(0));
    const attached = baseline.find(index => index.relation === 'local_index_tgt_leaf' && index.parent);
    expect(leafReport.differences.find(diff => diff.id === indexKey(attached.name))?.blocked).toContain('父索引');
    const single = { ...pairInput(0), comparison: leafReport.stamp, selected: [indexKey('leaf_note')] };
    const notePlan = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.preview', input), single);
    expect(notePlan.statements).toEqual([`COMMENT ON INDEX "public"."leaf_note" IS E'保留索引身份'`]);
    const noteResult = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.apply', input),
      { ...single, taskId: randomUUID(), token: notePlan.token, confirmation: notePlan.confirmation });
    expect(noteResult, noteResult.message).toMatchObject({ outcome: 'committed', affected: 1 });
    const original = await snapshot();
    expect(original.find(index => index.name === 'leaf_note')).toEqual({ ...baseline.find(index => index.name === 'leaf_note'), note: '保留索引身份' });

    const selected = [['leaf_code', 'leaf_old'], ['mid_qty'], ['root_lookup']];
    const preview = async () => {
      const tables: PostgresStructureBatchPreviewInput['tables'] = [];
      for (const [index, pair] of pairs.entries()) {
        const report = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input),
          { ...pairInput(index), tablePairs: pairs });
        const entries = selected[index].map(indexKey);
        expect(report.differences.filter(diff => entries.includes(diff.id) && !diff.blocked)).toHaveLength(entries.length);
        const addition = index === 2 && report.differences.find(diff => diff.name === from('new') && diff.copyPartition);
        if (index === 2) expect(addition).toBeTruthy();
        tables.push({ ...pair, comparison: report.stamp, selected: addition ? [...entries, addition.id] : entries,
          ...(addition ? { copyPartitions: [addition.id] } : {}) });
      }
      const input = { source, target: destination, tables, tablePairs: pairs, taskId: randomUUID() };
      return { input, plan: await page.evaluate(request => window.dbark.invoke('postgres.structureCompare.batch.preview', request), input) };
    };
    const apply = ({ input, plan }: Awaited<ReturnType<typeof preview>>) => page.evaluate(request =>
      window.dbark.invoke('postgres.structureCompare.batch.apply', request),
      { ...input, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    const rejected = await apply(await preview());
    expect(rejected).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('leaf_code') });
    expect(await snapshot()).toEqual(original);
    await right.query(`UPDATE ${to('leaf')} SET tag='唯一' WHERE qty=2`);
    const stale = await preview();
    await right.query(`COMMENT ON INDEX preserve_equivalent IS '保持独立'`);
    expect(await apply(stale)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    const ready = await preview();
    const sql = ready.plan.statements.map(step => step.sql);
    expect(sql).toContain(`CREATE INDEX "mid_qty" ON ONLY ${to('mid')} USING btree (qty DESC) WHERE (qty > 0)`);
    expect(sql.filter(statement => statement.includes('ATTACH PARTITION'))).toHaveLength(6);
    expect(ready.plan.partitionCopies).toEqual([{ source: from('new'), target: expect.stringMatching(/^"public"\."tabrelio_part_/), rows: 1 }]);
    const applied = await apply(ready);
    expect(applied, applied.message).toMatchObject({ outcome: 'committed', affected: 5, message: expect.stringContaining('已复制并核对 1 行') });

    const actual = await snapshot();
    const root = actual.find(index => index.name === 'root_lookup');
    const mid = actual.find(index => index.name === 'mid_qty');
    const rootMid = actual.find(index => index.parent === root.name && index.relation === 'local_index_tgt_mid');
    expect(root.definition).toContain('USING btree (tag)');
    expect(mid).toMatchObject({ parent: null, note: '中间分区索引' });
    expect(rootMid).toBeDefined();
    const [copied] = (await right.query(`SELECT tableoid::regclass::text AS relation FROM ${to('root')} WHERE qty=8`)).rows;
    const descendants = ['local_index_tgt_keep', 'local_index_tgt_leaf', copied.relation];
    expect(copied.relation).toMatch(/^tabrelio_part_/);
    expect(actual.filter(index => index.parent === rootMid.name).map(index => index.relation)).toEqual(descendants);
    expect(actual.filter(index => index.parent === mid.name).map(index => index.relation)).toEqual(descendants);
    expect(actual.find(index => index.name === 'preserve_equivalent')).toEqual({ ...original.find(index => index.name === 'preserve_equivalent'), note: '保持独立' });
    expect(actual.find(index => index.name === 'leaf_old')).toBeUndefined();
    expect((await right.query(`SELECT tag,qty FROM ${to('root')} ORDER BY qty`)).rows)
      .toEqual([{ tag: '重号', qty: 1 }, { tag: '唯一', qty: 2 }, { tag: '旁路', qty: 3 }, { tag: '外部', qty: 4 }, { tag: '新分区', qty: 8 }]);
    await expect(right.query(`INSERT INTO ${to('root')} VALUES (1,1,'重号',5)`)).rejects.toMatchObject({ constraint: 'leaf_code' });
    expect((await right.query(`INSERT INTO ${to('root')} VALUES (1,2,'重号',5)`)).rowCount).toBe(1);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('同步 PostgreSQL 分区父表索引，显式挂接并保留同定义的本地索引', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const origin = '"public"."分区索引源"', destination = '"public"."分区索引目标"';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  const definition = '(bucket int, id int, note text COLLATE "C") PARTITION BY RANGE(bucket)';
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${origin} ${definition};
      CREATE TABLE pi_src_branch PARTITION OF ${origin} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE pi_src_leaf PARTITION OF pi_src_branch DEFAULT;
      CREATE TABLE pi_src_default PARTITION OF ${origin} DEFAULT;
      CREATE TABLE pi_src_future PARTITION OF ${origin} FOR VALUES FROM (30) TO (40);
      CREATE INDEX pi_lookup ON ${origin} (lower(note)) WHERE note IS NOT NULL;
      CREATE INDEX pi_replace ON ${origin} (id) INCLUDE (note);
      CREATE INDEX pi_comment ON ${origin} (bucket);
      COMMENT ON INDEX pi_comment IS '父索引新备注';
      CREATE UNIQUE INDEX pi_unique ON ${origin} (bucket,id);`);
    await right.query(`CREATE TABLE ${destination} ${definition};
      CREATE TABLE pi_tgt_branch PARTITION OF ${destination} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE pi_tgt_leaf PARTITION OF pi_tgt_branch DEFAULT;
      CREATE TABLE pi_tgt_default PARTITION OF ${destination} DEFAULT;
      CREATE INDEX pi_local ON pi_tgt_leaf (lower(note)) WHERE note IS NOT NULL;
      COMMENT ON INDEX pi_local IS '保留独立索引';
      CREATE INDEX pi_replace ON ${destination} (note);
      CREATE INDEX pi_comment ON ${destination} (bucket);
      CREATE INDEX pi_remove ON ${destination} (id DESC);
      INSERT INTO ${destination} VALUES (1,1,'原行'),(1,1,'重号'),(20,2,'原默认区');`);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile('索引比较来源', database, port), profile('索引比较目标', target, targetPort)]);
    await page.reload();
    const pair = { source: { connectionId: ids[0], database, table: origin }, target: { connectionId: ids[1], database: target, table: destination } };
    const compare = () => page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), { ...pair, taskId: randomUUID() });
    const preview = (input: PostgresStructureSyncPreviewInput) =>
      page.evaluate(data => window.dbark.invoke('postgres.structureCompare.preview', data), input);
    const apply = (input: PostgresStructureSyncPreviewInput, plan: PostgresStructureSyncPreview) =>
      page.evaluate(data => window.dbark.invoke('postgres.structureCompare.apply', data),
        { ...input, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    const family = async (name: string) => (await right.query(`SELECT t.relid::oid::text AS oid,t.parentrelid::oid::text AS parent,
      format('%I.%I',n.nspname,c.relname) AS name,x.indisvalid AS valid
      FROM pg_partition_tree($1::regclass) t JOIN pg_index x ON x.indexrelid=t.relid
      JOIN pg_class c ON c.oid=t.relid JOIN pg_namespace n ON n.oid=c.relnamespace ORDER BY t.level,t.relid`, [name])).rows;
    const local = async () => (await right.query(`SELECT c.oid::text, obj_description(c.oid,'pg_class') AS note,
      EXISTS(SELECT FROM pg_inherits WHERE inhrelid=c.oid) AS attached FROM pg_class c WHERE c.oid='public.pi_local'::regclass`)).rows[0];
    const initialLocal = await local();
    const report = await compare();
    const selected = report.differences.filter(diff => (diff.category === 'index' || diff.category === 'partition') && !diff.blocked).map(diff => diff.id);
    expect(selected).toHaveLength(6);
    const request = { ...pair, comparison: report.stamp, selected, taskId: randomUUID() };
    const stale = await preview(request);
    expect(stale.statements.some(sql => sql.startsWith(`CREATE INDEX "pi_lookup" ON ONLY ${destination}`))).toBe(true);
    expect(stale.statements.filter(sql => sql.startsWith('ALTER INDEX') && sql.includes(' ATTACH PARTITION '))).toHaveLength(9);
    const commentFamily = await family('public.pi_comment');
    await right.query(`ALTER INDEX ${commentFamily[1].name} RENAME TO pi_tgt_comment_renamed`);
    expect(await apply(request, stale)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('结构已变化') });
    const current = { ...request, comparison: (await compare()).stamp, taskId: randomUUID() };
    const existingComments = await family('public.pi_comment'), oldReplace = await family('public.pi_replace'), oldRemove = await family('public.pi_remove');
    expect(await apply(current, await preview(current))).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('could not create unique index') });
    expect(await family('public.pi_comment')).toEqual(existingComments);
    expect(await family('public.pi_replace')).toEqual(oldReplace);
    expect(await family('public.pi_remove')).toEqual(oldRemove);
    expect(await local()).toEqual(initialLocal);
    expect((await right.query("SELECT to_regclass('public.pi_lookup') AS lookup, to_regclass('public.pi_unique') AS unique")).rows)
      .toEqual([{ lookup: null, unique: null }]);

    await right.query(`DELETE FROM ${destination} WHERE note='重号'`);
    expect(await apply(current, await preview({ ...current, taskId: randomUUID() }))).toMatchObject({ outcome: 'committed', affected: 6 });
    expect(await local()).toEqual(initialLocal);
    expect((await family('public.pi_comment')).map(item => item.oid)).toEqual(expect.arrayContaining(existingComments.map(item => item.oid)));
    for (const name of ['pi_lookup', 'pi_unique', 'pi_replace', 'pi_comment']) {
      const members = await family('public.' + name);
      expect(members).toHaveLength(5);
      expect(members.every(member => member.valid)).toBe(true);
    }
    expect((await right.query(`SELECT to_regclass('public.pi_remove') AS removed,
      pg_get_indexdef('public.pi_replace'::regclass) AS replaced,
      obj_description('public.pi_comment'::regclass,'pg_class') AS note`)).rows[0])
      .toMatchObject({ removed: null, replaced: expect.stringContaining('INCLUDE (note)'), note: '父索引新备注' });
    await expect(right.query(`INSERT INTO ${destination} VALUES (1,1,'再次重号')`)).rejects.toMatchObject({ code: '23505' });
    expect((await right.query(`INSERT INTO ${destination} VALUES (35,6,'新分区') RETURNING tableoid::regclass::text AS leaf`)).rows[0].leaf)
      .toMatch(/^tabrelio_part_/);
    expect((await compare()).differences.filter(diff => diff.category === 'index' || diff.category === 'partition')).toEqual([]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await left.end(); await right.end(); }
});

test('无损同步 PostgreSQL 分区字段类型，核对全部叶片和直接写入默认值', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const origin = '"public"."分区类型来源"', destination = '"public"."分区类型目标"';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${origin} (bucket smallint, segment integer, amount numeric(6,1) DEFAULT 8,
      label varchar(5) COLLATE "C" DEFAULT '新入口') PARTITION BY RANGE(bucket);
      CREATE TABLE pc_src_part PARTITION OF ${origin} DEFAULT;`);
    await right.query(`CREATE TABLE ${destination} (bucket integer, segment bigint, amount numeric(8,2) DEFAULT 12.30,
      label text COLLATE "C" DEFAULT '根 ') PARTITION BY RANGE(bucket);
      CREATE TABLE pc_tgt_branch PARTITION OF ${destination} FOR VALUES FROM (0) TO (10) PARTITION BY LIST ((segment % 2));
      ALTER TABLE ONLY pc_tgt_branch ALTER COLUMN label SET DEFAULT '支 ';
      CREATE TABLE pc_tgt_even PARTITION OF pc_tgt_branch FOR VALUES IN (0);
      ALTER TABLE ONLY pc_tgt_even ALTER COLUMN label DROP DEFAULT;
      CREATE TABLE pc_tgt_odd PARTITION OF pc_tgt_branch DEFAULT;
      CREATE TABLE pc_tgt_outside PARTITION OF ${destination} DEFAULT;
      ALTER TABLE ONLY pc_tgt_outside ALTER COLUMN amount SET DEFAULT 3.14;
      CREATE INDEX pc_tgt_leaf_label ON pc_tgt_odd(label);
      COMMENT ON INDEX pc_tgt_leaf_label IS '子分区原索引';
      INSERT INTO ${destination} VALUES (1,2,9.10,'超长内容ABC'),(1,3,4.20,'甲  '),(20,0,5.00,'外层');`);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile('类型来源', database, port), profile('类型目标', target, targetPort)]);
    await page.reload();
    const pair = { source: { connectionId: ids[0], database, table: origin }, target: { connectionId: ids[1], database: target, table: destination } };
    const compare = () => page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), { ...pair, taskId: randomUUID() });
    const fields = ['label', 'amount'].map(name => JSON.stringify(['column', name]));
    const selected = [...fields, JSON.stringify(['default', 'label'])];
    const draft = (comparison: string) => ({ ...pair, comparison, selected, taskId: randomUUID() });
    const preview = (input: PostgresStructureSyncPreviewInput) =>
      page.evaluate(data => window.dbark.invoke('postgres.structureCompare.preview', data), input);
    const apply = (input: PostgresStructureSyncPreviewInput, plan: PostgresStructureSyncPreview) =>
      page.evaluate(data => window.dbark.invoke('postgres.structureCompare.apply', data),
        { ...input, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    const definitions = async () => (await right.query(`SELECT attname, pg_catalog.format_type(atttypid,atttypmod) AS type, count(*)::int AS n
      FROM pg_attribute WHERE attrelid IN (SELECT relid FROM pg_partition_tree($1::regclass)) AND attname IN ('label','amount')
      GROUP BY attname, type ORDER BY attname`, [destination])).rows;
    const initial = await compare();
    for (const name of ['bucket', 'segment']) expect(initial.differences.find(diff => diff.category === 'column' && diff.name === name)?.blocked)
      .toContain('参与目标分区键或子分区键');
    expect(initial.differences.filter(diff => fields.includes(diff.id)).every(diff => !diff.blocked)).toBe(true);
    const original = await definitions();
    await expect(preview(draft(initial.stamp))).rejects.toThrow('目标存量文本超出新长度：label');
    await right.query(`UPDATE ${destination} SET label='热  ' WHERE bucket=1 AND segment=2`);
    await expect(preview(draft(initial.stamp))).rejects.toThrow('目标分区默认值无法无损转换："public"."pc_tgt_outside"."amount"');
    expect(await definitions()).toEqual(original);
    await right.query('ALTER TABLE ONLY public.pc_tgt_outside ALTER COLUMN amount SET DEFAULT 3.10');
    const current = await compare();
    const request = draft(current.stamp);
    const plan = await preview(request);
    expect(plan.checkedColumns.sort()).toEqual(['amount', 'label']);
    expect(plan.statements.some(sql => sql.startsWith(`ALTER TABLE ${destination} ALTER COLUMN "amount" TYPE`))).toBe(true);
    expect(plan.statements.some(sql => sql.startsWith('ALTER TABLE "public"."pc_tgt_outside" ALTER COLUMN "amount" SET DEFAULT'))).toBe(true);
    await right.query(`UPDATE ${destination} SET amount=4.25 WHERE bucket=1 AND segment=3`);
    expect(await apply(request, plan)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('目标存量数值超出新范围或需要舍入：amount') });
    expect(await definitions()).toEqual(original);
    await right.query(`UPDATE ${destination} SET amount=4.20 WHERE bucket=1 AND segment=3`);
    expect(await apply(request, await preview(draft(current.stamp)))).toMatchObject({ outcome: 'committed', affected: 3 });
    expect(await definitions()).toEqual([{ attname: 'amount', type: 'numeric(6,1)', n: 5 },
      { attname: 'label', type: 'character varying(5)', n: 5 }]);
    expect((await right.query(`SELECT bucket,segment::text,amount::text,label FROM ${destination} ORDER BY bucket,segment`)).rows).toEqual([
      { bucket: 1, segment: '2', amount: '9.1', label: '热  ' }, { bucket: 1, segment: '3', amount: '4.2', label: '甲  ' },
      { bucket: 20, segment: '0', amount: '5.0', label: '外层' },
    ]);
    for (const [table, bucket, segment, label, amount] of [
      [destination, 1, 4, '新入口', '12.3'], ['public.pc_tgt_even', 1, 6, null, '12.3'],
      ['public.pc_tgt_odd', 1, 5, '支 ', '12.3'], ['public.pc_tgt_outside', 20, 1, '根 ', '3.1'],
    ]) {
      expect((await right.query(`INSERT INTO ${table}(bucket,segment) VALUES ($1,$2) RETURNING label,amount::text`, [bucket, segment])).rows)
        .toEqual([{ label, amount }]);
    }
    expect((await right.query("SELECT obj_description('public.pc_tgt_leaf_label'::regclass,'pg_class') AS note")).rows)
      .toEqual([{ note: '子分区原索引' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await left.end(); await right.end(); }
});

test('同步 PostgreSQL 分区父表字段、默认值与约束，核对各级现有分区', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const origin = '"public"."字段分区源"', destination = '"public"."字段分区目标"', marker = '"public"."字段分区标记"';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${origin} (bucket int, id int, state text COLLATE "C" DEFAULT '父级新',
      note text COLLATE "C" NOT NULL, relax int, score int, quota int DEFAULT 7 NOT NULL,
      doubled int GENERATED ALWAYS AS (score * 2) STORED, CONSTRAINT p_attr_score CHECK (score>=0)) PARTITION BY RANGE(bucket);
      CREATE TABLE p_attr_src_leaf PARTITION OF ${origin} DEFAULT;
      COMMENT ON TABLE ${origin} IS '父表新注释';
      COMMENT ON COLUMN ${origin}.state IS '状态新注释';
      CREATE TABLE ${marker}(id int);
      COMMENT ON TABLE ${marker} IS '同批确认';`);
    await right.query(`CREATE TABLE ${destination} (bucket int, id int, state text COLLATE "C" DEFAULT '父级旧',
      note text COLLATE "C", relax int NOT NULL, score int, legacy text,
      CONSTRAINT p_attr_score CHECK (score>=-10), CONSTRAINT p_attr_legacy CHECK (score<500)) PARTITION BY RANGE(bucket);
      CREATE TABLE p_attr_tgt_branch PARTITION OF ${destination} FOR VALUES FROM (0) TO (10) PARTITION BY RANGE(id);
      CREATE TABLE p_attr_tgt_leaf PARTITION OF p_attr_tgt_branch DEFAULT;
      CREATE TABLE p_attr_tgt_default PARTITION OF ${destination} DEFAULT;
      ALTER TABLE ONLY p_attr_tgt_leaf ALTER COLUMN state SET DEFAULT '叶子默认';
      COMMENT ON COLUMN p_attr_tgt_leaf.state IS '叶子注释';
      CREATE TABLE ${marker}(id int);
      INSERT INTO ${destination}(bucket,id,note,relax,score) VALUES (1,1,NULL,1,2),(20,2,'已有',2,-1);`);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile('字段比较来源', database, port), profile('字段比较目标', target, targetPort)]);
    await page.reload();
    const source = { connectionId: ids[0], database }, dest = { connectionId: ids[1], database: target };
    const pair = { source: { ...source, table: origin }, target: { ...dest, table: destination } };
    const compare = () => page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input),
      { ...pair, taskId: randomUUID() });
    const initial = await compare();
    expect(initial.differences.find(diff => diff.name === 'legacy')?.blocked).toContain('删除');
    const selected = initial.differences.filter(diff => !diff.blocked && diff.category !== 'partition').map(diff => diff.id);
    expect(selected).toHaveLength(9);
    const request = { ...pair, comparison: initial.stamp, selected, taskId: randomUUID() };
    const preview = (input: PostgresStructureSyncPreviewInput) =>
      page.evaluate(data => window.dbark.invoke('postgres.structureCompare.preview', data), input);
    const apply = (input: PostgresStructureSyncPreviewInput, plan: PostgresStructureSyncPreview) =>
      page.evaluate(data => window.dbark.invoke('postgres.structureCompare.apply', data),
        { ...input, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    const empty = async () => {
      const columns = await right.query(`SELECT count(*)::int AS fields FROM pg_attribute
        WHERE attrelid IN (SELECT relid FROM pg_partition_tree($1::regclass)) AND attname IN ('quota','doubled')`, [destination]);
      expect(columns.rows).toEqual([{ fields: 0 }]);
      expect((await right.query(`SELECT state FROM ${destination} ORDER BY id`)).rows).toEqual([{ state: '父级旧' }, { state: '父级旧' }]);
    };
    const plan = await preview(request);
    expect(plan.statements).toContain(`ALTER TABLE ONLY ${destination} ALTER COLUMN "state" SET DEFAULT ('父级新'::text)`);
    expect(plan.statements.some(sql => sql.startsWith(`ALTER TABLE ${destination} ADD COLUMN "quota"`))).toBe(true);
    expect(await apply(request, plan)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('contains null values') });
    await empty();
    await right.query(`UPDATE ${destination} SET note='补全' WHERE note IS NULL`);
    expect(await apply(request, await preview({ ...request, taskId: randomUUID() })))
      .toMatchObject({ outcome: 'notSent', message: expect.stringContaining('p_attr_score') });
    await empty();
    await right.query(`UPDATE ${destination} SET score=3 WHERE score<0`);
    const mark = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), {
      source: { ...source, table: marker }, target: { ...dest, table: marker }, taskId: randomUUID(),
    });
    const batch = { source, target: dest, tables: [
      { source: origin, target: destination, comparison: initial.stamp, selected },
      { source: marker, target: marker, comparison: mark.stamp, selected: [JSON.stringify(['table-comment', ''])] },
    ], taskId: randomUUID() } satisfies PostgresStructureBatchPreviewInput;
    const grouped = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.preview', input), batch);
    expect(await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.apply', input),
      { ...batch, taskId: randomUUID(), token: grouped.token, confirmation: grouped.confirmation })).toMatchObject({ outcome: 'committed', affected: 10 });
    expect((await right.query(`SELECT id,state,quota,doubled FROM ${destination} ORDER BY id`)).rows).toEqual([
      { id: 1, state: '父级旧', quota: 7, doubled: 4 }, { id: 2, state: '父级旧', quota: 7, doubled: 6 },
    ]);
    expect((await right.query(`INSERT INTO ${destination}(bucket,id,note,score) VALUES (1,3,'父级写入',2) RETURNING state,relax,doubled`)).rows)
      .toEqual([{ state: '父级新', relax: null, doubled: 4 }]);
    expect((await right.query(`INSERT INTO public.p_attr_tgt_leaf(bucket,id,note,score) VALUES (1,4,'叶级写入',2) RETURNING state,quota`)).rows)
      .toEqual([{ state: '叶子默认', quota: 7 }]);
    expect((await right.query(`INSERT INTO public.p_attr_tgt_default(bucket,id,note,score) VALUES (20,5,'默认分区写入',2) RETURNING state`)).rows)
      .toEqual([{ state: '父级旧' }]);
    const contents = await right.query(`SELECT count(*) FILTER (WHERE conname='p_attr_score' AND convalidated)::int AS current,
      count(*) FILTER (WHERE conname='p_attr_legacy')::int AS legacy FROM pg_constraint
      WHERE conrelid IN (SELECT relid FROM pg_partition_tree($1::regclass))`, [destination]);
    expect(contents.rows).toEqual([{ current: 4, legacy: 0 }]);
    expect((await right.query(`SELECT col_description('public.p_attr_tgt_leaf'::regclass,3) AS leaf,
      col_description($1::regclass,3) AS root, obj_description($1::regclass,'pg_class') AS table`, [destination])).rows)
      .toEqual([{ leaf: '叶子注释', root: '状态新注释', table: '父表新注释' }]);
    expect((await right.query("SELECT obj_description($1::regclass,'pg_class') AS note", [marker])).rows)
      .toEqual([{ note: '同批确认' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await left.end(); await right.end(); }
});

test('同步已有 PostgreSQL 分区树，按边界补建缺失分区并回滚冲突', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const origin = '"public"."分区对比源"', destination = '"public"."分区对比目标"', marker = '"public"."分区同步标记"';
  const sourceView = '"public"."新子分区视图"', targetView = '"public"."目标分区视图"';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  const definition = '(bucket int, id int, note text COLLATE "C" DEFAULT \'根默认\', PRIMARY KEY(bucket,id)) PARTITION BY RANGE(bucket)';
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${origin} ${definition};
      CREATE TABLE p_sync_src_branch PARTITION OF ${origin} FOR VALUES FROM (0) TO (10) PARTITION BY RANGE(id);
      CREATE TABLE p_sync_src_old PARTITION OF p_sync_src_branch FOR VALUES FROM (0) TO (10);
      CREATE TABLE p_sync_src_new PARTITION OF p_sync_src_branch FOR VALUES FROM (10) TO (20);
      ALTER TABLE ONLY p_sync_src_new ALTER COLUMN note SET DEFAULT '叶默认';
      ALTER TABLE p_sync_src_new ADD CONSTRAINT p_sync_note CHECK (char_length(note)>1);
      CREATE INDEX p_sync_note_idx ON p_sync_src_new (note);
      COMMENT ON INDEX p_sync_note_idx IS '分区独立索引';
      CREATE TABLE p_sync_src_add_first PARTITION OF ${origin} FOR VALUES FROM (20) TO (30);
      CREATE TABLE p_sync_src_future PARTITION OF ${origin} FOR VALUES FROM (10) TO (20) PARTITION BY RANGE(id);
      CREATE TABLE p_sync_src_future_leaf PARTITION OF p_sync_src_future DEFAULT;
      CREATE TABLE p_sync_src_default PARTITION OF ${origin} DEFAULT;
      ALTER TABLE ${origin} ADD CONSTRAINT p_sync_self FOREIGN KEY(bucket,id) REFERENCES ${origin}(bucket,id);
      CREATE VIEW ${sourceView} AS SELECT bucket,id FROM p_sync_src_future_leaf;
      CREATE TABLE ${marker}(id int);
      COMMENT ON TABLE ${marker} IS '分区同步完成';
      INSERT INTO ${origin}(bucket,id) VALUES (1,12),(14,2);`);
    await right.query(`CREATE TABLE ${destination} ${definition};
      CREATE TABLE p_sync_tgt_branch PARTITION OF ${destination} FOR VALUES FROM (0) TO (10) PARTITION BY RANGE(id);
      CREATE TABLE p_sync_tgt_old PARTITION OF p_sync_tgt_branch FOR VALUES FROM (0) TO (10);
      CREATE TABLE p_sync_tgt_extra PARTITION OF ${destination} FOR VALUES FROM (30) TO (40);
      CREATE TABLE p_sync_tgt_default PARTITION OF ${destination} DEFAULT;
      ALTER TABLE ${destination} ADD CONSTRAINT p_sync_self FOREIGN KEY(bucket,id) REFERENCES ${destination}(bucket,id);
      CREATE TABLE ${marker}(id int);
      INSERT INTO ${destination}(bucket,id,note) VALUES (1,1,'原冷区'),(14,7,'冲突行'),(35,2,'原额外区');`);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile('分区比较来源', database, port), profile('分区比较目标', target, targetPort)]);
    await page.reload();
    const source = { connectionId: ids[0], database }, dest = { connectionId: ids[1], database: target };
    const pair = { source: { ...source, table: origin }, target: { ...dest, table: destination } };
    const compare = () => page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input),
      { ...pair, taskId: randomUUID() });
    const prepare = (input: PostgresStructureSyncPreviewInput) =>
      page.evaluate(request => window.dbark.invoke('postgres.structureCompare.preview', request), input);
    const apply = (input: PostgresStructureSyncPreviewInput, preview: PostgresStructureSyncPreview) =>
      page.evaluate(request => window.dbark.invoke('postgres.structureCompare.apply', request),
        { ...input, taskId: randomUUID(), token: preview.token, confirmation: preview.confirmation });
    const partitions = (report: Awaited<ReturnType<typeof compare>>) => report.differences.filter(diff => diff.category === 'partition');
    const tree = async () => (await right.query(`SELECT c.relname AS name, c.oid::text, t.level
      FROM pg_partition_tree($1::regclass) t JOIN pg_class c ON t.relid=c.oid ORDER BY name`, [destination])).rows;
    const existing = await tree();
    const firstReport = await compare();
    const first = partitions(firstReport);
    expect(first.filter(diff => !diff.blocked).map(diff => diff.name).sort()).toEqual([
      '"public"."p_sync_src_add_first"', '"public"."p_sync_src_future"', '"public"."p_sync_src_future_leaf"', '"public"."p_sync_src_new"',
    ]);
    expect(first.find(diff => diff.name === '"public"."p_sync_tgt_extra"')?.blocked).toContain('目标独有分区');
    const selected = first.filter(diff => !diff.blocked).map(diff => diff.id);
    const futureLeaf = first.find(diff => diff.name.endsWith('"p_sync_src_future_leaf"'))!;
    await expect(prepare({ ...pair, comparison: firstReport.stamp, selected: [futureLeaf.id], taskId: randomUUID() }))
      .rejects.toThrow('请一并选择待建的上级分区');
    const attempt = { ...pair, comparison: firstReport.stamp, selected, taskId: randomUUID() };
    const preview = await prepare(attempt);
    expect(preview.statements.find(sql => sql.startsWith('CREATE TABLE'))).toContain('FOR VALUES FROM (20) TO (30)');
    expect(preview.statements.some(sql => sql.includes('PARTITION OF "public"."p_sync_tgt_branch"'))).toBe(true);
    expect(preview.statements.some(sql => sql.includes('分区独立索引'))).toBe(true);
    expect(await apply(attempt, preview)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('default partition') });
    expect(await tree()).toEqual(existing);
    expect((await right.query(`SELECT note FROM ${destination} ORDER BY bucket`)).rows)
      .toEqual([{ note: '原冷区' }, { note: '冲突行' }, { note: '原额外区' }]);

    await right.query(`DELETE FROM ${destination} WHERE bucket=14`);
    const second = await compare();
    const request = { ...pair, comparison: second.stamp,
      selected: partitions(second).filter(diff => !diff.blocked).map(diff => diff.id), taskId: randomUUID() };
    const stale = await prepare(request);
    await right.query("COMMENT ON TABLE public.p_sync_tgt_old IS '并发修改'");
    expect(await apply(request, stale)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('结构已变化') });
    expect(await tree()).toEqual(existing);
    const current = await compare();
    const singleRequest = { ...pair, comparison: current.stamp, taskId: randomUUID(),
      selected: [partitions(current).find(diff => diff.name.endsWith('"p_sync_src_new"'))!.id] };
    expect(await apply(singleRequest, await prepare(singleRequest))).toMatchObject({ outcome: 'committed', affected: 1 });
    const afterSingle = await compare();
    const mark = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.read', input), {
      source: { ...source, table: marker }, target: { ...dest, table: marker }, taskId: randomUUID(),
    });
    const view = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.view.read', input), {
      source: { ...source, table: sourceView }, target: { ...dest, table: targetView }, create: true, taskId: randomUUID(),
    });
    const batch = { source, target: dest, tables: [
      { source: origin, target: destination, comparison: afterSingle.stamp, selected: partitions(afterSingle).filter(diff => !diff.blocked).map(diff => diff.id) },
      { source: marker, target: marker, comparison: mark.stamp, selected: [JSON.stringify(['table-comment', ''])] },
    ], views: [{ source: sourceView, target: targetView, comparison: view.stamp, create: true, selected: ['create'] }],
    taskId: randomUUID() } satisfies PostgresStructureBatchPreviewInput;
    const plan = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.preview', input), batch);
    expect(plan.views?.[0].mappedRelations).toContainEqual({ source: '"public"."p_sync_src_future_leaf"',
      target: expect.stringMatching(/^"public"\."tabrelio_part_/) });
    expect(await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.apply', input),
      { ...batch, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation })).toMatchObject({ outcome: 'committed', affected: 5 });
    expect(await tree()).toEqual(expect.arrayContaining(existing));
    expect(await tree()).toHaveLength(existing.length + 4);
    expect(partitions(await compare()).map(diff => diff.name)).toEqual(['"public"."p_sync_tgt_extra"']);
    const newLeaf = (await right.query(`SELECT format('%I.%I',n.nspname,c.relname) AS name
      FROM pg_partition_tree($1::regclass) t JOIN pg_class c ON c.oid=t.relid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE t.parentrelid='public.p_sync_tgt_branch'::regclass AND pg_get_expr(c.relpartbound,c.oid)='FOR VALUES FROM (10) TO (20)'`,
    [destination])).rows[0].name;
    expect((await right.query(`INSERT INTO ${newLeaf}(bucket,id) VALUES (2,12) RETURNING note`)).rows).toEqual([{ note: '叶默认' }]);
    await expect(right.query(`INSERT INTO ${destination}(bucket,id,note) VALUES (2,13,'短')`)).rejects.toMatchObject({ constraint: 'p_sync_note' });
    expect((await right.query(`SELECT obj_description(indexrelid,'pg_class') AS note FROM pg_index WHERE indrelid=$1::regclass`, [newLeaf])).rows)
      .toContainEqual({ note: '分区独立索引' });
    expect((await right.query(`INSERT INTO ${destination}(bucket,id) VALUES (14,5) RETURNING tableoid::regclass::text AS leaf`)).rows[0].leaf)
      .toMatch(/^tabrelio_part_/);
    expect((await right.query(`SELECT bucket,id FROM ${targetView}`)).rows).toEqual([{ bucket: 14, id: 5 }]);
    expect((await right.query('SELECT obj_description($1::regclass, \'pg_class\') AS note', [marker])).rows)
      .toEqual([{ note: '分区同步完成' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await left.end(); await right.end(); }
});

test('迁移声明式分区树，保留分区路由、约束、序列与视图绑定', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const origin = '"public"."迁移 分区"', dataCopy = '"分区 接收"."新 台账"', structureCopy = '"分区 结构"."空 台账"';
  const sourceView = '"public"."叶片视图"', targetView = '"分区 结构"."目标视图"';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${origin} (
        bucket integer, id bigint GENERATED ALWAYS AS IDENTITY (START WITH 10 INCREMENT BY 3),
        score integer DEFAULT 1, note text COLLATE "C",
        PRIMARY KEY(bucket,id), CONSTRAINT positive_score CHECK(score>=0)
      ) PARTITION BY RANGE(bucket);
      CREATE TABLE public.transfer_tree_cold PARTITION OF ${origin} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE public.transfer_tree_leaf PARTITION OF public.transfer_tree_cold DEFAULT;
      CREATE TABLE public.transfer_tree_hot PARTITION OF ${origin} FOR VALUES FROM (10) TO (20);
      CREATE TABLE public.transfer_tree_other PARTITION OF ${origin} DEFAULT;
      ALTER TABLE ONLY public.transfer_tree_cold ALTER COLUMN score SET DEFAULT 7;
      ALTER TABLE ONLY public.transfer_tree_leaf ALTER COLUMN score DROP DEFAULT;
      ALTER TABLE ONLY public.transfer_tree_hot ALTER COLUMN score SET DEFAULT 8;
      CREATE INDEX transfer_tree_note ON ${origin} (lower(note)) WHERE note IS NOT NULL;
      CREATE INDEX transfer_tree_hot_local ON public.transfer_tree_hot (lower(note)) WHERE note IS NOT NULL;
      CREATE UNIQUE INDEX transfer_tree_hot_unique ON public.transfer_tree_hot (lower(note)) INCLUDE (score) WHERE note IS NOT NULL;
      CREATE INDEX transfer_tree_cold_local ON public.transfer_tree_cold (score DESC NULLS LAST);
      CREATE INDEX transfer_tree_leaf_local ON public.transfer_tree_leaf (score DESC NULLS LAST);
      COMMENT ON INDEX public.transfer_tree_hot_local IS '热区独立索引';
      ALTER TABLE ${origin} ADD CONSTRAINT tree_self FOREIGN KEY (bucket,id) REFERENCES ${origin}(bucket,id);
      COMMENT ON TABLE public.transfer_tree_leaf IS '叶分区';
      COMMENT ON COLUMN public.transfer_tree_leaf.note IS '叶字段';
      CREATE VIEW ${sourceView} AS SELECT bucket,id,note FROM public.transfer_tree_leaf;
      INSERT INTO ${origin}(bucket,id,note) OVERRIDING SYSTEM VALUE VALUES (1,40,'冷区'),(12,43,'热区'),(25,22,'默认区');
      ALTER TABLE public.transfer_tree_cold ADD CONSTRAINT "冷区备注" CHECK (char_length(note) > 1);
      ALTER TABLE public.transfer_tree_hot ADD CONSTRAINT "热区旧值" CHECK (note <> '热区') NOT VALID;
      COMMENT ON CONSTRAINT "热区旧值" ON public.transfer_tree_hot IS '只检查新写入';`);
    await right.query('CREATE SCHEMA "分区 接收"; CREATE SCHEMA "分区 结构"');
    const [sourceId, targetId] = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const item of profiles) ids.push((await window.dbark.invoke('connections.save', item)).id);
      return ids;
    }, [profile('迁移树源', database, port), profile('迁移树目标', target, targetPort)]);
    await page.reload();
    const source = { connectionId: sourceId, database }, destination = { connectionId: targetId, database: target };
    const create = { source: { ...source, table: origin }, target: { ...destination, table: dataCopy },
      mode: 'create-data', taskId: randomUUID() } satisfies PostgresTableTransferInput;
    const prepare = (request: PostgresTableTransferInput) => page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.preview', input), request);
    const apply = (request: PostgresTableTransferInput, preview: PostgresTableTransferPreview) =>
      page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.apply', input),
        { ...request, taskId: randomUUID(), token: preview.token, confirmation: preview.confirmation });
    const previous = await prepare(create);
    expect(previous.rows).toBe(3);
    expect(previous.sql).toContain('PARTITION BY RANGE (bucket)');
    expect(previous.sql).toContain(' PARTITION BY LIST (id)');
    expect(previous.sql).toContain('ALTER COLUMN "score" DROP DEFAULT');
    expect(previous.sql).toContain('ALTER COLUMN "score" SET DEFAULT (7)');
    expect(previous.sql).toContain('ADD CONSTRAINT "热区旧值" CHECK');
    expect(previous.sql).toContain('NOT VALID');
    expect(previous.sql).toMatch(/CREATE UNIQUE INDEX "tabrelio_part_idx_[a-f0-9]+" ON "分区 接收"."tabrelio_part_[a-f0-9]+" USING btree \(lower\(note\)\) INCLUDE \(score\)/);
    await left.query('CREATE TABLE public.transfer_tree_future PARTITION OF ' + origin + ' FOR VALUES FROM (30) TO (40)');
    expect(await apply(create, previous)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    expect((await right.query('SELECT to_regclass($1)::text AS relation', [dataCopy])).rows).toEqual([{ relation: null }]);
    const beforeDefaultChange = await prepare({ ...create, taskId: randomUUID() });
    await left.query('ALTER TABLE ONLY public.transfer_tree_hot ALTER COLUMN score SET DEFAULT 9');
    expect(await apply(create, beforeDefaultChange)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    expect((await right.query('SELECT to_regclass($1)::text AS relation', [dataCopy])).rows).toEqual([{ relation: null }]);
    const beforeIndexChange = await prepare({ ...create, taskId: randomUUID() });
    await left.query("COMMENT ON INDEX public.transfer_tree_hot_local IS '热区索引说明'");
    expect(await apply(create, beforeIndexChange)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    const beforeRowChange = await prepare({ ...create, taskId: randomUUID() });
    await left.query(`UPDATE ${origin} SET score=4 WHERE bucket=1 AND id=40`);
    expect(await apply(create, beforeRowChange)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('来源记录已变化') });
    expect((await right.query('SELECT to_regclass($1)::text AS relation', [dataCopy])).rows).toEqual([{ relation: null }]);
    const updated = await prepare({ ...create, taskId: randomUUID() });
    await left.query(`UPDATE ${origin} SET note=note WHERE bucket=1 AND id=40`);
    expect(await apply(create, updated)).toMatchObject({ outcome: 'committed', affected: 3 });
    const rows = await right.query(`SELECT bucket,id::text,score,note,pg_get_expr(c.relpartbound,c.oid) AS leaf
      FROM ${dataCopy} d JOIN pg_class c ON c.oid=d.tableoid ORDER BY bucket`);
    expect(rows.rows).toEqual([
      { bucket: 1, id: '40', score: 4, note: '冷区', leaf: 'DEFAULT' },
      { bucket: 12, id: '43', score: 1, note: '热区', leaf: 'FOR VALUES FROM (10) TO (20)' },
      { bucket: 25, id: '22', score: 1, note: '默认区', leaf: 'DEFAULT' },
    ]);
    const parents = await right.query(`SELECT t.level, pg_get_partkeydef(t.relid) AS key, obj_description(t.relid,'pg_class') AS note,
      col_description(t.relid,4) AS field FROM pg_partition_tree($1::regclass) t ORDER BY t.level, t.relid`, [dataCopy]);
    expect(parents.rows).toEqual(expect.arrayContaining([
      { level: 0, key: 'RANGE (bucket)', note: null, field: null },
      { level: 1, key: 'LIST (id)', note: null, field: null },
      { level: 2, key: null, note: '叶分区', field: '叶字段' },
    ]));
    expect((await right.query(`INSERT INTO ${dataCopy}(bucket,note) VALUES (12,'续号') RETURNING id::text,score`)).rows)
      .toEqual([{ id: '46', score: 1 }]);
    const { hot, cold, coldLeaf } = (await right.query(`SELECT
      max(format('%I.%I',n.nspname,c.relname)) FILTER (WHERE pg_get_expr(c.relpartbound,c.oid)='FOR VALUES FROM (10) TO (20)') AS hot,
      max(format('%I.%I',n.nspname,c.relname)) FILTER (WHERE t.level=1 AND NOT t.isleaf) AS cold,
      max(format('%I.%I',n.nspname,c.relname)) FILTER (WHERE t.level=2) AS "coldLeaf"
      FROM pg_partition_tree($1::regclass) t JOIN pg_class c ON c.oid=t.relid JOIN pg_namespace n ON n.oid=c.relnamespace`, [dataCopy])).rows[0];
    expect((await right.query(`INSERT INTO ${hot}(bucket,note) VALUES (12,'直写热区') RETURNING score`)).rows).toEqual([{ score: 9 }]);
    expect((await right.query(`INSERT INTO ${cold}(bucket,note) VALUES (1,'直写冷区') RETURNING score`)).rows).toEqual([{ score: 7 }]);
    expect((await right.query(`INSERT INTO ${coldLeaf}(bucket,note) VALUES (1,'直写叶片') RETURNING score`)).rows).toEqual([{ score: null }]);
    expect((await right.query(`SELECT convalidated, obj_description(oid,'pg_constraint') AS note
      FROM pg_constraint WHERE conrelid=$1::regclass AND conname='热区旧值'`, [hot])).rows)
      .toEqual([{ convalidated: false, note: '只检查新写入' }]);
    await expect(right.query(`INSERT INTO ${dataCopy}(bucket,note) VALUES (1,'短')`)).rejects.toMatchObject({ constraint: '冷区备注' });
    await expect(right.query(`INSERT INTO ${hot}(bucket,note) VALUES (12,'热区')`)).rejects.toMatchObject({ constraint: '热区旧值' });
    await expect(right.query(`INSERT INTO ${hot}(bucket,note) VALUES (12,'直写热区')`)).rejects.toMatchObject({ code: '23505' });
    const localIndexes = (await right.query(`SELECT x.indrelid::text AS table, idx.relname AS name, idx.relkind AS kind,
      x.indisunique AS unique, obj_description(idx.oid,'pg_class') AS note, pg_get_indexdef(idx.oid) AS definition
      FROM pg_index x JOIN pg_class idx ON idx.oid=x.indexrelid
      LEFT JOIN pg_inherits h ON h.inhrelid=idx.oid
      WHERE x.indrelid IN ($1::regclass,$2::regclass,$3::regclass) AND h.inhparent IS NULL`,
    [hot, cold, coldLeaf])).rows;
    expect(localIndexes).toHaveLength(4);
    expect(localIndexes).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'i', unique: false, note: '热区索引说明', definition: expect.stringContaining('lower(note)) WHERE') }),
      expect.objectContaining({ kind: 'i', unique: true, note: null, definition: expect.stringContaining('INCLUDE (score)') }),
      expect.objectContaining({ kind: 'I', unique: false, note: null, definition: expect.stringContaining('score DESC NULLS LAST') }),
      expect.objectContaining({ kind: 'i', unique: false, note: null, definition: expect.stringContaining('score DESC NULLS LAST') }),
    ]));
    const branchIndex = localIndexes.find(index => index.kind === 'I')!;
    expect((await right.query(`SELECT x.indrelid=$2::regclass AS leaf
      FROM pg_inherits h JOIN pg_index x ON x.indexrelid=h.inhrelid
      WHERE h.inhparent=to_regclass(format('%I.%I', '分区 接收', $1::text))`, [branchIndex.name, coldLeaf])).rows)
      .toEqual([{ leaf: true }]);

    const groupedCopy = '"分区 接收"."批量 台账"', marker = '"public"."分区迁移标记"';
    await left.query(`CREATE TABLE ${marker}(id int PRIMARY KEY); INSERT INTO ${marker} VALUES (1)`);
    const grouped = { source, target: destination, mode: 'create-data', tables: [
      { source: origin, target: groupedCopy, sourceFilter: { mode: 'all', rules: [{ column: 'bucket', operator: '=', value: '12' }] } },
      { source: marker, target: '"分区 接收"."标记副本"' },
    ], taskId: randomUUID() } satisfies PostgresTableTransferBatchInput;
    const group = await page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.batch.preview', input), grouped);
    expect(group.tables.map(table => table.rows)).toEqual([1, 1]);
    await left.query(`UPDATE ${marker} SET id=2 WHERE id=1`);
    expect(await page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.batch.apply', input),
      { ...grouped, taskId: randomUUID(), token: group.token, confirmation: group.confirmation }))
      .toMatchObject({ outcome: 'notSent', message: expect.stringContaining('记录范围已变化') });
    expect((await right.query('SELECT to_regclass($1)::text AS relation', [groupedCopy])).rows).toEqual([{ relation: null }]);
    const latest = await page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.batch.preview', input), { ...grouped, taskId: randomUUID() });
    expect(await page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.batch.apply', input),
      { ...grouped, taskId: randomUUID(), token: latest.token, confirmation: latest.confirmation })).toMatchObject({ outcome: 'committed', affected: 2 });
    expect((await right.query('SELECT id FROM "分区 接收"."标记副本"')).rows).toEqual([{ id: 2 }]);
    expect((await right.query(`SELECT bucket,note FROM ${groupedCopy}`)).rows).toEqual([{ bucket: 12, note: '热区' }]);

    const view = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.view.read', input), {
      source: { ...source, table: sourceView }, target: { ...destination, table: targetView }, create: true, taskId: randomUUID(),
    });
    const sync = { source, target: destination, tables: [], createTables: [{ source: origin, target: structureCopy }],
      views: [{ source: sourceView, target: targetView, create: true, comparison: view.stamp, selected: ['create'] }],
      taskId: randomUUID() } satisfies PostgresStructureBatchPreviewInput;
    const structure = await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.preview', input), sync);
    const leaf = structure.views?.[0]?.mappedRelations.find(pair => pair.source === '"public"."transfer_tree_leaf"')?.target;
    expect(leaf).toMatch(/^"分区 结构"\."tabrelio_part_/);
    expect(await page.evaluate(input => window.dbark.invoke('postgres.structureCompare.batch.apply', input),
      { ...sync, taskId: randomUUID(), token: structure.token, confirmation: structure.confirmation })).toMatchObject({ outcome: 'committed' });
    expect((await right.query(`SELECT count(*)::int AS rows FROM ${structureCopy}`)).rows).toEqual([{ rows: 0 }]);
    await right.query(`INSERT INTO ${structureCopy}(bucket,note) VALUES (1,'目标叶片')`);
    expect((await right.query(`SELECT note FROM ${targetView}`)).rows).toEqual([{ note: '目标叶片' }]);

    const rejected = { ...create, target: { ...destination, table: '"分区 接收"."应拒绝"' }, taskId: randomUUID() };
    await left.query(`CREATE FUNCTION public.transfer_tree_default() RETURNS int LANGUAGE sql AS 'SELECT 10';
      ALTER TABLE ONLY public.transfer_tree_hot ALTER COLUMN score SET DEFAULT public.transfer_tree_default()`);
    await expect(prepare(rejected)).rejects.toThrow('分区包含不兼容的本地定义');
    await left.query(`ALTER TABLE ONLY public.transfer_tree_hot ALTER COLUMN score SET DEFAULT 9;
      ALTER TABLE public.transfer_tree_hot ADD CONSTRAINT "自定义检查" CHECK (score < public.transfer_tree_default()) NOT VALID`);
    await expect(prepare({ ...rejected, taskId: randomUUID() })).rejects.toThrow('分区包含不兼容的本地定义');
    await left.query(`ALTER TABLE public.transfer_tree_hot DROP CONSTRAINT "自定义检查";
      CREATE FUNCTION public.transfer_tree_index(text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT $1';
      CREATE INDEX transfer_tree_function_idx ON public.transfer_tree_hot (public.transfer_tree_index(note))`);
    await expect(prepare({ ...rejected, taskId: randomUUID() })).rejects.toThrow('分区包含不兼容的本地定义');
    expect((await right.query('SELECT to_regclass($1)::text AS relation', [rejected.target.table])).rows).toEqual([{ relation: null }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await left.end(); await right.end(); }
});

test('已有分区表传输支持按键写入、筛选替换和同批回滚', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const origin = '"public"."事件源"', destination = '"public"."事件 目标"', auxiliary = '"public"."传输标记"';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  const definition = '(bucket int, id int, note text, PRIMARY KEY (bucket,id)) PARTITION BY RANGE(bucket)';
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${origin} ${definition};
      CREATE TABLE event_source_cold PARTITION OF ${origin} FOR VALUES FROM (0) TO (10) PARTITION BY HASH(id);
      CREATE TABLE event_source_cold_0 PARTITION OF event_source_cold FOR VALUES WITH (MODULUS 2, REMAINDER 0);
      CREATE TABLE event_source_cold_1 PARTITION OF event_source_cold FOR VALUES WITH (MODULUS 2, REMAINDER 1);
      CREATE TABLE event_source_hot PARTITION OF ${origin} FOR VALUES FROM (10) TO (30);
      INSERT INTO ${origin} VALUES (1,1,'冷区'),(11,1,'热区');
      CREATE TABLE ${auxiliary}(id int PRIMARY KEY); INSERT INTO ${auxiliary} VALUES (2)`);
    await right.query(`CREATE TABLE ${destination} ${definition};
      CREATE TABLE event_target_cold PARTITION OF ${destination} FOR VALUES FROM (0) TO (10);
      CREATE TABLE event_target_hot PARTITION OF ${destination} FOR VALUES FROM (10) TO (20);
      INSERT INTO ${destination} VALUES (1,1,'旧冷区'),(11,1,'旧热区'),(2,9,'范围外');
      CREATE TABLE ${auxiliary}(id int PRIMARY KEY); INSERT INTO ${auxiliary} VALUES (1)`);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile('分区来源', database, port), profile('分区目标', target, targetPort)]);
    await page.reload();
    const source = { connectionId: ids[0], database, table: origin };
    const dest = { connectionId: ids[1], database: target, table: '事件 目标' };
    const list = await page.evaluate(input => window.dbark.invoke('postgres.compareData.catalogue', input), { connectionId: ids[1], database: target });
    expect(list).toContain(destination);
    const prepare = (request: PostgresTableTransferInput) => page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.preview', input), request);
    const submit = async (request: PostgresTableTransferInput, preview?: PostgresTableTransferPreview) => {
      const plan = preview ?? await prepare(request);
      return page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.apply', input),
        { ...request, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    };
    const bucket = (value: string) => ({ mode: 'all' as const, rules: [{ column: 'bucket', operator: '=' as const, value }] });
    const readRows = async () => (await right.query(`SELECT bucket,id,note,tableoid::regclass::text AS leaf FROM ${destination} ORDER BY bucket,id`)).rows;

    const merge = { source, target: dest, mode: 'merge', taskId: randomUUID() } satisfies PostgresTableTransferInput;
    const stale = await prepare(merge);
    expect(stale.merge?.counts).toMatchObject({ matchedUpdates: 2, inserted: 0 });
    await right.query(`CREATE TABLE event_target_future PARTITION OF ${destination} FOR VALUES FROM (30) TO (40)`);
    const refused = await submit(merge, stale);
    expect(refused).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('已变化') });
    expect((await readRows()).map(row => row.note)).toEqual(['旧冷区', '范围外', '旧热区']);
    expect(await submit({ ...merge, taskId: randomUUID() })).toMatchObject({ outcome: 'committed', affected: 2 });
    expect((await readRows()).map(row => [row.note, row.leaf])).toEqual([
      ['冷区', 'event_target_cold'], ['范围外', 'event_target_cold'], ['热区', 'event_target_hot'],
    ]);

    await left.query(`INSERT INTO ${origin} VALUES (11,3,'仅补入')`);
    const skip = { ...merge, mode: 'skip-existing', taskId: randomUUID() } satisfies PostgresTableTransferInput;
    expect((await prepare(skip)).merge?.counts).toMatchObject({ skippedExisting: 2, inserted: 1 });
    expect(await submit({ ...skip, taskId: randomUUID() })).toMatchObject({ outcome: 'committed', affected: 1 });
    await left.query(`UPDATE ${origin} SET note='仅更新' WHERE bucket=11 AND id=3`);
    expect(await submit({ ...merge, mode: 'update-existing', sourceFilter: bucket('11'), taskId: randomUUID() }))
      .toMatchObject({ outcome: 'committed', affected: 2 });

    const replace = { ...merge, mode: 'replace', sourceFilter: bucket('11'), replacement: { scope: 'filtered', filter: bucket('11') },
      taskId: randomUUID() } satisfies PostgresTableTransferInput;
    const oldRows = await prepare(replace);
    expect(oldRows.replacement?.deleted).toBe(2);
    await right.query(`UPDATE ${destination} SET note='外部改动' WHERE bucket=11 AND id=1`);
    expect(await submit(replace, oldRows)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('目标记录已变化') });
    expect(await submit({ ...replace, taskId: randomUUID() })).toMatchObject({ outcome: 'committed', affected: 4 });
    expect((await readRows()).map(row => row.note)).toEqual(['冷区', '范围外', '热区', '仅更新']);

    await right.query(`CREATE FUNCTION event_target_guard() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END';
      CREATE TRIGGER leaf_guard BEFORE INSERT ON event_target_hot FOR EACH ROW EXECUTE FUNCTION event_target_guard()`);
    await expect(prepare({ ...merge, mode: 'append', taskId: randomUUID() })).rejects.toThrow('有效目标触发器');
    await right.query('DROP TRIGGER leaf_guard ON event_target_hot');
    await left.query(`INSERT INTO ${origin} VALUES (25,2,'待路由')`);
    const batch = { source: { connectionId: ids[0], database }, target: { connectionId: ids[1], database: target },
      mode: 'append', tables: [{ source: auxiliary, target: auxiliary }, { source: origin, target: destination, sourceFilter: bucket('25') }],
      taskId: randomUUID() } satisfies PostgresTableTransferBatchInput;
    const submitBatch = async (draft: PostgresTableTransferBatchInput, rows = [1, 1]) => {
      const plan = await page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.batch.preview', input), draft);
      expect(plan.tables.map(entry => entry.rows)).toEqual(rows);
      return page.evaluate(input => window.dbark.invoke('postgres.tableTransfer.batch.apply', input),
        { ...draft, taskId: randomUUID(), token: plan.token, confirmation: plan.confirmation });
    };
    const before = await readRows();
    expect((await submitBatch(batch)).outcome).not.toBe('committed');
    expect(await readRows()).toEqual(before);
    expect((await right.query(`SELECT id FROM ${auxiliary} ORDER BY id`)).rows).toEqual([{ id: 1 }]);
    await right.query(`CREATE TABLE event_target_latest PARTITION OF ${destination} FOR VALUES FROM (20) TO (30)`);
    expect(await submitBatch({ ...batch, taskId: randomUUID() })).toMatchObject({ outcome: 'committed', affected: 2 });
    expect((await readRows()).at(-1)).toEqual({ bucket: 25, id: 2, note: '待路由', leaf: 'event_target_latest' });
    expect((await right.query(`SELECT id FROM ${auxiliary} ORDER BY id`)).rows).toEqual([{ id: 1 }, { id: 2 }]);
    await left.query(`INSERT INTO ${auxiliary} VALUES (3); INSERT INTO ${origin} VALUES (25,3,'批量补入')`);
    expect(await submitBatch({ ...batch, mode: 'skip-existing', taskId: randomUUID() }, [2, 2]))
      .toMatchObject({ outcome: 'committed', affected: 2 });
    expect((await readRows()).at(-1)).toEqual({ bucket: 25, id: 3, note: '批量补入', leaf: 'event_target_latest' });
    expect((await right.query(`SELECT id FROM ${auxiliary} ORDER BY id`)).rows).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await left.end(); await right.end(); }
});

test('批量新建跨 schema 表并重绑循环外键，筛选失败时整批回滚', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const parent = '"public"."组合父"', child = '"源 区"."组合子"', external = '"public"."批外父"';
  const parentCopy = '"目的 区"."父副本"', childCopy = '"public"."子副本"';
  const mappedParent = '"目的 区"."已有父表"', wrongParent = '"目的 区"."父表异名键"';
  try {
    await left.connect(); await right.connect();
    for (const client of [left, right]) {
      await client.query('CREATE TABLE ' + external + '(id int PRIMARY KEY); INSERT INTO ' + external + ' VALUES(9)');
    }
    await left.query('CREATE SCHEMA "源 区"; CREATE TABLE ' + parent + '(id bigint GENERATED BY DEFAULT AS IDENTITY (START WITH 11) PRIMARY KEY, child_id bigint);' +
      'CREATE TABLE ' + child + '(id bigint PRIMARY KEY, parent_id bigint CONSTRAINT "组合父引用" REFERENCES ' + parent + '(id) DEFERRABLE INITIALLY DEFERRED,' +
      ' external_id int CONSTRAINT "批外引用" REFERENCES ' + external + '(id), value numeric(26,9), bytes bytea);' +
      'ALTER TABLE ' + parent + ' ADD CONSTRAINT "组合循环" FOREIGN KEY (child_id) REFERENCES ' + child + '(id) ON DELETE SET NULL;' +
      'INSERT INTO ' + parent + ' (id) VALUES (11),(12); INSERT INTO ' + child +
      " VALUES(21,11,9,12345678901234567.123456789,decode('00ff','hex')),(22,12,9,-1,NULL);" +
      'UPDATE ' + parent + ' SET child_id=id+10');
    await right.query('CREATE SCHEMA "目的 区"; CREATE TABLE ' + parent + '(id bigint PRIMARY KEY); INSERT INTO ' + parent + ' VALUES(11),(12)');
    await right.query(`CREATE TABLE ${mappedParent}(id int PRIMARY KEY);
      INSERT INTO ${mappedParent} VALUES(9); CREATE TABLE ${wrongParent}(wrong_id int PRIMARY KEY)`);
    const objects = async () => (await right.query('SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace ' +
      "WHERE n.nspname IN ('public','目的 区') ORDER BY 1,2")).rows;
    const originalObjects = await objects();
    const profile = (name: string, db: string, port: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port, database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('批传来源', database, port), profile('批传目标', target, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('传输窗口归属已变化'); })).click();
    const modal = page.getByRole('dialog', { name: single.title, exact: true });
    const batch = page.getByRole('dialog', { name: text.title, exact: true });
    const start = async (parentName: string, childName: string) => {
      await modal.getByRole('button', { name: text.open, exact: true }).click();
      for (const [side, connection, db] of [[text.source, '批传来源', database], [text.target, '批传目标', target]]) {
        await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
        await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      }
      await batch.getByRole('button', { name: text.load, exact: true }).click();
      const available = batch.getByLabel(text.tables, { exact: true });
      await expect(available.or(batch.getByRole('alert')).first()).toBeVisible();
      await expect(batch.getByRole('alert')).toHaveCount(0);
      for (const table of [child, parent]) {
        await available.selectOption(table);
        await batch.getByRole('button', { name: text.add, exact: true }).click();
      }
      await batch.getByLabel(text.schemaFor(child), { exact: true }).selectOption('public');
      await batch.getByLabel(text.schemaFor(parent), { exact: true }).selectOption('目的 区');
      await batch.getByLabel(text.nameFor(child), { exact: true }).fill(childName);
      await batch.getByLabel(text.nameFor(parent), { exact: true }).fill(parentName);
    };
    const apply = batch.getByRole('button', { name: text.apply, exact: true });
    const alert = batch.getByRole('alert');
    const plan = async (expected: [string, string, number][]) => {
      await batch.getByRole('button', { name: text.preview, exact: true }).click();
      const review = batch.getByRole('group', { name: text.preview, exact: true });
      for (const [source, destination, count] of expected) {
        await expect(review.getByText(source + ' → ' + destination + ' · ' + text.rows(count), { exact: true })).toBeVisible();
      }
      await expect(apply).toBeDisabled();
      await review.getByLabel(text.confirm, { exact: true }).fill(target);
      await expect(apply).toBeEnabled();
    };
    const filter = async (source: string, value: string) => {
      const entry = batch.getByRole('group', { name: source, exact: true });
      await entry.getByText(text.sourceFilter, { exact: true }).click();
      const form = entry.locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('id');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill(value);
      await form.locator('button[type="submit"]').click();
    };
    await start('父副本', '子副本');
    await plan([[child, childCopy, 2], [parent, parentCopy, 2]]);
    await batch.getByText(text.sql, { exact: true }).click();
    await expect(batch.locator('pre')).toContainText('REFERENCES ' + parentCopy);
    await expect(batch.locator('pre')).toContainText('REFERENCES ' + childCopy);
    await expect(batch.locator('pre')).toContainText('REFERENCES ' + external);
    expect(await objects()).toEqual(originalObjects);

    await right.query('CREATE TABLE ' + parentCopy + '(sentinel int); INSERT INTO ' + parentCopy + ' VALUES(109)');
    await apply.click();
    await expect(alert).toContainText('已存在同名关系');
    expect((await right.query('SELECT * FROM ' + parentCopy)).rows).toEqual([{ sentinel: 109 }]);
    expect((await right.query('SELECT to_regclass($1) AS relation', [childCopy])).rows).toEqual([{ relation: null }]);
    await right.query('DROP TABLE ' + parentCopy);

    await batch.getByText(parentText.title, { exact: true }).click();
    await batch.getByRole('button', { name: parentText.load, exact: true }).click();
    const mappedParentSelect = batch.getByLabel(parentText.targetFor(external), { exact: true });
    await mappedParentSelect.selectOption(wrongParent);
    await expect(batch.getByLabel(parentText.targetFor(parent), { exact: true })).toHaveCount(0);
    await batch.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(alert).toContainText('目标外键父表缺少匹配的唯一键 ' + wrongParent);
    await mappedParentSelect.selectOption(mappedParent);
    await filter(parent, '11');
    await plan([[child, childCopy, 2], [parent, parentCopy, 1]]);
    await apply.click();
    await expect(alert).toContainText(/foreign key constraint/i);
    expect(await objects()).toEqual(originalObjects);

    await filter(child, '21');
    await plan([[child, childCopy, 1], [parent, parentCopy, 1]]);
    await apply.click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表并核对 2 行' })).toBeVisible();
    await batch.getByRole('button', { name: comparison.openFromTransfer, exact: true }).click();
    const compare = page.getByRole('dialog', { name: comparison.title, exact: true });
    const comparisonRows = compare.getByRole('table', { name: comparison.result, exact: true }).getByRole('row');
    await expect(comparisonRows).toHaveCount(3);
    await expect(comparisonRows.filter({ hasText: childCopy })).toContainText(child);
    await compare.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表并核对 2 行' })).toBeVisible();
    expect((await right.query("SELECT id::text, parent_id::text, value::text, encode(bytes,'hex') AS bytes FROM " + childCopy)).rows)
      .toEqual([{ id: '21', parent_id: '11', value: '12345678901234567.123456789', bytes: '00ff' }]);
    expect((await right.query('SELECT id::text, child_id::text FROM ' + parentCopy)).rows).toEqual([{ id: '11', child_id: '21' }]);
    expect((await right.query('SELECT conname, confrelid=$2::regclass AS parent_bound, confrelid=$3::regclass AS external_bound ' +
      "FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f' ORDER BY conname", [childCopy, parentCopy, mappedParent])).rows)
      .toEqual(expect.arrayContaining([
        { conname: '组合父引用', parent_bound: true, external_bound: false },
        { conname: '批外引用', parent_bound: false, external_bound: true },
      ]));
    const foreignBinding = "SELECT confrelid=$2::regclass AS bound FROM pg_constraint WHERE conrelid=$1::regclass AND conname=$3";
    expect((await right.query(foreignBinding, [parentCopy, childCopy, '组合循环'])).rows).toEqual([{ bound: true }]);
    expect((await right.query('INSERT INTO ' + parentCopy + ' DEFAULT VALUES RETURNING id::text')).rows).toEqual([{ id: '12' }]);
    expect((await left.query('SELECT count(*)::int AS rows FROM ' + child)).rows).toEqual([{ rows: 2 }]);

    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    const openProfiles = () => profiles.getByText(profileText.title, { exact: true }).click();
    const savedName = '月末两表传输';
    await openProfiles();
    await profiles.getByLabel(profileText.name, { exact: true }).fill(savedName);
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await batch.getByRole('button', { name: text.back, exact: true }).click();
    await modal.getByRole('button', { name: text.open, exact: true }).click();
    await openProfiles();
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption(savedName);
    const loadProfile = profiles.getByRole('button', { name: profileText.apply, exact: true });
    await loadProfile.click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(batch.getByLabel(text.nameFor(parent), { exact: true })).toHaveValue('父副本');
    await expect(batch.getByLabel(text.schemaFor(parent), { exact: true })).toHaveValue('目的 区');
    await expect(mappedParentSelect).toHaveValue(mappedParent);

    await batch.getByLabel(text.nameFor(parent), { exact: true }).fill('父备用');
    await batch.getByLabel(text.nameFor(child), { exact: true }).fill('子备用');
    await plan([[child, '"public"."子备用"', 1], [parent, '"目的 区"."父备用"', 1]]);
    await left.query('ALTER TABLE ' + child + ' RENAME TO "暂不在目录"');
    await loadProfile.click();
    await expect(profiles.getByRole('alert')).toContainText(profileText.sourceMissing + ' ' + child);
    await expect(batch.getByLabel(text.nameFor(parent), { exact: true })).toHaveValue('父备用');
    await expect(batch.getByLabel(text.confirm, { exact: true })).toHaveValue(target);
    await left.query('ALTER TABLE "源 区"."暂不在目录" RENAME TO "组合子"');
    await loadProfile.click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(batch.getByLabel(text.confirm, { exact: true })).toHaveCount(0);

    // 换库后重新核对父表配对。即使存在同名父表，也不能替换缺失的显式配对。
    await left.query('CREATE SCHEMA "目的 区"');
    await batch.getByLabel(text.target + endpoint.connection, { exact: true }).selectOption({ label: '批传来源' });
    await batch.getByLabel(text.target + endpoint.database, { exact: true }).selectOption(database);
    await batch.getByRole('button', { name: text.load, exact: true }).click();
    await expect(mappedParentSelect).toHaveValue(mappedParent);
    await expect(batch.getByRole('button', { name: text.preview, exact: true })).toBeEnabled();
    await expect(batch.getByLabel(text.nameFor(parent), { exact: true })).toHaveValue('父副本');
    await expect(batch.getByLabel(text.schemaFor(parent), { exact: true })).toHaveValue('目的 区');
    await batch.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(alert).toContainText('目标数据库缺少可引用的外键父表 ' + mappedParent);
    await expect(apply).toHaveCount(0);
    expect((await left.query('SELECT to_regclass($1) AS relation', [childCopy])).rows).toEqual([{ relation: null }]);
    await left.query(`CREATE TABLE ${mappedParent}(id int PRIMARY KEY); INSERT INTO ${mappedParent} VALUES (9)`);
    await batch.getByRole('button', { name: text.preview, exact: true }).click();
    const retargeted = batch.getByRole('group', { name: text.preview, exact: true });
    await expect(retargeted.getByText(child + ' → ' + childCopy + ' · ' + text.rows(1), { exact: true })).toBeVisible();
    await expect(retargeted.getByText(parent + ' → ' + parentCopy + ' · ' + text.rows(1), { exact: true })).toBeVisible();
    await expect(apply).toBeDisabled();
    await retargeted.getByLabel(text.confirm, { exact: true }).fill(database);
    await apply.click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表并核对 2 行' })).toBeVisible();
    expect((await left.query('SELECT id::text, parent_id::text FROM ' + childCopy)).rows).toEqual([{ id: '21', parent_id: '11' }]);
    expect((await left.query(foreignBinding, [childCopy, parentCopy, '组合父引用'])).rows).toEqual([{ bound: true }]);
    expect((await left.query(foreignBinding, [childCopy, mappedParent, '批外引用'])).rows).toEqual([{ bound: true }]);
    expect((await right.query('SELECT count(*)::int AS rows FROM ' + parentCopy)).rows).toEqual([{ rows: 2 }]);

    await batch.getByRole('button', { name: text.back, exact: true }).click();
    await start('父空表', '子空表');
    await batch.getByLabel(text.mode, { exact: true }).selectOption('create-structure');
    const emptyParent = '"目的 区"."父空表"', emptyChild = '"public"."子空表"';
    await plan([[child, emptyChild, 0], [parent, emptyParent, 0]]);
    await apply.click();
    await expect(batch.getByRole('status')).toHaveText('已确认新建 2 张目标空表');
    await expect(batch.getByRole('button', { name: comparison.openFromTransfer, exact: true })).toHaveCount(0);
    expect((await right.query('SELECT * FROM ' + emptyParent)).rows).toEqual([]);
    expect((await right.query('SELECT * FROM ' + emptyChild)).rows).toEqual([]);
    expect((await right.query(foreignBinding, [emptyChild, emptyParent, '组合父引用'])).rows).toEqual([{ bound: true }]);
    expect(pageErrors).toEqual([]);
    await batch.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('单表替换换库时保留字段映射和两侧筛选，核对新目标后再执行', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const sourceTable = '"public"."reuse_source"', targetTable = '"public"."reuse_destination"';
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${sourceTable}(id int PRIMARY KEY, source_value text);
      INSERT INTO ${sourceTable} VALUES (1,'one'),(2,'two'),(3,'excluded');
      CREATE TABLE ${targetTable}(item_id int PRIMARY KEY, old_label text);
      INSERT INTO ${targetTable} VALUES (1,'second old'),(3,'second kept')`);
    await right.query(`CREATE TABLE ${targetTable}(item_id int PRIMARY KEY, label text);
      INSERT INTO ${targetTable} VALUES (1,'first old'),(3,'first kept')`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('换库来源及备用目标', database, port), profile('换库原目标', target, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true })).click();
    const modal = page.getByRole('dialog', { name: single.title, exact: true });
    const choose = async (side: string, connection: string, db: string, table: string) => {
      await modal.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await modal.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      await modal.getByLabel(side + endpoint.table, { exact: true }).selectOption(table);
    };
    await choose(single.source, '换库来源及备用目标', database, sourceTable);
    await choose(single.target, '换库原目标', target, targetTable);
    await modal.getByLabel(single.mode, { exact: true }).selectOption('replace');
    await modal.getByText(single.mapping, { exact: true }).click();
    for (const [source, destination] of [['id', 'item_id'], ['source_value', 'label']]) {
      await modal.getByLabel(mappingText.source, { exact: true }).selectOption(source);
      await modal.getByLabel(mappingText.target, { exact: true }).selectOption(destination);
      await modal.getByRole('button', { name: mappingText.add, exact: true }).click();
    }
    await modal.getByLabel(single.targetScope, { exact: true }).selectOption('filtered');
    for (const [filter, column] of [[single.sourceFilter, 'id'], [single.targetFilter, 'item_id']]) {
      const section = modal.getByText(filter, { exact: true });
      await section.click();
      const form = section.locator('..').locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption(column);
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('<');
      await form.getByLabel(zh.table.text011).fill('3');
      await form.locator('button[type="submit"]').click();
    }
    const preview = modal.getByRole('button', { name: single.preview, exact: true });
    const apply = modal.getByRole('button', { name: single.applyReplace, exact: true });
    const confirmation = modal.getByLabel(single.confirm, { exact: true });
    const rows = modal.getByText(single.replacementRows(1, 2), { exact: false }).first();
    await preview.click();
    await expect(rows).toBeVisible();
    await confirmation.fill(target + '.' + targetTable);
    await expect(apply).toBeEnabled();

    await choose(single.target, '换库来源及备用目标', database, targetTable);
    await expect(confirmation).toHaveCount(0);
    await expect(apply).toBeDisabled();
    await expect(modal.getByLabel(single.targetScope, { exact: true })).toHaveValue('filtered');
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText('label');
    await expect(apply).toBeDisabled();
    expect((await left.query(`SELECT * FROM ${targetTable} ORDER BY item_id`)).rows)
      .toEqual([{ item_id: 1, old_label: 'second old' }, { item_id: 3, old_label: 'second kept' }]);
    await left.query(`ALTER TABLE ${targetTable} RENAME COLUMN old_label TO label`);
    await preview.click();
    await expect(rows).toBeVisible();
    await expect(confirmation).toHaveValue('');
    await confirmation.fill(database + '.' + targetTable);
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认替换' })).toContainText(single.replacementRows(1, 2));
    expect((await left.query(`SELECT * FROM ${targetTable} ORDER BY item_id`)).rows)
      .toEqual([{ item_id: 1, label: 'one' }, { item_id: 2, label: 'two' }, { item_id: 3, label: 'second kept' }]);
    expect((await right.query(`SELECT * FROM ${targetTable} ORDER BY item_id`)).rows)
      .toEqual([{ item_id: 1, label: 'first old' }, { item_id: 3, label: 'first kept' }]);
    await modal.getByRole('button', { name: comparison.openFromTransfer, exact: true }).click();
    const compare = page.getByRole('dialog', { name: comparison.title, exact: true });
    const paired = compare.getByRole('row').filter({ has: page.getByRole('cell', { name: targetTable, exact: true }) });
    await expect(paired).toContainText(sourceTable);
    await paired.getByRole('button', { name: comparison.customFields(2), exact: true }).click();
    await compare.getByRole('checkbox', { name: mappingText.key + ' id', exact: true }).check();
    await compare.getByRole('button', { name: comparison.run, exact: true }).click();
    await expect(paired).toContainText(comparison.equal + ' 2');
    await expect(paired).toContainText(comparison.different + ' 1');
    await compare.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认替换' })).toBeVisible();
    await left.query(`INSERT INTO ${targetTable} VALUES (0,'替换范围残留')`);
    await modal.getByRole('button', { name: comparison.openTransferScope, exact: true }).click();
    await paired.getByRole('button', { name: comparison.customFields(2), exact: true }).click();
    await compare.getByRole('checkbox', { name: mappingText.key + ' id', exact: true }).check();
    await compare.getByRole('button', { name: comparison.run, exact: true }).click();
    await expect(paired).toContainText(comparison.equal + ' 2');
    await expect(paired).toContainText(comparison.different + ' 0');
    await expect(paired).toContainText(comparison.rightOnly + ' 1');
    const rangeReport = await setDataCompareReportPath(ownedDesktopResources(info).application, info, 'PostgreSQL传输核对.json', reportText.transferBatchName);
    await compare.getByRole('button', { name: comparison.runAndExport, exact: true }).click();
    await expect(compare.getByText(reportText.batchSaved(1, 0), { exact: true })).toBeVisible();
    expect(dataCompareBatchReportSchema.parse(JSON.parse(await readFile(rangeReport, 'utf8')))).toMatchObject({ version: 2, comparisons: [
      { status: 'compared', report: { engine: 'postgresql', source: { table: sourceTable }, target: { table: targetTable },
        transferScope: { family: 'network', range: { sourceFilter: { rules: [{ column: 'id', operator: '<', value: '3' }] },
          targetRange: { rules: [{ column: 'item_id', operator: '<', value: '3' }] } } },
        keyColumns: [{ source: 'id', target: 'item_id' }], differences: [{ kind: 'target-only' }] } },
    ] });
    await compare.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: single.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test.describe('行级安全表迁移', () => {
  test.skip(process.env.DBARK_PG_TRANSFER_RLS_NATIVE !== '1', '需要本轮独占的全量读取角色');

  test('保留行级策略和强制状态，校验来源范围、目标角色、序列及真实读写权限', async ({}, info) => {
    const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
    const migrationRole = database + '_rls_copy', readerRole = database + '_writer';
    const reader = new Client({ host: '127.0.0.1', port: targetPort, database: target, user: readerRole, password, connectionTimeoutMillis: 2000 });
    const protectedTable = '"public"."策略账目"', ordinary = '"public"."策略附表"';
    const emptyCopy = '"保护 区"."空策略表"', copied = '"保护 区"."策略副本"', ordinaryCopy = '"保护 区"."附表副本"';
    try {
      await left.connect(); await right.connect(); await reader.connect();
      await left.query(`CREATE TABLE ${protectedTable}(id bigint GENERATED ALWAYS AS IDENTITY (START WITH 5 INCREMENT BY 2) PRIMARY KEY,
        tenant integer NOT NULL, note text);
        INSERT INTO ${protectedTable}(id,tenant,note) OVERRIDING SYSTEM VALUE VALUES (10,1,'甲租户'),(11,2,'乙租户');
        CREATE POLICY "基本规则" ON ${protectedTable} FOR ALL TO PUBLIC USING (tenant > 0) WITH CHECK (tenant > 0);
        CREATE POLICY "租户范围" ON ${protectedTable} AS RESTRICTIVE FOR ALL TO ${readerRole}
          USING (tenant = 1) WITH CHECK (tenant = 1);
        COMMENT ON POLICY "租户范围" ON ${protectedTable} IS '租户规则';
        ALTER TABLE ${protectedTable} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE ${protectedTable} FORCE ROW LEVEL SECURITY;
        CREATE TABLE ${ordinary}(id integer PRIMARY KEY); INSERT INTO ${ordinary} VALUES (88);
        GRANT SELECT ON ${protectedTable}, ${ordinary} TO ${migrationRole}`);
      await right.query('CREATE SCHEMA "保护 区"');
      const profile = (name: string, db: string, dbPort: number, login = user): PostgresConnectionProfile => ({
        id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
        database: db, user: login, password, rememberPassword: false,
      });
      await page.evaluate(async profiles => {
        for (const item of profiles) await window.dbark.invoke('connections.save', item);
      }, [profile('普通策略来源', database, port), profile('获准全量读取', database, port, migrationRole), profile('策略目标', target, targetPort)]);
      await page.reload();
      const open = async () => (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
        () => { if (ownedDesktopResources(info).page !== page) throw Error('传输窗口归属已变化'); })).click();
      await open();
      const modal = page.getByRole('dialog', { name: single.title, exact: true });
      const choose = async (dialog: Locator, side: string, connection: string, db: string) => {
        await dialog.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
        await dialog.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      };
      await choose(modal, single.source, '普通策略来源', database);
      await modal.getByLabel(single.source + endpoint.table, { exact: true }).selectOption(protectedTable);
      await choose(modal, single.target, '策略目标', target);
      const mode = modal.getByLabel(single.mode, { exact: true });
      await mode.selectOption('create-data');
      await modal.getByLabel(single.createSchema, { exact: true }).selectOption('保护 区');
      await modal.getByLabel(single.createName, { exact: true }).fill('空策略表');
      const previewSingle = modal.getByRole('button', { name: single.preview, exact: true });
      await previewSingle.click();
      await expect(modal.getByRole('alert')).toContainText('当前来源账号受行级安全策略限制');
      const exists = async (table: string) => (await right.query('SELECT to_regclass($1) IS NOT NULL AS present', [table])).rows[0].present;
      const flags = async (table: string) => (await right.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced
        FROM pg_class WHERE oid=$1::regclass`, [table])).rows[0];
      expect(await exists(emptyCopy)).toBe(false);
      await mode.selectOption('create-structure');
      await previewSingle.click();
      await modal.getByLabel(single.confirm, { exact: true }).fill(target + '.' + emptyCopy);
      await modal.getByRole('button', { name: single.applyCreate, exact: true }).click();
      await expect(modal.getByRole('status')).toContainText('已确认新建目标空表');
      expect(await flags(emptyCopy)).toEqual({ enabled: true, forced: true });
      expect((await right.query(`SELECT * FROM ${emptyCopy}`)).rows).toEqual([]);
      await modal.getByRole('button', { name: single.close, exact: true }).click();

      await open();
      await modal.getByRole('button', { name: text.open, exact: true }).click();
      const batch = page.getByRole('dialog', { name: text.title, exact: true });
      const button = (name: string) => batch.getByRole('button', { name, exact: true });
      const alert = batch.getByRole('alert');
      await choose(batch, text.source, '获准全量读取', database);
      await choose(batch, text.target, '策略目标', target);
      await button(text.load).click();
      const tables = batch.getByLabel(text.tables, { exact: true });
      for (const [table, name] of [[protectedTable, '策略副本'], [ordinary, '附表副本']]) {
        await tables.selectOption(table);
        await button(text.add).click();
        await batch.getByLabel(text.schemaFor(table), { exact: true }).selectOption('保护 区');
        await batch.getByLabel(text.nameFor(table), { exact: true }).fill(name);
      }
      await left.query(`ALTER POLICY "租户范围" ON ${protectedTable} TO ${migrationRole}`);
      await button(text.preview).click();
      await expect(alert).toContainText('策略角色不存在');
      expect(await exists(copied)).toBe(false);
      expect(await exists(ordinaryCopy)).toBe(false);
      await left.query(`ALTER POLICY "租户范围" ON ${protectedTable} TO ${readerRole}`);
      const review = batch.getByRole('group', { name: text.preview, exact: true });
      async function plan() {
        await button(text.preview).click();
        await expect(review.or(alert).first()).toBeVisible();
        await expect(alert).toHaveCount(0);
        await review.getByText(text.sql, { exact: true }).click();
        const sql = await review.locator('pre').innerText();
        const steps = ['INSERT INTO ' + copied, 'pg_catalog.setval(', 'CREATE POLICY "租户范围"', 'ENABLE ROW LEVEL SECURITY', 'FORCE ROW LEVEL SECURITY']
          .map(statement => sql.indexOf(statement));
        expect(steps[0]).toBeGreaterThanOrEqual(0);
        for (let index = 1; index < steps.length; index++) expect(steps[index]).toBeGreaterThan(steps[index - 1]);
        expect(await exists(copied)).toBe(false);
        expect(await exists(ordinaryCopy)).toBe(false);
        await review.getByLabel(text.confirm, { exact: true }).fill(target);
      }
      await plan();
      await left.query(`COMMENT ON POLICY "租户范围" ON ${protectedTable} IS '租户规则新版'`);
      await button(text.apply).click();
      await expect(alert).toContainText('批内两端定义或记录范围已变化');
      expect(await exists(copied)).toBe(false);
      expect(await exists(ordinaryCopy)).toBe(false);
      await plan();
      await button(text.apply).click();
      await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表并核对 3 行' })).toBeVisible();
      expect(await flags(copied)).toEqual({ enabled: true, forced: true });
      expect((await right.query(`SELECT id::text, tenant, note FROM ${copied} ORDER BY id`)).rows)
        .toEqual([{ id: '10', tenant: 1, note: '甲租户' }, { id: '11', tenant: 2, note: '乙租户' }]);
      expect((await right.query(`SELECT * FROM ${ordinaryCopy}`)).rows).toEqual([{ id: 88 }]);
      const roleOid = async (client: Client) => (await client.query('SELECT to_regrole($1)::oid::text AS oid', [readerRole])).rows[0].oid;
      expect(await roleOid(left)).not.toBe(await roleOid(right));
      expect((await right.query(`SELECT polpermissive AS permissive, polroles = ARRAY[to_regrole($2)::oid] AS bound,
        obj_description(oid, 'pg_policy') AS note FROM pg_policy WHERE polrelid=$1::regclass AND polname='租户范围'`,
      [copied, readerRole])).rows).toEqual([{ permissive: false, bound: true, note: '租户规则新版' }]);

      await right.query(`GRANT USAGE ON SCHEMA "保护 区" TO ${readerRole}; GRANT SELECT, INSERT ON ${copied} TO ${readerRole}`);
      expect((await reader.query(`SELECT id::text,note FROM ${copied} ORDER BY id`)).rows).toEqual([{ id: '10', note: '甲租户' }]);
      expect((await reader.query(`INSERT INTO ${copied}(tenant,note) VALUES (1,'迁移后写入') RETURNING id::text`)).rows).toEqual([{ id: '13' }]);
      await expect(reader.query(`INSERT INTO ${copied}(tenant,note) VALUES (2,'不在本租户')`)).rejects.toMatchObject({ code: '42501' });
      await right.query('SET row_security = off');
      await expect(right.query(`SELECT * FROM ${copied}`)).rejects.toMatchObject({ code: '42501' });
      await right.query('RESET row_security');
      expect(pageErrors).toEqual([]);
      await button(text.close).click();
      await confirmOwnedDesktopExit(info);
    } catch (reason) {
      retainOwnedDesktopResources(info);
      throw reason;
    } finally { await Promise.allSettled([left.end(), right.end(), reader.end()]); }
  });
});

test('迁移枚举和枚举数组，批量共用新类型并以枚举键写入已有表', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const enumeration = '"public"."工序枚举"';
  const main = '"public"."枚举工单"', details = '"public"."枚举明细"';
  const mainCopy = '"枚举 区"."工单副本"', detailsCopy = '"枚举 区"."明细副本"', existing = '"枚举 区"."工单已有"';
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TYPE ${enumeration} AS ENUM ('待排', '有,逗号', '已''归档', '');
      COMMENT ON TYPE ${enumeration} IS '工序含义及排序';
      CREATE TABLE ${main}(code ${enumeration} PRIMARY KEY, trail ${enumeration}[], note text);
      INSERT INTO ${main} VALUES ('待排','[0:2]={"待排",NULL,"已''归档"}','来源甲'),('已''归档','{}','来源乙');
      CREATE TABLE ${details}(id integer PRIMARY KEY, phase ${enumeration} DEFAULT '待排', history ${enumeration}[]);
      INSERT INTO ${details}(id,history) VALUES (9, ARRAY['有,逗号','']::${enumeration}[]),(10,NULL);`);
    await right.query(`CREATE SCHEMA "枚举 区"; CREATE TYPE ${enumeration} AS ENUM ('已''归档', '待排', '有,逗号', '');`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('枚举传输来源', database, port), profile('枚举传输目标', target, targetPort)]);
    await page.reload();
    const open = async () => (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('传输窗口归属已变化'); })).click();
    const choose = async (dialog: Locator, side: string, connection: string, db: string) => {
      await dialog.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await dialog.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    };
    const modal = page.getByRole('dialog', { name: single.title, exact: true });
    await open();
    await modal.getByRole('button', { name: text.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: text.title, exact: true });
    const button = (name: string) => batch.getByRole('button', { name, exact: true });
    const alert = batch.getByRole('alert');
    await choose(batch, text.source, '枚举传输来源', database);
    await choose(batch, text.target, '枚举传输目标', target);
    await button(text.load).click();
    for (const [table, name] of [[main, '工单副本'], [details, '明细副本']]) {
      await batch.getByLabel(text.tables, { exact: true }).selectOption(table);
      await button(text.add).click();
      await batch.getByLabel(text.schemaFor(table), { exact: true }).selectOption('枚举 区');
      await batch.getByLabel(text.nameFor(table), { exact: true }).fill(name);
    }
    const absent = async () => expect((await right.query(
      'SELECT to_regclass($1) IS NULL AS main, to_regclass($2) IS NULL AS detail, to_regtype($3) IS NULL AS type',
      [mainCopy, detailsCopy, enumeration])).rows).toEqual([{ main: true, detail: true, type: true }]);
    await button(text.preview).click();
    await expect(alert).toContainText('目标枚举类型或成员顺序不兼容');
    await right.query(`DROP TYPE ${enumeration}`);
    await absent();
    const review = batch.getByRole('group', { name: text.preview, exact: true });
    async function plan() {
      await button(text.preview).click();
      await expect(review.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      await review.getByText(text.sql, { exact: true }).click();
      const sql = await review.locator('pre').innerText();
      expect(sql.split('CREATE TYPE ' + enumeration)).toHaveLength(2);
      expect(sql.indexOf('CREATE TYPE ' + enumeration)).toBeLessThan(sql.indexOf('CREATE TABLE ' + mainCopy));
      expect(sql.indexOf('CREATE TYPE ' + enumeration)).toBeLessThan(sql.indexOf('CREATE TABLE ' + detailsCopy));
      await absent();
      await review.getByLabel(text.confirm, { exact: true }).fill(target);
    }
    await plan();
    await left.query(`ALTER TYPE ${enumeration} ADD VALUE '新排' BEFORE '有,逗号'`);
    await button(text.apply).click();
    await expect(alert).toContainText('批内两端定义或记录范围已变化');
    await absent();
    await plan();
    await button(text.apply).click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表并核对 4 行' })).toBeVisible();
    expect((await right.query('SELECT enumlabel FROM pg_enum WHERE enumtypid=$1::regtype ORDER BY enumsortorder', [enumeration])).rows.map(row => row.enumlabel))
      .toEqual(['待排', '新排', '有,逗号', "已'归档", '']);
    expect((await right.query("SELECT obj_description($1::regtype,'pg_type') AS comment", [enumeration])).rows)
      .toEqual([{ comment: '工序含义及排序' }]);
    const orderRows = async (client: Client, table: string) => (await client.query(
      `SELECT code::text, trail::text, note FROM ${table} ORDER BY code`)).rows;
    const sourceRows = await orderRows(left, main);
    expect(await orderRows(right, mainCopy)).toEqual(sourceRows);
    expect((await right.query(`SELECT id,phase::text,history::text FROM ${detailsCopy} ORDER BY id`)).rows)
      .toEqual((await left.query(`SELECT id,phase::text,history::text FROM ${details} ORDER BY id`)).rows);
    await batch.getByRole('button', { name: text.close, exact: true }).click();

    await right.query(`CREATE TABLE ${existing}(code ${enumeration} PRIMARY KEY, trail ${enumeration}[], note text);
      INSERT INTO ${existing} VALUES ('待排','{}','旧值');`);
    await open();
    await choose(modal, single.source, '枚举传输来源', database);
    await modal.getByLabel(single.source + endpoint.table, { exact: true }).selectOption(main);
    await choose(modal, single.target, '枚举传输目标', target);
    await modal.getByLabel(single.target + endpoint.table, { exact: true }).selectOption(existing);
    await modal.getByLabel(single.mode, { exact: true }).selectOption('merge');
    const mergePreview = modal.getByRole('button', { name: single.preview, exact: true });
    const merge = modal.getByRole('button', { name: single.applyMerge, exact: true });
    await mergePreview.click();
    await expect(modal.getByText(single.counts({ inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 }), { exact: false })).toBeVisible();
    await modal.getByLabel(single.confirm, { exact: true }).fill(target + '.' + existing);
    await merge.click();
    await expect(modal.getByRole('status')).toContainText('已确认合并');
    expect(await orderRows(right, existing)).toEqual(sourceRows);

    await mergePreview.click();
    await modal.getByLabel(single.confirm, { exact: true }).fill(target + '.' + existing);
    await right.query(`ALTER TYPE ${enumeration} ADD VALUE '仅目标'`);
    await merge.click();
    await expect(modal.getByRole('alert')).toContainText('枚举名称、成员顺序或数组类型不兼容');
    expect(await orderRows(right, existing)).toEqual(sourceRows);
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: single.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('批量写入已有表，核对逐表映射、按键策略、替换顺序及整批回滚', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const parent = '"public"."z 来源父表"', child = '"public"."a 来源子表"';
  const parentCopy = '"写入 区"."父目标"', childCopy = '"写入 区"."子目标"';
  const map = [{ source: 'id', target: 'id', key: false }, { source: 'source_label', target: 'label', key: false }];
  const modal = page.getByRole('dialog', { name: single.title, exact: true });
  const batch = page.getByRole('dialog', { name: text.title, exact: true });
  const review = batch.getByRole('group', { name: text.preview, exact: true });
  const alert = batch.getByRole('alert');
  const parentEntry = batch.getByRole('group', { name: parent, exact: true });
  const childEntry = batch.getByRole('group', { name: child, exact: true });
  const plan = async () => {
    await batch.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(review.or(alert).first()).toBeVisible();
    await expect(alert).toHaveCount(0);
    await expect(review.getByRole('listitem').first()).toContainText(parent + ' → ' + parentCopy);
    await review.getByLabel(text.confirm, { exact: true }).fill(target);
  };
  const readTarget = async () => ({
    parents: (await right.query('SELECT * FROM ' + parentCopy + ' ORDER BY id')).rows.map(row => [row.id, row.label]),
    children: (await right.query('SELECT * FROM ' + childCopy + ' ORDER BY id')).rows.map(row => [row.id, row.parent_id, row.body]),
  });
  try {
    await left.connect(); await right.connect();
    await left.query('CREATE TABLE ' + parent + '(id int PRIMARY KEY, source_label text); CREATE TABLE ' + child +
      "(id int PRIMARY KEY, parent_id int, body text); INSERT INTO " + parent + " VALUES (2,'父-追加'); INSERT INTO " + child + " VALUES (21,2,'违反约束')");
    await right.query('CREATE SCHEMA "写入 区"; CREATE TABLE ' + parentCopy + '(id int PRIMARY KEY, label text); CREATE TABLE ' + childCopy +
      '(id int PRIMARY KEY, parent_id int REFERENCES ' + parentCopy + "(id), body text CHECK(body <> '违反约束')); INSERT INTO " +
      parentCopy + " VALUES (1,'范围外'); INSERT INTO " + childCopy + " VALUES (11,1,'范围外')");
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('批量写入来源', database, port), profile('批量写入目标', target, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('批量写入窗口归属已变化'); })).click();

    async function setUp(mode: 'append' | 'replace') {
      await modal.getByRole('button', { name: text.open, exact: true }).click();
      for (const [side, connection, db] of [[text.source, '批量写入来源', database], [text.target, '批量写入目标', target]]) {
        await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
        await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      }
      await batch.getByLabel(text.mode, { exact: true }).selectOption(mode);
      await batch.getByRole('button', { name: text.load, exact: true }).click();
      const available = batch.getByLabel(text.tables, { exact: true });
      for (const table of [child, parent]) {
        await available.selectOption(table);
        await batch.getByRole('button', { name: text.add, exact: true }).click();
      }
      await batch.getByLabel(text.targetFor(parent), { exact: true }).selectOption(parentCopy);
      await batch.getByLabel(text.targetFor(child), { exact: true }).selectOption(childCopy);
      await expect(batch.getByRole('button', { name: text.moveUpFor(child), exact: true })).toBeDisabled();
      await parentEntry.getByText(single.mapping, { exact: true }).click();
      for (const pair of map) {
        await parentEntry.getByLabel(mappingText.source, { exact: true }).selectOption(pair.source);
        await parentEntry.getByLabel(mappingText.target, { exact: true }).selectOption(pair.target);
        await parentEntry.getByRole('button', { name: mappingText.add, exact: true }).click();
      }
    }
    await setUp('append');
    await plan();
    await review.getByRole('button', { name: text.applyBatchWrite, exact: true }).click();
    await expect(alert).toContainText(/check constraint/i);
    expect(await readTarget()).toEqual({ parents: [[1, '范围外']], children: [[11, 1, '范围外']] });

    await left.query('UPDATE ' + child + " SET body='子-追加'");
    await plan();
    await review.getByRole('button', { name: text.applyBatchWrite, exact: true }).click();
    await expect(batch.getByRole('status')).toHaveText('已确认传输 2 张目标表，写入 2 行');
    expect(await readTarget()).toEqual({ parents: [[1, '范围外'], [2, '父-追加']], children: [[11, 1, '范围外'], [21, 2, '子-追加']] });

    const savedConnections = await page.evaluate(() => window.dbark.invoke('connections.list', {}));
    const base: PostgresTableTransferBatchConfiguration = {
      source: { connectionId: savedConnections.find(item => item.name === '批量写入来源')!.id, database },
      target: { connectionId: savedConnections.find(item => item.name === '批量写入目标')!.id, database: target },
      mode: 'update-existing', tables: [{ source: child, target: childCopy }, { source: parent, target: parentCopy, mapping: map }],
    };
    const preview = (mode: PostgresTableTransferBatchConfiguration['mode']) => page.evaluate(input =>
      window.dbark.invoke('postgres.tableTransfer.batch.preview', input), { ...base, mode, taskId: randomUUID() });
    const apply = (mode: PostgresTableTransferBatchConfiguration['mode'], token: string) => page.evaluate(input =>
      window.dbark.invoke('postgres.tableTransfer.batch.apply', input), { ...base, mode, taskId: randomUUID(), token, confirmation: target });
    await left.query('UPDATE ' + parent + " SET source_label='父-更新'; INSERT INTO " + parent +
      " VALUES(3,'父-补入'); UPDATE " + child + " SET body='子-更新'; INSERT INTO " + child + " VALUES (31,3,'子-补入')");
    const beforeSourceChanges = await readTarget();
    for (const [mode, id, label] of [['update-existing', 2, '父-更新'], ['skip-existing', 3, '父-补入'], ['merge', 2, '父-更新']] as const) {
      const stale = await preview(mode);
      await left.query('UPDATE ' + parent + ' SET source_label=$1 WHERE id=$2', ['父-改值', id]);
      expect(await apply(mode, stale.token)).toMatchObject({ outcome: 'notSent', affected: 0, message: expect.stringContaining('记录范围已变化') });
      expect(await readTarget()).toEqual(beforeSourceChanges);
      await left.query('UPDATE ' + parent + ' SET source_label=$1 WHERE id=$2', [label, id]);
    }
    const update = await preview('update-existing');
    expect(update.tables.map(table => table.merge?.counts)).toEqual(Array(2).fill({ inserted: 0, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 1 }));
    expect(await apply('update-existing', update.token)).toMatchObject({ outcome: 'committed', affected: 2 });
    expect(await readTarget()).toEqual({ parents: [[1, '范围外'], [2, '父-更新']], children: [[11, 1, '范围外'], [21, 2, '子-更新']] });
    const insert = await preview('skip-existing');
    expect(insert.tables.map(table => table.target)).toEqual([parentCopy, childCopy]);
    expect(insert.tables.map(table => table.merge?.counts)).toEqual(Array(2).fill({ inserted: 1, matchedUpdates: 0, skippedExisting: 1, skippedMissing: 0 }));
    expect(await apply('skip-existing', insert.token)).toMatchObject({ outcome: 'committed', affected: 2 });
    expect(await readTarget()).toEqual({ parents: [[1, '范围外'], [2, '父-更新'], [3, '父-补入']],
      children: [[11, 1, '范围外'], [21, 2, '子-更新'], [31, 3, '子-补入']] });

    await left.query('UPDATE ' + parent + " SET source_label='父-合并' WHERE id=3; INSERT INTO " + parent +
      " VALUES(4,'父-新行'); UPDATE " + child + " SET body='子-合并' WHERE id=31; INSERT INTO " + child + " VALUES(41,4,'子-新行')");
    const merge = await preview('merge');
    expect(merge.tables.map(table => table.merge?.counts)).toEqual(Array(2).fill({ inserted: 1, matchedUpdates: 2, skippedExisting: 0, skippedMissing: 0 }));
    await right.query('DELETE FROM ' + childCopy + ' WHERE id=31');
    const beforeDrift = await readTarget();
    expect(await apply('merge', merge.token)).toMatchObject({ outcome: 'notSent', affected: 0, message: expect.stringContaining('匹配行数已变化') });
    expect(await readTarget()).toEqual(beforeDrift);
    await right.query('INSERT INTO ' + childCopy + " VALUES (31,3,'子-补入')");
    expect(await apply('merge', (await preview('merge')).token)).toMatchObject({ outcome: 'committed', affected: 6 });
    const merged = await readTarget();
    expect(merged.parents.slice(-2)).toEqual([[3, '父-合并'], [4, '父-新行']]);
    expect(merged.children.slice(-2)).toEqual([[31, 3, '子-合并'], [41, 4, '子-新行']]);

    await batch.getByRole('button', { name: text.back, exact: true }).click();
    await setUp('replace');
    const rule = async (entry: Locator, label: string, value: string) => {
      const filter = entry.locator('details').filter({ has: page.getByText(label, { exact: true }) });
      await filter.getByText(label, { exact: true }).click();
      const form = filter.locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('id');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill(value);
      await form.locator('button[type="submit"]').click();
    };
    for (const [entry, id] of [[parentEntry, '2'], [childEntry, '21']] as const) {
      await entry.getByLabel(text.targetScope, { exact: true }).selectOption('filtered');
      await rule(entry, text.sourceFilter, id);
      await rule(entry, text.targetFilter, id);
    }
    await left.query('UPDATE ' + parent + " SET source_label='父-替换' WHERE id=2; UPDATE " + child + " SET body='子-替换' WHERE id=21");
    await plan();
    await expect(review.getByRole('list', { name: text.plannedDeletes, exact: true }).getByRole('listitem')).toHaveText([childCopy, parentCopy]);
    await review.getByText(text.sql, { exact: true }).click();
    const sql = await review.locator('pre').innerText();
    expect(sql.indexOf('DELETE FROM ONLY ' + childCopy)).toBeGreaterThanOrEqual(0);
    expect(sql.indexOf('DELETE FROM ONLY ' + childCopy)).toBeLessThan(sql.indexOf('DELETE FROM ONLY ' + parentCopy));
    await right.query('UPDATE ' + parentCopy + " SET label='同一范围并发修改' WHERE id=2");
    const beforeReplace = await readTarget();
    await review.getByRole('button', { name: text.applyBatchReplace, exact: true }).click();
    await expect(alert).toContainText('记录范围已变化');
    expect(await readTarget()).toEqual(beforeReplace);

    await plan();
    await right.query('UPDATE ' + parentCopy + " SET label='范围外变更保留' WHERE id=1");
    await review.getByRole('button', { name: text.applyBatchReplace, exact: true }).click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认传输 2 张目标表，写入 2 行，删除 2 行' })).toBeVisible();
    expect(await readTarget()).toEqual({ parents: [[1, '范围外变更保留'], [2, '父-替换'], ...merged.parents.slice(-2)],
      children: [[11, 1, '范围外'], [21, 2, '子-替换'], ...merged.children.slice(-2)] });
    expect((await left.query('SELECT count(*)::int AS rows FROM ' + child)).rows).toEqual([{ rows: 3 }]);
    expect(pageErrors).toEqual([]);
    await batch.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('混合 PostgreSQL 逐表写入方式，恢复方案并在并发替换和约束失败时回滚', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const parent = '"public"."mixed_parent"', child = '"public"."mixed_child"';
  const report = '"public"."mixed_report"', stock = '"public"."mixed_stock"';
  const tables = [parent, child, report, stock];
  const modal = page.getByRole('dialog', { name: single.title, exact: true });
  const batch = page.getByRole('dialog', { name: text.title, exact: true });
  const review = batch.getByRole('group', { name: text.preview, exact: true });
  const apply = review.getByRole('button', { name: text.applyBatchMixedReplace, exact: true });
  const alert = batch.getByRole('alert');
  const selectMode = (table: string) => batch.getByLabel(text.modeFor(table), { exact: true });
  const snapshot = async () => {
    const results = [];
    for (const table of tables) results.push((await right.query('SELECT * FROM ' + table + ' ORDER BY id')).rows);
    return results;
  };
  try {
    await left.connect(); await right.connect();
    for (const client of [left, right]) {
      await client.query(`
        CREATE TABLE ${parent}(id int PRIMARY KEY, label text);
        CREATE TABLE ${child}(id int PRIMARY KEY, parent_id int REFERENCES ${parent}(id), label text);
        CREATE TABLE ${report}(id int PRIMARY KEY, label text);
        CREATE TABLE ${stock}(id int PRIMARY KEY, label text);`);
    }
    await left.query(`INSERT INTO ${parent} VALUES(1,'更新父项'),(2,'新父项');
      INSERT INTO ${child} VALUES(20,2,'拒绝内容');
      INSERT INTO ${report} VALUES(61,'新报表'); INSERT INTO ${stock} VALUES(1,'保留目标'),(2,'新库存');`);
    await right.query(`ALTER TABLE ${child} ADD CONSTRAINT mixed_child_valid CHECK(label<>'拒绝内容');
      INSERT INTO ${parent} VALUES(1,'旧父项'); INSERT INTO ${child} VALUES(10,1,'旧子项');
      INSERT INTO ${report} VALUES(60,'旧报表'); INSERT INTO ${stock} VALUES(1,'旧库存');`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('逐表写入来源', database, port), profile('逐表写入目标', target, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('逐表写入窗口归属已变化'); })).click();
    await modal.getByRole('button', { name: text.open, exact: true }).click();
    for (const [side, connection, db] of [[text.source, '逐表写入来源', database], [text.target, '逐表写入目标', target]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    const defaultMode = batch.getByLabel(text.mode, { exact: true });
    await defaultMode.selectOption('append');
    await batch.getByRole('button', { name: text.load, exact: true }).click();
    for (const table of tables) {
      await batch.getByLabel(text.tables, { exact: true }).selectOption(table);
      await batch.getByRole('button', { name: text.add, exact: true }).click();
    }
    await selectMode(parent).selectOption('merge');
    await selectMode(report).selectOption('replace');
    await selectMode(stock).selectOption('skip-existing');
    const replacement = batch.getByRole('group', { name: report, exact: true }).getByLabel(text.targetScope, { exact: true });
    await expect(batch.getByRole('button', { name: text.preview, exact: true })).toBeDisabled();
    await replacement.selectOption('all');

    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    const saved = '按表选择写入方式';
    await profiles.getByText(profileText.title, { exact: true }).click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill(saved);
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    const plan = async () => {
      await batch.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(review.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      for (const [table, label] of [[parent, text.merge], [child, text.append], [report, text.replace], [stock, text.skipExisting]]) {
        await expect(review.getByRole('listitem').filter({ hasText: table + ' → ' + table })).toContainText(label);
      }
      await review.getByLabel(text.confirm, { exact: true }).fill(target);
    };
    await plan();
    await defaultMode.selectOption('update-existing');
    await expect(review).toHaveCount(0);
    await expect(selectMode(parent)).toHaveValue('merge');
    await expect(replacement).toHaveValue('all');
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption(saved);
    await profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(defaultMode).toHaveValue('append');
    for (const [table, value] of [[parent, 'merge'], [child, ''], [report, 'replace'], [stock, 'skip-existing']])
      await expect(selectMode(table)).toHaveValue(value);
    await expect(replacement).toHaveValue('all');

    const original = await snapshot();
    await plan();
    await apply.click();
    await expect(alert).toContainText(/check constraint/i);
    expect(await snapshot()).toEqual(original);
    await left.query(`UPDATE ${child} SET label='新子项'`);

    await plan();
    await right.query(`BEGIN; INSERT INTO ${report} VALUES(62,'并发提交')`);
    await apply.click();
    await expect.poll(async () => (await right.query(`SELECT EXISTS(SELECT FROM pg_locks
      WHERE relation=$1::regclass AND mode='ShareRowExclusiveLock' AND NOT granted) AS waiting`, [report])).rows[0].waiting).toBe(true);
    await right.query('COMMIT');
    await expect(alert).toContainText('记录范围已变化');
    expect(await snapshot()).toEqual([original[0], original[1], [...original[2], { id: 62, label: '并发提交' }], original[3]]);

    await plan();
    await apply.click();
    await expect(batch.getByRole('status')).toHaveText('已确认传输 4 张目标表，写入 5 行，删除 2 行');
    expect(await snapshot()).toEqual([
      [{ id: 1, label: '更新父项' }, { id: 2, label: '新父项' }],
      [{ id: 10, parent_id: 1, label: '旧子项' }, { id: 20, parent_id: 2, label: '新子项' }],
      [{ id: 61, label: '新报表' }],
      [{ id: 1, label: '旧库存' }, { id: 2, label: '新库存' }],
    ]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('同批新建并写入已有 PostgreSQL 表，保留异名依赖并在外键失败后回滚', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const parent = '"public"."mix_new_parent_src"', child = '"public"."mix_new_child_src"';
  const targetParent = '"public"."mix_new_parent_dst"', targetChild = '"public"."mix_new_child_dst"';
  const view = '"public"."mix_new_report_src"', targetView = '"public"."mix_new_report_dst"';
  const modal = page.getByRole('dialog', { name: single.title, exact: true });
  const batch = page.getByRole('dialog', { name: text.title, exact: true });
  const button = (name: string) => batch.getByRole('button', { name, exact: true });
  const review = batch.getByRole('group', { name: text.preview, exact: true });
  const alert = batch.getByRole('alert');
  const defaultMode = batch.getByLabel(text.mode, { exact: true });
  const childMode = batch.getByLabel(text.modeFor(child), { exact: true });
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    await left.query(`
      CREATE TABLE ${parent}(id int PRIMARY KEY, note text);
      INSERT INTO ${parent} VALUES(1, '更新父项'), (2, '新父项');
      CREATE TABLE ${child}(id int PRIMARY KEY, parent_id int REFERENCES ${parent}(id));
      INSERT INTO ${child} VALUES(20, 2);
      CREATE VIEW ${view} AS SELECT c.id, p.note FROM ${child} AS c JOIN ${parent} AS p ON p.id = c.parent_id;`);
    await right.query(`
      CREATE TABLE ${targetParent}(id int PRIMARY KEY, note text);
      INSERT INTO ${targetParent} VALUES(1, '旧父项');
      CREATE TABLE ${parent}(id int PRIMARY KEY, note text);
      INSERT INTO ${parent} VALUES(2, '目标库中未配对的同名父项');`);
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('混合建表来源', database, port), profile('混合建表目标', target, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('批量传输窗口归属已变化'); })).click();
    await modal.getByRole('button', { name: text.open, exact: true }).click();
    for (const [side, connection, db] of [[text.source, '混合建表来源', database], [text.target, '混合建表目标', target]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await defaultMode.selectOption('update-existing');
    await button(text.load).click();
    for (const table of [parent, child]) {
      await batch.getByLabel(text.tables, { exact: true }).selectOption(table);
      await button(text.add).click();
    }
    await batch.getByLabel(text.targetFor(parent), { exact: true }).selectOption(targetParent);
    await childMode.selectOption('create-data');
    await batch.getByLabel(text.nameFor(child), { exact: true }).fill('mix_new_child_dst');
    await batch.getByText(text.views.title, { exact: true }).click();
    await button(text.views.load).click();
    await batch.getByLabel(text.views.available, { exact: true }).selectOption(view);
    await button(text.views.add).click();
    await batch.getByLabel(text.views.nameFor(view), { exact: true }).fill('mix_new_report_dst');

    const plan = async (parentMode: string) => {
      await button(text.preview).click();
      await expect(review.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      await expect(review.getByRole('listitem').filter({ hasText: parent + ' → ' + targetParent })
        .filter({ hasText: parentMode })).toBeVisible();
      await expect(review.getByRole('listitem').filter({ hasText: child + ' → ' + targetChild })
        .filter({ hasText: text.createData })).toBeVisible();
      await expect(review.getByText(view + ' → ' + targetView + ' · ' + text.views.planned, { exact: true })).toBeVisible();
      await expect(review.getByText(parent + ' → ' + targetParent, { exact: true })).toBeVisible();
      await expect(review.getByText(child + ' → ' + targetChild, { exact: true })).toBeVisible();
      await review.getByLabel(text.confirm, { exact: true }).fill(target);
    };
    // 仅更新时缺失父项，子表外键在写入两表后失败。独立会话核对 DDL 和数据一同回滚。
    await plan(text.updateExisting);
    await button(text.applyMixed).click();
    await expect(alert).toContainText(/foreign key constraint/i);
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.tableTransfer.batch.apply')).toMatchObject({ status: 'failed', dataTransferReceipt: {
      kind: 'postgresql-batch', outcome: 'not-committed', tables: [],
    } });
    expect((await right.query(`SELECT * FROM ${targetParent}`)).rows).toEqual([{ id: 1, note: '旧父项' }]);
    expect((await right.query('SELECT to_regclass($1) AS child, to_regclass($2) AS view', [targetChild, targetView])).rows)
      .toEqual([{ child: null, view: null }]);

    await defaultMode.selectOption('merge');
    await expect(childMode).toHaveValue('create-data');
    await plan(text.merge);
    await button(text.applyMixed).click();
    await expect(batch.getByRole('status')).toHaveText('已确认新建 1 张目标表和 1 个视图，同步 1 张已有目标表，共写入 3 行');
    expect((await right.query(`SELECT * FROM ${targetParent} ORDER BY id`)).rows)
      .toEqual([{ id: 1, note: '更新父项' }, { id: 2, note: '新父项' }]);
    expect((await right.query(`SELECT * FROM ${targetView}`)).rows).toEqual([{ id: 20, note: '新父项' }]);
    expect((await right.query(`SELECT confrelid = $2::regclass AS paired FROM pg_constraint
      WHERE conrelid = $1::regclass AND contype = 'f'`, [targetChild, targetParent])).rows).toEqual([{ paired: true }]);
    expect((await right.query(`SELECT * FROM ${parent}`)).rows).toEqual([{ id: 2, note: '目标库中未配对的同名父项' }]);
    await page.reload();
    const completed = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'completed');
    expect(completed).toMatchObject({ kind: 'postgres.tableTransfer.batch.apply', status: 'completed', progress: 100, dataTransferReceipt: {
      source: { connection: '混合建表来源', database }, target: { connection: '混合建表目标', database: target },
      tables: expect.arrayContaining([
        { name: targetParent, sourceName: parent, structure: 'existing', rows: 2, matchedRows: 1, insertedRows: 1, skippedSourceRows: 0 },
        { name: targetChild, sourceName: child, structure: 'created', rows: 1 },
        { name: targetView, sourceName: view, kind: 'view', structure: 'created', rows: null },
      ]),
    } });
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
    const taskCenter = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true });
    const completedTask = taskCenter.locator('article').filter({ hasText: receiptText.completed });
    await completedTask.getByText(receiptText.detail, { exact: true }).click();
    await expect(completedTask.getByRole('row').filter({ hasText: targetView })).toContainText(receiptText.structures.created);
    await expect(completedTask.getByRole('row').filter({ hasText: targetParent })).toContainText('匹配写入 1');
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('PostgreSQL 批量递归补选依赖，按目标 schema 沿用已有表和视图', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const origin = (name: string) => '"依赖 来源"."' + name + '"';
  const dest = (name: string) => '"依赖 目标"."' + name + '"';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE SCHEMA "依赖 来源";
      CREATE TABLE ${origin('tenants')}(id integer PRIMARY KEY);
      INSERT INTO ${origin('tenants')} VALUES(7);
      CREATE TABLE ${origin('orders')}(id integer PRIMARY KEY, tenant integer REFERENCES ${origin('tenants')}(id));
      INSERT INTO ${origin('orders')} VALUES(42,7);
      CREATE TABLE ${origin('lines')}(id integer PRIMARY KEY, order_id integer REFERENCES ${origin('orders')}(id));
      INSERT INTO ${origin('lines')} VALUES(18,42);
      CREATE VIEW ${origin('marker')} AS SELECT 23 AS token;
      CREATE VIEW ${origin('detail')} AS SELECT id, order_id FROM ${origin('lines')};
      CREATE VIEW ${origin('summary')} AS SELECT d.id, d.order_id, m.token FROM ${origin('detail')} d CROSS JOIN ${origin('marker')} m;
      CREATE VIEW ${origin('tenants_view')} AS SELECT id FROM ${origin('tenants')};`);
    await right.query(`CREATE SCHEMA "依赖 目标";
      CREATE TABLE ${dest('tenants')}(id integer PRIMARY KEY);
      INSERT INTO ${dest('tenants')} VALUES (7),(99);
      CREATE INDEX orders ON ${dest('tenants')}(id);
      CREATE VIEW ${dest('marker')} AS SELECT 99 AS token;`);
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('补选依赖来源', database, port), profile('补选依赖目标', target, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('传输窗口归属已变化'); })).click();
    const start = page.getByRole('dialog', { name: single.title, exact: true }).getByRole('button', { name: text.open, exact: true });
    const batch = page.getByRole('dialog', { name: text.title, exact: true });
    const button = (name: string) => batch.getByRole('button', { name, exact: true });
    const alert = batch.getByRole('alert');
    const preview = batch.getByRole('group', { name: text.preview, exact: true });
    const viewName = (name: string) => batch.getByLabel(text.views.nameFor(origin(name)), { exact: true });
    async function startWithView(name: string) {
      await start.click();
      for (const [side, connection, db] of [[text.source, '补选依赖来源', database], [text.target, '补选依赖目标', target]]) {
        await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
        await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
      }
      await button(text.load).click();
      await batch.getByText(text.views.title, { exact: true }).click();
      await button(text.views.load).click();
      await batch.getByLabel(text.views.available, { exact: true }).selectOption(origin(name));
      await button(text.views.add).click();
      await batch.getByLabel(text.views.schemaFor(origin(name)), { exact: true }).selectOption('依赖 目标');
    }
    async function review() {
      await button(text.preview).click();
      await expect(preview.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      await preview.getByLabel(text.confirm, { exact: true }).fill(target);
    }
    await startWithView('summary');
    await button(text.includeDependencies).click();
    const scanned = batch.getByRole('status').filter({ hasText: text.dependenciesAdded(2, 1, 2) });
    await expect.poll(async () => await scanned.isVisible() ? '已补选' : (await alert.allTextContents()).join('；')).toBe('已补选');
    await expect(scanned).toContainText(text.dependencyTargetsRequired(1));
    const orderName = batch.getByLabel(text.nameFor(origin('orders')), { exact: true });
    await expect(orderName).toHaveValue('');
    await expect(viewName('detail')).toHaveValue('detail');
    await expect(batch.getByLabel(text.nameFor(origin('tenants')), { exact: true })).toHaveCount(0);
    const bindings = batch.getByRole('group', { name: text.reusedViewDependencies, exact: true });
    await expect(bindings).toContainText(origin('marker') + ' → ' + dest('marker'));
    await orderName.fill('orders_copy');
    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.getByText(profileText.title, { exact: true }).click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('依赖 schema 配对');
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await bindings.getByRole('button', { name: text.removeViewBinding(origin('marker')), exact: true }).click();
    await profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(bindings).toContainText(origin('marker') + ' → ' + dest('marker'));
    await review();
    await expect(preview.getByText(origin('marker') + ' → ' + dest('marker'), { exact: true })).toBeVisible();
    await button(text.apply).click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表和 2 个视图并核对 2 行' })).toBeVisible();
    expect((await right.query(`SELECT * FROM ${dest('summary')}`)).rows).toEqual([{ id: 18, order_id: 42, token: 99 }]);
    expect((await right.query(`SELECT id FROM ${dest('tenants')} ORDER BY id`)).rows).toEqual([{ id: 7 }, { id: 99 }]);
    expect((await right.query("SELECT relkind FROM pg_class WHERE oid = $1::regclass", [dest('orders')])).rows).toEqual([{ relkind: 'i' }]);
    expect((await right.query("SELECT confrelid=$2::regclass AS bound FROM pg_constraint WHERE contype='f' AND conrelid=$1::regclass",
      [dest('orders_copy'), dest('tenants')])).rows).toEqual([{ bound: true }]);

    await button(text.back).click();
    await startWithView('tenants_view');
    await button(text.includeDependencies).click();
    await expect(batch.getByRole('status').filter({ hasText: text.dependenciesAdded(0, 0, 1) })).toBeVisible();
    await review();
    await button(text.applyViews).click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 1 个视图' })).toBeVisible();
    expect((await right.query(`SELECT id FROM ${dest('tenants_view')} ORDER BY id`)).rows).toEqual([{ id: 7 }, { id: 99 }]);
    expect(pageErrors).toEqual([]);
    await button(text.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('从视图补选分区树，异名迁移后视图和外键仍直接指向目标叶分区', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const origin = (name: string) => '"分区 来源"."' + name + '"';
  const dest = (name: string) => '"分区 目标"."' + name + '"';
  const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
    database: db, user, password, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE SCHEMA "分区 来源";
      CREATE TABLE ${origin('stock')}(bucket int, id int, PRIMARY KEY(bucket,id)) PARTITION BY RANGE (bucket);
      CREATE TABLE ${origin('regional')} PARTITION OF ${origin('stock')} FOR VALUES FROM (0) TO (10) PARTITION BY LIST (bucket);
      CREATE TABLE ${origin('local_stock')} PARTITION OF ${origin('regional')} FOR VALUES IN (1);
      CREATE TABLE ${origin('remote_stock')} PARTITION OF ${origin('stock')} DEFAULT;
      INSERT INTO ${origin('stock')} VALUES (1,7),(20,7);
      CREATE TABLE ${origin('events')}(bucket int, id int,
        CONSTRAINT leaf_fk FOREIGN KEY(bucket,id) REFERENCES ${origin('local_stock')}(bucket,id),
        CONSTRAINT root_fk FOREIGN KEY(bucket,id) REFERENCES ${origin('stock')}(bucket,id));
      INSERT INTO ${origin('events')} VALUES (1,7);
      CREATE VIEW ${origin('report')} AS SELECT s.bucket,s.id FROM ${origin('local_stock')} s
        JOIN ${origin('events')} e USING (bucket,id);`);
    await right.query(`CREATE SCHEMA "分区 目标";
      CREATE TABLE ${dest('anchor')}(id int);
      CREATE INDEX stock ON ${dest('anchor')}(id);`);
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('子分区依赖来源', database, port), profile('子分区依赖目标', target, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('传输窗口归属已变化'); })).click();
    await page.getByRole('dialog', { name: single.title, exact: true }).getByRole('button', { name: text.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: text.title, exact: true });
    const button = (name: string) => batch.getByRole('button', { name, exact: true });
    const alert = batch.getByRole('alert');
    for (const [side, connection, db] of [[text.source, '子分区依赖来源', database], [text.target, '子分区依赖目标', target]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await button(text.load).click();
    await batch.getByText(text.views.title, { exact: true }).click();
    await button(text.views.load).click();
    await batch.getByLabel(text.views.available, { exact: true }).selectOption(origin('report'));
    await button(text.views.add).click();
    await batch.getByLabel(text.views.schemaFor(origin('report')), { exact: true }).selectOption('分区 目标');
    await button(text.includeDependencies).click();
    const scanned = batch.getByRole('status').filter({ hasText: text.dependenciesAdded(2, 0, 0) });
    await expect.poll(async () => await scanned.isVisible() ? '已补选' : (await alert.allTextContents()).join('；')).toBe('已补选');
    const rootName = batch.getByLabel(text.nameFor(origin('stock')), { exact: true });
    await expect(rootName).toHaveValue('');
    await expect(batch.getByLabel(text.nameFor(origin('events')), { exact: true })).toHaveValue('events');
    await expect(batch.getByLabel(text.nameFor(origin('local_stock')), { exact: true })).toHaveCount(0);
    await rootName.fill('stock_archive');
    await button(text.preview).click();
    const preview = batch.getByRole('group', { name: text.preview, exact: true });
    await expect(preview.or(alert).first()).toBeVisible();
    expect(await alert.allTextContents()).toEqual([]);
    await expect(preview).toContainText(/REFERENCES "分区 目标"\."tabrelio_part_[a-f0-9]{24}"/);
    await preview.getByLabel(text.confirm, { exact: true }).fill(target);
    await button(text.apply).click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表和 1 个视图并核对 3 行' })).toBeVisible();
    const leaf = (await right.query(`SELECT tableoid::regclass::text AS name FROM ${dest('stock_archive')} WHERE bucket=1`)).rows[0].name;
    expect(leaf).toMatch(/^"分区 目标"\.tabrelio_part_[a-f0-9]{24}$/);
    expect((await right.query(`SELECT relid=$2::regclass AS copied_leaf, level FROM pg_partition_tree($1::regclass) ORDER BY level, copied_leaf`,
      [dest('stock_archive'), leaf])).rows).toEqual([
      { copied_leaf: false, level: 0 }, { copied_leaf: false, level: 1 }, { copied_leaf: false, level: 1 }, { copied_leaf: true, level: 2 },
    ]);
    expect((await right.query(`SELECT conname, confrelid=$2::regclass AS leaf, confrelid=$3::regclass AS root
      FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f' AND conparentid=0 ORDER BY conname`,
      [dest('events'), leaf, dest('stock_archive')])).rows).toEqual([
      { conname: 'leaf_fk', leaf: true, root: false }, { conname: 'root_fk', leaf: false, root: true },
    ]);
    expect((await right.query(`SELECT EXISTS (SELECT FROM pg_rewrite r JOIN pg_depend d ON d.classid='pg_rewrite'::regclass AND d.objid=r.oid
      WHERE r.ev_class=$1::regclass AND d.refclassid='pg_class'::regclass AND d.refobjid=$2::regclass) AS bound`,
      [dest('report'), leaf])).rows).toEqual([{ bound: true }]);
    expect((await right.query(`SELECT * FROM ${dest('report')}`)).rows).toEqual([{ bucket: 1, id: 7 }]);
    expect((await right.query(`SELECT bucket, id FROM ${dest('stock_archive')} ORDER BY bucket`)).rows).toEqual([{ bucket: 1, id: 7 }, { bucket: 20, id: 7 }]);
    expect(pageErrors).toEqual([]);
    await button(text.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('同批迁移表数据与依赖视图，复核异名绑定并在视图失败后回滚', async ({}, info) => {
  const { page, left, right, database, target, port, targetPort, user, password } = transferFixture(info);
  const sourceTable = '"混合 来源"."账目"', parent = '"混合 来源"."明细视图"', child = '"混合 来源"."汇总视图"';
  const targetTable = '"混合 发布"."新账目"', parentCopy = '"混合 发布"."发布明细"', childCopy = '"混合 发布"."发布汇总"';
  const external = '"混合 外部"."调整值"';
  const triggerFunction = 'public."混合账目计算"';
  const triggerSql = `CREATE FUNCTION ${triggerFunction}() RETURNS trigger LANGUAGE plpgsql AS $body$
    BEGIN NEW.total := NEW.total + TG_ARGV[0]::integer; RETURN NEW; END;
  $body$`;
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE SCHEMA "混合 来源"; CREATE SCHEMA "混合 外部";
      CREATE TABLE ${sourceTable}(id integer PRIMARY KEY, total integer NOT NULL);
      INSERT INTO ${sourceTable} VALUES (1, 11), (2, 22);
      CREATE TABLE ${external}(bonus integer); INSERT INTO ${external} VALUES (7);
      CREATE VIEW ${parent} WITH (security_barrier=true) AS SELECT t.id, t.total FROM ${sourceTable} AS t;
      CREATE VIEW ${child} AS SELECT p.id, p.total + e.bonus AS adjusted FROM ${parent} AS p CROSS JOIN ${external} AS e;
      COMMENT ON VIEW ${child} IS '汇总说明'; ${triggerSql};
      CREATE TRIGGER "后续金额调整" BEFORE INSERT ON ${sourceTable} FOR EACH ROW EXECUTE FUNCTION ${triggerFunction}('100');
      ALTER TABLE ONLY ${sourceTable} ENABLE ALWAYS TRIGGER "后续金额调整";`);
    await right.query(`CREATE SCHEMA "混合 发布"; CREATE SCHEMA "混合 外部";
      CREATE TABLE ${external}(bonus text); INSERT INTO ${external} VALUES ('7'); ${triggerSql};`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('混合传输来源', database, port), profile('混合传输目标', target, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: single.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('传输窗口归属已变化'); })).click();
    const start = page.getByRole('dialog', { name: single.title, exact: true }).getByRole('button', { name: text.open, exact: true });
    await start.click();
    const batch = page.getByRole('dialog', { name: text.title, exact: true });
    const button = (name: string) => batch.getByRole('button', { name, exact: true });
    const alert = batch.getByRole('alert');
    for (const [side, connection, db] of [[text.source, '混合传输来源', database], [text.target, '混合传输目标', target]]) {
      await batch.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await batch.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await button(text.load).click();
    await batch.getByLabel(text.tables, { exact: true }).selectOption(sourceTable);
    await button(text.add).click();
    await batch.getByLabel(text.schemaFor(sourceTable), { exact: true }).selectOption('混合 发布');
    await batch.getByLabel(text.nameFor(sourceTable), { exact: true }).fill('新账目');
    await expect(button(text.preview)).toBeDisabled();

    await batch.getByText(text.views.title, { exact: true }).click();
    await button(text.views.load).click();
    const available = batch.getByLabel(text.views.available, { exact: true });
    const viewName = (name: string) => batch.getByLabel(text.views.nameFor(name), { exact: true });
    // 反向加入依赖视图，预览和执行均须自动调整创建顺序。
    for (const view of [child, parent]) {
      await available.selectOption(view);
      await button(text.views.add).click();
      await batch.getByLabel(text.views.schemaFor(view), { exact: true }).selectOption('混合 发布');
    }
    await viewName(parent).fill('发布明细');
    await viewName(child).fill('新账目');
    await expect(button(text.preview)).toBeDisabled();
    await viewName(child).fill('发布汇总');

    const preview = batch.getByRole('group', { name: text.preview, exact: true });
    const assertAbsent = async () => {
      const result = await right.query('SELECT name, to_regclass(name) IS NOT NULL AS present FROM unnest($1::text[]) AS objects(name)',
        [[targetTable, parentCopy, childCopy]]);
      expect(result.rows).toEqual([targetTable, parentCopy, childCopy].map(name => ({ name, present: false })));
    };
    async function plan() {
      await button(text.preview).click();
      await expect(preview.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      await expect(preview.getByText(parent + ' → ' + parentCopy + ' · ' + text.views.planned, { exact: true })).toBeVisible();
      await expect(preview.getByText(child + ' → ' + childCopy + ' · ' + text.views.planned, { exact: true })).toBeVisible();
      await expect(preview.getByText(sourceTable + ' → ' + targetTable, { exact: true })).toBeVisible();
      await expect(preview.getByText(parent + ' → ' + parentCopy, { exact: true })).toBeVisible();
      await preview.getByText(text.sql, { exact: true }).click();
      const sql = await preview.locator('pre').innerText();
      const steps = ['CREATE TABLE ' + targetTable, 'INSERT INTO ' + targetTable, 'CREATE TRIGGER "后续金额调整"',
        'CREATE VIEW ' + parentCopy, 'CREATE VIEW ' + childCopy].map(statement => sql.indexOf(statement));
      expect(steps[0]).toBeGreaterThanOrEqual(0);
      for (let index = 1; index < steps.length; index++) expect(steps[index]).toBeGreaterThan(steps[index - 1]);
      await assertAbsent();
      await preview.getByLabel(text.confirm, { exact: true }).fill(target);
    }

    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.getByText(profileText.title, { exact: true }).click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('表和普通视图迁移');
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await button(text.back).click();
    await start.click();
    await profiles.getByText(profileText.title, { exact: true }).click();
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption('表和普通视图迁移');
    await profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(viewName(parent)).toHaveValue('发布明细');
    await expect(viewName(child)).toHaveValue('发布汇总');

    await plan();
    await left.query(`COMMENT ON VIEW ${child} IS '更新后的汇总说明'`);
    await button(text.apply).click();
    await expect(alert).toContainText('批内两端定义或记录范围已变化');
    await assertAbsent();

    // 最后一个视图引用同名但不同类型的外部列。在已写入表及父视图后验证整批回滚。
    await plan();
    await button(text.apply).click();
    await expect(alert).toContainText(/operator does not exist/i);
    await assertAbsent();
    expect((await right.query(`SELECT bonus FROM ${external}`)).rows).toEqual([{ bonus: '7' }]);

    await right.query(`ALTER TABLE ${external} ALTER COLUMN bonus TYPE integer USING bonus::integer`);
    await plan();
    await button(text.apply).click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 1 张目标表和 2 个视图并核对 2 行' })).toBeVisible();
    expect((await right.query(`SELECT * FROM ${targetTable} ORDER BY id`)).rows).toEqual([{ id: 1, total: 11 }, { id: 2, total: 22 }]);
    expect((await right.query(`SELECT * FROM ${childCopy} ORDER BY id`)).rows).toEqual([{ id: 1, adjusted: 18 }, { id: 2, adjusted: 29 }]);
    const dependsOn = async (view: string, relation: string) => (await right.query(`
      SELECT EXISTS (SELECT FROM pg_depend d JOIN pg_rewrite r ON d.objid=r.oid AND d.classid='pg_rewrite'::regclass
      WHERE r.ev_class=$1::regclass AND d.refclassid='pg_class'::regclass AND d.refobjid=$2::regclass) AS bound`, [view, relation])).rows[0].bound;
    expect(await dependsOn(parentCopy, targetTable)).toBe(true);
    expect(await dependsOn(childCopy, parentCopy)).toBe(true);
    expect((await right.query('SELECT obj_description($1::regclass) AS comment', [childCopy])).rows)
      .toEqual([{ comment: '更新后的汇总说明' }]);
    expect((await right.query('SELECT reloptions FROM pg_class WHERE oid=$1::regclass', [parentCopy])).rows)
      .toEqual([{ reloptions: ['security_barrier=true'] }]);
    expect((await right.query(`SELECT tgenabled AS mode, tgfoid=$2::regprocedure AS bound
      FROM pg_trigger WHERE tgrelid=$1::regclass AND NOT tgisinternal`, [targetTable, triggerFunction + '()'])).rows)
      .toEqual([{ mode: 'A', bound: true }]);
    expect((await right.query(`INSERT INTO ${targetTable} VALUES (3, 10) RETURNING total`)).rows).toEqual([{ total: 110 }]);
    expect(pageErrors).toEqual([]);
    await button(text.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});
