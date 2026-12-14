import { createHash } from 'node:crypto';
import { schemaCompareLimits, type SchemaCompareDifference, type SchemaCompareFragment, type SchemaCompareTarget, type SchemaCompareTriggerContext } from '../shared/schemaCompare';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { assertTriggerGrants, definitionMode, mysqlTriggerSqlMode, readTriggerShowDefinition, triggerRows } from './mysqlTriggerCatalogue';
import { relocateMysqlTriggerBody } from './mysqlTransferTriggerBody';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import type { StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';

export interface SchemaTriggerDefinition extends SchemaCompareTriggerContext {
  name: string; body?: string; bodyKey?: string; sql?: string; reason?: string;
}
export interface SchemaCompareTriggerCatalogue { definitions: SchemaTriggerDefinition[]; unavailable?: string; }

function bodyKey(body: string, definition: TableDefinitionContext): string {
  const tokens = tableDefinitionTokens(body, definition);
  const last = tokens.at(-1);
  if (last?.kind === 'symbol' && last.value === ';') tokens.pop();
  if (!tokens.length || tokens.some(token => token.kind === 'executable')) throw Error('触发器正文无法完整解析');
  return createHash('sha256').update(JSON.stringify(tokens.map(token => [token.kind, token.value]))).digest('hex');
}

/** 先证明目录权限，再用 SHOW 与目录互证。局部失败保留表结构报告，拒绝把不可见当作不存在。 */
export async function readSchemaCompareTriggers(context: StructureTaskContext, target: SchemaCompareTarget,
  dialect: TableDefinitionContext['dialect']): Promise<SchemaCompareTriggerCatalogue> {
  const { database, table } = target;
  function checkConnection() {
    context.checkCancelled();
    if (context.managed.broken || context.managed.signal?.aborted) throw Error('触发器目录的结构连接已中断');
  }
  try { await assertTriggerGrants(context, target, [table], dialect); }
  catch {
    checkConnection();
    return { definitions: [], unavailable: '无法证明触发器目录完整，需要该表的直接 TRIGGER 权限。' };
  }
  const definitions: SchemaTriggerDefinition[] = [];
  try {
    const rows = await triggerRows(context, database, [table]);
    const ordering = new Map<string, number>();
    let bytes = 0;
    for (const row of rows) {
      const scope = JSON.stringify([row.timing, row.event]), order = Number(row.position);
      if (row.tableName !== table || !['BEFORE', 'AFTER'].includes(row.timing) || !['INSERT', 'UPDATE', 'DELETE'].includes(row.event) ||
          order !== (ordering.get(scope) ?? 0) + 1) throw Error('无法核对触发器归属或执行顺序');
      ordering.set(scope, order);
      const entry: SchemaTriggerDefinition = { name: row.name, event: row.event, timing: row.timing, order, definer: row.definer,
        sqlMode: row.sqlMode, charset: row.charset, collation: row.collation, databaseCollation: row.databaseCollation };
      try {
        if (!row.body || !mysqlTriggerSqlMode.test(row.sqlMode)) throw Error('触发器定义超出读取范围');
        const definition = definitionMode(dialect, row.sqlMode);
        const shown = await readTriggerShowDefinition(context, database, row, definition);
        const key = bodyKey(row.body, definition);
        if (key !== bodyKey(shown.body, definition)) throw Error('触发器目录与 SHOW 正文不一致');
        entry.body = row.body;
        entry.bodyKey = key;
        entry.sql = shown.sql;
      } catch {
        checkConnection();
        entry.reason = '无法用目录和 SHOW CREATE TRIGGER 核对完整定义。';
        entry.sql = row.body ?? undefined;
      }
      bytes += Buffer.byteLength(JSON.stringify(entry));
      if (bytes > schemaCompareLimits.definitionBytes) return { definitions: [], unavailable: '触发器定义超过结构比较读取预算。' };
      definitions.push(entry);
    }
    if (JSON.stringify(rows) !== JSON.stringify(await triggerRows(context, database, [table])))
      return { definitions, unavailable: '读取期间触发器目录已变化，请重新比较。' };
    return { definitions };
  } catch {
    checkConnection();
    return { definitions, unavailable: '无法完整读取触发器目录或核对执行顺序。' };
  }
}

const properties = ['event', 'timing', 'order', 'definer', 'sqlMode', 'charset', 'collation', 'databaseCollation'] as const;

function triggerFragment(entry: SchemaTriggerDefinition | undefined): SchemaCompareFragment | undefined {
  if (!entry) return undefined;
  const { event, timing, order, definer, sqlMode, charset, collation, databaseCollation } = entry;
  return { rawSql: entry.sql ?? '', ordinal: order, triggerContext: { event, timing, order, definer, sqlMode, charset, collation, databaseCollation } };
}

/** 仅对能定位引用的正文重绑库表名。其它正文只在无需重绑时逐词比较原定义。 */
export function compareSchemaTriggers(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot): SchemaCompareDifference[] {
  const left = source.triggers, right = target.triggers;
  if (!left || !right) return [];
  const a = new Map(left.definitions.map(item => [item.name, item])), b = new Map(right.definitions.map(item => [item.name, item]));
  const pairs = new Map(source.parentPairs?.map(pair => [pair.source, pair.target]));
  pairs.set(source.target.table, target.target.table);
  const relocates = source.target.database !== target.target.database || [...pairs].some(([from, to]) => from !== to);
  const names = new Set([...a.keys(), ...b.keys()]);
  const unavailable = [left.unavailable && '源端：' + left.unavailable, right.unavailable && '目标端：' + right.unavailable]
    .filter((reason): reason is string => !!reason);
  if (!names.size && unavailable.length) return [{ category: 'triggers', name: '触发器目录', status: 'unknown', reasons: unavailable, changedProperties: [] }];
  return [...names].map(name => {
    const old = a.get(name), next = b.get(name);
    const reasons = [...unavailable];
    if (old?.reason) reasons.push('源端：' + old.reason);
    if (next?.reason) reasons.push('目标端：' + next.reason);
    const changedProperties: string[] = [];
    if (old && next) {
      for (const property of properties) {
        const difference = property === 'sqlMode' ? sortedModes(old.sqlMode) !== sortedModes(next.sqlMode) : old[property] !== next[property];
        if (difference) changedProperties.push('trigger.' + property);
      }
      if (!reasons.length) {
        if (relocates) {
          try {
            const mapped = relocateMysqlTriggerBody(old.body!, definitionMode(source.context.dialect, old.sqlMode), source.target.database,
              ref => ref.database === source.target.database ? { database: target.target.database, table: pairs.get(ref.table) ?? ref.table } : ref);
            const actual = relocateMysqlTriggerBody(next.body!, definitionMode(target.context.dialect, next.sqlMode), target.target.database);
            if (mapped.signature !== actual.signature) changedProperties.push('trigger.body');
          } catch { reasons.push('正文含无法按当前库表配对核对的引用或表达式。'); }
        } else if (old.bodyKey !== next.bodyKey) changedProperties.push('trigger.body');
      }
    }
    return { category: 'triggers', name, status: reasons.length ? 'unknown' : !next ? 'added' : !old ? 'removed' : changedProperties.length ? 'changed' : 'same',
      source: triggerFragment(old), target: triggerFragment(next), reasons, changedProperties };
  });
}

function sortedModes(mode: string): string { return mode.split(',').sort().join(','); }
