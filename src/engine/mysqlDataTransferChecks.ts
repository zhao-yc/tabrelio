import type { TableColumnDefinitionDocument, TableDefinitionContext } from '../shared/tableColumnPatches';
import type { TableCheckTarget } from '../shared/tableChecks';
import { isPortableMariaExpression, matchesTransferCatalogExpression } from './tableGeneratedColumnCatalog';
import type { StructureTaskContext } from './structureDefinition';
import { assertTableCheckExpression, readTableCheckDefinition, type ParsedTableCheck } from './tableCheckDefinition';
import { readTableCheckCatalog } from './tableCheckRead';
import { tableDefinitionTokens } from './tableColumnDefinition';

export interface TransferCheck {
  name: string; sql: string; key: string; enforced: boolean; column?: string;
}

const supplementary = /[^\u0000-\uFFFF]/u;
const toLegacyDisplay = (sql: string) => sql.replace(/[^\u0000-\uFFFF]/gu, '????');

/** MySQL 的 CHECK_CLAUSE 保留转义后的 UTF-8 字节。仅在转码可逆且与 SHOW 的降级字面量一致时恢复。 */
function recoverMysqlCheckExpression(show: string, catalog: string, context: TableDefinitionContext): string | undefined {
  if (!show.includes('????')) return;
  let escaped: string;
  try { escaped = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(catalog, 'latin1')); }
  catch { return; }
  if (Buffer.from(escaped, 'utf8').toString('latin1') !== catalog) return;
  const sql = escaped.replace(/\\([\\'])/g, '$1');
  if (sql.replace(/[\\']/g, char => '\\' + char) !== escaped || !supplementary.test(sql) || toLegacyDisplay(sql) !== show.trim()) return;
  if (tableDefinitionTokens(sql, context).some(token => token.kind !== 'string' && supplementary.test(token.value))) return;
  return assertTableCheckExpression(sql, context).sql;
}

/** SHOW 与目录共同确认 SQL、名称及启用状态，两个目录显示方式的已知差异按方言核对。 */
export async function readTransferChecks(context: StructureTaskContext, target: TableCheckTarget,
  document: TableColumnDefinitionDocument, version: string): Promise<{ parsed: ParsedTableCheck; check: TransferCheck }[]> {
  const { checks, coverage } = readTableCheckDefinition(document, version);
  const mismatch = '表 ' + target.table + ' 的 CHECK 目录与完整定义不一致';
  if (coverage !== 'complete') throw Error(mismatch);
  if (!checks.length) return [];
  const dialect = document.context.dialect;
  const { clauses, checkRows } = await readTableCheckCatalog(context, target, dialect);
  if (clauses.length !== checks.length) throw Error(mismatch);
  const remaining = new Set(clauses);
  return checks.map(parsed => {
    const sql = parsed.expression;
    const { key } = assertTableCheckExpression(sql, document.context);
    if (dialect === 'mariadb' && !isPortableMariaExpression(tableDefinitionTokens(sql, document.context)))
      throw Error('CHECK 约束「' + (parsed.name ?? parsed.columnName) + '」依赖无法验证的表达式');
    const name = parsed.name ?? parsed.columnName;
    // MariaDB 的 CHECK_CLAUSE 使用三字节 UTF-8，四字节字符在目录中显示为四个问号。
    // 保留 SHOW 的实际字符，目标也必须以完整 SHOW 表达式回读一致。
    const catalogSql = dialect === 'mariadb' ? toLegacyDisplay(sql) : sql;
    const catalogKey = catalogSql === sql ? key : assertTableCheckExpression(catalogSql, document.context).key;
    const matches = [...remaining].flatMap(row => {
      if (name !== undefined && row.name !== name) return [];
      const expression = row.expression as string;
      const verified = matchesTransferCatalogExpression(catalogSql, catalogKey, expression, document.context) ? sql :
        dialect === 'mysql' && recoverMysqlCheckExpression(sql, expression, document.context);
      return verified ? [{ row, expression: verified }] : [];
    });
    if (matches.length !== 1) throw Error(mismatch);
    const [{ row, expression }] = matches;
    const enforced = checkRows.find(item => item.name === row.name)?.enforced;
    if (parsed.enforced === null || (dialect === 'mysql' && enforced !== (parsed.enforced ? 'YES' : 'NO')))
      throw Error(mismatch);
    remaining.delete(row);
    return { parsed, check: { name: row.name as string, sql: expression,
      key: expression === sql ? key : assertTableCheckExpression(expression, document.context).key, enforced: parsed.enforced,
      ...(parsed.columnName === undefined ? {} : { column: parsed.columnName }) } };
  });
}
