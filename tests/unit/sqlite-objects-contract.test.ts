import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { publicCommands } from '../../src/shared/commands';
import { validateCommand } from '../../src/shared/validation';
import { bindSqliteTriggerDefinition, bindSqliteViewDefinition, changeSqliteViewDraftColumns, copySqliteViewDefinition, parseSqliteTriggerBinding, sqliteViewDraftQuery, parseSqliteObjectsCreateHeader, buildSqliteObjectsPlan, buildSqliteTriggerBatchPlan, getSqliteObjectsAcknowledgements, assertSqliteObjectsAcknowledgements, sqliteObjectsInspectSchema, sqliteObjectsInspectionSchema, sqliteObjectsPreviewSchema, sqliteObjectsPreviewOutputSchema, sqliteObjectsApplySchema, sqliteObjectsReleaseSchema, sqliteObjectsFactSchema, sqliteObjectsOutcomeSchema, sqliteObjectsLimits, type SqliteObjectsInspectOutput } from '../../src/shared/sqliteObjects';

const target = { connectionId: 'owned', database: 'main' as const, kind: 'view' as const, name: 'owned_view' };
/** 只验证固定构造的原生语义，不冒称utility授权门或真实文件验收。 */
function database(action: (db: DatabaseSync) => void): void { const db = new DatabaseSync(':memory:'); try { action(db); } finally { db.close(); } }
/** 完整目录用于公开合同校验；定义文本不会成为任务持久化回执。 */
function inspection(): SqliteObjectsInspectOutput { return { catalogueId: 'catalogue', target, action: 'replace', exists: true, sourceSql: 'CREATE VIEW owned_view AS SELECT note FROM subject', relatedObjects: [{ type: 'table', name: 'subject', table: 'subject', sql: 'CREATE TABLE subject(note TEXT)' }, { type: 'view', name: 'owned_view', table: 'owned_view', sql: 'CREATE VIEW owned_view AS SELECT note FROM subject' }], attachedTriggers: [], eligibleRelations: [{ name: 'subject', kind: 'table' }, { name: 'owned_view', kind: 'view' }], readOnly: false, expiresAt: '2030-01-01T00:00:00Z' }; }

describe('SQLite视图与触发器公开合同和前缀词法', () => {
  it('跨库视图可以沿用原名，输出列合同明确区分读取、创建验证与删除', () => {
    const sql = "CREATE VIEW [owned_view](name) AS SELECT 'owned_view;name'";
    expect(bindSqliteViewDefinition(sql, 'owned_view', 'owned_view')).toBe(`CREATE VIEW main."owned_view"(name) AS SELECT 'owned_view;name'`);
    const input = { ...target, action: 'replace', taskId: 'inspect' };
    expect(validateCommand('sqlite.objects.inspect', { ...input, readViewColumns: 'required' })).toMatchObject({ readViewColumns: 'required' });
    expect(validateCommand('sqlite.objects.inspect', { ...input, action: 'create', expectedViewColumns: ['name'] })).toMatchObject({ expectedViewColumns: ['name'] });
    expect(sqliteObjectsInspectSchema.safeParse({ ...input, action: 'drop', expectedViewColumns: ['name'] }).success).toBe(false);
    expect(sqliteObjectsInspectSchema.safeParse({ ...input, expectedViewColumns: ['name', 'Name'] }).success).toBe(false);
  });
  it('同步触发器仅改写准确的CREATE及ON名称，保留UPDATE OF和正文', () => {
    const tail = " WHEN NEW.\"ON\" <> 'ON source' BEGIN SELECT 'ON source; END'; END";
    const sql = `CREATE TRIGGER [原触发器] AFTER UPDATE OF "ON", [note] ON main.[源 表]${tail}`;
    const a = { name: '原触发器', table: '源 表' }, b = { name: '新"触发器', table: '目标 表' };
    expect(bindSqliteTriggerDefinition(sql, a, b)).toBe(`CREATE TRIGGER "新""触发器" AFTER UPDATE OF "ON", [note] ON "目标 表"${tail}`);
    expect(parseSqliteTriggerBinding(sql)).toEqual({ ...a, event: 'update', columns: ['ON', 'note'] });
    expect(() => bindSqliteTriggerDefinition(sql, { ...a, table: '其它表' }, b)).toThrow(/来源目录/);
    expect(validateCommand('sqlite.objects.inspect', { ...target, kind: 'trigger', action: 'create', taskId: 'inspect', expectedTriggerTable: '目标 表' }))
      .toHaveProperty('expectedTriggerTable', '目标 表');
    expect(sqliteObjectsInspectSchema.safeParse({ ...target, action: 'create', taskId: 'inspect', expectedTriggerTable: '目标 表' }).success).toBe(false);
  });
  it('触发器批次按原清单推导语句及完整风险确认，拒绝其它连接、视图和重复名称', () => {
    const first = { target: { ...target, kind: 'trigger', name: 'trace' }, action: 'create', expectedTriggerTable: 'left_table',
      sql: 'CREATE TRIGGER trace AFTER INSERT ON left_table BEGIN SELECT 1; END' } as const;
    const second = { target: { ...first.target, name: 'old_trace' }, action: 'drop', expectedTriggerTable: 'right_table' } as const;
    const plan = buildSqliteTriggerBatchPlan([first, second]);
    expect(plan.sql).toEqual([first.sql, 'DROP TRIGGER main."old_trace"']);
    expect(plan.requiredAcknowledgements).toEqual(['definition-effects', 'native-validation', 'dependent-objects', 'drop-object']);
    const output = { ...plan, previewId: 'preview', catalogueId: 'first', target: first.target, action: first.action,
      confirmation: 'main', expiresAt: '2030-01-01T00:00:00Z' };
    expect(sqliteObjectsPreviewOutputSchema.parse(output)).toEqual(output);
    expect(sqliteObjectsPreviewOutputSchema.safeParse({ ...output, requiredAcknowledgements: ['definition-effects'] }).success).toBe(false);
    expect(sqliteObjectsPreviewOutputSchema.safeParse({ ...output, triggers: [...plan.triggers].reverse() }).success).toBe(false);
    expect(() => buildSqliteTriggerBatchPlan([first, { ...second, target: { ...second.target, name: 'TRACE' } }])).toThrow();
    expect(() => buildSqliteTriggerBatchPlan([first, { ...second, target }])).toThrow();
    expect(() => buildSqliteTriggerBatchPlan([first, { ...second, target: { ...second.target, connectionId: 'other' } }])).toThrow();
    expect(() => buildSqliteTriggerBatchPlan([{ ...first, expectedTriggerTable: 'wrong_table' }, second])).toThrow();
    expect(sqliteObjectsPreviewSchema.safeParse({ taskId: 'preview', catalogueId: 'same', additional: [{ catalogueId: 'same' }] }).success).toBe(false);
  });
  it('视图样本从单条同名定义取原查询，保留显式列名及字符串中的分号', () => {
    const sql = 'CREATE VIEW main.owned_view ("列""名", [显示 AS]) /* AS */ AS\nSELECT 1, \';\'; -- 尾注释';
    expect(sqliteViewDraftQuery(sql, target.name)).toEqual({ query: "\nSELECT 1, ';'", columns: ['列"名', '显示 AS'] });
    expect(() => sqliteViewDraftQuery(sql + '\nSELECT 2;', target.name)).toThrow(/只接受一条/);
    expect(() => sqliteViewDraftQuery(sql, 'other')).toThrow(/准确同名/);
    expect(() => sqliteViewDraftQuery('CREATE VIEW owned_view AS DELETE FROM subject', target.name)).toThrow(/需要 SELECT/);
  });
  it('SQLite 视图样本公共命令只接收保存的 main 目标与单条定义草稿', () => {
    const input = { connectionId: target.connectionId, database: target.database, name: target.name, mode: 'rows', sql: 'CREATE VIEW owned_view AS SELECT 1' };
    expect(validateCommand('sqlite.view.inspectQuery', input)).toEqual(input);
    for (const patch of [{ database: 'temp' }, { mode: 'apply' }, { filePath: '/tmp/private' }, { readOnly: false }])
      expect(() => validateCommand('sqlite.view.inspectQuery', { ...input, ...patch })).toThrow();
  });
  it('四命令严格公开边界，定义只进入preview而不是apply或私有authorizer配置', () => {
    const inspect = { ...target, action: 'replace', taskId: 'inspect' }, preview = { catalogueId: 'c', sql: 'CREATE VIEW owned_view AS SELECT 1', taskId: 'preview' }, apply = { previewId: 'p', taskId: 'apply', confirmation: 'main.owned_view', acknowledgements: getSqliteObjectsAcknowledgements(target, 'replace') };
    for (const command of ['sqlite.objects.inspect', 'sqlite.objects.preview', 'sqlite.objects.apply', 'sqlite.objects.release'] as const) expect(publicCommands[command]).toBe(true); expect(validateCommand('sqlite.objects.inspect', inspect)).toEqual(inspect); expect(validateCommand('sqlite.objects.preview', preview)).toEqual(preview); expect(validateCommand('sqlite.objects.apply', apply)).toEqual(apply); expect(validateCommand('sqlite.objects.release', { catalogueId: 'c' })).toEqual({ catalogueId: 'c' });
    for (const key of ['sql', 'filePath', 'profile', 'createGuard', 'allowedRelations', 'operationId', 'recordObjectsFact', 'assertCurrent']) expect(sqliteObjectsApplySchema.safeParse({ ...apply, [key]: 'private' }).success).toBe(false); expect(sqliteObjectsInspectSchema.safeParse({ ...inspect, database: 'temp' }).success).toBe(false); expect(sqliteObjectsInspectSchema.safeParse({ ...inspect, kind: 'table' }).success).toBe(false); expect(sqliteObjectsReleaseSchema.safeParse({}).success).toBe(false);
  });
  it.each([
    ['/* CREATE TRIGGER fake */ cReAtE\nViEw main.owned_view AS SELECT 1', 'view', 'owned_view'],
    ['CREATE VIEW "main"."引号""🚢" AS SELECT 1', 'view', '引号"🚢'],
    ['CREATE VIEW `main`.`反引号``🚢` AS SELECT 1', 'view', '反引号`🚢'],
    ['CREATE VIEW [main].[括号🚢] AS SELECT 1', 'view', '括号🚢'],
    ["CREATE VIEW 'main'.'单引号''🚢' AS SELECT 1", 'view', "单引号'🚢"],
    ["-- 前缀注释\nCREATE TRIGGER owned_trigger AFTER INSERT ON subject BEGIN SELECT 'END; ON fake; CREATE VIEW other'; END;", 'trigger', 'owned_trigger'],
  ] as const)('有界词法准确读取注释/引用名：%s', (sql, kind, name) => { expect(parseSqliteObjectsCreateHeader(sql)).toEqual({ kind, database: 'main', name }); });
  it.each(['CREATE TEMP VIEW owned_view AS SELECT 1', 'CREATE TEMPORARY TRIGGER owned_view AFTER INSERT ON subject BEGIN SELECT 1; END', 'CREATE VIEW IF NOT EXISTS owned_view AS SELECT 1', 'EXPLAIN CREATE VIEW owned_view AS SELECT 1', 'CREATE TABLE owned_view(x)', 'CREATE OR REPLACE VIEW owned_view AS SELECT 1', 'CREATE VIEW temp.owned_view AS SELECT 1', 'CREATE VIEW "other".owned_view AS SELECT 1', 'CREATE VIEW "unterminated', '/* only comment */'])('拒绝不受支持或不完整的CREATE头：%s', sql => { expect(() => parseSqliteObjectsCreateHeader(sql)).toThrow(); });
  it('正文不通过regex扫描ON/END，CREATE原文逐字节保留，准确名称/种类必须与target一致', () => {
    const sql = "\n/* 前置原文 */CREATE VIEW main.owned_view AS SELECT 'END; ON main.other; DROP TABLE control' AS note; -- 尾注释\n"; expect(buildSqliteObjectsPlan(target, 'create', sql).sql).toEqual([sql]); expect(() => buildSqliteObjectsPlan(target, 'create', 'CREATE VIEW Owned_View AS SELECT 1')).toThrow(); expect(() => buildSqliteObjectsPlan(target, 'create', 'CREATE TRIGGER owned_view AFTER INSERT ON subject BEGIN SELECT 1; END')).toThrow(); expect(() => buildSqliteObjectsPlan(target, 'drop', sql)).toThrow();
  });
  it('目录标记和种类一致，create不存在可获目录，已有对象或重复关联不能假装成创建', () => {
    const value = inspection(); expect(sqliteObjectsInspectionSchema.parse(value)).toEqual(value); expect(sqliteObjectsInspectionSchema.parse({ ...value, action: 'create', exists: false, sourceSql: null }).exists).toBe(false);
    for (const patch of [{ action: 'create' }, { sourceSql: null }, { exists: false }, { sourceSql: '' }, { eligibleRelations: [...value.eligibleRelations, { name: 'SUBJECT', kind: 'table' }] }, { relatedObjects: [...value.relatedObjects, value.relatedObjects[0]] }, { target: { ...target, kind: 'trigger' }, attachedTriggers: [{ name: 'attached', sql: 'CREATE TRIGGER attached AFTER INSERT ON subject BEGIN SELECT 1; END' }] }, { truncated: true }]) expect(sqliteObjectsInspectionSchema.safeParse({ ...value, ...patch }).success).toBe(false);
  });
  it('VIEW替换显式DROP/原文CREATE/准确重建原附属trigger，数据与新触发行为由原生证明', () => database(db => {
    db.exec('CREATE TABLE subject(note TEXT); INSERT INTO subject VALUES(\'原值\'); CREATE VIEW owned_view AS SELECT note FROM subject; CREATE TRIGGER view_insert INSTEAD OF INSERT ON owned_view BEGIN INSERT INTO subject VALUES(new.note); END'); const triggerSql = db.prepare("SELECT sql FROM sqlite_schema WHERE name='view_insert'").get()?.sql as string, next = 'CREATE VIEW main.owned_view AS SELECT note FROM subject WHERE note<>\'隐藏\';', plan = buildSqliteObjectsPlan(target, 'replace', next, [{ name: 'view_insert', sql: triggerSql }]);
    expect(plan.sql).toEqual(['DROP VIEW main."owned_view"', next, triggerSql]); expect(plan.requiredAcknowledgements).toContain('attached-view-triggers'); for (const sql of plan.sql) db.exec(sql); db.exec("INSERT INTO owned_view VALUES('新值')"); expect(db.prepare('SELECT note FROM subject ORDER BY rowid').all()).toEqual([{ note: '原值' }, { note: '新值' }]); expect(db.prepare('SELECT note FROM owned_view ORDER BY note').all()).toHaveLength(2);
  }));
  it('DROP VIEW只有一条语句但仍携准确附属确认，数据表和其它引用定义保留', () => database(db => {
    db.exec('CREATE TABLE subject(note TEXT); INSERT INTO subject VALUES(\'原值\'); CREATE VIEW owned_view AS SELECT note FROM subject; CREATE VIEW dependent AS SELECT note FROM owned_view; CREATE TRIGGER view_insert INSTEAD OF INSERT ON owned_view BEGIN INSERT INTO subject VALUES(new.note); END'); const original = db.prepare("SELECT sql FROM sqlite_schema WHERE name='view_insert'").get()?.sql as string, plan = buildSqliteObjectsPlan(target, 'drop', undefined, [{ name: 'view_insert', sql: original }]); expect(plan.sql).toEqual(['DROP VIEW main."owned_view"']); expect(plan.attachedTriggerCount).toBe(1); expect(plan.requiredAcknowledgements).toContain('attached-view-triggers'); db.exec(plan.sql[0]); expect(db.prepare('SELECT note FROM subject').all()).toEqual([{ note: '原值' }]); expect(db.prepare("SELECT count(*) AS total FROM sqlite_schema WHERE name='view_insert'").get()?.total).toBe(0); expect(db.prepare("SELECT sql FROM sqlite_schema WHERE name='dependent'").get()?.sql).toContain('owned_view'); expect(() => db.prepare('SELECT * FROM dependent').all()).toThrow();
  }));
  it('native存储可canonicalize CREATE前缀；预览仍显示原文，不把存储字节不同误判为写了其它对象', () => database(db => {
    const sql = '/*原文*/ CREATE VIEW main.owned_view AS SELECT 1 AS value; --保留原文'; const plan = buildSqliteObjectsPlan(target, 'create', sql); db.exec(plan.sql[0]); const stored = db.prepare("SELECT sql FROM sqlite_schema WHERE type='view' AND name='owned_view'").get()?.sql; expect(plan.sql[0]).toBe(sql); expect(stored).not.toBe(sql); expect(db.prepare('SELECT value FROM owned_view').get()?.value).toBe(1);
  }));
  it.each([['create', []], ['replace', [{ name: 'attached', sql: 'CREATE TRIGGER attached INSTEAD OF INSERT ON owned_view BEGIN SELECT 1; END' }]], ['drop', [{ name: 'attached', sql: 'CREATE TRIGGER attached INSTEAD OF INSERT ON owned_view BEGIN SELECT 1; END' }]]] as const)('%s用途的附属数量和固定确认完整，不接受少项/重复/未知项', (action, attached) => {
    const plan = buildSqliteObjectsPlan(target, action, action === 'drop' ? undefined : 'CREATE VIEW owned_view AS SELECT 1', attached), required = getSqliteObjectsAcknowledgements(target, action, attached.length); expect(() => assertSqliteObjectsAcknowledgements(target, action, attached.length, [...required].reverse())).not.toThrow(); expect(() => assertSqliteObjectsAcknowledgements(target, action, attached.length, required.slice(0, -1))).toThrow();
    const preview = { previewId: 'p', catalogueId: 'c', target, action, ...plan, confirmation: 'main.owned_view', expiresAt: '2030-01-01T00:00:00Z' }; expect(sqliteObjectsPreviewOutputSchema.parse(preview)).toEqual(preview); for (const patch of [{ attachedTriggerCount: attached.length ? 0 : 1 }, { requiredAcknowledgements: required.slice(0, -1) }, { requiredAcknowledgements: [...required, required[0]] }, { confirmation: 'main.other' }, { sql: [] }]) expect(sqliteObjectsPreviewOutputSchema.safeParse({ ...preview, ...patch }).success).toBe(false);
  });
  it('预算在访问器/巨型定义深复制前执行，不读取getter，不存用户正文为事实', () => {
    const getter = vi.fn(() => 'CREATE VIEW owned_view AS SELECT 1'), input = { catalogueId: 'c', taskId: 'preview' }; Object.defineProperty(input, 'sql', { enumerable: true, get: getter }); expect(sqliteObjectsPreviewSchema.safeParse(input).success).toBe(false); expect(getter).not.toHaveBeenCalled(); expect(sqliteObjectsPreviewSchema.safeParse({ catalogueId: 'c', taskId: 'preview', sql: '🚢'.repeat(sqliteObjectsLimits.ddlBytes / 4) }).success).toBe(false);
    const fact = { operationId: 'operation', target, action: 'create', phase: 'committed', requestedStatements: 1, completedStatements: 1, commitMayHaveBeenSent: true, commitAcknowledged: true, rollbackAcknowledged: false }; expect(sqliteObjectsFactSchema.safeParse({ ...fact, sql: 'CREATE VIEW owned_view AS SELECT 1' }).success).toBe(false); expect(sqliteObjectsOutcomeSchema.safeParse({ operationId: 'operation', target, action: 'drop', outcome: 'committed', fact, message: '伪删对象', definitionVerified: true }).success).toBe(false);
  });
  it('preview细化面对dirty目标或附属数量仍以safeParse失败返回，不越过校验器直接throw', () => {
    const value = { previewId: 'p', catalogueId: 'c', target, action: 'create' as const, ...buildSqliteObjectsPlan(target, 'create', 'CREATE VIEW owned_view AS SELECT 1'), confirmation: 'main.owned_view', expiresAt: '2030-01-01T00:00:00Z' };
    for (const patch of [{ target: { ...target, name: '' }, confirmation: 'main.' }, { attachedTriggerCount: -1 }, { attachedTriggerCount: sqliteObjectsLimits.attachedTriggers + 1 }]) { let accepted: boolean | undefined; expect(() => { accepted = sqliteObjectsPreviewOutputSchema.safeParse({ ...value, ...patch }).success; }).not.toThrow(); expect(accepted).toBe(false); }
  });
});


describe('SQLite 视图复制', () => {
  it('只改写准确目标，保留 CTE、显式列名、查询原文和注释', () => {
    const prefix = '/* 前置 */ CREATE VIEW ';
    const body = ' ([值]) AS WITH c(x) AS (VALUES (\'原.视图;正文\')) SELECT x FROM c; -- 尾注释';
    const source = prefix + '[main] /* 限定 */ . [原.视图]' + body;
    const copied = copySqliteViewDefinition(source, '原.视图', '副本"🚢');
    expect(copied).toBe(prefix + 'main."副本""🚢"' + body);
    database(db => {
      db.exec(source);
      db.exec(copied);
      expect(db.prepare('SELECT * FROM main."副本""🚢"').get()).toEqual({ 值: '原.视图;正文' });
      expect(db.prepare('SELECT * FROM main."原.视图"').get()).toEqual({ 值: '原.视图;正文' });
    });
  });

  it('拒绝 ASCII 同名、源身份不符、临时对象及批量 SQL', () => {
    const source = 'CREATE VIEW owned_view AS SELECT 1';
    expect(() => copySqliteViewDefinition(source, 'owned_view', 'OWNED_VIEW')).toThrow('不同的名称');
    expect(() => copySqliteViewDefinition(source, 'another', 'copy')).toThrow('准确同名');
    expect(() => copySqliteViewDefinition(source, 'owned_view', 'sqlite_system')).toThrow();
    expect(() => copySqliteViewDefinition('CREATE TEMP VIEW owned_view AS SELECT 1', 'owned_view', 'copy')).toThrow();
    expect(() => copySqliteViewDefinition(source + '; DROP VIEW owned_view;', 'owned_view', 'copy')).toThrow('只接受一条');
  });
});

describe('SQLite 视图列清单编辑', () => {
  it('同数量替换只修改所选标识符，保留其余拼写、注释和查询', () => {
    const sql = "/*头*/ CREATE VIEW main.[v] ([old], /* 中 */ '另一列')AS VALUES (1, 2); -- 尾";
    const updated = changeSqliteViewDraftColumns(sql, 'v', ['新"列,甲', '另一列']);
    expect(updated).toBe(sql.replace('[old]', '"新""列,甲"'));
    expect(sqliteViewDraftQuery(updated, 'v').columns).toEqual(['新"列,甲', '另一列']);
    expect(changeSqliteViewDraftColumns(updated, 'v', [])).toBe('/*头*/ CREATE VIEW main.[v]  AS VALUES (1, 2); -- 尾');
  });

  it('把新列清单加在准确目标之后，保留其后的原注释', () => {
    const sql = 'CREATE VIEW `v`/* 列尾 */ AS SELECT 1;';
    expect(changeSqliteViewDraftColumns(sql, 'v', ['x'.repeat(65)]))
      .toBe('CREATE VIEW `v` ("' + 'x'.repeat(65) + '")/* 列尾 */ AS SELECT 1;');
  });

  it('拒绝多条、目标不符、无效名称及 SQLite 同名折叠', () => {
    const sql = 'CREATE VIEW main.v AS SELECT 1;';
    expect(() => changeSqliteViewDraftColumns(sql + 'SELECT 2;', 'v', ['a'])).toThrow('只接受一条');
    expect(() => changeSqliteViewDraftColumns(sql, 'other', ['a'])).toThrow('准确同名');
    expect(() => changeSqliteViewDraftColumns(sql, 'v', ['a', 'A'])).toThrow('输出列名重复');
    expect(() => changeSqliteViewDraftColumns(sql, 'v', [''])).toThrow('第 1 个列名');
    expect(changeSqliteViewDraftColumns(sql, 'v', ['Ä', 'ä'])).toContain('"Ä", "ä"');
  });
});
