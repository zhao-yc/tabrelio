import { z } from 'zod';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier, scanPostgresEditorTokens } from '../../shared/postgresSql';
import { postgresTriggerModeSchema, type PostgresTriggerMode } from '../../shared/postgresTrigger';
import type { PostgresConnection } from './connection';
import type { StructureTrigger } from './structureTriggers';
import type { PostgresPartitionMember } from './tableTransferPartitions';
import { postgresTriggerModeSql } from './tableTriggers';

const oid = z.string().regex(/^\d+$/);
const entry = z.object({ oid, relation: oid, parent: oid, name: z.string(), table: z.string(), definition: z.string(),
  mode: postgresTriggerModeSchema, functionOid: oid, comment: z.string().nullable(), protected: z.boolean() });
type Member = z.infer<typeof entry> & { shape: string };
type Catalogue = Map<string, Member[]>;
type Tree = readonly PostgresPartitionMember[];
const limit = 8192;
const rowLevel = (trigger?: StructureTrigger) => !!(trigger && trigger.native.eventBits & 1);
const branchMessage = '分区触发器派生目录不完整';
const conflictMessage = '目标子分区已有同名独立触发器';
const partName = (part: PostgresPartitionMember) => postgresIdentifier(part.schema) + '.' + postgresIdentifier(part.name);

/** 目录涵盖分区上的实际绑定。只去掉 ON 后的关系名，保留条件和参数。 */
export async function readPostgresPartitionTriggers(connection: PostgresConnection, tree: Tree): Promise<Catalogue | undefined> {
  const result = await connection.query(`
    WITH selected AS MATERIALIZED (
      SELECT t.* FROM pg_catalog.pg_trigger t WHERE t.tgrelid=ANY($1::oid[])
      ORDER BY t.oid LIMIT ${limit + 1}
    )
    SELECT pg_catalog.jsonb_build_object(
      'oid', t.oid::text, 'relation', t.tgrelid::text, 'parent', t.tgparentid::text, 'name', t.tgname,
      'table', pg_catalog.format('%I.%I', n.nspname, c.relname),
      'definition', pg_catalog.pg_get_triggerdef(t.oid), 'mode', t.tgenabled, 'functionOid', t.tgfoid::text,
      'comment', pg_catalog.obj_description(t.oid, 'pg_trigger'),
      'protected', t.tgisinternal OR t.tgconstraint<>0 OR EXISTS (
        SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_trigger'::regclass AND d.objid=t.oid AND d.deptype IN ('e','x')
      ) OR EXISTS (
        SELECT FROM pg_catalog.pg_seclabel l WHERE l.classoid='pg_catalog.pg_trigger'::regclass AND l.objoid=t.oid
      ))::text
    FROM selected t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace ORDER BY t.oid
  `, [tree.map(part => part.oid)], { rows: limit + 1, bytes: 4 * 1024 * 1024 });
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
  before: StructureTrigger | undefined, after: StructureTrigger | undefined, definitionChanged: boolean) {
  const oldNamed = catalogue.get(name) ?? [], old = triggerFamily(tree, oldNamed);
  const rebuild = !!(before && after) && rowLevel(before) !== rowLevel(after);
  const changes = definitionChanged || rebuild;
  const overrides = new Map<string, PostgresTriggerMode>();
  for (const part of tree) {
    const member = old.get(part.oid), parent = old.get(part.parent);
    if (member && parent && member.mode !== parent.mode) overrides.set(part.oid, member.mode);
  }
  const projectedModes = (current: Tree) => {
    const modes = new Map<string, PostgresTriggerMode>();
    if (after) for (const part of current) {
      if (part.parent === '0' || rowLevel(after))
        modes.set(part.oid, overrides.get(part.oid) ?? modes.get(part.parent) ?? after.native.mode);
    }
    return modes;
  };
  const modes = projectedModes(tree);
  const modeStatements = tree.flatMap(part => {
    const expected = modes.get(part.oid), initial = changes ? 'O' : old.get(part.oid)?.mode;
    return expected && expected !== initial ? [postgresTriggerModeSql(partName(part), name, expected)] : [];
  });
  const guard = before && !rebuild && rowLevel(after) && (definitionChanged || modeStatements.length)
    ? preventTriggerTakeover(partName(tree[0]), name) : undefined;
  const existing = new Set(tree.map(part => part.oid));
  const unchanged = (named: readonly Member[], family: ReadonlyMap<string, Member>) =>
    named.filter(member => existing.has(member.relation) && family.get(member.relation)?.oid !== member.oid);
  return { rebuild, guard, modeStatements, verify(current: Tree, catalogue: Catalogue) {
    const named = catalogue.get(name) ?? [], actual = triggerFamily(current, named), root = actual.get(current[0].oid);
    const expectedModes = projectedModes(current);
    if (actual.size !== expectedModes.size ||
        JSON.stringify(unchanged(oldNamed, old)) !== JSON.stringify(unchanged(named, actual)))
      throw Error('目标派生触发器或未选的本地触发器与预览不同：' + name);
    for (const [relation, mode] of expectedModes) {
      const member = actual.get(relation), previous = old.get(relation);
      if (!member || member.protected || member.mode !== mode || member.shape !== root?.shape || member.functionOid !== root?.functionOid ||
        !rebuild && previous && (member.oid !== previous.oid || relation !== current[0].oid && member.comment !== previous.comment))
        throw Error('目标分区触发器的定义、绑定或启停状态与预览不同：' + name);
    }
  } };
}
