import { createHash } from 'node:crypto';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresStructureDifference } from '../../shared/postgresStructureCompare';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './relationPreflight';
import { postgresPartitionCreation, postgresPartitionSignature, readPostgresPartitionTree, type PostgresPartitionMember } from './tableTransferPartitions';

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const tableName = (part: PostgresPartitionMember) => quote(part.schema) + '.' + quote(part.name);
const differenceId = (key: string) => JSON.stringify(['partition', key]);
// 父表注释由通用结构回读核对。分区投影独立核对实际树及子分区定义。
const memberState = (part: PostgresPartitionMember) => part.parent === '0' ? { ...part, comment: null, columns: [] } : part;

/** 按上一级路径和 PostgreSQL 的边界定义配对，分区短名可以不同。 */
function byBound(tree: readonly PostgresPartitionMember[] | undefined) {
  const members = new Map<string, { part: PostgresPartitionMember; parent: string }>();
  const keys = new Map<string, string>();
  for (const part of tree ?? []) {
    const parent = keys.get(part.parent) ?? '';
    const key = part.parent === '0' ? '' : hash(JSON.stringify([parent, part.bound]));
    if (part.parent !== '0' && !keys.has(part.parent) || members.has(key)) throw Error('无法唯一识别分区边界');
    keys.set(part.oid, key);
    members.set(key, { part, parent });
  }
  return members;
}

export function postgresPartitionDifferences(source: readonly PostgresPartitionMember[] | undefined,
  target: readonly PostgresPartitionMember[] | undefined, rootIssue?: string): PostgresStructureDifference[] {
  const left = byBound(source), right = byBound(target);
  if (!left.size || !right.size) return [];
  const parentIssue = (key: string): string | undefined => {
    const origin = left.get(key)!;
    const destination = right.get(key);
    if (origin.part.issue) return origin.part.issue;
    if (destination) {
      if (destination.part.issue) return destination.part.issue;
      if (!destination.part.owned) return '需要有修改目标父分区的权限';
      if (origin.part.key !== destination.part.key || JSON.stringify(origin.part.defaults) !== JSON.stringify(destination.part.defaults))
        return '对应父分区的分区键或本地默认值不同';
    }
    return key ? parentIssue(origin.parent) : undefined;
  };
  const describe = (part?: PostgresPartitionMember) => part && [tableName(part), part.bound, part.key && 'PARTITION BY ' + part.key]
    .filter(Boolean).join('\n');
  const differences: PostgresStructureDifference[] = [];
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    if (!key) continue;
    const origin = left.get(key)?.part, destination = right.get(key)?.part;
    if (origin && destination && origin.key === destination.key) continue;
    const blocked = !origin ? '目标独有分区需单独核对' : destination ? '已存在的分区策略需单独调整'
      : rootIssue ?? parentIssue(key);
    differences.push({ id: differenceId(key), category: 'partition', name: tableName((origin ?? destination)!),
      source: describe(origin), target: describe(destination), blocked });
  }
  return differences;
}

/** 在已有分区树中按层补建空分区。旧分区保持原身份，边界冲突由 PostgreSQL 在同一事务内拦截。 */
export async function preparePostgresPartitionAdditions(connection: PostgresConnection, table: string,
  source: readonly PostgresPartitionMember[], target: readonly PostgresPartitionMember[], selected: ReadonlySet<string>) {
  const { schema } = postgresRelationName(table);
  const left = byBound(source), right = byBound(target);
  const names = new Map([...right].map(([key, { part }]) => [key, tableName(part)]));
  const creations = new Map<string, ReturnType<typeof postgresPartitionCreation>>();
  const bindings: { sourceOid: string; source: string; target: string }[] = [];
  for (const [key, { part, parent }] of left) {
    if (!key || !selected.has(differenceId(key))) continue;
    const targetParent = names.get(parent);
    if (!targetParent) throw Error('请一并选择待建的上级分区 ' + tableName(left.get(parent)!.part));
    const from = tableName(part);
    const to = quote(schema) + '.' + quote('tabrelio_part_' + hash(table + '\0' + from).slice(0, 24));
    creations.set(key, postgresPartitionCreation(part, to, targetParent));
    names.set(key, to);
    bindings.push({ sourceOid: part.oid, source: from, target: to });
  }
  const parts = [...creations.values()];
  const objects = parts.flatMap(part => part.names);
  if (objects.length === 0 || new Set(objects).size !== objects.length) throw Error('无法核对待建分区或索引名称');
  await preflightPostgresNewRelation(connection, { database: connection.database, schema }, objects[0], [], '分区', objects.slice(1));
  const root = target[0];
  return {
    names: objects.map(name => quote(schema) + '.' + quote(name)),
    bindings,
    statements: ["SET LOCAL default_tablespace = ''", ...parts.flatMap(part => part.beforeData), ...parts.flatMap(part => part.afterData)],
    verify(actual: readonly PostgresPartitionMember[] | undefined) {
      if (!actual || actual.length !== target.length + creations.size || actual[0].oid !== root.oid)
        throw Error('目标分区树回读不一致，事务未提交');
      const members = byBound(actual);
      for (const [key, { part, parent }] of members) {
        const creation = creations.get(key);
        const matches = creation
          ? !part.issue && postgresPartitionSignature(part, tableName(part), names.get(parent)) === creation.expected
          : right.has(key) && JSON.stringify(memberState(part)) === JSON.stringify(memberState(right.get(key)!.part));
        if (!matches) throw Error('实际分区或本地定义与同步预览不同：' + tableName(part));
      }
    },
  };
}

/** 父表默认值用 ONLY 修改。把相对默认值还原为每级直接插入时的实际定义，核对原子分区未被改写。 */
export function postgresPartitionAttributeState(tree: readonly PostgresPartitionMember[],
  rootDefaults: ReadonlyMap<string, string | null>, existing?: ReadonlySet<string>) {
  const defaults = new Map<string, ReadonlyMap<string, string | null>>();
  return JSON.stringify(tree.flatMap(part => {
    const values = new Map(defaults.get(part.parent) ?? rootDefaults);
    for (const [name, expression] of part.defaults) if (values.has(name)) values.set(name, expression);
    defaults.set(part.oid, values);
    if (existing && !existing.has(part.oid)) return [];
    const state = { ...memberState(part), defaults: part.defaults.filter(([name]) => !values.has(name)) };
    return [[state, part.parent === '0' ? [] : [...values]]];
  }));
}
