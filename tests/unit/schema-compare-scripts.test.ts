import { describe, expect, it, vi } from 'vitest';
import { SchemaCompareTasks } from '../../src/engine/schemaCompareTasks';
import { mysqlStructureScript } from '../../src/engine/schemaCompareScript';
import { schemaCompareLimits } from '../../src/shared/schemaCompare';
import { validateCommand } from '../../src/shared/validation';
import { comparisonSnapshot } from './schema-compare-fixtures';

function fixture() {
  let now = Date.now();
  const write = vi.fn(async () => { throw Error('只读导出不能执行 ALTER'); });
  const tasks = new SchemaCompareTasks({
    read: async endpoint => {
      const source = endpoint.connectionId === 'source';
      const snapshot = comparisonSnapshot(source ? '`id` int, `extra` int DEFAULT 7' : '`id` int', endpoint.table, endpoint.database);
      return { ...snapshot, target: endpoint, namespace: { serverIdentity: endpoint.connectionId, identifierCase: 0 },
        originalMode: 'NO_BACKSLASH_ESCAPES,STRICT_TRANS_TABLES', normalizedMode: 'NO_BACKSLASH_ESCAPES,STRICT_TRANS_TABLES' };
    },
    cancel: async () => undefined, write, writeBatch: write,
  }, () => undefined, () => now);
  const target = { connectionId: 'target', database: '目`标' };
  async function preview(table: string) {
    const { snapshotId } = await tasks.compare({ taskId: table, source: { connectionId: 'source', database: '源', table }, target: { ...target, table } }, 7, 'window');
    const plan = tasks.preview({ snapshotId, selections: [{ category: 'columns', name: 'extra' }] }, 7, 'window').synchronization!;
    return { token: { snapshotId, previewId: plan.previewId }, sql: plan.sql };
  }
  return { tasks, write, preview, target, advance: (ms: number) => { now += ms; } };
}

describe('MySQL／MariaDB 结构同步脚本', () => {
  it('从所属文档读取原计划，可重复导出且过期、换修订或替换预览后拒绝读取', async () => {
    const { tasks, write, preview, advance } = fixture();
    const { token, sql } = await preview('orders');
    const first = tasks.script(token, 7, 'window');
    expect(first.sql).toContain('USE `目``标`;');
    expect(first.sql).toContain('SET NAMES utf8mb4 COLLATE utf8mb4_bin;');
    expect(first.sql).toContain("SET SESSION sql_mode = 'NO_BACKSLASH_ESCAPES,STRICT_TRANS_TABLES,STRICT_ALL_TABLES,NO_AUTO_VALUE_ON_ZERO';");
    expect(first.sql).not.toContain('innodb_strict_mode');
    expect(first.sql).toContain(sql);
    expect(first.connectionIds).toEqual(['source', 'target']);
    expect(tasks.script(token, 7, 'window')).toEqual(first);
    expect(() => tasks.script(token, 7, 'other')).toThrow('预览已失效');
    expect(() => tasks.script(token, 8, 'window')).toThrow('预览已失效');
    const replacement = tasks.preview({ snapshotId: token.snapshotId, selections: [{ category: 'columns', name: 'extra' }] }, 7, 'window').synchronization!;
    expect(() => tasks.script(token, 7, 'window')).toThrow('预览已失效');
    advance(schemaCompareLimits.snapshotMs);
    expect(() => tasks.script({ ...token, previewId: replacement.previewId }, 7, 'window')).toThrow('预览已失效');
    expect(write).not.toHaveBeenCalled();
  });

  it('批量只接收目标和各表令牌，文件按照已核对的批次顺序保留完整 ALTER', async () => {
    const { tasks, write, preview, target } = fixture();
    const later = await preview('later'), first = await preview('first');
    const batch = { target, plans: [first.token, later.token] };
    expect(validateCommand('schema.compareExportSql', batch)).toEqual(batch);
    expect(() => validateCommand('schema.compareExportSql', { ...batch, path: '/选定.sql' })).toThrow();
    expect(() => validateCommand('schema.compareExportSql', { ...first.token, sql: 'SELECT 1' })).toThrow();
    expect(() => tasks.script({ ...batch, target: { ...target, database: '另一库' } }, 7, 'window')).toThrow('目标库');
    const script = tasks.script(batch, 7, 'window').sql;
    expect(script.endsWith(first.sql + '\n\n' + later.sql + '\n')).toBe(true);
    expect(write).not.toHaveBeenCalled();
  });

  it('MariaDB 脚本显式启用 CHECK 检查并保留同名外键的两条 ALTER', () => {
    const target = comparisonSnapshot('`code` INT');
    target.context = { ...target.context, dialect: 'mariadb' };
    const reference = ' FOREIGN KEY (`code`) REFERENCES `db`.`parent` (`id`)';
    const ddl = 'ALTER TABLE `db`.`t` DROP FOREIGN KEY `fk`, ADD CONSTRAINT `tmp`' + reference + ';\n' +
      'ALTER TABLE `db`.`t` DROP FOREIGN KEY `tmp`, ADD CONSTRAINT `fk`' + reference + ';';
    const script = mysqlStructureScript(target, [ddl], true);
    expect(script).toContain('SET SESSION check_constraint_checks = ON;');
    expect(script).toContain('SET SESSION foreign_key_checks = 1, unique_checks = 1;');
    expect(script).toContain('WHERE @@SESSION.innodb_strict_mode = 0 OR n = 1) AS innodb_strict_mode_checked;');
    expect(script).toContain(ddl);
    expect(script).not.toMatch(/^START TRANSACTION/m);
    expect(() => mysqlStructureScript({ ...target, normalizedMode: 'INVALID MODE' }, [ddl], true)).toThrow('目标 SQL 模式无效');
  });
});
