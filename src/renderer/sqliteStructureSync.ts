import type { CommandMap } from '../shared/contracts';
import type { SqliteStructureSyncApplyInput, SqliteStructureSyncCommand, SqliteStructureSyncPair } from '../shared/sqliteStructureSync';
import { invoke } from './lib';

/** 比较窗口附上显示用配对，仍由原生执行入口验证预览并提交。 */
export function applySqliteStructureSync<C extends SqliteStructureSyncCommand>(command: C, input: CommandMap[C]['input'],
  sourceConnectionId?: string, pairs?: SqliteStructureSyncPair[]): Promise<CommandMap[C]['output']> {
  return invoke('sqlite.structureCompare.apply', { command, input, sourceConnectionId, pairs } as SqliteStructureSyncApplyInput) as Promise<CommandMap[C]['output']>;
}
