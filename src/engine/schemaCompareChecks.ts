import type { SchemaCompareDifference, SchemaComparePreview } from '../shared/schemaCompare';
import type { TableCheckChange } from '../shared/tableChecks';
import type { TableColumnDefinitionDocument, TableDefinitionContext } from '../shared/tableColumnPatches';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { assertStructureDefinitionUnchanged, structureDocumentOf, type StructureColumnEncoding, type StructureTaskContext } from './structureDefinition';
import { assertTableCheckExpression, readTableCheckDefinition, tableCheckVersionCapabilities, type TableCheckDefinitionRead } from './tableCheckDefinition';
import { readTableChecks } from './tableCheckRead';
import { planTableCheckChange, tableCheckAddClause, tableCheckDropClause, tableCheckEnforcementClause } from './tableCheckPlan';
import { portableTransferExpression } from './mysqlTransferPortableTable';
import { usesPortableSchemaDefinitions } from './schemaComparePortable';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { identifier, stringLiteral } from './sql';

type CheckChange = NonNullable<SchemaComparePreview['statements'][number]['checkChange']>;

function selectedCheck(read: TableCheckDefinitionRead, name: string) {
  const parsed = read.checks.find(check => check.name === name && check.location === 'table' && !check.opaqueReasons.length);
  return parsed && parsed.enforced !== null ? { name, expression: parsed.expression, enforced: parsed.enforced } : undefined;
}

/** 保留运算结构，按目标会话重新编码字段名和字面量。只接受已有的跨系列表达式范围。 */
export function portableSchemaCheckExpression(expression: string, source: TableColumnDefinitionDocument,
  encodings: readonly StructureColumnEncoding[], target: TableDefinitionContext, targetMode = '') {
  assertTableCheckExpression(expression, source.context);
  if (!portableTransferExpression(expression, source.context)) throw Error('CHECK 表达式使用了无法跨系列核对的语法或函数');
  const columns = new Map(source.columns.map(column => [column.name.toLowerCase(), column.name]));
  const tokens = tableDefinitionTokens(expression, source.context);
  if (tokens.some(token => token.kind === 'string')) {
    // MySQL 会在 SHOW 中补出 _utf8mb4，MariaDB 直接重放带前缀的非 ASCII 值会改变内容。
    // 仅在简单比较中依赖已核对的字段排序规则，使用规范 utf8mb4 会话重建无前缀字面量。
    const parts = tokens.filter(token => token.kind !== 'symbol' || !['(', ')'].includes(token.value));
    const field = parts[0], value = parts.at(-1);
    const name = field && ['word', 'identifier'].includes(field.kind) ? columns.get(field.value.toLowerCase()) : undefined;
    const encoding = encodings.find(item => item.name === name);
    const introducer = parts.at(-2);
    const explicitUtf8 = introducer?.kind === 'word' && introducer.value.toLowerCase() === '_utf8mb4' && source.context.dialect === 'mysql';
    const operatorTokens = parts.slice(1, explicitUtf8 ? -2 : -1);
    const operator = operatorTokens.map(token => token.value).join('');
    if (!name || value?.kind !== 'string' || tokens.indexOf(value) - tokens.indexOf(field) + 1 !== parts.length ||
        !operatorTokens.every(token => token.kind === 'symbol') || !['=', '<>'].includes(operator) ||
        !(encoding?.charset === 'utf8mb4' && encoding.collation === 'utf8mb4_bin' ||
          encoding?.charset === 'ascii' && encoding.collation === 'ascii_bin' && /^[\x00-\x7f]*$/.test(value.value)) ||
        /[^\u0000-\uFFFF]/u.test(value.value) || explicitUtf8 && value.value.includes('????'))
      throw Error('CHECK 文本须为已核对的二进制排序规则字段与普通字符串的直接比较');
    if (value.value === '' && targetMode.split(',').includes('EMPTY_STRING_IS_NULL'))
      throw Error('目标 SQL 模式会把 CHECK 中的空字符串解释为 NULL');
    const sql = `${identifier(name)} ${operator} ${stringLiteral(value.value, target.mode.noBackslashEscapes)}`;
    return { ...assertTableCheckExpression(sql, target), references: [name] };
  }
  const references = new Set<string>();
  let sql = '', cursor = 0;
  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'identifier' && token.kind !== 'word') continue;
    const next = tokens[index + 1];
    const call = next?.kind === 'symbol' && next.value === '(';
    const column = !call && columns.get(token.value.toLowerCase());
    if (!column) {
      if (token.kind === 'identifier') throw Error('无法定位 CHECK 引用的字段「' + token.value + '」');
      continue;
    }
    references.add(column);
    sql += expression.slice(cursor, token.start) + identifier(column);
    cursor = token.end;
  }
  sql += expression.slice(cursor);
  return { ...assertTableCheckExpression(sql, target), references: [...references] };
}

/** 表级 CHECK 只能用准确的现有名称定位，表达式与生效状态来自同一份可信源定义。 */
export function planSchemaCheck(row: SchemaCompareDifference, source: TableCheckDefinitionRead, target: TableCheckDefinitionRead,
  dialect: TableDefinitionContext['dialect'], version: string, project?: (expression: string) => string): { change: CheckChange; clause: string; disables: boolean } {
  if (!tableCheckVersionCapabilities(dialect, version).writable || source.coverage !== 'complete' || target.coverage !== 'complete')
    throw Error('当前版本或目录尚不能证明 CHECK 约束可以同步');
  const before = selectedCheck(target, row.name), selected = selectedCheck(source, row.name);
  const next = selected && project ? { ...selected, expression: project(selected.expression) } : selected;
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
  const checks = await readTableChecks(context, target.target, { allowMacMode2: true });
  assertStructureDefinitionUnchanged({ ...target, originalMode: target.normalizedMode }, checks);
  if (!checks.writable) throw Error('目标 CHECK 定义、目录或检查能力未能完整核对');
  return checks;
}

/** 使用目标真实目录引用重生成所选语句；词法预览不能充当写入权限或命名空间证明。 */
export async function assertSchemaCheckPlans(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const statements = preview.statements.filter(statement => statement.checkChange);
  if (!statements.length) return;
  const sourceDoc = structureDocumentOf(source);
  const draft = readTableCheckDefinition(sourceDoc, source.serverVersion);
  const read = await readSchemaChecks(context, target);
  const portableDefinitions = usesPortableSchemaDefinitions(source, target);
  for (const statement of statements) {
    const selected = selectedCheck(draft, statement.name);
    const next = selected && portableDefinitions ? { ...selected,
      expression: portableSchemaCheckExpression(selected.expression, sourceDoc, source.encodings, target.context, target.normalizedMode).sql } : selected;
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
