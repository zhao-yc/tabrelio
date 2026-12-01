import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
const targetDatabase = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
test.skip(!targetDatabase, '需要独占的外键传输目标库');

test('父子表按依赖传输，复用已有父表并补齐循环外键', async ({}, info) => {
  test.setTimeout(60000);
  const sourceDatabase = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const sourcePort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), targetPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDatabase) ||
      targetDatabase !== sourceDatabase + '_copy' || !/^[a-f0-9]{64}$/.test(password) || sourcePort === targetPort ||
      [sourcePort, targetPort].some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDatabase, database, password });
  const observer = await connect(targetPort, targetDatabase);
  try {
    if (dialect === 'mysql') await observer.query('SET SESSION information_schema_stats_expiry = 0');
    const source = await connect(sourcePort, sourceDatabase);
    try {
      await source.query('CREATE TABLE transfer_fk_parent (a int NOT NULL, b int NOT NULL, PRIMARY KEY (a,b)) ENGINE=InnoDB');
      await source.query('CREATE TABLE transfer_fk_child (id int PRIMARY KEY, pa int, pb int, KEY child_pair(pa,pb), ' +
        'CONSTRAINT fk_transfer_pair FOREIGN KEY(pa,pb) REFERENCES ?? . ?? (a,b) ON DELETE SET NULL ON UPDATE CASCADE) ENGINE=InnoDB',
      [sourceDatabase, 'transfer_fk_parent']);
      await source.query('INSERT INTO transfer_fk_parent VALUES (7,9)');
      await source.query('INSERT INTO transfer_fk_child VALUES (1,7,9), (2,NULL,NULL)');
      await source.query('CREATE TABLE transfer_fk_tree (id int PRIMARY KEY, pid int, ' +
        'CONSTRAINT fk_transfer_tree FOREIGN KEY(pid) REFERENCES transfer_fk_tree(id)) ENGINE=InnoDB');
      await source.query('INSERT INTO transfer_fk_tree VALUES (1,NULL), (2,1)');
      await source.query('CREATE TABLE reuse_parent (id int PRIMARY KEY) ENGINE=InnoDB');
      await source.query('INSERT INTO reuse_parent VALUES (7), (8)');
      for (const [table, id] of [['reuse_child', 7], ['reuse_missing', 8]] as const) {
        await source.query('CREATE TABLE ?? (id int PRIMARY KEY, CONSTRAINT ?? FOREIGN KEY(id) REFERENCES reuse_parent(id)) ENGINE=InnoDB',
          [table, 'fk_' + table]);
        await source.query('INSERT INTO ?? VALUES (?)', [table, id]);
      }
      await source.query('CREATE TABLE cycle_alpha (id int AUTO_INCREMENT PRIMARY KEY, beta int, KEY (beta)) ENGINE=InnoDB AUTO_INCREMENT=711');
      await source.query('CREATE TABLE cycle_beta (id int PRIMARY KEY, alpha int, KEY (alpha), ' +
        'CONSTRAINT fk_cycle_beta FOREIGN KEY(alpha) REFERENCES cycle_alpha(id)) ENGINE=InnoDB');
      await source.query('ALTER TABLE cycle_alpha ADD CONSTRAINT fk_cycle_alpha FOREIGN KEY(beta) REFERENCES cycle_beta(id) ON DELETE SET NULL');
      await source.query('CREATE TABLE cycle_leaf (id int PRIMARY KEY, CONSTRAINT fk_cycle_leaf FOREIGN KEY(id) REFERENCES cycle_alpha(id)) ENGINE=InnoDB');
      for (const prefix of ['cycle_data', 'cycle_missing']) {
        await source.query('CREATE TABLE ?? (id int AUTO_INCREMENT PRIMARY KEY, peer int NOT NULL, parent_id int NOT NULL, ' +
          'KEY(peer), KEY(parent_id)) ENGINE=InnoDB AUTO_INCREMENT=801', [prefix + '_a']);
        await source.query('CREATE TABLE ?? (id int PRIMARY KEY, peer int NOT NULL, KEY(peer)) ENGINE=InnoDB', [prefix + '_b']);
        await source.query('INSERT INTO ?? VALUES (1,2,8)', [prefix + '_a']);
        await source.query('INSERT INTO ?? VALUES (2,1)', [prefix + '_b']);
        await source.query('ALTER TABLE ?? ADD CONSTRAINT ?? FOREIGN KEY(peer) REFERENCES ?? (id)', [prefix + '_a', 'fk_' + prefix + '_a', prefix + '_b']);
        await source.query('ALTER TABLE ?? ADD CONSTRAINT ?? FOREIGN KEY(peer) REFERENCES ?? (id)', [prefix + '_b', 'fk_' + prefix + '_b', prefix + '_a']);
      }
      await source.query('ALTER TABLE cycle_missing_a ADD CONSTRAINT fk_cycle_missing_external FOREIGN KEY(parent_id) REFERENCES reuse_parent(id)');
      await source.query('CREATE TABLE cycle_self (id int PRIMARY KEY, peer int NOT NULL, KEY(peer)) ENGINE=InnoDB');
      await source.query('INSERT INTO cycle_self VALUES (1,2),(2,1)');
      await source.query('ALTER TABLE cycle_self ADD CONSTRAINT fk_cycle_self FOREIGN KEY(peer) REFERENCES cycle_self(id)');
      await source.query("CREATE TABLE ordinal_parent (e ENUM('blue','red'), s SET('blue','red'), PRIMARY KEY(e,s)) ENGINE=InnoDB");
      await source.query("CREATE TABLE ordinal_child (id int PRIMARY KEY, e ENUM('red','blue'), s SET('red','blue'), KEY(e,s), " +
        'CONSTRAINT fk_cycle_ordinal FOREIGN KEY(e,s) REFERENCES ordinal_parent(e,s)) ENGINE=InnoDB');
      await source.query("INSERT INTO ordinal_parent VALUES ('blue','blue')");
      await source.query("INSERT INTO ordinal_child VALUES (1,'red','red'), (2,NULL,'blue')");
    } finally { await source.end(); }
    await observer.query('CREATE TABLE name_owner_parent (id int PRIMARY KEY) ENGINE=InnoDB');
    const occupyName = () => observer.query('CREATE TABLE name_owner_child (id int PRIMARY KEY, ' +
      'CONSTRAINT fk_transfer_pair FOREIGN KEY(id) REFERENCES name_owner_parent(id)) ENGINE=InnoDB');

    const profiles: NetworkConnectionProfile[] = [[sourcePort, sourceDatabase, '源库'], [targetPort, targetDatabase, '目标库']].map(([port, database, name]) => ({
      id: '', host: '127.0.0.1', dialect, port: Number(port), name: String(name), database: String(database), user: sourceDatabase,
      password, rememberPassword: false, group: '', color: '#123456',
    }));
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const profile of profiles) result.push((await window.dbark.invoke('connections.save', profile)).id);
      return result;
    }, profiles);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'transfer_fk_child', exact: true }).check();
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const alert = dialog.getByRole('alert');
    const targetName = dialog.getByLabel(transfer.targetTable, { exact: true });
    const assertTargetEmpty = async () => expect((await observer.query("SHOW TABLES LIKE 'transfer_fk_%'"))[0]).toEqual([]);
    await review.click();
    await expect(alert).toContainText('需要同时选择父表 transfer_fk_parent');
    await assertTargetEmpty();
    await dialog.getByRole('checkbox', { name: 'transfer_fk_parent', exact: true }).check();
    await occupyName();
    await review.click();
    await expect(alert).toContainText('目标外键名称已被占用');
    await assertTargetEmpty();
    await observer.query('DROP TABLE name_owner_child');

    const confirm = dialog.getByRole('textbox', { name: transfer.targetHint, exact: true });
    const submit = async () => {
      await confirm.fill(targetDatabase);
      await dialog.getByRole('checkbox', { name: transfer.acknowledge, exact: true }).check();
      await dialog.getByRole('button', { name: transfer.apply, exact: true }).click();
    };
    await review.click();
    await expect(confirm).toBeVisible();
    await occupyName();
    await submit();
    await expect(alert).toContainText('目标外键名称已被占用');
    await assertTargetEmpty();
    await observer.query('DROP TABLE name_owner_child');

    await review.click();
    await expect(confirm).toBeVisible();
    await dialog.getByText(transfer.sql, { exact: true }).click();
    const sql = await dialog.locator('pre').innerText();
    expect(sql.indexOf('CREATE TABLE `' + targetDatabase + '`.`transfer_fk_parent`')).toBe(0);
    expect(sql).toContain('REFERENCES `' + targetDatabase + '`.`transfer_fk_parent`');
    expect(sql).not.toContain(sourceDatabase + '`');
    await submit();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed, { timeout: 20000 });
    expect((await observer.query('SELECT id,pa,pb FROM transfer_fk_child ORDER BY id'))[0])
      .toEqual([{ id: 1, pa: 7, pb: 9 }, { id: 2, pa: null, pb: null }]);
    expect((await observer.query('SELECT UNIQUE_CONSTRAINT_SCHEMA AS parentDatabase, UPDATE_RULE AS onUpdate, DELETE_RULE AS onDelete ' +
      'FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_NAME = ?', [targetDatabase, 'fk_transfer_pair']))[0])
      .toEqual([{ parentDatabase: targetDatabase, onUpdate: 'CASCADE', onDelete: 'SET NULL' }]);
    await expect(observer.query('INSERT INTO transfer_fk_child VALUES (3,7,8)')).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    await dialog.screenshot({ path: info.outputPath('父子表传输回执.png') });

    for (const name of ['transfer_fk_child', 'transfer_fk_parent']) await dialog.getByRole('checkbox', { name, exact: true }).uncheck();
    await dialog.getByRole('checkbox', { name: 'transfer_fk_tree', exact: true }).check();
    expect((await observer.query("SHOW TABLES LIKE 'transfer_fk_tree'"))[0]).toEqual([]);
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('schema');
    await targetName.fill('transfer_tree_archive');
    await review.click();
    await submit();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed);
    expect((await observer.query('SELECT id, pid FROM transfer_tree_archive'))[0]).toEqual([]);
    expect((await observer.query("SHOW TABLES LIKE 'transfer_fk_tree'"))[0]).toEqual([]);
    await expect(observer.query('INSERT INTO transfer_tree_archive VALUES (3,1)')).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });

    await dialog.getByRole('checkbox', { name: 'transfer_fk_tree', exact: true }).uncheck();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('all');
    await dialog.getByRole('checkbox', { name: 'reuse_child', exact: true }).check();
    await targetName.fill('reuse_parent');
    await review.click();
    await expect(alert).toContainText('与未选入批次的父表冲突');
    expect((await observer.query("SHOW TABLES LIKE 'reuse_parent'"))[0]).toEqual([]);
    await targetName.fill('');
    await observer.query('CREATE TABLE reuse_parent (id int unsigned PRIMARY KEY) ENGINE=InnoDB');
    await review.click();
    await expect(alert).toContainText('目标父表 reuse_parent 的引用字段类型或字符集与来源不一致');
    const assertChildAbsent = async () => expect((await observer.query("SHOW TABLES LIKE 'reuse_child'"))[0]).toEqual([]);
    await assertChildAbsent();
    const createParent = async () => {
      // 额外字段和目标已有数据都须保留，子表只绑定引用键。
      await observer.query('CREATE TABLE reuse_parent (id int PRIMARY KEY, note varchar(16)) ENGINE=InnoDB');
      await observer.query("INSERT INTO reuse_parent VALUES (7,'已有记录')");
    };
    await observer.query('DROP TABLE reuse_parent');
    await createParent();
    await review.click();
    await expect(dialog.getByText(transfer.reusedParents(['reuse_parent']), { exact: true })).toBeVisible();
    // 同名同结构的父表重建必须使原预览失效。
    await observer.query('DROP TABLE reuse_parent');
    await createParent();
    await submit();
    await expect(alert).toContainText('现有父表或传输预览已变化');
    await assertChildAbsent();

    await review.click();
    await expect(dialog.getByText(transfer.reusedParents(['reuse_parent']), { exact: true })).toBeVisible();
    await dialog.screenshot({ path: info.outputPath('复用现有父表预览.png') });
    await submit();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed);
    expect((await observer.query('SELECT id FROM reuse_child'))[0]).toEqual([{ id: 7 }]);
    await dialog.getByRole('checkbox', { name: 'reuse_child', exact: true }).uncheck();
    await dialog.getByRole('checkbox', { name: 'reuse_missing', exact: true }).check();
    await review.click();
    await submit();
    await expect(dialog.getByRole('status')).toContainText(transfer.incomplete);
    await expect(dialog.getByRole('status')).toContainText('ER_NO_REFERENCED_ROW_2');
    expect((await observer.query('SELECT id FROM reuse_missing'))[0]).toEqual([]);
    expect((await observer.query('SELECT id, note FROM reuse_parent'))[0]).toEqual([{ id: 7, note: '已有记录' }]);

    await dialog.getByRole('checkbox', { name: 'reuse_missing', exact: true }).uncheck();
    for (const name of ['cycle_beta', 'cycle_leaf', 'cycle_alpha']) await dialog.getByRole('checkbox', { name, exact: true }).check();
    expect((await observer.query("SHOW TABLES LIKE 'cycle_%'"))[0]).toEqual([]);
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('schema');
    await review.click();
    await expect(dialog.getByText(transfer.deferredSteps, { exact: true })).toBeVisible();
    await expect(dialog.getByText(transfer.verifyForeignKeysBeforeCommit, { exact: true })).toHaveCount(0);
    await dialog.getByText(transfer.sql, { exact: true }).click();
    const statements = (await dialog.locator('pre').innerText()).split(';\n\n');
    expect(statements).toHaveLength(5);
    expect(statements.slice(0, 3).every(sql => sql.startsWith('CREATE TABLE'))).toBe(true);
    expect(statements[2]).toContain('CONSTRAINT `fk_cycle_leaf` FOREIGN KEY');
    expect(statements.slice(0, 2).every(sql => !sql.includes('FOREIGN KEY'))).toBe(true);
    expect(statements.slice(3).every(sql => sql.startsWith('ALTER TABLE'))).toBe(true);
    await dialog.screenshot({ path: info.outputPath('循环外键迁移预览.png') });
    await submit();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed, { timeout: 15000 });
    await expect(dialog.getByRole('status').getByText(transfer.foreignKeys.verified, { exact: false })).toHaveCount(2);
    const [rules] = await observer.query('SELECT TABLE_NAME AS child, UNIQUE_CONSTRAINT_SCHEMA AS db, REFERENCED_TABLE_NAME AS parent, DELETE_RULE AS action ' +
      'FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_NAME IN (?,?,?) ORDER BY TABLE_NAME',
    [targetDatabase, 'fk_cycle_alpha', 'fk_cycle_beta', 'fk_cycle_leaf']);
    const restricted = dialect === 'mysql' ? 'NO ACTION' : 'RESTRICT';
    expect(rules).toEqual([
      { child: 'cycle_alpha', db: targetDatabase, parent: 'cycle_beta', action: 'SET NULL' },
      { child: 'cycle_beta', db: targetDatabase, parent: 'cycle_alpha', action: restricted },
      { child: 'cycle_leaf', db: targetDatabase, parent: 'cycle_alpha', action: restricted },
    ]);
    for (const name of ['cycle_alpha', 'cycle_beta', 'cycle_leaf']) expect((await observer.query('SELECT id FROM ??', [name]))[0]).toEqual([]);
    expect((await observer.execute('SELECT CAST(AUTO_INCREMENT AS CHAR) AS value FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME=?',
      [targetDatabase, 'cycle_alpha']))[0]).toEqual([{ value: '711' }]);
    await expect(observer.query('INSERT INTO cycle_beta VALUES (3,42)')).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    await dialog.getByRole('status').screenshot({ path: info.outputPath('循环外键迁移回执.png') });

    for (const name of ['cycle_beta', 'cycle_leaf', 'cycle_alpha']) await dialog.getByRole('checkbox', { name, exact: true }).uncheck();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('all');
    const dataTables = ['cycle_data_b', 'cycle_data_a', 'cycle_self', 'ordinal_child', 'ordinal_parent'];
    for (const name of dataTables) await dialog.getByRole('checkbox', { name, exact: true }).check();
    for (const [from, to] of [['cycle_data_a', 'cycle_archive_a'], ['cycle_data_b', 'cycle_archive_b'], ['cycle_self', 'cycle_archive_self']]) {
      await dialog.getByRole('combobox', { name: transfer.mappingTable, exact: true }).selectOption(from);
      await targetName.fill(to);
    }
    await review.click();
    await expect(dialog.getByText(transfer.verifyForeignKeysBeforeCommit, { exact: true })).toBeVisible();
    await submit();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed, { timeout: 15000 });
    expect((await observer.query('SELECT id,peer FROM cycle_archive_a'))[0]).toEqual([{ id: 1, peer: 2 }]);
    expect((await observer.execute('SELECT CAST(AUTO_INCREMENT AS CHAR) AS value FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME=?',
      [targetDatabase, 'cycle_archive_a']))[0]).toEqual([{ value: '801' }]);
    expect((await observer.query('SELECT id,peer FROM cycle_archive_b'))[0]).toEqual([{ id: 2, peer: 1 }]);
    expect((await observer.query('SELECT id,peer FROM cycle_archive_self ORDER BY id'))[0]).toEqual([{ id: 1, peer: 2 }, { id: 2, peer: 1 }]);
    expect((await observer.query('SELECT TABLE_NAME AS child, REFERENCED_TABLE_NAME AS parent FROM information_schema.REFERENTIAL_CONSTRAINTS ' +
      'WHERE BINARY CONSTRAINT_SCHEMA = BINARY ? AND CONSTRAINT_NAME IN (?,?,?) ORDER BY TABLE_NAME',
    [targetDatabase, 'fk_cycle_data_a', 'fk_cycle_data_b', 'fk_cycle_self']))[0]).toEqual([
      { child: 'cycle_archive_a', parent: 'cycle_archive_b' }, { child: 'cycle_archive_b', parent: 'cycle_archive_a' },
      { child: 'cycle_archive_self', parent: 'cycle_archive_self' },
    ]);
    expect((await observer.query('SELECT id,e,s,CAST(CAST(e AS UNSIGNED) AS CHAR) AS enumId,' +
      'CAST(CAST(s AS UNSIGNED) AS CHAR) AS setId FROM ordinal_child ORDER BY id'))[0]).toEqual([
      { id: 1, e: 'red', s: 'red', enumId: '1', setId: '1' }, { id: 2, e: null, s: 'blue', enumId: null, setId: '2' },
    ]);
    await expect(observer.query('INSERT INTO cycle_archive_self VALUES (3,42)')).rejects.toMatchObject({ code: 'ER_NO_REFERENCED_ROW_2' });
    await dialog.getByRole('status').screenshot({ path: info.outputPath('循环引用数据传输回执.png') });

    for (const name of dataTables) await dialog.getByRole('checkbox', { name, exact: true }).uncheck();
    for (const name of ['cycle_missing_b', 'cycle_missing_a']) await dialog.getByRole('checkbox', { name, exact: true }).check();
    await review.click();
    await expect(dialog.getByText(transfer.reusedParents(['reuse_parent']), { exact: true })).toBeVisible();
    await submit();
    await expect(dialog.getByRole('status')).toContainText('fk_cycle_missing_external 时发现缺少父记录');
    await expect(dialog.getByRole('status')).toContainText('整批数据已回滚');
    for (const name of ['cycle_missing_a', 'cycle_missing_b']) expect((await observer.query('SELECT id FROM ??', [name]))[0]).toEqual([]);
    expect((await observer.query('SELECT id, note FROM reuse_parent'))[0]).toEqual([{ id: 7, note: '已有记录' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await observer.end(); }
});
