import type { MysqlDataTransferCollationChoices, MysqlDataTransferCollationMapping } from '../shared/mysqlDataTransfer';
import type { TableEncodingPair } from '../shared/tableDefaultEncoding';
import type { TransferTable } from './mysqlDataTransfer';
import type { TransferParentProof } from './mysqlDataTransferParents';
import { portableTransferEncoding } from './mysqlTransferPortableTable';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { tableDefaultEncodingClause } from './tableDefaultEncodingSql';

export const transferEncodingKey = ({ charset, collation }: TableEncodingPair) => charset + '/' + collation;
const mappingKey = (mapping: MysqlDataTransferCollationMapping) => transferEncodingKey({ charset: mapping.charset, collation: mapping.sourceCollation });

/** 每个源配对覆盖整批同编码的表默认值和字段，保持关联文本外键的编码配对。 */
export function planTransferCollations(tables: readonly TransferTable[], candidates: readonly TableEncodingPair[],
  mappings: readonly MysqlDataTransferCollationMapping[], viewEncodings: readonly TableEncodingPair[] = []) {
  const sources = new Map<string, TableEncodingPair>(), targets = new Map<string, string[]>();
  for (const table of tables) {
    if (!table.requiredEncodings?.length) throw Error('无法核对跨系列建表所需的来源编码');
    for (const pair of table.requiredEncodings) sources.set(transferEncodingKey(pair), pair);
  }
  for (const pair of viewEncodings) sources.set(transferEncodingKey(pair), pair);
  for (const pair of candidates) {
    const names = targets.get(pair.charset) ?? [];
    names.push(pair.collation);
    targets.set(pair.charset, names);
  }
  const selected = new Map<string, string>();
  for (const mapping of mappings) {
    const key = mappingKey(mapping);
    if (!sources.has(key)) throw Error('源排序规则「' + mapping.sourceCollation + '」已不用于所选表，请更新映射');
    if (!targets.get(mapping.charset)?.includes(mapping.targetCollation))
      throw Error('目标目录中找不到字符集「' + mapping.charset + '」的排序规则「' + mapping.targetCollation + '」');
    selected.set(key, mapping.targetCollation);
  }
  const choices = new Map<string, MysqlDataTransferCollationChoices>();
  let pending = false;
  for (const [key, pair] of sources) {
    const names = targets.get(pair.charset);
    if (!names?.length) throw Error('目标服务器没有与源字符集「' + pair.charset + '」兼容的排序规则');
    const required = !portableTransferEncoding(pair) || !names.includes(pair.collation);
    if (required && !selected.has(key)) pending = true;
    const group = choices.get(pair.charset) ?? { charset: pair.charset, sources: [], targets: names };
    group.sources.push({ collation: pair.collation, required });
    choices.set(pair.charset, group);
  }
  return { choices: [...choices.values()], pending, selected };
}

/** 仅替换解析时显式写入的编码片段，字段类型、默认值及表达式原文继续沿用来源。 */
export function projectTransferCollations(table: TransferTable, mappings: ReadonlyMap<string, string>): TransferTable {
  const definition = table.portableDefinition;
  if (!definition || !('key' in definition)) throw Error('缺少可核对的跨系列定义');
  const project = (pair: TableEncodingPair) => ({ ...pair, collation: mappings.get(transferEncodingKey(pair)) ?? pair.collation });
  const tableEncoding = project(definition.tableEncoding);
  const items = [...table.items];
  const encodings = definition.encodings.map(encoding => {
    if (encoding.charset === null || encoding.collation === null) return encoding;
    const { collation } = project({ charset: encoding.charset, collation: encoding.collation });
    if (collation === encoding.collation) return encoding;
    const i = definition.columnItems.find(item => item.name === encoding.name)?.index;
    if (i === undefined) throw Error('缺少字段「' + encoding.name + '」的建表片段');
    const tokens = tableDefinitionTokens(items[i], table.context);
    const word = (index: number, value: string) => tokens[index]?.kind === 'word' && tokens[index].value.toUpperCase() === value;
    const start = tokens.findIndex((_, pos) => word(pos, 'CHARACTER') && word(pos + 1, 'SET') && word(pos + 3, 'COLLATE'));
    const value = tokens[start + 4];
    if (start < 0 || tokens[start + 2]?.value !== encoding.charset || value?.kind !== 'word' || value.value !== encoding.collation)
      throw Error('无法核对字段「' + encoding.name + '」的排序规则片段');
    items[i] = items[i].slice(0, value.start) + collation + items[i].slice(value.end);
    return { ...encoding, collation };
  });
  if (table.options.at(-1) !== tableDefaultEncodingClause(definition.tableEncoding))
    throw Error('无法核对表「' + table.name + '」的默认排序规则片段');
  const options = [...table.options.slice(0, -1), tableDefaultEncodingClause(tableEncoding)];
  return { ...table, items, options, requiredEncodings: table.requiredEncodings?.map(project),
    portableDefinition: { ...definition, tableEncoding, encodings } };
}

/** 已有父表要符合新表的目标排序规则，不能以来源的排序规则证明异构引用可用。 */
export function projectTransferParentCollations(parents: readonly TransferParentProof[], mappings: ReadonlyMap<string, string>): TransferParentProof[] {
  return parents.map(parent => ({ ...parent, columns: parent.columns.map(column => ({
    ...column, collation: column.charset && column.collation ?
      mappings.get(transferEncodingKey({ charset: column.charset, collation: column.collation })) ?? column.collation : column.collation,
  })) }));
}
