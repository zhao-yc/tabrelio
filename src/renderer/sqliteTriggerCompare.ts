import type { SqliteIndexesInspectOutput } from '../shared/sqliteIndexes';
import { bindSqliteTriggerDefinition, type SqliteObjectsAction, type SqliteObjectsInspectOutput } from '../shared/sqliteObjects';

type Catalogue = SqliteIndexesInspectOutput;
type Trigger = NonNullable<Catalogue['structure']>['triggers'][number];
export const foldSqliteTriggerName = (name: string) => name.replace(/[A-Z]/g, letter => letter.toLowerCase());

export interface SqliteTriggerDifference {
  name: string;
  source?: Trigger;
  target?: Trigger;
  action?: SqliteObjectsAction;
}

/** 同名配对时将两端 ON 表规范成同一名称，SQL 正文保持原样。 */
export function compareSqliteTriggers(source: Catalogue, target: Catalogue): SqliteTriggerDifference[] {
  const index = (catalogue: Catalogue) => new Map(catalogue.structure?.triggers.map(trigger => [foldSqliteTriggerName(trigger.name), trigger]));
  const left = index(source), right = index(target), differences: SqliteTriggerDifference[] = [];
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const donor = left.get(key), current = right.get(key), name = (current ?? donor)!.name;
    if (!donor) { differences.push({ name, target: current, action: target.readOnly ? undefined : 'drop' }); continue; }
    let action: SqliteObjectsAction | undefined;
    try {
      const destination = { name, table: target.target.table };
      const before = current && bindSqliteTriggerDefinition(current.sql, { name: current.name, table: target.target.table }, destination);
      const after = bindSqliteTriggerDefinition(donor.sql, { name: donor.name, table: source.target.table }, destination);
      if (before === after) continue;
      if (!target.readOnly) action = current ? 'replace' : 'create';
    } catch {
      // 无法解析时仍呈现两端原定义，避免从不确定的归属构造写入。
      if (current && donor && current.sql === donor.sql) continue;
    }
    differences.push({ name, source: donor, target: current, action });
  }
  return differences;
}

/** 领取可写预览前，核对两次只读对话中看到的目标表和全部附属触发器。 */
export function sameSqliteTriggerCatalogue(original: Catalogue, fresh: SqliteObjectsInspectOutput): boolean {
  if (!original.structure || original.target.table !== fresh.expectedTriggerTable || original.target.connectionId !== fresh.target.connectionId) return false;
  const table = fresh.relatedObjects.find(item => item.type === 'table' && item.name === original.target.table);
  const triggers = fresh.relatedObjects.flatMap(item => item.type === 'trigger' && item.sql &&
    foldSqliteTriggerName(item.table) === foldSqliteTriggerName(original.target.table) ? [{ name: item.name, sql: item.sql }] : []);
  return table?.sql === original.structure.tableSql && JSON.stringify(triggers) === JSON.stringify(original.structure.triggers);
}
