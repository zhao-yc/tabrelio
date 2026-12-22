import { describe, expect, it } from 'vitest';
import { canSetMode, replacementScope, reviewModes, stageModes, usesMatchKey, type ModeEdits,
  type TableMode, type TransferModes } from '../../src/renderer/transferBatchModes';
import { sqliteTableTransferModes, sqliteTableTransferUsesKey } from '../../src/shared/sqliteTableCreate';
import { postgresTableTransferModes, postgresTableTransferUsesKey } from '../../src/shared/postgresTableTransfer';
import { isMysqlDataTransferPrimaryMode, mysqlDataTransferTableModes } from '../../src/shared/mysqlDataTransfer';

const options: TransferModes<TableMode> = {
  family: 'sqlite', choices: sqliteTableTransferModes, batch: 'merge',
  rows: [{ source: 'a', target: 'Alpha', key: ['shop', 'sku'], filtered: true },
    { source: 'b', target: 'Beta', mode: 'merge' }, { source: 'c', target: 'Delta', mode: 'data' }],
};
const group = (...names: string[]) => new Set(names);
const empty: ModeEdits<TableMode> = new Map();
const [first, second, third] = options.rows;

describe('批量调整传输清单中的写入方式', () => {
  it('同一实际方式可以单独固定或恢复继承，撤销后不生成空改动', () => {
    const pinned = stageModes(options, empty, group('a'), 'merge');
    const inherit = stageModes(options, pinned, group('b'), undefined);
    expect([...inherit]).toEqual([['a', 'merge'], ['b', undefined]]);
    const review = reviewModes(options, inherit, group(), 'changed', '');
    expect(review.ready).toBe(true);
    expect(review.visible.map(item => item.next)).toEqual(['merge', 'merge']);
    expect(review.visible[0].row.key).toEqual(['shop', 'sku']);
    expect(review.visible[0].row.filtered).toBe(true);
    expect(stageModes(options, pinned, group('a'), undefined).size).toBe(0);
    expect(empty.size).toBe(0);
  });

  it('分组设置后按原方式及目标名筛选，隐藏待修改表或未处理勾选时不允许应用', () => {
    const both = stageModes(options, empty, group('a', 'b'), 'update-existing');
    const mixed = stageModes(options, both, group('b'), 'skip-existing');
    const hidden = reviewModes(options, mixed, group('b'), 'inherited', 'ALPHA');
    expect(hidden).toMatchObject({ ready: false, hiddenPicks: 1, hiddenChanges: 1 });
    expect(hidden.visible.map(item => item.next)).toEqual(['update-existing']);
    expect(reviewModes(options, mixed, group(), 'fixed', '').visible.map(item => item.next)).toEqual(['skip-existing', 'data']);
    expect(reviewModes(options, mixed, group('a'), '', '').ready).toBe(false);
    expect(reviewModes(options, mixed, group(), 'merge', '').ready).toBe(true);
    expect(first.mode).toBeUndefined();
    expect(second.mode).toBe('merge');
  });

  it('不能把已有表转为新建，不能把新建表切换到已有表默认方式，混选不得部分修改', () => {
    expect(canSetMode(options, first, 'data')).toBe(false);
    expect(canSetMode(options, third, undefined)).toBe(false);
    expect(stageModes(options, empty, group('a', 'c'), 'append')).toBe(empty);
    const result = stageModes(options, empty, group('c'), 'structure');
    expect([...result]).toEqual([['c', 'structure']]);
    expect(reviewModes(options, result, group(), '', '').ready).toBe(true);
  });

  it('拒绝失效的表、重复来源、跨引擎方式和未保存的字段编辑', () => {
    const changed = stageModes(options, empty, group('a'), 'append');
    expect(stageModes(options, changed, group('b', 'removed'), 'merge')).toBe(changed);
    expect(stageModes(options, changed, group('a'), 'insertMissing')).toBe(changed);
    for (const rows of [[second], [first, first], [{ ...first, editing: true }]]) {
      expect(reviewModes({ ...options, rows }, changed, group(), '', '').ready).toBe(false);
    }
  });

  it('按实际替换范围提示风险，PostgreSQL 改为替换时先要求明确范围', () => {
    const rows = [first, { ...second, targetFiltered: true }];
    const changes = stageModes(options, empty, group('a', 'b'), 'replace');
    expect(reviewModes({ ...options, rows }, changes, group(), '', '').full).toBe(1);
    expect(replacementScope('postgresql', 'replace', 'append', false)).toBe('required');
    expect(replacementScope('postgresql', 'replace', 'replace')).toBe('required');
    expect(replacementScope('postgresql', 'replace', 'replace', true)).toBe('filtered');
    expect(replacementScope('postgresql', 'replace', 'replace', false)).toBe('all');
    expect(replacementScope('mysql', 'replaceRange', 'replace')).toBe('filtered');
    expect(replacementScope('mysql', 'replace', 'replaceRange', true)).toBe('all');
  });

  it('按键方式与各引擎一致，MySQL 的条件替换只能用于已有表', () => {
    expect(sqliteTableTransferModes.filter(usesMatchKey)).toEqual(sqliteTableTransferModes.filter(sqliteTableTransferUsesKey));
    expect(postgresTableTransferModes.filter(usesMatchKey)).toEqual(postgresTableTransferModes.filter(postgresTableTransferUsesKey));
    expect(mysqlDataTransferTableModes.filter(usesMatchKey)).toEqual(mysqlDataTransferTableModes.filter(isMysqlDataTransferPrimaryMode));
    const mysql: TransferModes<TableMode> = { ...options, family: 'mysql', choices: mysqlDataTransferTableModes };
    expect(canSetMode(mysql, first, 'replaceRange')).toBe(true);
    expect(canSetMode(mysql, { ...third, mode: 'schema' }, 'replaceRange')).toBe(false);
  });
});
