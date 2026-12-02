import type { TableColumnDefinition, TableDefinitionContext } from '../shared/tableColumnPatches';
import { sameTableEncodingPair, validateTableEncodingPair, type TableEncodingPair } from '../shared/tableDefaultEncoding';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { stringLiteral } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { columnEncodingAttributes, readTableDefaultEncodingTail, tableDefaultEncodingClause } from './tableDefaultEncodingSql';

export const isMysql0900Collation = (collation: string) => collation.startsWith('utf8mb4_') && collation.includes('_0900_');

/** MariaDB 的 MySQL 0900 名称可能指向 UCA 14。跨系列替代选项使用目标目录可回读的原生名称。 */
export function schemaNativeCollations(candidates: readonly TableEncodingPair[], dialect: TableDefinitionContext['dialect']): TableEncodingPair[] {
  return candidates.filter(pair => !(dialect === 'mariadb' && isMysql0900Collation(pair.collation)));
}

/** 字符集由源定义给定，替代项只在该字符集范围内选择。 */
export function schemaCollationsForCharset(candidates: readonly TableEncodingPair[], source: TableEncodingPair, current?: TableEncodingPair): string[] {
  return candidates.filter(pair => pair.charset === source.charset && (!current || !sameTableEncodingPair(pair, current))).map(pair => pair.collation);
}

/** 同名的 0900 跨系列不能视为等价，要求明确确认目标原生排序规则。 */
export function schemaCollationChoices(source: TableEncodingPair, candidates: string[] | undefined, crossFamily: boolean) {
  return candidates?.length && (crossFamily && isMysql0900Collation(source.collation) || !candidates.includes(source.collation)) ?
    { source, targets: candidates } : undefined;
}

/** 只接受快照目录证明的原生候选。选择替代项时始终保持源字符集。 */
export function planSchemaEncoding(source: TableEncodingPair, candidates: string[] | undefined,
  { requireCatalog, crossFamily }: { requireCatalog: boolean; crossFamily: boolean }, selected?: string): TableEncodingPair {
  const choices = requireCatalog ? schemaCollationChoices(source, candidates, crossFamily) : undefined;
  if (choices && (!selected || !choices.targets.includes(selected))) throw Error('请选择目标服务器同字符集下的已核对排序规则');
  if (!choices && selected) throw Error('当前比较没有可选的排序规则替代项，请重新比较');
  if (requireCatalog && !candidates?.includes(selected ?? source.collation)) throw Error('目标目录未确认源字符集及可用排序规则');
  return { charset: source.charset, collation: selected ?? source.collation };
}

/** SHOW 的名字与实际目录一致后，才把该组选项从表尾分离并生成明确的完整配对。 */
export function schemaTableDefaultEncoding(tail: string, snapshot: SchemaComparisonSnapshot) {
  const read = readTableDefaultEncodingTail(tail, snapshot.context);
  const reasons = [...read.reasons];
  if (!read.charset || read.charset !== snapshot.tableEncoding.charset ||
      read.collation !== undefined && read.collation !== snapshot.tableEncoding.collation)
    reasons.push('表默认字符集或排序规则的原定义与目录不一致');
  let clause: string | undefined;
  try { clause = tableDefaultEncodingClause(snapshot.tableEncoding); }
  catch { reasons.push('缺少可确认的表默认字符集及排序规则'); }
  return { clause, reasons, withoutEncoding: reasons.length ? tail : read.withoutEncoding };
}

/** 与表默认编码同批重述字段时，显式固定该列的真实编码，避免 DDL 把它解释为新的表默认值。 */
export function schemaColumnWithExplicitEncoding(column: TableColumnDefinition, snapshot: SchemaComparisonSnapshot): string {
  const found = snapshot.encodings.find(item => item.name === column.name);
  if (!found) throw Error('缺少字段实际编码，不能与表默认编码同批同步');
  if (found.charset === null && found.collation === null || snapshot.context.dialect === 'mysql' && /^JSON\b/i.test(column.type.raw)) return column.raw.trim();
  const pair = validateTableEncodingPair({ charset: found.charset ?? '', collation: found.collation ?? '' });
  const explicit = columnEncodingAttributes(column, snapshot.context);
  if (explicit.charset !== undefined && explicit.charset !== pair.charset || explicit.collation !== undefined && explicit.collation !== pair.collation)
    throw Error('字段编码原文与目录不一致');
  let raw = column.raw;
  for (const item of column.attributes.filter(item => item.kind === 'charset' || item.kind === 'collation').reverse())
    raw = raw.slice(0, item.range.start - column.range.start) + raw.slice(item.range.end - column.range.start);
  const end = column.type.range.end - column.range.start;
  return (raw.slice(0, end) + ' CHARACTER SET ' + pair.charset + ' COLLATE ' + pair.collation + raw.slice(end)).trim();
}

/** 运行中的自增计数不作为结构选项；其它原始值和专用 DDL 边界继续保留。 */
export function schemaTableOptionsSignature(tail: string, context: TableDefinitionContext): { signature: string; unsupported: boolean } {
  const tokens = tableDefinitionTokens(tail, context), values: string[][] = [];
  let unsupported = false;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === 'word' && token.value.toUpperCase() === 'AUTO_INCREMENT' &&
        tokens[i + 1]?.value === '=' && /^\d+$/.test(tokens[i + 2]?.value ?? '')) { i += 2; continue; }
    if (token.kind === 'executable' || token.kind === 'word' && ['PARTITION', 'VERSIONING'].includes(token.value.toUpperCase())) unsupported = true;
    values.push([token.kind, token.value]);
  }
  return { signature: JSON.stringify(values), unsupported };
}

/** 用实际目录核对 SHOW CREATE 中的注释文字，禁止把转码或截断作为成功。 */
export async function schemaTableCommentValue(context: StructureTaskContext, target: SchemaComparisonSnapshot): Promise<string> {
  const literal = (name: string) => stringLiteral(name, target.context.mode.noBackslashEscapes);
  const { rows } = await structureTaskQuery<{ comment: unknown }[]>(context,
    'SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES WHERE TABLE_TYPE = \'BASE TABLE\' AND BINARY TABLE_SCHEMA = BINARY ' +
    literal(target.target.database) + ' AND BINARY TABLE_NAME = BINARY ' + literal(target.target.table) + ' LIMIT 2');
  if (rows.length !== 1 || typeof rows[0].comment !== 'string') throw Error('无法从目标目录准确读取表注释');
  return rows[0].comment;
}
