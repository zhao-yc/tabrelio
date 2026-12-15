import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from 'pg';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { sqliteDataCompareZh as sqliteEndpoint } from '../../src/shared/sqliteDataCompare';
import { postgresDataCompareZh as postgresEndpoint } from '../../src/shared/postgresDataCompare';
import { mysqlDataCompareZh as mysqlEndpoint } from '../../src/shared/mysqlDataCompare';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { parseTabularText } from '../../src/renderer/gridClipboard';
import { postgresTableZh as postgresText } from '../../src/renderer/locales/postgresTable.zh-CN';
import { sqliteTableBrowseZh as sqliteText } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { tableCheckedExportZh as text } from '../../src/renderer/locales/tableCheckedExport.zh-CN';
import { postgresRecordTransferZh as transfer } from '../../src/renderer/locales/postgresRecordTransfer.zh-CN';
import { sqliteRecordTransferZh as sqliteTransfer } from '../../src/renderer/locales/sqliteRecordTransfer.zh-CN';
import { sqliteTableClipboardZh as clipboard } from '../../src/renderer/locales/sqliteTableClipboard.zh-CN';
import { sqliteTableEditZh as edit } from '../../src/renderer/locales/sqliteTableEdit.zh-CN';
import { sqliteTableCreateZh as create } from '../../src/renderer/locales/sqliteTableCreate.zh-CN';
import { resultInsertZh as resultInsert } from '../../src/renderer/locales/resultInsert.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { readGridMenuClipboard } from './grid-cell-range-clipboard';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(!process.env.DBARK_CHECKED_CLIPBOARD_DIALECT, '仅在独占数据库测试跨页剪贴板');

test('表页收集可复制数据和 SQL，也可直接选目标传输并保留原暂存', async ({}, info) => {
  const dialect = process.env.DBARK_CHECKED_CLIPBOARD_DIALECT;
  if (dialect !== 'sqlite' && dialect !== 'postgresql' && dialect !== 'mysql' && dialect !== 'mariadb') throw Error('本例需要明确指定数据库');
  const local = dialect === 'sqlite', postgres = dialect === 'postgresql', host = '127.0.0.1';
  const database = local ? 'main' : process.env.DBARK_CHECKED_CLIPBOARD_DATABASE ?? '';
  const port = Number(process.env.DBARK_CHECKED_CLIPBOARD_PORT), password = process.env.DBARK_CHECKED_CLIPBOARD_PASSWORD ?? '';
  if (info.config.workers !== 1 || info.retry || process.env.DBARK_DEV_URL || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_USER_DATA ||
      (local ? process.env.DBARK_INTEGRATION_ENABLED !== '0' : process.env.DBARK_INTEGRATION_ENABLED !== '1' ||
        !/^tabrelio_cb_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535)) {
    throw Error('只允许本例独占 SQLite 文件或回环实库');
  }

  const note = '原文\t含"双引号"和\'单引号\'\\\n续行', amount = '1234567890123456.123456789012';
  const exact = '9007199254740993';
  const bulkIds = Array.from({ length: 1001 }, (_, index) => index + 10);
  const sqliteSchema = 'CREATE TABLE checked_copy (id INTEGER PRIMARY KEY, note TEXT, amount, payload BLOB, exact_id INTEGER, computed INTEGER GENERATED ALWAYS AS (id + 10) STORED)';
  const viewSchema = 'CREATE VIEW checked_view AS SELECT id, note, amount, payload, exact_id, computed FROM checked_copy';
  const file = join(dataDir, 'checked-clipboard.sqlite');
  const targetFile = join(dataDir, 'checked-direct-target.sqlite'), targetName = '筛选收集复制目标';
  const network = { host, port, database, user: database, password };
  const profile = { id: '', dialect, name: '跨页复制专项', group: '', color: '#123456', ...network, rememberPassword: false };
  const pg = postgres ? new Client({ ...network, connectionTimeoutMillis: 5000 }) : undefined;
  const mysql = local || postgres ? undefined : await createConnection({ ...network, connectTimeout: 5000 });
  try {
    const target = new DatabaseSync(targetFile);
    try {
      target.exec('CREATE TABLE direct_rows (id INTEGER PRIMARY KEY, note TEXT, amount TEXT, payload BLOB, exact_id INTEGER) STRICT');
    } finally { target.close(); }
    await desktop.evaluate(({ dialog }, files) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        const file = files.shift();
        if (!file || !(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite')) throw Error('仅允许本例选择 SQLite 文件');
        if (!files.length) dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [file] };
      }) as typeof original;
    }, local ? [file, targetFile] : [targetFile]);
    if (local) {
      const db = new DatabaseSync(file);
      try {
        db.exec(sqliteSchema);
        const insert = db.prepare('INSERT INTO checked_copy (id, note, amount, payload, exact_id) VALUES (?, ?, ?, ?, ?)');
        insert.run(1, '跳过首行', null, null, null);
        insert.run(2, note, amount, new Uint8Array([0, 255]), BigInt(exact));
        insert.run(3, '下一页原值', null, null, null);
        insert.run(4, '第三条原值', null, null, null);
        db.exec('BEGIN');
        for (const id of bulkIds) insert.run(id, '批量', null, null, null);
        db.exec('COMMIT');
        db.exec(viewSchema);
      } finally { db.close(); }
    } else if (pg) {
      await pg.connect();
      await pg.query('CREATE TABLE checked_copy (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, note text, amount numeric(28,12), payload bytea, exact_id bigint, computed bigint GENERATED ALWAYS AS (id + 10) STORED)');
      await pg.query("INSERT INTO checked_copy (id, note, amount, payload, exact_id) OVERRIDING SYSTEM VALUE VALUES (1,'跳过首行',NULL,NULL,NULL),(2,$1,$2,decode('00ff','hex'),$3),(3,'下一页原值',NULL,NULL,NULL),(4,'第三条原值',NULL,NULL,NULL)", [note, amount, exact]);
      await pg.query("INSERT INTO checked_copy (id, note) OVERRIDING SYSTEM VALUE SELECT id, '批量' FROM generate_series($1::int, $2::int) AS rows(id)", [bulkIds[0], bulkIds.at(-1)]);
      await pg.query(viewSchema);
      await pg.query('CREATE TABLE direct_rows (id bigint PRIMARY KEY, note text, amount numeric(28,12), payload bytea, exact_id bigint)');
    } else {
      await mysql!.query('CREATE TABLE checked_copy (id bigint PRIMARY KEY, note text, amount decimal(28,12), payload blob, exact_id bigint, computed bigint GENERATED ALWAYS AS (id + 10) STORED) ENGINE=InnoDB');
      await mysql!.execute("INSERT INTO checked_copy (id, note, amount, payload, exact_id) VALUES (1,'跳过首行',NULL,NULL,NULL),(2,?,?,X'00FF',?),(3,'下一页原值',NULL,NULL,NULL),(4,'第三条原值',NULL,NULL,NULL)", [note, amount, exact]);
      await mysql!.execute("INSERT INTO checked_copy (id, note) VALUES " + bulkIds.map(() => "(?,'批量')").join(','), bulkIds);
      await mysql!.query(viewSchema);
      await mysql!.query('CREATE TABLE IF NOT EXISTS direct_rows (id bigint PRIMARY KEY, note text, amount decimal(28,12), payload blob, exact_id bigint) ENGINE=InnoDB');
    }
    const before = local ? readFileSync(file) : undefined;
    await page.evaluate(async ({ profile, local, postgres, targetName }) => {
      const id = 'checked-clipboard-sqlite';
      const picked = local ? await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id }) : undefined;
      if (local && !picked) throw Error('本例 SQLite 文件未授权');
      const connection = await window.dbark.invoke('connections.save', local ? { id, dialect: 'sqlite', name: '跨页复制专项', group: '', color: '#123456',
        sqlite: { fileToken: picked!.token, readOnly: true, busyTimeoutMs: 1000 } } : profile as ConnectionProfile);
      const targetId = 'checked-direct-target';
      const targetFile = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: targetId });
      if (!targetFile) throw Error('本例 SQLite 目标未授权');
      await window.dbark.invoke('connections.save', { id: targetId, dialect: 'sqlite', name: targetName, group: '', color: '#123456',
        sqlite: { fileToken: targetFile.token, readOnly: false, busyTimeoutMs: 1000 } });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 2, activeTabId: 'checked-clipboard-tab', tabs: [{
        id: 'checked-clipboard-tab', kind: 'table', title: '跨页复制', connectionId: connection.id, database: profile.database,
        table: postgres ? '"public"."checked_copy"' : 'checked_copy',
      }] });
    }, { profile, local, postgres, targetName });
    await page.reload();
    const tab = page.locator('.table-tab:visible, .postgres-table-tab:visible');
    const group = tab.getByRole('group', { name: text.region, exact: true });
    const button = (name: string) => group.getByRole('button', { name, exact: true });
    const checkbox = (id: number) => tab.getByRole('gridcell', { name: new RegExp(`^(?:INTEGER · )?${id}$`) }).locator('..').getByRole('checkbox');
    if (local) {
      const size = tab.getByLabel(sqliteText.pageSizeLabel, { exact: true });
      await size.fill('2');
      await size.press('Enter');
    }
    await expect(button(text.copy)).toBeDisabled();
    await tab.getByRole('button', { name: local ? sqliteText.next : postgres ? postgresText.next : zh.common.pageNext, exact: true }).click();
    await checkbox(3).check();
    await button(text.collect).click();
    await expect(group.getByRole('status')).toHaveText(text.summary(1, 1));
    await tab.getByRole('button', { name: local ? sqliteText.first : postgres ? postgresText.first : zh.table.firstPage, exact: true }).click();
    await checkbox(2).check();
    await button(text.collect).click();
    await expect(group.getByRole('status')).toHaveText(text.summary(2, 2));

    const plain = [['2', note, amount, '0x00ff', exact, '12'], ['3', '下一页原值', 'NULL', 'NULL', 'NULL', '13']];
    const typed = [['2', note, amount, { type: 'binary', base64: 'AP8=' }, exact, '12'], ['3', '下一页原值', null, null, null, '13']];
    const tasks = () => page.evaluate(() => window.dbark.invoke('tasks.list', {}));
    const beforeCopy = await tasks();
    for (const headers of [false, true]) {
      await button(text.copy).click();
      // 捕获实际复制处理写出的全部格式，始终使用本窗口内的 DataTransfer。
      const copied = await readGridMenuClipboard(page, page.getByRole('menuitem', { name: headers ? text.copyWithHeaders : text.copyValues, exact: true }));
      expect(parseTabularText(copied.text)).toEqual(headers ? [['id', 'note', 'amount', 'payload', 'exact_id', 'computed'], ...plain] : plain);
      expect(JSON.parse(copied.typed).rows).toEqual(typed);
      if (local) expect(JSON.parse(copied.sqlite).rows).toEqual([
        [{ kind: 'integer', value: '2' }, { kind: 'text', value: note }, { kind: 'text', value: amount }, { kind: 'blob', value: '00ff' }, { kind: 'integer', value: exact }, { kind: 'integer', value: '12' }],
        [{ kind: 'integer', value: '3' }, { kind: 'text', value: '下一页原值' }, { kind: 'null' }, { kind: 'null' }, { kind: 'null' }, { kind: 'integer', value: '13' }],
      ]);
      else expect(copied.sqlite).toBe('');
      await expect(group.getByRole('status')).toHaveText(text.summary(2, 2));
      await expect(checkbox(2)).toBeChecked();
    }
    await button(text.copy).click();
    const sql = await readGridMenuClipboard(page, page.getByRole('menuitem', { name: text.copyInsert, exact: true }));
    expect(sql.typed).toBe('');
    expect(sql.sqlite).toBe('');
    expect(sql.text.match(/^INSERT INTO /gm)).toHaveLength(2);
    expect(sql.text).not.toContain('computed');
    expect(sql.text.includes('OVERRIDING SYSTEM VALUE')).toBe(postgres);
    expect(await tasks()).toEqual(beforeCopy);
    await expect(group.getByRole('status')).toHaveText(text.summary(2, 2));
    await expect(checkbox(2)).toBeChecked();
    const expected = [
      { id: '2', note, amount, payload: '00ff', exact_id: exact, computed: '12' },
      { id: '3', note: '下一页原值', amount: null, payload: null, exact_id: null, computed: '13' },
    ];
    if (local) {
      const replay = new DatabaseSync(':memory:');
      try {
        replay.exec(sqliteSchema);
        replay.exec(sql.text);
        expect(replay.prepare(`SELECT CAST(id AS TEXT) AS id, note, amount, CASE WHEN payload IS NOT NULL THEN lower(hex(payload)) END AS payload,
          CAST(exact_id AS TEXT) AS exact_id, CAST(computed AS TEXT) AS computed FROM checked_copy ORDER BY rowid`).all()).toEqual(expected);
        expect(replay.prepare('SELECT typeof(amount) AS amount, typeof(exact_id) AS exact_id FROM checked_copy WHERE id = 2').get())
          .toEqual({ amount: 'text', exact_id: 'integer' });
      } finally { replay.close(); }
    } else if (pg) {
      await pg.query('CREATE TABLE checked_copy_replay (LIKE checked_copy INCLUDING ALL)');
      await pg.query(sql.text.replaceAll('"public"."checked_copy"', '"public"."checked_copy_replay"'));
      expect((await pg.query(`SELECT id::text, note, amount::text, encode(payload,'hex') AS payload,
        exact_id::text, computed::text FROM checked_copy_replay ORDER BY ctid`)).rows).toEqual(expected);
    } else {
      await mysql!.query('CREATE TABLE checked_copy_replay LIKE checked_copy');
      const statements = sql.text.replaceAll('`checked_copy`', '`checked_copy_replay`').split('\n');
      for (const statement of statements) await mysql!.query(statement);
      expect((await mysql!.query(`SELECT CAST(id AS CHAR) AS id, note, CAST(amount AS CHAR) AS amount, lower(hex(payload)) AS payload,
        CAST(exact_id AS CHAR) AS exact_id, CAST(computed AS CHAR) AS computed FROM checked_copy_replay ORDER BY id`))[0]).toEqual(expected);
    }
    await button(text.clear).click();
    await expect(button(text.copy)).toBeDisabled();
    expect(await button(text.collectFiltered).count()).toBe(0);
    async function filterNotes(value: string, first: boolean): Promise<void> {
      if (local) {
        if (first) {
          await tab.getByRole('button', { name: sqliteText.conditions, exact: true }).click();
          await tab.getByRole('button', { name: sqliteText.addFilter, exact: true }).click();
          await tab.getByLabel(sqliteText.filterColumn(1), { exact: true }).selectOption('note');
          await tab.getByLabel(sqliteText.filterOperator(1), { exact: true }).selectOption('contains');
          await tab.getByLabel(sqliteText.filterKind(1), { exact: true }).selectOption('text');
        }
        await tab.getByLabel(sqliteText.filterValue(1), { exact: true }).fill(value);
        await tab.getByRole('button', { name: sqliteText.apply, exact: true }).click();
      } else if (postgres) {
        await tab.getByLabel(postgresText.filterColumn, { exact: true }).selectOption('note');
        await tab.getByLabel(postgresText.filterText, { exact: true }).fill(value);
        await tab.getByRole('button', { name: postgresText.filter, exact: true }).click();
      } else {
        const form = tab.locator('.filter-rule-form');
        if (first) {
          await tab.getByRole('button', { name: zh.table.text006, exact: true }).click();
          await form.getByLabel(zh.table.text009, { exact: true }).selectOption('note');
          await form.getByLabel(zh.table.filterOperatorLabel, { exact: true }).selectOption('LIKE');
        } else await tab.getByRole('button', { name: zh.table.filterEditCondition.replace('{0}', '1'), exact: true }).click();
        await form.getByRole('textbox', { name: zh.table.text011, exact: true }).fill('%' + value + '%');
        await form.getByRole('button', { name: first ? zh.table.text013 : zh.table.filterSaveCondition, exact: true }).click();
      }
    }
    await filterNotes('原', true);
    await expect(button(text.collectFiltered)).toBeEnabled();
    await expect(checkbox(1)).toHaveCount(0);
    await expect(checkbox(4)).toHaveCount(0);
    const idHeader = tab.getByRole('columnheader', { name: /^id\b/ });
    await idHeader.click();
    await expect(button(text.collectFiltered)).toBeEnabled();
    await idHeader.click();
    await expect(checkbox(4)).toBeVisible();
    await expect(checkbox(2)).toHaveCount(0);
    await checkbox(4).check();
    await button(text.collect).click();
    await expect(group.getByRole('status')).toHaveText(text.summary(1, 1));
    await (await navigationMenuItem(tab, { name: text.stageTransfer, exact: true })).click();
    await button(text.collectFiltered).click();
    await expect(group.getByRole('status')).toHaveText(text.filteredSummary(3));
    await expect(checkbox(4)).toBeChecked();
    await expect(checkbox(2)).toHaveCount(0);
    await button(text.copy).click();
    const filtered = await readGridMenuClipboard(page, page.getByRole('menuitem', { name: text.copyValues, exact: true }));
    expect(parseTabularText(filtered.text)).toEqual([['4', '第三条原值', 'NULL', 'NULL', 'NULL', '14'], plain[1], plain[0]]);
    await button(text.copy).click();
    const filteredSql = await readGridMenuClipboard(page, page.getByRole('menuitem', { name: text.copyInsert, exact: true }));
    expect(filteredSql.text.match(/^INSERT INTO /gm)).toHaveLength(3);

    const choose = () => button(text.chooseTransfer).click();
    const picker = page.getByRole('dialog', { name: transfer.targetPicker.collectedTitle, exact: true });
    const stagedPicker = page.getByRole('dialog', { name: transfer.targetPicker.title, exact: true });
    const assertStaged = async () => {
      const nav = page.locator('.navigation-toolbar');
      await (await navigationMenuItem(nav, { name: uiCommandLabels['staged-draft-transfer'], exact: true })).click();
      await expect(stagedPicker.getByText(/ · 1 行$/)).toBeVisible();
      await stagedPicker.getByRole('button', { name: transfer.targetPicker.close, exact: true }).click();
    };
    await choose();
    await expect(picker.getByText(/ · 3 行$/)).toBeVisible();
    await picker.getByRole('button', { name: transfer.targetPicker.close, exact: true }).click();
    await assertStaged();
    await expect(checkbox(4)).toBeChecked();
    await choose();
    await picker.getByLabel(transfer.targetPicker.dialect, { exact: true }).selectOption('sqlite');
    const targetLabel = transfer.targetPicker.target;
    await picker.getByLabel(targetLabel + sqliteEndpoint.connection, { exact: true }).selectOption({ label: targetName });
    await picker.getByLabel(targetLabel + sqliteEndpoint.table, { exact: true }).selectOption('direct_rows');
    await picker.getByRole('button', { name: transfer.targetPicker.open, exact: true }).click();
    const engine = local ? 'SQLite' : postgres ? 'PostgreSQL' : dialect === 'mysql' ? 'MySQL' : 'MariaDB';
    const mapping = page.getByRole('dialog', { name: sqliteTransfer.title(engine), exact: true });
    await expect(mapping).toBeVisible();
    const readTarget = () => {
      const db = new DatabaseSync(targetFile, { readOnly: true });
      try { return db.prepare(`SELECT id, note, amount, CASE WHEN payload IS NOT NULL THEN lower(hex(payload)) END AS payload,
        CAST(exact_id AS TEXT) AS exact_id FROM direct_rows ORDER BY rowid`).all(); }
      finally { db.close(); }
    };
    expect(readTarget()).toEqual([]);
    await mapping.getByRole('button', { name: clipboard.stage, exact: true }).click();
    expect(readTarget()).toEqual([]);
    await page.locator('.sqlite-table-tab:visible').getByRole('button', { name: edit.preview, exact: true }).click();
    const review = page.getByRole('dialog', { name: edit.previewTitle, exact: true });
    await review.getByRole('checkbox', { name: edit.confirmation, exact: true }).check();
    expect(readTarget()).toEqual([]);
    await review.getByRole('button', { name: edit.submit, exact: true }).click();
    await expect(review).toBeHidden();
    await expect.poll(readTarget).toEqual([
      { id: 2, note, amount, payload: '00ff', exact_id: exact },
      { id: 3, note: '下一页原值', amount: null, payload: null, exact_id: null },
      { id: 4, note: '第三条原值', amount: null, payload: null, exact_id: null },
    ]);
    await assertStaged();
    await page.locator('[data-workspace-tab-id="checked-clipboard-tab"]').click();
    await expect(group.getByRole('status')).toHaveText(text.filteredSummary(3));

    if (local) {
      await choose();
      await picker.getByLabel(transfer.targetPicker.dialect, { exact: true }).selectOption('sqlite');
      await picker.getByLabel(targetLabel + sqliteEndpoint.connection, { exact: true }).selectOption({ label: targetName });
      await picker.getByRole('button', { name: transfer.targetPicker.newSqlite, exact: true }).click();
      const creation = page.getByRole('dialog', { name: create.stagedTitle, exact: true });
      await creation.getByLabel(create.name, { exact: true }).fill('direct_new_rows');
      await creation.getByRole('button', { name: create.preview, exact: true }).click();
      await expect(creation.locator('pre').and(creation.getByLabel(create.sql, { exact: true }))).toContainText('INSERT');
      const readNew = () => {
        const db = new DatabaseSync(targetFile, { readOnly: true });
        try {
          return db.prepare("SELECT name FROM sqlite_schema WHERE name='direct_new_rows'").get()
            ? db.prepare('SELECT CAST(id AS TEXT) AS id, note FROM direct_new_rows ORDER BY id').all() : undefined;
        } finally { db.close(); }
      };
      expect(readNew()).toBeUndefined();
      await creation.getByLabel(create.confirmation, { exact: true }).fill('main.direct_new_rows');
      await creation.getByRole('button', { name: create.apply, exact: true }).click();
      await expect.poll(readNew).toEqual([{ id: '2', note }, { id: '3', note: '下一页原值' }, { id: '4', note: '第三条原值' }]);
      await creation.getByRole('button', { name: create.close, exact: true }).click();
      await assertStaged();
      await page.locator('[data-workspace-tab-id="checked-clipboard-tab"]').click();
      await expect(group.getByRole('status')).toHaveText(text.filteredSummary(3));
    } else {
      await choose();
      await picker.getByLabel(transfer.targetPicker.dialect, { exact: true }).selectOption(dialect);
      const labels = postgres ? postgresEndpoint : mysqlEndpoint;
      await picker.getByLabel(targetLabel + labels.connection, { exact: true }).selectOption({ label: profile.name });
      await picker.getByLabel(targetLabel + labels.database, { exact: true }).selectOption(database);
      await picker.getByLabel(targetLabel + labels.table, { exact: true }).selectOption(postgres ? '"public"."direct_rows"' : 'direct_rows');
      const readNetworkTarget = async () => pg
        ? (await pg.query(`SELECT id::text, note, amount::text, encode(payload,'hex') AS payload, exact_id::text FROM direct_rows ORDER BY id`)).rows
        : (await mysql!.query(`SELECT CAST(id AS CHAR) AS id, note, CAST(amount AS CHAR) AS amount, lower(hex(payload)) AS payload,
          CAST(exact_id AS CHAR) AS exact_id FROM direct_rows ORDER BY id`))[0];
      await picker.getByRole('button', { name: postgres ? transfer.targetPicker.open : transfer.targetPicker.append, exact: true }).click();
      if (postgres) {
        const targetMapping = page.getByRole('dialog', { name: transfer.title, exact: true });
        await expect(targetMapping).toBeVisible();
        expect(await readNetworkTarget()).toEqual([]);
        await targetMapping.getByRole('button', { name: postgresText.stage, exact: true }).click();
        await page.locator('.postgres-table-tab:visible').getByRole('button', { name: postgresText.preview, exact: true }).click();
        const targetReview = page.getByRole('dialog', { name: postgresText.preview, exact: true });
        await expect(targetReview).toBeVisible();
        expect(await readNetworkTarget()).toEqual([]);
        await targetReview.getByRole('button', { name: postgresText.apply, exact: true }).click();
        await expect(targetReview).toBeHidden();
      } else {
        const append = page.getByRole('dialog', { name: resultInsert.stagedTitle, exact: true });
        await append.getByRole('button', { name: resultInsert.metadata, exact: true }).click();
        await append.getByLabel(resultInsert.timeZone, { exact: true }).fill('+00:00');
        await append.getByRole('button', { name: resultInsert.preview, exact: true }).click();
        await expect(append.getByLabel(resultInsert.sql, { exact: true })).toContainText('INSERT');
        expect(await readNetworkTarget()).toEqual([]);
        await append.getByLabel(resultInsert.confirmation, { exact: true }).fill(database + '.direct_rows');
        await append.getByLabel(resultInsert.acknowledge, { exact: true }).check();
        await append.getByRole('button', { name: resultInsert.apply, exact: true }).click();
        await expect(append.getByRole('status')).toHaveText(resultInsert.committed(3));
        await append.getByRole('button', { name: resultInsert.close, exact: true }).click();
      }
      await expect.poll(readNetworkTarget).toEqual(readTarget().map(row => ({ ...row, id: String(row.id) })));
      await assertStaged();
      if (postgres) await page.locator('[data-workspace-tab-id="checked-clipboard-tab"]').click();
      await expect(group.getByRole('status')).toHaveText(text.filteredSummary(3));
    }

    await filterNotes('批量', false);
    const last = checkbox(bulkIds.at(-1)!);
    await last.check();
    await button(text.collect).click();
    await expect(group.getByRole('status')).toHaveText(text.summary(1, 1));
    await button(text.collectFiltered).click();
    await expect(page.getByText(/筛选结果超过 1000 行/)).toBeVisible();
    await expect(group.getByRole('status')).toHaveText(text.summary(1, 1));
    await expect(last).toBeChecked();

    await page.evaluate(async table => {
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings,
        tabs: settings.tabs.map(tab => tab.id === 'checked-clipboard-tab' ? { ...tab, table } : tab) });
    }, postgres ? '"public"."checked_view"' : 'checked_view');
    await page.reload();
    await checkbox(1).waitFor();
    await filterNotes('原', true);
    await button(text.collectFiltered).click();
    await expect(group.getByRole('status')).toHaveText(text.filteredSummary(3));
    await button(text.copy).click();
    await expect(page.getByRole('menuitem', { name: text.copyValues, exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: text.copyInsert, exact: true })).toHaveCount(0);
    if (before) expect(readFileSync(file)).toEqual(before);
    else if (pg) expect((await pg.query('SELECT count(*)::int AS n FROM checked_copy')).rows).toEqual([{ n: bulkIds.length + 4 }]);
    else expect(Number((await mysql!.query<RowDataPacket[]>('SELECT count(*) AS n FROM checked_copy'))[0][0].n)).toBe(bulkIds.length + 4);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await pg?.end(); await mysql?.end(); }
});
