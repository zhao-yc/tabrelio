import { createHmac, randomBytes } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { crossEngineRebuiltIndexes, crossEngineStoredGeneration, crossEngineMissingParents, crossEngineStructureChangeLimit, crossEngineStructureCombinationKey,
  crossEngineStructureDependencies, crossEngineStructureEnumSql,
  isCrossEngineMysqlForeignReplacement, isCrossEngineStructureTypeChange, needsCrossEngineStructureValueCheck,
  crossEngineStructureRenameStatements, crossEngineStructureReviewOnly, crossEngineStructureStatements,
  type CrossEngineMysqlForeignReplacement, type CrossEngineStructureOperation, type CrossEngineStructurePlan } from '../shared/crossEngineStructureCompare';
import type { CrossEngineStructureApplyResult, CrossEngineStructureBatchResult, CrossEngineStructureBatchRow, CrossEngineStructureColumn, CrossEngineStructureColumnChange, CrossEngineStructureColumnDifference,
  CrossEngineStructureComparison, CrossEngineStructureDefault, CrossEngineStructureIndexOrder, CrossEngineStructureKey, CrossEngineStructureKeyDifference,
  CrossEngineStructureTableComparison } from '../shared/crossEngineStructureCompare';
import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { postgresRenameColumnSql } from '../shared/postgresColumnEdit';
import { postgresDdlLiteral, postgresDdlText, postgresGenerationMinimum, postgresNewIdentifier } from '../shared/postgresCreateTable';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import { postgresStagedColumnName } from '../shared/postgresStagedTable';
import { postgresStructureScript } from '../shared/postgresStructureScript';
import type { CrossEngineStructureApplyInput, CrossEngineStructureBatchApplyInput, CrossEngineStructureCompareInput,
  CrossEngineStructureConfirmation, CrossEngineStructureExportInput } from '../shared/postgresMysqlTransfer';
import type { TableCheckTarget } from '../shared/tableChecks';
import { generatedColumnExpressionFingerprint, type GeneratedColumnExpression } from '../shared/tableGeneratedColumn';
import { columnRestateAccess, tableColumnDefaultRisks, type ColumnTypePatch, type TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import { assertCrossEngineCapacityIndexes, assertCrossEngineCapacityValues, crossEngineCapacityIncrease,
  crossEngineCapacityPlan, crossEngineCapacityType, crossEngineMysqlCapacityType } from './crossEngineStructureCapacity';
import { applyCrossEnginePostgresRenames } from './crossEnginePostgresColumnRename';
import { applyCrossEngineMysqlColumns, isMysqlNativeColumnChange, mysqlInstantDropColumnReasons, preflightCrossEngineMysqlColumns,
  readMysqlNativeColumnLegacyViews } from './crossEngineMysqlNativeColumns';
import { planCrossEngineMysqlColumnOrder } from './crossEngineMysqlColumnOrder';
import { crossEngineJsonProof } from './crossEngineJson';
import { mysqlJsonDefaultSql, nativeMysqlJsonDefaults, readMysqlHexJsonDefault, readMysqlJsonDefault, readPostgresJsonDefault } from './crossEngineJsonDefaults';
import { mysqlCheckText, nativeCrossEngineCheck, planCrossEngineChecks, readPostgresCheckText,
  type CheckDialect, type CheckText, type CrossEngineCheckFact } from './crossEngineStructureChecks';
import { canSyncMysqlColumnComment, canSyncMysqlTableComment, readCrossEngineCommentBudgets, type CrossEngineCommentBudgets } from './crossEngineStructureComments';
import { projectStructureDefault, readMysqlStructureDefault, readPostgresCastText, readPostgresStructureDefault, sameStructureDefault,
  structureDefaultSql, timestampStructureDefaultSql } from './crossEngineStructureDefaults';
import { crossEngineForeignIdentity, crossEngineForeignParent, crossEngineForeignReferenceKey, planCrossEngineForeignKeys, postgresCrossForeignAction,
  projectCrossEngineForeignKey,
  type CrossEngineForeignFact, type CrossEngineForeignPair } from './crossEngineStructureForeignKeys';
import { crossEngineGeneratedNumber, projectCrossEngineGenerated, readCrossEngineGenerated } from './crossEngineStructureGenerated';
import { canRebindPostgresEnum, postgresCrossEngineKeyNames, postgresEnumRebuildKeys,
  readPostgresCrossEngineIndexCatalogue, readPostgresCrossEngineKeyNames } from './crossEngineStructureKeys';
import { assertNoNullForStructure, mysqlStructureModifiedColumn, prepareMysqlStructureRebuild } from './crossEngineStructureNullability';
import { mysqlTimePrecision, postgresClockOrInterval } from './crossEngineTime';
import { beginMysqlTransferSource, readTransferTable, withMysqlTransferEnumCatalogue, type TransferContext } from './mysqlDataTransfer';
import { readTransferChecks } from './mysqlDataTransferChecks';
import { readTransferTableId } from './mysqlDataTransferParents';
import { assertMysqlEnumDefault, mysqlEnumCatalogue, MysqlEnumTemporaryProbeRequired, probeMysqlTransferEnum } from './mysqlTransferEnumProbe';
import { assertVacant, mysqlTransferCreationSql, publishMysqlTransferCreations, targetFacts, type MysqlTransferCreation } from './mysqlTransferNewTable';
import type { MysqlTransferTargetPort } from './mysqlDataTransferTasks';
import { mysqlPostgresCreationTypes, mysqlPostgresCreateType, mysqlPostgresEnumDefinition, prepareMysqlPostgresCreate,
  type MysqlPostgresCreation } from './mysqlPostgresTransferCreate';
import { readPostgresStructureFacts } from './postgres/relationStructure';
import { readPostgresColumnDropEffects } from './postgres/structureColumnDrop';
import { verifyPostgresGenerationValues } from './postgres/structureGeneration';
import type { PostgresConnection } from './postgres/connection';
import { postgresEnumMatchesPlan, postgresTransferEnumSql, preparePostgresEnumDefinitions, readPostgresScalarTransferEnums, type PostgresEnumDefinition,
  type TransferEnumColumn, type TransferEnumPlan } from './postgres/tableTransferEnums';
import { mysqlCreationObjectName, postgresMysqlCreateType, preparePostgresMysqlCreations } from './postgresMysqlTransferCreate';
import { readLockedPostgresTransferRelation, withPostgresMysqlSource } from './postgresMysqlTransferRows';
import { readSchemaCompareForeignKeys, readSchemaComparisonTarget, readSchemaForeignKeyAvailability } from './schemaCompare';
import { schemaCanRenameColumns } from './schemaCompareColumnRenames';
import { schemaForeignKeyTemporaryName } from './schemaCompareForeignKeys';
import { foreignKeyNamespaceLimits } from './tableForeignKeyNamespaceEvidence';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { mysqlStructureScript } from './schemaCompareScript';
import { identifier, qualified, stringLiteral } from './sql';
import { structureDocumentOf, structureTaskQuery } from './structureDefinition';
import { readTableCheckDefinition, tableCheckVersionCapabilities } from './tableCheckDefinition';
import { readProvenOutgoingForeignKeys } from './tableForeignKeyRead';
import { editableColumnType, tableDefinitionTokens } from './tableColumnDefinition';
import { readTableCommentTail } from './tableCommentSql';
import { readGeneratedColumnDefinition } from './tableGeneratedColumn';
import { readVerifiedGeneratedColumns } from './tableGeneratedColumnCatalog';
import { planGeneratedExpressionChange } from './tableGeneratedExpressionPlan';
import { planIndexDependencies } from './tableIndexDependencies';
import { readIndexStructure } from './tableIndexRead';
import { readRenameViewCatalogueDigest } from './tableRenameViewDependencies';

type Pair = CrossEngineStructureCompareInput['tables'][number];
type MysqlDialect = 'mysql' | 'mariadb';
type Column = CrossEngineStructureColumn & { projection?: { type: string; note?: string; addType?: string }; plain?: boolean;
  charset?: string | null; collation?: string | null; checkText?: CheckText; enumLabels?: readonly string[]; postgresEnum?: TransferEnumColumn;
  generation?: GeneratedColumnExpression; generationText?: string };
type Key = CrossEngineStructureKey & { kind: CrossEngineStructureKeyDifference['kind']; replaceable?: boolean; constraint?: string };
type Catalogue = { dialect: MysqlDialect | 'postgresql'; columns: Column[]; keys: Key[]; comment: string;
  foreignKeys?: CrossEngineForeignFact[];
  postgresForeignIds?: Awaited<ReturnType<typeof readPostgresStructureFacts>>['foreignIds'];
  postgresEnumKeys?: ReturnType<typeof postgresEnumRebuildKeys>;
  postgresGenerationRebuilds?: ReadonlySet<string>;
  postgresGenerationReplacement?: boolean;
  postgresRelationOid?: string;
  postgresColumnRename?: boolean;
  postgresDropColumns?: ReadonlySet<string>;
  checks?: CrossEngineCheckFact[]; checkDialect?: CheckDialect; utf8CheckText?: boolean; canAddChecks?: boolean; checksComplete?: boolean; constraintNames?: string[];
  stamp?: unknown; editable?: boolean; noBackslashEscapes?: boolean; emptyStringIsNull?: boolean; constantAddition?: boolean; storedGeneration?: boolean;
  keyNames?: string[]; namespace?: string[]; mysqlChildKeys?: string[][]; descendingIndexes?: boolean;
  blockedJsonDefaults?: ReadonlySet<string>;
  mysqlKeyRebuilds?: ReadonlySet<string>;
  mysqlIndexDrops?: { names: ReadonlySet<string>; digest: string };
  mysqlNativeColumnTableId?: string;
  mysqlDropColumns?: ReadonlySet<string>;
  mysqlColumnOrder?: ReturnType<typeof planCrossEngineMysqlColumnOrder>;
  mysqlForeignSwapNames?: ReadonlyMap<string, string>;
  enumAdditions?: ReadonlyMap<string, TransferEnumPlan<PostgresEnumDefinition>>;
  mysql?: { mode: string; database: string; document: TableColumnDefinitionDocument; snapshot: Awaited<ReturnType<typeof readSchemaComparisonTarget>>;
    commentBudgets?: CrossEngineCommentBudgets; expressionDefaults: boolean;
    foreignRanges: Map<string, number>; provenTextDefaults?: ReadonlySet<string> } };
type MysqlCreation = { blueprint: MysqlTransferCreation; target: Awaited<ReturnType<typeof targetFacts>>; notes: string[] };
type ComparedPair = { pair: Pair; source: Catalogue; target: Catalogue; table: CrossEngineStructureTableComparison;
  creation?: MysqlPostgresCreation; mysqlCreation?: MysqlCreation };
type Owner = { owner: string; revision: number };
type Scope = Pick<CrossEngineStructureCompareInput, 'source' | 'target'>;
type Target = <T>(action: (connection: PostgresConnection) => Promise<T>) => Promise<T>;
const binaryType = /^(?:BINARY|VARBINARY|TINYBLOB|BLOB|MEDIUMBLOB|LONGBLOB)\b/i;
const resultBytes = 16 * 1024 * 1024;
const planKey = randomBytes(32);
const noRows = { rows: 0, bytes: 0 };
const emptyResult: CrossEngineStructureApplyResult = { added: 0, changedDefaults: 0, changedNullability: 0, widened: 0,
  changedColumnComments: 0, changedTableComment: false, addedKeys: 0, addedIndexes: 0, replacedIndexes: 0, addedForeignKeys: 0 };
const createdResult: CrossEngineStructureApplyResult = { ...emptyResult, created: true };
class CrossEngineStructureReadbackError extends Error {}

function columnFacts({ projection: _projection, plain: _plain, charset: _charset, collation: _collation,
  checkText: _checkText, enumLabels: _enumLabels, postgresEnum: _postgresEnum, generation: _generation,
  generationText: _generationText, ...column }: Column): CrossEngineStructureColumn { return column; }
function keyFacts({ kind: _kind, replaceable: _replaceable, constraint: _constraint, ...key }: Key): CrossEngineStructureKey { return key; }

const sameEnumLabels = (left: readonly string[], right: readonly string[] | undefined) =>
  !!right && left.length === right.length && left.every((label, index) => label === right[index]);

/** 只有两侧可核验的标量枚举才能生成成员变更。按声明顺序逐项比较标签。 */
function enumMemberChange(source: Column | undefined, target: Column | undefined) {
  const labels = source?.enumLabels, before = target?.enumLabels;
  if (!source?.plain || !target?.plain || !labels?.length || !before?.length || sameEnumLabels(labels, before) ||
      new Set(labels).size !== labels.length) return;
  return { before: [...before], labels: [...labels], append: before.every((label, index) => label === labels[index]) };
}

/** 只重述当前模式能无损表示的枚举，避免备注或可空性变更影响其余成员。 */
function mysqlEnumRestate(column: Column, emptyStringIsNull?: boolean): ColumnTypePatch | undefined {
  const labels = column.enumLabels;
  if (labels && new Set(labels).size === labels.length && labels.every(label => !label.includes('\0') && (!emptyStringIsNull || label !== '')))
    return { kind: 'enumeration', type: 'ENUM', values: [...labels] };
}

function selectedEnumAdditions(target: Catalogue, changes: readonly CrossEngineStructureOperation[]) {
  return changes.flatMap(change => {
    const plan = change.kind === 'add' || change.kind === 'enum-members' ? target.enumAdditions?.get(change.name) : undefined;
    return plan ? [plan] : [];
  });
}

/** PostgreSQL 仅重绑所选列。InnoDB 复制时保留存量标签，类型次序则按新声明生效。 */
function structureEnumMembers(target: Catalogue, existing: Column, source: Column, quoted: string, type: string | undefined,
  canCopy: boolean): Extract<CrossEngineStructureOperation, { kind: 'enum-members' }> | undefined {
  const members = enumMemberChange(source, existing);
  if (!members || !type || existing.defaultValue?.kind === 'manual') return;
  const { labels, before } = members;
  const pg = target.dialect === 'postgresql';
  const oldImplicit = !pg && !existing.nullable && !existing.defaultValue;
  const textDefault = (value: string) => ({ kind: 'text' as const, value });
  const oldDefault = existing.defaultValue ?? (oldImplicit ? textDefault(before[0]) : undefined);
  const retain = !oldDefault || oldDefault.kind === 'text' && labels.includes(oldDefault.value);
  // 有效的旧默认值继续使用。InnoDB 的隐式首成员发生移动时，将原默认值显式写回。
  // 若旧默认值已被移除，采用可移植的来源默认值，或沿用目标库的 NULL／首成员规则。
  const value = retain ? oldDefault : source.defaultValue ??
    (pg ? source.nullable ? undefined : textDefault(labels[0]) : existing.nullable ? undefined : textDefault(labels[0]));
  const literal = value && targetStructureDefaultSql(target, value, type, labels);
  if (value && !literal) return;
  const replace = !retain || pg && !!value || oldImplicit && before[0] !== labels[0];
  const replacementDefault = replace ? { value, literal: pg ? literal : undefined, ...(retain ? { retain: true as const } : {}) } : undefined;
  const field = { kind: 'enum-members' as const, id: (members.append ? 'append-enum:' : 'enum-members:') + source.position,
    name: source.name, target: existing.name, type, replacementDefault };
  if (pg) {
    const plan = target.enumAdditions?.get(source.name);
    if (!plan) return;
    const rebuildIndexes = [...(target.postgresEnumKeys?.indexes.values() ?? [])].flatMap(({ definition, columns }) =>
      columns.has(existing.name) ? [definition.name] : []);
    return { ...field, members: { ...members, sql: plan.sql, ...(rebuildIndexes.length ? { rebuildIndexes } : {}) },
      clause: 'ALTER COLUMN ' + quoted + ' TYPE ' + type + ' USING (' + quoted + '::pg_catalog.text::' + type + ')' };
  }
  const document = target.mysql?.document, column = document?.columnsByName.get(existing.name);
  if (!canCopy || !document || !column?.access.type.editable || existing.charset !== 'utf8mb4' || existing.collation !== 'utf8mb4_bin') return;
  const native = mysqlEnumRestate({ ...existing, enumLabels: labels }, target.emptyStringIsNull);
  if (!native) return;
  return { ...field, members, clause: mysqlStructureModifiedColumn(document, column,
    { type: native, currentNullable: existing.nullable, retainedDefault: existing.defaultValue, defaultChange: replacementDefault },
    { charset: existing.charset, collation: existing.collation }) };
}

function structureEnumSql(creations: readonly MysqlPostgresCreation[], additions: readonly TransferEnumPlan<PostgresEnumDefinition>[]) {
  return postgresTransferEnumSql([...creations.flatMap(creation => creation.enumPlans), ...additions],
    creations.flatMap(creation => creation.reserved));
}

/** 枚举类型名称可以不同，但只有每个位置的标签一致才能同步现有属性。 */
function pairedColumnProjection(column: Column, existing: Column | undefined, target: Catalogue): Column['projection'] {
  if (existing && (target.dialect === 'postgresql' && column.type.toUpperCase() === 'JSON' && existing.type === 'jsonb' ||
      target.dialect !== 'postgresql' && /^(json|jsonb)$/.test(column.type) && existing.type.toUpperCase() === 'JSON'))
    return { type: existing.type };
  if (target.dialect === 'postgresql' && existing && postgresClockOrInterval(existing.type)?.kind === 'clock') {
    const precision = mysqlTimePrecision(column.type);
    if (precision !== undefined) {
      const type = 'time(' + precision + ') without time zone';
      return { type, addType: type };
    }
  }
  if (column.enumLabels) {
    if (existing && sameEnumLabels(column.enumLabels, existing.enumLabels)) return { type: existing.type };
    if (target.dialect === 'postgresql') {
      const definition = target.enumAdditions?.get(column.name)?.source;
      if (definition) {
        const type = postgresIdentifier(definition.schema) + '.' + postgresIdentifier(definition.name);
        return { type, addType: type };
      }
      if (existing) return { type: column.type, note: '目标枚举成员或顺序需核对' };
    } else {
      try {
        const type = postgresMysqlCreateType('0', column.type, { dialect: target.dialect, noBackslashEscapes: target.noBackslashEscapes,
          emptyStringIsNull: target.emptyStringIsNull }, column.enumLabels).sql;
        return existing ? { type, note: '目标枚举成员或顺序需核对' } : { type, addType: type };
      } catch { /* 目标不能完整保存标签时保留手工差异。 */ }
    }
  }
  if (target.dialect === 'mariadb' && column.type === 'uuid' && column.projection?.type === 'VARCHAR(36)' &&
      existing && portableTypeKey(existing.type, target.dialect) === 'uuid') return { type: 'UUID', addType: 'UUID' };
  return column.projection;
}

function pairedStructureDefault(column: Column, type: string | undefined, target: Catalogue): CrossEngineStructureDefault | undefined {
  const value = column.defaultValue;
  if (value?.kind !== 'json') return projectStructureDefault(value, target.dialect === 'postgresql', type);
  if (target.blockedJsonDefaults?.has(column.name)) return { kind: 'manual' };
  return { ...value, binary: type === 'jsonb' || target.dialect === 'mysql' && type?.toUpperCase() === 'JSON' };
}

/** 按两端目录顺序核对。显式映射优先，其余字段只配对到尚未使用的同名目标。 */
export function compareCrossEngineStructurePair(pair: Pair, source: Catalogue, target: Catalogue): CrossEngineStructureTableComparison {
  const sourceName = (name: string) => source.dialect === 'postgresql' ? name : name.toLowerCase();
  const targetName = (name: string) => target.dialect === 'postgresql' ? name : name.toLowerCase();
  const existingSource = new Set(source.columns.map(column => sourceName(column.name)));
  const configured = new Map((pair.fields ?? []).filter(field => existingSource.has(sourceName(field.source)))
    .map(field => [sourceName(field.source), field.target]));
  const reservedTargets = new Set([...configured.values()].map(targetName));
  const targetColumns = new Map(target.columns.map(column => [targetName(column.name), column]));
  const mappedNames = new Map<string, string>();
  const columns: CrossEngineStructureColumnDifference[] = [];
  for (const column of source.columns) {
    const left = columnFacts(column), explicit = configured.get(sourceName(left.name));
    const expectedName = explicit ?? left.name, key = targetName(expectedName);
    const conflict = !explicit && reservedTargets.has(key);
    const existing = conflict ? undefined : targetColumns.get(key);
    const projection = pairedColumnProjection(column, existing, target);
    const changes: CrossEngineStructureColumnChange[] = [];
    if (conflict) changes.push('name-conflict');
    else {
      reservedTargets.add(key);
      mappedNames.set(sourceName(left.name), existing?.name ?? expectedName);
      if (existing) targetColumns.delete(key);
      else changes.push('source-only');
    }
    if (!projection) changes.push('unsupported-type');
    if (existing) {
      if (targetName(left.name) !== targetName(existing.name)) changes.push('name');
      if (projection && (column.enumLabels ? !sameEnumLabels(column.enumLabels, existing.enumLabels) :
        portableTypeKey(projection.type, target.dialect) !== portableTypeKey(existing.type, target.dialect))) changes.push('type');
      if (left.nullable !== existing.nullable) changes.push('nullable');
      if (left.position !== existing.position) changes.push('position');
      if (left.comment !== existing.comment) changes.push('comment');
      if (left.generated !== existing.generated) changes.push('generated');
      if (left.identity !== existing.identity) changes.push('identity');
      const expectedDefault = pairedStructureDefault(column, projection?.type, target);
      if (expectedDefault?.kind === 'manual' || existing.defaultValue?.kind === 'manual') changes.push('unsupported-default');
      else if (!sameStructureDefault(expectedDefault, existing.defaultValue)) changes.push('default');
    }
    columns.push({ source: left, ...(existing ? { target: columnFacts(existing) } : {}), expectedName,
      expectedType: projection?.type, note: target.blockedJsonDefaults?.has(left.name) ? '目标无法无损保存该 JSON 默认值' : projection?.note, changes });
  }
  for (const column of targetColumns.values()) columns.push({ target: columnFacts(column), changes: ['target-only'] });
  const sourceByName = new Map(source.columns.map(column => [column.name, column]));
  const targetByName = new Map(target.columns.map(column => [column.name, column]));
  const pairByName = new Map(columns.flatMap(column => column.source ? [[column.source.name, column] as const] : []));
  for (const diff of columns) {
    if (!diff.source?.generated || !diff.target?.generated) continue;
    const origin = sourceByName.get(diff.source.name), actual = targetByName.get(diff.target.name)?.generation;
    const expected = origin?.generation && crossEngineGeneration(origin.generation, target, pairByName);
    if (!expected || !actual || expected.key !== generatedColumnExpressionFingerprint(actual)) {
      diff.changes.push('generated');
      diff.note = expected && actual ? '已配对生成列的计算表达式不同' : '生成方式或表达式需手工核对';
    }
  }

  const keys: CrossEngineStructureKeyDifference[] = [];
  const unmatched = new Set(target.keys);
  const reservedIndexNames = new Set(source.keys.filter(key => key.kind !== 'primary').map(key => key.kind + ':' + targetName(key.name)));
  const targetNullability = new Map(target.columns.map(column => [targetName(column.name), column.nullable]));
  for (const left of source.keys) {
    const { kind } = left;
    const expected = left.columns.map(column => mappedNames.get(sourceName(column)));
    const expectedColumns = expected.every((name): name is string => name !== undefined) ? expected : undefined;
    const expectedOrder = left.order?.map(order => target.dialect === 'postgresql' ? order :
      { direction: order.direction, nullsFirst: order.direction === 'asc' });
    const nativeNullOrder = left.order?.some((order, index) => order.nullsFirst !== expectedOrder?.[index]?.nullsFirst &&
      targetNullability.get(targetName(expectedColumns?.[index] ?? '')) !== false);
    const equivalent = (key: Key) => left.portable && key.portable && expectedColumns && key.kind === kind &&
      key.columns.length === expectedColumns.length && key.columns.every((name, index) => {
        const order = expectedOrder?.[index], actual = key.order?.[index];
        return targetName(name) === targetName(expectedColumns[index]) && (!order || actual?.direction === order.direction &&
          (actual.nullsFirst === order.nullsFirst || targetNullability.get(targetName(name)) === false));
      });
    const named = [...unmatched].find(key => key.kind === kind && (kind === 'primary' || targetName(key.name) === targetName(left.name)));
    const compatible = [...unmatched].find(key => equivalent(key) && !reservedIndexNames.has(kind + ':' + targetName(key.name)));
    const right = named ?? compatible;
    if (right) unmatched.delete(right);
    const status = !left.portable || !expectedColumns || right && !right.portable ? 'manual' :
      right && equivalent(right) ? 'same' : right ? 'different' : 'source-only';
    keys.push({ kind, source: keyFacts(left), ...(right ? { target: keyFacts(right) } : {}), expectedColumns, status,
      ...(expectedOrder ? { expectedOrder, nativeNullOrder } : {}) });
  }
  for (const key of unmatched) keys.push({ kind: key.kind, target: keyFacts(key), status: key.portable ? 'target-only' : 'manual' });
  return { source: pair.source, target: pair.target, sourceComment: source.comment, targetComment: target.comment, columns, keys };
}

function portableTypeKey(type: string, dialect: Catalogue['dialect']) {
  const value = type.trim().toLowerCase().replace(/\s+/g, ' ');
  if (dialect === 'postgresql') {
    return value.replace(/^timestamp (with(?:out)? time zone)$/, 'timestamp(6) $1')
      .replace(/^time without time zone$/, 'time(6) without time zone').replace(/^interval$/, 'interval(6)').replace(/\s+/g, '');
  }
  // 整数显示宽度不是取值范围。仍保留 UNSIGNED 和 ZEROFILL。
  return value.replace(/^integer\b/, 'int').replace(/^numeric\b/, 'decimal')
    .replace(/^(tinyint|smallint|mediumint|int|bigint)\(\d+\)/, '$1').replace(/^(datetime|time)\(0\)$/, '$1').replace(/\s+/g, '');
}

/** 生成列引用最终的普通数值字段。类型不相同的输入须先完成单独的字段同步。 */
function crossEngineGeneration(ast: GeneratedColumnExpression, target: Catalogue,
  pairs: ReadonlyMap<string, CrossEngineStructureColumnDifference>, additions: readonly CrossEngineStructureOperation[] = []) {
  const requires = new Set<string>();
  const resolved = projectCrossEngineGenerated(ast, target.dialect === 'postgresql', name => {
    const paired = pairs.get(name), reference = paired?.target;
    const pending = !reference && additions.find(field => field.kind === 'add' && !field.generation && field.name === name);
    const mapped = reference?.name ?? (pending ? pending.target : undefined);
    const original = paired?.source;
    const type = original && crossEngineGeneratedNumber(original.type);
    const targetColumn = target.columns.find(column => column.name === mapped);
    const targetType = targetColumn?.plain ? targetColumn.type : pending ? paired?.expectedType : undefined;
    if (!mapped || !type || original?.generated || original?.identity || !targetType ||
        JSON.stringify(type) !== JSON.stringify(crossEngineGeneratedNumber(targetType))) return;
    if (pending) requires.add(pending.id);
    return { name: mapped, type };
  });
  return resolved ? { ...resolved, requires: [...requires] } : undefined;
}

/** 只改公式。保留目标字段声明并核对会随计算值变化的目录依赖。 */
function structureGenerationChange(source: Column, existing: Column, target: Catalogue,
  pairs: ReadonlyMap<string, CrossEngineStructureColumnDifference>, diff: CrossEngineStructureColumnDifference): CrossEngineStructureOperation | undefined {
  const type = crossEngineGeneratedNumber(existing.type), pg = target.dialect === 'postgresql';
  if (!source.generation || !existing.generation || !existing.generationText || !type || source.nullable !== existing.nullable ||
      JSON.stringify(type) !== JSON.stringify(crossEngineGeneratedNumber(source.type))) return;
  const projected = crossEngineGeneration(source.generation, target, pairs);
  if (!projected || projected.scale > (type.kind === 'decimal' ? type.scale : 0) ||
      projected.key === generatedColumnExpressionFingerprint(existing.generation)) return;
  const { expression, key, references } = projected;
  const common = { kind: 'generation' as const, id: 'generation:' + source.position, name: source.name, target: existing.name,
    type: existing.type, generation: { expression, key, references }, before: existing.generationText };
  if (pg) {
    if (!target.postgresGenerationReplacement) { diff.note = '替换存储生成列表达式需要 PostgreSQL 17 或更新版本'; return; }
    if (!target.postgresGenerationRebuilds?.has(existing.name)) { diff.note = '生成列依赖的对象需手工核对'; return; }
    const rebuildIndexes = [...(target.postgresEnumKeys?.indexes.values() ?? [])]
      .flatMap(({ definition, columns }) => columns.has(existing.name) ? [definition.name] : []);
    return { ...common, clause: `ALTER COLUMN ${postgresIdentifier(existing.name)} SET EXPRESSION AS (${expression})`, rebuildIndexes };
  }
  const mysql = target.mysql;
  if (!target.storedGeneration || !mysql) return;
  try {
    const plan = planGeneratedExpressionChange(mysql.document, existing.name, expression, mysql.snapshot.serverVersion);
    if (plan.before.storage === 'STORED' && plan.after.fingerprint === key)
      return { ...common, clause: plan.clauses[0], copyTable: true };
  } catch (reason) {
    if (reason instanceof Error) diff.note = reason.message;
  }
}

async function readPostgresCatalogue(connection: PostgresConnection, name: string, mysql: MysqlDialect, keySource?: Catalogue): Promise<Catalogue> {
  await connection.query('SET LOCAL standard_conforming_strings = on', undefined, noRows);
  const relation = await readLockedPostgresTransferRelation(connection, name);
  const { oid, output, checkIds, foreignIds, indexIds, keyIds } = await readPostgresStructureFacts(connection, name);
  if (oid !== relation.oid) throw Error('PostgreSQL 表目录已变化，请重新比较');
  // 变更前后均使用相同字段证据，首次添加 CHECK 不会改变已有字段的排序规则事实。
  const checkText = relation.typeOids.some(type => type === '25' || type === '1043') ? await readPostgresCheckText(connection, oid) : undefined;
  const utf8CheckText = connection.serverEncoding === 'UTF8';
  const types = new Map(relation.columns.map((column, index) => [column.name, relation.typeOids[index]]));
  const enums = await readPostgresScalarTransferEnums(connection, oid);
  const fields = output.columns.map((column, index) => {
    const oid = types.get(column.name);
    if (!oid) throw Error('无法核对 PostgreSQL 字段类型');
    let projection: Column['projection'];
    try {
      const converted = postgresMysqlCreateType(oid, column.type, { dialect: mysql });
      projection = { type: converted.sql, note: converted.note, addType: converted.sql };
    } catch { /* 不可转换的来源列仍参与结构比较。 */ }
    const postgresEnum = enums.get(column.name), enumLabels = postgresEnum?.type.labels;
    const enumDefault = enumLabels && readPostgresCastText(column.defaultExpression, column.type);
    const jsonDefault = readPostgresJsonDefault(column.defaultExpression, column.type);
    const defaultValue: CrossEngineStructureDefault | undefined = jsonDefault !== undefined ?
      { kind: 'json', value: jsonDefault, binary: column.type === 'jsonb' } : enumDefault !== undefined && enumLabels?.includes(enumDefault) ?
      { kind: 'text', value: enumDefault } : readPostgresStructureDefault(column.defaultExpression, column.type);
    return { name: column.name, type: column.type, position: index + 1, nullable: column.nullable,
      comment: column.comment ?? '', generated: !!column.generation, identity: !!column.identity, projection,
      generation: column.generation === 's' && column.generationExpression ? readCrossEngineGenerated(column.generationExpression, true) : undefined,
      generationText: column.generation === 's' ? column.generationExpression ?? undefined : undefined,
      defaultValue, collation: column.collation, enumLabels, postgresEnum,
      plain: !column.generation && !column.identity,
      checkText: checkText?.get(column.name) };
  });
  const deferrable = new Set(output.constraints.filter(item => item.deferrable).map(item => item.name));
  const { standard, partial } = output.indexes.length ? await readPostgresCrossEngineIndexCatalogue(connection, oid) :
    { standard: new Map<string, boolean>(), partial: new Map<string, string>() };
  const keys = output.indexes.map((index): Key => {
    const parts = index.parts?.filter(part => part.key) ?? [];
    const ordinary = !index.unique;
    const order = parts.map((part): CrossEngineStructureIndexOrder => ({ direction: part.descending ? 'desc' : 'asc', nullsFirst: part.nullsFirst }));
    return { kind: index.primary ? 'primary' : ordinary ? 'index' : 'unique', name: index.name, columns: parts.map(part => part.column ?? '表达式'),
      portable: standard.has(index.name) && index.method === 'btree' && index.valid && index.ready && parts.length > 0 &&
        parts.every(part => part.column && (ordinary || !part.descending && !part.nullsFirst)) && !index.nullsNotDistinct &&
        !(ordinary && index.constraint) && !deferrable.has(index.constraint ?? '') && !index.parts?.some(part => !part.key) &&
        !/\)\s+(WHERE|WITH)\b/i.test(index.definition),
      ...(ordinary ? { order } : {}), constraint: index.constraint ?? undefined,
      replaceable: standard.get(index.name) === true && (!index.constraint || index.constraint === index.name) };
  });
  const namespace = keySource && await readPostgresCrossEngineKeyNames(connection, output.schema, output.name, keySource.keys);
  const foreignKeys = output.constraints.flatMap((constraint): CrossEngineForeignFact[] => {
    const key = constraint.foreign;
    if (!key) return [];
    const comparable = !constraint.inherited && !constraint.deferrable && key.enforced && !key.temporal && key.match === 's' &&
      !/ON\s+DELETE\s+SET\s+(?:NULL|DEFAULT)\s*\(/i.test(constraint.definition);
    return [{ name: constraint.name, parent: postgresIdentifier(key.schema) + '.' + postgresIdentifier(key.table),
      columns: key.pairs.map(pair => pair.local), parentColumns: key.pairs.map(pair => pair.remote),
      onDelete: postgresCrossForeignAction[key.onDelete], onUpdate: postgresCrossForeignAction[key.onUpdate],
      portable: constraint.validated && comparable, validated: constraint.validated,
      comment: key.comment ?? undefined, ...(comparable && key.standardTriggers ? { replaceable: true } : {}),
      ...(comparable && !constraint.validated ? { validatable: true } : {}) }];
  });
  const checks = output.constraints.flatMap(({ name, validated, inherited, check }): CrossEngineCheckFact[] => check ?
    [{ name, expression: check.expression, enforced: check.enforced, validated, portable: !inherited && !check.noInherit,
      comment: check.comment ?? undefined, oid: checkIds.get(name) }] : []);
  return { dialect: 'postgresql', columns: fields, keys, foreignKeys, postgresForeignIds: foreignIds, checks, checkDialect: 'postgresql', utf8CheckText,
    postgresEnumKeys: postgresEnumRebuildKeys(output, indexIds, keyIds, standard, partial),
    canAddChecks: !!output.editStamp, checksComplete: true,
    comment: output.comment ?? '', namespace, postgresRelationOid: oid,
    postgresColumnRename: !!output.editStamp && !output.triggers?.some(trigger => !trigger.internal),
    keyNames: [...output.indexes.map(index => index.name), ...output.constraints.map(constraint => constraint.name)],
    editable: !!output.editStamp, constantAddition: (output.serverVersion ?? 0) >= 110000,
    storedGeneration: (output.serverVersion ?? 0) >= postgresGenerationMinimum('stored'),
    postgresGenerationReplacement: (output.serverVersion ?? 0) >= 170000,
    stamp: [connection.serverIdentity, relation.fingerprint, output, [...standard], namespace, checkText && [...checkText], [...enums]] };
}

/** SHOW 与独立表目录核对后才生成 CHECK 变更，陌生表达式仍显示在比较结果中。 */
async function mysqlCrossEngineChecks(context: TransferContext, target: TableCheckTarget,
  document: TableColumnDefinitionDocument, version: string, jsonAliases: ReadonlySet<string>) {
  let definition: ReturnType<typeof readTableCheckDefinition>;
  try { definition = readTableCheckDefinition(document, version); }
  catch { return { checks: [], canAddChecks: false }; }
  const { checks, coverage } = definition;
  // MariaDB 的内联 JSON_VALID 已参与类型识别，不应作为独立约束再次同步。
  const independent = (check: typeof checks[number]) => !check.columnName || !jsonAliases.has(check.columnName);
  const capable = tableCheckVersionCapabilities(document.context.dialect, version).writable;
  try {
    if (capable && coverage === 'complete') {
      const verified = checks.length ? await readTransferChecks(context, target, document, version) : [];
      return { checks: verified.filter(({ parsed }) => independent(parsed)).map(({ parsed, check }): CrossEngineCheckFact => ({ name: check.name, expression: check.sql,
        enforced: check.enforced, portable: true, ...(parsed.location === 'table' ? { range: parsed.range.start } : {}) })),
        canAddChecks: true };
    }
  } catch { context.checkCancelled(); }
  return { checks: checks.filter(independent).map((check): CrossEngineCheckFact => ({ name: check.name ?? check.columnName ?? 'CHECK',
    expression: check.expression, enforced: check.enforced, portable: false })), canAddChecks: false };
}

async function readMysqlCatalogue(context: TransferContext, endpoint: { connectionId: string; database: string }, name: string,
  commentBudgets?: CrossEngineCommentBudgets, probeEnums = false):
  Promise<Catalogue & { dialect: MysqlDialect }> {
  const table = qualified(endpoint.database, name);
  await structureTaskQuery(context, 'SELECT 1 FROM ' + table + ' LIMIT 0');
  const read = await readSchemaComparisonTarget(context, { ...endpoint, table: name });
  const document = structureDocumentOf(read), nullability = new Map(read.nullability), encodings = new Map(read.encodings.map(column => [column.name, column]));
  const generation = new Map<string, { ast: GeneratedColumnExpression; text: string }>();
  if (document.columns.some(column => column.attributes.some(attribute => attribute.kind === 'generated'))) {
    try {
      const verified = await readVerifiedGeneratedColumns(context, { ...endpoint, table: name }, document, read.columnExtras);
      for (const column of verified) if (column.storage === 'STORED') {
        const definition = readGeneratedColumnDefinition(document, column.name);
        const ast = definition && readCrossEngineGenerated(definition.sql, false);
        if (definition && ast) generation.set(column.name, { ast, text: definition.sql });
      }
    } catch (reason) {
      context.checkCancelled();
      if (context.managed.broken || context.managed.signal?.aborted) throw reason;
    }
  }
  const verifiedDefaults = new Map<string, CrossEngineStructureDefault>();
  if (read.context.dialect === 'mariadb') {
    // SHOW CREATE 可能把补充平面字符显示成问号。只对有转码迹象的已知文字量读取 DEFAULT 的实际字节，空表也要核对。
    const suspect = document.columns.filter(column => encodings.get(column.name)?.charset === 'utf8mb4' &&
      column.default.kind === 'literal' && column.default.valueType === 'text' && /[?\uFFFD]/u.test(column.default.value) &&
      readMysqlStructureDefault(column.default, column.type.raw)?.kind === 'text');
    const alias = name.toLowerCase() === 'tabrelio_default_probe' ? 'tabrelio_default_probe_row' : 'tabrelio_default_probe';
    for (let index = 0; index < suspect.length; index += 32) {
      const group = suspect.slice(index, index + 32);
      const expressions = group.map((column, offset) => `HEX(DEFAULT(${identifier(name)}.${identifier(column.name)})) AS c${offset}`);
      const { rows } = await structureTaskQuery<Record<string, unknown>[]>(context, 'SELECT ' + expressions.join(', ') +
        ' FROM (SELECT 1 AS probe) ' + alias + ' LEFT JOIN ' + table + ' ON 0');
      group.forEach((column, offset) => {
        const hex = rows[0]?.['c' + offset];
        const value = typeof hex === 'string' && /^([0-9a-f]{2})*$/i.test(hex) ? readMysqlStructureDefault(
          { kind: 'literal', valueType: 'binary', value: hex, introducer: '0x', encoding: 'hex' }, column.type.raw, 'utf8mb4') : undefined;
        if (rows.length !== 1 || value?.kind !== 'text') throw Error('无法确认目标字段「' + column.name + '」的默认值原始字节');
        verifiedDefaults.set(column.name, value);
      });
    }
  }
  const columns: Column[] = [];
  const jsonAliases = new Set<string>();
  for (const [index, column] of document.columns.entries()) {
    const type = column.type.raw, token = tableDefinitionTokens(type, read.context)[0];
    const jsonAlias = read.context.dialect === 'mariadb' &&
      column.attributes.filter(attribute => attribute.kind === 'check').length === 1 &&
      editableColumnType(column, read.context, encodings.get(column.name))?.kind === 'json';
    if (jsonAlias) jsonAliases.add(column.name);
    const typeName = jsonAlias ? 'JSON' : token?.value.toUpperCase() ?? '';
    const nullable = nullability.get(column.name);
    if (nullable === undefined) throw Error('无法核对 MySQL／MariaDB 字段可空性');
    let projection: Column['projection'];
    try {
      const converted = mysqlPostgresCreateType({ name: column.name, type, typeName, binary: binaryType.test(type) });
      projection = { type: converted.display, ...(converted.range ? { note: `来源范围 ${converted.range[0]} 至 ${converted.range[1]}` } : { addType: converted.sql }) };
    } catch { /* 不可转换的来源列仍参与结构比较。 */ }
    const enumeration = typeName === 'ENUM' ? mysqlEnumCatalogue(column, read.context) : undefined;
    let enumLabels = enumeration?.labels;
    let enumDefault = column.default.kind === 'literal' && column.default.valueType === 'text' ? column.default.value : undefined;
    if (enumeration && !enumLabels) {
      if (!probeEnums) throw new MysqlEnumTemporaryProbeRequired();
      const recovered = await probeMysqlTransferEnum(context, endpoint.database, name, column.name,
        enumeration.count, column.default.kind === 'literal');
      enumLabels = recovered.labels;
      enumDefault = recovered.defaultMember?.label;
    }
    const verified = verifiedDefaults.get(column.name);
    const jsonDefault = typeName === 'JSON' ? (verified?.kind === 'text' ? verified.value : readMysqlJsonDefault(column.default, read.context)) : undefined;
    const hexText = typeName === 'LONGTEXT' && encodings.get(column.name)?.charset === 'utf8mb4' && column.default.kind === 'expression' ?
      readMysqlHexJsonDefault(column.default.sql) : undefined;
    const defaultValue: CrossEngineStructureDefault | undefined = jsonDefault !== undefined ?
      { kind: 'json', value: jsonDefault, binary: read.context.dialect === 'mysql' } : hexText !== undefined ? { kind: 'text', value: hexText } :
      enumDefault !== undefined && enumLabels?.includes(enumDefault) ?
      { kind: 'text', value: enumDefault } : verifiedDefaults.get(column.name) ?? readMysqlStructureDefault(column.default,
        typeName === 'JSON' ? 'JSON' : type, encodings.get(column.name)?.charset);
    columns.push({ name: column.name, type: typeName === 'JSON' ? 'JSON' : type, position: index + 1, nullable, comment: column.comment ?? '',
      generated: column.attributes.some(attribute => attribute.kind === 'generated'),
      generation: generation.get(column.name)?.ast,
      generationText: generation.get(column.name)?.text,
      identity: column.attributes.some(attribute => attribute.kind === 'auto-increment'), projection,
      defaultValue, enumLabels,
      charset: encodings.get(column.name)?.charset, collation: encodings.get(column.name)?.collation,
      checkText: mysqlCheckText(read.context.dialect, typeName === 'JSON' ? 'JSON' : type,
        encodings.get(column.name)?.charset, encodings.get(column.name)?.collation),
      plain: column.attributes.every(attribute => ['nullable', 'default', 'comment', 'charset', 'collation'].includes(attribute.kind) ||
        jsonAlias && attribute.kind === 'check') });
  }
  const indexes = readSchemaCompareIndexes(document).indexes;
  const outgoing = readSchemaCompareForeignKeys(read, document);
  const foreignKeys = outgoing.foreignKeys.flatMap((key): CrossEngineForeignFact[] => key.name && key.parentTarget && key.onDelete && key.onUpdate ?
    [{ name: key.name, database: key.parentTarget.database, parent: key.parentTarget.table, columns: key.childColumnNames,
      parentColumns: key.parentColumnNames, onDelete: key.onDelete, onUpdate: key.onUpdate, portable: !key.opaqueReasons.length }] : []);
  const foreignRanges = new Map(outgoing.foreignKeys.flatMap(key => key.name ? [[key.name, key.range.start] as const] : []));
  const { checks, canAddChecks } = await mysqlCrossEngineChecks(context, { ...endpoint, table: name }, document, read.serverVersion, jsonAliases);
  const [major, minor, patch] = read.serverVersion.replace(/^5\.5\.5-/, '').match(/^\d+\.\d+\.\d+/)?.[0].split('.').map(Number) ?? [];
  const descendingIndexes = read.context.dialect === 'mysql' ? major >= 8 : major > 10 || major === 10 && minor >= 8;
  const expressionDefaults = read.context.dialect === 'mysql' ? major === 8 && (minor === 4 || minor === 0 && patch >= 13) :
    major === 10 && minor === 11 || major === 11 && minor === 4;
  const keys = indexes.map((index): Key => {
    const ordinary = index.kind !== 'primary' && index.kind !== 'unique';
    const order = index.parts.map((part): CrossEngineStructureIndexOrder => {
      const desc = descendingIndexes && part.direction === 'desc';
      return { direction: desc ? 'desc' : 'asc', nullsFirst: !desc };
    });
    return { kind: ordinary ? 'index' : index.kind as 'primary' | 'unique', name: index.name, columns: index.parts.map(part => part.columnName ?? '表达式'),
      portable: ['primary', 'unique', 'ordinary'].includes(index.kind) && index.method === 'BTREE' && !index.opaqueReasons.length && index.parts.length > 0 &&
        index.parts.every(part => part.columnName && !part.prefixLength && (ordinary || part.direction !== 'desc') && !part.opaqueReasons.length),
      ...(ordinary ? { order } : {}), replaceable: index.attributes.every(attribute => attribute.kind === 'method') };
  });
  const metadata = await structureTaskQuery<{ comment: string; engine: string; partitioned: string }[]>(context,
    `SELECT t.TABLE_COMMENT AS comment,t.ENGINE AS engine, IF(EXISTS(SELECT 1 FROM information_schema.PARTITIONS p
      WHERE BINARY p.TABLE_SCHEMA=BINARY t.TABLE_SCHEMA AND BINARY p.TABLE_NAME=BINARY t.TABLE_NAME AND p.PARTITION_NAME IS NOT NULL), 'YES', 'NO') AS partitioned
      FROM information_schema.TABLES t WHERE BINARY t.TABLE_SCHEMA=BINARY ? AND BINARY t.TABLE_NAME=BINARY ? LIMIT 2`,
    undefined, [endpoint.database, name]);
  const meta = metadata.rows[0];
  if (metadata.rows.length !== 1 || typeof meta.comment !== 'string') throw Error('无法核对 MySQL／MariaDB 表备注');
  // 表选项中的自增计数会随数据写入改变。签名绑定字段和约束定义、实际库表及服务器身份。
  return { dialect: read.context.dialect, columns, keys, foreignKeys, comment: meta.comment, editable: meta.engine === 'InnoDB' && meta.partitioned === 'NO', descendingIndexes,
    checks, canAddChecks, checksComplete: canAddChecks, checkDialect: { ...document.context, oracleText: read.normalizedMode.split(',').includes('ORACLE') },
    keyNames: indexes.map(index => index.name),
    constraintNames: outgoing.complete ? outgoing.foreignKeys.flatMap(key => key.name ? [key.name] : []) : undefined,
    mysqlChildKeys: outgoing.complete ? outgoing.foreignKeys.map(key => key.childColumnNames) : undefined,
    constantAddition: true, emptyStringIsNull: read.normalizedMode.split(',').includes('EMPTY_STRING_IS_NULL'),
    storedGeneration: (read.context.dialect === 'mysql' ? major >= 8 || major === 5 && minor >= 7 : major > 10 || major === 10 && minor >= 2) &&
      !read.normalizedMode.split(',').some(mode => ['ORACLE', 'MSSQL', 'DB2', 'MAXDB', 'POSTGRESQL'].includes(mode)),
    stamp: [read.identity, read.normalizedMode, read.tableEncoding, read.encodings, document.items, [...verifiedDefaults], commentBudgets, meta, checks, canAddChecks, [...generation],
      columns.flatMap(column => column.enumLabels ? [[column.name, column.enumLabels, column.defaultValue]] : [])],
    noBackslashEscapes: read.context.mode.noBackslashEscapes,
    mysql: { mode: read.normalizedMode, database: endpoint.database, document, snapshot: read, commentBudgets, foreignRanges, expressionDefaults,
      provenTextDefaults: new Set(verifiedDefaults.keys()) } };
}

function targetStructureDefaultSql(target: Catalogue, value: CrossEngineStructureDefault, type: string, labels?: readonly string[]) {
  const pg = target.dialect === 'postgresql';
  if (value.kind === 'json') {
    if (pg) return type === 'json' || type === 'jsonb' ? postgresDdlLiteral(value.value) + '::pg_catalog.' + type : undefined;
    if (target.mysql?.expressionDefaults && /^(JSON|LONGTEXT)$/i.test(type)) return mysqlJsonDefaultSql(value.value);
    return;
  }
  if (value.kind === 'timestamp') {
    if (!pg && value.value === 'utc' && !target.mysql?.expressionDefaults) return;
    return timestampStructureDefaultSql(value, type, pg);
  }
  return structureDefaultSql(value, type, pg, target.noBackslashEscapes, target.emptyStringIsNull, labels,
    target.dialect === 'postgresql' ? undefined : target.dialect);
}

/** 原默认值无法随新类型保留时，将已校验的来源默认值和类型变更列为同一项。 */
function structureCapacityChange(target: Catalogue, existing: Column, source: Column, quoted: string,
  difference: CrossEngineStructureColumnDifference, canCopy: boolean,
  value: CrossEngineStructureDefault | undefined): Extract<CrossEngineStructureOperation, { kind: 'widen' | 'narrow' | 'convert' }> | undefined {
  const type = source.projection?.type;
  const sourceType = crossEngineCapacityType(source.type);
  if (!type || !source.projection?.addType || !sourceType || (source.projection.note && sourceType.kind !== 'timestamp')) return;
  const plan = crossEngineCapacityPlan(existing.type, type);
  if (!plan) return;
  // PostgreSQL 的序列默认值等表达式不能用常量规则核对，也不能随转换自动移除。
  if (plan.kind === 'convert' && existing.defaultValue?.kind === 'manual') return;
  const pg = target.dialect === 'postgresql';
  let replacementDefault: { value?: CrossEngineStructureDefault; literal?: string } | undefined;
  if ((plan.kind !== 'widen' || existing.defaultValue?.kind === 'timestamp') && existing.defaultValue &&
      !targetStructureDefaultSql(target, existing.defaultValue, type)) {
    const literal = value && targetStructureDefaultSql(target, value, type);
    if (value && !literal) {
      difference.note = '目标默认值无法无损保留，来源默认值也无法自动同步';
      return;
    }
    replacementDefault = { value, literal: pg ? literal : undefined };
  }
  if (existing.defaultValue?.kind === 'manual' && !replacementDefault) return;
  let clause: string;
  if (pg) {
    clause = 'ALTER COLUMN ' + quoted + ' TYPE ' + source.projection.addType + (existing.collation ? ' COLLATE ' + existing.collation : '');
  } else {
    const document = target.mysql?.document;
    const column = document?.columnsByName.get(existing.name);
    const mysqlType = crossEngineMysqlCapacityType(type);
    if (!canCopy || !document || !column?.access.type.editable || !mysqlType) return;
    const encoding = existing.charset && existing.collation ? { charset: existing.charset, collation: existing.collation } : undefined;
    if (mysqlType.kind === 'string' && !encoding) return;
    clause = mysqlStructureModifiedColumn(document, column, { type: mysqlType, currentNullable: existing.nullable,
      defaultChange: replacementDefault, retainedDefault: existing.defaultValue }, encoding);
  }
  const field = { id: plan.kind + ':' + source.position, name: source.name, target: existing.name, type, clause };
  return { ...field, kind: plan.kind, ...(replacementDefault ? { replacementDefault } : {}) };
}

/** 备注沿用异名配对，字段类型差异不影响单独更新备注。 */
function structureComment(target: Catalogue, value: string, tableName: string, canRestate: boolean,
  field?: { source: Column; target: Column; quoted: string }): CrossEngineStructureOperation | undefined {
  if (!postgresDdlText.safeParse(value).success) return;
  const item = field ? { kind: 'column-comment' as const, id: 'column-comment:' + field.source.position,
    name: field.source.name, target: field.target.name, value } :
    { kind: 'table-comment' as const, id: 'table-comment:0', name: '', target: '', value };
  if (target.dialect === 'postgresql') {
    const object = field ? 'COLUMN ' + tableName + '.' + field.quoted : 'TABLE ' + tableName;
    return { ...item, comment: 'COMMENT ON ' + object + ' IS ' + (value ? postgresDdlLiteral(value) : 'NULL') };
  }
  if (!target.mysql || !canRestate) return;
  const { document, commentBudgets } = target.mysql;
  if (!field) {
    const tail = readTableCommentTail(document.tail.raw, document.context);
    if (!tail.reasons.length && tail.comment === target.comment && canSyncMysqlTableComment(value, commentBudgets?.table))
      return { ...item, clause: 'COMMENT = ' + stringLiteral(value, target.noBackslashEscapes) };
    return;
  }
  const column = document.columnsByName.get(field.target.name);
  const enumType = mysqlEnumRestate(field.target, target.emptyStringIsNull);
  if (column?.access.comment.editable && (!/^enum\b/i.test(field.target.type) || enumType) &&
      columnRestateAccess(column, target.dialect).editable &&
      canSyncMysqlColumnComment(value, commentBudgets?.column)) {
    const { charset, collation } = field.target;
    const encoding = charset && collation ? { charset, collation } : undefined;
    return { ...item, ...(target.dialect === 'mariadb' && field.target.type === 'JSON' ? { copyTable: true as const } : {}),
      clause: mysqlStructureModifiedColumn(document, column,
      { comment: value, retainedDefault: field.target.defaultValue, type: enumType }, encoding) };
  }
}

/** 同一列的默认值、可空性、备注和类型变化组合为一次原生重述。 */
function structureCombinations(document: TableColumnDefinitionDocument, existing: Column, fields: CrossEngineStructureOperation[],
  enumType: ColumnTypePatch | undefined) {
  const column = document.columnsByName.get(existing.name);
  if (fields.length < 2 || !column) return [];
  const { charset, collation } = existing;
  const encoding = charset && collation ? { charset, collation } : undefined;
  const subsets = fields.reduce<CrossEngineStructureOperation[][]>((sets, field) => [...sets, ...sets.map(set => [...set, field])], [[]]);
  return subsets.filter(set => set.length > 1 && set.every(field => crossEngineStructureDependencies(field)
    .every(required => set.some(change => change.id === required)))).map(set => {
    const resizing = set.find(isCrossEngineStructureTypeChange);
    const clause = mysqlStructureModifiedColumn(document, column, {
      nullable: set.find(change => change.kind === 'nullability')?.nullable,
      currentNullable: existing.nullable,
      defaultChange: resizing?.replacementDefault ?? set.find(change => change.kind === 'default'),
      retainedDefault: existing.defaultValue,
      type: resizing?.kind === 'enum-members' ? { kind: 'enumeration', type: 'ENUM', values: resizing.members.labels } :
        resizing ? crossEngineMysqlCapacityType(resizing.type) : enumType,
      comment: set.find(change => change.kind === 'column-comment')?.value,
    }, encoding);
    return [crossEngineStructureCombinationKey(set), clause] as const;
  });
}

/** 保留目标键名和所需字段依赖。旧键只能按已核实的目标目录重建。 */
function structureKeyChanges(target: Catalogue, table: CrossEngineStructureTableComparison, tableName: string,
  fields: CrossEngineStructureOperation[]): CrossEngineStructureOperation[] {
  const pg = target.dialect === 'postgresql';
  const targetName = pg ? (name: string) => name : (name: string) => name.toLowerCase();
  const sourceName = pg ? (name: string) => name.toLowerCase() : (name: string) => name;
  const quote = pg ? postgresIdentifier : identifier;
  const localNames = new Set(target.keyNames?.map(targetName));
  const schemaNames = new Set(target.namespace?.map(targetName));
  const paired = new Map(table.columns.flatMap(diff => diff.source ? [[sourceName(diff.source.name), diff] as const] : []));
  const changedColumns = new Map(fields.filter(field => field.kind === 'add' || isCrossEngineStructureTypeChange(field)).map(field => [field.target, field]));
  const keySignature = (kind: Key['kind'], columns: string[], order?: CrossEngineStructureIndexOrder[]) =>
    JSON.stringify([kind, columns.map(targetName), order]);
  const keys = new Set(target.keys.filter(key => key.portable).map(key => keySignature(key.kind, key.columns, key.order)));
  const targetIndexes = new Map(target.keys.map(key => [targetName(key.name), key]));
  const chosen: CrossEngineStructureOperation[] = [];
  table.keys.forEach((diff, index) => {
    const { kind, expectedColumns: columns, expectedOrder: order, source } = diff;
    if (kind === 'index' && diff.status === 'target-only' && diff.target) {
      const { name } = diff.target;
      const existing = targetIndexes.get(targetName(name));
      if (!existing?.replaceable || existing.constraint) { diff.syncUnavailable = 'definition'; return; }
      if (!pg && !target.mysqlIndexDrops?.names.has(name)) { diff.syncUnavailable = 'dependencies'; return; }
      const common = { id: 'drop-index:' + (index + 1), kind: 'drop-index' as const, name, target: name, columns: existing.columns };
      chosen.push(pg ? { ...common, dropIndex: 'DROP INDEX ' + quote(postgresRelationName(table.target).schema) + '.' + quote(name) + ' RESTRICT' } :
        { ...common, clause: 'DROP INDEX ' + quote(name) });
      return;
    }
    const replacing = diff.status === 'different' && diff.target ? targetIndexes.get(targetName(diff.target.name)) : undefined;
    if (!source || !columns || diff.status !== 'source-only' && !replacing) return;
    const signature = keySignature(kind, columns, order);
    if (!replacing && keys.has(signature)) return;
    if (replacing && (!replacing.replaceable || pg && kind === 'primary' && !replacing.constraint)) { diff.syncUnavailable = 'definition'; return; }
    if (replacing && !pg && kind !== 'index' && !target.mysqlKeyRebuilds?.has(replacing.name)) { diff.syncUnavailable = 'dependencies'; return; }
    if (!pg && !target.descendingIndexes && order?.some(part => part.direction === 'desc')) { diff.syncUnavailable = 'descending'; return; }
    if (columns.length > (target.dialect === 'mysql' ? 16 : 32)) { diff.syncUnavailable = 'limit'; return; }
    const prerequisites = new Set<string>();
    const checkNotNull: string[] = [];
    for (const [columnIndex, name] of columns.entries()) {
      const field = paired.get(sourceName(source.columns[columnIndex])), pending = changedColumns.get(name);
      if (!field?.expectedType || !field.target && (pending?.kind !== 'add' || pending.generation) ||
          !pg && (kind === 'primary' && field.target?.generated || /^(?:[A-Z]*TEXT|[A-Z]*BLOB|JSON)\b/i.test(field.target?.type ?? field.expectedType))) {
        diff.syncUnavailable = 'fields'; return;
      }
      if (!field.target) prerequisites.add(pending!.id);
      else if (field.changes.includes('type') && !crossEngineCapacityIncrease(field.expectedType, field.target.type)) {
        if (!isCrossEngineStructureTypeChange(pending)) { diff.syncUnavailable = 'fields'; return; }
        prerequisites.add(pending.id);
      }
      if (kind === 'primary' && field.target?.nullable) checkNotNull.push(name);
    }
    if (prerequisites.size >= crossEngineStructureChangeLimit) { diff.syncUnavailable = 'limit'; return; }
    // InnoDB 可能自动删除被覆盖的外键支持索引，无法证明保留时不生成该键的 ALTER。
    if (!pg && (!target.mysqlChildKeys || target.mysqlChildKeys.some(child => child.every((name, position) => columns[position] === name) ||
      replacing && child.every((name, position) => replacing.columns[position] === name)))) { diff.syncUnavailable = 'foreign-key'; return; }
    const options = pg ? postgresCrossEngineKeyNames(postgresRelationName(table.target).name, { kind, name: source.name }) :
      kind === 'primary' ? ['PRIMARY'] : mysqlBackupTableName.safeParse(source.name).success ? [source.name] : [];
    const name = replacing ? replacing.name : options.find(option => !localNames.has(targetName(option)) && !schemaNames.has(targetName(option)));
    if (!name) { diff.syncUnavailable = 'name'; return; }
    const specs = columns.map((column, position) => {
      const part = order?.[position];
      return quote(column) + (part ? ' ' + part.direction.toUpperCase() + (pg ? part.nullsFirst ? ' NULLS FIRST' : ' NULLS LAST' : '') : '');
    }).join(', ');
    const common = { kind: 'key' as const, key: kind, id: 'key:' + (index + 1), name: source.name, target: name, columns,
      requires: [...prerequisites], checkNotNull, ...(order ? { order } : {}), ...(replacing ? { replace: true } : {}) };
    if (pg && (kind === 'index' || replacing && !replacing.constraint)) {
      const schema = postgresIdentifier(postgresRelationName(table.target).schema);
      chosen.push({ ...common, createIndex: (kind === 'unique' ? 'CREATE UNIQUE INDEX ' : 'CREATE INDEX ') + quote(name) +
        ' ON ' + tableName + ' USING btree (' + specs + ')',
        ...(replacing ? { dropIndex: 'DROP INDEX ' + schema + '.' + quote(name) + ' RESTRICT' } : {}) });
    } else {
      const clause = pg ? 'ADD CONSTRAINT ' + quote(name) + (kind === 'primary' ? ' PRIMARY KEY' : ' UNIQUE') :
        kind === 'primary' ? 'ADD PRIMARY KEY' : (kind === 'unique' ? 'ADD UNIQUE INDEX ' : 'ADD INDEX ') + quote(name);
      const drop = !replacing ? '' : pg ? 'DROP CONSTRAINT ' + quote(name) + ' RESTRICT,\n  ' :
        kind === 'primary' ? 'DROP PRIMARY KEY,\n  ' : 'DROP INDEX ' + quote(name) + ',\n  ';
      chosen.push({ ...common, clause: drop + clause + ' (' + specs + ')' });
    }
    localNames.add(targetName(name));
    keys.add(signature);
  });
  return chosen;
}

/** 同一列的默认值、可空性、扩容及备注按来源配对生成独立候选。 */
function structurePlan(scope: Scope, child: ComparedPair, owner: Owner, related: readonly CrossEngineForeignPair[]): CrossEngineStructurePlan | undefined {
  const { pair, source, target, table } = child;
  if (child.mysqlCreation) {
    const { blueprint, target: environment, notes } = child.mysqlCreation;
    const foreign = planCrossEngineForeignKeys(scope, child, related, []);
    table.foreignKeys = foreign.diffs;
    blueprint.foreign = foreign.selected.map(({ definition }) => ({ name: mysqlCreationObjectName(pair.target, 'fk', definition.name),
      parent: definition.parent, columns: definition.columns, remote: definition.parentColumns,
      onDelete: definition.onDelete, onUpdate: definition.onUpdate }));
    const names = new Map([pair.target, ...foreign.references.map(parent => parent.pair.target)].map(name => [name, name]));
    const sql = mysqlTransferCreationSql(blueprint, scope.target.database, environment.facts, names);
    const tableSql = qualified(scope.target.database, pair.target);
    const plan = { confirmation: scope.target.database + '.' + pair.target, tableSql, mysql: true,
      fields: [{ id: 'create:0', kind: 'create' as const, name: pair.target, target: pair.target, statements: [sql.create], foreign: sql.foreign,
        parents: [...new Set(blueprint.foreign.map(key => key.parent))] }],
      ...(foreign.references.length ? { references: foreign.references.map(parent => parent.pair) } : {}) };
    const stamp = createHmac('sha256', planKey).update(JSON.stringify([owner, scope.source, scope.target, pair, source.stamp, target.stamp,
      plan, notes, foreign.references.map(parent => [parent.source.stamp, parent.target.stamp])])).digest('hex');
    return { ...plan, stamp };
  }
  if (child.creation) {
    const { parents, sql, statements, foreign, notes } = child.creation;
    const { schema, name } = postgresRelationName(pair.target);
    const references = related.filter(parent => parent !== child && parents.includes(parent.pair.target)).sort((a, b) => a.pair.target.localeCompare(b.pair.target));
    const plan = { confirmation: scope.target.database + '.' + schema + '.' + name, tableSql: sql, mysql: false,
      fields: [{ id: 'create:0', kind: 'create' as const, name, target: name,
        statements: [...mysqlPostgresCreationTypes([child.creation]), ...statements], foreign, parents }],
      ...(references.length ? { references: references.map(parent => parent.pair) } : {}) };
    const stamp = createHmac('sha256', planKey).update(JSON.stringify([owner, scope.source, scope.target, pair, source.stamp, target.stamp,
      plan, notes, references.map(parent => [parent.source.stamp, parent.target.stamp])])).digest('hex');
    return { ...plan, stamp };
  }
  const checkName = (name: string) => target.dialect === 'postgresql' ? name : mysqlCreationObjectName(pair.target, 'check', name);
  if (!target.editable) {
    table.foreignKeys = planCrossEngineForeignKeys(scope, child, related, []).diffs;
    table.checks = planCrossEngineChecks(source, target, checkName, table.columns, [], {}).diffs;
    return;
  }
  const pg = target.dialect === 'postgresql';
  const pgName = pg ? postgresRelationName(pair.target) : undefined;
  const tableName = pgName ? postgresIdentifier(pgName.schema) + '.' + postgresIdentifier(pgName.name) : qualified(scope.target.database, pair.target);
  const confirmation = scope.target.database + '.' + (pgName ? pgName.schema + '.' + pgName.name : pair.target);
  const byName = new Map(source.columns.map(column => [column.name, column]));
  const columnPairs = new Map(table.columns.flatMap(diff => diff.source ? [[diff.source.name, diff] as const] : []));
  const targetColumns = new Map(target.columns.map(column => [column.name, column]));
  const targetName = (name: string) => pg ? name : name.toLowerCase();
  const occupiedNames = new Set(target.columns.map(column => targetName(column.name)));
  const plannedNames = new Set(table.columns.flatMap(column => column.expectedName ? [targetName(column.expectedName)] : []));
  const primary = new Set(target.keys.filter(key => key.kind === 'primary').flatMap(key => key.columns));
  const canRebuild = !target.columns.some(column => column.generated);
  const canRestate = !!target.mysql && !tableColumnDefaultRisks(target.mysql.document).length;
  const fields: CrossEngineStructureOperation[] = [];
  if (target.mysqlNativeColumnTableId && target.mysqlColumnOrder) fields.push(target.mysqlColumnOrder);
  const my = target.mysql;
  const combinations: (readonly [string, string])[] = [];
  if (source.comment !== target.comment) {
    const remark = structureComment(target, source.comment, tableName, canRestate);
    if (remark) fields.push(remark);
  }
  for (const diff of table.columns) {
    if (!diff.source && diff.target && (pg ? target.postgresDropColumns : target.mysqlDropColumns)?.has(diff.target.name)) {
      const { name, position } = diff.target;
      fields.push({ id: 'drop-column:' + position, kind: 'drop-column', name, target: name,
        clause: 'DROP COLUMN ' + (pg ? postgresIdentifier(name) + ' RESTRICT' : identifier(name)) });
    }
    if (!diff.source || !diff.expectedName) continue;
    const sourceColumn = byName.get(diff.source.name);
    if (!sourceColumn) continue;
    const value = pairedStructureDefault(sourceColumn, diff.expectedType, target);
    if (diff.target) {
      const existing = targetColumns.get(diff.target.name);
      if (!existing) continue;
      if (diff.changes.includes('name')) {
        const name = sourceColumn.name;
        const blocked = occupiedNames.has(targetName(name)) || plannedNames.has(targetName(name)) ? '来源字段名已被目标字段或其它配对使用' :
          pg && !target.postgresColumnRename ? '目标表有自定义触发器，改名前需核对触发器函数中的字段引用' :
          !pg && (existing.generated || !target.mysqlNativeColumnTableId) ? '当前目标字段或表身份尚未通过原位改名核验' :
          !(pg ? postgresStagedColumnName : mysqlBackupTableName).safeParse(name).success ? '来源字段名不适用于目标数据库' : undefined;
        if (blocked) diff.note = diff.note ? diff.note + '。' + blocked : blocked;
        else fields.push({ kind: 'rename-column', id: 'rename-column:' + sourceColumn.position, name, target: name,
          from: existing.name, renameSql: pg ? postgresRenameColumnSql(tableName, existing.name, name) :
            'RENAME COLUMN ' + identifier(existing.name) + ' TO ' + identifier(name) });
      }
      const projection = pairedColumnProjection(sourceColumn, existing, target);
      const quoted = pg ? postgresIdentifier(existing.name) : identifier(existing.name);
      const enumType = my && mysqlEnumRestate(existing, target.emptyStringIsNull);
      const selected: CrossEngineStructureOperation[] = [];
      if (diff.changes.includes('generated')) {
        const change = structureGenerationChange(sourceColumn, existing, target, columnPairs, diff);
        if (change) fields.push(change);
      }
      if (diff.changes.includes('comment')) {
        const remark = structureComment(target, sourceColumn.comment, tableName, canRestate,
          { source: sourceColumn, target: existing, quoted });
        if (remark) selected.push(remark);
      }
      if (sourceColumn.plain && projection && existing.plain) {
        const typeChanged = diff.changes.includes('type');
        const canCopy = canRebuild && canRestate;
        const resizing = typeChanged ? structureEnumMembers(target, existing, sourceColumn, quoted, projection.type, canCopy) ??
          structureCapacityChange(target, existing, sourceColumn, quoted, diff, canCopy, value) : undefined;
        if (resizing?.kind === 'enum-members' && diff.note === '目标枚举成员或顺序需核对') diff.note = undefined;
        if (resizing) selected.push(resizing);
        if (!typeChanged || resizing && resizing.kind !== 'enum-members') {
          const jsonDefault = value?.kind === 'json' || existing.defaultValue?.kind === 'json';
          if (diff.changes.includes('default') && !resizing?.replacementDefault && (!jsonDefault || pg || canRestate)) {
            const timestamp = value?.kind === 'timestamp' ? value : undefined;
            const literal = value && targetStructureDefaultSql(target, value, projection.type, existing.enumLabels);
            if (!value || literal) {
              // 时间表达式须与目标列精度一致，常量则须落在目标当前取值范围内。
              const currentType = pg || timestamp ? existing.type : portableTypeKey(existing.type, target.dialect);
              const requiresResize = resizing && value && !targetStructureDefaultSql(target, value, currentType);
              // MySQL 大对象的 ALTER COLUMN DROP DEFAULT 会取消省略插入能力，SET DEFAULT NULL 又被引擎拒绝。
              // 对可空列用完整原生定义恢复 DEFAULT NULL，继续区分 SQL NULL 和文档 null。
              const restoreNullableDefault = target.dialect === 'mysql' && !value && existing.nullable && /^(JSON|LONGTEXT)$/i.test(existing.type);
              const action = literal ? ' SET DEFAULT ' + literal :
                !pg && existing.nullable && !/^(JSON|LONGTEXT)$/i.test(existing.type) ? ' SET DEFAULT NULL' : ' DROP DEFAULT';
              const change = { kind: 'default' as const, id: 'default:' + sourceColumn.position, name: sourceColumn.name,
                target: existing.name, value, clause: 'ALTER COLUMN ' + quoted + action,
                ...(requiresResize ? { requires: [resizing.id] } : {}) };
              if (pg || !timestamp && !restoreNullableDefault) selected.push(change);
              else {
                const column = my?.document.columnsByName.get(existing.name);
                const { charset, collation } = existing;
                const encoding = charset && collation ? { charset, collation } : undefined;
                if (my && canRestate && column?.access.default.editable)
                  selected.push({ ...change, clause: mysqlStructureModifiedColumn(my.document, column,
                    { defaultChange: change, currentNullable: existing.nullable,
                      type: requiresResize ? crossEngineMysqlCapacityType(resizing.type) : undefined }, encoding) });
              }
            }
          }
          const nullable = sourceColumn.nullable;
          if (diff.changes.includes('nullable') && !(nullable && primary.has(existing.name))) {
            const change = { kind: 'nullability' as const, id: 'nullability:' + sourceColumn.position, name: sourceColumn.name,
              target: existing.name, nullable };
            if (pg) selected.push({ ...change, clause: 'ALTER COLUMN ' + quoted + (nullable ? ' DROP NOT NULL' : ' SET NOT NULL') });
            else {
              const column = my?.document.columnsByName.get(existing.name);
              if (canRebuild && my && column?.access.nullable.editable && (!/^enum\b/i.test(existing.type) || enumType)) {
                const { charset, collation } = existing;
                const encoding = charset && collation ? { charset, collation } : undefined;
                selected.push({ ...change, ...(target.dialect === 'mariadb' && existing.type === 'JSON' ? { copyTable: true as const } : {}),
                  clause: mysqlStructureModifiedColumn(my.document, column,
                  { nullable, retainedDefault: existing.defaultValue, type: enumType }, encoding) });
              }
            }
          }
        }
      }
      fields.push(...selected);
      if (my) combinations.push(...structureCombinations(my.document, existing, selected, enumType));
      continue;
    }
    const projection = pairedColumnProjection(sourceColumn, undefined, target);
    if (!sourceColumn.plain || !projection || value?.kind === 'timestamp') continue;
    const addType = projection.addType;
    if (!addType || diff.changes.length !== 1 || diff.changes[0] !== 'source-only') continue;
    const defaultSql = value && target.constantAddition &&
      targetStructureDefaultSql(target, value, addType, sourceColumn.enumLabels);
    const copyTable = target.dialect === 'mysql' && value?.kind === 'json';
    if ((value ? !defaultSql : !sourceColumn.nullable) || copyTable && (!canRebuild || !canRestate)) continue;
    const name = diff.expectedName, remark = sourceColumn.comment;
    if (!(pg ? postgresNewIdentifier : mysqlBackupTableName).safeParse(name).success || !postgresDdlText.safeParse(remark).success ||
        !pg && [...remark].length > 1024) continue;
    const quoted = pg ? postgresIdentifier(name) : identifier(name);
    const encoding = pg ? '' : sourceColumn.enumLabels ? ' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin' :
      /^(VARCHAR\(|LONGTEXT$)/i.test(addType) ? ' CHARACTER SET utf8mb4' : '';
    const comment = remark && pg ? 'COMMENT ON COLUMN ' + tableName + '.' + quoted + ' IS ' + postgresDdlLiteral(remark) : undefined;
    const inline = remark && !pg ? ' COMMENT ' + stringLiteral(remark, target.noBackslashEscapes) : '';
    const nullable = sourceColumn.nullable ? ' NULL' : ' NOT NULL';
    const defaultClause = defaultSql ? ' DEFAULT ' + defaultSql : '';
    const enumSql = target.enumAdditions?.get(sourceColumn.name)?.sql;
    fields.push({ kind: 'add', id: 'add:' + sourceColumn.position, name: sourceColumn.name, target: name, type: addType,
      ...(enumSql?.length ? { enumSql } : {}),
      ...(copyTable ? { copyTable: true as const } : {}),
      ...(encoding ? { charset: 'utf8mb4' } : {}),
      clause: 'ADD COLUMN ' + quoted + ' ' + addType + encoding + nullable + defaultClause + inline, comment });
  }
  for (const diff of table.columns) {
    if (!diff.source?.generated || diff.target || !diff.expectedName || !diff.changes.includes('source-only')) continue;
    const sourceColumn = byName.get(diff.source.name), name = diff.expectedName, remark = diff.source.comment;
    const type = sourceColumn?.projection?.addType;
    const resultType = type && crossEngineGeneratedNumber(type);
    if (!target.storedGeneration || !sourceColumn?.generation || !diff.source.nullable || !type || !resultType ||
        !(pg ? postgresNewIdentifier : mysqlBackupTableName).safeParse(name).success || !postgresDdlText.safeParse(remark).success ||
        !pg && (!canRestate || [...remark].length > 1024)) {
      diff.note = '此生成列的存储方式、类型或表达式需手工核对';
      continue;
    }
    const projection = crossEngineGeneration(sourceColumn.generation, target, columnPairs, fields);
    if (!projection || projection.scale > (resultType.kind === 'decimal' ? resultType.scale : 0)) {
      diff.note = '生成表达式或引用字段的数值类型需手工核对';
      continue;
    }
    const { requires, expression, key, references } = projection;
    const quoted = pg ? postgresIdentifier(name) : identifier(name);
    const comment = remark && pg ? 'COMMENT ON COLUMN ' + tableName + '.' + quoted + ' IS ' + postgresDdlLiteral(remark) : undefined;
    const inline = remark && !pg ? ' COMMENT ' + stringLiteral(remark, target.noBackslashEscapes) : '';
    fields.push({ kind: 'add', id: 'add:' + sourceColumn.position, name: sourceColumn.name, target: name, type,
      generation: { expression, key, references }, requires, comment,
      ...(!pg ? { copyTable: true as const } : {}),
      clause: `ADD COLUMN ${quoted} ${type} GENERATED ALWAYS AS (${expression}) STORED${inline}` });
  }
  fields.push(...structureKeyChanges(target, table, tableName, fields));
  const foreign = planCrossEngineForeignKeys(scope, child, related, fields);
  table.foreignKeys = foreign.diffs;
  fields.push(...foreign.selected, ...foreign.drops);
  const checks = planCrossEngineChecks(source, target, checkName, table.columns, fields,
    { canRebuild: pg || canRebuild && canRestate, tableSql: tableName });
  table.checks = checks.diffs;
  fields.push(...checks.operations, ...checks.drops);
  if (!fields.length) return;
  const plan = { confirmation, tableSql: (pg ? 'ONLY ' : '') + tableName, mysql: !pg, fields,
    ...(!pg && fields.some(field => field.kind === 'rename-column') ? {
      mysqlRenameAlgorithm: target.dialect === 'mysql' ? 'INPLACE' as const : 'NOCOPY' as const,
    } : {}),
    ...(combinations.length ? { combined: Object.fromEntries(combinations) } : {}),
    ...(foreign.references.length ? { references: foreign.references.map(parent => parent.pair) } : {}) };
  const stamp = createHmac('sha256', planKey)
    .update(JSON.stringify([owner, scope.source, scope.target, pair, source.stamp, target.stamp, plan,
      target.mysqlIndexDrops?.digest, target.mysqlNativeColumnTableId, foreign.references.map(parent => [parent.source.stamp, parent.target.stamp])])).digest('hex');
  return { ...plan, stamp };
}

/** 沿用数据核对的独占只读事务和对象锁。行数据不参与结构核对。 */
export async function compareCrossEngineStructure(context: TransferContext, input: CrossEngineStructureCompareInput,
  profile: PostgresConnectionProfile, owner: Owner): Promise<CrossEngineStructureComparison> {
  return readCrossEngineStructure(context, input, profile, pairs => {
    let bytes = 0;
    const tables = pairs.map(compared => {
      const { table } = compared;
      table.plan = structurePlan(input, compared, owner, pairs);
      bytes += Buffer.byteLength(JSON.stringify(table));
      if (bytes > resultBytes) throw Error('跨库结构比较超过结果上限，请分批比较');
      return table;
    });
    return { tables };
  });
}

async function readCrossEngineStructure<T>(context: TransferContext, input: CrossEngineStructureCompareInput,
  profile: PostgresConnectionProfile, complete: (pairs: ComparedPair[], probeEnums: boolean) => T | Promise<T>): Promise<T> {
  const reverse = 'direction' in input, pg = reverse ? input.target : input.source;
  await beginMysqlTransferSource(context);
  const commentBudgets = reverse ? undefined : await readCrossEngineCommentBudgets(context);
  const result = await withPostgresMysqlSource(context, pg, profile, async connection => {
    // 目录反编译时保留非内置运算符及类型的限定名。
    await connection.query('SET LOCAL search_path = pg_catalog', undefined, noRows);
    const result = await withMysqlTransferEnumCatalogue(context, async probe =>
      complete(await readStructurePairs(context, connection, input, input.tables, reverse, commentBudgets, undefined, probe), probe));
    context.checkCancelled();
    return result;
  });
  await structureTaskQuery(context, 'COMMIT');
  return result;
}

/** 按清单顺序生成所选表的脚本。只有两端目录及外键父表仍匹配原预览时才返回 SQL。 */
export async function exportCrossEngineStructureScript(context: TransferContext, input: CrossEngineStructureExportInput,
  profile: PostgresConnectionProfile, owner: Owner): Promise<string> {
  const { compare } = input;
  const selections = [...input.selections].sort((a, b) => a.tableIndex - b.tableIndex);
  const creating = new Set(selections.flatMap(({ tableIndex }) => {
    const pair = compare.tables[tableIndex];
    return 'create' in pair && pair.create ? [pair.target] : [];
  }));
  return readCrossEngineStructure(context, compare, profile, async (pairs, probeEnums) => {
    const statements: string[] = [];
    const createStatements: string[] = [], foreignStatements: string[] = [], renameStatements: string[] = [];
    const rebuildIndexNotes: string[] = [];
    const pgCreations: MysqlPostgresCreation[] = [];
    const enumAdditions: TransferEnumPlan<PostgresEnumDefinition>[] = [];
    let strict = false, narrows = false, converts = false, changesEnums = false, reorders = false, drops = false, dropsIndexes = false, dropsConstraints = false;
    let swapsForeignKeys = false, rewiresForeignKeys = false, replacesGeneration = false, bytes = 0;
    for (const selection of selections) {
      context.checkCancelled();
      const compared = pairs[selection.tableIndex], plan = structurePlan(compare, compared, owner, pairs);
      if (!plan || selection.stamp !== plan.stamp) throw Error('两端表结构已变化，请重新比较后另存');
      const sql = crossEngineStructureStatements(plan, selection.selected, { deferColumnRenames: true });
      assertMissingParents(plan, selection.selected, creating);
      const selected = new Set(selection.selected);
      const changes = plan.fields.filter(operation => selected.has(operation.id));
      const rebuilt = crossEngineRebuiltIndexes(changes);
      if (rebuilt.length) rebuildIndexNotes.push('PostgreSQL 将在同一事务内重建 ' + plan.tableSql + ' 的索引 ' + rebuilt.map(postgresIdentifier).join('、'));
      const renames = crossEngineStructureRenameStatements(plan, selection.selected);
      renameStatements.push(...renames);
      bytes += Buffer.byteLength([...sql, ...renames].join('\n'));
      if (bytes > resultBytes) throw Error('结构同步 SQL 超过结果上限，请分批另存');
      const creation = plan.fields[0];
      if (creation.kind === 'create') {
        if (compared.creation) pgCreations.push(compared.creation);
        createStatements.push(...(compared.creation?.statements ?? creation.statements));
        foreignStatements.push(...creation.foreign);
      } else {
        enumAdditions.push(...selectedEnumAdditions(compared.target, changes));
        const prerequisites = new Set(changes.flatMap(crossEngineStructureEnumSql));
        statements.push(...sql.filter(statement => !prerequisites.has(statement)));
      }
      narrows ||= changes.some(change => change.kind === 'narrow');
      converts ||= changes.some(change => change.kind === 'convert');
      changesEnums ||= changes.some(change => change.kind === 'enum-members');
      replacesGeneration ||= changes.some(change => change.kind === 'generation');
      reorders ||= changes.some(change => change.kind === 'reorder-columns');
      drops ||= changes.some(change => change.kind === 'drop-column');
      dropsIndexes ||= changes.some(change => change.kind === 'drop-index');
      dropsConstraints ||= changes.some(change => change.kind === 'drop-constraint');
      swapsForeignKeys ||= changes.some(isCrossEngineMysqlForeignReplacement);
      rewiresForeignKeys ||= changes.some(change => change.kind === 'foreign' && change.rewireFrom);
      if (plan.mysql) {
        await verifyMysqlDefaultEncoding(context, compared.target, changes, probeEnums);
      strict ||= changes.some(change => ['create', 'widen', 'key', 'foreign', 'check', 'nullability', 'column-comment', 'table-comment'].includes(change.kind) ||
          change.kind === 'default' && change.value?.kind === 'timestamp' || change.copyTable);
      }
    }
    const { database } = compare.target;
    const enumSql = structureEnumSql(pgCreations, enumAdditions);
    if (selections.some(selection => crossEngineStructureReviewOnly(selection.selected))) {
      // 审阅稿保留变更顺序，逐行注释以免跳过应用内的持锁复核。
      const ordered = 'direction' in compare ? [...enumSql, ...createStatements, ...statements, ...foreignStatements, ...renameStatements] :
        [...createStatements, ...foreignStatements, ...statements, ...renameStatements];
      const comment = (value: string) => value.split(/\r\n|[\r\n\u0085\u2028\u2029]/u).map(line => '-- ' + line).join('\n');
      return ['-- Tabrelio 跨库结构同步 SQL 审阅稿', comment('目标数据库 ' + database),
        ...(narrows ? ['-- 缩容须在应用内锁定目标表并实时核对原值。'] : []),
        ...(converts ? ['-- 数值类型转换须在应用内锁定目标表并实时核对原值。'] : []),
        ...(changesEnums ? ['-- 同步枚举成员须在应用内持锁核对存量标签、目标列和依赖。'] : []),
        ...(replacesGeneration ? ['-- 替换生成列表达式会重算目标存量记录，须在应用内持锁执行并回读。'] : []),
        ...rebuildIndexNotes.map(comment),
        ...(reorders ? ['-- 调整字段顺序须在应用内锁定目标表并重新核对字段定义和依赖。'] : []),
        ...(drops ? ['-- 删除字段须在应用内锁定目标表并重新核对字段依赖。'] : []),
        ...(dropsIndexes ? ['-- 删除索引须在应用内锁定目标表并重新核对索引依赖。'] : []),
        ...(dropsConstraints ? ['-- 删除约束须在应用内锁定目标表并重新核对约束定义。'] : []),
        ...(swapsForeignKeys ? ['-- 外键切换须在应用内持锁核对临时外键和原名称，再恢复原名。'] : []),
        ...(rewiresForeignKeys ? ['-- 改换外键引用须在应用内锁定子表和原、新父表，并重新核对引用定义。'] : []),
        ...(renameStatements.length ? ['-- 字段改名在其它变更后执行，须在应用内复核目标列和依赖。'] : []),
        '', ...ordered.map(sql => comment(sql + ';')), ''].join('\n');
    }
    if ('direction' in compare) return postgresStructureScript(database, [...enumSql, ...createStatements, ...statements, ...foreignStatements]);
    const { dialect } = pairs[0].target;
    const modes = new Set(pairs.map(pair => pair.target.mysql?.mode).filter(mode => mode !== undefined));
    if (!modes.size) modes.add(pairs[0].mysqlCreation!.target.mode);
    if (dialect === 'postgresql' || modes.size !== 1)
      throw Error('无法确认目标 SQL 模式，请重新比较');
    return mysqlStructureScript({ target: { database }, context: { dialect }, normalizedMode: [...modes][0] },
      [...createStatements, ...foreignStatements, ...statements].map(sql => sql + ';'), strict);
  });
}

/** 在目录事务中验证目标原生表示。一项常量无法迁移时，其它字段仍可比较和选择。 */
async function verifyPairedJsonDefaults(context: TransferContext, connection: PostgresConnection, source: Catalogue, target: Catalogue,
  table: CrossEngineStructureTableComparison) {
  const byName = new Map(source.columns.map(column => [column.name, column]));
  const targets = new Map(target.columns.map(column => [column.name, column]));
  const blocked = new Set<string>();
  for (const diff of table.columns) {
    const column = diff.source && byName.get(diff.source.name), type = diff.expectedType;
    const value = column?.defaultValue;
    if (!column?.plain || value?.kind !== 'json' || !type || diff.changes.includes('type')) continue;
    const document = { name: column.name, value: value.value };
    try {
      // 原生 MySQL 的字面量可能经服务端重新排序或调整空白，迁往文本型 JSON 时保留其实际序列化。
      if (source.dialect === 'mysql') {
        const [normalized] = await nativeMysqlJsonDefaults(context, 'mysql', [document]);
        if (!postgresDdlText.safeParse(normalized).success) {
          blocked.add(column.name);
          continue;
        }
        document.value = normalized;
        column.defaultValue = { ...value, value: normalized };
      }
      if (target.dialect === 'postgresql') {
        if (type !== 'json' && type !== 'jsonb') continue;
        if (type === 'jsonb') crossEngineJsonProof(document.value, true);
      } else if (type.toUpperCase() === 'JSON') {
        await nativeMysqlJsonDefaults(context, target.dialect, [document]);
      } else if (type.toUpperCase() === 'LONGTEXT' && diff.target && targets.get(diff.target.name)?.charset !== 'utf8mb4') {
        blocked.add(column.name);
      }
    } catch {
      context.checkCancelled();
      blocked.add(column.name);
      continue;
    }
    if (target.dialect !== 'postgresql' || type !== 'json' && type !== 'jsonb') continue;
    // PostgreSQL 的数字范围及数据库编码以目标为准。用保存点隔离类型拒绝，连接失败仍终止任务。
    await connection.query('SAVEPOINT tabrelio_json_default', undefined, noRows);
    try {
      const result = await connection.query('SELECT $1::pg_catalog.' + type + '::pg_catalog.text', [document.value], { rows: 1, bytes: 24 * 1024 });
      if (result.truncated || !postgresDdlText.safeParse(result.rows[0]?.c0).success) blocked.add(column.name);
    } catch (reason) {
      if (!/^22/.test((reason as { postgresSqlState?: string })?.postgresSqlState ?? '')) throw reason;
      await connection.query('ROLLBACK TO SAVEPOINT tabrelio_json_default', undefined, noRows);
      blocked.add(column.name);
    }
    await connection.query('RELEASE SAVEPOINT tabrelio_json_default', undefined, noRows);
  }
  target.blockedJsonDefaults = blocked;
}

/** 用索引编辑器核对完整外键目录。只有无支持关系的普通索引可独立删除。 */
async function readMysqlCrossEngineIndexPlans(context: TransferContext, endpoint: { connectionId: string; database: string },
  network: Catalogue, table: CrossEngineStructureTableComparison) {
  if (!network.editable) return;
  const candidates = new Map(table.keys.flatMap(diff => diff.target && (diff.kind !== 'index' && diff.status === 'different' ||
    diff.kind === 'index' && diff.status === 'target-only') ? [[diff.target.name, diff] as const] : []));
  const replaceable = network.keys.filter(key => key.replaceable && candidates.has(key.name));
  if (!replaceable.length) return;
  let proof: Awaited<ReturnType<typeof readIndexStructure>>;
  try {
    proof = await readIndexStructure(context, { ...endpoint, table: table.target }, {
      columns: new Map(network.columns.map(column => [column.name, column.name])), indexes: new Map(network.keys.map(key => [key.name, key.name])),
    }, { purpose: 'indexes' });
  } catch (reason) {
    context.checkCancelled();
    // 缺少完整的删索引证据时仍保留比较结果；旧键重建沿用原有证明要求。
    if (replaceable.some(key => key.kind !== 'index')) throw reason;
    return;
  }
  if (JSON.stringify(proof.model.definition.items) !== JSON.stringify(network.mysql?.document.items))
    throw Error('目标索引定义已变化，请重新比较');
  const { model, options } = proof;
  if (!options) return;
  const retained = [...model.indexes].map(([sourceIndexRef, key]) => ({ sourceIndexRef, definition: key.definition }));
  const allowed = replaceable.filter(key => {
    const definition = model.indexes.get(key.name)?.definition;
    const columns = candidates.get(key.name)?.expectedColumns;
    // 现有列组成的新主键可作为自增列的最终支持键。缺列时先证明旧键可移除，再由同步计划核对新键。
    const nextPrimary = key.kind === 'primary' && definition && columns?.every(name => model.columns.has(name)) ?
      { ...definition, keyParts: columns.map(columnRef => ({ columnRef, direction: 'asc' as const })) } : undefined;
    const final = retained.filter(index => index.sourceIndexRef !== key.name);
    if (nextPrimary) final.push({ sourceIndexRef: key.name, definition: nextPrimary });
    return planIndexDependencies(model, final,
      [{ sourceIndexRef: key.name, strategy: nextPrimary ? 'replace' : 'drop', clauses: [] }], options).allowed;
  });
  network.mysqlKeyRebuilds = new Set(allowed.filter(key => key.kind !== 'index').map(key => key.name));
  const names = new Set(allowed.filter(key => key.kind === 'index').map(key => key.name));
  if (names.size) network.mysqlIndexDrops = { names, digest: proof.catalogDigest + ':' + proof.dependencyDigest };
}

async function readCrossEnginePair(context: TransferContext, connection: PostgresConnection,
  mysql: { connectionId: string; database: string }, pair: Pair, reverse: boolean, commentBudgets?: CrossEngineCommentBudgets,
  probeEnums = false): Promise<ComparedPair> {
  const network = await readMysqlCatalogue(context, mysql, reverse ? pair.source : pair.target, commentBudgets, probeEnums);
  const postgres = await readPostgresCatalogue(connection, reverse ? pair.target : pair.source, network.dialect, reverse ? network : undefined);
  const [source, target] = reverse ? [network, postgres] : [postgres, network];
  let table = compareCrossEngineStructurePair(pair, source, target);
  if (source.columns.some(column => column.defaultValue?.kind === 'json')) {
    await verifyPairedJsonDefaults(context, connection, source, target, table);
    table = compareCrossEngineStructurePair(pair, source, target);
  }
  if (reverse && postgres.editable) {
    const { schema } = postgresRelationName(pair.target);
    const missing = new Set(table.columns.filter(diff => diff.changes.includes('source-only')).map(diff => diff.source?.name));
    const sources = new Map(network.columns.map(column => [column.name, column]));
    const targets = new Map(postgres.columns.map(column => [column.name, column]));
    const rebinds = table.columns.flatMap(diff => {
      const origin = diff.source && sources.get(diff.source.name), existing = diff.target && targets.get(diff.target.name);
      return origin && existing && postgres.postgresColumnRename && enumMemberChange(origin, existing) ? [[origin.name, existing.name] as const] : [];
    });
    const ordinary = new Set(postgres.columns.filter(column => column.plain).map(column => column.name));
    const candidates = table.columns.flatMap(diff => !diff.source && diff.target && ordinary.has(diff.target.name) ? [diff.target.name] : []);
    const generated = postgres.postgresGenerationReplacement ? table.columns.flatMap(diff => diff.changes.includes('generated') &&
      diff.source && sources.get(diff.source.name)?.generation && diff.target && targets.get(diff.target.name)?.generation ? [diff.target.name] : []) : [];
    const effects = postgres.postgresRelationOid ? await readPostgresColumnDropEffects(connection, postgres.postgresRelationOid,
      [...candidates, ...rebinds.map(([, name]) => name), ...generated]) : undefined;
    // 删列和类型重绑的依赖规则不同。重绑允许 PostgreSQL 在事务中重建已核验的本表普通键。
    const free = new Set([...(effects ?? [])].filter(([, effect]) => !effect.required.length && !effect.blocked.length && !effect.sequences.length)
      .map(([name]) => name));
    const rebindSources = new Set(rebinds.flatMap(([name, target]) => {
      const effect = effects?.get(target);
      return effect && postgres.postgresEnumKeys && canRebindPostgresEnum(effect, postgres.postgresEnumKeys) ? [name] : [];
    }));
    const definitions = network.columns.flatMap(column => {
      if ((!missing.has(column.name) && !rebindSources.has(column.name)) || !column.plain ||
          !column.enumLabels?.every(label => postgresDdlText.safeParse(label).success)) return [];
      const definition = mysqlPostgresEnumDefinition({ ...column, typeName: 'ENUM' }, schema);
      return definition ? [{ column: column.name, definition }] : [];
    });
    const plans = await preparePostgresEnumDefinitions(connection, definitions.map(entry => entry.definition), true);
    const byName = new Map(plans.map(plan => [plan.source.name, plan]));
    postgres.enumAdditions = new Map(definitions.flatMap(({ column, definition }) => {
      const plan = byName.get(definition.name);
      return plan ? [[column, plan] as const] : [];
    }));
    postgres.stamp = [postgres.stamp, [...postgres.enumAdditions]];
    if (postgres.enumAdditions.size) table = compareCrossEngineStructurePair(pair, source, target);
    const blockedRebinds = new Set(rebinds.filter(([name]) => !rebindSources.has(name)).map(([name]) => name));
    for (const diff of table.columns) if (diff.source && blockedRebinds.has(diff.source.name))
      diff.note = '目标枚举字段有需手工核对的索引、约束或其它依赖';
    if (effects) {
      postgres.postgresGenerationRebuilds = new Set(generated.filter(name => {
        const effect = effects.get(name);
        return effect && postgres.postgresEnumKeys && canRebindPostgresEnum(effect, postgres.postgresEnumKeys);
      }));
      // RESTRICT 仍会自动移除本表依赖。仅允许删除普通字段自身及其默认值、非空属性。
      postgres.postgresDropColumns = new Set(candidates.filter(name => free.has(name)));
      postgres.stamp = [postgres.stamp, [...effects]];
      for (const diff of table.columns) {
        if (!diff.source && diff.target && !postgres.postgresDropColumns.has(diff.target.name))
          diff.note = '仅可同步删除无依赖的普通目标字段';
      }
    }
  }
  if (!reverse) {
    await readMysqlCrossEngineIndexPlans(context, mysql, network, table);
    if (network.editable && network.mysql) {
      const plain = new Set(network.columns.filter(column => column.plain).map(column => column.name));
      const unmatched = table.columns.filter(diff => !diff.source && diff.target);
      const candidates = unmatched.flatMap(diff => plain.has(diff.target!.name) ? [diff.target!.name] : []);
      const snapshot = network.mysql.snapshot;
      try {
        network.mysqlColumnOrder = planCrossEngineMysqlColumnOrder(snapshot,
          table.columns.flatMap(diff => diff.source && diff.target ? [diff.target.name] : []));
      } catch (reason) {
        context.checkCancelled();
        table.columnOrderIssue = reason instanceof Error ? reason.message : '无法生成目标字段顺序变更';
      }
      let blocked: Map<string, string>;
      try { blocked = mysqlInstantDropColumnReasons(snapshot, candidates); }
      catch {
        context.checkCancelled();
        blocked = new Map(candidates.map(name => [name, '无法完整核对即时删列所需的目录']));
      }
      const allowed = candidates.filter(name => !blocked.has(name));
      if (allowed.length || network.mysqlColumnOrder || table.columns.some(field => field.changes.includes('name')) && schemaCanRenameColumns(snapshot)) {
        try { network.mysqlNativeColumnTableId = await readTransferTableId(context, mysql, pair.target); }
        catch { context.checkCancelled(); }
      }
      if (network.mysqlColumnOrder && !network.mysqlNativeColumnTableId) table.columnOrderIssue = '无法确认目标表的原生身份';
      network.mysqlDropColumns = new Set(network.mysqlNativeColumnTableId ? allowed : []);
      for (const diff of unmatched) {
        const name = diff.target!.name;
        if (!network.mysqlDropColumns.has(name)) diff.note = blocked.get(name) ?? '仅可即时删除无依赖且表身份可核验的普通目标字段';
      }
    }
  }
  return { pair, source, target, table };
}

/** 先按完整的父子映射找出确有差异的目标约束，再核对其临时名的全库占用。 */
async function readMysqlForeignSwapNames(context: TransferContext, scope: Scope, child: ComparedPair, pairs: readonly CrossEngineForeignPair[]) {
  const { source, target, table } = child, { database } = scope.target;
  if (!target.editable || !target.mysqlChildKeys || !target.mysql) return;
  const version = target.mysql.snapshot.serverVersion.replace(/^5\.5\.5-/, '');
  if (!(target.dialect === 'mysql' ? /^8\.(?:0|4)\./ : /^(?:10\.11|11\.4)\./).test(version)) return;
  const expectations = (source.foreignKeys ?? []).flatMap(origin => {
    if (!origin.portable || [origin.onDelete, origin.onUpdate].includes('SET DEFAULT')) return [];
    const { expected } = projectCrossEngineForeignKey(scope, child, pairs, origin);
    return expected ? [expected] : [];
  });
  const candidates = (target.foreignKeys ?? []).flatMap(key => {
    if (!key.portable || key.database !== database || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key.name)) return [];
    const needsSwap = expectations.some(expected => (key.name.toLowerCase() === expected.name.toLowerCase() ||
      crossEngineForeignReferenceKey(key) === crossEngineForeignReferenceKey(expected)) &&
      crossEngineForeignIdentity(key, false) !== crossEngineForeignIdentity(expected, false));
    return needsSwap ? [[key.name, schemaForeignKeyTemporaryName({ database, table: table.target }, key.name)] as const] : [];
  });
  if (!candidates.length || candidates.length > foreignKeyNamespaceLimits.candidates) return;
  const availability = await readSchemaForeignKeyAvailability(context, database, candidates.map(([, temporaryName]) => temporaryName));
  target.mysqlForeignSwapNames = new Map(candidates.filter(([, temporaryName]) => availability?.[temporaryName] === 'available'));
}

/** 待补建表从已有迁移的原生建表模型投影。目标缺表在预览中仍显示为空，父键规划使用实建前的投影。 */
async function readStructurePairs(context: TransferContext, connection: PostgresConnection, scope: Scope, pairs: readonly Pair[],
  reverse: boolean, budgets?: CrossEngineCommentBudgets, boundReferences?: ReadonlyMap<Pair, readonly Pair[]>,
  probeEnums = false): Promise<ComparedPair[]> {
  const output: ComparedPair[] = [];
  const mysql = reverse ? scope.source : scope.target;
  const creations = new Map<Pair, Awaited<ReturnType<typeof readTransferTable>>>();
  const mysqlCreations = !reverse ? pairs.filter(pair => pair.create) : [];
  const environment = mysqlCreations.length ? await targetFacts(context, mysql) : undefined;
  if (environment) {
    if (environment.storesLowercase && mysqlCreations.some(pair => pair.target !== pair.target.toLowerCase()))
      throw Error('目标实例按小写保存新表，请使用小写目标名称');
    await assertVacant(context, mysql, mysqlCreations.map(pair => pair.target), environment.fold);
  }
  let bytes = 0;
  for (const pair of pairs) {
    context.checkCancelled();
    if (pair.create && environment) {
      const { facts } = environment;
      const [blueprint] = await preparePostgresMysqlCreations(context, connection, { tables: [{ source: pair.source, target: pair.target,
        fields: pair.fields!, mode: 'create-structure' }] }, facts, false);
      if (!environment.identityStep && blueprint.fields.some(field => field.identity))
        throw Error('目标会话的自增步长及偏移须为 1，才能按来源定位下一编号');
      const source = await readPostgresCatalogue(connection, pair.source, facts.dialect);
      const target: Catalogue = { dialect: facts.dialect, columns: [], keys: [], comment: '', editable: true, mysqlChildKeys: [],
        stamp: [environment.stamp, blueprint.sourceStamp] };
      const table = compareCrossEngineStructurePair(pair, source, target);
      table.creation = { notes: blueprint.notes };
      target.columns = blueprint.fields.map(({ column, nullable, identity }, index) => ({ name: column.name, type: column.type,
        position: index + 1, nullable, generated: false, identity: !!identity, comment: '',
        ...(['VARCHAR', 'LONGTEXT'].includes(column.typeName) ? { charset: 'utf8mb4', collation: 'utf8mb4_bin' } : {}) }));
      target.keys = blueprint.indexes.map(index => ({ name: index.name, kind: index.kind === 'ordinary' ? 'index' : index.kind,
        columns: index.columns, portable: index.kind === 'ordinary' || !index.descending?.some(Boolean),
        ...(index.descending ? { order: index.descending.map(desc => ({ direction: desc ? 'desc' : 'asc', nullsFirst: !desc })) } : {}) }));
      bytes += Buffer.byteLength(JSON.stringify([source.stamp, target.stamp, blueprint.fields, blueprint.indexes]));
      output.push({ pair, source, target, table, mysqlCreation: { blueprint, target: environment, notes: blueprint.notes } });
    } else if (pair.create) {
      await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(mysql.database, pair.source) + ' LIMIT 0');
      const original = await readTransferTable(context, mysql, pair.source, {
        lockedForeignKeys: true, creationSource: true, nativeEnumFields: pair.fields?.map(field => field.source), probeEnums,
      });
      if (!original.serverIdentity) throw Error('无法核对待补建表的实际来源');
      creations.set(pair, original);
      const source = await readMysqlCatalogue(context, mysql, pair.source, undefined, probeEnums);
      source.stamp = [source.stamp, original.serverIdentity, original.definitionKey, original.creationSource];
      bytes += Buffer.byteLength(JSON.stringify(source.stamp));
      const target: Catalogue = { dialect: 'postgresql', columns: [], keys: [], comment: '' };
      output.push({ pair, source, target, table: compareCrossEngineStructurePair(pair, source, target) });
    } else {
      const bound = await readCrossEnginePair(context, connection, mysql, pair, reverse, budgets, probeEnums);
      bytes += Buffer.byteLength(JSON.stringify([bound.source.stamp, bound.target.stamp]));
      output.push(bound);
    }
    if (bytes > 4 * resultBytes) throw Error('跨库结构快照超过预算，请分批比较');
  }
  if (!reverse) {
    const byPair = new Map(output.map(child => [child.pair, child]));
    for (const child of output) {
      const related = boundReferences?.get(child.pair)?.map(pair => byPair.get(pair)!) ?? output;
      await readMysqlForeignSwapNames(context, scope, child, related);
    }
  }
  if (!creations.size) return output;
  type CreateEntry = Parameters<typeof prepareMysqlPostgresCreate>[3];
  const configurations = new Map<Pair, CreateEntry>(output.map(({ pair, table }) => [pair, {
    source: pair.source, target: pair.target, mode: creations.has(pair) ? 'create-structure' : 'append',
    fields: creations.has(pair) ? pair.fields ?? [] : table.columns.flatMap(column => column.source && column.target ?
      [{ source: column.source.name, target: column.target.name }] : []),
  }]));
  const reserved = new Set<string>();
  for (const bound of output) {
    const original = creations.get(bound.pair);
    if (!original) continue;
    context.checkCancelled();
    const entry = configurations.get(bound.pair)!;
    const related = boundReferences ? (boundReferences.get(bound.pair) ?? []).map(pair => configurations.get(pair)!) : [...configurations.values()];
    const creation = await prepareMysqlPostgresCreate(context, connection, { source: scope.source, target: scope.target, tables: related }, entry, original);
    for (const relation of creation.reserved) {
      if (reserved.has(relation)) throw Error('本批补建表、索引或自增序列存在重名 ' + relation);
      reserved.add(relation);
    }
    bytes += Buffer.byteLength(JSON.stringify([creation.enumPlans, creation.statements, creation.foreign, creation.notes, creation.parentKeys]));
    if (bytes > 4 * resultBytes) throw Error('跨库补建结构超过预算，请分批比较');
    bound.creation = creation;
    if (creation.enumPlans.length) {
      const projected = new Map(entry.fields.flatMap(({ source }, index) => creation.mapped[index].enumeration ?
        [[source, creation.targetColumns[index].type] as const] : []));
      for (const column of bound.source.columns) {
        const type = projected.get(column.name);
        if (type) column.projection = { type };
      }
      bound.table = compareCrossEngineStructurePair(bound.pair, bound.source, bound.target);
    }
    bound.table.creation = { notes: creation.notes };
    bound.target.columns = creation.targetColumns.map((column, index) => ({ ...column, position: index + 1, comment: '', generated: false, identity: false }));
    bound.target.keys = creation.parentKeys;
    bound.target.stamp = [connection.serverIdentity, connection.version, creation.schemaOid, creation.enumPlans, creation.statements];
  }
  mysqlPostgresCreationTypes(output.flatMap(bound => bound.creation ? [bound.creation] : []));
  return output;
}

type StructureSelection = { tableIndex: number; pair: Pair; references: readonly Pair[]; stamp: string; selected: string[]; confirmation?: string };

function assertMissingParents(plan: CrossEngineStructurePlan, selected: string[], creating: ReadonlySet<string>) {
  const missing = crossEngineMissingParents(plan, selected, creating);
  if (missing.length) throw Error('请在同一批次勾选补建外键父表 ' + missing.join('、'));
}

function selectedStructurePlan(scope: Scope, selection: StructureSelection, bound: Map<Pair, ComparedPair>, owner: Owner, creating: ReadonlySet<string>) {
  const child = bound.get(selection.pair)!;
  const plan = structurePlan(scope, child, owner, selection.references.map(reference => bound.get(reference)!));
  if (!plan || selection.stamp !== plan.stamp || selection.confirmation !== undefined && selection.confirmation !== plan.confirmation)
    throw Error('两端表结构已变化或目标名称有误，请重新比较后确认');
  assertMissingParents(plan, selection.selected, creating);
  const changes = plan.fields.filter(field => selection.selected.includes(field.id));
  return { ...child, sql: crossEngineStructureStatements(plan, selection.selected, { deferColumnRenames: true }),
    renames: crossEngineStructureRenameStatements(plan, selection.selected), changes, mysqlColumns: plan.mysql ? changes.filter(isMysqlNativeColumnChange) : [] };
}

/** 提交前按目标原生类型回读默认常量，核对字符编码及 MariaDB 实际接受的 UUID。 */
async function verifyMysqlDefaultEncoding(context: TransferContext, target: Catalogue, changes: CrossEngineStructureOperation[], probeEnums = true) {
  const columns = new Map(target.columns.map(column => [column.name, column]));
  const defaultChanges = new Map(changes.filter(change => change.kind === 'default').map(change => [change.target, change.value]));
  const enumFields = new Set(changes.filter(change => ['default', 'nullability', 'column-comment'].includes(change.kind)).map(change => change.target));
  for (const name of enumFields) {
    const column = columns.get(name);
    const value = defaultChanges.has(name) ? defaultChanges.get(name) : column?.defaultValue;
    if (!column?.enumLabels || value?.kind !== 'text') continue;
    if (!target.mysql || !column.charset || !column.collation) throw Error('无法核对目标枚举字符集：' + name);
    // 非二进制排序规则下必须验证 DEFAULT 实际归到的成员，避免同形标签被折叠。
    if (column.charset !== 'utf8mb4' || column.collation !== 'utf8mb4_bin') {
      if (!mysqlEnumRestate(column, target.emptyStringIsNull)) throw Error('当前 SQL 模式无法完整重述目标枚举：' + name);
      if (!probeEnums) throw new MysqlEnumTemporaryProbeRequired();
      await assertMysqlEnumDefault(context, target.mysql.database, column.enumLabels, column.charset, column.collation,
        value.value, target.noBackslashEscapes ?? false);
    }
  }
  const checks = changes.flatMap(change => {
    const value = change.kind === 'default' ? change.value :
      isCrossEngineStructureTypeChange(change) ? change.replacementDefault?.value : undefined;
    if (value?.kind !== 'text') return [];
    const column = columns.get(change.target), hex = Buffer.from(value.value, 'utf8').toString('hex').toUpperCase();
    if (column && target.dialect === 'mariadb' && portableTypeKey(column.type, target.dialect) === 'uuid')
      return [{ name: change.target, hex, expression: 'HEX(CAST(CAST(CONVERT(UNHEX(?) USING ascii) AS UUID) AS CHAR CHARACTER SET ascii))',
        reason: '无法保留该 UUID 默认值' }];
    const charset = column?.charset;
    if (!charset || !/^[a-z][a-z0-9_]*$/i.test(charset)) throw Error('无法核对目标字段「' + change.target + '」的字符集');
    return charset === 'utf8mb4' ? [] : [{ name: change.target, hex, reason: '的字符集无法完整保留该默认值',
      expression: 'HEX(CONVERT(CONVERT(CONVERT(UNHEX(?) USING utf8mb4) USING ' + charset + ') USING utf8mb4))' }];
  });
  if (!checks.length) return;
  const expressions = checks.map(({ expression }, index) => expression + ' AS c' + index);
  const { rows } = await structureTaskQuery<Record<string, string>[]>(context, 'SELECT ' + expressions.join(', '),
    undefined, checks.map(check => check.hex));
  const failed = checks.find((check, index) => rows.length !== 1 || rows[0]['c' + index] !== check.hex);
  if (failed) throw Error('目标字段「' + failed.name + '」' + failed.reason);
}

/** InnoDB 删除或切换外键前后核对出向原定义和原生目录，保留支持索引由结构回读核对。 */
async function verifyMysqlForeignChanges(context: TransferContext, target: TableCheckTarget, catalogue: Catalogue,
  changes: readonly CrossEngineStructureOperation[]) {
  if (!changes.some(change => isCrossEngineMysqlForeignReplacement(change) || change.kind === 'drop-constraint' && change.constraint === 'foreign')) return;
  if (!catalogue.mysql || !catalogue.foreignKeys) throw Error('无法核对目标原生外键定义');
  const proof = await readProvenOutgoingForeignKeys(context, target, catalogue.mysql.document);
  const names = new Set(proof.foreignKeys.map(key => key.name));
  if (!proof.complete || names.size !== catalogue.foreignKeys.length || catalogue.foreignKeys.some(key => !names.has(key.name)))
    throw Error('目标出向外键目录与原定义不一致');
}

/** 在原表锁内复核临时外键已生效且原名已释放。核对失败时保留数据库当前有效的约束。 */
async function verifyMysqlForeignSwap(context: TransferContext, target: TableCheckTarget, before: Catalogue, after: Catalogue,
  swaps: readonly CrossEngineMysqlForeignReplacement[]) {
  if (!before.mysql || before.mysql.snapshot.identity !== after.mysql?.snapshot.identity || swaps.some(({ target: name, definition, mysqlReplacement }) => {
    const current = after.foreignKeys?.find(key => key.name === mysqlReplacement.temporaryName);
    return !current?.portable || current.database !== target.database || after.foreignKeys?.some(key => key.name.toLowerCase() === name.toLowerCase()) ||
      crossEngineForeignIdentity(current, false) !== crossEngineForeignIdentity(definition, false);
  })) throw new CrossEngineStructureReadbackError('临时外键的原生定义与预览不一致');
  await verifyMysqlForeignChanges(context, target, after, swaps);
  const availability = await readSchemaForeignKeyAvailability(context, target.database, swaps.map(change => change.target));
  if (swaps.some(change => availability?.[change.target] !== 'available'))
    throw new CrossEngineStructureReadbackError('原外键名称未能重新确认为可用');
}

/** 每个所选属性回读核对，其余字段属性仍按原目录逐项核对。 */
function verifyStructureChanges(pair: Pair, source: Catalogue, before: Catalogue, after: Catalogue, changes: CrossEngineStructureOperation[]) {
  const additions = changes.filter(change => change.kind === 'add');
  const drops = new Set(changes.filter(change => change.kind === 'drop-column').map(change => change.target));
  const droppedIndexes = new Set(changes.filter(change => change.kind === 'drop-index').map(change => change.target));
  const droppedForeignKeys = new Set(changes.filter(change => change.kind === 'drop-constraint' && change.constraint === 'foreign').map(change => change.target));
  const droppedChecks = new Set(changes.filter(change => change.kind === 'drop-constraint' && change.constraint === 'check').map(change => change.target));
  const defaults = new Map(changes.flatMap(change => {
    const edit = change.kind === 'default' ? change :
      isCrossEngineStructureTypeChange(change) ? change.replacementDefault : undefined;
    return edit ? [[change.target, edit.value] as const] : [];
  }));
  const nullability = new Map(changes.filter(change => change.kind === 'nullability').map(change => [change.target, change.nullable]));
  const resizing = new Map(changes.filter(isCrossEngineStructureTypeChange).map(change => [change.target, change.type]));
  const changedEnums = new Map(changes.flatMap(change => change.kind === 'enum-members' ? [[change.target, change] as const] : []));
  const changedGenerations = new Map(changes.flatMap(change => change.kind === 'generation' ? [[change.target, change] as const] : []));
  const remarks = new Map(changes.filter(change => change.kind === 'column-comment').map(change => [change.target, change.value]));
  const tableRemark = changes.find(change => change.kind === 'table-comment');
  const keys = new Map(changes.filter(change => change.kind === 'key').map(change => [change.target, change]));
  const foreignKeys = new Map(changes.filter(change => change.kind === 'foreign').map(change => [change.target, change]));
  const checks = new Map(changes.filter(change => change.kind === 'check').map(change => [change.target, change]));
  const supports = new Map([...foreignKeys.values()].flatMap(change => change.support ? [[change.support.name, change.support]] : []));
  for (const key of keys.values()) for (const name of key.checkNotNull) nullability.set(name, false);
  // 反向建表投影随容量变化。对所选字段核对等价原生类型，其余属性按原值比较。
  const decoded = (column: Column, type: string): Column => ({ ...column, type: portableTypeKey(type, after.dialect), projection: undefined });
  for (const [name, change] of changedEnums) {
    const actual = after.columns.find(column => column.name === name), plan = before.enumAdditions?.get(change.name);
    if (!actual || !sameEnumLabels(change.members.labels, actual.enumLabels) ||
        after.dialect === 'postgresql' && (!plan || !actual.postgresEnum || !postgresEnumMatchesPlan(plan, actual.postgresEnum)))
      throw new CrossEngineStructureReadbackError('目标枚举成员的顺序或类型绑定与预览不一致');
  }
  for (const name of crossEngineRebuiltIndexes(changes)) {
    // 类型变更可分配新索引 OID，但必须保留完整键定义及其原约束。
    const previous = before.postgresEnumKeys?.indexes.get(name)?.definition;
    const current = after.postgresEnumKeys?.indexes.get(name)?.definition;
    const constraint = previous?.constraint;
    if (!previous || !current || JSON.stringify(previous) !== JSON.stringify(current) ||
        constraint && JSON.stringify(before.postgresEnumKeys?.constraints.get(constraint)?.definition) !==
        JSON.stringify(after.postgresEnumKeys?.constraints.get(constraint)?.definition)) {
      throw new CrossEngineStructureReadbackError('目标列重建的索引或约束与原定义不一致');
    }
  }
  const expected = before.columns.filter(column => !drops.has(column.name)).map((column, index) => {
    const type = resizing.get(column.name);
    const enumChange = changedEnums.get(column.name);
    const generation = changedGenerations.get(column.name);
    const actual = generation && after.columns.find(item => item.name === column.name);
    if (generation && (!actual || !actual.generation || generatedColumnExpressionFingerprint(actual.generation) !== generation.generation.key))
      throw new CrossEngineStructureReadbackError('目标生成列表达式与预览不一致');
    return { ...(type ? decoded(column, type) : column), nullable: nullability.get(column.name) ?? column.nullable,
      ...(enumChange ? { type: enumChange.type, enumLabels: enumChange.members.labels, postgresEnum: undefined } : {}),
      ...(actual ? { generation: actual.generation, generationText: actual.generationText } : {}),
      position: index + 1, comment: remarks.get(column.name) ?? column.comment,
      defaultValue: defaults.has(column.name) ? defaults.get(column.name) : column.defaultValue };
  });
  const original = after.columns.slice(0, expected.length).map((column, index) => {
    const enumChange = changedEnums.get(column.name);
    const projected = enumChange ? { ...decoded(column, enumChange.type), type: enumChange.type, postgresEnum: undefined } :
      resizing.has(column.name) ? decoded(column, column.type) : column;
    const value = expected[index].defaultValue;
    return value?.kind === 'json' && sameStructureDefault(value, column.defaultValue) ? { ...projected, defaultValue: value } : projected;
  });
  const result = compareCrossEngineStructurePair(pair, source, after);
  const preserveMysql = resizing.size || changedGenerations.size || remarks.size || tableRemark || keys.size || droppedIndexes.size ||
    foreignKeys.size || checks.size || droppedForeignKeys.size || droppedChecks.size;
  const retainedMysqlConstraints = (catalogue: Catalogue, beforeAlter: boolean) => {
    const document = catalogue.mysql?.document;
    if (!document) return;
    const changed = new Set(readSchemaCompareIndexes(document).indexes.filter(index => beforeAlter ?
      droppedIndexes.has(index.name) || keys.get(index.name)?.replace : keys.has(index.name) || supports.has(index.name)).map(index => index.range.start));
    for (const [name, field] of foreignKeys) {
      if (beforeAlter && field.action === 'add') continue;
      const range = catalogue.mysql?.foreignRanges.get(name);
      if (range !== undefined) changed.add(range);
    }
    if (beforeAlter) for (const name of droppedForeignKeys) {
      const range = catalogue.mysql?.foreignRanges.get(name);
      if (range !== undefined) changed.add(range);
    }
    for (const check of catalogue.checks ?? []) {
      const change = checks.get(check.name);
      if ((change && (!beforeAlter || change.action !== 'add') || beforeAlter && droppedChecks.has(check.name)) &&
          check.range !== undefined) changed.add(check.range);
    }
    // 新索引可占据原最后一项的位置；去掉分隔逗号前后的外层空白，保留定义内部原文。
    return document.items.filter(item => item.kind !== 'column' && !changed.has(item.range.start)).map(item => item.raw.trim());
  };
  const comparableOptions = (catalogue: Catalogue) => {
    const document = catalogue.mysql?.document;
    if (document) return readTableCommentTail(document.tail.raw, document.context).preserved;
  };
  const restatedAttributes = (catalogue: Catalogue, name: string) => {
    const column = catalogue.mysql?.document.columnsByName.get(name);
    return column?.attributes.filter(attribute =>
      !['comment', 'charset', 'collation'].includes(attribute.kind) &&
      !(attribute.kind === 'nullable' && nullability.has(name)) &&
      !(attribute.kind === 'default' && (defaults.has(name) || nullability.has(name) || before.mysql?.provenTextDefaults?.has(name) ||
        before.columns.some(field => field.name === name && (field.enumLabels || field.defaultValue?.kind === 'json')))))
      .map(attribute => [attribute.kind, attribute.raw]);
  };
  if (after.columns.length !== expected.length + additions.length || JSON.stringify(original) !== JSON.stringify(expected) ||
      [...remarks.keys()].some(name => JSON.stringify(restatedAttributes(before, name)) !== JSON.stringify(restatedAttributes(after, name))) ||
      additions.some(({ target: name, name: sourceName, generation }, index) => {
        const actual = after.columns[expected.length + index];
        const difference = result.columns.find(column => column.target?.name === name);
        const enumPlan = before.enumAdditions?.get(sourceName);
        const matches = generation ? !!actual.generation && generatedColumnExpressionFingerprint(actual.generation) === generation.key : actual.plain;
        return actual.name !== name || !matches || !difference || difference.changes.some(change => change !== 'position' && change !== 'name') ||
          !!enumPlan && (!actual.postgresEnum || !postgresEnumMatchesPlan(enumPlan, actual.postgresEnum)) ||
          after.dialect !== 'postgresql' && !!actual.enumLabels && (actual.charset !== 'utf8mb4' || actual.collation !== 'utf8mb4_bin');
      })) throw new CrossEngineStructureReadbackError('目标字段定义的回读与预览不一致');
  if (preserveMysql && JSON.stringify(retainedMysqlConstraints(before, true)) !== JSON.stringify(retainedMysqlConstraints(after, false)) ||
      (tableRemark || changedGenerations.size) && JSON.stringify(comparableOptions(before)) !== JSON.stringify(comparableOptions(after)) ||
      after.comment !== (tableRemark?.value ?? before.comment)) throw new CrossEngineStructureReadbackError('目标原表属性的回读与预览不一致');
  // 安装外键会改变父键是否可重建。回读只比较保留键的实际定义，外键绑定由下方单独核对。
  const retainedKeys = (catalogue: Catalogue, selected: (key: Key) => boolean) => catalogue.keys.filter(selected)
    .map(({ replaceable: _replaceable, ...key }) => key);
  if (
      JSON.stringify(retainedKeys(after, key => !keys.has(key.name) && !supports.has(key.name))) !==
        JSON.stringify(retainedKeys(before, key => !droppedIndexes.has(key.name) && !keys.get(key.name)?.replace)) ||
      [...keys.values()].some(expectedKey => !after.keys.some(key => key.name === expectedKey.target && key.kind === expectedKey.key &&
        key.portable && JSON.stringify(key.columns) === JSON.stringify(expectedKey.columns) &&
        JSON.stringify(key.order) === JSON.stringify(expectedKey.order) &&
        (!expectedKey.replace || key.constraint === before.keys.find(previous => previous.name === key.name)?.constraint))) ||
      [...supports.values()].some(expectedKey => !after.keys.some(key => key.name === expectedKey.name && key.kind === 'index' && key.portable &&
        key.order?.every(part => part.direction === 'asc') && JSON.stringify(key.columns) === JSON.stringify(expectedKey.columns))))
    throw new CrossEngineStructureReadbackError('目标索引定义的回读与预览不一致');
  const pg = after.dialect === 'postgresql';
  if (JSON.stringify(after.foreignKeys?.filter(key => !foreignKeys.has(key.name))) !==
      JSON.stringify(before.foreignKeys?.filter(key => !droppedForeignKeys.has(key.name) &&
        (!foreignKeys.has(key.name) || foreignKeys.get(key.name)?.action === 'add'))) ||
      [...foreignKeys.values()].some(change => {
        const read = after.foreignKeys?.find(key => key.name === change.target);
        if (!read?.portable || read.database !== (pg ? undefined : before.mysql?.database) ||
            crossEngineForeignIdentity(read, pg) !== crossEngineForeignIdentity(change.definition, pg)) return true;
        if (change.action === 'add') return false;
        if (!pg) return change.action !== 'replace' || !change.mysqlReplacement;
        // 原位验证保留 OID。仅同步动作须保留原父键，改换引用则以上方已回读的有序新引用为准。
        const previous = before.postgresForeignIds?.get(change.target);
        const verified = after.postgresForeignIds?.get(change.target);
        return read.validated !== true || !previous || !verified ||
          !change.rewireFrom && (previous.reference !== verified.reference || previous.index !== verified.index) ||
          read.comment !== before.foreignKeys?.find(key => key.name === change.target)?.comment ||
          (change.action === 'validate' ? previous.oid !== verified.oid : !read.replaceable || previous.oid === verified.oid);
      }))
    throw new CrossEngineStructureReadbackError('目标外键定义的回读与预览不一致');
  // SHOW 偏移和字段扩容造成的 OID 变化不改写约束语义，原位验证则必须保留身份。
  const retainedChecks = (catalogue: Catalogue, beforeAlter: boolean) => catalogue.checks?.filter(check =>
    !checks.has(check.name) && (!beforeAlter || !droppedChecks.has(check.name)))
    .map(({ range: _range, oid: _oid, ...check }) => check);
  if ((checks.size || drops.size || droppedChecks.size) && (!after.canAddChecks ||
      JSON.stringify(retainedChecks(before, true)) !== JSON.stringify(retainedChecks(after, false)) ||
      [...checks.values()].some(change => {
        const check = after.checks?.find(check => check.name === change.target);
        const previous = before.checks?.find(check => check.name === change.target);
        return !check || nativeCrossEngineCheck(after, check) !== change.expression || check.comment !== previous?.comment ||
          change.action === 'validate' && check.oid !== previous?.oid;
      })))
    throw new CrossEngineStructureReadbackError('目标 CHECK 定义的回读与预览不一致');
  const addedChecks = [...checks.values()].filter(change => change.action === 'add').length;
  const changedChecks = checks.size - addedChecks;
  const validatedForeignKeys = [...foreignKeys.values()].filter(change => change.action === 'validate').length;
  const replacedForeignKeys = [...foreignKeys.values()].filter(change => change.action === 'replace').length;
  const replacedUniqueKeys = [...keys.values()].filter(change => change.key === 'unique' && change.replace).length;
  const replacedPrimaryKey = [...keys.values()].some(change => change.key === 'primary' && change.replace);
  const narrowed = changes.filter(change => change.kind === 'narrow').length;
  const converted = changes.filter(change => change.kind === 'convert').length;
  const retainedDefaults = [...changedEnums.values()].filter(change => change.replacementDefault?.retain).length;
  return { added: additions.length, changedDefaults: defaults.size - retainedDefaults, changedNullability: nullability.size,
    widened: resizing.size - narrowed - converted - changedEnums.size,
    ...(changedEnums.size ? { changedEnumMembers: changedEnums.size } : {}),
    ...(changedGenerations.size ? { changedGenerations: changedGenerations.size } : {}),
    ...(drops.size ? { droppedColumns: drops.size } : {}),
    ...(droppedIndexes.size ? { droppedIndexes: droppedIndexes.size } : {}),
    ...(droppedForeignKeys.size ? { droppedForeignKeys: droppedForeignKeys.size } : {}),
    ...(droppedChecks.size ? { droppedChecks: droppedChecks.size } : {}),
    ...(narrowed ? { narrowed } : {}),
    ...(converted ? { converted } : {}),
    changedColumnComments: remarks.size, changedTableComment: !!tableRemark,
    addedKeys: [...keys.values()].filter(key => key.key !== 'index' && !key.replace).length,
    addedIndexes: [...keys.values()].filter(key => key.key === 'index' && !key.replace).length,
    replacedIndexes: [...keys.values()].filter(key => key.key === 'index' && key.replace).length,
    addedForeignKeys: foreignKeys.size - validatedForeignKeys - replacedForeignKeys,
    ...(replacedUniqueKeys ? { replacedUniqueKeys } : {}),
    ...(replacedPrimaryKey ? { replacedPrimaryKey: true as const } : {}),
    ...(validatedForeignKeys ? { validatedForeignKeys } : {}),
    ...(replacedForeignKeys ? { replacedForeignKeys } : {}),
    ...(addedChecks ? { addedChecks } : {}), ...(changedChecks ? { changedChecks } : {}) };
}

function structureBatchError(reason: unknown, changes: CrossEngineStructureOperation[] | undefined,
  mysqlDialect?: TransferContext['managed']['status']['dialect']) {
  const { code, errno, sqlState, postgresSqlState } = (reason ?? {}) as {
    code?: string; errno?: number; sqlState?: string; postgresSqlState?: string;
  };
  if ((code === 'ER_DUP_ENTRY' || postgresSqlState === '23505') && changes?.some(change => change.kind === 'generation'))
    return { reason: '替换生成列表达式会产生重复键值，无法同步生成列', rejected: true };
  if ((code === 'ER_DUP_ENTRY' || postgresSqlState === '23505') && changes?.some(change => change.kind === 'key'))
    return { reason: '目标数据存在重复键值，无法同步所选键', rejected: true };
  if (mysqlDialect === 'mariadb' && errno === 1834 && sqlState === 'HY000')
    return { reason: 'MariaDB 拒绝重建被外键引用的目标表，请核对目标数据和外键依赖', rejected: true };
  if ((code === 'ER_NO_REFERENCED_ROW_2' || postgresSqlState === '23503') && changes?.some(change => change.kind === 'foreign'))
    return { reason: '目标表存在找不到父记录的外键值，服务器已拒绝本批结构变更', rejected: true };
  // MariaDB 的 4025 在 mysql2 的 MySQL 错误表里指代另一类错误，必须按目标方言和原生状态判断。
  const mariaCheckFailure = mysqlDialect === 'mariadb' && errno === 4025 && sqlState === '23000';
  if ((code === 'ER_CHECK_CONSTRAINT_VIOLATED' || mariaCheckFailure || postgresSqlState === '23514') &&
      changes?.some(change => change.kind === 'check'))
    return { reason: '目标表存在违反 CHECK 约束的记录，服务器已拒绝当前结构变更', rejected: true };
  if (typeof code === 'string' && /^ER_[A-Z_0-9]+$/.test(code))
    return { reason: '服务器返回结构同步错误（' + code + '），请重新比较实际结构', rejected: false };
  return { reason: reason instanceof Error ? reason.message : '结构同步未完成，请重新比较实际结构', rejected: false };
}

type StructureBatchProgress = (rows: readonly CrossEngineStructureBatchRow[], finished: boolean) => void;

/** 旧单表入口与批量入口共用锁、签名复核、DDL 及回读路径。 */
export async function applyCrossEngineStructure(context: TransferContext, input: CrossEngineStructureApplyInput, owner: Owner,
  profile: PostgresConnectionProfile, useTarget: Target, mysqlTarget: MysqlTransferTargetPort['target'], submitting: () => void) {
  const result = await applyStructureSelections(context, input, 'direction' in input, owner, profile, useTarget, mysqlTarget, submitting,
    [{ tableIndex: 0, pair: input.tables[0], references: input.references ?? [], stamp: input.stamp,
      selected: input.selected, confirmation: input.confirmation }]);
  const row = result.tables[0];
  if (row.stage === 'verified' && !result.stopped) return row.changes;
  throw Error(result.stopped?.reason ?? '结构同步未完成，请重新比较实际结构');
}

export function applyCrossEngineStructureBatch(context: TransferContext, input: CrossEngineStructureBatchApplyInput, owner: Owner,
  profile: PostgresConnectionProfile, useTarget: Target, mysqlTarget: MysqlTransferTargetPort['target'], submitting: () => void, progress: StructureBatchProgress) {
  const selections = [...input.selections].sort((a, b) => a.tableIndex - b.tableIndex).map(selection => ({
    ...selection, pair: input.tables[selection.tableIndex], references: selection.references.map(index => input.tables[index]),
  }));
  return applyStructureSelections(context, input, 'direction' in input, owner, profile, useTarget, mysqlTarget, submitting, selections, progress);
}

/** 只锁所选表及计划绑定的父表。所有签名和无写入预检通过后才发送第一条 DDL。 */
async function applyStructureSelections(context: TransferContext, scope: Scope & { taskId: string } & CrossEngineStructureConfirmation, pgTarget: boolean, owner: Owner,
  profile: PostgresConnectionProfile, useTarget: Target, mysqlTarget: MysqlTransferTargetPort['target'], submitting: () => void,
  selections: StructureSelection[], progress?: StructureBatchProgress): Promise<CrossEngineStructureBatchResult> {
  const changesNeeded = new Set(selections.map(selection => selection.pair));
  const relationSql = (pair: Pair) => pgTarget ? crossEngineForeignParent(pair.target, true) : qualified(scope.target.database, pair.target);
  const key = (pair: Pair) => pgTarget ? relationSql(pair) : pair.target.toLowerCase();
  const unique = new Map<string, Pair>();
  for (const pair of selections.flatMap(selection => [selection.pair, ...selection.references])) {
    const existing = unique.get(key(pair));
    if (existing && existing !== pair) throw Error('跨库结构同步的父子表配对重复');
    unique.set(key(pair), pair);
  }
  const needed = [...unique.values()].sort((a, b) => relationSql(a) < relationSql(b) ? -1 : 1);
  const references = new Map(selections.map(selection => [selection.pair, selection.references]));
  const creating = new Set(selections.flatMap(({ pair }) => 'create' in pair && pair.create ? [pair.target] : []));
  const rows: CrossEngineStructureBatchRow[] = selections.map(({ tableIndex }) => ({ tableIndex, stage: 'not-sent', warnings: null }));
  const result: CrossEngineStructureBatchResult = { outcome: 'not-sent', tables: rows };
  const readBound = async (connection: PostgresConnection, budgets?: CrossEngineCommentBudgets) => {
    const read = (probe: boolean) => readStructurePairs(context, connection, scope, needed, pgTarget, budgets, references, probe);
    // MySQL 目标已锁表，切换事务会释放目标锁。
    const pairs = pgTarget ? await withMysqlTransferEnumCatalogue(context, read) : await read(true);
    return new Map(pairs.map(pair => [pair.pair, pair]));
  };
  let current: number | undefined;
  let currentPlan: ReturnType<typeof selectedStructurePlan> | undefined;
  const resolve = (bound: Map<Pair, ComparedPair>) => selections.map((selection, index) => {
    current = index;
    const plan = selectedStructurePlan(scope, selection, bound, owner, creating);
    const drops = plan.changes.filter(change => change.kind === 'drop-column').length;
    if (drops) {
      if (scope.dropColumnsConfirmed !== true) throw Error('请确认删除所选字段及其存量值');
      // 跨库目录无法回读零字段表，先核对补列和删除完成后仍可读取目标定义。
      if (drops === plan.target.columns.length && !plan.changes.some(change => change.kind === 'add'))
        throw Error('同步后目标表至少需要一个字段');
    }
    if (plan.changes.some(change => change.kind === 'drop-index') && scope.dropIndexesConfirmed !== true)
      throw Error('请确认删除所选目标索引');
    if (plan.changes.some(change => change.kind === 'drop-constraint') && scope.dropConstraintsConfirmed !== true)
      throw Error('请确认删除所选目标约束');
    return plan;
  });

  if (pgTarget) {
    try {
      await beginMysqlTransferSource(context);
      await useTarget(async connection => {
        if (connection.database !== scope.target.database || !connection.serverIdentity) throw Error('无法核对实际 PostgreSQL 目标库');
        await connection.query('BEGIN ISOLATION LEVEL READ COMMITTED', undefined, noRows);
        let sentDdl = false, committing = false;
        try {
          await connection.query("SET LOCAL lock_timeout = '5s'", undefined, noRows);
          await connection.query('SET LOCAL search_path = pg_catalog', undefined, noRows);
          // 与预览快照使用同一套时间输出规则，避免服务器时区和日期格式制造目录漂移。
          await connection.query("SET LOCAL TIME ZONE 'UTC'", undefined, noRows);
          await connection.query("SET LOCAL DateStyle = 'ISO, YMD'", undefined, noRows);
          await connection.query("SET LOCAL IntervalStyle = 'postgres'", undefined, noRows);
          for (const pair of needed) {
            if ('create' in pair && pair.create) continue;
            await connection.query('LOCK TABLE ONLY ' + relationSql(pair) + ' IN ' +
              (changesNeeded.has(pair) ? 'ACCESS EXCLUSIVE' : 'SHARE ROW EXCLUSIVE') + ' MODE', undefined, noRows);
          }
          const plans = resolve(await readBound(connection));
          if (plans.some(({ changes }) => changes.some(change => needsCrossEngineStructureValueCheck(change) || change.kind === 'enum-members' && !change.members.append ||
              change.kind === 'nullability' && !change.nullable || change.kind === 'key' && change.checkNotNull.length || crossEngineStoredGeneration(change)))) {
            await connection.query('SET LOCAL row_security = off', undefined, noRows);
            for (const [index, { changes, pair, target }] of plans.entries()) {
              current = index;
              await assertNoNullForStructure(changes, 'ONLY ' + relationSql(pair), postgresIdentifier,
                async statement => (await connection.query(statement, undefined, { rows: 1, bytes: 4096 })).rows);
              await assertCrossEngineCapacityValues(changes, target.columns, 'ONLY ' + relationSql(pair), true,
                async statement => (await connection.query(statement, undefined, { rows: 1, bytes: 4096 })).rows);
              // 有固定精度的 PostgreSQL 数值仍可保存 NaN。先在原表锁内排除其它方言没有的输入值。
              const references = new Set(changes.flatMap(change => crossEngineStoredGeneration(change)?.references ?? []));
              const nonfinite = target.columns.filter(column => references.has(column.name) && crossEngineGeneratedNumber(column.type)?.kind === 'decimal')
                .map(column => postgresIdentifier(column.name) + " = 'NaN'::pg_catalog.numeric");
              if (nonfinite.length) {
                const reply = await connection.query('SELECT 1 FROM ONLY ' + relationSql(pair) + ' WHERE ' + nonfinite.join(' OR ') + ' LIMIT 1',
                  undefined, { rows: 1, bytes: 4096 });
                if (reply.truncated || reply.rows.length) throw Error('生成列引用的目标字段含 NaN，未提交结构变更');
              }
            }
          }
          const execute = async (index: number, plan: typeof plans[number], statements: readonly string[]) => {
            current = index;
            currentPlan = plan;
            for (const statement of statements) {
              context.checkCancelled();
              sentDdl = true;
              await connection.query(statement, undefined, noRows);
            }
          };
          // 所有新表和父键先就位，后安装新表的外键，允许本批互相引用。
          const enumPlans = plans.map(plan => selectedEnumAdditions(plan.target, plan.changes));
          const prerequisites = new Set(structureEnumSql(plans.flatMap(plan => plan.creation ? [plan.creation] : []), enumPlans.flat()));
          for (const statement of prerequisites) {
            const index = plans.findIndex((plan, index) => (plan.creation?.enumPlans ?? enumPlans[index]).some(type => type.sql.includes(statement)));
            await execute(index, plans[index], [statement]);
          }
          for (const [index, plan] of plans.entries()) if (plan.creation) await execute(index, plan, plan.creation.statements);
          for (const [index, plan] of plans.entries()) if (!plan.creation)
            await execute(index, plan, plan.sql.filter(statement => !prerequisites.has(statement)));
          for (const [index, plan] of plans.entries()) if (plan.creation) await execute(index, plan, plan.creation.foreign);
          const verified: CrossEngineStructureApplyResult[] = [];
          for (const [index, plan] of plans.entries()) {
            current = index;
            currentPlan = plan;
            context.checkCancelled();
            if (plan.creation) {
              await plan.creation.verify();
              verified.push(createdResult);
            } else {
              const after = await readPostgresCatalogue(connection, plan.pair.target, context.managed.status.dialect);
              const receipt = verifyStructureChanges(plan.pair, plan.source, plan.target, after, plan.changes);
              await verifyPostgresGenerationValues(connection, relationSql(plan.pair), plan.changes.flatMap(change => change.kind === 'generation' ?
                [{ name: change.target, type: change.type, generationExpression: change.generation.expression }] : []));
              verified.push(receipt);
            }
          }
          // 先按旧列名完成整批结构回读，再改名。已安装的键及外键按原字段编号自动绑定到新名称。
          for (const [index, plan] of plans.entries()) {
            const renames = plan.changes.filter(change => change.kind === 'rename-column');
            if (!renames.length) continue;
            current = index;
            currentPlan = plan;
            if (!plan.target.postgresRelationOid) throw Error('无法核对 PostgreSQL 改名目标表');
            await applyCrossEnginePostgresRenames(connection, plan.target.postgresRelationOid, renames,
              statements => execute(index, plan, statements));
            verified[index] = { ...verified[index], renamedColumns: renames.length };
          }
          context.checkCancelled();
          current = undefined;
          submitting();
          committing = true;
          const reply = await connection.query('COMMIT', undefined, noRows);
          const state = connection.state();
          if (reply.postgresCommand !== 'COMMIT' || !state.transactionKnown || state.transactionOpen) throw Error('未确认提交');
          result.outcome = 'verified';
          result.tables = rows.map(({ tableIndex }, index) => ({ tableIndex, stage: 'verified', warnings: null, changes: verified[index] }));
        } catch (reason) {
          if (committing) {
            result.outcome = 'unknown';
            result.stopped = { reason: 'PostgreSQL 结构同步提交结果待核对，请重新比较目标表' };
          } else {
            const reply = await connection.query('ROLLBACK', undefined, noRows).catch(() => undefined);
            const state = connection.state();
            if (sentDdl) result.outcome = reply?.postgresCommand === 'ROLLBACK' && state.transactionKnown && !state.transactionOpen ? 'rolled-back' : 'unknown';
            result.stopped = { tableIndex: current === undefined ? undefined : rows[current].tableIndex,
              reason: structureBatchError(reason, currentPlan?.changes).reason };
          }
          if (result.outcome !== 'not-sent') {
            const stage = result.outcome === 'rolled-back' ? 'rolled-back' : 'unverified';
            result.tables = rows.map(({ tableIndex }) => ({ tableIndex, stage, warnings: null }));
          }
        }
      });
    } catch (reason) {
      result.stopped ??= { reason: structureBatchError(reason, currentPlan?.changes).reason };
    }
    return result;
  }

  let locked = false;
  const lockMysql = async (pairs: readonly Pair[]) => {
    if (!pairs.length) return;
    await structureTaskQuery(context, 'LOCK TABLES ' + pairs.map(pair => relationSql(pair) + (changesNeeded.has(pair) ? ' WRITE' : ' READ')).join(', '));
    locked = true;
  };
  const unlockMysql = async () => {
    if (!locked) return;
    await structureTaskQuery(context, 'UNLOCK TABLES');
    locked = false;
  };
  try {
    await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
    await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
    const existing = needed.filter(pair => !pair.create);
    const legacyColumns = context.managed.status.dialect === 'mariadb' ?
      selections.find(selection => selection.selected.some(id => /^(?:rename-column|drop-column|reorder-columns):/.test(id))) : undefined;
    const legacyViews = legacyColumns ? await readMysqlNativeColumnLegacyViews(context, { ...scope.target, table: legacyColumns.pair.target }) : undefined;
    await lockMysql(existing);
    await withPostgresMysqlSource(context, scope.source, profile, async connection => {
      await connection.query('SET LOCAL search_path = pg_catalog', undefined, noRows);
      const budgets = await readCrossEngineCommentBudgets(context);
      const bound = await readBound(connection, budgets), plans = resolve(bound);
      const rebuilds = new Set<number>();
      const preflight = async () => {
        if (legacyViews && await readRenameViewCatalogueDigest(context) !== legacyViews.digest)
          throw Error('锁定目标表前后视图目录已变化，请重新比较');
        for (const [index, plan] of plans.entries()) {
          if (plan.mysqlCreation) continue;
          current = index;
          const { changes, target, pair } = plan;
          if (plan.mysqlColumns.length) {
            if (!target.mysql || !target.mysqlNativeColumnTableId ||
                await readTransferTableId(context, scope.target, pair.target) !== target.mysqlNativeColumnTableId)
              throw Error('目标表的原生身份已变化，请重新比较');
            await preflightCrossEngineMysqlColumns(context, target.mysql.snapshot, plan.mysqlColumns, legacyViews);
            if (plan.mysqlColumns.some(change => change.kind === 'reorder-columns')) rebuilds.add(index);
            continue;
          }
          await verifyMysqlDefaultEncoding(context, target, changes);
          await verifyMysqlForeignChanges(context, { ...scope.target, table: pair.target }, target, changes);
          const checkIndexes = changes.some(change => isCrossEngineStructureTypeChange(change) ||
            change.kind === 'key' || change.kind === 'drop-index' || change.kind === 'foreign');
          if (!checkIndexes && !changes.some(change => ['check', 'drop-constraint', 'nullability', 'column-comment', 'table-comment'].includes(change.kind) ||
            change.kind === 'default' && change.value?.kind === 'timestamp' || change.copyTable)) continue;
          if (!target.mysql) throw Error('无法核对目标原生表定义');
          rebuilds.add(index);
          await assertNoNullForStructure(changes, relationSql(pair), identifier,
            async statement => (await structureTaskQuery<Record<string, unknown>[]>(context, statement)).rows);
          await assertCrossEngineCapacityValues(changes, target.columns, relationSql(pair), false,
            async statement => (await structureTaskQuery<Record<string, unknown>[]>(context, statement)).rows);
          if (checkIndexes) await assertCrossEngineCapacityIndexes(context, target.mysql.document, scope.target.database, pair.target,
            changes, new Map(target.columns.map(column => [column.name, column.charset])));
        }
      };
      await preflight();
      const additions = plans.flatMap((plan, index) => plan.mysqlCreation ? [{ index, ...plan.mysqlCreation }] : []);
      if (additions.length) {
        // 服务器不能锁定尚不存在的正式表。先记下已有表，再由中间表发布器在持锁时复核，发布后重新锁定整批。
        const identities = new Map<string, string>();
        for (const { target } of existing) identities.set(target, await readTransferTableId(context, scope.target, target));
        const environment = additions[0].target;
        const indexDrops = new Map(plans.flatMap(plan => {
          const names = plan.changes.filter(change => change.kind === 'drop-index').map(change => change.target);
          return names.length ? [[plan.pair, names] as const] : [];
        }));
        const verifyExisting = async () => {
          for (const pair of existing) {
            const actual = await readMysqlCatalogue(context, scope.target, pair.target, budgets, true);
            const boundPair = bound.get(pair)!;
            if (await readTransferTableId(context, scope.target, pair.target) !== identities.get(pair.target) ||
                JSON.stringify(actual.stamp) !== JSON.stringify(boundPair.target.stamp))
              throw Error('目标已有表「' + pair.target + '」已变化，请重新比较');
            const drops = indexDrops.get(pair);
            if (drops) {
              // 补建正式表期间释放过原锁，重新核对删索引可能影响的入向及出向外键。
              await readMysqlCrossEngineIndexPlans(context, scope.target, actual, boundPair.table);
              if (drops.some(name => !actual.mysqlIndexDrops?.names.has(name)))
                throw Error('目标表「' + pair.target + '」的索引依赖已变化，请重新比较');
            }
          }
        };
        current = additions[0].index;
        await unlockMysql();
        await structureTaskQuery(context, 'SET SESSION sql_mode=?', undefined, [environment.mode]);
        const publicationStamps = new Map<string, unknown>();
        const ports: MysqlTransferTargetPort = { target: (endpoint, taskId, action, write) => taskId === scope.taskId ?
          action(context) : mysqlTarget(endpoint, taskId, action, write) };
        const publication = await publishMysqlTransferCreations(ports, scope.target, scope.taskId, environment.stamp,
          additions.map(({ blueprint }) => blueprint.target), undefined, async () => ({ plans: additions.map(({ blueprint }) => blueprint),
            evidence: additions.map(() => ({ rows: { records: 0, bytes: 0, digest: '0' } })) }), {
            existing: existing.map(pair => pair.target), revalidate: verifyExisting,
            submitted: () => {
              submitting();
              for (const { index } of additions) rows[index] = { tableIndex: rows[index].tableIndex, stage: 'submitted', warnings: null };
              progress?.(rows, false);
            },
            published: async ids => {
              for (const [name, id] of ids) {
                identities.set(name, id);
                publicationStamps.set(name, (await readMysqlCatalogue(context, scope.target, name, undefined, true)).stamp);
              }
            },
          });
        if (publication.status !== 'committed') {
          for (const { index } of additions) if (rows[index].stage === 'submitted') rows[index] = { ...rows[index],
            stage: publication.status === 'rolledBack' || publication.status === 'notPublished' ? 'rejected' : 'unverified', warnings: null };
          throw Error(publication.message ?? '补建目标表结果待核对');
        }
        for (const { index } of additions) rows[index] = { ...rows[index], stage: 'verified', warnings: 0, changes: createdResult };
        progress?.(rows, false);
        await lockMysql(needed);
        await verifyExisting();
        for (const { blueprint } of additions) {
          const actual = await readMysqlCatalogue(context, scope.target, blueprint.target, undefined, true);
          if (await readTransferTableId(context, scope.target, blueprint.target) !== identities.get(blueprint.target) ||
              JSON.stringify(actual.stamp) !== JSON.stringify(publicationStamps.get(blueprint.target)))
            throw Error('已补建目标表「' + blueprint.target + '」已变化，请重新比较');
        }
        await preflight();
      }
      const rebuild = plans.find((_, index) => rebuilds.has(index))?.target.mysql;
      current = undefined;
      if (rebuild) await prepareMysqlStructureRebuild(context, rebuild.document, rebuild.mode);
      for (const [index, plan] of plans.entries()) {
        if (plan.mysqlCreation || plan.renames.length) continue;
        current = index;
        currentPlan = plan;
        const { tableIndex } = rows[index];
        const swaps = plan.changes.filter(isCrossEngineMysqlForeignReplacement);
        if (swaps.length && plan.sql.length !== 2) throw Error('无法确认外键切换的两条 ALTER');
        const execute = () => structureTaskQuery<ResultSetHeader>(context, plan.sql[0], () => {
          submitting();
          rows[index] = { tableIndex, stage: 'submitted', warnings: null };
          progress?.(rows, false);
        });
        if (plan.mysqlColumns.length) {
          const tableId = plan.target.mysqlNativeColumnTableId;
          const reorder = plan.mysqlColumns.some(change => change.kind === 'reorder-columns');
          if (!tableId || plan.sql.length !== 1) throw Error('无法确认目标表的原生字段变更计划');
          await applyCrossEngineMysqlColumns(context, { ...scope.target, table: plan.pair.target }, tableId, plan.mysqlColumns, async () => {
            const { rows: reply } = await execute();
            rows[index].warnings = reply.warningStatus;
            if (reply.warningStatus !== 0) throw new CrossEngineStructureReadbackError('目标字段变更返回未核对的警告');
          });
          const changes = reorder ? { ...emptyResult, reorderedColumns: true as const } : { ...emptyResult, droppedColumns: plan.mysqlColumns.length };
          rows[index] = { tableIndex, changes, stage: 'verified', warnings: 0 };
          progress?.(rows, false);
          continue;
        }
        const { rows: reply } = await execute();
        rows[index].warnings = reply.warningStatus;
        if (rebuilds.has(index) && reply.warningStatus !== 0) {
          const warnings = await structureTaskQuery<{ Code: number }[]>(context, 'SHOW WARNINGS LIMIT 10');
          const codes = [...new Set(warnings.rows.map(warning => warning.Code).filter(Number.isInteger))];
          throw new CrossEngineStructureReadbackError('目标表重建返回未核对的警告' + (codes.length ? '（' + codes.join('、') + '）' : ''));
        }
        const tableTarget = { ...scope.target, table: plan.pair.target };
        const readAfter = () => readMysqlCatalogue(context, scope.target, plan.pair.target, undefined, true);
        if (swaps.length) {
          await verifyMysqlForeignSwap(context, tableTarget, plan.target, await readAfter(), swaps);
          context.checkCancelled();
          const { rows: restored } = await structureTaskQuery<ResultSetHeader>(context, plan.sql[1]);
          rows[index].warnings = restored.warningStatus;
          if (restored.warningStatus !== 0) throw new CrossEngineStructureReadbackError('恢复原外键名称返回未核对的警告');
        }
        const after = await readAfter();
        await verifyMysqlForeignChanges(context, tableTarget, after, plan.changes);
        const changes = verifyStructureChanges(plan.pair, plan.source, plan.target, after, plan.changes);
        const predicates = plan.changes.flatMap(change => change.kind === 'generation' ?
          [`NOT (${identifier(change.target)} <=> (${change.generation.expression}))`] : []);
        if (predicates.length) {
          const { rows: mismatches } = await structureTaskQuery<unknown[]>(context,
            'SELECT 1 FROM ' + relationSql(plan.pair) + ' WHERE ' + predicates.join(' OR ') + ' LIMIT 1');
          if (mismatches.length) throw new CrossEngineStructureReadbackError('目标生成字段的计算值与预览不一致');
        }
        rows[index] = { tableIndex, changes, stage: 'verified', warnings: reply.warningStatus };
        progress?.(rows, false);
      }
      // 其它表仍按预览中的旧列名建立外键。改名最后执行，每张表只发送一条原生 ALTER。
      for (const [index, plan] of plans.entries()) {
        if (!plan.renames.length) continue;
        current = index;
        currentPlan = plan;
        const { tableIndex } = rows[index], tableId = plan.target.mysqlNativeColumnTableId;
        if (!tableId || plan.renames.length !== 1) throw Error('无法确认目标表的原生改名计划');
        await applyCrossEngineMysqlColumns(context, { ...scope.target, table: plan.pair.target }, tableId, plan.mysqlColumns, async () => {
          const { rows: reply } = await structureTaskQuery<ResultSetHeader>(context, plan.renames[0], () => {
            submitting();
            rows[index] = { tableIndex, stage: 'submitted', warnings: null };
            progress?.(rows, false);
          });
          rows[index].warnings = reply.warningStatus;
          if (reply.warningStatus !== 0) throw new CrossEngineStructureReadbackError('目标字段改名返回未核对的警告');
        });
        rows[index] = { tableIndex, changes: { ...emptyResult, renamedColumns: plan.mysqlColumns.length },
          stage: 'verified', warnings: 0 };
        progress?.(rows, false);
      }
      current = undefined;
      result.outcome = 'verified';
    });
  } catch (reason) {
    const { reason: message, rejected } = structureBatchError(reason, currentPlan?.changes, context.managed.status.dialect);
    const row = current === undefined ? undefined : rows[current];
    const serverRejected = rejected && row?.warnings === null;
    if (current !== undefined && row?.stage === 'submitted') {
      rows[current] = { tableIndex: row.tableIndex, stage: serverRejected ? 'rejected' : 'unverified', warnings: row.warnings };
    }
    if (result.outcome !== 'verified')
      result.outcome = rows.some(item => item.stage !== 'not-sent') ? 'incomplete' : 'not-sent';
    const unverified = row?.stage === 'submitted' && !serverRejected;
    const swaps = unverified ? currentPlan?.changes.filter(isCrossEngineMysqlForeignReplacement) : undefined;
    result.stopped = { tableIndex: row?.tableIndex, reason: swaps?.length ?
      '外键切换结果待核对。请重新比较实际结构并检查 ' +
        swaps.map(change => identifier(change.target) + ' 与 ' + identifier(change.mysqlReplacement.temporaryName)).join('、') :
      unverified ? message + '，请重新比较实际结构' : message };
  } finally {
    // 独立会话关闭也会释放写锁。终态事件保留已逐表回读的事实。
    await unlockMysql().catch(() => undefined);
    progress?.(rows, true);
  }
  return result;
}
