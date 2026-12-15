import { describe, expect, it } from 'vitest';
import type { SqliteTablePage } from '../../src/shared/sqliteTableBrowse';
import { projectSqliteTableStorage, snapshotSqliteCheckedExport, sqliteCheckedExportSignature } from '../../src/renderer/sqliteCheckedExport';
import { encodeTableCheckedClipboard, projectFilteredCollection, replaceTableCheckedExport, type TableCheckedExport } from '../../src/renderer/tableCheckedExport';
import type { ResultColumn } from '../../src/shared/contracts';
import { captureSqliteTableTransfer } from '../../src/renderer/postgresRecordTransfer';
import { queryToSqliteValues } from '../../src/renderer/sqliteRecordTransfer';
import { maxClipboardCells, parseTabularText } from '../../src/renderer/gridClipboard';
import { sqliteCopyCollectedInsertSql } from '../../src/renderer/sqliteCopyInsertSql';
import { copyInsertSqlZh } from '../../src/shared/copyInsertSql.zh-CN';
import { tableCheckedExportZh } from '../../src/renderer/locales/tableCheckedExport.zh-CN';
import { tableFilteredCollectionMaxRows } from '../../src/shared/tableFilteredCollection';

function collectSqliteCheckedExport(scope: object, current: TableCheckedExport | undefined, page: SqliteTablePage, columns: ResultColumn[], indices: ReadonlySet<number>) {
  return replaceTableCheckedExport(scope, sqliteCheckedExportSignature(page, columns), current, page.offset,
    snapshotSqliteCheckedExport(page, columns, indices), projectSqliteTableStorage(page, columns, [...indices].sort((a, b) => a - b)), page.insertCopy);
}

function fixture(offset: number): SqliteTablePage {
  return {
    schemaKey: 'a'.repeat(64), target: { connectionId: 'local', database: 'main', table: 'records', kind: 'table' },
    columns: [{ name: 'id', declaredType: 'INTEGER' }, { name: 'data', declaredType: 'BLOB' }],
    result: {
      columns: [{ key: 'id', name: 'id', type: 'INTEGER' }, { key: 'data', name: 'data', type: 'BLOB' }],
      rows: [{ id: '9223372036854775807', data: { type: 'binary', base64: 'AAE=' } }, { id: String(offset + 2), data: null }],
      statement: '', elapsedMs: 0, truncated: false,
    },
    offset, limit: 2, hasMore: true,
  };
}

describe('SQLite 跨页勾选导出', () => {
  it('筛选收集只提交同布局的完整结果，行数边界内保留可见列序', () => {
    const { result } = fixture(0), visible = [...result.columns].reverse();
    const maximum = { ...result, rows: Array.from({ length: tableFilteredCollectionMaxRows }, () => result.rows[0]) };
    const projected = projectFilteredCollection(maximum, visible, false).result;
    expect(projected.columns.map(column => column.key)).toEqual(['data', 'id']);
    expect(projected.rows).toHaveLength(tableFilteredCollectionMaxRows);
    expect(() => projectFilteredCollection(maximum, visible, true)).toThrow(/超过 1000 行/);
    expect(() => projectFilteredCollection({ ...result, truncated: true }, visible, false)).toThrow(/预算/);
    expect(() => projectFilteredCollection({ ...result, rows: [] }, visible, false)).toThrow(/没有匹配/);
    expect(() => projectFilteredCollection(result, [{ ...visible[0], type: 'TEXT' }], false)).toThrow(tableCheckedExportZh.invalid);
  });
  it('跨页按记录顺序保留逐格存储类，数字文本和整数原文相同也能区分', () => {
    const scope = {}, first = fixture(0), second = fixture(2);
    for (const page of [first, second]) for (const column of page.result.columns) column.type = 'SQLITE';
    first.storageTypes = ['ib', 'in'];
    second.storageTypes = ['tb', 'in'];
    const projected = (page: SqliteTablePage) => [page.result.columns[1], page.result.columns[0]];
    const late = collectSqliteCheckedExport(scope, undefined, second, projected(second), new Set([0]))!;
    const both = collectSqliteCheckedExport(scope, late, first, projected(first), new Set([1, 0]))!;
    expect(both.sqliteStorage).toEqual(['bi', 'ni', 'bt']);
    expect(Object.keys(both.result).sort()).toEqual(['columns', 'rows', 'truncated']);
    second.storageTypes[0] = 'ib';
    const snapshot = captureSqliteTableTransfer({ ...first.target, label: 'SQLite 测试' }, both.result, projected(first), both.sqliteStorage!);
    expect(queryToSqliteValues(snapshot)).toEqual([
      [{ kind: 'blob', value: '0001' }, { kind: 'integer', value: '9223372036854775807' }],
      [{ kind: 'null' }, { kind: 'integer', value: '2' }],
      [{ kind: 'blob', value: '0001' }, { kind: 'text', value: '9223372036854775807' }],
    ]);
    const content = encodeTableCheckedClipboard(both, true);
    expect(parseTabularText(content.text)).toEqual([
      ['data', 'id'], ['0x0001', '9223372036854775807'], ['NULL', '2'], ['0x0001', '9223372036854775807'],
    ]);
    expect(JSON.parse(content.typed).rows).toEqual([
      [{ type: 'binary', base64: 'AAE=' }, '9223372036854775807'], [null, '2'], [{ type: 'binary', base64: 'AAE=' }, '9223372036854775807'],
    ]);
    expect(JSON.parse(content.sqlite!).rows).toEqual(queryToSqliteValues(snapshot));
    second.storageTypes = undefined;
    const untyped = collectSqliteCheckedExport(scope, both, second, projected(second), new Set([0]))!;
    expect(untyped.sqliteStorage).toBeUndefined();
    expect(untyped.result.rows).toEqual(both.result.rows);
    expect(encodeTableCheckedClipboard(untyped, false).sqlite).toBeUndefined();
    expect(collectSqliteCheckedExport(scope, untyped, second, projected(second), new Set())!.sqliteStorage).toEqual(['bi', 'ni']);
  });

  it('剪贴板预算包含表头，超限时保留已收集结果', () => {
    const scope = {}, rows = Array.from({ length: maxClipboardCells }, () => ({ id: '1' }));
    const collection = replaceTableCheckedExport(scope, 'id', undefined, 0, {
      rows, columns: [{ key: 'id', name: 'id' }], truncated: false,
    })!;
    expect(() => encodeTableCheckedClipboard(collection, true)).toThrow(/50,?000|超|过大/);
    expect(collection.result.rows).toHaveLength(maxClipboardCells);
  });

  it('生成 INSERT 时保留可见列序和逐格类型，拒绝漏列或混用无来源证明的页', () => {
    const scope = {}, first = fixture(0), second = fixture(2);
    for (const page of [first, second]) {
      page.insertCopy = true;
      page.result.columns = [{ key: 'c0', name: 'id', type: 'SQLITE' }, { key: 'c1', name: 'data', type: 'SQLITE' }];
      page.result.rows = page.result.rows.map(({ id, data }) => ({ c0: id, c1: data }));
    }
    first.storageTypes = ['ib', 'in'];
    second.storageTypes = ['tb', 'in'];
    const reversed = (page: SqliteTablePage) => [...page.result.columns].reverse();
    const late = collectSqliteCheckedExport(scope, undefined, second, reversed(second), new Set([0]))!;
    const both = collectSqliteCheckedExport(scope, late, first, reversed(first), new Set([0]))!;
    expect(sqliteCopyCollectedInsertSql(first, both)).toBe([
      'INSERT INTO "main"."records" ("data", "id") VALUES (X\'0001\', 9223372036854775807);',
      'INSERT INTO "main"."records" ("data", "id") VALUES (X\'0001\', \'9223372036854775807\');',
    ].join('\n'));
    const partial = collectSqliteCheckedExport(scope, undefined, first, [first.result.columns[0]], new Set([0]))!;
    expect(() => sqliteCopyCollectedInsertSql(first, partial)).toThrow(tableCheckedExportZh.copyInsertFields);
    second.insertCopy = undefined;
    const missingProof = collectSqliteCheckedExport(scope, both, second, reversed(second), new Set([0]))!;
    expect(() => sqliteCopyCollectedInsertSql(first, missingProof)).toThrow(copyInsertSqlZh.target);
    expect(encodeTableCheckedClipboard(missingProof, false).text).toBe(encodeTableCheckedClipboard(both, false).text);
  });

  it('按页偏移和页内位置输出独立快照，重收与移除同页不会改写旧快照', () => {
    const scope = {}, first = fixture(0), second = fixture(2);
    const late = collectSqliteCheckedExport(scope, undefined, second, second.result.columns, new Set([1]))!;
    const both = collectSqliteCheckedExport(scope, late, first, first.result.columns, new Set([1, 0]))!;
    expect(both.result.rows.map(row => row.id)).toEqual(['9223372036854775807', '2', '4']);
    first.result.rows[0].data = '变化';
    expect(both.result.rows[0].data).toEqual({ type: 'binary', base64: 'AAE=' });
    const replaced = collectSqliteCheckedExport(scope, both, first, first.result.columns, new Set([1]))!;
    expect(replaced.result.rows.map(row => row.id)).toEqual(['2', '4']);
    expect(both.result.rows).toHaveLength(3);
    const removed = collectSqliteCheckedExport(scope, replaced, second, second.result.columns, new Set())!;
    expect(removed.result.rows).toEqual([{ id: '2', data: null }]);
    expect(collectSqliteCheckedExport(scope, removed, first, first.result.columns, new Set())).toBeUndefined();
  });

  it('按可见列顺序收集并拒绝来源变化、越界选择和无效字段', () => {
    const scope = {}, first = fixture(0), second = fixture(2), columns = [first.result.columns[1]];
    const current = collectSqliteCheckedExport(scope, undefined, first, columns, new Set([0]))!;
    expect(current.result.rows).toEqual([{ data: { type: 'binary', base64: 'AAE=' } }]);
    expect(() => collectSqliteCheckedExport({}, current, first, columns, new Set([0]))).toThrow();
    expect(() => collectSqliteCheckedExport(scope, current, second, second.result.columns, new Set([0]))).toThrow();
    expect(() => collectSqliteCheckedExport(scope, current, first, columns, new Set([2]))).toThrow();
    first.result.rows[0].data = 'a'.repeat(256 * 1024 + 1);
    expect(() => collectSqliteCheckedExport(scope, current, first, columns, new Set([0]))).toThrow();
    expect(current.result.rows).toEqual([{ data: { type: 'binary', base64: 'AAE=' } }]);
  });
});
