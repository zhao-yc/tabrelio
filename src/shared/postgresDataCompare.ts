import { z } from 'zod';
import { dataCompareMappingSchema } from './dataCompareMapping';
import { dataComparePreviousSelectionSchema, dataSyncFieldSelection, validDataSyncFieldSelection,
  type RestoredDataCompareSelection } from './dataCompareSyncSelection';
import { dataCompareFilterScopeZh, type DataCompareFilterScope } from './dataCompareFilterScope';
import { networkCompareRequestFilterSchema } from './dataComparePairFilter';
import type { CellValue } from './contracts';
import { parsePostgresCatalogName } from './postgresSql';
import { postgresTableTargetSchema } from './postgresTable';
import { networkTransferCompareScopeSchema } from './transferCompareScope';

const endpoint = postgresTableTargetSchema.omit({ tabId: true });
export const tableDataCompareRequestSchema = z.object({
  source: endpoint, target: endpoint, taskId: z.uuid(), summaryOnly: z.literal(true).optional(), readOnly: z.literal(true).optional(),
  mapping: dataCompareMappingSchema.optional(), filter: networkCompareRequestFilterSchema.optional(), previousSelection: dataComparePreviousSelectionSchema.optional(),
}).strict();
export const scopedTableDataCompareRequestSchema = tableDataCompareRequestSchema.extend({
  transferScope: networkTransferCompareScopeSchema.optional(),
}).strict().refine(input => !input.transferScope || input.readOnly === true && !input.filter && !input.previousSelection,
  '传输范围仅用于使用原筛选的只读比较');
export const postgresDataCompareSchema = scopedTableDataCompareRequestSchema.refine(({ source, target }) =>
  source.connectionId !== target.connectionId || source.database !== target.database || source.table !== target.table,
'请选择不同的 PostgreSQL 比较目标');

const creationTarget = endpoint.shape.table.refine(value => {
  const name = parsePostgresCatalogName(value);
  return !!name?.schema && !!name.name && !name.schema.startsWith('pg_') && name.schema !== 'information_schema';
});
export const postgresDataCompareCatalogueSchema = endpoint.partial({ database: true, table: true }).extend({
  views: z.literal(true).optional(), checkCreation: z.array(creationTarget).min(1).max(32).optional(),
})
  .refine(value => !value.table || !!value.database, '读取字段目录须指定数据库')
  .refine(value => !value.views || (!!value.database && !value.table), '读取视图目录须指定数据库')
  .refine(value => !value.checkCreation || (!!value.database && !value.table && !value.views), '核对补建目标须指定数据库和限定对象名');
export type PostgresDataCompareCatalogueInput = z.infer<typeof postgresDataCompareCatalogueSchema>;

export type PostgresDataCompareInput = z.infer<typeof postgresDataCompareSchema>;
export type PostgresDataCompareEndpoint = z.infer<typeof endpoint>;
export type PostgresDataCompareKind = 'source-only' | 'target-only' | 'different';
export interface PostgresDataCompareRow {
  kind: PostgresDataCompareKind;
  key: CellValue[];
  cells: { column: number; source?: CellValue; target?: CellValue }[];
}
export interface PostgresDataCompareOutput {
  sharedSnapshot: boolean;
  syncSnapshotId?: string;
  syncUpdateFields?: number[];
  restoredSelection?: RestoredDataCompareSelection;
  filterScope?: DataCompareFilterScope;
  columns: { name: string; type: string }[];
  keyColumns: string[];
  sourceRows: number;
  targetRows: number;
  equal: number;
  counts: Record<PostgresDataCompareKind, number>;
  differences: PostgresDataCompareRow[];
}
export const postgresDataCompareLimits = { rows: 10000, bytes: 8 * 1024 * 1024, timeoutMs: 60000, page: 25 };
export const postgresDataCompareZh = {
  title: '比较 PostgreSQL 表数据', source: '左侧来源', target: '右侧目标', connection: '连接', database: '数据库', table: '表',
  intro: '按同名主键比较普通表或分区表的同名字段。每侧最多 10,000 行及 8 MiB，可用同一文本筛选缩小范围。',
  shared: '两张表使用同一个数据库快照。', split: '两侧独立读取，快照可能处于不同时间点。',
  filter: '两侧应用同一文本包含筛选', filterColumn: '筛选列名', filterValue: '包含文本',
  ...dataCompareFilterScopeZh,
  run: '比较数据', running: '正在读取 PostgreSQL 表快照', cancel: '取消比较', close: '关闭',
  cancelled: 'PostgreSQL 数据比较已取消', timeout: 'PostgreSQL 数据比较超时，请缩小筛选范围',
  key: '匹配主键', equal: '相同', sourceRows: '左侧行数', targetRows: '右侧行数', all: '全部差异', kind: '差异类型',
  'source-only': '仅左侧', 'target-only': '仅右侧', different: '字段值不同',
  noDiff: '没有符合当前范围的差异', details: '查看字段差异', prev: '上一页', next: '下一页', absent: '无此行', field: '字段',
} as const;

export const postgresDataSyncLimits = { selected: 100, bytes: 1024 * 1024, lifetimeMs: 300000 };
export const postgresDataSyncPreviewSchema = z.object({
  snapshotId: z.uuid(),
  selected: z.array(z.number().int().min(0).max(postgresDataCompareLimits.rows * 2 - 1)).min(1).max(postgresDataSyncLimits.selected),
  updateFields: dataSyncFieldSelection,
}).strict().refine(value => new Set(value.selected).size === value.selected.length, '同步选择不能重复')
  .refine(validDataSyncFieldSelection, '只能为已勾选的差异指定更新字段');
export const postgresDataSyncApplySchema = z.object({
  snapshotId: z.uuid(), previewId: z.uuid(), taskId: z.uuid(), confirmation: z.string().min(1).max(1024),
}).strict();
export type PostgresDataSyncPreviewInput = z.infer<typeof postgresDataSyncPreviewSchema>;
export type PostgresDataSyncApplyInput = z.infer<typeof postgresDataSyncApplySchema>;
export interface PostgresDataSyncPreview {
  previewId: string;
  confirmation: string;
  counts: Record<'insert' | 'update' | 'delete', number>;
}
export const postgresDataSyncZh = {
  scope: '同步只修改所选右侧行，使用本次比较时的左侧原值。显式写入标识值时，关联序列保持当前值。',
  unavailable: '同步需要完整比较和支持写入的右侧表。',
  select: '选择同步差异', count: (value: number) => '已选 ' + value + ' 行',
  preview: '预览同步到右侧', apply: '确认同步到右侧', back: '返回差异列表',
  confirm: '输入准确的右侧目标', working: '正在同步到右侧',
  insert: '插入', update: '更新', delete: '删除',
  stale: 'PostgreSQL 差异或同步预览已失效，请重新比较',
} as const;
