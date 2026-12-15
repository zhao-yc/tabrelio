import { describe, expect, it } from 'vitest';
import { buildSchemaComparePreview } from '../../src/engine/schemaComparePreview';
import { schemaSynchronizationSql } from '../../src/engine/schemaCompareApply';
import { compareSchemaSnapshots } from '../../src/engine/schemaCompareProjection';
import { validateCommand } from '../../src/shared/validation';
import { comparisonSnapshot as snapshot } from './schema-compare-fixtures';
import { assertTableCheckExpression } from '../../src/engine/tableCheckDefinition';
import { schemaCompareDefaultEncoding, schemaComparePreviewSchema, schemaCompareRowFormat } from '../../src/shared/schemaCompare';
import { assertInnoDbIndexCapacity } from '../../src/engine/innodbIndexCapacity';
import { readSchemaCompareIndexes } from '../../src/engine/schemaCompareIndexes';
import { structureDocumentOf } from '../../src/engine/structureDefinition';
import { editableColumnType } from '../../src/engine/tableColumnDefinition';
import { schemaColumnCollationChoices } from '../../src/engine/schemaCompareColumnCollation';
import { previewSchemaColumnRenames, schemaRenameFacts, verifySchemaColumnRenames } from '../../src/engine/schemaCompareColumnRenames';
import { restoreSchemaCompareColumnPairs, saveSchemaCompareColumnPairs } from '../../src/renderer/schemaCompareResults';

/** 生成计划必须来自真实原定义，选择只传类别和名称。 */
function preview(source: ReturnType<typeof snapshot>, target: ReturnType<typeof snapshot>, names?: string[]) {
  const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'snapshot', expiresAt: new Date(Date.now() + 120000).toISOString() };
  const selections = report.rows.flatMap(row => row.category !== 'triggers' && (names ? names.includes(row.name) : !['same', 'unknown'].includes(row.status))
    ? [{ category: row.category, name: row.name }] : []);
  return buildSchemaComparePreview(source, target, report, selections);
}
describe('结构比较的保守 SQL 审查稿', () => {
  it('恢复字段属性选择时按本轮类型判断兼容性，已经相同的属性不生成变更', () => {
    const source = snapshot('`new_code` int NOT NULL DEFAULT 42', 'source');
    const current = (definition: string) => {
      const target = snapshot(definition, 'target'), report = compareSchemaSnapshots(source, target);
      return { ...report, snapshotId: 'snapshot', comparisonStamp: 'a'.repeat(64), expiresAt: '', canRenameColumns: true as const,
        renameFacts: schemaRenameFacts(source, target, report.rows) };
    };
    const pairs = [{ source: 'new_code', target: 'old_code' }];
    const saved = saveSchemaCompareColumnPairs({ ids: [], columnPairs: pairs,
      renameAttributes: [{ name: 'new_code', attributes: ['type', 'default', 'nullable'] }] });
    const restored = restoreSchemaCompareColumnPairs(current('`old_code` smallint NOT NULL DEFAULT 7'), saved);
    expect(restored.unavailable).toBeUndefined();
    expect(restored.selection.renameAttributes).toEqual([{ name: 'new_code', attributes: ['type', 'default'] }]);
    expect(restoreSchemaCompareColumnPairs(current('`old_code` varchar(30) DEFAULT \'旧值\''), saved).unavailable).toBe('new_code');
  });
  it('异名字段按原位改名，核对目标定义和索引，拒绝有表达式依赖的目标', () => {
    const source = snapshot('`new_code` int', 'source');
    const target = snapshot("`old_code` varchar(16) NOT NULL DEFAULT '保留', UNIQUE KEY `uq` (`old_code`(8))", 'target');
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    const pairs = [{ source: 'new_code', target: 'old_code' }];
    const build = (right = target) => previewSchemaColumnRenames(source, right, { expiresAt: '' }, pairs);
    const draft = build();
    expect(draft.sql).toBe('ALTER TABLE `db`.`target` RENAME COLUMN `old_code` TO `new_code`,\n  ALGORITHM=INPLACE;');
    const after = snapshot("`new_code` varchar(16) NOT NULL DEFAULT '保留', UNIQUE KEY `uq` (`new_code`(8))", 'target');
    expect(verifySchemaColumnRenames(target, after, draft.statements)).toBe(true);
    expect(verifySchemaColumnRenames(target, { ...after, source: after.source.replace('(8)', '(9)') }, draft.statements)).toBe(false);
    expect(build(snapshot('`old_code` int, `next_code` int GENERATED ALWAYS AS (`old_code` + 1)', 'target')).blocked).toHaveLength(1);
    expect(build(snapshot('`old_code` int, `NEW_CODE` int', 'target')).blocked).toHaveLength(1);
    expect(schemaComparePreviewSchema.safeParse({ snapshotId: 'snapshot', columnPairs: pairs,
      selections: [{ category: 'columns', name: 'new_code' }, { category: 'indexes', name: 'uq' }] }).success).toBe(false);
  });
  it('改名只重述明确选择的属性，回读允许等价默认值并拒绝未勾选的变化', () => {
    const source = snapshot("`new_code` decimal(12,2) NOT NULL DEFAULT '72.50'", 'source');
    const target = snapshot("`old_code` decimal(12,2) DEFAULT 12.00 COMMENT '目标注释', KEY `ix` (`old_code`)", 'target');
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    target.renameForeignKeyColumns = [];
    const pairs = [{ source: 'new_code', target: 'old_code' }];
    const { rows } = compareSchemaSnapshots(source, target);
    const report = { rows, expiresAt: '', renameFacts: schemaRenameFacts(source, target, rows) };
    const selections = [{ category: 'columns', name: 'new_code' }];
    const attributes = [{ name: 'new_code', attributes: ['default', 'nullable'] }] as const;
    expect(schemaComparePreviewSchema.safeParse({ snapshotId: 'snapshot', selections, columnPairs: pairs, renameAttributes: attributes }).success).toBe(true);
    expect(schemaComparePreviewSchema.safeParse({ snapshotId: 'snapshot', selections, renameAttributes: attributes }).success).toBe(false);
    const draft = previewSchemaColumnRenames(source, target, report, pairs, [{ name: 'new_code', attributes: ['default', 'nullable'] }]);
    expect(previewSchemaColumnRenames(source, { ...target, renameForeignKeyColumns: ['old_code'] }, report, pairs,
      [{ name: 'new_code', attributes: ['nullable'] }]).blocked[0].reasons).toContain('MySQL 外键字段改名需独立执行，请取消本表附带属性，改名后重新比较');
    expect(schemaSynchronizationSql(target, report, draft)).toBe("ALTER TABLE `db`.`target` CHANGE COLUMN `old_code` `new_code` decimal(12,2) NOT NULL DEFAULT 72.50 COMMENT '目标注释',\n  ALGORITHM=INPLACE;");
    const after = snapshot("`new_code` decimal(12,2) NOT NULL DEFAULT '72.5' COMMENT '目标注释', KEY `ix` (`new_code`)", 'target');
    expect(verifySchemaColumnRenames(target, after, draft.statements)).toBe(true);
    expect(verifySchemaColumnRenames(target, { ...after, source: after.source.replace('目标注释', '错误注释') }, draft.statements)).toBe(false);
    expect(verifySchemaColumnRenames(target, { ...after, source: after.source.replace('72.5', '72.6') }, draft.statements)).toBe(false);
  });
  it('改名回读允许服务端展开等价编码，同时核对实际字符集和排序规则', () => {
    const source = snapshot("`new_note` varchar(32) NOT NULL COMMENT '来源'", 'source');
    const target = snapshot("`old_note` varchar(32) COLLATE utf8mb4_bin DEFAULT '目标'", 'target');
    target.renameForeignKeyColumns = [];
    const { rows } = compareSchemaSnapshots(source, target);
    const report = { rows, expiresAt: '', renameFacts: schemaRenameFacts(source, target, rows) };
    const draft = previewSchemaColumnRenames(source, target, report, [{ source: 'new_note', target: 'old_note' }],
      [{ name: 'new_note', attributes: ['nullable', 'comment'] }]);
    const after = snapshot("`new_note` varchar(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '目标' COMMENT '来源'", 'target');
    expect(draft.blocked).toEqual([]);
    expect(verifySchemaColumnRenames(target, after, draft.statements)).toBe(true);
    const encodings = [{ name: 'new_note', charset: 'utf8mb4', collation: 'utf8mb4_0900_ai_ci' }];
    expect(verifySchemaColumnRenames(target, { ...after, encodings }, draft.statements)).toBe(false);
  });
  it('跨系列转码可与目标新索引前缀同批计划，未核对编码会撤回整批', () => {
    const source = snapshot('`code` varchar(240) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin, KEY `ix` (`code`(96))', 'source');
    const target = snapshot('`code` varchar(240) CHARACTER SET latin1 COLLATE latin1_bin, KEY `ix` (`code`)', 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    target.encodings[0] = { name: 'code', charset: 'latin1', collation: 'latin1_bin' };
    expect(preview(source, target, ['code', 'ix']).statements).toEqual([]);
    target.columnCollations = [{ charset: 'utf8mb4', collation: 'utf8mb4_bin' }];
    const accepted = preview(source, target, ['code', 'ix']);
    expect(accepted.blocked).toEqual([]);
    expect(accepted.statements[0]).toMatchObject({ name: 'code', columnCollation: true, columnCharset: true });
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'snapshot', expiresAt: accepted.expiresAt };
    expect(schemaSynchronizationSql(target, report, accepted)).toContain('ADD KEY `ix` (`code`(96)),\n  ALGORITHM=COPY');
  });
  it('字段替代只允许目标真实同字符集候选，且预览绑定该字段', () => {
    const source = snapshot('`code` varchar(20) COLLATE utf8mb4_0900_ai_ci', 'source');
    const target = snapshot('`code` varchar(20)', 'target');
    source.encodings[0].collation = 'utf8mb4_0900_ai_ci';
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    target.columnCollations = [{ charset: 'utf8mb4', collation: 'utf8mb4_uca1400_nopad_ai_ci' },
      { charset: 'latin1', collation: 'latin1_bin' }];
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'snapshot', expiresAt: new Date(Date.now() + 120000).toISOString() };
    const selections = [{ category: 'columns', name: 'code' }] as const;
    expect(schemaColumnCollationChoices(source, target, report)).toEqual({
      columns: [{ name: 'code', source: { charset: 'utf8mb4', collation: 'utf8mb4_0900_ai_ci' },
        current: { charset: 'utf8mb4', collation: 'utf8mb4_bin' } }],
      targetsByCharset: { utf8mb4: ['utf8mb4_uca1400_nopad_ai_ci'] },
    });
    const plan = (collation: string) => buildSchemaComparePreview(source, target, report, [...selections], undefined, [{ name: 'code', collation }]);
    expect(plan('latin1_bin').statements).toEqual([]);
    expect(plan('utf8mb4_uca1400_nopad_ai_ci').statements[0]).toMatchObject({
      name: 'code', columnCollation: true, targetColumnCollation: 'utf8mb4_uca1400_nopad_ai_ci',
    });
    expect(schemaComparePreviewSchema.safeParse({ snapshotId: 'snapshot', selections,
      targetColumnCollations: [{ name: 'unselected', collation: 'latin1_bin' }] }).success).toBe(false);
  });
  it('跨系列默认排序规则需要目标候选，明确替代后保留同批重述字段的实际编码', () => {
    const source = snapshot('`tag` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin COMMENT \'来源\'', 'source');
    const target = snapshot('`tag` varchar(24) COMMENT \'原备注\'', 'target');
    source.source = source.source.replace('COLLATE=utf8mb4_bin', 'COLLATE=utf8mb4_0900_ai_ci');
    source.tableEncoding.collation = 'utf8mb4_0900_ai_ci';
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    target.defaultCollations = ['utf8mb4_general_ci', 'utf8mb4_unicode_ci'];
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'snapshot', expiresAt: new Date(Date.now() + 120000).toISOString() };
    const selections = [{ category: 'tableOptions', name: schemaCompareDefaultEncoding }, { category: 'columns', name: 'tag' }] as const;
    const plan = (collation?: string) => buildSchemaComparePreview(source, target, report, [...selections], collation);
    expect(plan().statements).toEqual([]);
    expect(plan().blocked.find(item => item.name === schemaCompareDefaultEncoding)?.reasons.join('')).toContain('选择目标服务器同字符集');
    expect(plan('latin1_bin').statements).toEqual([]);
    const accepted = plan('utf8mb4_unicode_ci');
    expect(accepted.tableDefaultEncoding).toEqual({ charset: 'utf8mb4', collation: 'utf8mb4_unicode_ci' });
    expect(schemaSynchronizationSql(target, report, accepted)).toContain('DEFAULT CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci');
    expect(accepted.sql).toContain("MODIFY COLUMN `tag` varchar(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin COMMENT '来源'");
    expect(schemaComparePreviewSchema.safeParse({ snapshotId: 'snapshot', selections: [selections[1]], targetDefaultCollation: 'utf8mb4_unicode_ci' }).success).toBe(false);
    expect(schemaComparePreviewSchema.safeParse({ snapshotId: 'snapshot', selections: [selections[0]], targetDefaultCollation: 'x; ALTER' }).success).toBe(false);
  });
  it('跨系列目录支持的默认字符集与排序规则直接生成元数据 ALTER', () => {
    const source = snapshot('`id` int', 'source');
    const target = snapshot('`id` int(11)', 'target');
    source.source = source.source.replace('utf8mb4 COLLATE=utf8mb4_bin', 'latin1 COLLATE=latin1_bin');
    source.tableEncoding = { charset: 'latin1', collation: 'latin1_bin' };
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '10.11.19-MariaDB';
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    expect(preview(source, target).blocked[0].reasons.join('')).toContain('目标目录未确认');
    target.defaultCollations = ['latin1_bin'];
    const accepted = preview(source, target);
    expect(accepted.blocked).toEqual([]);
    expect(accepted.sql).toContain('DEFAULT CHARACTER SET = latin1 COLLATE = latin1_bin,\n  ALGORITHM=INPLACE,\n  LOCK=NONE');
  });
  it('MySQL 跨主次版本共用目标目录已确认的 0900 规则，相同规则不产生差异', () => {
    const source = snapshot('`code` varchar(32)', 'source');
    const target = snapshot('`code` varchar(32)', 'target');
    source.serverVersion = '8.0.46';
    source.tableEncoding.collation = source.encodings[0].collation = 'utf8mb4_0900_ai_ci';
    source.source = source.source.replace('COLLATE=utf8mb4_bin', 'COLLATE=utf8mb4_0900_ai_ci');
    const report = compareSchemaSnapshots(source, target);
    expect(report.rows.find(row => row.name === 'code')).toMatchObject({ changedProperties: ['collation'] });
    expect(preview(source, target).statements).toEqual([]);
    target.defaultCollations = ['utf8mb4_0900_ai_ci'];
    target.columnCollations = [{ charset: 'utf8mb4', collation: 'utf8mb4_0900_ai_ci' }];
    expect(schemaColumnCollationChoices(source, target, report)).toBeUndefined();
    const accepted = preview(source, target);
    expect(accepted.blocked).toEqual([]);
    expect(accepted.statements).toHaveLength(2);
    expect(accepted.sql).toContain('CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci');
    target.source = target.source.replace('COLLATE=utf8mb4_bin', 'COLLATE=utf8mb4_0900_ai_ci');
    target.tableEncoding.collation = target.encodings[0].collation = 'utf8mb4_0900_ai_ci';
    expect(compareSchemaSnapshots(source, target).counts).toMatchObject({ changed: 0, unknown: 0 });
  });
  it('MySQL 与 MariaDB 的同名 0900 默认规则仍需要明确替代', () => {
    const source = snapshot('`id` int', 'source');
    const target = snapshot('`id` int(11)', 'target');
    for (const item of [source, target]) {
      item.source = item.source.replace('COLLATE=utf8mb4_bin', 'COLLATE=utf8mb4_0900_ai_ci');
      item.tableEncoding.collation = 'utf8mb4_0900_ai_ci';
    }
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    target.defaultCollations = ['utf8mb4_uca1400_nopad_ai_ci'];
    expect(compareSchemaSnapshots(source, target).rows.find(row => row.name === schemaCompareDefaultEncoding))
      .toMatchObject({ status: 'changed', changedProperties: ['collation'] });
    expect(preview(source, target).statements).toEqual([]);
  });
  it('同步仅发布一次原子 ALTER，新增列须有可明确定义的现有行值', () => {
    const target = snapshot('`id` int', 'target');
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    const source = snapshot("`id` int, `a` int DEFAULT 7, KEY `ix` (`a`)", 'source');
    source.normalizedMode = target.normalizedMode;
    const synchronization = (value: typeof source) => {
      const report = { ...compareSchemaSnapshots(value, target), snapshotId: 'snapshot', expiresAt: new Date().toISOString() };
      return schemaSynchronizationSql(target, report, preview(value, target));
    };
    expect(synchronization(source)).toBe('ALTER TABLE `db`.`target` ADD COLUMN `a` int DEFAULT 7 AFTER `id`,\n  ADD KEY `ix` (`a`);');
    const required = snapshot('`id` int, `a` int NOT NULL', 'source');
    required.normalizedMode = target.normalizedMode;
    expect(synchronization(required)).toBeUndefined();
  });
  it('目标引用安全、字段先于索引，保留精确默认值和字段顺序', () => {
    const source = snapshot('`id` int, `a` decimal(30,8) DEFAULT 1234567890123456789012.12345678, KEY `a``idx` (`a`)');
    const result = preview(source, snapshot('`id` int', 't`target', 'db`target'));
    expect(result.statements.map(item => item.category)).toEqual(['columns', 'indexes']);
    expect(result.sql).toContain('ALTER TABLE `db``target`.`t``target` ADD COLUMN `a` decimal(30,8) DEFAULT 1234567890123456789012.12345678 AFTER `id`;');
    expect(result.sql).toContain('ADD KEY `a``idx` (`a`)'); expect(result.executable).toBe(false); expect(result.blocked).toEqual([]);
    expect(result.warnings.join('')).toContain('隐式提交');
  });
  it('跨系列按目标词法重建兼容缺列、二级索引和表备注', () => {
    const source = snapshot("`id` int(11), `tag` varchar(24) NOT NULL DEFAULT '甲\\乙', KEY `ix` (`tag`(12))", 'source');
    source.context = { dialect: 'mariadb', mode: { ansiQuotes: false, noBackslashEscapes: true } };
    source.serverVersion = '11.4.13-MariaDB';
    source.normalizedMode = 'STRICT_TRANS_TABLES,NO_BACKSLASH_ESCAPES';
    source.source += " COMMENT='表\\备注'";
    const target = snapshot('`id` int', 'target');
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    const plan = preview(source, target);
    expect(plan.blocked).toEqual([]);
    expect(plan.columnOrder).toEqual(['id', 'tag']);
    expect(plan.sql).toContain("ADD COLUMN `tag` VARCHAR(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '甲\\\\乙' AFTER `id`");
    expect(plan.sql).toContain('ADD KEY `ix` (`tag`(12))');
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: plan.expiresAt };
    expect(schemaSynchronizationSql(target, report, plan)).toContain("COMMENT = '表\\\\备注',\n  ALGORITHM=COPY,\n  LOCK=SHARED;");
    expect(preview(source, target, ['ix']).blocked[0].reasons.join('')).toContain('目标字段');
    const incompatible = snapshot('`id` int, `tag` varchar(12) NOT NULL', 'target');
    expect(preview(source, incompatible, ['ix']).blocked[0].reasons.join('')).toContain('目标字段');
  });
  it('跨系列同步目标原字段的默认值和备注，保留目标字面量和显示宽度', () => {
    const source = snapshot("`qty` int COMMENT '新备注', `name` varchar(30) DEFAULT '甲\\乙' COMMENT '留\"原\"', " +
      '`metric` decimal(30,8) DEFAULT 1234567890123456789012.12345678, `required` int NOT NULL', 'source');
    source.context.mode.noBackslashEscapes = true;
    source.normalizedMode = 'STRICT_TRANS_TABLES,NO_BACKSLASH_ESCAPES';
    const target = snapshot("`qty` int(5) DEFAULT NULL COMMENT '旧备注', `name` varchar(30) DEFAULT '旧值' COMMENT '留\"原\"', " +
      '`metric` decimal(30,8) DEFAULT NULL, `required` int(8) NOT NULL DEFAULT 10', 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    target.normalizedMode = 'STRICT_TRANS_TABLES,NO_AUTO_CREATE_USER';
    const plan = preview(source, target);
    expect(plan.blocked).toEqual([]);
    expect(plan.columnOrder).toBeUndefined();
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: plan.expiresAt };
    expect(schemaSynchronizationSql(target, report, plan)).toBe("ALTER TABLE `db`.`target` MODIFY COLUMN `qty` int(5) DEFAULT NULL COMMENT '新备注',\n" +
      "  ALTER COLUMN `name` SET DEFAULT '甲\\\\乙',\n  ALTER COLUMN `metric` SET DEFAULT 1234567890123456789012.12345678,\n  ALTER COLUMN `required` DROP DEFAULT;");

    target.source = target.source.replace('varchar(30)', 'char(12)');
    expect(preview(source, target, ['name']).blocked[0].reasons.join('')).toContain('共同的字段容量');
    target.source = target.source.replace('char(12)', 'varchar(12)');
    source.source = source.source.replace('varchar(30)', 'varchar(12)').replace("'甲\\乙'", "''");
    target.normalizedMode += ',EMPTY_STRING_IS_NULL';
    expect(preview(source, target, ['name']).blocked[0].reasons.join('')).toContain('解释为 NULL');
    source.source = source.source.replace('留"原"', '新备注');
    target.source = target.source.replace("'旧值'", "''");
    expect(preview(source, target, ['name']).blocked[0].reasons.join('')).toContain('解释为 NULL');
  });
  it('生成列需要核对未选的传递依赖，选择依赖的公式后才生成同一条 ALTER', () => {
    const source = snapshot('`qty` int, `base` int AS (`qty` * 4) VIRTUAL, `middle` int AS (`base` + 1) STORED, `leaf` int AS (`middle` + 2) VIRTUAL', 'source');
    const target = snapshot('`qty` int, `base` int AS (`qty` * 2) VIRTUAL, `middle` int AS (`base` + 1) STORED', 'target');
    const fact = (name: string, expression: string, storage: 'VIRTUAL' | 'STORED') =>
      ({ name, expression, storage, key: assertTableCheckExpression(expression, source.context).key });
    source.generatedColumns = [fact('base', '`qty` * 4', 'VIRTUAL'), fact('middle', '`base` + 1', 'STORED'), fact('leaf', '`middle` + 2', 'VIRTUAL')];
    target.generatedColumns = [fact('base', '`qty` * 2', 'VIRTUAL'), fact('middle', '`base` + 1', 'STORED')];
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const subset = preview(source, target, ['leaf']);
    expect(subset.statements).toEqual([]);
    expect(subset.blocked[0].reasons.join('')).toContain('依赖「base」的表达式');
    const ready = preview(source, target, ['base', 'leaf']);
    expect(ready.statements.map(item => item.generatedColumn)).toEqual(['modify', 'add']);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: ready.expiresAt };
    expect(schemaSynchronizationSql(target, report, ready)).toContain('ALGORITHM=COPY,\n  LOCK=SHARED;');
    expect(ready.columnOrder).toEqual(['qty', 'base', 'middle', 'leaf']);
    target.generatedColumns = undefined;
    expect(preview(source, target, ['leaf']).blocked[0].reasons.join('')).toContain('生成列表达式及存储方式目录');
  });
  it('跨系列按兼容输入类型重建生成列及索引，拒绝缺失依赖和求值模式差异', () => {
    const source = snapshot('`qty` int, `factor` int NOT NULL DEFAULT 3, `calc` int AS (`qty` * `factor`) VIRTUAL, ' +
      '`result` int AS (`calc` + 1) STORED, KEY `ix_result` (`result`)', 'source');
    const target = snapshot('`qty` int(11)', 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    target.generatedColumns = [];
    source.generatedColumns = [
      { name: 'calc', expression: '(`qty` * `factor`)', key: '目录已核对', storage: 'VIRTUAL' },
      { name: 'result', expression: '(`calc` + 1)', key: '目录已核对', storage: 'STORED' },
    ];
    expect(preview(source, target, ['calc', 'result', 'ix_result']).blocked[0].reasons.join('')).toContain('目标缺少生成列依赖「factor」');
    const ready = preview(source, target);
    expect(ready.blocked).toEqual([]);
    expect(ready.columnOrder).toEqual(['qty', 'factor', 'calc', 'result']);
    expect(ready.statements.map(item => item.generatedColumn)).toEqual([undefined, 'add', 'add', undefined]);
    expect(ready.sql).toContain('ADD COLUMN `result` INT GENERATED ALWAYS AS');
    expect(ready.sql).toContain('ADD KEY `ix_result` (`result`)');
    target.normalizedMode = 'NO_UNSIGNED_SUBTRACTION';
    expect(preview(source, target, ['calc']).blocked[0].reasons.join('')).toContain('求值 SQL 模式不同');
  });
  it('默认值与注释变化保留原定义，不将 NULL、微秒和字符串重新数值化', () => {
    const result = preview(snapshot("`a` datetime(6) DEFAULT '2026-10-15 12:34:56.123456' COMMENT '原值'"), snapshot('`a` datetime(6) DEFAULT NULL'));
    expect(result.sql).toContain("MODIFY COLUMN `a` datetime(6) DEFAULT '2026-10-15 12:34:56.123456' COMMENT '原值'");
  });
  it('普通表注释差异允许字段单独同步，也能合入同一条 ALTER', () => {
    const source = snapshot('`id` int, `tag` int DEFAULT 8', 'source');
    const target = snapshot('`id` int', 'target');
    source.source += " COMMENT='甲''乙'";
    target.source += " COMMENT='原说明'";
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const onlyColumn = preview(source, target, ['tag']);
    expect(onlyColumn.statements.map(statement => statement.name)).toEqual(['tag']);
    expect(onlyColumn.sql).not.toContain('COMMENT =');
    const result = preview(source, target);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toBe("ALTER TABLE `db`.`target` ADD COLUMN `tag` int DEFAULT 8 AFTER `id`,\n  COMMENT = '甲''乙';");
  });
  it('显式同步字段排序规则，表默认设置不同仍只重述所选列', () => {
    const source = snapshot("`tag` varchar(48) COLLATE utf8mb4_general_ci DEFAULT '新值', UNIQUE KEY `ix` (`tag`)", 'source');
    const target = snapshot("`tag` varchar(24) DEFAULT '旧值', UNIQUE KEY `ix` (`tag`)", 'target');
    source.source += ' ROW_FORMAT=DYNAMIC';
    target.source += ' ROW_FORMAT=COMPACT';
    source.encodings[0].collation = 'utf8mb4_general_ci';
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target, ['tag']);
    expect(result.blocked).toEqual([]);
    expect(result.statements[0]).toMatchObject({ increasesCapacity: true, columnCollation: true });
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toBe("ALTER TABLE `db`.`target` MODIFY COLUMN `tag` varchar(48) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci  DEFAULT '新值',\n  ALGORITHM=COPY,\n  LOCK=SHARED;");

    source.encodings[0] = { name: 'tag', charset: 'latin1', collation: 'latin1_bin' };
    expect(preview(source, target, ['tag']).blocked[0].reasons.join('')).toContain('目录');
  });
  it('跨字符集同步精确标记字符集变化并使用复制 ALTER', () => {
    const source = snapshot("`value` varchar(48) CHARACTER SET latin1 COLLATE latin1_bin DEFAULT 'été'", 'source');
    const target = snapshot('`value` varchar(48)', 'target');
    source.encodings[0] = { name: 'value', charset: 'latin1', collation: 'latin1_bin' };
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target, ['value']);
    expect(result.blocked).toEqual([]);
    expect(result.statements[0]).toMatchObject({ columnCollation: true, columnCharset: true });
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toContain('CHARACTER SET latin1 COLLATE latin1_bin');
    expect(schemaSynchronizationSql(target, report, { ...result, statements: result.statements.map(item => ({ ...item, columnCharset: undefined })) })).toBeUndefined();
  });
  it('未选但受排序规则变化影响的全文索引阻止预览', () => {
    const source = snapshot('`value` varchar(40) COLLATE utf8mb4_general_ci, FULLTEXT KEY `ft` (`value`)', 'source');
    const target = snapshot('`value` varchar(40), FULLTEXT KEY `ft` (`value`)', 'target');
    source.encodings[0].collation = 'utf8mb4_general_ci';
    const result = preview(source, target, ['value']);
    expect(result.statements).toEqual([]);
    expect(result.blocked[0].reasons.join('')).toContain('受影响的索引「ft」');
  });
  it('表注释可单独清空，不搬运其它表选项', () => {
    const source = snapshot('`id` int', 'source'), target = snapshot('`id` int', 'target');
    source.source += ' ROW_FORMAT=DYNAMIC';
    target.source += " ROW_FORMAT=COMPACT COMMENT='需清空'";
    const result = preview(source, target, ['COMMENT']);
    expect(result.statements.map(statement => statement.sql)).toEqual(["ALTER TABLE `db`.`target` COMMENT = '';"]);
  });
  it('按实际行格式同步省略的默认值，并清除目标的压缩块设置', () => {
    const source = snapshot('`id` int', 'source'), target = snapshot('`id` int', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    source.rowStorage = { format: 'DYNAMIC', blockSize: 0, pageSize: 16384, filePerTable: true };
    target.rowStorage = { format: 'COMPRESSED', blockSize: 4, pageSize: 16384, filePerTable: true };
    target.source += " ROW_FORMAT=COMPRESSED KEY_BLOCK_SIZE=4 COMMENT='ROW_FORMAT=COMPACT'";
    const result = preview(source, target, [schemaCompareRowFormat]);
    expect(result.blocked).toEqual([]);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` ROW_FORMAT = DYNAMIC, KEY_BLOCK_SIZE = 0,\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
    source.rowStorage.filePerTable = false;
    expect(preview(target, source, [schemaCompareRowFormat]).blocked[0].reasons.join('')).toContain('独立表空间');
  });
  it('跨系列压缩按目标页大小及独立表空间生成计划，和索引调整共用复制 ALTER', () => {
    const source = snapshot('`label` varchar(100), KEY `ix` (`label`(80))', 'source');
    const target = snapshot('`label` varchar(100), KEY `ix` (`label`)', 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    source.source += ' ROW_FORMAT=COMPRESSED KEY_BLOCK_SIZE=16';
    source.rowStorage = { format: 'COMPRESSED', blockSize: 16, pageSize: 16384, filePerTable: true };
    target.rowStorage = { format: 'DYNAMIC', blockSize: 0, pageSize: 8192, filePerTable: true };
    const rows = [schemaCompareRowFormat, 'ix'];
    expect(preview(source, target, rows).blocked.find(item => item.name === schemaCompareRowFormat)?.reasons.join('')).toContain('页大小');
    expect(preview(source, target, rows).statements).toEqual([]);
    source.source = source.source.replace('KEY_BLOCK_SIZE=16', 'KEY_BLOCK_SIZE=4');
    source.rowStorage.blockSize = 4;
    const ready = preview(source, target, rows);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: ready.expiresAt };
    expect(ready.blocked).toEqual([]);
    expect(schemaSynchronizationSql(target, report, ready)).toContain('ROW_FORMAT = COMPRESSED, KEY_BLOCK_SIZE = 4,\n  ALGORITHM=COPY');
    target.rowStorage.filePerTable = false;
    expect(preview(source, target, rows).blocked.find(item => item.name === schemaCompareRowFormat)?.reasons.join('')).toContain('独立表空间');
  });
  it('表注释含引擎选项时不能转换成普通备注', () => {
    const source = snapshot('`id` int', 'source'), target = snapshot('`id` int', 'target');
    source.source += " COMMENT='MERGE_THRESHOLD=40'";
    target.source += " COMMENT='普通说明'";
    const result = preview(source, target, ['COMMENT']);
    expect(result.statements).toEqual([]);
    expect(result.blocked[0].reasons.join('')).toContain('引擎参数');
  });
  it('同批新增、重建和移除表级 CHECK 时生成单条复制 ALTER', () => {
    const source = snapshot('`id` int, CONSTRAINT `min_id` CHECK (`id` > 4), CONSTRAINT `cap` CHECK (`id` < 900)', 'source');
    const target = snapshot('`id` int, CONSTRAINT `min_id` CHECK (`id` > 0), CONSTRAINT `old` CHECK (`id` <> 29)', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    expect(result.statements.map(statement => statement.checkChange)).toEqual(['replace', 'add', 'drop']);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    const sql = schemaSynchronizationSql(target, report, result);
    expect(sql).toContain('DROP CHECK `min_id`, ADD CONSTRAINT `min_id` CHECK');
    expect(sql).toContain('ADD CONSTRAINT `cap` CHECK');
    expect(sql).toContain('DROP CHECK `old`,\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
    expect(result.sql).toContain(sql);
  });
  it('使用 MySQL 原生 ALTER CHECK 同步生效标记，旧 MySQL 只展示', () => {
    const source = snapshot('id int, CONSTRAINT ck CHECK (id > 0) /*!80016 NOT ENFORCED */', 'source');
    const target = snapshot('id int, CONSTRAINT ck CHECK (id > 0)', 'target');
    expect(preview(source, target).statements[0]).toMatchObject({ checkChange: 'enforcement', destructive: true, sql: 'ALTER TABLE `db`.`target` ALTER CHECK `ck` NOT ENFORCED;' });
    source.serverVersion = target.serverVersion = '5.7.44';
    expect(preview(source, target, ['ck']).statements).toEqual([]);
  });
  it('在一条锁定复制的 ALTER 中同步普通字段的两种可空性变化', () => {
    const source = snapshot("`optional` int DEFAULT NULL, `required` int NOT NULL DEFAULT 17 COMMENT '新注释'", 'source');
    const target = snapshot('`optional` int NOT NULL, `required` int DEFAULT NULL', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    expect(result.statements.map(statement => statement.nullability)).toEqual(['nullable', 'required']);
    const sql = schemaSynchronizationSql(target, compareSchemaSnapshots(source, target), result);
    expect(sql).toBe("ALTER TABLE `db`.`target` MODIFY COLUMN `optional` int DEFAULT NULL,\n  MODIFY COLUMN `required` int NOT NULL DEFAULT 17 COMMENT '新注释',\n  ALGORITHM=COPY,\n  LOCK=SHARED;");
    expect(result.sql).toContain(sql);
  });
  it('跨系列同步可空性和相关二级索引，保留目标列宽及未选备注', () => {
    const source = snapshot("`optional` int DEFAULT NULL COMMENT '保留', `required` int NOT NULL DEFAULT 17 COMMENT '新注释', KEY `ix` (`required`)", 'source');
    const target = snapshot("`optional` int(5) NOT NULL COMMENT '保留', `required` int(9) DEFAULT NULL COMMENT '旧注释'", 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    expect(preview(source, target, ['ix']).blocked[0].reasons.join('')).toContain('已核对的目标字段');
    const plan = preview(source, target);
    expect(plan.statements.map(statement => statement.nullability)).toEqual(['nullable', 'required', undefined]);
    expect(plan.sql).toContain('MODIFY COLUMN `optional` int(5) NULL');
    expect(plan.statements[0].sql).toContain("COMMENT '保留'");
    expect(plan.sql).toContain("MODIFY COLUMN `required` int(9) NOT NULL DEFAULT 17 COMMENT '新注释'");
    expect(plan.sql).toContain('ADD KEY `ix` (`required`),\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: plan.expiresAt };
    expect(schemaSynchronizationSql(target, report, plan)).toContain('LOCK=SHARED;');
  });
  it('跨系列可空性同步保护目标现有主键和外键 SET NULL 动作', () => {
    const source = snapshot('`id` int DEFAULT NULL, `ref` int NOT NULL', 'source');
    const target = snapshot('`id` int(11) NOT NULL, `ref` int(11) DEFAULT NULL, PRIMARY KEY (`id`), ' +
      'CONSTRAINT `fk_ref` FOREIGN KEY (`ref`) REFERENCES `parents` (`id`) ON DELETE SET NULL', 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    const plan = preview(source, target, ['id', 'ref']);
    expect(plan.statements).toEqual([]);
    expect(plan.blocked.map(row => row.reasons.join(''))).toEqual([
      expect.stringContaining('目标字段仍属于主键'), expect.stringContaining('目标外键「fk_ref」使用 SET NULL'),
    ]);
  });
  it('目标主键仍存在时不能把键字段变为可空', () => {
    const result = preview(snapshot('`id` int DEFAULT NULL'), snapshot('`id` int NOT NULL, PRIMARY KEY (`id`)'), ['id']);
    expect(result.statements).toEqual([]);
    expect(result.blocked[0].reasons).toContain('目标字段仍属于主键，不能改为允许 NULL');
  });
  it('新增主键要求目标字段已非空，或显式选中同批的非空变更', () => {
    const source = snapshot('`id` int NOT NULL, PRIMARY KEY (`id`)', 'source');
    const target = snapshot('`id` int DEFAULT NULL', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const incomplete = preview(source, target, ['PRIMARY']);
    expect(incomplete.statements).toEqual([]);
    expect(incomplete.blocked[0].reasons.join('')).toContain('须为完整普通 NOT NULL 字段');
    const result = preview(source, target);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(result.statements[1]).toMatchObject({ indexChange: 'add', destructive: false });
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` MODIFY COLUMN `id` int NOT NULL,\n  ADD PRIMARY KEY (`id`),\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it('使用同一条 ALTER 更换复合主键，并允许原键字段随变更恢复可空', () => {
    const source = snapshot('`old` int DEFAULT NULL, `a` int NOT NULL, `b` int NOT NULL, PRIMARY KEY (`b`,`a`)', 'source');
    const target = snapshot('`old` int NOT NULL, `a` int NOT NULL, `b` int NOT NULL, PRIMARY KEY (`old`)', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(result.statements[1]).toMatchObject({ indexChange: 'replace', destructive: true });
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` MODIFY COLUMN `old` int DEFAULT NULL,\n  DROP PRIMARY KEY,\n  ADD PRIMARY KEY (`b`,`a`),\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it('跨系列可同步复合主键，按目标模式保留列序、方向和备注', () => {
    const source = snapshot("`old` int DEFAULT NULL, `a` int NOT NULL, `b` int NOT NULL, PRIMARY KEY (`b` DESC,`a`) COMMENT '键\\备注'", 'source');
    source.context = { dialect: 'mariadb', mode: { ansiQuotes: false, noBackslashEscapes: true } };
    source.serverVersion = '11.4.13-MariaDB';
    const target = snapshot('`old` int NOT NULL, `a` int NOT NULL, `b` int NOT NULL, PRIMARY KEY (`old`)', 'target');
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    expect(preview(source, target, ['old']).blocked[0].reasons.join('')).toContain('目标字段仍属于主键');
    const plan = preview(source, target);
    expect(plan.blocked).toEqual([]);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: plan.expiresAt };
    expect(schemaSynchronizationSql(target, report, plan)).toContain("DROP PRIMARY KEY,\n  ADD PRIMARY KEY (`b` DESC, `a`) COMMENT '键\\\\备注'");

    target.source = target.source.replace('`b` int NOT NULL', '`b` bigint NOT NULL');
    expect(preview(source, target, ['PRIMARY']).blocked[0].reasons.join('')).toContain('类型与编码相容');
  });
  it('删除主键使用原生 DROP PRIMARY KEY，保留未选的列定义', () => {
    const source = snapshot('`id` int DEFAULT NULL', 'source');
    const target = snapshot('`id` int NOT NULL, PRIMARY KEY (`id`)', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target, ['PRIMARY']);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(result.statements[0]).toMatchObject({ indexChange: 'drop', destructive: true });
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` DROP PRIMARY KEY,\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it.each([
    ['varchar(24)', 'varchar(160)'], ['varbinary(4)', 'varbinary(32)'],
    ['int unsigned', 'bigint unsigned'], ['decimal(16,4)', 'decimal(25,6)'],
  ])('允许从 %s 扩容为 %s 并锁定复制', (before, after) => {
    const source = snapshot('`value` ' + after, 'source'), target = snapshot('`value` ' + before, 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    expect(result.statements[0]).toMatchObject({ increasesCapacity: true, name: 'value' });
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toContain('ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it.each([
    ['varchar(128)', 'varchar(64)'], ['varbinary(32)', 'varbinary(4)'],
    ['bigint unsigned', 'int unsigned'], ['int', 'smallint'],
    ['decimal(28,8)', 'decimal(24,2)'], ['decimal(16,4)', 'decimal(17,6)'], ['decimal(16,4)', 'decimal(17,3)'],
  ])('允许从 %s 缩容为 %s 并要求锁定校验', (before, after) => {
    const source = snapshot('`value` ' + after, 'source'), target = snapshot('`value` ' + before, 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    expect(result.statements[0]).toMatchObject({ reducesCapacity: true, name: 'value' });
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` MODIFY COLUMN `value` ' + after + ',\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it('依赖字段精度的未选生成列会阻止缩容', () => {
    const source = snapshot('`amount` decimal(16,2), `fraction` decimal(22,10) AS (`amount` / 7) STORED', 'source');
    const target = snapshot('`amount` decimal(16,6), `fraction` decimal(22,10) AS (`amount` / 7) STORED', 'target');
    const fact = { name: 'fraction', expression: '`amount` / 7', storage: 'STORED' as const,
      key: assertTableCheckExpression('`amount` / 7', source.context).key };
    source.generatedColumns = target.generatedColumns = [fact];
    expect(preview(source, target, ['amount']).blocked[0].reasons).toContain('字段缩容可能改变未选生成列「fraction」的求值结果');
  });
  it('跨系列按目标模式同步容量、精确数值和候选值，并可同批重建索引前缀', () => {
    const source = snapshot("`label` varchar(4) NULL, `amount` bigint unsigned, `state` enum('新\\值','旧'), `wide` varchar(64) DEFAULT '测试', " +
      "KEY `ix` (`label`(3)) COMMENT '键\\备注'", 'source');
    source.context = { dialect: 'mariadb', mode: { ansiQuotes: false, noBackslashEscapes: true } };
    source.serverVersion = '11.4.13-MariaDB';
    const target = snapshot("`label` varchar(12) DEFAULT NULL, `amount` decimal(24,4), `state` enum('旧','废弃'), `wide` varchar(24), KEY `ix` (`label`(6))", 'target');
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    expect(preview(source, target, ['ix']).blocked[0].reasons.join('')).toContain('已核对的目标字段');
    const plan = preview(source, target);
    expect(plan.blocked).toEqual([]);
    const [label, amount, state, wide, index] = plan.statements;
    expect(label).toMatchObject({ name: 'label', reducesCapacity: true });
    expect(amount).toMatchObject({ name: 'amount', numericConversion: true });
    expect(state).toMatchObject({ name: 'state', columnMembers: true });
    expect(wide).toMatchObject({ name: 'wide', increasesCapacity: true });
    expect(index).toMatchObject({ name: 'ix', indexChange: 'replace' });
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: plan.expiresAt };
    const sql = schemaSynchronizationSql(target, report, plan);
    expect(sql).toContain("ENUM('新\\\\值','旧')");
    expect(sql).toContain("DROP INDEX `ix`,\n  ADD KEY `ix` (`label`(3)) COMMENT '键\\\\备注'");

    source.source = source.source.replace('bigint unsigned', 'decimal(55,38)');
    expect(preview(source, target, ['amount']).blocked[0].reasons.join('')).toContain('DECIMAL 小数位上限为 30');
  });
  it.each([
    ['int unsigned', 'bigint'], ['bigint', 'bigint unsigned'], ['int', 'decimal(17,2)'],
    ['decimal(24,4)', 'bigint unsigned'], ['decimal(17,2) unsigned', 'decimal(17,2)'],
  ])('允许从 %s 精确转换为 %s，执行时核对值域', (before, after) => {
    const source = snapshot('`value` ' + after, 'source'), target = snapshot('`value` ' + before, 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    expect(result.statements[0]).toMatchObject({ numericConversion: true, name: 'value' });
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` MODIFY COLUMN `value` ' + after + ',\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it.each([
    ["enum('新','a,b','')", "enum('','新','a,b','更多')"], ["set('读','写')", "set('写','审核','读')"],
  ])('候选成员变化 %s → %s 使用锁定复制的 ALTER', (before, after) => {
    const source = snapshot('`value` ' + after, 'source'), target = snapshot('`value` ' + before, 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    expect(result.statements[0]).toMatchObject({ columnMembers: true, name: 'value' });
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` MODIFY COLUMN `value` ' + after + ',\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it('SET 第 33 个成员增加到完整的八字节，组合键超过 3072 字节时拒绝', () => {
    const verify = (count: number) => {
      const members = Array.from({ length: count }, (_, index) => "'m" + index + "'").join(',');
      const subject = snapshot('`payload` varbinary(3065), `flags` set(' + members + '), KEY `ix` (`payload`, `flags`)');
      const document = structureDocumentOf(subject);
      assertInnoDbIndexCapacity(readSchemaCompareIndexes(document).indexes, name => {
        const column = document.columnsByName.get(name)!;
        return { rawType: column.type.raw, charset: null, parsed: editableColumnType(column, subject.context) };
      }, 16384, 'DYNAMIC', new Map(), '目标键长度上限');
    };
    expect(() => verify(32)).not.toThrow();
    expect(() => verify(33)).toThrow('索引「ix」超过目标键长度上限');
  });
  it.each([
    ['binary(8)', 'binary(20)'], ['double', 'decimal(17,2)'], ['varchar(40)', 'bigint'], ["enum('x','y')", "set('x','y')"],
    ["set('','y')", "set('y','x')"], ["enum('x','x')", "enum('x','y')"],
  ])('拒绝从 %s 变为 %s', (before, after) => {
    const result = preview(snapshot('`value` ' + after), snapshot('`value` ' + before));
    expect(result.statements).toEqual([]);
    expect(result.blocked[0].reasons).toContain('该类型变化无法按字段容量、精确数值或同类候选值同步');
  });
  it('删除字段与所选索引重建及 CHECK 删除合并，生成最终字段顺序', () => {
    const source = snapshot('`id` int, `bonus` int DEFAULT 7, `keep` int, KEY `i` (`keep`)', 'source');
    const target = snapshot('`id` int, `extra` int, `keep` int, KEY `i` (`extra`, `keep`), CONSTRAINT `ck_extra` CHECK (`extra` >= 0)', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const all = preview(source, target);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: all.expiresAt };
    expect(all.blocked).toEqual([]);
    expect(all.columnOrder).toEqual(['id', 'bonus', 'keep']);
    expect(all.statements[0]).toMatchObject({ name: 'extra', category: 'columns', destructive: true });
    expect(schemaSynchronizationSql(target, report, all)).toBe('ALTER TABLE `db`.`target` DROP COLUMN `extra`,\n  ADD COLUMN `bonus` int DEFAULT 7 AFTER `id`,\n  DROP INDEX `i`,\n  ADD KEY `i` (`keep`),\n  DROP CHECK `ck_extra`,\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
    const partial = preview(source, target, ['extra', 'bonus']);
    expect(partial.statements).toEqual([]);
    expect(partial.blocked[0]).toMatchObject({ name: 'extra', reasons: [expect.stringContaining('索引「i」'), expect.stringContaining('检查约束「ck_extra」')] });
  });
  it('跨系列移除目标独有字段及二级索引，所选约束和复合索引仍须有完整依赖', () => {
    const source = snapshot('`id` int NOT NULL, `label` varbinary(20), `bonus` int DEFAULT 7, `source_only` point, KEY `ix` (`label`)', 'source');
    const target = snapshot('`id` int NOT NULL, `legacy` int, `label` varbinary(20), KEY `ix` (`legacy`, `label`), ' +
      'KEY `obsolete` (`id`), CONSTRAINT `ck_legacy` CHECK (`legacy` >= 0)', 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    expect(compareSchemaSnapshots(source, target).rows.find(row => row.name === 'source_only')?.status).toBe('unknown');
    const partial = preview(source, target, ['legacy', 'bonus']);
    expect(partial.statements).toEqual([]);
    expect(partial.blocked.find(row => row.name === 'legacy')?.reasons).toEqual([
      expect.stringContaining('索引「ix」'), expect.stringContaining('检查约束「ck_legacy」'),
    ]);
    expect(preview(source, target, ['obsolete']).statements[0]).toMatchObject({ indexChange: 'drop', destructive: true });
    const accepted = preview(source, target);
    expect(accepted.blocked).toEqual([]);
    expect(accepted.columnOrder).toEqual(['id', 'label', 'bonus']);
    expect(accepted.statements.map(item => item.sql)).toEqual([
      'ALTER TABLE `db`.`target` DROP COLUMN `legacy`;',
      'ALTER TABLE `db`.`target` ADD COLUMN `bonus` INT NULL DEFAULT 7 AFTER `label`;',
      'ALTER TABLE `db`.`target` DROP INDEX `ix`,\n  ADD KEY `ix` (`label`);',
      'ALTER TABLE `db`.`target` DROP INDEX `obsolete`;',
      'ALTER TABLE `db`.`target` DROP CONSTRAINT `ck_legacy`;',
    ]);
  });
  it('保留引用字段的生成列时禁止删除，未选最后一个剩余字段时也不生成 ALTER', () => {
    const source = snapshot('`id` int');
    const target = snapshot('`id` int, `extra` int, `derived` int GENERATED ALWAYS AS ((`extra` + 1)) STORED');
    const result = preview(source, target, ['extra']);
    expect(result.statements).toEqual([]);
    expect(result.blocked[0].reasons).toContain('字段仍被「derived」的生成或默认表达式引用');
    const last = preview(source, snapshot('`extra` int'), ['extra']);
    expect(last.statements).toEqual([]);
    expect(last.blocked[0].reasons).toContain('目标表须保留至少一个字段');
  });
  it('方向反转不沿用原计划或原目标', () => {
    const a = snapshot('`id` int, `a` int', 'source'), b = snapshot('`id` int', 'target');
    expect(preview(a, b).sql).toContain('`db`.`target` ADD COLUMN');
    const reverse = preview(b, a);
    expect(reverse.target.table).toBe('source');
    expect(reverse.statements).toEqual([{ name: 'a', category: 'columns', destructive: true, sql: 'ALTER TABLE `db`.`source` DROP COLUMN `a`;' }]);
  });
  it('同一条 ALTER 按目标当时序列移动、新增所选字段，跳过未选缺列', () => {
    const source = snapshot('`title` varchar(20), `missing` int, `bonus` int DEFAULT 17, `id` int NOT NULL AUTO_INCREMENT, `body` int, `qty` int, PRIMARY KEY (`id`)', 'source');
    const target = snapshot('`id` int NOT NULL AUTO_INCREMENT, `extra_a` int, `qty` int, `extra_b` int, `body` int, `title` varchar(20), PRIMARY KEY (`id`)', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target, ['id', 'bonus', 'title']);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(result.columnOrder).toEqual(['title', 'bonus', 'id', 'extra_a', 'qty', 'extra_b', 'body']);
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` MODIFY COLUMN `title` varchar(20) FIRST,\n  ADD COLUMN `bonus` int DEFAULT 17 AFTER `title`,\n  MODIFY COLUMN `id` int NOT NULL AUTO_INCREMENT AFTER `bonus`,\n  ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it('保持相同共有位次的字段无需选中，也能计划完整逆序', () => {
    const source = snapshot('`a` int, `b` int, `c` int');
    const target = snapshot('`c` int, `b` int, `a` int');
    const result = preview(source, target);
    expect(result.statements.map(statement => statement.name)).toEqual(['a', 'c']);
    expect(result.columnOrder).toEqual(['a', 'b', 'c']);
  });
  it('跨系列移位保留目标定义，默认值变化和缺列可使用同批位置', () => {
    const source = snapshot('`qty` int DEFAULT 17, `missing` int, `label` varchar(16), `bonus` int DEFAULT 9, ' +
      '`id` int NOT NULL AUTO_INCREMENT, `payload` varbinary(8), PRIMARY KEY (`id`)', 'source');
    const target = snapshot('`id` int(11) NOT NULL AUTO_INCREMENT, `label` varchar(16), `qty` int(4) DEFAULT 7, ' +
      '`extra` int, `payload` varbinary(8), PRIMARY KEY (`id`)', 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target, ['id', 'qty', 'bonus']);
    expect(result.blocked).toEqual([]);
    expect(result.columnOrder).toEqual(['qty', 'label', 'bonus', 'id', 'extra', 'payload']);
    expect(result.statements.filter(item => item.movesColumn).map(item => item.name)).toEqual(['qty', 'id']);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    expect(schemaSynchronizationSql(target, report, result)).toBe('ALTER TABLE `db`.`target` MODIFY COLUMN `qty` int(4) DEFAULT 17 FIRST,\n' +
      '  ADD COLUMN `bonus` INT NULL DEFAULT 9 AFTER `label`,\n  MODIFY COLUMN `id` int(11) NOT NULL AUTO_INCREMENT AFTER `bonus`,\n' +
      '  ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it('跨系列移位时拦截会被目标模式重解释的空字符串默认值', () => {
    const source = snapshot("`label` varchar(16) NOT NULL DEFAULT '', `id` int", 'source');
    const target = snapshot("`id` int, `label` varchar(16) NOT NULL DEFAULT ''", 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    target.normalizedMode = 'EMPTY_STRING_IS_NULL,STRICT_TRANS_TABLES';
    const result = preview(source, target, ['label']);
    expect(result.statements).toEqual([]);
    expect(result.blocked[0].reasons).toContain('目标 SQL 模式会把空字符串默认值解释为 NULL');
  });
  it('部分选择若无法产生实际字段顺序变化，给出原因并省略 ALTER', () => {
    const result = preview(snapshot('`a` int, `b` int, `c` int, `d` int'), snapshot('`c` int, `d` int, `a` int, `b` int'), ['b']);
    expect(result.statements).toEqual([]);
    expect(result.columnOrder).toBeUndefined();
    expect(result.blocked[0].reasons).toContain('本次选择未改变目标字段顺序，请一并选择需要移动的前置字段');
  });
  it('同名二级索引重建和独立索引移除只生成一条 ALTER', () => {
    const source = snapshot('`id` int, `tag` varchar(16), UNIQUE KEY `ix` (`tag`(8), `id` DESC)', 'source');
    const target = snapshot('`id` int, `tag` varchar(16), KEY `ix` (`id`), KEY `obsolete` (`tag`)', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    expect(result.statements.map(statement => [statement.name, statement.indexChange])).toEqual([['ix', 'replace'], ['obsolete', 'drop']]);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: result.expiresAt };
    const sql = 'ALTER TABLE `db`.`target` DROP INDEX `ix`,\n  ADD UNIQUE KEY `ix` (`tag`(8), `id` DESC),\n  DROP INDEX `obsolete`,\n  ALGORITHM=COPY,\n  LOCK=SHARED;';
    expect(schemaSynchronizationSql(target, report, result)).toBe(sql);
    expect(result.sql).toContain(sql);
  });
  it('待移除的索引不能作为同批新增外键的支持键', () => {
    const source = snapshot('`id` int, CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `parent` (`id`)', 'source');
    const target = snapshot('`id` int, KEY `old` (`id`)', 'target');
    const result = preview(source, target);
    expect(result.statements).toEqual([]);
    expect(result.blocked.find(item => item.name === 'fk')?.reasons.join('')).toContain('缺少明确');
  });
  it.each(['方言', '版本', '模式', '字符集', '未知约束'])('%s 不明确时不搬运原始 DDL', kind => {
    const a = snapshot('`id` int, `a` int'), b = snapshot('`id` int');
    if (kind === '方言') b.context.dialect = 'mariadb' as 'mysql';
    if (kind === '版本') b.serverVersion = '5.7.44';
    if (kind === '模式') b.normalizedMode = 'NO_BACKSLASH_ESCAPES';
    if (kind === '字符集') b.tableEncoding.collation = 'utf8mb4_general_ci';
    if (kind === '未知约束') a.source = a.source.replace('`a` int', '`a` int, CHECK (`id` > 0)');
    const result = preview(a, b, ['a']); expect(result.statements).toEqual([]); expect(result.blocked[0].reasons.length).toBeGreaterThan(0);
  });
  it('被阻止的生成字段不能成为后续索引的依赖', () => {
    const result = preview(snapshot('`id` int, `g` int GENERATED ALWAYS AS (`id` + 1) STORED, KEY `ig` (`g`)'), snapshot('`id` int'));
    expect(result.statements).toEqual([]); expect(result.blocked.map(item => item.name)).toContain('ig');
  });
  it('原表尾选项不同或分区定义阻止原片段搬运，自增运行计数差异不影响判断', () => {
    const a = snapshot('`id` int, `a` int'), b = snapshot('`id` int');
    b.source = b.source.replace('ENGINE=InnoDB', 'ENGINE=MyISAM');
    expect(preview(a, b, ['a']).blocked[0].reasons.join('')).toContain('表尾');
    b.source = b.source.replace('ENGINE=MyISAM', 'ENGINE=InnoDB') + ' PARTITION BY HASH (`id`) PARTITIONS 2';
    expect(preview(a, b, ['a']).statements).toEqual([]);
    const c = snapshot('`id` int, `a` int'), d = snapshot('`id` int');
    c.source += ' AUTO_INCREMENT=123'; d.source += ' AUTO_INCREMENT=456';
    expect(preview(c, d).statements).toHaveLength(1);
  });
  it('未知或未支持版本不能凭两侧相同文本生成 SQL', () => {
    for (const version of ['未知', '9.0.1']) {
      const a = snapshot('`id` int, `a` int'), b = snapshot('`id` int'); a.serverVersion = version; b.serverVersion = version;
      expect(preview(a, b).statements).toEqual([]);
    }
  });
  it('外键删除标记破坏性，先删除旧外键再新增字段与键，跨库父表不自动映射', () => {
    const body = '`id` int, KEY `i` (`id`), CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `parent` (`id`)';
    const drop = preview(snapshot('`id` int, KEY `i` (`id`), `a` int'), snapshot(body));
    expect(drop.statements[0]).toMatchObject({ category: 'foreignKeys', destructive: true }); expect(drop.statements[0].sql).toContain('DROP FOREIGN KEY `fk`');
    const blocked = preview(snapshot(body), snapshot('`id` int, KEY `i` (`id`)', 'target', 'another_db'));
    expect(blocked.blocked.find(row => row.name === 'fk')?.reasons.join('')).toContain('不能自动映射');
  });
  it('已选外键删除可纳入同步 ALTER，并保留破坏性标记', () => {
    const source = snapshot('`id` int, KEY `i` (`id`)');
    const target = snapshot('`id` int, KEY `i` (`id`), CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `parent` (`id`)');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'snapshot', expiresAt: new Date(Date.now() + 120000).toISOString() };
    const result = buildSchemaComparePreview(source, target, report, [{ category: 'foreignKeys', name: 'fk' }]);
    expect(result.statements[0]).toMatchObject({ category: 'foreignKeys', destructive: true });
    expect(schemaSynchronizationSql(target, report, result)).toContain('DROP FOREIGN KEY `fk`');
  });
  it('同名外键用两个独立 ALTER 完成切换与恢复原名，所选新增字段在第一条执行', () => {
    const source = snapshot('`id` int, `bonus` int DEFAULT 8, KEY `i` (`id`), CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `new_parent` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT', 'source');
    const target = snapshot('`id` int, KEY `i` (`id`), CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `old_parent` (`id`) ON DELETE RESTRICT ON UPDATE RESTRICT', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES';
    const result = preview(source, target);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'snapshot', expiresAt: result.expiresAt };
    const temporaryName = result.statements[1].foreignKeyReplacement!.temporaryName;
    expect(temporaryName).toMatch(/^tabrelio_fk_[0-9a-f]{32}$/);
    const sql = schemaSynchronizationSql(target, report, result)!;
    expect(sql.split(';\n')).toEqual([
      expect.stringContaining('DROP FOREIGN KEY `fk`,\n  ADD CONSTRAINT `' + temporaryName + '` FOREIGN KEY (`id`) REFERENCES `db`.`new_parent`'),
      expect.stringContaining('DROP FOREIGN KEY `' + temporaryName + '`,\n  ADD CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `db`.`new_parent`'),
    ]);
    expect(sql).toContain('ADD COLUMN `bonus` int DEFAULT 8');
    expect(result.sql.split('\n').filter(line => !line.startsWith('-- ')).join('\n')).toBe(sql);
    source.serverVersion = target.serverVersion = '5.7.44';
    const older = preview(source, target);
    expect(older.statements).toHaveLength(0);
    expect(older.blocked[0].reasons).toContain('目标版本尚未验证同名外键的两步同步');
  });
  it.each([
    ['mysql', '8.4.11', true],
    ['mariadb', '11.4.13-MariaDB', true],
    ['mysql', '8.0.46', true],
    ['mariadb', '10.11.19-MariaDB', true],
    ['mysql', '5.7.44', false],
  ] as const)('%s %s 外键增删使用相同的单条审查及执行 SQL，或整批阻止', (dialect, version, supported) => {
    const columns = '`id` int, KEY `i` (`id`)';
    const foreign = (name: string) => `CONSTRAINT \`${name}\` FOREIGN KEY (\`id\`) REFERENCES \`parent\` (\`id\`) ON DELETE CASCADE ON UPDATE RESTRICT`;
    const source = snapshot(`${columns}, ${foreign('fk_new')}`, 'source');
    const target = snapshot(`${columns}, ${foreign('fk_old')}`, 'target');
    for (const side of [source, target]) {
      side.context = { ...side.context, dialect };
      side.serverVersion = version;
      side.normalizedMode = 'STRICT_TRANS_TABLES';
    }
    target.foreignKeyAvailability = { fk_new: 'available' };
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'snapshot', expiresAt: new Date().toISOString() };
    const result = preview(source, target);
    const sql = schemaSynchronizationSql(target, report, result);
    if (supported) {
      expect(result.blocked).toEqual([]);
      expect(result.statements).toMatchObject([{ name: 'fk_old', destructive: true }, { name: 'fk_new', destructive: false }]);
      expect(sql?.split('\n  ')).toEqual([
        'ALTER TABLE `db`.`target` DROP FOREIGN KEY `fk_old`,',
        'ADD CONSTRAINT `fk_new` FOREIGN KEY (`id`) REFERENCES `db`.`parent` (`id`) ON DELETE CASCADE ON UPDATE RESTRICT,',
        'ALGORITHM=COPY,',
        'LOCK=SHARED;',
      ]);
      expect(result.sql.split('\n').filter(line => !line.startsWith('-- ')).join('\n')).toBe(sql);
    } else {
      expect(sql).toBeUndefined();
      expect(result.statements).toEqual([]);
      expect(result.sql).not.toMatch(/^ALTER TABLE/m);
      expect(result.blocked).toHaveLength(2);
      expect(result.blocked.every(item => item.reasons.join('').includes('同一条 ALTER 内的外键增删'))).toBe(true);
      // 禁止通过单项计划拼接绕过版本判断。
      const single = [preview(source, target, ['fk_new']), preview(source, target, ['fk_old'])];
      const forgedMixed = { ...single[0], statements: single.flatMap(item => item.statements) };
      expect(schemaSynchronizationSql(target, report, forgedMixed)).toBeUndefined();
    }
  });
  it('跨系列外键使用目标根库并配对重命名的自引用，拒绝把其它表配成自引用', () => {
    const columns = '`id` int NOT NULL, `ref` int, PRIMARY KEY (`id`), KEY `ix_ref` (`ref`)';
    const key = (parent: string) => `CONSTRAINT \`fk_ref\` FOREIGN KEY (\`ref\`) REFERENCES ${parent} (\`id\`) ON DELETE SET NULL`;
    const source = snapshot(columns + ', ' + key('`origin_table`'), 'origin_table', 'origin_db');
    const target = snapshot(columns, 'copy_table', 'copy_db');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '10.11.19-MariaDB';
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    target.foreignKeyAvailability = { fk_ref: 'available' };
    const plan = preview(source, target, ['fk_ref']);
    expect(plan.blocked).toEqual([]);
    expect(plan.statements[0].sql).toContain('REFERENCES `copy_db`.`copy_table`');
    const expected = snapshot(columns + ', ' + key('`copy_table`') + ' ON UPDATE RESTRICT', target.target.table, target.target.database);
    expected.context = target.context;
    expected.serverVersion = target.serverVersion;
    expect(compareSchemaSnapshots(source, expected).rows.find(row => row.name === 'fk_ref')?.status).toBe('same');
    source.source = source.source.replace('REFERENCES `origin_table`', 'REFERENCES `copy_table`');
    expect(preview(source, target, ['fk_ref']).blocked[0].reasons.join('')).toContain('指向目标子表自身');
  });
  it('跨系列 CHECK 按目标模式重新编码字符串并核对引用字段', () => {
    const source = snapshot("`code` varchar(24), `qty` int, CONSTRAINT `ck_code` CHECK(code <> '甲\\乙'), CONSTRAINT `ck_qty` CHECK(qty >= 4)", 'source');
    source.context = { dialect: 'mariadb', mode: { ansiQuotes: false, noBackslashEscapes: true } };
    source.serverVersion = '11.4.13-MariaDB';
    const target = snapshot('`code` varchar(18), `qty` int, CONSTRAINT `ck_qty` CHECK(`qty` >= 0)', 'target');
    target.normalizedMode = 'STRICT_TRANS_TABLES';
    expect(preview(source, target, ['ck_code']).blocked[0].reasons.join('')).toContain('CHECK 引用的目标字段「code」尚未配对');
    const plan = preview(source, target);
    expect(plan.blocked).toEqual([]);
    expect(plan.sql).toContain("ADD CONSTRAINT `ck_code` CHECK (\n`code` <> '甲\\\\乙'\n) ENFORCED");
    expect(plan.statements.map(statement => statement.checkChange)).toEqual([undefined, 'add', 'replace']);
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'id', expiresAt: plan.expiresAt };
    expect(schemaSynchronizationSql(target, report, plan)).toContain('ALGORITHM=COPY,\n  LOCK=SHARED;');
  });
  it('跨系列 CHECK 保留各自的生效能力并阻止无法核对的源表达式', () => {
    const source = snapshot('`qty` int, CONSTRAINT `ck_amount` CHECK(qty > 0) NOT ENFORCED', 'source');
    const target = snapshot('`qty` int', 'target');
    target.context = { ...target.context, dialect: 'mariadb' };
    target.serverVersion = '11.4.13-MariaDB';
    expect(preview(source, target, ['ck_amount']).blocked[0].reasons.join('')).toContain('目标不支持所选生效状态');
    source.source = source.source.replace('qty > 0', 'POW(qty,2) > 0');
    expect(preview(source, target, ['ck_amount']).blocked[0].reasons.join('')).toContain('无法跨系列核对的语法或函数');
    expect(preview(target, source, ['ck_amount']).statements[0]).toMatchObject({ checkChange: 'drop' });
  });
  it('支撑索引可独立新增，外键仍因未核验全库名称而阻止整批预览', () => {
    const a = snapshot('`id` int, KEY `i` (`id`), CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `parent` (`id`)');
    const b = snapshot('`id` int', 'target');
    expect(preview(a, b, ['fk']).statements).toEqual([]);
    const index = preview(a, b, ['i']); expect(index.statements.map(item => item.category)).toEqual(['indexes']);
    const result = preview(a, b); expect(result.statements).toEqual([]); expect(result.blocked.find(row => row.name === 'fk')?.reasons.join('')).toContain('完整外键命名空间');
  });
  it('目标库完整外键名称目录确认无冲突后允许新增出向外键', () => {
    const source = snapshot('`id` int, KEY `i` (`id`), CONSTRAINT `fk` FOREIGN KEY (`id`) REFERENCES `parent` (`id`)');
    const target = snapshot('`id` int, KEY `i` (`id`)', 'target');
    source.normalizedMode = target.normalizedMode = 'STRICT_TRANS_TABLES'; target.foreignKeyAvailability = { fk: 'available' };
    const report = { ...compareSchemaSnapshots(source, target), snapshotId: 'snapshot', expiresAt: new Date(Date.now() + 120000).toISOString() };
    const result = buildSchemaComparePreview(source, target, report, [{ category: 'foreignKeys', name: 'fk' }]);
    expect(result.blocked).toEqual([]); expect(result.statements).toHaveLength(1); expect(result.statements[0].sql).toContain('ADD CONSTRAINT `fk` FOREIGN KEY');
    expect(schemaSynchronizationSql(target, report, result)).toContain('ADD CONSTRAINT `fk` FOREIGN KEY');
    target.foreignKeyAvailability = { fk: 'conflict' };
    expect(buildSchemaComparePreview(source, target, report, [{ category: 'foreignKeys', name: 'fk' }]).blocked[0].reasons).toContain('目标库已有外键占用该名称，请在外键编辑器中选用其它名称');
  });
  it('定义比较识别FULLTEXT不会自动开放其ADD审查稿', () => {
    const result = preview(snapshot('`body` varchar(40),FULLTEXT KEY `ft` (`body`)'), snapshot('`body` varchar(40)', 'target'), ['ft']);
    expect(result.statements).toEqual([]); expect(result.blocked.find(item => item.name === 'ft')?.reasons.join('')).toContain('索引属性');
  });
  it('目标FULLTEXT不能冒充外键支撑，真实BTREE只消除支撑不足而不绕过命名空间门槛', () => {
    const source = snapshot('`body` varchar(40),KEY `support` (`body`),CONSTRAINT `fk` FOREIGN KEY (`body`) REFERENCES `parent` (`body`)', 'source');
    const target = snapshot('`body` varchar(40),FULLTEXT KEY `ft` (`body`)', 'target');
    const missing = preview(source, target, ['fk']);
    expect(missing.statements).toEqual([]); expect(missing.blocked.find(item => item.name === 'fk')?.reasons.join('')).toContain('缺少明确的完整前导支撑索引');
    const selected = preview(source, target, ['support', 'fk']), reasons = selected.blocked.find(item => item.name === 'fk')?.reasons.join('') ?? '';
    expect(reasons).not.toContain('缺少明确的完整前导支撑索引'); expect(reasons).toContain('完整外键命名空间'); expect(selected.statements).toEqual([]);
  });
  it('拒绝渲染侧注入配置、SQL、重复项、任意对象和过大选择', () => {
    const target = { connectionId: 'c', database: 'db', table: 't' };
    expect(() => validateCommand('schema.compare', { taskId: 't', source: { ...target, password: '秘密' }, target })).toThrow();
    expect(() => validateCommand('schema.compare', { taskId: 't', source: target, target, connectionRevision: 3 })).toThrow();
    const item = { category: 'columns', name: 'a' };
    for (const selections of [[item, item], Array.from({ length: 101 }, (_, i) => ({ ...item, name: String(i) })), [{ ...item, sql: 'DROP TABLE t' }]]) expect(() => validateCommand('schema.comparePreview', { snapshotId: 's', selections })).toThrow();
    expect(() => preview(snapshot('`id` int'), snapshot('`id` int'), ['id'])).toThrow('已相同');
  });
});
