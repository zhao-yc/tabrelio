import { describe, expect, it } from 'vitest';
import { comparedSingleTransfer, comparedSqliteInboundTransfer, comparedSqliteOutboundTransfer, comparedTransferDraft } from '../../src/renderer/comparedTableTransfer';
import type { PostgresAdvancedTableFilter } from '../../src/shared/postgresTable';
import { sqliteNetworkSourceFilter } from '../../src/shared/sqliteNetworkImportProfiles';

const leftScope = { connectionId: 'left', database: '来源库' };
const rightScope = { connectionId: 'right', database: '目标库' };
const source = { ...leftScope, table: 'orders' }, target = { ...rightScope, table: 'archive' };
const mapping = [{ source: 'id', target: 'ref', key: true }, { source: 'note', target: 'label', key: false }];
const filter = { column: 'note', targetColumn: 'label', text: 'A_%' };

describe('从数据比较创建传输草稿', () => {
  it('沿用 MySQL 表和字段别名，以字面包含筛选来源并默认追加', () => {
    expect(comparedSingleTransfer('mysql', { source, target, mapping, filter })).toMatchObject({ family: 'mysql', configuration: {
      source: leftScope, target: rightScope, content: 'append', tables: ['orders'], tableNames: [{ source: 'orders', target: 'archive' }],
      mappings: [{ table: 'orders', fields: [{ source: 'id', target: 'ref' }, { source: 'note', target: 'label' }] }],
      sourceFilters: [{ table: 'orders', filterMode: 'all', filters: [{ column: 'note', operator: 'CONTAINS', value: 'A_%' }] }],
    } });
  });

  it('将一对和多对 PostgreSQL 表交给对应入口，使用准确限定名和追加映射', () => {
    const pgTarget = { ...target, table: '"归 档"."批次"' };
    expect(comparedSingleTransfer('postgresql', { source, target: pgTarget, mapping, filter })).toMatchObject({ family: 'postgresql', configuration: {
      mode: 'append', source: { table: '"public"."orders"' }, target: pgTarget,
      mapping: [{ source: 'id', target: 'ref', key: false }, { source: 'note', target: 'label', key: false }],
    } });
    expect(comparedTransferDraft({ family: 'postgresql', source: leftScope, target: rightScope, pairs: [
      { source: source.table, target: pgTarget.table, filter }, { source: 'other', target: 'other' },
    ] })).toMatchObject({ family: 'postgresql-batch', configuration: { mode: 'append', tables: [
      { source: '"public"."orders"', target: pgTarget.table }, { source: '"public"."other"', target: '"public"."other"' },
    ] } });
  });

  it('保留 SQLite 精确筛选值，允许同文件不同表并拒绝自配对', () => {
    const left = { ...source, database: 'main' }, right = { ...target, database: 'main' };
    const where = { column: 'id', targetColumn: 'ref', value: { kind: 'integer' as const, value: '9007199254740993' } };
    expect(comparedSingleTransfer('sqlite', { source: left, target: right, mapping, filter: where })).toMatchObject({ family: 'sqlite', configuration: {
      copy: { mode: 'append', tables: [{ source: 'orders', name: 'archive',
        columns: [{ source: 'id', name: 'ref' }, { source: 'note', name: 'label' }],
        sourceFilter: { mode: 'and', filters: [{ column: 'id', operator: 'eq', value: where.value }] },
      }] },
    } });
    expect(comparedSingleTransfer('sqlite', { source: left, target: { ...right, connectionId: left.connectionId } })).toMatchObject({
      family: 'sqlite', configuration: { targetConnectionId: left.connectionId, copy: { sourceConnectionId: left.connectionId, mode: 'append' } },
    });
    expect(() => comparedSingleTransfer('sqlite', { source: left, target: { ...left, table: 'ORDERS' } })).toThrow('批内来源和目标不能重叠');
  });

  it.each(['postgresql', 'mysql'] as const)('从 SQLite 到 %s 只带入左侧条件和显式配对', dialect => {
    const local = { ...source, database: 'main' as const };
    const right = { ...target, table: dialect === 'postgresql' ? '"归 档"."批次"' : target.table };
    const scope = { sqlite: local, sqliteSide: 'source' as const,
      network: dialect === 'mysql' ? { ...right, family: 'mysql' as const } : right };
    const exact = { mode: 'and' as const, filters: [{ column: 'id', operator: 'eq' as const,
      value: { kind: 'integer' as const, value: '9007199254740993' } }] };
    expect(comparedSqliteOutboundTransfer(scope, mapping, exact)).toEqual({ family: 'sqlite-outbound', configuration: {
      dialect, source: { ...local, ...exact }, target: right,
      mapping: [{ source: 'id', target: 'ref' }, { source: 'note', target: 'label' }],
    } });
    expect(() => comparedSqliteOutboundTransfer({ ...scope, sqliteSide: 'target' }, mapping, exact)).toThrow('SQLite 作为传输来源');
  });

  it.each(['postgresql', 'mysql'] as const)('从 %s 到 SQLite 完整保留分组和已启用条件', dialect => {
    const local = { ...target, database: 'main' as const };
    const network = dialect === 'mysql' ? { ...source, family: 'mysql' as const } : { ...source, table: '"public"."orders"' };
    const grouped: PostgresAdvancedTableFilter = { mode: 'all', group: { mode: 'all', children: [0, { mode: 'any', children: [1, 2] }] }, rules: [
      { column: 'active', operator: '=', value: '1' }, { column: 'id', operator: '=', value: '9007199254740993' },
      { column: 'id', operator: '=', value: '9007199254740994', enabled: false },
    ] };
    const draft = comparedSqliteInboundTransfer({ sqlite: local, network, sqliteSide: 'target' }, mapping, grouped);
    expect(draft).toMatchObject({ family: 'sqlite-inbound', configuration: { target: local,
      source: network, mapping: [{ source: 'id', target: 'ref' }, { source: 'note', target: 'label' }],
    } });
    if (draft.family !== 'sqlite-inbound') throw Error('需要网络库写入 SQLite 草稿');
    expect(sqliteNetworkSourceFilter(draft.configuration.source)).toEqual(grouped);
  });
});
