import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { readSchemaCompareCatalogue, readSchemaComparisonTarget, readSchemaForeignKeyAvailability } from '../../src/engine/schemaCompare';
import { applySchemaSynchronization, checkSchemaSynchronizationTarget, schemaSynchronizationSql } from '../../src/engine/schemaCompareApply';
import { buildSchemaComparePreview } from '../../src/engine/schemaComparePreview';
import { compareSchemaSnapshots } from '../../src/engine/schemaCompareProjection';
import { schemaCapacityWarningsVerified } from '../../src/engine/schemaCompareCapacity';
import { assertInnoDbCompressionCatalog } from '../../src/engine/schemaCompareRowFormat';
import type { StructureTaskContext } from '../../src/engine/structureDefinition';
import { comparisonSnapshot } from './schema-compare-fixtures';

const target = { connectionId: 'c', database: 'db.with`quote', table: 'table.with`quote' };
const createSql = 'CREATE TABLE `table.with``quote` (`id` int NOT NULL, PRIMARY KEY (`id`)) ENGINE=InnoDB';

/** mysql2 回调协议的只读测试连接；真实 SQL 构造、回调终态和监听器清理由生产读取器承担。 */
function harness(dialect: 'mysql' | 'mariadb' = 'mysql', version = dialect === 'mysql' ? '8.4.11' : '11.4.13-MariaDB') {
  const sent: string[] = [], argumentsByQuery: unknown[][] = [], controller = new AbortController();
  type QueryCallback = (error: Error | null, rows?: unknown, fields?: unknown[]) => void;
  const writes: { alter?: (sql: string) => Error | { warningStatus: number }; warnings?: unknown[] } = {};
  const state = { mode: 'NO_FIELD_OPTIONS,NO_KEY_OPTIONS,ANSI_QUOTES', quoted: 0, charset: 'latin1', collation: 'latin1_swedish_ci', showGipk: 1 as unknown, identifierCase: 0 as unknown, user: '测试用户', uuid: '只用于内部身份', definition: createSql, ddlEffective: true, incompleteNamespace: false, reads: 0, cancelled: false, commands: 0, mutation: false, deny: false, hold: false, pending: undefined as (() => void) | undefined };
  const connection = new EventEmitter();
  const catalogue: { rows: unknown[] } = { rows: [] };
  const nativeStorage: { rows: unknown[] } = { rows: [] };
  const outgoing: { rules: unknown[]; parts: unknown[] } = { rules: [], parts: [] };
  const driver = Object.assign(connection, { threadId: 42, query(sql: string, args: QueryCallback | unknown[], done?: QueryCallback) {
    const callback = typeof args === 'function' ? args : done!;
    sent.push(sql);
    argumentsByQuery.push(Array.isArray(args) ? args : []);
    const respond = () => {
      if (state.deny && sql.startsWith('SHOW CREATE')) return callback(Object.assign(new Error('无权读取完整定义'), { code: 'ER_TABLEACCESS_DENIED_ERROR' }));
      let rows: unknown = [];
      let fields: unknown[] = [];
      if (sql.includes('@@hostname')) rows = [{ sqlMode: state.mode, hostname: '测试主机', port: 3306, serverId: 1, currentUser: state.user, connectionId: 42, identifierCase: state.identifierCase, uuid: state.uuid }];
      else if (sql.startsWith('SET SESSION sql_mode')) state.mode = /'([^']*)'/.exec(sql)![1];
      else if (sql === 'SET SESSION sql_quote_show_create = 1') state.quoted = 1;
      else if (sql.startsWith('SET NAMES')) { state.charset = 'utf8mb4'; state.collation = 'utf8mb4_bin'; }
      else if (sql.includes('AS quoteShowCreate')) rows = [{ sqlMode: state.mode, quoteShowCreate: state.quoted, charset: state.charset, collation: state.collation }];
      else if (sql === 'SELECT @@SESSION.sql_mode AS sqlMode') rows = [{ sqlMode: state.mode }];
      else if (sql.includes('@@server_uuid')) rows = [{ uuid: state.uuid }];
      else if (sql.includes(' AS visible')) rows = [{ visible: state.showGipk }];
      else if (sql.startsWith('SHOW CREATE')) { state.reads++; rows = [{ 'Create Table': state.mutation && state.reads === 2 ? state.definition.replace('int NOT', 'bigint NOT') : state.definition }]; }
      else if (sql.includes('FROM information_schema.SCHEMATA s')) rows = catalogue.rows;
      else if (sql.startsWith('SELECT NAME AS name FROM information_schema.INNODB_')) rows = nativeStorage.rows;
      else if (sql.includes('FROM information_schema.TABLES')) rows = [{ charset: 'utf8mb4', collation: 'utf8mb4_bin' }];
      else if (sql.includes('FROM information_schema.COLUMNS')) rows = [{ name: 'id', nullable: 'NO', extra: '', charset: null, collation: null }];
      else if (sql.includes('FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE BINARY CONSTRAINT_SCHEMA')) rows = outgoing.rules;
      else if (sql.includes('FROM information_schema.KEY_COLUMN_USAGE WHERE BINARY CONSTRAINT_SCHEMA')) rows = outgoing.parts;
      else if (sql.startsWith('SELECT @@version_compile_os')) {
        rows = [{ compileOs: 'Linux', lowerCaseTableNames: 0 }];
        fields = ['compileOs', 'lowerCaseTableNames'].map(name => ({ name }));
      } else if (/FROM information_schema\.(INNODB_FOREIGN(?:_COLS)?|REFERENTIAL_CONSTRAINTS|KEY_COLUMN_USAGE)\b/.test(sql)) {
        fields = [...sql.matchAll(/ AS ([A-Z_]+)\b/g)].map(([, name]) => ({ name }));
        if (state.incompleteNamespace && sql.includes('FROM information_schema.INNODB_FOREIGN ')) rows = [{ ID: 'db/fk', FOR_NAME: 'db/hidden', REF_NAME: 'db/parent', N_COLS: 1, TYPE: 0 }];
      } else if (sql.startsWith('LOCK TABLES ') || sql === 'UNLOCK TABLES' || sql === 'SET SESSION lock_wait_timeout = 10' ||
        sql === 'SET SESSION foreign_key_checks = 1, unique_checks = 1') rows = {};
      else if (sql === 'SELECT @@SESSION.foreign_key_checks AS fk, @@SESSION.unique_checks AS uniqueKeys') rows = [{ fk: 1, uniqueKeys: 1 }];
      else if (sql.startsWith('SHOW WARNINGS LIMIT ')) rows = writes.warnings;
      else if (sql.startsWith('ALTER TABLE') && writes.alter) {
        const receipt = writes.alter(sql);
        if (receipt instanceof Error) return callback(receipt);
        rows = receipt;
      }
      else if (sql.startsWith('ALTER TABLE') && sql.endsWith('DROP FOREIGN KEY `fk`;')) {
        if (state.ddlEffective) state.definition = createSql;
        rows = { warningStatus: 0 };
      }
      else if (!sql.startsWith('SET SESSION show_gipk')) return callback(new Error(`测试遇到未预期 SQL：${sql}`));
      callback(null, rows, fields);
    };
    if (state.hold && sql.startsWith('SHOW CREATE')) state.pending = respond;
    else queueMicrotask(respond);
  } });
  Object.assign(connection, { execute: driver.query });
  const context = { managed: { connection, broken: false, signal: controller.signal, status: { dialect, version } },
    checkCancelled() { if (state.cancelled) throw new Error('比较已取消'); }, report: vi.fn(), commandStarted() { state.commands++; return () => { state.commands--; }; } } as unknown as StructureTaskContext;
  return { context, state, sent, argumentsByQuery, connection, controller, catalogue, nativeStorage, outgoing, writes };
}

describe('比较专用结构读取', () => {
  it('压缩既有表要求原生目录已确认准确名称，压缩新表只核对读取权限', async () => {
    const h = harness('mariadb');
    await expect(assertInnoDbCompressionCatalog(h.context, 'db', ['record'])).resolves.toBeUndefined();
    await expect(assertInnoDbCompressionCatalog(h.context, 'db', ['record'], 'ALTER')).rejects.toThrow('原生压缩目录');
    h.nativeStorage.rows = [{ name: 'db/other' }];
    await expect(assertInnoDbCompressionCatalog(h.context, 'db', ['record'], 'ALTER')).rejects.toThrow('原生压缩目录');
    h.nativeStorage.rows = [{ name: 'db/record' }];
    await expect(assertInnoDbCompressionCatalog(h.context, 'db', ['record'], 'ALTER')).resolves.toBeUndefined();
    expect(h.sent.every(sql => sql.includes('information_schema.INNODB_SYS_TABLES WHERE BINARY NAME IN'))).toBe(true);
  });
  it('只认可精确匹配的 MySQL DECIMAL UNSIGNED 弃用警告，保留数据及其它警告的未知状态', async () => {
    const h = harness(), source = comparisonSnapshot('`amount` decimal(12,2) unsigned'),
      before = comparisonSnapshot('`amount` decimal(12,2)', 'other');
    const report = { ...compareSchemaSnapshots(source, before), snapshotId: 'snapshot', expiresAt: '' };
    const preview = buildSchemaComparePreview(source, before, report, [{ category: 'columns', name: 'amount' }]);
    const deprecated = {
      Level: 'Warning', Code: 1681,
      Message: 'UNSIGNED for decimal and floating point data types is deprecated and support for it will be removed in a future release.',
    };
    h.writes.warnings = [deprecated];
    await expect(schemaCapacityWarningsVerified(h.context, source, preview, 1)).resolves.toBe(true);
    await expect(schemaCapacityWarningsVerified(h.context, source, preview, 2)).resolves.toBe(false);
    h.writes.warnings = [{ ...deprecated, Message: '其它弃用提示' }];
    await expect(schemaCapacityWarningsVerified(h.context, source, preview, 1)).resolves.toBe(false);
    h.writes.warnings = [{ Level: 'Warning', Code: 1265, Message: '发生截断' }];
    await expect(schemaCapacityWarningsVerified(h.context, source, preview, 1)).resolves.toBe(false);
  });
  it('可见对象保留原名及 InnoDB 分类，空库与不可见库分别处理', async () => {
    const h = harness(), scope = { connectionId: target.connectionId, database: target.database };
    await expect(readSchemaCompareCatalogue(h.context, scope)).rejects.toThrow('当前账号无法读取');
    h.catalogue.rows = [{ name: null, kind: null, engine: null }];
    await expect(readSchemaCompareCatalogue(h.context, scope)).resolves.toEqual([]);
    h.catalogue.rows = [{ name: 'View.1', kind: 'VIEW', engine: null }, { name: 'Table.2', kind: 'BASE TABLE', engine: 'InnoDB' }, { name: 'Table.3', kind: 'BASE TABLE', engine: 'MyISAM' }];
    await expect(readSchemaCompareCatalogue(h.context, scope)).resolves.toEqual([
      { name: 'View.1', baseTable: false, innoDB: false, view: true }, { name: 'Table.2', baseTable: true, innoDB: true },
      { name: 'Table.3', baseTable: true, innoDB: false },
    ]);
    expect(h.sent.every(sql => sql.includes(Buffer.from(scope.database).toString('hex')) && !sql.includes(scope.database))).toBe(true);
    h.catalogue.rows = Array(10001).fill({ name: 'x', kind: 'BASE TABLE', engine: 'InnoDB' });
    await expect(readSchemaCompareCatalogue(h.context, scope)).rejects.toThrow('超过 10000');
    expect(h.state.commands).toBe(0);
  });
  it('按候选占名读取时绑定原名并保留库可见性检查', async () => {
    const h = harness(), occupiedNames = ['备份 A', "引号'表"];
    h.catalogue.rows = [{ name: '备份 a', kind: 'BASE TABLE', engine: 'InnoDB' }];
    await expect(readSchemaCompareCatalogue(h.context, { connectionId: target.connectionId, database: target.database, occupiedNames }))
      .resolves.toEqual([{ name: '备份 a', baseTable: true, innoDB: true }]);
    expect(h.sent[0]).toMatch(/LEFT JOIN .* AND BINARY LOWER\(t.TABLE_NAME\) IN \(BINARY LOWER\(\?\), BINARY LOWER\(\?\)\)/);
    expect(h.argumentsByQuery[0]).toEqual(occupiedNames);
  });
  it.each(['mysql', 'mariadb'] as const)('%s 服务器命名空间标识不含账号或保存连接编号，字段/索引规则不受表名模式替代', async dialect => {
    const a = harness(dialect), b = harness(dialect); b.state.user = '另一账号'; b.state.identifierCase = 2;
    const source = await readSchemaComparisonTarget(a.context, target), other = await readSchemaComparisonTarget(b.context, { ...target, connectionId: '另一保存连接' });
    expect(source.identity).not.toBe(other.identity); expect(source.namespace?.serverIdentity).toBe(other.namespace?.serverIdentity); expect(other.namespace?.identifierCase).toBe(2);
    expect(JSON.stringify(source.namespace)).not.toContain('另一账号'); expect(JSON.stringify(source.namespace)).not.toContain('测试主机');
  });
  it.each([undefined, '', 3, false])('命名空间模式 %s 无法确认时拒绝比较，不默认为大小写敏感', async mode => {
    const h = harness(); h.state.identifierCase = mode;
    await expect(readSchemaComparisonTarget(h.context, target)).rejects.toThrow('命名空间身份'); expect(h.state.commands).toBe(0);
  });
  it.each(['mysql', 'mariadb'] as const)('在 %s 独立短会话规范原定义并双读核验，SQL 不包含 DDL 或数据读取', async dialect => {
    const h = harness(dialect), result = await readSchemaComparisonTarget(h.context, target);
    expect(result.target).toEqual(target); expect(result.source).toBe(createSql); expect(h.state.reads).toBe(2); expect(h.state.commands).toBe(0);
    expect(result.originalMode).toBe('NO_FIELD_OPTIONS,NO_KEY_OPTIONS,ANSI_QUOTES'); expect(result.normalizedMode).toBe('ANSI_QUOTES');
    expect(result.context.mode.ansiQuotes).toBe(true);
    expect(h.sent.filter(sql => sql.startsWith('SHOW CREATE'))).toEqual(Array(2).fill('SHOW CREATE TABLE `db.with``quote`.`table.with``quote`'));
    expect(h.sent.every(sql => /^(SELECT |SET SESSION |SET NAMES |SHOW CREATE TABLE )/.test(sql))).toBe(true);
    expect(h.sent.join('\n')).not.toMatch(/\b(?:ALTER|DROP|INSERT|DELETE|UPDATE|GRANT)\b/);
    expect(h.sent.some(sql => sql.includes('show_gipk'))).toBe(dialect === 'mysql'); expect(h.connection.listenerCount('error')).toBe(0);
  });
  it('目录名称使用 UTF-8 十六进制而不拼接字符串字面量', async () => {
    const h = harness(); await readSchemaComparisonTarget(h.context, target);
    const directorySql = h.sent.find(sql => sql.includes('FROM information_schema.COLUMNS'))!;
    expect(directorySql).toContain(Buffer.from(target.database).toString('hex')); expect(directorySql).toContain(Buffer.from(target.table).toString('hex'));
    expect(directorySql).not.toContain(`'${target.database}'`);
  });
  it('逻辑目录为空但原生目录仍有外键时，不推断名称可用', async () => {
    const h = harness();
    expect(await readSchemaForeignKeyAvailability(h.context, 'db', ['fk'])).toEqual({ fk: 'available' });
    h.state.incompleteNamespace = true;
    expect(await readSchemaForeignKeyAvailability(h.context, 'db', ['fk'])).toBeUndefined();
  });
  it.each([true, false])('删除外键后以完整定义验证实际缺席（服务器执行变更 %s）', async ddlEffective => {
    const subject = harness(); subject.state.mode = 'STRICT_TRANS_TABLES'; subject.state.ddlEffective = ddlEffective;
    const source = await readSchemaComparisonTarget(subject.context, target);
    subject.state.definition = createSql.replace(') ENGINE', ', CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `parent` (`id`)) ENGINE');
    const before = await readSchemaComparisonTarget(subject.context, target);
    const report = { ...compareSchemaSnapshots(source, before), snapshotId: 'snapshot', expiresAt: new Date().toISOString() };
    const preview = buildSchemaComparePreview(source, before, report, [{ category: 'foreignKeys', name: 'fk' }]);
    const ddl = schemaSynchronizationSql(before, report, preview);
    expect(ddl).toContain('DROP FOREIGN KEY `fk`');
    const submitted = vi.fn();
    expect(await applySchemaSynchronization(subject.context, source, before, preview, ddl!, submitted, vi.fn())).toMatchObject({
      status: ddlEffective ? 'verified' : 'unverified', changed: ddlEffective ? 1 : 0, warningCount: 0,
    });
    expect(submitted).toHaveBeenCalledOnce();
  });
  it('外键动作必须与两套目录一致，证明丢失或动作变化时停止已预览的删除', async () => {
    const subject = harness('mysql', '8.4.13');
    subject.state.mode = 'STRICT_TRANS_TABLES';
    const source = await readSchemaComparisonTarget(subject.context, target);
    subject.state.definition = createSql.replace(') ENGINE', ', CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `parent` (`id`)) ENGINE');
    const identity = { CONSTRAINT_SCHEMA: target.database, TABLE_NAME: target.table, CONSTRAINT_NAME: 'fk' };
    const rule = { ...identity, UNIQUE_CONSTRAINT_SCHEMA: target.database, REFERENCED_TABLE_NAME: 'parent',
      UNIQUE_CONSTRAINT_NAME: 'PRIMARY', MATCH_OPTION: 'NONE', UPDATE_RULE: 'NO ACTION', DELETE_RULE: 'NO ACTION' };
    const part = { ...identity, TABLE_SCHEMA: target.database, COLUMN_NAME: 'id', REFERENCED_COLUMN_NAME: 'id',
      REFERENCED_TABLE_SCHEMA: target.database, REFERENCED_TABLE_NAME: 'parent', ORDINAL_POSITION: 1, POSITION_IN_UNIQUE_CONSTRAINT: 1 };
    subject.outgoing.rules = [rule];
    const incomplete = await readSchemaComparisonTarget(subject.context, target);
    expect(compareSchemaSnapshots(source, incomplete).rows.find(row => row.name === 'fk')?.status).toBe('unknown');
    subject.outgoing.parts = [part];
    const before = await readSchemaComparisonTarget(subject.context, target);
    const report = { ...compareSchemaSnapshots(source, before), snapshotId: 'snapshot', expiresAt: '' };
    const preview = buildSchemaComparePreview(source, before, report, [{ category: 'foreignKeys', name: 'fk' }]);
    expect(preview.statements).toMatchObject([{ category: 'foreignKeys', name: 'fk', destructive: true }]);
    subject.outgoing.rules = [{ ...rule, UPDATE_RULE: 'CASCADE' }];
    await expect(checkSchemaSynchronizationTarget(subject.context, source, before, preview)).rejects.toThrow('目标表外键目录已变化');
    subject.outgoing.rules = [rule];
    subject.outgoing.parts = [];
    await expect(checkSchemaSynchronizationTarget(subject.context, source, before, preview)).rejects.toThrow('源定义与外键目录数量不一致');
    expect(subject.sent.some(sql => sql.startsWith('ALTER TABLE'))).toBe(false);
  });
  it.each([false, true])('同名外键失败时保留最后一份有效定义（恢复原名时失败 %s）', async failOnRestore => {
    const h = harness(), table = { ...target, database: 'db' };
    h.state.mode = 'STRICT_TRANS_TABLES';
    const definition = (name: string, parent: string) => createSql.replace(') ENGINE',
      ', CONSTRAINT `' + name + '` FOREIGN KEY (`id`) REFERENCES `' + parent + '` (`id`)) ENGINE');
    h.state.definition = definition('fk_order', 'new_parent');
    const source = await readSchemaComparisonTarget(h.context, table);
    h.state.definition = definition('fk_order', 'old_parent');
    const before = await readSchemaComparisonTarget(h.context, table);
    const report = { ...compareSchemaSnapshots(source, before), snapshotId: 'snapshot', expiresAt: '' };
    const preview = buildSchemaComparePreview(source, before, report, [{ category: 'foreignKeys', name: 'fk_order' }]);
    const ddl = schemaSynchronizationSql(before, report, preview);
    expect(ddl).toBeDefined();
    const temporaryName = preview.statements[0].foreignKeyReplacement!.temporaryName;
    h.writes.alter = sql => {
      if (sql.includes('ADD CONSTRAINT `' + temporaryName + '`')) {
        if (!failOnRestore) return Object.assign(new Error('测试模拟存量数据未满足外键'), { errno: 1452, sqlState: '23000' });
        h.state.definition = definition(temporaryName, 'new_parent');
        return { warningStatus: 0 };
      }
      return Object.assign(new Error('测试模拟恢复原名时名称已被占用'), { code: 'ER_FK_DUP_NAME', errno: 1826 });
    };
    const submitted = vi.fn();
    expect(await applySchemaSynchronization(h.context, source, before, preview, ddl!, submitted, vi.fn())).toMatchObject({
      status: failOnRestore ? 'unverified' : 'rejected',
      message: expect.stringContaining(failOnRestore ? temporaryName : '原外键定义保留'),
    });
    expect(h.state.definition).toBe(failOnRestore ? definition(temporaryName, 'new_parent') : definition('fk_order', 'old_parent'));
    expect(submitted).toHaveBeenCalledTimes(failOnRestore ? 2 : 1);
    expect(h.sent.filter(sql => sql.startsWith('ALTER TABLE'))).toHaveLength(failOnRestore ? 2 : 1);
    expect(h.sent.find(sql => sql.startsWith('LOCK TABLES'))).toContain('`db`.`new_parent` READ, `db`.`old_parent` READ');
    expect(h.sent.at(-1)).toBe('UNLOCK TABLES');
  });
  it('MySQL GIPK 开关不能证明开启则拒绝比较，不把隐藏主键报为相同', async () => {
    const h = harness(); h.state.showGipk = 0;
    await expect(readSchemaComparisonTarget(h.context, target)).rejects.toThrow('生成不可见主键'); expect(h.state.reads).toBe(0);
  });
  it('MySQL 未知版本拒绝推断，旧版不查询不存在的 GIPK 变量', async () => {
    const unknown = harness('mysql', '不可信版本'); await expect(readSchemaComparisonTarget(unknown.context, target)).rejects.toThrow('版本'); expect(unknown.sent).toHaveLength(0);
    const old = harness('mysql', '5.7.44-log'); await readSchemaComparisonTarget(old.context, target); expect(old.sent.some(sql => sql.includes('show_gipk'))).toBe(false);
  });
  it('并发结构变化拒绝快照，目录权限失败不降级到启发式比较', async () => {
    const changed = harness(); changed.state.mutation = true; await expect(readSchemaComparisonTarget(changed.context, target)).rejects.toThrow('表定义已变化');
    const denied = harness(); denied.state.deny = true; await expect(readSchemaComparisonTarget(denied.context, target)).rejects.toThrow('无权读取完整定义'); expect(denied.state.reads).toBe(0);
  });
  it('预先取消不发送查询，读取间取消不启动下一条命令', async () => {
    const h = harness(); h.state.cancelled = true; await expect(readSchemaComparisonTarget(h.context, target)).rejects.toThrow('已取消'); expect(h.sent).toHaveLength(0);
    const during = harness(); during.state.hold = true;
    const result = readSchemaComparisonTarget(during.context, target); const settled = vi.fn(); void result.then(settled, settled);
    await vi.waitFor(() => expect(during.state.pending).toBeTypeOf('function'));
    during.state.cancelled = true; await Promise.resolve(); expect(settled).not.toHaveBeenCalled(); expect(during.state.commands).toBe(1);
    during.state.pending!(); await expect(result).rejects.toThrow('已取消'); expect(during.state.commands).toBe(0); expect(during.sent.at(-1)).toMatch(/^SHOW CREATE/);
  });
  it('连接中止清理未完成命令，迟到回调不会回报成功或重复结束', async () => {
    const h = harness(); h.state.hold = true; const result = readSchemaComparisonTarget(h.context, target);
    await vi.waitFor(() => expect(h.state.pending).toBeTypeOf('function'));
    h.controller.abort(); await expect(result).rejects.toThrow('本地结构连接已中止'); expect(h.state.commands).toBe(0); expect(h.connection.listenerCount('error')).toBe(0);
    h.state.pending!(); await Promise.resolve(); expect(h.state.commands).toBe(0);
  });
  it('验证不可信表身份；额外属性不能进入读结构 SQL', async () => {
    const h = harness(); await expect(readSchemaComparisonTarget(h.context, { ...target, password: '禁止凭据' } as typeof target)).rejects.toThrow(); expect(h.sent).toHaveLength(0);
    await expect(readSchemaComparisonTarget(h.context, { ...target, table: '其它表' })).rejects.toThrow('身份与请求不一致');
  });
});
