import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { stringLiteral } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';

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
