import { describe, expect, it } from 'vitest';
import { orderSchemaCompareBatch, projectSchemaParentRename } from '../../src/engine/schemaCompareBatchOrder';
import { readSchemaCompareForeignKeys } from '../../src/engine/schemaCompare';
import { structureDocumentOf } from '../../src/engine/structureDefinition';
import { readTableForeignKeyDefinition } from '../../src/engine/tableForeignKeyDefinition';
import type { SchemaComparePreview } from '../../src/shared/schemaCompare';
import { comparisonSnapshot as snapshot } from './schema-compare-fixtures';

const columns = '`id` int NOT NULL, `code` int, PRIMARY KEY (`id`)';
const foreign = (name: string, parent: string) =>
  `CONSTRAINT \`${name}\` FOREIGN KEY (\`code\`) REFERENCES \`${parent}\` (\`code\`) ON DELETE RESTRICT ON UPDATE RESTRICT`;
const unique = 'UNIQUE KEY `uq` (`code`)';
const childIndex = 'KEY `ix` (`code`)';

function entry(table: string, sourceExtra: string[], targetExtra: string[], selections: [SchemaComparePreview['statements'][number]['category'], string][]) {
  const source = snapshot([columns, ...sourceExtra].join(', '), table);
  const target = snapshot([columns, ...targetExtra].join(', '), table);
  const preview: SchemaComparePreview = { target: target.target, direction: 'source-to-target', expiresAt: '', executable: false,
    sql: '', warnings: [], blocked: [], statements: selections.map(([category, name]) => ({ category, name, sql: '', destructive: false })) };
  return { source, target, preview };
}

describe('批量结构同步外键依赖', () => {
  it('混合批次先执行已排序的表结构，再保留触发器计划的相对顺序', () => {
    const triggerA = entry('a', [], [], [['triggers', 'audit_a']]);
    const triggerB = entry('b', [], [], [['triggers', 'audit_b']]);
    const child = entry('child', [childIndex, foreign('fk_child', 'parent')], [childIndex], [['foreignKeys', 'fk_child']]);
    const parent = entry('parent', [unique], [], [['indexes', 'uq']]);
    expect(orderSchemaCompareBatch([triggerA, child, triggerB, parent])).toEqual({
      order: [3, 1, 0, 2], dependencies: [{ table: 'child', parentTable: 'parent', foreignKey: 'fk_child' }],
    });
    expect(orderSchemaCompareBatch([triggerB, triggerA]).order).toEqual([0, 1]);
  });
  it('按已选择的新增父键将父表移到子表之前，无依赖表按就绪顺序保留', () => {
    const child = entry('child', [childIndex, foreign('fk_child', 'parent')], [childIndex], [['foreignKeys', 'fk_child']]);
    const parent = entry('parent', [unique], [], [['indexes', 'uq']]);
    const independent = entry('other', [unique], [], [['indexes', 'uq']]);
    expect(orderSchemaCompareBatch([child, independent, parent])).toEqual({
      order: [1, 2, 0], dependencies: [{ table: 'child', parentTable: 'parent', foreignKey: 'fk_child' }],
    });
    expect(orderSchemaCompareBatch([parent, child]).order).toEqual([0, 1]);
  });

  it('已经具有完整父键时保留用户顺序，子表不自动等待其它父表修改', () => {
    const child = entry('child', [childIndex, foreign('fk_child', 'parent')], [childIndex], [['foreignKeys', 'fk_child']]);
    const parent = entry('parent', [unique, childIndex], [unique], [['indexes', 'ix']]);
    expect(orderSchemaCompareBatch([child, parent])).toEqual({ order: [0, 1], dependencies: [] });
  });

  it('同名外键改指向时按新父键编排', () => {
    const child = entry('child', [childIndex, foreign('fk_child', 'parent')], [childIndex, foreign('fk_child', 'old_parent')], [['foreignKeys', 'fk_child']]);
    Object.assign(child.preview.statements[0], { destructive: true, foreignKeyReplacement: { temporaryName: 'temporary', finalClause: '测试' } });
    const parent = entry('parent', [unique], [], [['indexes', 'uq']]);
    expect(orderSchemaCompareBatch([child, parent])).toEqual({
      order: [1, 0], dependencies: [{ table: 'child', parentTable: 'parent', foreignKey: 'fk_child' }],
    });
  });

  it('跨系列以已配对的目标库编排父键，不使用源库名称', () => {
    const child = entry('child', [childIndex, foreign('fk_child', 'parent')], [childIndex], [['foreignKeys', 'fk_child']]);
    const parent = entry('parent', [unique], [], [['indexes', 'uq']]);
    for (const target of [child.target, parent.target]) {
      target.target.database = 'destination';
      target.context = { ...target.context, dialect: 'mariadb' };
      target.serverVersion = '11.4.13-MariaDB';
    }
    expect(orderSchemaCompareBatch([child, parent])).toEqual({
      order: [1, 0], dependencies: [{ table: 'child', parentTable: 'parent', foreignKey: 'fk_child' }],
    });
  });

  it('同系列跨库为异名父表排序，并拒绝用其它来源的预览替代父表配对', () => {
    const child = entry('child', [childIndex, foreign('fk_child', 'parent')], [childIndex], [['foreignKeys', 'fk_child']]);
    const parent = entry('parent', [unique], [], [['indexes', 'uq']]);
    child.target.target.database = parent.target.target.database = 'destination';
    parent.target.target.table = 'archive';
    parent.source.target.connectionId = child.source.target.connectionId;
    child.source.parentPairs = [{ source: 'child', target: 'child' }, { source: 'parent', target: 'archive' }];
    expect(orderSchemaCompareBatch([child, parent])).toEqual({
      order: [1, 0], dependencies: [{ table: 'child', parentTable: 'archive', foreignKey: 'fk_child' }],
    });
    parent.source.target.connectionId = '另一个来源';
    expect(() => orderSchemaCompareBatch([child, parent])).toThrow('来源与外键配对不一致');
  });

  it('父表批次移除当前唯一支持索引时阻止新增依赖该键的外键', () => {
    const child = entry('child', [childIndex, foreign('fk_child', 'parent')], [childIndex], [['foreignKeys', 'fk_child']]);
    const parent = entry('parent', [], [unique], [['indexes', 'uq']]);
    parent.preview.statements[0].indexChange = 'drop';
    expect(() => orderSchemaCompareBatch([child, parent])).toThrow('完整支持索引');
  });

  it('按改名后的索引编排新增外键，并只投影已有外键的父列元组', () => {
    const parent = entry('parent', [unique], [unique], [['columns', 'code']]);
    parent.target = snapshot([columns, unique].join(', ').replaceAll('`code`', '`old_code`'), 'parent');
    parent.preview.statements[0].renameColumnFrom = 'old_code';
    const existing = entry('existing', [childIndex], [childIndex, foreign('old_code', 'parent').replace('(`code`) ON', '(`old_code`) ON')],
      [['tableOptions', 'COMMENT']]);
    existing.target.provenForeignKeys = readTableForeignKeyDefinition(structureDocumentOf(existing.target), 'db', existing.target.serverVersion);
    const addition = entry('addition', [childIndex, foreign('fk_add', 'parent')], [childIndex], [['foreignKeys', 'fk_add']]);
    const plan = orderSchemaCompareBatch([existing, addition, parent]);
    expect(plan.order).toEqual([2, 0, 1]);
    expect(plan.dependencies).toEqual([
      { table: 'existing', parentTable: 'parent', foreignKey: 'old_code', parentColumnRename: true },
      { table: 'addition', parentTable: 'parent', foreignKey: 'fk_add', parentColumnRename: true },
    ]);
    const expected = plan.expectedTargets!.get(0)!;
    expect(expected.source).toBe(existing.target.source.replace('REFERENCES `parent` (`old_code`)', 'REFERENCES `parent` (`code`)'));
    expect(readSchemaCompareForeignKeys(expected).foreignKeys[0]).toMatchObject({ name: 'old_code', childColumnNames: ['code'], parentColumnNames: ['code'] });
    expect(plan.expectedTargets?.has(1)).toBe(false);
    addition.source.source = addition.source.source.replace('REFERENCES `parent` (`code`)', 'REFERENCES `parent` (`old_code`)');
    expect(() => orderSchemaCompareBatch([addition, parent])).toThrow('完整支持索引');
  });

  it('互相引用的已有父键可同批改名，先执行的一侧在另一侧提交后回读', () => {
    const a = entry('a', [unique, foreign('fk_a', 'b')], [unique, foreign('fk_a', 'b')], [['columns', 'code']]);
    const b = entry('b', [unique, foreign('fk_b', 'a')], [unique, foreign('fk_b', 'a')], [['columns', 'code']]);
    for (const item of [a, b]) {
      item.target.source = item.target.source.replaceAll('`code`', '`old_code`');
      item.target.encodings = item.target.encodings.map(column => column.name === 'code' ? { ...column, name: 'old_code' } : column);
      item.preview.statements[0].renameColumnFrom = 'old_code';
    }
    const plan = orderSchemaCompareBatch([a, b]);
    expect(plan.order).toEqual([0, 1]);
    expect(plan.dependencies).toEqual([
      { table: 'a', parentTable: 'b', foreignKey: 'fk_a', parentColumnRename: true, verifyAfterParent: true },
      { table: 'b', parentTable: 'a', foreignKey: 'fk_b', parentColumnRename: true },
    ]);
    expect(plan.lateParentReadbacks).toEqual(new Map([[1, [0]]]));
    expect(plan.expectedTargets?.has(0)).toBe(false);
    expect(readSchemaCompareForeignKeys(plan.expectedTargets!.get(1)!).foreignKeys[0])
      .toMatchObject({ childColumnNames: ['old_code'], parentColumnNames: ['code'] });
    const before = { ...a.target, source: a.target.source.replaceAll('`old_code`', '`code`').replace('REFERENCES `b` (`code`)', 'REFERENCES `b` (`old_code`)') };
    expect(projectSchemaParentRename(before, b.target, b.preview).source)
      .toBe(before.source.replace('REFERENCES `b` (`old_code`)', 'REFERENCES `b` (`code`)'));
    expect(orderSchemaCompareBatch([b, a]).lateParentReadbacks).toEqual(new Map([[1, [0]]]));
  });

  it('缺失或未选择的父键及 MySQL 8.4 的非标准父键阻止开始批量执行', () => {
    const child = entry('child', [childIndex, foreign('fk_child', 'parent')], [childIndex], [['foreignKeys', 'fk_child']]);
    const parent = entry('parent', [unique], [childIndex], []);
    expect(() => orderSchemaCompareBatch([child, parent])).toThrow('完整支持索引');
    for (const side of [child.source, child.target, parent.source, parent.target]) {
      side.context = { ...side.context, dialect: 'mariadb' };
      side.serverVersion = '11.4.13-MariaDB';
    }
    expect(orderSchemaCompareBatch([child, parent])).toEqual({ order: [0, 1], dependencies: [] });
  });

  it('两张表互相依赖对方本批新建的父键时阻止整批，已存在父键可解除循环', () => {
    const a = entry('a', [unique, foreign('fk_a', 'b')], [], [['indexes', 'uq'], ['foreignKeys', 'fk_a']]);
    const b = entry('b', [unique, foreign('fk_b', 'a')], [], [['indexes', 'uq'], ['foreignKeys', 'fk_b']]);
    expect(() => orderSchemaCompareBatch([a, b])).toThrow('循环外键依赖');
    a.target = entry('a', [unique], [unique], []).target;
    a.preview.statements.shift();
    expect(orderSchemaCompareBatch([a, b]).order).toEqual([1, 0]);
  });
});
