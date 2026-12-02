import type { SchemaCompareDifference, SchemaComparePreview } from '../shared/schemaCompare';
import type { TableColumnDefinition, TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { portableSchemaColumn, portableSchemaColumnType, usesPortableSchemaDefinitions } from './schemaComparePortable';
import { portableTransferExpression } from './mysqlTransferPortableTable';
import { identifier, stringLiteral } from './sql';
import { assertTableCheckExpression } from './tableCheckDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { isPortableMariaExpression } from './tableGeneratedColumnCatalog';
import { typeSql } from './tableColumnPatchSql';
import { sameStructureFragment, structureDocumentOf } from './structureDefinition';

export const isSchemaGeneratedColumn = (column: TableColumnDefinition | undefined): boolean =>
  !!column?.attributes.some(attribute => attribute.kind === 'generated');

/** 目录与 SHOW 已互证。目标定义只重建公共表达式及实际字段编码，避免重放方言专有片段。 */
export function portableSchemaGeneratedColumn(column: TableColumnDefinition, snapshot: SchemaComparisonSnapshot,
  document: TableColumnDefinitionDocument) {
  const generation = snapshot.generatedColumns?.find(item => item.name === column.name);
  const columnType = portableSchemaColumnType(column, snapshot);
  if (!generation || !columnType || column.comment?.includes('\0') || column.attributes.some(attribute =>
    !['generated', 'charset', 'collation', 'nullable', 'comment'].includes(attribute.kind))) return;
  const { expression, storage } = generation;
  if (!portableTransferExpression(expression, snapshot.context)) return;
  const tokens = tableDefinitionTokens(expression, snapshot.context);
  // 按目标重建生成式时不重放带字符集的字面量或依赖 div_precision_increment 的除法。
  if (tokens.some(token => token.kind === 'string' || token.kind === 'symbol' && token.value === '/' ||
    token.kind === 'word' && token.value.toUpperCase() === 'DIV')) return;
  const names = new Map(document.columns.map(item => [item.name.toLowerCase(), item.name]));
  let sql = '', cursor = 0;
  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'identifier' && token.kind !== 'word') continue;
    const previous = tokens[index - 1];
    // 两端 SHOW 分别输出中缀 MOD 和 %。只归一化中缀运算，保留 MOD(...) 函数及引用字段。
    const remainder = token.kind === 'word' && token.value.toUpperCase() === 'MOD' && previous &&
      (previous.kind === 'number' || previous.kind === 'identifier' || previous.kind === 'word' && names.has(previous.value.toLowerCase()) ||
        previous.kind === 'symbol' && previous.value === ')');
    if (remainder) {
      sql += expression.slice(cursor, token.start) + '%';
      cursor = token.end;
      continue;
    }
    const next = tokens[index + 1];
    if (next?.kind === 'symbol' && next.value === '(') continue;
    const name = names.get(token.value.toLowerCase());
    if (name === undefined) {
      if (token.kind === 'identifier') return;
      continue;
    }
    sql += expression.slice(cursor, token.start) + identifier(name);
    cursor = token.end;
  }
  sql += expression.slice(cursor);
  const { key } = assertTableCheckExpression(sql, snapshot.context);
  const { type, charset, collation, nullable } = columnType;
  return {
    properties: { ...columnType, comment: column.comment ?? '', generation: { key, storage } },
    definition(noBackslashEscapes: boolean, currentType?: string) {
      // 修改已有列时保留目标的原类型拼写及整数显示宽度。
      return [identifier(column.name), currentType ?? typeSql(type, noBackslashEscapes),
        charset ? `CHARACTER SET ${charset} COLLATE ${collation}` : '',
        `GENERATED ALWAYS AS (\n${sql}\n) ${storage}`, nullable ? '' : 'NOT NULL',
        column.comment ? 'COMMENT ' + stringLiteral(column.comment, noBackslashEscapes) : ''].filter(Boolean).join(' ');
    },
  };
}

/** 原表达式和存储种类由独立目录核对，已有列不切换生成属性、编码或存储种类。 */
export function schemaGeneratedColumnReasons(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  row: SchemaCompareDifference, column: TableColumnDefinition, current: TableColumnDefinition | undefined): string[] {
  const next = source.generatedColumns?.find(item => item.name === row.name);
  const before = target.generatedColumns?.find(item => item.name === row.name);
  if (!isSchemaGeneratedColumn(column) || current && !isSchemaGeneratedColumn(current))
    return ['普通字段与生成字段之间的转换无法保留原存储语义'];
  if (!next || !target.generatedColumns || current && !before) return ['无法用生成列表达式及存储方式目录核对定义'];
  if (usesPortableSchemaDefinitions(source, target)) {
    const left = source.normalizedMode.split(','), right = target.normalizedMode.split(',');
    if ([...left, ...right].some(mode => ['ORACLE', 'MSSQL', 'DB2', 'MAXDB', 'POSTGRESQL'].includes(mode)) ||
        ['NO_UNSIGNED_SUBTRACTION', 'PAD_CHAR_TO_FULL_LENGTH', 'HIGH_NOT_PRECEDENCE', 'ERROR_FOR_DIVISION_BY_ZERO']
          .some(mode => left.includes(mode) !== right.includes(mode)))
      return ['两侧生成列的求值 SQL 模式不同，无法保持表达式语义'];
  }
  const tokens = tableDefinitionTokens(next.expression, source.context);
  if (tokens.some(token => token.kind === 'symbol' && ['.', '@'].includes(token.value)) ||
      source.context.dialect === 'mariadb' && !isPortableMariaExpression(tokens))
    return ['生成列表达式使用了无法核对的限定引用或函数'];
  if ([column, current].some(item => item?.attributes.some(attribute =>
    !['generated', 'charset', 'collation', 'nullable', 'comment'].includes(attribute.kind))))
    return ['生成列含需单独核对的字段属性'];
  if (current && (before?.storage !== next.storage || row.changedProperties.some(property => !['generation', 'comment', 'position'].includes(property))))
    return ['修改生成列须保留存储方式、字段类型、编码和可空性'];
  return [];
}

function references(expression: string, document: TableColumnDefinitionDocument): string[] {
  const names = new Map(document.columns.map(column => [column.name.toLowerCase(), column.name]));
  const found = new Set<string>(), tokens = tableDefinitionTokens(expression, document.context);
  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'identifier' && token.kind !== 'word') continue;
    const next = tokens[index + 1];
    if (next?.kind === 'symbol' && next.value === '(') continue;
    const name = names.get(token.value.toLowerCase());
    if (name !== undefined) found.add(name);
  }
  return [...found];
}

/** 用所选 ALTER 的最终字段定义核对整条生成链，未选的输入仍须与源表达式要求一致。 */
export function schemaGeneratedDependencyBlocks(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  sourceDoc: TableColumnDefinitionDocument, targetDoc: TableColumnDefinitionDocument,
  statements: SchemaComparePreview['statements'], order: readonly string[], targetDefinitions: ReadonlySet<string>): SchemaComparePreview['blocked'] {
  const generated = statements.filter(statement => statement.generatedColumn);
  if (!generated.length) return [];
  const selected = new Set(statements.filter(statement => statement.category === 'columns').map(statement => statement.name));
  const positions = new Map(order.map((name, i) => [name, i]));
  const portableDefinitions = usesPortableSchemaDefinitions(source, target);
  const fromSource = (name: string) => selected.has(name) && !targetDefinitions.has(name);
  const verified = new Set<string>();
  const active = new Set<string>();
  function check(name: string): string | undefined {
    if (verified.has(name)) return;
    if (active.has(name)) return '生成列引用链中存在循环';
    active.add(name);
    const definition = source.generatedColumns?.find(column => column.name === name);
    if (!definition) return '无法核对生成列「' + name + '」的来源表达式';
    if (source.context.dialect === 'mariadb' && !isPortableMariaExpression(tableDefinitionTokens(definition.expression, source.context)))
      return '依赖生成列「' + name + '」使用了无法核对的函数';
    for (const reference of references(definition.expression, sourceDoc)) {
      const before = sourceDoc.columnsByName.get(reference)!;
      const resolved = fromSource(reference) ? source : target;
      const resolvedDoc = resolved === source ? sourceDoc : targetDoc;
      const actual = resolvedDoc.columnsByName.get(reference);
      if (!actual || !positions.has(reference)) return '目标缺少生成列依赖「' + reference + '」，请一并选择该字段';
      const sourceEncoding = source.encodings.find(column => column.name === reference);
      const resolvedEncoding = resolved.encodings.find(column => column.name === reference);
      const computed = isSchemaGeneratedColumn(before);
      const sourceType = portableDefinitions ? portableSchemaColumnType(before, source, sourceEncoding) : undefined;
      const targetType = portableDefinitions ? portableSchemaColumnType(actual, resolved, resolvedEncoding) : undefined;
      const compatibleType = portableDefinitions ? sourceType && targetType && JSON.stringify(sourceType) === JSON.stringify(targetType) :
        sameStructureFragment(before.type.raw, actual.type.raw, source.context) && JSON.stringify(sourceEncoding) === JSON.stringify(resolvedEncoding);
      if (!compatibleType || computed !== isSchemaGeneratedColumn(actual) || portableDefinitions && !computed &&
          (!portableSchemaColumn(before, source, sourceEncoding) || !portableSchemaColumn(actual, resolved, resolvedEncoding)))
        return '生成列依赖「' + reference + '」的类型、编码或生成属性不同，请先同步该字段';
      if (isSchemaGeneratedColumn(before)) {
        const sourceGeneration = source.generatedColumns?.find(column => column.name === reference);
        const resolvedGeneration = resolved.generatedColumns?.find(column => column.name === reference);
        const sourceKey = portableDefinitions ? portableSchemaGeneratedColumn(before, source, sourceDoc)?.properties.generation.key : sourceGeneration?.key;
        const resolvedKey = portableDefinitions ? portableSchemaGeneratedColumn(actual, resolved, resolvedDoc)?.properties.generation.key : resolvedGeneration?.key;
        if (!sourceGeneration || !resolvedGeneration || !sourceKey || sourceKey !== resolvedKey ||
            sourceGeneration.storage !== resolvedGeneration.storage)
          return '生成列依赖「' + reference + '」的表达式或存储方式不同，请一并选择该字段';
        if (positions.get(reference)! >= positions.get(name)!) return '依赖的生成列「' + reference + '」须位于「' + name + '」之前';
        const issue = check(reference);
        if (issue) return issue;
      }
    }
    active.delete(name);
    verified.add(name);
  }
  const result: SchemaComparePreview['blocked'] = [];
  for (const { name } of generated) {
    active.clear();
    const issue = check(name);
    if (issue) result.push({ category: 'columns', name, reasons: [issue] });
  }
  for (const column of targetDoc.columns) {
    if (selected.has(column.name) || !isSchemaGeneratedColumn(column) || !positions.has(column.name)) continue;
    const expression = column.attributes.find(attribute => attribute.kind === 'generated')!;
    const misplaced = references(expression.raw, targetDoc).find(name => generated.some(statement => statement.name === name) &&
      positions.get(name)! >= positions.get(column.name)!);
    if (misplaced !== undefined) result.push({ category: 'columns', name: misplaced,
      reasons: ['未选生成列「' + column.name + '」仍须位于其依赖字段之后'] });
  }
  return result;
}

/** 修改表达式会连带重算留在目标表中的生成列。跨库外键保护使用传递闭包。 */
export function schemaGeneratedValueChanges(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  statements: SchemaComparePreview['statements']): Set<string> {
  const affected = new Set(statements.filter(item => item.generatedColumn === 'modify' &&
    source.generatedColumns?.find(column => column.name === item.name)?.key !== target.generatedColumns?.find(column => column.name === item.name)?.key)
    .map(item => item.name.toLowerCase()));
  return schemaGeneratedDependents(target, affected);
}

/** 生成列可引用靠后的普通列，但生成列之间的依赖按字段顺序排列。 */
export function schemaGeneratedDependents(target: SchemaComparisonSnapshot, names: ReadonlySet<string>): Set<string> {
  const affected = new Set(names);
  if (!affected.size) return affected;
  const document = structureDocumentOf(target);
  for (const column of document.columns) {
    const attribute = column.attributes.find(item => item.kind === 'generated');
    if (attribute && references(attribute.raw, document).some(name => affected.has(name.toLowerCase())))
      affected.add(column.name.toLowerCase());
  }
  return affected;
}
