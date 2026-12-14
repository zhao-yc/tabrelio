import { createHash } from 'node:crypto';
import { z } from 'zod';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier, scanPostgresEditorTokens } from '../../shared/postgresSql';
import { postgresTriggerModeSchema, type PostgresTriggerMode } from '../../shared/postgresTrigger';
import type { PostgresConnection } from './connection';
import { readPostgresStructureFacts } from './relationStructure';
import { preparePostgresCopiedTriggers, readPostgresStructureTriggers, type StructureTrigger } from './structureTriggers';
import type { PostgresPartitionMember } from './tableTransferPartitions';
import { postgresTriggerModeSql } from './tableTriggers';

const oid = z.string().regex(/^\d+$/);
const entry = z.object({ oid, relation: oid, parent: oid, name: z.string(), table: z.string(), definition: z.string(),
  mode: postgresTriggerModeSchema, functionOid: oid, comment: z.string().nullable(), protected: z.boolean(), row: z.boolean() });
type Member = z.infer<typeof entry> & { shape: string };
type Catalogue = Map<string, Member[]>;
type Tree = readonly PostgresPartitionMember[];
const limit = 8192;
const rowLevel = (trigger?: StructureTrigger) => !!(trigger && trigger.native.eventBits & 1);
const branchMessage = '分区触发器派生目录不完整';
const conflictMessage = '目标子分区已有同名独立触发器';
const partName = (part: PostgresPartitionMember) => postgresIdentifier(part.schema) + '.' + postgresIdentifier(part.name);

/** 目录涵盖分区上的实际绑定。只去掉 ON 后的关系名，保留条件和参数。 */
export async function readPostgresPartitionTriggers(connection: PostgresConnection, tree: Tree,
  userOnly = false): Promise<Catalogue | undefined> {
  const result = await connection.query(`
    WITH selected AS MATERIALIZED (
      SELECT t.* FROM pg_catalog.pg_trigger t WHERE t.tgrelid=ANY($1::oid[]) AND (NOT $2::boolean OR NOT t.tgisinternal)
      ORDER BY t.oid LIMIT ${limit + 1}
    )
    SELECT pg_catalog.jsonb_build_object(
      'oid', t.oid::text, 'relation', t.tgrelid::text, 'parent', COALESCE(pg_catalog.to_jsonb(t)->>'tgparentid','0'), 'name', t.tgname,
      'table', pg_catalog.format('%I.%I', n.nspname, c.relname),
      'definition', pg_catalog.pg_get_triggerdef(t.oid), 'mode', t.tgenabled, 'functionOid', t.tgfoid::text,
      'comment', pg_catalog.obj_description(t.oid, 'pg_trigger'), 'row', (t.tgtype::int & 1)<>0,
      'protected', t.tgisinternal OR t.tgconstraint<>0 OR EXISTS (
        SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_trigger'::regclass AND d.objid=t.oid AND d.deptype IN ('e','x')
      ) OR EXISTS (
        SELECT FROM pg_catalog.pg_seclabel l WHERE l.classoid='pg_catalog.pg_trigger'::regclass AND l.objoid=t.oid
      ))::text
    FROM selected t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace ORDER BY t.oid
  `, [tree.map(part => part.oid), userOnly], { rows: limit + 1, bytes: 4 * 1024 * 1024 });
  if (result.truncated || result.rows.length > limit) return;
  const catalogue: Catalogue = new Map();
  for (const { c0 } of result.rows) {
    if (typeof c0 !== 'string') return;
    const parsed = entry.safeParse(JSON.parse(c0));
    if (!parsed.success) return;
    const item = parsed.data;
    const on = scanPostgresEditorTokens(item.definition, 16384, true)?.find(token => token.kind === 'word' && token.text === 'ON');
    if (!on || !item.definition.startsWith(' ' + item.table + ' ', on.end)) return;
    const shape = item.definition.slice(0, on.end) + item.definition.slice(on.end + 1 + item.table.length);
    const member = { ...item, shape };
    const group = catalogue.get(item.name);
    if (group) group.push(member);
    else catalogue.set(item.name, [member]);
  }
  return catalogue;
}

/** 补建只迁移从待建分区开始的触发链。跨入这组分区的克隆继续由目标的已有父表派生。 */
function localTriggerFamilies(triggers: readonly Member[], parts: Tree) {
  const byRelation = new Map<string, Member[]>();
  for (const trigger of triggers) {
    const group = byRelation.get(trigger.relation) ?? [];
    group.push(trigger);
    byRelation.set(trigger.relation, group);
  }
  const local = new Set<string>();
  for (const part of parts)
    for (const trigger of byRelation.get(part.oid) ?? [])
      if (trigger.parent === '0' || local.has(trigger.parent)) local.add(trigger.oid);
  return triggers.filter(trigger => local.has(trigger.oid));
}

/** 分区建成后再创建独立定义。由 PostgreSQL 生成克隆，再恢复各克隆的实际启停与备注。 */
export async function preparePostgresPartitionTriggerCopy(source: PostgresConnection, target: PostgresConnection,
  tree: Tree, names: ReadonlyMap<string, string>, check: () => void,
  { include = true, attach = false }: { include?: boolean; attach?: boolean } = {}) {
  const read = async (connection: PostgresConnection, parts: Tree) => {
    const catalogue = await readPostgresPartitionTriggers(connection, parts, true);
    if (!catalogue) throw Error(branchMessage);
    check();
    const triggers = [...catalogue.values()].flat();
    return attach ? localTriggerFamilies(triggers, parts) : triggers;
  };
  const expected = include ? await read(source, tree) : [];
  const sourceByOid = new Map(expected.map(trigger => [trigger.oid, trigger]));
  const parentByOid = new Map(tree.map(part => [part.oid, part.parent]));
  const partitioned = new Set(parentByOid.values());
  const byRelation = new Map<string, Member[]>();
  const restores: string[] = [];
  if (attach || expected.some(member => member.row && partitioned.has(member.relation))) {
    for (const connection of [source, target]) {
      const result = await connection.query('SHOW server_version_num', undefined, { rows: 1, bytes: 4096 });
      const version = result.rows[0]?.c0;
      if (result.truncated || typeof version !== 'string' || !/^\d+$/.test(version) || Number(version) < 130000)
        throw Error('迁移跨分区的行级触发器需要两端 PostgreSQL 13 或更新版本');
      check();
    }
  }
  for (const trigger of expected) {
    const parent = sourceByOid.get(trigger.parent);
    if (trigger.protected || trigger.parent !== '0' && (!parent?.row || parent.relation !== parentByOid.get(trigger.relation) ||
        parent.shape !== trigger.shape || parent.name !== trigger.name || parent.functionOid !== trigger.functionOid))
      throw Error('无法随分区树迁移受保护或派生目录不一致的触发器：' + trigger.name);
    if (parent) {
      const table = names.get(trigger.relation)!;
      if (trigger.mode !== 'O') restores.push(postgresTriggerModeSql(table, trigger.name, trigger.mode));
      if (trigger.comment !== null) restores.push('COMMENT ON TRIGGER ' + postgresIdentifier(trigger.name) + ' ON ' + table +
        ' IS ' + postgresDdlLiteral(trigger.comment));
    } else {
      const local = byRelation.get(trigger.relation) ?? [];
      local.push(trigger);
      byRelation.set(trigger.relation, local);
    }
  }
  const locals = async (connection: PostgresConnection, name: string, expectedOid: string, deparsed: string) => {
    const { oid, output } = await readPostgresStructureFacts(connection, name);
    if (oid !== expectedOid) throw Error('分区触发器所属关系已变化：' + name);
    // 目录中的克隆由树级核对统一验证，这里只编译独立触发器的函数和字段绑定。
    const triggers = output.triggers?.filter(trigger => !trigger.inherited);
    return readPostgresStructureTriggers(connection, oid, { ...output, triggers }, deparsed);
  };
  const plans = new Map<string, Awaited<ReturnType<typeof preparePostgresCopiedTriggers>>>();
  for (const part of tree) {
    const members = byRelation.get(part.oid);
    if (!members) continue;
    const local = await locals(source, partName(part), part.oid, members[0].table);
    if (local.size !== members.length || members.some(member => member.oid !== local.get(member.name)?.native.oid))
      throw Error(branchMessage);
    plans.set(part.oid, await preparePostgresCopiedTriggers(target, names.get(part.oid)!, local, check));
  }
  const statements = [...[...plans.values()].flatMap(plan => plan.statements), ...restores];
  const stamp = createHash('sha256').update(JSON.stringify([expected, [...plans].map(([oid, plan]) => [oid, plan.stamp])])).digest('hex');
  return { statements, stamp, local: expected.filter(item => item.parent === '0').map(({ relation, name }) => ({ relation, name })),
    async verifySource() {
      if (include && JSON.stringify(await read(source, tree)) !== JSON.stringify(expected))
        throw Error('来源分区触发器在复制期间变化，未提交');
    },
    async verify(current: Tree) {
      const actual = await read(target, current);
      if (actual.length !== expected.length) throw Error('目标分区触发器数量与预览不同，整批未提交');
      const tables = new Map(current.map(part => [partName(part), part.oid]));
      const key = (relation: string, name: string) => relation + '\0' + name;
      const actualByKey = new Map(actual.map(trigger => [key(trigger.relation, trigger.name), trigger]));
      const byTarget = (source: Member) => actualByKey.get(key(tables.get(names.get(source.relation)!) ?? '', source.name));
      for (const trigger of expected) {
        const found = byTarget(trigger);
        const sourceParent = sourceByOid.get(trigger.parent);
        const parent = sourceParent && byTarget(sourceParent);
        if (!found || found.protected || found.mode !== trigger.mode || found.comment !== trigger.comment ||
            (sourceParent ? !parent || found.parent !== parent.oid || found.shape !== parent.shape || found.functionOid !== parent.functionOid
              : found.parent !== '0'))
          throw Error('目标分区触发器的定义、克隆关系或状态与预览不同：' + trigger.name);
      }
      for (const [oid, plan] of plans) {
        const relation = names.get(oid)!;
        const member = byTarget(byRelation.get(oid)![0])!;
        plan.verify(await locals(target, relation, member.relation, member.table));
      }
    },
  };
}

/** 克隆必须挂在直属父分区的同一触发链。名字相同的独立定义不属于该链。 */
function triggerFamily(tree: Tree, named: readonly Member[]) {
  const candidates = new Map(named.map(member => [member.relation, member]));
  const family = new Map<string, Member>();
  for (const part of tree) {
    const item = candidates.get(part.oid), parent = family.get(part.parent);
    if (item && (part.parent === '0' ? item.parent === '0' : item.parent === parent?.oid)) family.set(part.oid, item);
  }
  return family;
}

export function postgresPartitionTriggerOwnsClone(tree: Tree | undefined, catalogue: Catalogue | undefined,
  name: string, relation: string, triggerOid: string) {
  return !!tree?.length && triggerFamily(tree, catalogue?.get(name) ?? []).get(relation)?.oid === triggerOid;
}

export type PostgresPartitionTriggerOverride = { mode: PostgresTriggerMode; comment: string | null };

/** 预判目标已有父级会克隆的名称。只投影本批勾选的根表触发器变化。 */
export function checkPostgresAttachedTriggerNames(tree: Tree, catalogue: Catalogue | undefined,
  attached: readonly { parent: string; name: string }[], rootEdits: ReadonlyMap<string, boolean>) {
  if (!attached.length) return;
  if (!catalogue) throw Error(branchMessage);
  for (const { parent, name } of attached) {
    const named = catalogue.get(name) ?? [];
    const inherited = named.find(member => member.relation === parent && member.row);
    const edited = rootEdits.get(name);
    if (edited === true || inherited && (edited !== false || triggerFamily(tree, named).get(parent)?.oid !== inherited.oid))
      throw Error('待建分区的独立触发器与目标父分区的同名克隆冲突：' + name);
  }
}

export function postgresPartitionTriggerBlocked(tree: Tree, catalogue: Catalogue | undefined, name: string,
  before: StructureTrigger | undefined, after: StructureTrigger | undefined, version: number) {
  if (!catalogue) return branchMessage;
  if (after?.draft?.level === 'ROW' && (after.draft.oldTable || after.draft.newTable))
    return '分区父表的行级触发器不能使用过渡表';
  if (after?.draft?.level === 'ROW' && after.draft.timing === 'BEFORE' && version < 130000)
    return '分区父表的 BEFORE 行级触发器需要 PostgreSQL 13 或更新版本';
  const named = catalogue.get(name) ?? [], family = triggerFamily(tree, named), root = family.get(tree[0].oid);
  if (family.size !== (rowLevel(before) ? tree.length : before ? 1 : 0) ||
    (before && root?.oid !== before.native.oid) ||
    [...family.values()].some(item => item.shape !== root?.shape || item.functionOid !== root?.functionOid)) return branchMessage;
  if ([...family.values()].some(item => item.protected)) return '派生触发器关联约束、扩展或安全标签';
  if (rowLevel(after) && family.size !== named.length) return conflictMessage;
}

/** 另存的 SQL 也锁住分区树，防止原生 REPLACE 或启停语句接管同名独立触发器。 */
function preventTriggerTakeover(table: string, name: string) {
  const trigger = postgresDdlLiteral(name), root = postgresDdlLiteral(table) + '::pg_catalog.regclass';
  return 'DO ' + postgresDdlLiteral(`BEGIN
  LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (
    WITH RECURSIVE relations(oid) AS (
      SELECT ${root}::oid UNION ALL
      SELECT i.inhrelid FROM relations r JOIN pg_catalog.pg_inherits i ON i.inhparent=r.oid
    ), family(oid) AS (
      SELECT t.oid FROM pg_catalog.pg_trigger t WHERE t.tgrelid=${root} AND t.tgname=${trigger} AND t.tgparentid=0
      UNION ALL SELECT t.oid FROM family f JOIN pg_catalog.pg_trigger t ON t.tgparentid=f.oid
    )
    SELECT FROM relations r JOIN pg_catalog.pg_trigger t ON t.tgrelid=r.oid
    WHERE t.tgname=${trigger} AND NOT EXISTS (SELECT FROM family f WHERE f.oid=t.oid)
  ) THEN
    RAISE EXCEPTION '${conflictMessage}';
  END IF;
END`);
}

/** 同步父表定义，保留原有分区相对直属父级的模式覆盖和局部备注。 */
export function preparePostgresPartitionTrigger(tree: Tree, catalogue: Catalogue, name: string,
  before: StructureTrigger | undefined, after: StructureTrigger | undefined, definitionChanged: boolean,
  attached: readonly { target: string; ancestorOid: string }[] = [],
  cloneEdits: ReadonlyMap<string, PostgresPartitionTriggerOverride> = new Map()) {
  const oldNamed = catalogue.get(name) ?? [], old = triggerFamily(tree, oldNamed);
  const rebuild = !!(before && after) && rowLevel(before) !== rowLevel(after);
  const changes = definitionChanged || rebuild;
  const overrides = new Map<string, PostgresTriggerMode>();
  for (const part of tree) {
    const member = old.get(part.oid), parent = old.get(part.parent);
    if (member && parent && member.mode !== parent.mode) overrides.set(part.oid, member.mode);
  }
  const existing = new Set(tree.map(part => part.oid));
  const projectedModes = (current: Tree) => {
    const modes = new Map<string, PostgresTriggerMode>();
    if (after) for (const part of current) {
      if (part.parent === '0' || rowLevel(after)) {
        // 本批明确更改的克隆只覆盖该分区。后来补建的克隆沿用父级的最终模式。
        const parentOverride = !existing.has(part.oid) ? cloneEdits.get(part.parent)?.mode : undefined;
        modes.set(part.oid, overrides.get(part.oid) ?? parentOverride ?? modes.get(part.parent) ?? after.native.mode);
      }
    }
    return modes;
  };
  const modes = projectedModes(tree);
  const modeStatements = tree.flatMap(part => {
    const expected = modes.get(part.oid), initial = changes ? 'O' : old.get(part.oid)?.mode;
    return expected && expected !== initial ? [postgresTriggerModeSql(partName(part), name, expected)] : [];
  });
  // 批量复制时新分区先于父表触发器变更建立，须按直属分支的最终模式校正克隆。
  const attachedModeStatements = rowLevel(after) ? attached.map(part =>
    postgresTriggerModeSql(part.target, name, cloneEdits.get(part.ancestorOid)?.mode ?? modes.get(part.ancestorOid)!)) : [];
  const guard = before && !rebuild && rowLevel(after) && (definitionChanged || modeStatements.length)
    ? preventTriggerTakeover(partName(tree[0]), name) : undefined;
  const unchanged = (named: readonly Member[], family: ReadonlyMap<string, Member>) =>
    named.filter(member => existing.has(member.relation) && family.get(member.relation)?.oid !== member.oid);
  return { rebuild, guard, modeStatements, attachedModeStatements, verify(current: Tree, catalogue: Catalogue) {
    const named = catalogue.get(name) ?? [], actual = triggerFamily(current, named), root = actual.get(current[0].oid);
    const expectedModes = projectedModes(current);
    if (actual.size !== expectedModes.size ||
        (rowLevel(before) || rowLevel(after)) && JSON.stringify(unchanged(oldNamed, old)) !== JSON.stringify(unchanged(named, actual)))
      throw Error('目标派生触发器或未选的本地触发器与预览不同：' + name);
    for (const [relation, mode] of expectedModes) {
      const member = actual.get(relation), previous = old.get(relation);
      const edit = cloneEdits.get(relation);
      if (!member || member.protected || member.mode !== (edit?.mode ?? mode) ||
          member.shape !== root?.shape || member.functionOid !== root?.functionOid ||
          !rebuild && previous && (member.oid !== previous.oid ||
            relation !== current[0].oid && member.comment !== (edit ? edit.comment : previous.comment)))
        throw Error('目标分区触发器的定义、绑定或启停状态与预览不同：' + name);
    }
  } };
}
