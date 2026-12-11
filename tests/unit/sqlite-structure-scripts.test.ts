import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { SqliteStructureScripts, sqliteStructureScript } from '../../src/main/sqliteStructureScripts';
import { validateCommand } from '../../src/shared/validation';

it('另存只接收原预览编号，拒绝正文与文件路径替换', () => {
  const request = { previewId: '3b5af107-d142-487a-8a58-8ae04b10e52a' };
  expect(validateCommand('sqlite.structureCompare.exportSql', request)).toEqual(request);
  for (const field of ['sql', 'filePath', 'connectionId']) {
    expect(() => validateCommand('sqlite.structureCompare.exportSql', { ...request, [field]: '额外数据' })).toThrow();
  }
});

it('跨窗口、原预览撤销、同类新预览均无法借旧编号导出', () => {
  const scripts = new SqliteStructureScripts(), document = {}, other = {};
  const sql = ['ALTER TABLE main.stock ADD COLUMN note TEXT'];
  let current = true;
  scripts.remember(document, 'columns', { previewId: 'first', sql }, () => { if (!current) throw Error('原能力撤销'); });
  expect(() => scripts.read(other, 'first')).toThrow('已过期或变更');
  expect(scripts.read(document, 'first').sql).toEqual(sql);
  current = false;
  expect(() => scripts.read(document, 'first')).toThrow('已过期或变更');
  scripts.remember(document, 'columns', { previewId: 'second', sql }, () => {});
  scripts.remember(document, 'columns', { previewId: 'third', sql: ['ALTER TABLE main.stock ADD COLUMN tested TEXT'] }, () => {});
  expect(() => scripts.read(document, 'second')).toThrow('已过期或变更');
  expect(scripts.read(document, 'third').kind).toBe('columns');
});

it('原生脚本保留触发器和引号，末尾行注释不会吞掉下一语句的分号', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(sqliteStructureScript('objects', [
      'CREATE TABLE main.stock(id INTEGER PRIMARY KEY, note TEXT) -- 汉字',
      `CREATE TRIGGER main."留档" AFTER INSERT ON stock BEGIN
        UPDATE stock SET note='值; 原引号''保持' WHERE id=NEW.id;
      END -- 保留原注释`,
    ]));
    db.exec('INSERT INTO stock(id) VALUES(4)');
    expect(db.prepare('SELECT id,note FROM stock').get()).toEqual({ id: 4, note: "值; 原引号'保持" });
    expect(db.isTransaction).toBe(false);
  } finally { db.close(); }
});

it('重建审阅稿逐行保留计划，包括有换行的原值及参数占位，执行时没有任何可写语句', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE stock(id INTEGER PRIMARY KEY)');
    const script = sqliteStructureScript('rebuild', ['DROP TABLE main.stock', "INSERT INTO stock SELECT ?1, 'a\nb'"]);
    expect(script).toContain("-- INSERT INTO stock SELECT ?1, 'a\n-- b'");
    db.exec(script);
    expect(db.prepare('SELECT count(*) AS total FROM stock').get()).toEqual({ total: 0 });
  } finally { db.close(); }
});

it('含触发器的补建预览导出为审阅稿，保留多种换行的正文', () => {
  const scripts = new SqliteStructureScripts(), document = {};
  const sql = ['CREATE TABLE main.stock(id INTEGER PRIMARY KEY)',
    'CREATE TRIGGER stock_create AFTER INSERT ON stock BEGIN\r\nSELECT NEW.id;\rEND'];
  scripts.remember(document, 'create', { previewId: 'copy', sql, triggerCount: 1 }, () => {});
  const plan = scripts.read(document, 'copy');
  expect(plan.reviewOnly).toBe(true);
  const script = sqliteStructureScript(plan.kind, plan.sql, plan.reviewOnly);
  expect(script).toContain('-- CREATE TRIGGER stock_create AFTER INSERT ON stock BEGIN\r\n-- SELECT NEW.id;\r-- END');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(script);
    expect(db.prepare('SELECT name FROM sqlite_schema').all()).toEqual([]);
  } finally { db.close(); }
});

it('联合补建视图的导出保留完整定义，执行审阅稿时不创建对象', () => {
  const scripts = new SqliteStructureScripts(), document = {};
  const sql = ['CREATE TABLE main.stock(id INTEGER PRIMARY KEY)', 'CREATE VIEW main.stock_view AS\nSELECT id FROM stock'];
  scripts.remember(document, 'create', { previewId: 'copy', sql, views: ['stock_view'] }, () => {});
  const plan = scripts.read(document, 'copy');
  expect(plan.reviewOnly).toBe(true);
  const script = sqliteStructureScript(plan.kind, plan.sql, plan.reviewOnly);
  expect(script).toContain('-- CREATE VIEW main.stock_view AS\n-- SELECT id FROM stock');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(script);
    expect(db.prepare('SELECT name FROM sqlite_schema').all()).toEqual([]);
  } finally { db.close(); }
});
