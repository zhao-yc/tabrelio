import { expect, it } from 'vitest';
import { planCrossEngineMysqlColumnOrder } from '../../src/engine/crossEngineMysqlColumnOrder';
import { verifySchemaColumnOrder } from '../../src/engine/schemaCompareColumnRenames';
import { appliedCrossEngineStructureFields, chooseCrossEngineStructureDifferences, crossEngineDataComparisonAfterStructureSync, crossEngineStructureComparisonAfterSync,
  matchesCrossEngineDifference, retainCrossEngineStructureSelection } from '../../src/renderer/crossEngineStructureSelection';
import {
  crossEngineStructureChangeLimit, crossEngineStructureReviewOnly, crossEngineStructureStatements,
  type CrossEngineStructureApplyResult, type CrossEngineStructureOperation, type CrossEngineStructureReferencePair,
  type CrossEngineStructureTableComparison,
} from '../../src/shared/crossEngineStructureCompare';
import { crossEngineStructureApplySchema, crossEngineStructureCompareSchema, crossEngineTransferCompareSchema } from '../../src/shared/postgresMysqlTransfer';
import { comparisonSnapshot } from './schema-compare-fixtures';

function pair(target: string, fields: CrossEngineStructureOperation[],
  references: CrossEngineStructureReferencePair[] = []): CrossEngineStructureTableComparison {
  return { source: target, target, sourceComment: '', targetComment: '', columns: [], keys: [],
    plan: { stamp: target, confirmation: 'target.' + target, tableSql: target, mysql: true, fields, references } };
}

const add: CrossEngineStructureOperation = { kind: 'add', id: 'add:1', name: 'ref', target: 'ref', clause: 'ADD COLUMN ref int' };
const check: CrossEngineStructureOperation = { kind: 'check', action: 'add', id: 'check:1', name: 'positive_ref', target: 'positive_ref',
  expression: 'ref > 0', requires: [add.id], clause: 'ADD CHECK (ref > 0)' };
const foreign: CrossEngineStructureOperation = { kind: 'foreign', action: 'add', id: 'foreign:1', name: 'parent_fk', target: 'parent_fk',
  definition: { name: 'parent_fk', parent: 'PARENT', columns: ['ref'], parentColumns: ['id'],
    onUpdate: 'NO ACTION', onDelete: 'NO ACTION', portable: true },
  requires: [add.id], clause: 'ADD FOREIGN KEY (ref) REFERENCES parent (id)' };
const create = (target: string, parent: string): CrossEngineStructureOperation => ({
  kind: 'create', id: 'create:0', name: target, target, statements: [`CREATE TABLE ${target} (id int)`], foreign: [], parents: [parent],
});
const reference = (target: string): CrossEngineStructureReferencePair => ({ source: target, target, create: true });
const comment: CrossEngineStructureOperation = { kind: 'table-comment', id: 'table-comment:0', name: '', target: '', value: '备注', clause: "COMMENT='备注'" };
const tables = [
  pair('child', [add, check, foreign, comment], [reference('parent')]),
  pair('parent', [create('parent', 'root')], [reference('root')]),
  pair('root', [create('root', 'parent')], [reference('parent')]),
  pair('other', [comment]),
];
const unchanged: CrossEngineStructureApplyResult = { added: 0, changedDefaults: 0, changedNullability: 0, widened: 0,
  changedColumnComments: 0, changedTableComment: false, addedKeys: 0, addedIndexes: 0, replacedIndexes: 0, addedForeignKeys: 0 };

it('从回执按原方向和顺序重比，核验后的改名、补列及建表生效，未知结果不沿用旧状态', () => {
  const rename: CrossEngineStructureOperation = { kind: 'rename-column', id: 'rename-column:2', name: 'ref_code',
    from: 'legacy_code', target: 'ref_code', renameSql: 'ALTER TABLE child RENAME COLUMN legacy_code TO ref_code' };
  const createParent = create('parent', 'root');
  const request = crossEngineStructureCompareSchema.parse({
    direction: 'mysql-to-postgres', source: { connectionId: 'mysql', database: 'source' },
    target: { connectionId: 'pg', database: 'target' }, taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd', tables: [
      { source: 'child', target: '"public"."child"', fields: [{ source: 'ref_code', target: 'legacy_code' }] },
      { source: 'parent', target: '"public"."parent"', create: true, fields: [{ source: 'id', target: 'id' }] },
      { source: 'root', target: '"public"."root"', create: true, fields: [{ source: 'id', target: 'id' }] },
      { source: 'tail', target: '"public"."tail"' },
    ],
  });
  const comparison = { tables: [pair('child', [rename, add, comment]), pair('parent', [createParent])] };
  const selections = [{ tableIndex: 0, stamp: 'child', selected: [rename.id, add.id] }, { tableIndex: 1, stamp: 'parent', selected: [createParent.id] }];
  const followUp = crossEngineStructureComparisonAfterSync(request, comparison, selections, [
    { tableIndex: 0, stage: 'verified', changes: { ...unchanged, renamedColumns: 1, added: 1 }, warnings: 0 },
    { tableIndex: 1, stage: 'verified', changes: { ...unchanged, created: true }, warnings: 0 },
    { tableIndex: 2, stage: 'unverified', warnings: null },
    { tableIndex: 3, stage: 'not-sent', warnings: null },
  ]);
  expect(followUp.omitted).toBe(1);
  expect(crossEngineStructureCompareSchema.parse(followUp.request)).toEqual({ ...request, tables: [
    { ...request.tables[0], fields: [{ source: 'ref_code', target: 'ref_code' }, { source: 'ref', target: 'ref' }] },
    { ...request.tables[1], create: undefined }, request.tables[3],
  ] });
  expect(request.tables[0].fields).toEqual([{ source: 'ref_code', target: 'legacy_code' }]);
  expect(request.tables[1].create).toBe(true);
  const inForm = appliedCrossEngineStructureFields([{ source: 'legacy_code', target: 'ref_code' }], [rename, add], true);
  expect(inForm.fields).toEqual([{ source: 'ref_code', target: 'ref_code' }, { source: 'ref', target: 'ref' }]);
  expect(inForm.sourceName('legacy_code')).toBe('ref_code');
  expect(inForm.targetName('legacy_code')).toBe('legacy_code');
});

it('反向结构同步改名后更新共用来源的所有数据配对，跳过失去筛选字段和结果待核对的表', () => {
  const scope = { source: { connectionId: 'pg', database: 'left' }, target: { connectionId: 'mysql', database: 'right' },
    taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd' };
  const shared = '"public"."shared"', pending = '"public"."pending"', removed = '"public"."removed"';
  const data = crossEngineTransferCompareSchema.parse({ ...scope, tables: [
    ...[shared, shared, pending, removed].map((source, index) => ({
      source, target: 'net_' + index, fields: [{ source: 'legacy_code', target: 'item_code' }], compareKey: ['item_code'],
      filter: { mode: 'all', rules: [{ column: 'legacy_code', operator: '=', value: '7' }] },
      targetFilter: { mode: 'all', rules: [{ column: 'item_code', operator: '>=', value: '1' }] },
    })),
    { source: '"public"."untouched"', target: 'untouched', fields: [{ source: 'id', target: 'id' }] },
  ] });
  const structure = crossEngineStructureCompareSchema.parse({ ...scope, direction: 'mysql-to-postgres',
    source: scope.target, target: scope.source, tables: [
      { source: 'net_0', target: shared }, { source: 'net_2', target: pending }, { source: 'net_3', target: removed },
    ] });
  const rename = { kind: 'rename-column', id: 'rename-column:1', name: 'item_code', target: 'item_code', from: 'legacy_code', renameSql: '' } as const;
  const drop = { kind: 'drop-column', id: 'drop-column:1', name: 'legacy_code', target: 'legacy_code', clause: '' } as const;
  const comparison = { tables: [pair(shared, [rename, add]), pair(pending, [rename]), pair(removed, [drop])] };
  const selections = [{ tableIndex: 0, stamp: shared, selected: [rename.id, add.id] },
    { tableIndex: 1, stamp: pending, selected: [rename.id] }, { tableIndex: 2, stamp: removed, selected: [drop.id] }];
  const next = crossEngineDataComparisonAfterStructureSync({ request: data, omitted: [] }, structure, comparison, selections, [
    { tableIndex: 0, stage: 'verified', changes: { ...unchanged, renamedColumns: 1, added: 1 }, warnings: 0 },
    { tableIndex: 1, stage: 'unverified', warnings: null },
    { tableIndex: 2, stage: 'verified', changes: { ...unchanged, droppedColumns: 1 }, warnings: 0 },
  ]);
  expect(crossEngineTransferCompareSchema.parse(next.request)).toEqual({ ...data, tables: [
    ...data.tables.slice(0, 2).map(table => ({ ...table, fields: [{ source: 'item_code', target: 'item_code' }],
      filter: { mode: 'all', rules: [{ column: 'item_code', operator: '=', value: '7' }] } })),
    data.tables[4],
  ] });
  expect(next.omitted).toEqual([
    { source: pending, target: 'net_2', reason: 'unverified' }, { source: removed, target: 'net_3', reason: 'removed-field' },
  ]);
  expect(crossEngineDataComparisonAfterStructureSync(next, structure, comparison, [], [])).toEqual(next);
});

it('同向结构改名保留目标复合键顺序与筛选分组，并维持未发送表的配置', () => {
  const scope = { source: { connectionId: 'pg', database: 'left' }, target: { connectionId: 'mysql', database: 'right' },
    taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd' };
  const targetFilter = { mode: 'all', rules: [{ column: 'code_old', operator: '>=', value: '7' }, { column: 'tenant', operator: '=', value: '2' }],
    group: { mode: 'all', children: [0, { mode: 'any', children: [1] }] } };
  const data = crossEngineTransferCompareSchema.parse({ ...scope, tables: ['a', 'b'].map(target => ({
    source: '"public"."items"', target, fields: [{ source: 'code', target: 'code_old' }, { source: 'tenant', target: 'tenant' }],
    compareKey: ['tenant', 'code_old'], targetFilter,
  })) });
  const structure = crossEngineStructureCompareSchema.parse({ ...scope, tables: [
    { source: '"public"."items"', target: 'a' }, { source: '"public"."items"', target: 'b' },
  ] });
  const rename = { kind: 'rename-column', id: 'rename-column:1', name: 'code', target: 'code', from: 'code_old', renameSql: '' } as const;
  const next = crossEngineDataComparisonAfterStructureSync({ request: data, omitted: [] }, structure,
    { tables: [pair('a', [rename]), pair('b', [rename])] }, [{ tableIndex: 0, stamp: 'a', selected: [rename.id] }], [
      { tableIndex: 0, stage: 'verified', changes: { ...unchanged, renamedColumns: 1 }, warnings: 0 },
      { tableIndex: 1, stage: 'not-sent', warnings: null },
    ]);
  expect(crossEngineTransferCompareSchema.parse(next.request).tables).toEqual([{
    ...data.tables[0], fields: [{ source: 'code', target: 'code' }, { source: 'tenant', target: 'tenant' }],
    compareKey: ['tenant', 'code'], targetFilter: { ...targetFilter, rules: [{ ...targetFilter.rules[0], column: 'code' }, targetFilter.rules[1]] },
  }, data.tables[1]]);
  expect(next.omitted).toEqual([]);
});

it('已同步生成列可继续比较，写入草稿只带入普通输入字段', () => {
  const calculated: CrossEngineStructureOperation = { kind: 'add', id: 'add:3', name: 'subtotal', target: 'total', clause: '',
    generation: { expression: 'price * qty', key: 'formula', references: ['price', 'qty'] }, requires: [add.id] };
  expect(appliedCrossEngineStructureFields([], [add, calculated]).fields).toEqual([{ source: add.name, target: add.target }]);
  expect(appliedCrossEngineStructureFields([], [add, calculated], false, true).fields).toEqual([
    { source: add.name, target: add.target }, { source: 'subtotal', target: 'total' },
  ]);
});

it('通过结构同步输入校验提交生成列替换，并只导出审阅稿', () => {
  const selected = ['generation:2'];
  const input = { taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd',
    source: { connectionId: 'pg', database: 'left' }, target: { connectionId: 'mysql', database: 'right' },
    tables: [{ source: '"public"."items"', target: 'items' }], stamp: 'a'.repeat(64), confirmation: 'right.items', selected };
  expect(crossEngineStructureApplySchema.parse(input).selected).toEqual(selected);
  expect(crossEngineStructureReviewOnly(selected)).toBe(true);
});

it('同方向刷新只保留相同计划，逐级取消依赖已变化父表的操作', () => {
  const [child, parent, root, other] = tables;
  const previous = new Map([[child.target, [add.id, check.id, foreign.id, comment.id]],
    [parent.target, ['create:0']], [root.target, ['create:0']], [other.target, [comment.id]]]);
  expect(retainCrossEngineStructureSelection(tables, previous)).toEqual(previous);
  const changedRoot = { ...root, plan: { ...root.plan!, stamp: 'root-new' } };
  const changedOther = { ...other, plan: { ...other.plan!, stamp: 'other-new' } };
  expect(retainCrossEngineStructureSelection([changedOther, changedRoot, parent, child], previous)).toEqual(
    new Map([[child.target, [add.id, check.id, comment.id]]]));
  expect(previous.get(child.target)).toContain(foreign.id);
});

it('常规字段批选排除删除，显式删除类别产生受限 SQL 和审阅稿', () => {
  const drop = { kind: 'drop-column', id: 'drop-column:2', name: 'old ref', target: 'old ref', clause: 'DROP COLUMN "old ref" RESTRICT' } as const;
  const table = pair('target', [add, drop]);
  const plan = { ...table.plan!, mysql: false, tableSql: 'ONLY "public"."target"' };
  const plans = [{ ...table, plan }], scope = new Set([0]);
  for (const category of ['all', 'columns'] as const)
    expect(chooseCrossEngineStructureDifferences(plans, new Map(), scope, category, true))
      .toEqual({ selection: new Map([[plan.stamp, [add.id]]]), changed: 1, dependencies: 0 });
  expect(chooseCrossEngineStructureDifferences(plans, new Map(), scope, 'drop-column', true, ' OLD REF '))
    .toEqual({ selection: new Map([[plan.stamp, [drop.id]]]), changed: 1, dependencies: 0 });
  expect(crossEngineStructureReviewOnly([drop.id, add.id])).toBe(true);
  expect(crossEngineStructureReviewOnly([add.id])).toBe(false);
  expect(crossEngineStructureStatements(plan, [drop.id]))
    .toEqual(['ALTER TABLE ONLY "public"."target"\n  DROP COLUMN "old ref" RESTRICT']);
});

it('普通索引删除从常规和键类别排除，专用类别可按键列搜索，两端生成原生删除语句', () => {
  const drop = { kind: 'drop-index', id: 'drop-index:1', name: 'obsolete_idx', target: 'obsolete_idx', columns: ['old_value'] } as const;
  const mysql: CrossEngineStructureOperation = { ...drop, columns: [...drop.columns], clause: 'DROP INDEX `obsolete_idx`' };
  const postgres: CrossEngineStructureOperation = { ...drop, columns: [...drop.columns], dropIndex: 'DROP INDEX "public"."obsolete_idx" RESTRICT' };
  const table = pair('target', [add, mysql]), plan = table.plan!, scope = new Set([0]);
  expect(chooseCrossEngineStructureDifferences([table], new Map(), scope, 'all', true))
    .toEqual({ selection: new Map([[plan.stamp, [add.id]]]), changed: 1, dependencies: 0 });
  expect(chooseCrossEngineStructureDifferences([table], new Map(), scope, 'keys', true))
    .toEqual({ selection: new Map(), changed: 0, dependencies: 0 });
  expect(chooseCrossEngineStructureDifferences([table], new Map(), scope, 'drop-index', true, ' OLD_VALUE '))
    .toEqual({ selection: new Map([[plan.stamp, [drop.id]]]), changed: 1, dependencies: 0 });
  expect(crossEngineStructureReviewOnly([drop.id])).toBe(true);
  expect(crossEngineStructureStatements(plan, [drop.id]))
    .toEqual(['ALTER TABLE target\n  DROP INDEX `obsolete_idx`,\n  ALGORITHM=INPLACE']);
  expect(crossEngineStructureStatements({ ...plan, mysql: false, fields: [postgres] }, [drop.id]))
    .toEqual(['DROP INDEX "public"."obsolete_idx" RESTRICT']);

  const addingForeign = { ...foreign, existingSupport: [drop.target] };
  const mixed = { ...plan, fields: [add, mysql, addingForeign] };
  expect(() => crossEngineStructureStatements(mixed, [add.id, drop.id, foreign.id])).toThrow('请为外键「parent_fk」保留或补建支持索引');
  const replacement: CrossEngineStructureOperation = { kind: 'key', id: 'key:2', name: 'new_idx', target: 'new_idx', key: 'index',
    columns: ['ref'], requires: [add.id], checkNotNull: [], clause: 'ADD INDEX new_idx (ref)' };
  expect(crossEngineStructureStatements({ ...mixed, fields: [...mixed.fields, replacement] },
    [add.id, drop.id, foreign.id, replacement.id])[0]).toContain('DROP INDEX `obsolete_idx`,\n  ADD INDEX new_idx (ref),\n  ADD FOREIGN KEY');
});

it('只勾选指定类别及其传递依赖，父表互相引用时不会重复补选', () => {
  const original = new Map([['other', [comment.id]]]);
  const result = chooseCrossEngineStructureDifferences(tables, original, new Set([0]), 'foreign', true);
  expect(result).toEqual({ changed: 4, dependencies: 3, selection: new Map([
    ['other', [comment.id]], ['child', [add.id, foreign.id]], ['parent', ['create:0']], ['root', ['create:0']],
  ]) });
  expect(original).toEqual(new Map([['other', [comment.id]]]));
});

it('字段改名只在专用类别批选，可按旧名称搜索，并排在其它结构语句之后', () => {
  const rename: CrossEngineStructureOperation = { kind: 'rename-column', id: 'rename-column:1', name: 'new_ref',
    from: 'old_ref', target: 'new_ref', renameSql: 'ALTER TABLE ONLY "public"."target" RENAME COLUMN "old_ref" TO "new_ref"' };
  const table = pair('target', [rename, add]);
  const plan = { ...table.plan!, mysql: false, tableSql: 'ONLY "public"."target"' };
  const plans = [{ ...table, plan }], scope = new Set([0]);
  expect(chooseCrossEngineStructureDifferences(plans, new Map(), scope, 'all', true))
    .toMatchObject({ selection: new Map([[plan.stamp, [add.id]]]) });
  expect(chooseCrossEngineStructureDifferences(plans, new Map(), scope, 'rename-column', true, ' OLD_REF '))
    .toMatchObject({ selection: new Map([[plan.stamp, [rename.id]]]) });
  expect(crossEngineStructureReviewOnly([rename.id])).toBe(true);
  const adding = 'ALTER TABLE ONLY "public"."target"\n  ADD COLUMN ref int';
  expect(crossEngineStructureStatements(plan, [rename.id, add.id])).toEqual([adding, rename.renameSql]);
  expect(crossEngineStructureStatements(plan, [rename.id, add.id], { deferColumnRenames: true })).toEqual([adding]);
});

it('InnoDB 合并同表原位改名，拦截同表其它结构修改', () => {
  const first: CrossEngineStructureOperation = { kind: 'rename-column', id: 'rename-column:1', name: 'new_ref', from: 'old_ref',
    target: 'new_ref', renameSql: 'RENAME COLUMN `old_ref` TO `new_ref`' };
  const second: CrossEngineStructureOperation = { ...first, id: 'rename-column:2', name: 'new_note', from: 'old_note',
    target: 'new_note', renameSql: 'RENAME COLUMN `old_note` TO `new_note`' };
  const table = pair('target', [first, second, add]);
  const plan = { ...table.plan!, mysqlRenameAlgorithm: 'NOCOPY' as const };
  expect(crossEngineStructureStatements(plan, [first.id, second.id]))
    .toEqual(['ALTER TABLE target\n  RENAME COLUMN `old_ref` TO `new_ref`,\n  RENAME COLUMN `old_note` TO `new_note`,\n  ALGORITHM=NOCOPY']);
  expect(() => crossEngineStructureStatements(plan, [first.id, add.id])).toThrow('字段改名需与其它结构变更分次确认');
});

it('InnoDB 合并同表即时删列并阻止回退到其他算法', () => {
  const first: CrossEngineStructureOperation = { kind: 'drop-column', id: 'drop-column:2', name: 'old_ref', target: 'old_ref', clause: 'DROP COLUMN `old_ref`' };
  const second: CrossEngineStructureOperation = { kind: 'drop-column', id: 'drop-column:3', name: 'old_note', target: 'old_note', clause: 'DROP COLUMN `old_note`' };
  const table = pair('target', [first, second, add]), plan = table.plan!;
  expect(crossEngineStructureStatements(plan, [first.id, second.id]))
    .toEqual(['ALTER TABLE target\n  DROP COLUMN `old_ref`,\n  DROP COLUMN `old_note`,\n  ALGORITHM=INSTANT']);
  expect(() => crossEngineStructureStatements(plan, [first.id, add.id])).toThrow('即时删列需与其它结构变更分次确认');
});

it('按配对重排字段并保留未配对字段的位置，重排须显式勾选', () => {
  const snapshot = comparisonSnapshot('`memo` varchar(20) DEFAULT NULL, `local` int DEFAULT 7, `id` int NOT NULL, PRIMARY KEY (`id`)');
  const order = planCrossEngineMysqlColumnOrder(snapshot, ['id', 'memo'])!;
  expect(order.order).toEqual(['id', 'local', 'memo']);
  expect(order.moved).toEqual(['id', 'memo']);
  const table = pair('target', [order, add]), plan = table.plan!;
  expect(crossEngineStructureStatements(plan, [order.id])).toEqual([
    'ALTER TABLE target\n  MODIFY COLUMN `id` int NOT NULL FIRST,\n  MODIFY COLUMN `memo` varchar(20) DEFAULT NULL AFTER `local`,\n  ALGORITHM=INPLACE',
  ]);
  expect(crossEngineStructureReviewOnly([order.id])).toBe(true);
  expect(matchesCrossEngineDifference(order, 'all')).toBe(false);
  expect(matchesCrossEngineDifference(order, 'reorder-columns', 'memo')).toBe(true);
  expect(() => crossEngineStructureStatements(plan, [order.id, add.id])).toThrow('字段顺序需与其它结构变更分次确认');
});

it('重排回读允许服务器补写等价字符集，仍核对实际编码、默认值和顺序', () => {
  const before = comparisonSnapshot("`memo` varchar(20) COLLATE utf8mb4_bin DEFAULT '原值', `id` int NOT NULL");
  const body = "`id` int NOT NULL, `memo` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT '原值'";
  const after = comparisonSnapshot(body), order = ['id', 'memo'];
  expect(verifySchemaColumnOrder(before, after, order)).toBe(true);
  expect(verifySchemaColumnOrder(before, after, ['memo', 'id'])).toBe(false);
  expect(verifySchemaColumnOrder(before, comparisonSnapshot(body.replace('原值', '变更值')), order)).toBe(false);
  expect(verifySchemaColumnOrder(before, { ...after, encodings: after.encodings.map(encoding =>
    encoding.name === 'memo' ? { ...encoding, collation: 'utf8mb4_general_ci' } : encoding) }, order)).toBe(false);
});

it('删除约束只在专用类别勾选，InnoDB 同表分开删除和新增外键', () => {
  const old: CrossEngineStructureOperation = { kind: 'drop-constraint', constraint: 'foreign', id: 'drop-foreign:1',
    name: 'obsolete', target: 'obsolete', columns: ['old_ref'], parent: 'archive', clause: 'DROP FOREIGN KEY obsolete' };
  const table = pair('target', [add, foreign, old]), plan = table.plan!, scope = new Set([0]);
  expect(chooseCrossEngineStructureDifferences([table], new Map(), scope, 'all', true))
    .toEqual({ selection: new Map([[plan.stamp, [add.id, foreign.id]]]), changed: 2, dependencies: 0 });
  expect(chooseCrossEngineStructureDifferences([table], new Map(), scope, 'drop-constraint', true, 'archive'))
    .toEqual({ selection: new Map([[plan.stamp, [old.id]]]), changed: 1, dependencies: 0 });
  expect(crossEngineStructureReviewOnly([old.id])).toBe(true);
  expect(crossEngineStructureStatements(plan, [old.id])).toEqual(['ALTER TABLE target\n  DROP FOREIGN KEY obsolete,\n  ALGORITHM=INPLACE']);
  expect(() => crossEngineStructureStatements(plan, [old.id, add.id, foreign.id])).toThrow('同一张 InnoDB 表的删除外键与新增外键请分次确认');
});

it('取消勾选时保留其它类别仍需要的列与范围外仍需要的父表', () => {
  const selection = new Map([['child', [add.id, check.id, foreign.id, comment.id]], ['parent', ['create:0']], ['root', ['create:0']]]);
  expect(chooseCrossEngineStructureDifferences(tables, selection, new Set([0]), 'columns', false))
    .toEqual({ changed: 0, dependencies: 1, selection });
  expect(chooseCrossEngineStructureDifferences(tables, selection, new Set([1, 2]), 'create', false))
    .toEqual({ changed: 0, dependencies: 2, selection });
  expect(chooseCrossEngineStructureDifferences(tables, selection, new Set([0]), 'check', false))
    .toEqual({ changed: 1, dependencies: 0, selection: new Map([
      ['child', [add.id, foreign.id, comment.id]], ['parent', ['create:0']], ['root', ['create:0']],
    ]) });
});

it('整批检查每表上限和父表计划，任何失败都保留原来的勾选', () => {
  const selection = new Map([['other', [comment.id]]]);
  const many = Array.from({ length: crossEngineStructureChangeLimit + 1 }, (_, index): CrossEngineStructureOperation => ({
    ...add, id: `add:${index + 1}`, name: `col_${index}`, target: `col_${index}`,
  }));
  expect(chooseCrossEngineStructureDifferences([...tables, pair('many', many)], selection, new Set([0, 4]), 'all', true))
    .toEqual({ error: 'limit', table: 'many' });
  expect(chooseCrossEngineStructureDifferences(tables.slice(0, 1), selection, new Set([0]), 'foreign', true))
    .toEqual({ error: 'parent', table: 'parent' });
  expect(selection).toEqual(new Map([['other', [comment.id]]]));
});

it('字段别名、键列与外键父表都能命中，SQL 正文不参与字面搜索', () => {
  const renamed = { ...add, name: '旧编号', target: 'new.id' };
  const index: CrossEngineStructureOperation = { kind: 'key', key: 'index', id: 'key:1', name: 'idx_id', target: 'idx_id',
    columns: ['new.id'], checkNotNull: [], requires: [], clause: 'ADD INDEX idx_id (`new.id`)' };
  expect(matchesCrossEngineDifference(renamed, 'columns', '旧编号')).toBe(true);
  expect(matchesCrossEngineDifference(renamed, 'columns', 'new.id')).toBe(true);
  expect(matchesCrossEngineDifference(index, 'keys', 'new.id')).toBe(true);
  expect(matchesCrossEngineDifference(index, 'keys', 'newxid')).toBe(false);
  expect(matchesCrossEngineDifference(foreign, 'foreign', 'parent')).toBe(true);
  expect(matchesCrossEngineDifference(foreign, 'foreign', 'ref')).toBe(true);
  expect(matchesCrossEngineDifference(foreign, 'check', 'parent')).toBe(false);
  expect(matchesCrossEngineDifference(check, 'all', '> 0')).toBe(false);
});

it('按关键词批选及取消时保留其它命中条件之外的选项和依赖', () => {
  const selection = new Map([['child', [add.id, check.id]], ['other', [comment.id]]]);
  const selected = chooseCrossEngineStructureDifferences(tables, selection, new Set([0, 1, 2]), 'all', true, ' PARENT_FK ');
  expect(selected).toEqual({ changed: 3, dependencies: 2, selection: new Map([
    ['child', [add.id, check.id, foreign.id]], ['parent', ['create:0']], ['root', ['create:0']], ['other', [comment.id]],
  ]) });
  if ('error' in selected) throw Error('未完成批选');
  expect(chooseCrossEngineStructureDifferences(tables, selected.selection, new Set([0]), 'columns', false, ' REF'))
    .toEqual({ changed: 0, dependencies: 1, selection: selected.selection });
  expect(chooseCrossEngineStructureDifferences(tables, selected.selection, new Set([0]), 'all', false, 'POSITIVE'))
    .toEqual({ changed: 1, dependencies: 0, selection: new Map([
      ['child', [add.id, foreign.id]], ['parent', ['create:0']], ['root', ['create:0']], ['other', [comment.id]],
    ]) });
});
