import { expect, it } from 'vitest';
import { comparisonTableBatch } from '../../src/renderer/structureDataCompare';
import { matchRenameLink } from '../../src/renderer/compareStructureRenames';
import { transferRenameSession, transferRenameCurrent, renameTransferMapping, renameTransferKey,
  renameTargetFilters, type TransferStructureRow } from '../../src/renderer/transferStructureRenames';
import type { TransferDirectory } from '../../src/renderer/transferBatchColumns';

const source = { connectionId: 'from', database: 'main' }, target = { connectionId: 'to', database: 'main' };
const code = { source: 'code', target: 'sku' }, note = { source: 'note', target: 'label' };
const row: TransferStructureRow = {
  source: 'sales', target: 'orders', keyed: true, updateOnly: false, replacing: false, policy: '合并',
  fields: [code, { source: 'shop', target: 'shop' }, note], explicitKey: { name: 'idx', columns: ['shop', 'sku'] },
  sourceColumns: ['region'], targetColumns: ['label', 'label'],
};
const left: TransferDirectory = { primary: [], names: ['shop', 'code', 'note', 'region'], generated: [] };
const right: TransferDirectory = { primary: [], names: ['shop', 'code', 'note'], generated: [],
  keys: [{ name: 'idx', columns: ['shop', 'code'] }] };

function completed(input = row) {
  const batch = comparisonTableBatch('sqlite', source, target, [input])!;
  const session = transferRenameSession(batch, [input]);
  session.link.verified(input, [note, code]);
  return session.updates()[0];
}

it('只向原方向的已选表提供异名映射。接收原配对逐次核验的回执，忽略其他表及手工改配', () => {
  const other = { ...row, source: 'users', target: 'people' };
  const batch = comparisonTableBatch('mysql', source, target, [row])!;
  const { link, updates } = transferRenameSession(batch, [row, other]);
  expect(matchRenameLink(link, 'mysql', target, source)).toBeUndefined();
  expect(link.lookup(other)).toBeUndefined();
  expect(link.lookup(row)).toEqual([{ ...code, key: true }, { ...note, key: false }]);
  link.verified(other, [code]);
  link.verified(row, [{ ...note, source: 'other' }]);
  expect(updates()).toEqual([]);
  link.verified(row, [note]);
  expect(updates()[0].fields).toEqual([{ ...note, key: false }]);
  link.verified(row, [code, note]);
  const [change] = updates();
  expect(change.fields).toEqual(link.lookup(row));
  expect(change.filters).toEqual([{ ...note, key: false }]);
  expect(renameTransferKey(row.explicitKey, change)).toEqual({ name: 'idx', columns: ['shop', 'code'] });
  expect(renameTransferMapping([{ ...note, key: false }, { source: 'skip', target: null, key: false }], change)).toEqual([
    { source: 'note', target: 'note', key: false }, { source: 'skip', target: null, key: false },
  ]);
  expect(row.explicitKey?.columns).toEqual(['shop', 'sku']);
});

it('按 PostgreSQL 限定名匹配表，默认主键需要额外核对，保留区分大小写的目标条件', () => {
  const pg = { ...row, source: 'a"b', target: '"store"."a.b"', explicitKey: undefined };
  const batch = comparisonTableBatch('postgresql', source, target, [pg])!;
  const names = { source: '"public"."a""b"', target: pg.target };
  const { link, updates } = transferRenameSession(batch, [pg]);
  expect(link.implicitKey?.(names)).toBe(true);
  expect(transferRenameSession(batch, [pg, { ...pg, source: 'other', target: '\0' }]).link.lookup(names)).toHaveLength(2);
  expect(link.lookup({ ...names, source: '"other"."a""b"' })).toBeUndefined();
  link.verified(names, [note]);
  const [change] = updates();
  expect(change.original.source).toBe(pg.source);
  expect(change.rename('LABEL')).toBe('LABEL');
  expect(change.rename('label')).toBe('note');
  expect(transferRenameSession(batch, [pg, { ...pg, source: names.source }]).link.lookup(names)).toBeUndefined();
});

it('SQLite 一对多和外键转换列不能作为改名候选。精确值、停用条件和顺序保持原样', () => {
  const batch = comparisonTableBatch('sqlite', source, target, [row])!;
  const ambiguous = { ...row, fields: [code, { source: 'CODE', target: 'sku_2' }, note], converted: ['Label'] };
  expect(transferRenameSession(batch, [ambiguous]).link.lookup(row)).toBeUndefined();
  const change = completed();
  const rules = [{ column: 'LABEL', id: '1', value: '9007199254740993', enabled: false },
    { column: 'sku', id: '2', value: '001', enabled: true }];
  expect(renameTargetFilters(rules, change)).toEqual([{ ...rules[0], column: 'note' }, { ...rules[1], column: 'code' }]);
  expect(rules[0].column).toBe('LABEL');
  expect(transferRenameCurrent('sqlite', change, left, right)).toBe(true);
  expect(transferRenameCurrent('sqlite', change, left, { ...right, names: [...right.names, 'sKu'] })).toBe(false);
  expect(transferRenameCurrent('sqlite', change, left, { ...right, names: ['shop', 'note'] })).toBe(false);
  expect(transferRenameCurrent('sqlite', change, right, right)).toBe(false);
  expect(transferRenameCurrent('sqlite', completed({ ...row, targetColumns: ['label', 'NOTE'] }), left, right)).toBe(false);
  expect(() => transferRenameCurrent('sqlite', change, left, { ...right, keys: [{ name: 'idx', columns: ['code', 'shop'] }] })).toThrow();
});

it('MySQL 复用传输字段上限，超过数据比较的列数仍完整核对。来源目录变化不可丢掉跳过列', () => {
  const fields = Array.from({ length: 90 }, (_, i) => ({ source: 'n' + i, target: 'old' + i }));
  const names = fields.map(field => field.source);
  const wide = { ...row, keyed: false, explicitKey: undefined, sourceColumns: [], targetColumns: [], fields, mysqlSources: [...names, 'skip'] };
  const session = transferRenameSession(comparisonTableBatch('mysql', source, target, [row])!, [wide]);
  expect(session.link.lookup(row)).toHaveLength(90);
  session.link.verified(row, fields);
  const [change] = session.updates();
  const directory = { ...left, names };
  expect(transferRenameCurrent('mysql', change, { ...directory, names: wide.mysqlSources }, directory)).toBe(true);
  expect(() => transferRenameCurrent('mysql', change, directory, directory)).toThrow();
});
