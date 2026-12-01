import type { SchemaCompareDifference, SchemaComparePreview } from '../shared/schemaCompare';
import type { TableCheckChange } from '../shared/tableChecks';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { assertStructureDefinitionUnchanged, structureDocumentOf, type StructureTaskContext } from './structureDefinition';
import { readTableCheckDefinition, tableCheckVersionCapabilities, type TableCheckDefinitionRead } from './tableCheckDefinition';
import { readTableChecks } from './tableCheckRead';
import { planTableCheckChange, tableCheckAddClause, tableCheckDropClause, tableCheckEnforcementClause } from './tableCheckPlan';

type CheckChange = NonNullable<SchemaComparePreview['statements'][number]['checkChange']>;

function selectedCheck(read: TableCheckDefinitionRead, name: string) {
  const parsed = read.checks.find(check => check.name === name && check.location === 'table' && !check.opaqueReasons.length);
  return parsed && parsed.enforced !== null ? { name, expression: parsed.expression, enforced: parsed.enforced } : undefined;
}

/** 表级 CHECK 只能用准确的现有名称定位，表达式与生效状态来自同一份可信源定义。 */
export function planSchemaCheck(row: SchemaCompareDifference, source: TableCheckDefinitionRead, target: TableCheckDefinitionRead,
  dialect: TableDefinitionContext['dialect'], version: string): { change: CheckChange; clause: string; disables: boolean } {
  if (!tableCheckVersionCapabilities(dialect, version).writable || source.coverage !== 'complete' || target.coverage !== 'complete')
    throw Error('当前版本或目录尚不能证明 CHECK 约束可以同步');
  const before = selectedCheck(target, row.name), next = selectedCheck(source, row.name);
  if (row.status === 'removed' && before && !next)
    return { change: 'drop', clause: tableCheckDropClause(dialect, before.name), disables: true };
  if (!next || dialect === 'mariadb' && !next.enforced)
    throw Error('无法核对源表级 CHECK 或目标不支持所选生效状态');
  if (row.status === 'added' && !before) {
    if (target.checks.some(check => check.name?.toLowerCase() === next.name.toLowerCase()))
      throw Error('目标已存在同名 CHECK，不能按大小写差异重复新增');
    return { change: 'add', clause: tableCheckAddClause(dialect, next), disables: !next.enforced };
  }
  if (row.status === 'changed' && before) {
    if (dialect === 'mysql' && row.changedProperties.length === 1 && row.changedProperties[0] === 'enforced')
      return { change: 'enforcement', clause: tableCheckEnforcementClause(before.name, next.enforced), disables: !next.enforced };
    return { change: 'replace', clause: [tableCheckDropClause(dialect, before.name), tableCheckAddClause(dialect, next)].join(', '),
      disables: !next.enforced };
  }
  throw Error('无法匹配所选表级 CHECK 差异');
}

/** 重用专用 CHECK 目录读取器，绑定准确目标并核对表级约束表达式及生效状态。 */
export async function readSchemaChecks(context: StructureTaskContext, target: SchemaComparisonSnapshot) {
  const checks = await readTableChecks(context, target.target);
  assertStructureDefinitionUnchanged({ ...target, originalMode: target.normalizedMode }, checks);
  if (!checks.writable) throw Error('目标 CHECK 定义、目录或检查能力未能完整核对');
  return checks;
}

/** 使用目标真实目录引用重生成所选语句；词法预览不能充当写入权限或命名空间证明。 */
export async function assertSchemaCheckPlans(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const statements = preview.statements.filter(statement => statement.checkChange);
  if (!statements.length) return;
  const draft = readTableCheckDefinition(structureDocumentOf(source), source.serverVersion);
  const read = await readSchemaChecks(context, target);
  for (const statement of statements) {
    const next = selectedCheck(draft, statement.name);
    const old = [...read.checks.values()].find(({ view, parsed }) => view.name === statement.name && parsed.location === 'table')?.view;
    const op = statement.checkChange;
    let change: TableCheckChange;
    if (op === 'add' && next && !old) change = { op, ...next };
    else if (op === 'drop' && old) change = { op, checkRef: old.checkRef };
    else if (op === 'replace' && old && next) change = { op, checkRef: old.checkRef, ...next };
    else if (op === 'enforcement' && old && next) change = { op, checkRef: old.checkRef, enforced: next.enforced };
    else throw Error('预览的 CHECK 无法与目标真实目录对应，未发送 ALTER');
    if (planTableCheckChange({ ...read, target: target.target }, change).sql !== statement.sql)
      throw Error('CHECK 定义或生成规则已变化，未发送 ALTER');
  }
}
