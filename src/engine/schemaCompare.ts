import { createHash } from 'node:crypto';
import { schemaCompareCatalogueSchema, schemaCompareLimits, schemaCompareTargetSchema, type SchemaCompareCatalogueObject, type SchemaCompareTablePair, type SchemaCompareTarget } from '../shared/schemaCompare';
import { readStructureDefinition, assertStructureDefinitionUnchanged, structureDocumentOf, structureTaskQuery, type StructureDefinitionRead, type StructureTaskContext } from './structureDefinition';
import { compareForeignKeyNames, readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';
import { needsForeignKeyActionCatalog, readTableForeignKeyDefinition, type TableForeignKeyDefinitionRead } from './tableForeignKeyDefinition';
import { readProvenOutgoingForeignKeys } from './tableForeignKeyRead';
import type { TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import { foreignKeyNamespaceLimits, foreignKeyNamespaceRelationKey, type ForeignKeyNameAvailability } from './tableForeignKeyNamespaceEvidence';
import { readVerifiedGeneratedColumns, type VerifiedGeneratedColumn } from './tableGeneratedColumnCatalog';
import { readSchemaRowStorage, type SchemaRowStorage } from './schemaCompareRowFormat';
import { isMysql0900Collation, schemaCollationsForCharset, schemaNativeCollations } from './schemaCompareTableOptions';
import { usesPortableSchemaDefinitions } from './schemaComparePortable';
import { sameTableEncodingPair, type TableEncodingPair } from '../shared/tableDefaultEncoding';
import { readTableDefaultEncodingCatalog } from './tableDefaultEncodingCatalog';
import { readSchemaCompareTriggers, type SchemaCompareTriggerCatalogue } from './schemaCompareTriggers';

export interface SchemaComparisonSnapshot extends StructureDefinitionRead {
  target: SchemaCompareTarget;
  /** 仅源快照附带本次比较已指定的表对，执行时沿同一映射回读。 */
  parentPairs?: readonly SchemaCompareTablePair[];
  /** 只留在引擎内：跨保存连接识别同一服务器，不能用连接编号或认证身份替代。 */
  namespace?: { serverIdentity: string; identifierCase: 0 | 1 | 2 };
  /** 只缓存候选名称的判定，完整目录和其它表的名称留在读取会话内。 */
  foreignKeyAvailability?: Record<string, ForeignKeyNameAvailability>;
  /** 仅在实际规则和有序列目录均与原定义一致时保留，以供预览和执行回读共用。 */
  provenForeignKeys?: TableForeignKeyDefinitionRead;
  /** MySQL 改名并重述属性前核对的外键字段。缺失表示无法证明全局依赖。 */
  renameForeignKeyColumns?: string[];
  generatedColumns?: VerifiedGeneratedColumn[];
  rowStorage?: SchemaRowStorage;
  /** 只缓存本次结构比较所需源字符集的目标排序规则。 */
  defaultCollations?: string[];
  columnCollations?: TableEncodingPair[];
  triggers?: SchemaCompareTriggerCatalogue;
}
export type SchemaEncodingSource = Pick<SchemaComparisonSnapshot, 'context' | 'serverVersion' | 'tableEncoding' | 'encodings'>;

export function readSchemaCompareForeignKeys(snapshot: SchemaComparisonSnapshot, document?: TableColumnDefinitionDocument): TableForeignKeyDefinitionRead {
  return snapshot.provenForeignKeys ?? readTableForeignKeyDefinition(document ?? structureDocumentOf(snapshot),
    snapshot.target.database, snapshot.serverVersion);
}

/** 包含视图及其它引擎对象占用的名称。空库与账号不可见的库分别处理。 */
export async function readSchemaCompareCatalogue(context: StructureTaskContext, input: unknown): Promise<SchemaCompareCatalogueObject[]> {
  const { database, occupiedNames } = schemaCompareCatalogueSchema.parse(input);
  const encoded = Buffer.from(database, 'utf8').toString('hex');
  // 名称限制放在连接条件，查不到候选时仍可区分库可见和库不可见。
  const matchNames = occupiedNames ? ` AND BINARY LOWER(t.TABLE_NAME) IN (${occupiedNames.map(() => 'BINARY LOWER(?)').join(', ')})` : '';
  const { rows } = await structureTaskQuery<{ name: string | null; kind: string | null; engine: string | null }[]>(context,
    `SELECT t.TABLE_NAME AS name, t.TABLE_TYPE AS kind, t.ENGINE AS engine
      FROM information_schema.SCHEMATA s
      LEFT JOIN information_schema.TABLES t ON BINARY t.TABLE_SCHEMA = BINARY s.SCHEMA_NAME${matchNames}
      WHERE BINARY s.SCHEMA_NAME = BINARY CONVERT(X'${encoded}' USING utf8mb4)
      ORDER BY BINARY t.TABLE_NAME LIMIT 10001`, undefined, occupiedNames);
  if (!rows.length) throw Error('当前账号无法读取该数据库目录，或数据库名称不准确');
  if (rows.length > 10000) throw Error('结构比较目录超过 10000 个对象，请缩小比较范围');
  return rows.flatMap(row => row.name === null ? [] : [{ name: row.name, baseTable: row.kind === 'BASE TABLE',
    innoDB: row.kind === 'BASE TABLE' && row.engine?.toUpperCase() === 'INNODB',
    ...(row.kind === 'VIEW' ? { view: true as const } : {}) }]);
}

/** 普通目录受账号权限过滤，只有全局原生与逻辑目录相互印证后才判断占名。 */
export async function readSchemaForeignKeyAvailability(context: StructureTaskContext, database: string, names: readonly string[]) {
  const supportedName = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
  const candidates = [...new Set(names.filter(name => supportedName.test(name)))];
  if (!supportedName.test(database) || !candidates.length || candidates.length > foreignKeyNamespaceLimits.candidates) return;
  const { evidence } = await readForeignKeyNamespace(context, { allowMacMode2: true, allowMysqlMode1: true });
  if (context.managed.broken || context.managed.signal?.aborted) throw Error('外键名称核验的结构会话已断开');
  if (evidence.kind !== 'complete') return;
  const availability = await compareForeignKeyNames(context, evidence, database, candidates);
  if (context.managed.broken || context.managed.signal?.aborted) throw Error('外键名称核验的结构会话已断开');
  return Object.fromEntries(availability);
}

export async function readSchemaRenameForeignKeyColumns(context: StructureTaskContext, target: SchemaCompareTarget) {
  const { evidence } = await readForeignKeyNamespace(context, { allowMacMode2: true, allowMysqlMode1: true });
  context.checkCancelled();
  if (context.managed.broken || context.managed.signal?.aborted) throw Error('外键核对的结构会话已中断');
  if (evidence.kind !== 'complete') return;
  const relation = foreignKeyNamespaceRelationKey(evidence.facts, target);
  const columns = evidence.entries.flatMap(key => [
    ...(foreignKeyNamespaceRelationKey(evidence.facts, key.parent) === relation ? key.parentColumns : []),
    ...(foreignKeyNamespaceRelationKey(evidence.facts, key.child) === relation ? key.childColumns : []),
  ]);
  return [...new Set(columns.map(name => name.toLowerCase()))].sort();
}

/** 调用方必须提供私有结构短会话；所有 SET 仅规范该短会话，不能借用查询标签会话。 */
export async function readSchemaComparisonTarget(context: StructureTaskContext, input: SchemaCompareTarget,
  { foreignKeyCandidates = [], generated = false, storage = false, triggers = false, requireForeignKeyCatalog = false, encodingSource }:
    { foreignKeyCandidates?: readonly string[]; generated?: boolean; storage?: boolean; triggers?: boolean; requireForeignKeyCatalog?: boolean;
      encodingSource?: SchemaEncodingSource } = {}): Promise<SchemaComparisonSnapshot> {
  const target = schemaCompareTargetSchema.parse(input);
  context.checkCancelled();
  if (!['mysql', 'mariadb'].includes(context.managed.status.dialect)) throw new Error('首阶段结构比较仅支持 MySQL 和 MariaDB');
  // MySQL 隐藏生成主键会造成虚假的零差异；开启并验证专用会话显示开关。
  if (context.managed.status.dialect === 'mysql') {
    const version = /^(\d+)\.(\d+)\.(\d+)(?:$|-)/.exec(context.managed.status.version);
    if (!version) throw new Error('无法确认 MySQL 版本，不能证明结构显示完整');
    const [major, minor, patch] = version.slice(1).map(Number);
    if (major > 8 || (major === 8 && (minor > 0 || patch >= 30))) {
      await structureTaskQuery(context, 'SET SESSION show_gipk_in_create_table_and_information_schema = ON');
      const rows = (await structureTaskQuery<{ visible: unknown }[]>(context, 'SELECT @@SESSION.show_gipk_in_create_table_and_information_schema AS visible')).rows;
      if (rows.length !== 1 || ![1, '1', 'ON'].includes(rows[0].visible as string | number)) throw new Error('无法确认生成不可见主键显示状态');
    }
  }
  const read = await readStructureDefinition(context, target, true), document = structureDocumentOf(read);
  if (document.items.length > schemaCompareLimits.objects) throw new Error('结构对象数量超过比较上限');
  const syntaxKeys = readTableForeignKeyDefinition(document, target.database, read.serverVersion);
  let provenForeignKeys: TableForeignKeyDefinitionRead | undefined;
  if (requireForeignKeyCatalog || needsForeignKeyActionCatalog(syntaxKeys)) {
    try { provenForeignKeys = await readProvenOutgoingForeignKeys(context, target, document); }
    catch (reason) {
      // 只读比较仍可显示未证实的差异。执行前后须重新取得此前依赖的目录证据。
      context.checkCancelled();
      if (requireForeignKeyCatalog || context.managed.broken || context.managed.signal?.aborted) throw reason;
    }
  }
  const rowStorage = storage ? await readSchemaRowStorage(context, target) : undefined;
  let generatedColumns: VerifiedGeneratedColumn[] | undefined;
  if (generated) {
    try { generatedColumns = await readVerifiedGeneratedColumns(context, target, document, read.columnExtras); }
    catch {
      // 附加证据不可读时保留比较，所选生成列无法形成计划。取消或断线仍终止整次读取。
      context.checkCancelled();
      if (context.managed.broken || context.managed.signal?.aborted) throw Error('生成列目录的结构连接已中断');
    }
  }
  let defaultCollations: string[] | undefined;
  let columnCollations: TableEncodingPair[] | undefined;
  if (encodingSource && usesPortableSchemaDefinitions(encodingSource, read)) {
    const crossFamily = encodingSource.context.dialect !== read.context.dialect;
    const defaultChanges = !sameTableEncodingPair(encodingSource.tableEncoding, read.tableEncoding) ||
      crossFamily && isMysql0900Collation(encodingSource.tableEncoding.collation);
    const currentEncodings = new Map(read.encodings.map(item => [item.name, item]));
    const charsets = new Set<string>();
    for (const { name, charset, collation } of encodingSource.encodings) {
      const current = currentEncodings.get(name);
      if (charset && collation && current?.charset && current.collation &&
          (charset !== current.charset || collation !== current.collation || crossFamily && isMysql0900Collation(collation))) charsets.add(charset);
    }
    if (defaultChanges || charsets.size) {
      try {
        const { candidates } = await readTableDefaultEncodingCatalog(context);
        const native = schemaNativeCollations(candidates, read.context.dialect);
        if (defaultChanges) defaultCollations = schemaCollationsForCharset(native, encodingSource.tableEncoding, read.tableEncoding);
        if (charsets.size) columnCollations = native.filter(pair => charsets.has(pair.charset));
      } catch {
        // 目录不可读时保留普通结构比较，未核对的配对不生成 SQL。
        context.checkCancelled();
        if (context.managed.broken || context.managed.signal?.aborted) throw Error('排序规则目录的结构连接已中断');
      }
    }
  }
  const triggerCatalogue = triggers ? await readSchemaCompareTriggers(context, target, read.context.dialect) : undefined;
  const leftNames = new Set(encodingSource?.encodings.map(item => item.name)), rightNames = new Set(read.encodings.map(item => item.name));
  // 普通比较不读取全局外键。仅在支持同步异名字段的目标存在配对候选时取证。
  const renameForeignKeyColumns = /^(?:8\.[04]\.|10\.11\.|11\.4\.)/.test(read.serverVersion) &&
    [...leftNames].some(name => !rightNames.has(name)) && [...rightNames].some(name => !leftNames.has(name))
    ? await readSchemaRenameForeignKeyColumns(context, target) : undefined;
  context.checkCancelled();
  // SHOW CREATE 与目录不是原子快照；读取结束再核对，拒绝观察到的并发结构变化。
  const recheck = await readStructureDefinition(context, target, false);
  // 第一次读取可能移除了会隐藏定义的原模式；重核的是规范化后的同一短会话。
  assertStructureDefinitionUnchanged({ ...read, originalMode: read.normalizedMode }, recheck);
  if (generated && JSON.stringify(read.columnExtras) !== JSON.stringify(recheck.columnExtras))
    throw Error('生成列目录在结构比较期间已变化，请重新比较');
  if (rowStorage && JSON.stringify(rowStorage) !== JSON.stringify(await readSchemaRowStorage(context, target)))
    throw Error('表行格式或存储设置在结构比较期间已变化，请重新比较');
  // 同一物理短会话采集命名空间；服务器标识刻意排除 CURRENT_USER，避免不同账号绕过同库外键名冲突。
  const facts = (await structureTaskQuery<Record<string, unknown>[]>(context, `SELECT @@lower_case_table_names AS identifierCase, @@hostname AS hostname, @@port AS port, @@server_id AS serverId, CONNECTION_ID() AS connectionId${read.context.dialect === 'mysql' ? ', @@server_uuid AS uuid' : ''}`)).rows[0];
  const identifierCase = Number(facts?.identifierCase);
  if (!facts || ![0, 1, 2, '0', '1', '2'].includes(facts.identifierCase as number | string) || Number(facts.connectionId) !== context.managed.connection.threadId || typeof facts.hostname !== 'string' || !facts.hostname || !Number.isSafeInteger(Number(facts.port)) || Number(facts.port) < 1 || Number(facts.port) > 65535 || !Number.isSafeInteger(Number(facts.serverId)) || Number(facts.serverId) < 0 || read.context.dialect === 'mysql' && (typeof facts.uuid !== 'string' || !facts.uuid)) throw new Error('无法确认结构比较的服务器与命名空间身份');
  const serverIdentity = createHash('sha256').update(JSON.stringify(read.context.dialect === 'mysql' ? { dialect: 'mysql', uuid: facts.uuid } : { dialect: 'mariadb', hostname: facts.hostname, port: Number(facts.port), serverId: Number(facts.serverId) })).digest('hex');
  const existingKeys = foreignKeyCandidates.length
    ? new Set((provenForeignKeys ?? syntaxKeys).foreignKeys.map(key => key.name))
    : undefined;
  const foreignKeyAvailability = existingKeys
    ? await readSchemaForeignKeyAvailability(context, target.database, foreignKeyCandidates.filter(name => !existingKeys.has(name)))
    : undefined;
  context.checkCancelled();
  return { ...read, target: { ...target }, namespace: { serverIdentity, identifierCase: identifierCase as 0 | 1 | 2 }, foreignKeyAvailability, generatedColumns,
    ...(provenForeignKeys ? { provenForeignKeys } : {}),
    ...(renameForeignKeyColumns ? { renameForeignKeyColumns } : {}),
    ...(rowStorage ? { rowStorage } : {}), ...(defaultCollations ? { defaultCollations } : {}),
    ...(columnCollations ? { columnCollations } : {}), ...(triggerCatalogue ? { triggers: triggerCatalogue } : {}) };
}
