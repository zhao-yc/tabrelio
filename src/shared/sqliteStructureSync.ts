import { z } from 'zod';
import type { CommandMap } from './contracts';
import { sqliteColumnsApplySchema } from './sqliteColumns';
import { sqliteIndexesApplySchema } from './sqliteIndexes';
import { sqliteObjectsApplySchema, sqliteTriggerBatchLimit } from './sqliteObjects';
import { sqliteTableCopyBatchLimit, sqliteTableCreateApplySchema } from './sqliteTableCreate';
import { sqliteTableRebuildApplySchema } from './sqliteTableRebuild';

export const sqliteStructureSyncObjectLimit = sqliteTableCopyBatchLimit + sqliteTriggerBatchLimit;
const objectName = z.string().min(1).max(1024).refine(value => !value.includes('\0'));
const sqliteStructureObjectKinds = ['table', 'view', 'trigger'] as const;
const pair = z.object({ kind: z.enum(sqliteStructureObjectKinds), source: objectName, target: objectName }).strict();
const comparison = {
  sourceConnectionId: z.string().min(1).max(200).refine(value => !value.includes('\0')).optional(),
  pairs: z.array(pair).max(sqliteStructureSyncObjectLimit).optional(),
};

/** 比较入口只调用原生预览已经允许的写操作。配对仅用于回执显示。 */
export const sqliteStructureSyncApplySchema = z.discriminatedUnion('command', [
  z.object({ command: z.literal('sqlite.indexes.apply'), input: sqliteIndexesApplySchema, ...comparison }).strict(),
  z.object({ command: z.literal('sqlite.columns.apply'), input: sqliteColumnsApplySchema, ...comparison }).strict(),
  z.object({ command: z.literal('sqlite.objects.apply'), input: sqliteObjectsApplySchema, ...comparison }).strict(),
  z.object({ command: z.literal('sqlite.tableRebuild.apply'), input: sqliteTableRebuildApplySchema, ...comparison }).strict(),
  z.object({ command: z.literal('sqlite.tableCreate.apply'), input: sqliteTableCreateApplySchema, ...comparison }).strict(),
]);
export type SqliteStructureSyncApplyInput = z.infer<typeof sqliteStructureSyncApplySchema>;
export type SqliteStructureSyncCommand = SqliteStructureSyncApplyInput['command'];
export type SqliteStructureSyncApplyOutput = CommandMap[SqliteStructureSyncCommand]['output'];
export type SqliteStructureSyncPair = z.infer<typeof pair>;
export const sqliteStructureSyncCommands = [
  'sqlite.indexes.apply', 'sqlite.columns.apply', 'sqlite.objects.apply', 'sqlite.tableRebuild.apply', 'sqlite.tableCreate.apply',
] as const satisfies readonly SqliteStructureSyncCommand[];
