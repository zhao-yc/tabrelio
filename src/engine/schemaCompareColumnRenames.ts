import { isExactSchemaNumericType, schemaColumnCapacityChange, schemaCompareRenameAttributeChoices, unavailableSchemaCompareColumnPair, type SchemaCompareColumnPair, type SchemaComparePreview, type SchemaCompareRenameSelection, type SchemaCompareResult } from '../shared/schemaCompare';
import { hasUnprovenBinaryDefault, tableColumnDefaultRisks, type TableColumnDefinition, type TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import { portableTransferDefault } from './mysqlTransferPortableTable';
import { readSchemaCompareForeignKeys, type SchemaComparisonSnapshot } from './schemaCompare';
import { schemaForeignKeyRelationKey } from './schemaCompareForeignKeys';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { portableSchemaColumn } from './schemaComparePortable';
import { schemaTableOptionsSignature } from './schemaCompareTableOptions';
import { identifier, qualified } from './sql';
import { structureDocumentOf } from './structureDefinition';
import { editableColumnType, parseTableColumnDefinition, tableDefinitionTokens } from './tableColumnDefinition';
import { modifiedColumnDefinitionSql } from './tableColumnPatchSql';
import { structureTailHasUnknownDependencies } from './tableGeneratedExpressionPlan';

const unproven = '目标表包含尚不能核对的字段依赖，请先处理这些依赖后重新比较。';
type RenameStatement = SchemaComparePreview['statements'][number];

export function schemaCanRenameColumns(target: SchemaComparisonSnapshot): boolean {
  if (!/^(?:8\.[04]\.|10\.11\.|11\.4\.)/.test(target.serverVersion)) return false;
  const document = structureDocumentOf(target);
  const tail = tableDefinitionTokens(document.tail.raw, document.context);
  return !structureTailHasUnknownDependencies(document) && tail.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'ENGINE' &&
    tail[index + 1]?.value === '=' && tail[index + 2]?.value.toUpperCase() === 'INNODB');
}

export function schemaRenameSql(target: SchemaComparisonSnapshot, statements: SchemaComparePreview['statements']): string | undefined {
  const prefix = 'ALTER TABLE ' + qualified(target.target.database, target.target.table) + ' ';
  const document = structureDocumentOf(target);
  const clauses = statements.map(statement => {
    const clause = renameClause(document, statement);
    return clause && statement.sql === prefix + clause + ';' ? clause : undefined;
  });
  if (!clauses.length || clauses.some(clause => !clause)) return;
  // 类型转换使用显式复制算法；仅改名及属性重述维持原位执行。
  if (statements.some(statement => statement.renameChanges?.type)) clauses.push('ALGORITHM=COPY', 'LOCK=SHARED');
  else if (target.context.dialect === 'mysql' || statements.some(statement => statement.renameChanges)) clauses.push('ALGORITHM=INPLACE');
  return prefix + clauses.join(',\n  ') + ';';
}

function renameClause(document: TableColumnDefinitionDocument, { name, renameColumnFrom, renameChanges }: RenameStatement) {
  if (!renameColumnFrom) return;
  const original = identifier(renameColumnFrom);
  if (!renameChanges) return `RENAME COLUMN ${original} TO ${identifier(name)}`;
  const column = document.columnsByName.get(renameColumnFrom);
  if (column) return `CHANGE COLUMN ${original} ${modifiedColumnDefinitionSql(column, { ...renameChanges, name }, document, false).trim()}`;
}

/** 向界面提供可比较的独有字段。按实际类型和有效字符集匹配，避免同步默认值时发生隐式转换。 */
export function schemaRenameFacts(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  rows: SchemaCompareResult['rows']): SchemaCompareResult['renameFacts'] {
  const columns = rows.filter(row => row.category === 'columns');
  const sources = columns.filter(row => row.status === 'added'), targets = columns.filter(row => row.status === 'removed');
  if (!sources.length || !targets.length) return;
  const collect = (snapshot: SchemaComparisonSnapshot, unmatched: typeof columns) => {
    const document = structureDocumentOf(snapshot);
    const encodings = new Map(snapshot.encodings.map(item => [item.name, item]));
    return unmatched.flatMap(({ name }) => {
      const column = document.columnsByName.get(name), encoding = encodings.get(name);
      const metadata = column && encoding && portableSchemaColumn(column, snapshot, encoding);
      if (!metadata || metadata.properties.autoIncrement) return [];
      const properties = metadata.properties;
      const typePatch = isExactSchemaNumericType(properties.type) || properties.type.kind === 'string' ? properties.type : undefined;
      return [{ name, type: JSON.stringify([properties.type, properties.charset]), typePatch,
        encoding: JSON.stringify([properties.charset, properties.collation]), default: JSON.stringify(properties.default),
        nullable: properties.nullable, comment: properties.comment }];
    });
  };
  const left = collect(source, sources), right = collect(target, targets);
  if (left.length && right.length) return { source: left, target: right };
}

/** 批量依赖和回读共用同一组已确认的原列名到新列名映射。 */
export function schemaRenamedColumns(statements: SchemaComparePreview['statements']): Map<string, string> {
  return new Map(statements.flatMap(({ name, renameColumnFrom }) => renameColumnFrom ? [[renameColumnFrom.toLowerCase(), name]] : []));
}

export const schemaRenameRequiresForeignKeyCheck = (target: SchemaComparisonSnapshot, statements: SchemaComparePreview['statements']) =>
  statements.some(statement => statement.renameChanges && (target.context.dialect === 'mysql' || statement.renameChanges.type));

/** MySQL 原位重建和外键列改名同条执行可能只更新目录，子表约束实际失效。 */
export function schemaRenameForeignKeyReason(columns: readonly string[] | undefined, renamed: ReadonlySet<string>, changesType = false) {
  if (!columns) return '无法完整核对外键依赖，请单独执行字段改名';
  if (columns.some(column => renamed.has(column))) return changesType ? '本表配对字段仍有外键依赖，无法同批改名并同步类型' :
    'MySQL 外键字段改名需独立执行，请取消本表附带属性，改名后重新比较';
}

/** 原位改名可保留原生索引和外键，含旧列名的生成、默认、CHECK 等表达式需另行处理。 */
export function schemaColumnRenameDependencyReason(target: SchemaComparisonSnapshot, names: ReadonlySet<string>) {
  const right = structureDocumentOf(target);
  const matches = (raw: string) => tableDefinitionTokens(raw, right.context).some(token => token.kind === 'executable' ||
    (token.kind === 'identifier' || token.kind === 'word') && names.has(token.value.toLowerCase()));
  const indexes = readSchemaCompareIndexes(right).indexes;
  const keys = readSchemaCompareForeignKeys(target, right);
  const tracked = new Set([...indexes, ...keys.foreignKeys].map(item => item.range.start));
  const dependency = !keys.complete || right.columns.some(column => column.attributes.some(attribute => attribute.kind === 'opaque' ||
    (attribute.kind === 'generated' || attribute.kind === 'check' || attribute.kind === 'default' && ['expression', 'opaque'].includes(column.default.kind)) && matches(attribute.raw))) ||
    right.items.some(item => item.kind === 'constraint' && !tracked.has(item.range.start) && matches(item.raw)) ||
    indexes.some(index => matches(index.rawSql) && (index.opaqueReasons.length || index.parts.some(part => !part.columnName || part.opaqueReasons.length)));
  if (tableColumnDefaultRisks(right).length || right.columns.some(hasUnprovenBinaryDefault) || dependency) return unproven;
}

/** 从两侧原目录确认独有列。只有显式勾选的属性才会写入目标列定义。 */
export function previewSchemaColumnRenames(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  report: Pick<SchemaCompareResult, 'expiresAt' | 'renameFacts'>, pairs: SchemaCompareColumnPair[], attributes: SchemaCompareRenameSelection[] = []): SchemaComparePreview {
  const preview: SchemaComparePreview = { direction: 'source-to-target', target: target.target, expiresAt: report.expiresAt,
    statements: [], blocked: [], warnings: [], sql: '', executable: false };
  const left = structureDocumentOf(source), right = structureDocumentOf(target);
  const names = new Set(pairs.map(pair => pair.target.toLowerCase()));
  const indexes = readSchemaCompareIndexes(right).indexes;
  const reasons: string[] = [];
  if (!schemaCanRenameColumns(target)) reasons.push('当前目标表不支持原生字段改名。');
  const dependency = schemaColumnRenameDependencyReason(target, names);
  if (dependency) reasons.push(dependency);
  if (unavailableSchemaCompareColumnPair(pairs, left.columnsByName.keys(), right.columnsByName.keys()))
    reasons.push('字段配对已变化，请重新比较来源独有字段与目标独有字段。');
  const changesType = attributes.some(item => item.attributes.includes('type'));
  if (changesType || attributes.length && target.context.dialect === 'mysql') {
    const reason = schemaRenameForeignKeyReason(target.renameForeignKeyColumns, names, changesType);
    if (reason) reasons.push(reason);
  }
  if (reasons.length) {
    preview.blocked = pairs.map(pair => ({ category: 'columns', name: pair.source, reasons }));
    return preview;
  }
  const prefix = 'ALTER TABLE ' + qualified(target.target.database, target.target.table) + ' ';
  const selection = new Map(attributes.map(item => [item.name, item.attributes]));
  for (const pair of pairs) {
    const statement: RenameStatement = { category: 'columns', name: pair.source, renameColumnFrom: pair.target, destructive: false, sql: '' };
    try {
      const selected = selection.get(pair.source);
      if (selected?.length) {
        const column = right.columnsByName.get(pair.target)!, metadata = portableSchemaColumn(left.columnsByName.get(pair.source)!, source);
        const choices = schemaCompareRenameAttributeChoices(report.renameFacts, pair, selected.includes('type'));
        if (!metadata || selected.some(attribute => !choices.includes(attribute))) throw Error('此字段配对的所选属性无法安全同步，请重新比较');
        const nullable = selected.includes('nullable') ? metadata.properties.nullable : undefined;
        const value = selected.includes('default') ? metadata.defaultPatch : undefined;
        if (nullable && indexes.some(index => index.kind === 'primary' && index.parts.some(part => part.columnName === pair.target)))
          throw Error('目标主键字段不能改为允许 NULL');
        if ((nullable ?? column.nullable) === false && (value ?? column.default).kind === 'null')
          throw Error('非空字段不能保留 NULL 默认值，请一并调整默认值');
        const replayedDefault = value ?? column.default;
        if (replayedDefault.kind === 'literal' && replayedDefault.value === '' && target.normalizedMode.split(',').includes('EMPTY_STRING_IS_NULL'))
          throw Error('目标 SQL 模式会把空字符串默认值解释成 NULL');
        const type = selected.includes('type') ? metadata.properties.type : undefined;
        if (type) {
          const originals = portableSchemaColumn(column, target);
          const capacity = schemaColumnCapacityChange(originals?.properties.type, type);
          if (!originals || !capacity || capacity === 'members' || originals.properties.charset !== metadata.properties.charset ||
              originals.properties.collation !== metadata.properties.collation)
            throw Error('字段类型或有效编码无法按同一规则转换');
          if (target.context.dialect === 'mysql' && type.kind === 'decimal' && type.scale > 30)
            throw Error('目标 MySQL 的 DECIMAL 小数位上限为 30');
          if (indexes.some(index => index.method !== 'BTREE' && index.parts.some(part => part.columnName?.toLowerCase() === pair.target.toLowerCase())))
            throw Error('目标字段涉及非 BTREE 索引，需先核对索引定义');
          if (capacity === 'increase') statement.increasesCapacity = true;
          if (capacity === 'reduce') statement.reducesCapacity = true;
          if (capacity === 'convert') statement.numericConversion = true;
        }
        statement.renameChanges = { ...(type ? { type } : {}), default: value, nullable, comment: selected.includes('comment') ? metadata.properties.comment : undefined };
        if (nullable !== undefined) statement.nullability = nullable ? 'nullable' : 'required';
      }
      statement.sql = prefix + renameClause(right, statement)! + ';';
      preview.statements.push(statement);
    } catch (error) {
      preview.blocked.push({ category: 'columns', name: pair.source, reasons: [error instanceof Error ? error.message : '字段定义无法核对'] });
    }
  }
  if (preview.blocked.length) { preview.statements = []; return preview; }
  preview.sql = schemaRenameSql(target, preview.statements)!;
  preview.warnings.push('服务器会隐式提交 ALTER。视图、触发器和例程中的列名引用需事先核对。');
  if (changesType) preview.warnings.push('改名并同步类型会复制目标表，执行时锁定目标并核对存量值、原默认值、索引容量和外键依赖。');
  if (preview.statements.some(statement => statement.nullability === 'required'))
    preview.warnings.push('将字段改为不允许 NULL 时，会在目标表写锁内核对原字段的存量记录。');
  return preview;
}

/** 仅将已核实的字段位置映射到新名称，比较目标原有属性、索引和外键。 */
function renameSignature(snapshot: SchemaComparisonSnapshot, mapping: ReadonlyMap<string, string>, restated: ReadonlyMap<string, TableColumnDefinition>,
  retyped: ReadonlySet<string>, dropped: ReadonlySet<string> = new Set(), columnOrder?: readonly string[]) {
  const document = structureDocumentOf(snapshot);
  const rename = (name: string) => mapping.get(name.toLowerCase()) ?? name;
  const tokens = (raw: string) => tableDefinitionTokens(raw, document.context).map(token => [token.kind, token.value]);
  const indexes = readSchemaCompareIndexes(document).indexes;
  const keys = readSchemaCompareForeignKeys(snapshot, document);
  const tracked = new Set([...indexes, ...keys.foreignKeys].map(item => item.range.start));
  const ranks = new Map(columnOrder?.map((name, index) => [name, index]));
  const ordered = <T>(items: readonly T[], name: (item: T) => string) => columnOrder ?
    [...items].sort((a, b) => (ranks.get(name(a)) ?? -1) - (ranks.get(name(b)) ?? -1)) : items;
  return JSON.stringify({
    columns: ordered(document.columns, column => column.name).filter(column => !dropped.has(column.name)).map(column => {
      const name = rename(column.name), revised = restated.get(name);
      // MySQL 原生重排可能补写等价的 CHARACTER SET。编码由目录核对，其它列属性仍按原定义比较。
      if (columnOrder) return [name, tokens(column.type.raw), column.attributes
        .filter(attribute => attribute.kind !== 'charset' && attribute.kind !== 'collation').map(attribute => tokens(attribute.raw))];
      if (!revised) return [name, tokens(column.raw.slice(column.nameRange.end - column.range.start))];
      // MySQL 重述列时可补写等价的 CHARACTER SET。编码由实际目录核对，其余属性仍逐词核对。
      const other = column.attributes.filter(attribute => !['default', 'nullable', 'comment', 'charset', 'collation'].includes(attribute.kind));
      const typeName = /^[A-Z]+/i.exec(revised.type.raw)?.[0].toUpperCase() ?? '';
      return [name, retyped.has(name) ? editableColumnType(revised, document.context) : tokens(column.type.raw), other.map(attribute => tokens(attribute.raw)),
        portableTransferDefault(revised, typeName), revised.comment ?? ''];
    }),
    nullability: ordered(snapshot.nullability, ([name]) => name).filter(([name]) => !dropped.has(name))
      .map(([name, nullable]) => [rename(name), restated.get(rename(name))?.nullable ?? nullable]),
    encodings: ordered(snapshot.encodings, column => column.name).filter(({ name }) => !dropped.has(name))
      .map(({ name, charset, collation }) => [rename(name), charset, collation]),
    extras: columnOrder && snapshot.columnExtras && ordered(snapshot.columnExtras, ([name]) => name),
    tableEncoding: snapshot.tableEncoding,
    indexes: indexes.map(index => {
      const parts = new Map(index.parts.flatMap(part => part.columnName ? [[part.range.start, rename(part.columnName)]] : []));
      return tableDefinitionTokens(index.rawSql, document.context).map(token => [token.kind, parts.get(index.range.start + token.start) ?? token.value]);
    }),
    keys: keys.foreignKeys.map(key => [key.name, key.childColumnNames.map(rename), key.parentTarget,
      key.parentTarget && schemaForeignKeyRelationKey(snapshot, key.parentTarget) === schemaForeignKeyRelationKey(snapshot, snapshot.target) ? key.parentColumnNames.map(rename) : key.parentColumnNames,
      key.onUpdate, key.onDelete]),
    remaining: document.items.flatMap(item => item.kind !== 'constraint' || tracked.has(item.range.start) ? [] : [tokens(item.raw)]),
    options: schemaTableOptionsSignature(document.tail.raw, document.context).signature,
  });
}

export function verifySchemaColumnRenames(before: SchemaComparisonSnapshot, after: SchemaComparisonSnapshot,
  statements: SchemaComparePreview['statements']): boolean {
  const names = schemaRenamedColumns(statements);
  if (!readSchemaCompareForeignKeys(after).complete) return false;
  const document = structureDocumentOf(before), current = structureDocumentOf(after);
  const expected = new Map<string, TableColumnDefinition>(), actual = new Map<string, TableColumnDefinition>();
  const retyped = new Set<string>();
  for (const { renameColumnFrom, renameChanges, name } of statements) {
    if (!renameChanges || !renameColumnFrom) continue;
    const original = document.columnsByName.get(renameColumnFrom), column = current.columnsByName.get(name);
    if (!original || !column) return false;
    const definition = modifiedColumnDefinitionSql(original, { ...renameChanges, name }, document, false);
    const planned = parseTableColumnDefinition(`CREATE TABLE tabrelio_expected (${definition})`, document.context).columns[0];
    if (renameChanges.type) {
      if (!editableColumnType(planned, document.context)) return false;
      retyped.add(name);
    }
    expected.set(name, { ...planned, nullable: renameChanges.nullable ?? original.nullable });
    actual.set(name, column);
  }
  return renameSignature(before, names, expected, retyped) === renameSignature(after, new Map(), actual, retyped);
}

/** 确认服务器只移除了明确选中的字段，剩余定义沿用改名时的原生回读规则。 */
export function verifySchemaColumnDrops(before: SchemaComparisonSnapshot, after: SchemaComparisonSnapshot, dropped: ReadonlySet<string>) {
  return readSchemaCompareForeignKeys(after).complete &&
    renameSignature(before, new Map(), new Map(), new Set(), dropped) === renameSignature(after, new Map(), new Map(), new Set());
}

/** 复用原生定义签名，只允许字段位次按预览的顺序变化。 */
export function verifySchemaColumnOrder(before: SchemaComparisonSnapshot, after: SchemaComparisonSnapshot, order: readonly string[]) {
  const names = structureDocumentOf(after).columns.map(column => column.name);
  return names.length === order.length && names.every((name, index) => name === order[index]) && readSchemaCompareForeignKeys(after).complete &&
    renameSignature(before, new Map(), new Map(), new Set(), new Set(), order) ===
    renameSignature(after, new Map(), new Map(), new Set(), new Set(), order);
}
