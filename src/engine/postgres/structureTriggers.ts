import type { PostgresStructureResult, PostgresStructureTrigger } from '../../shared/postgresStructure';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier } from '../../shared/postgresSql';
import { postgresTriggerEditorDraft, postgresTriggerReplaceMinimum } from '../../shared/postgresTrigger';
import type { PostgresConnection } from './connection';
import { bindTriggerFunction, postgresTriggerDefinitionSql, postgresTriggerModeSql } from './tableTriggers';

const fingerprintSql = `pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
  pg_catalog.jsonb_build_array(pg_catalog.pg_get_functiondef(p.oid),
    CASE WHEN p.prosecdef THEN pg_catalog.pg_get_userbyid(p.proowner) END)::text, 'UTF8')), 'hex')`;
const hash = /^[a-f0-9]{64}$/;
const modeText = { O: '普通会话', D: '停用', R: '仅复制会话', A: '始终启用' } as const;
const ordinary = (trigger: PostgresStructureTrigger) =>
  !trigger.internal && !trigger.constraint && !trigger.extensionBound;

type TriggerMeta = { fingerprint: string; customDependency: boolean; columns: string[]; labeled: boolean };
export interface StructureTrigger {
  native: PostgresStructureTrigger;
  draft: ReturnType<typeof postgresTriggerEditorDraft>;
  meta?: TriggerMeta;
  definitionKey: string;
  value: string;
}

/** 目录只返回函数摘要，使用触发器依赖核对 WHEN 与 UPDATE OF 涉及的列和外部对象。 */
export async function readPostgresStructureTriggers(connection: PostgresConnection, tableOid: string,
  structure: PostgresStructureResult, deparsedTable: string): Promise<Map<string, StructureTrigger>> {
  const triggers = structure.triggers?.filter(item => !item.internal) ?? [];
  const editable = triggers.filter(ordinary);
  const byOid = new Map<string, TriggerMeta>();
  if (editable.length) {
    const result = await connection.query(`
      SELECT t.oid::text, ${fingerprintSql}, EXISTS (
        SELECT FROM pg_catalog.pg_depend d
        WHERE d.classid='pg_catalog.pg_trigger'::regclass AND d.objid=t.oid
          AND d.refobjid>=16384
          AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=t.tgrelid)
          AND NOT (d.refclassid='pg_catalog.pg_proc'::regclass AND d.refobjid=t.tgfoid)
      ), pg_catalog.to_jsonb(ARRAY(
        SELECT DISTINCT a.attname::text COLLATE pg_catalog."C"
        FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_attribute a
          ON a.attrelid=d.refobjid AND a.attnum=d.refobjsubid AND NOT a.attisdropped
        WHERE d.classid='pg_catalog.pg_trigger'::regclass AND d.objid=t.oid
          AND d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=t.tgrelid AND d.refobjsubid>0
        ORDER BY 1
      ))::text, EXISTS (
        SELECT FROM pg_catalog.pg_seclabel l WHERE l.classoid='pg_catalog.pg_trigger'::regclass AND l.objoid=t.oid
      )
      FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid
      WHERE t.tgrelid=$1::oid AND t.oid=ANY($2::oid[])
    `, [tableOid, editable.map(trigger => trigger.oid)], { rows: 2001, bytes: 4 * 1024 * 1024 });
    if (result.truncated || result.rows.length !== editable.length) throw Error('PostgreSQL 触发器依赖目录未完整返回');
    for (const row of result.rows) {
      if (typeof row.c0 !== 'string' || typeof row.c1 !== 'string' || !hash.test(row.c1) ||
          (row.c2 !== 't' && row.c2 !== 'f') || typeof row.c3 !== 'string' || (row.c4 !== 't' && row.c4 !== 'f'))
        throw Error('PostgreSQL 触发器依赖目录无效');
      const columns: unknown = JSON.parse(row.c3);
      if (!Array.isArray(columns) || columns.some(name => typeof name !== 'string')) throw Error('触发器引用字段无效');
      byOid.set(row.c0, { fingerprint: row.c1, customDependency: row.c2 === 't', columns, labeled: row.c4 === 't' });
    }
  }
  return new Map(triggers.map(native => {
    const draft = postgresTriggerEditorDraft(native, structure.columns);
    const definitionKey = JSON.stringify(draft ?? native.definition.replace(' ON ' + deparsedTable + ' ', ' ON 当前表 '));
    return [native.name, { native, draft, meta: byOid.get(native.oid), definitionKey,
      value: [native.definition, '触发模式 · ' + modeText[native.mode], native.comment].filter(value => value !== null).join('\n') }];
  }));
}

export function postgresTriggerCloneDefinitionMatches(source: StructureTrigger, target: StructureTrigger) {
  return source.definitionKey === target.definitionKey && source.meta?.fingerprint === target.meta?.fingerprint;
}

export function postgresStructureTriggerBlocked(source: StructureTrigger | undefined, target?: StructureTrigger,
  version = 0, withParent = false): string | undefined {
  if ([source, target].some(item => item && (!ordinary(item.native) || !item.meta || item.meta.labeled)))
    return '约束、扩展绑定或带安全标签的触发器仅供比较';
  // 派生定义属于父表。定义和函数相符时，只允许更新当前分区的启停状态、备注。
  if (source?.native.inherited || target?.native.inherited) {
    if (source?.native.inherited && target?.native.inherited &&
        (postgresTriggerCloneDefinitionMatches(source, target) || withParent &&
          (source.native.mode !== target.native.mode || source.native.comment !== target.native.comment))) return;
    return '派生触发器的定义或函数差异需到父分区同步';
  }
  if (!source || source.definitionKey === target?.definitionKey) return undefined;
  if (!source.draft || source.meta!.customDependency) return '触发器定义含未能核对的字段条件或自定义依赖';
  if (target && version < postgresTriggerReplaceMinimum) return '替换触发器需要目标 PostgreSQL 14 或更新版本';
  return undefined;
}

async function postgresTriggerFunctionFingerprint(connection: PostgresConnection, oid: string): Promise<string> {
  const result = await connection.query(`SELECT ${fingerprintSql} FROM pg_catalog.pg_proc p WHERE p.oid=$1::oid`,
    [oid], { rows: 2, bytes: 8192 });
  const value = result.rows[0]?.c0;
  if (result.truncated || result.rows.length !== 1 || typeof value !== 'string' || !hash.test(value))
    throw Error('未完整读取触发器函数定义');
  return value;
}

/** 目标函数由目标库管理。同步前核对其身份、参数编码和可执行定义。 */
export async function bindPostgresStructureTrigger(connection: PostgresConnection, source: StructureTrigger) {
  const { native, draft, meta } = source;
  if (!draft || !meta || !connection.standardStrings) throw Error('触发器定义或字符串模式未核对：' + native.name);
  const binding = await bindTriggerFunction(connection, draft);
  const fingerprint = await postgresTriggerFunctionFingerprint(connection, binding.oid);
  if (fingerprint !== meta.fingerprint) throw Error('目标触发器函数定义与来源不同：' + native.name);
  return { ...binding, fingerprint, draft, columns: meta.columns };
}

/** 复制流程在历史记录写入后安装普通触发器，并从目录确认定义和函数绑定。 */
export async function preparePostgresCopiedTriggers(target: PostgresConnection, table: string,
  triggers: ReadonlyMap<string, StructureTrigger>, check?: () => void) {
  const statements: string[] = [];
  const expected: { source: StructureTrigger; binding: Awaited<ReturnType<typeof bindPostgresStructureTrigger>> }[] = [];
  for (const [name, trigger] of triggers) {
    const blocked = postgresStructureTriggerBlocked(trigger);
    if (blocked) throw Error('无法随表迁移触发器 ' + name + '：' + blocked);
    const binding = await bindPostgresStructureTrigger(target, trigger);
    check?.();
    const { native } = trigger;
    statements.push(postgresTriggerDefinitionSql(table, name, binding.draft, false));
    if (native.mode !== 'O') statements.push(postgresTriggerModeSql(table, name, native.mode));
    if (native.comment !== null) statements.push('COMMENT ON TRIGGER ' + postgresIdentifier(name) + ' ON ' + table + ' IS ' + postgresDdlLiteral(native.comment));
    expected.push({ source: trigger, binding });
  }
  const stamp = expected.map(({ source, binding }) =>
    [source.native.oid, source.native.functionOid, binding.oid, binding.argsHex, binding.fingerprint, binding.columns]);
  return { statements, stamp, verify(actual: ReadonlyMap<string, StructureTrigger>) {
    if (actual.size !== expected.length) throw Error('目标触发器数量与预览不同，整批未提交');
    for (const { source, binding } of expected) {
      const { native } = source;
      const trigger = actual.get(native.name);
      if (!trigger?.meta || trigger.meta.labeled || trigger.meta.customDependency || trigger.definitionKey !== source.definitionKey ||
          trigger.native.mode !== native.mode || trigger.native.comment !== native.comment || trigger.native.functionOid !== binding.oid ||
          trigger.native.argsHex !== binding.argsHex || trigger.meta.fingerprint !== binding.fingerprint ||
          JSON.stringify(trigger.meta.columns) !== JSON.stringify(binding.columns))
        throw Error('目标触发器定义、模式、备注或函数绑定与预览不同：' + native.name);
    }
  } };
}
