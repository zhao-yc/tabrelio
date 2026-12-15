import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from 'pg';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { parseTabularText } from '../../src/renderer/gridClipboard';
import { postgresTableZh as postgresText } from '../../src/renderer/locales/postgresTable.zh-CN';
import { sqliteTableBrowseZh as sqliteText } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { tableCheckedExportZh as text } from '../../src/renderer/locales/tableCheckedExport.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { readGridMenuClipboard } from './grid-cell-range-clipboard';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(!process.env.DBARK_CHECKED_CLIPBOARD_DIALECT, '仅在独占数据库测试跨页剪贴板');

test('跨页按原页序复制数据与 INSERT SQL，实库重放保留原值类型', async ({}, info) => {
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
  const sqliteSchema = 'CREATE TABLE checked_copy (id INTEGER PRIMARY KEY, note TEXT, amount, payload BLOB, exact_id INTEGER, computed INTEGER GENERATED ALWAYS AS (id + 10) STORED)';
  const file = join(dataDir, 'checked-clipboard.sqlite');
  const network = { host, port, database, user: database, password };
  const profile = { id: '', dialect, name: '跨页复制专项', group: '', color: '#123456', ...network, rememberPassword: false };
  const pg = postgres ? new Client({ ...network, connectionTimeoutMillis: 5000 }) : undefined;
  const mysql = local || postgres ? undefined : await createConnection({ ...network, connectTimeout: 5000 });
  try {
    if (local) {
      const db = new DatabaseSync(file);
      try {
        db.exec(sqliteSchema);
        const insert = db.prepare('INSERT INTO checked_copy (id, note, amount, payload, exact_id) VALUES (?, ?, ?, ?, ?)');
        insert.run(1, '跳过首行', null, null, null);
        insert.run(2, note, amount, new Uint8Array([0, 255]), BigInt(exact));
        insert.run(3, '下一页原值', null, null, null);
      } finally { db.close(); }
      await desktop.evaluate(({ dialog }, path) => {
        const original = dialog.showOpenDialog;
        dialog.showOpenDialog = (async (...args: unknown[]) => {
          dialog.showOpenDialog = original;
          if (!(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite')) throw Error('仅允许本例选择 SQLite 文件');
          return { canceled: false, filePaths: [path] };
        }) as typeof original;
      }, file);
    } else if (pg) {
      await pg.connect();
      await pg.query('CREATE TABLE checked_copy (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, note text, amount numeric(28,12), payload bytea, exact_id bigint, computed bigint GENERATED ALWAYS AS (id + 10) STORED)');
      await pg.query("INSERT INTO checked_copy (id, note, amount, payload, exact_id) OVERRIDING SYSTEM VALUE VALUES (1,'跳过首行',NULL,NULL,NULL),(2,$1,$2,decode('00ff','hex'),$3),(3,'下一页原值',NULL,NULL,NULL)", [note, amount, exact]);
    } else {
      await mysql!.query('CREATE TABLE checked_copy (id bigint PRIMARY KEY, note text, amount decimal(28,12), payload blob, exact_id bigint, computed bigint GENERATED ALWAYS AS (id + 10) STORED) ENGINE=InnoDB');
      await mysql!.execute("INSERT INTO checked_copy (id, note, amount, payload, exact_id) VALUES (1,'跳过首行',NULL,NULL,NULL),(2,?,?,X'00FF',?),(3,'下一页原值',NULL,NULL,NULL)", [note, amount, exact]);
    }
    const before = local ? readFileSync(file) : undefined;
    await page.evaluate(async ({ profile, local, postgres }) => {
      const id = 'checked-clipboard-sqlite';
      const picked = local ? await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id }) : undefined;
      if (local && !picked) throw Error('本例 SQLite 文件未授权');
      const connection = await window.dbark.invoke('connections.save', local ? { id, dialect: 'sqlite', name: '跨页复制专项', group: '', color: '#123456',
        sqlite: { fileToken: picked!.token, readOnly: true, busyTimeoutMs: 1000 } } : profile as ConnectionProfile);
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 2, activeTabId: 'checked-clipboard-tab', tabs: [{
        id: 'checked-clipboard-tab', kind: 'table', title: '跨页复制', connectionId: connection.id, database: profile.database,
        table: postgres ? '"public"."checked_copy"' : 'checked_copy',
      }] });
    }, { profile, local, postgres });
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
    if (before) expect(readFileSync(file)).toEqual(before);
    else if (pg) expect((await pg.query('SELECT count(*)::int AS n FROM checked_copy')).rows).toEqual([{ n: 3 }]);
    else expect(Number((await mysql!.query<RowDataPacket[]>('SELECT count(*) AS n FROM checked_copy'))[0][0].n)).toBe(3);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await pg?.end(); await mysql?.end(); }
});
