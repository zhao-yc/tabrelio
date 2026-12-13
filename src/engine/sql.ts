import { splitSql } from '../shared/sqlScriptScanner';
// 执行与渲染导航复用同一纯扫描器；保留原engine路径及同一类身份，调用方无需迁移。
export { SqlScriptScanner, splitSql } from '../shared/sqlScriptScanner';
export type { SqlStatementRange, SqlLocatedStatement } from '../shared/sqlScriptScanner';
import { tableCreateDraftSchema, tableCreateHasPrefix, tableCreateIndexParts, type TableCreateDraft, type TableCreatePrefixFacts, type TableCreateEncodingCatalog } from '../shared/tableCreate';
import { tableCreateHasColumnEncoding, planTableCreateColumnEncodings, tableCreateColumnEncodingMessages } from '../shared/tableCreateColumnEncoding';
import { planTableCreateIndexes } from './tableCreateIndexPlan';
import { planTableCreateGeneratedColumns, type TableCreateGeneratedFacts } from './tableCreateGeneratedColumns';
import type { CellValue, ColumnInfo, DataRow, FilterGroup, FilterMode, FilterRule, RowChange, SortRule, SqlPreview, TableDesign, TableInfo } from '../shared/contracts';
import { tableCreateOnUpdateSql, type TableCreateTimeColumn } from '../shared/tableCreateOnUpdate';
import { buildTableFilterSql as compileTableReadFilterSql, buildTableReadOrder } from '../shared/tableReadSql';
import { validateReferenceValues } from '../shared/references';
import { maxTablePage } from '../shared/tableLastPage';

/** 标识符始终作为标识符引用，不允许空值、NUL 或超过 MySQL 限制的名称。 */
export function identifier(value: string): string {
  if (typeof value !== 'string' || !value.length || value.length > 64 || value.includes('\0')) throw new Error('数据库对象名称必须为 1～64 个字符且不能包含 NUL');
  return '`' + value.replaceAll('`', '``') + '`';
}
/** 数据库名与对象名分别引用，避免名称内的点号被误当作层级分隔符。 */
export const qualified = (database: string, table: string): string => `${identifier(database)}.${identifier(table)}`;

/** SQL 文本生成同时适配 NO_BACKSLASH_ESCAPES；执行数据写入仍使用预处理参数。 */
export function stringLiteral(value: string, noBackslashEscapes = false): string {
  if (value.includes('\0')) throw new Error('DDL 文本不能包含 NUL');
  return "'" + (noBackslashEscapes ? value : value.replaceAll('\\', '\\\\')).replaceAll("'", "''") + "'";
}

/** MariaDB 元数据用 SQL 引号区分文字量与表达式，界面编辑值必须先解码文字量。 */
export function mariaDefault(value: string | null, noBackslashEscapes = false): string | null {
  if (value === null || value === 'NULL') return null;
  if (!(value.startsWith("'") && value.endsWith("'"))) return value;
  const body = value.slice(1, -1); let result = '';
  const escapes: Record<string, string> = { '0': '\0', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a' };
  for (let index = 0; index < body.length; index++) {
    if (body[index] === "'" && body[index + 1] === "'") { result += "'"; index++; }
    else if (body[index] === '\\' && !noBackslashEscapes && index + 1 < body.length) {
      const next = body[++index]; result += next === '%' || next === '_' ? '\\' + next : (escapes[next] ?? next);
    } else result += body[index];
  }
  return result;
}
/** 仅识别设计器支持的时间默认值表达式，不放行任意 SQL 函数。 */
export function temporalDefault(value: string | null): boolean { return value !== null && /^(?:CURRENT_TIMESTAMP(?:\([0-6]?\))?|CURRENT_DATE(?:\(\))?|CURRENT_TIME(?:\([0-6]?\))?)$/i.test(value); }

/** Buffer 通过显式包装跨进程传递；精确数值及日期由驱动直接返回字符串。 */
export function serializeCell(value: unknown): CellValue {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value)) return { type: 'binary', base64: value.toString('base64') };
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) throw new Error('驱动返回了 Date，必须开启 dateStrings 以避免时区和精度变化');
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return JSON.stringify(value);
}
/** 将跨进程二进制包装还原为驱动参数，其余精确字符串保持不变。 */
export function deserializeCell(value: CellValue): string | number | boolean | null | Buffer {
  if (value && typeof value === 'object' && value.type === 'binary') return Buffer.from(value.base64, 'base64');
  return value as string | number | boolean | null;
}

/** 表页及聚合入口沿用原签名；筛选编译与可查看SELECT共用唯一实现。 */
export function buildTableFilterSql(info: TableInfo, filters: FilterRule[], filterMode: FilterMode = 'all', filterGroup?: FilterGroup): { where: string | undefined; params: CellValue[] } {
  return compileTableReadFilterSql(info, filters, filterMode, filterGroup);
}
/** 排序与筛选严格使用元数据白名单，值独立绑定；原表页SQL字节模板保持。 */
export function buildPageSql(info: TableInfo, page: number, pageSize: number, filters: FilterRule[], sort: SortRule[], filterMode: FilterMode = 'all', filterGroup?:FilterGroup): { sql: string; params: CellValue[] } {
  if (!Number.isSafeInteger(page) || page < 1 || page > maxTablePage || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1000 || !Number.isSafeInteger((page - 1) * pageSize)) throw new Error('分页参数无效，页号范围为 1～10000000，页大小范围为 1～1000');
  const { where, params } = buildTableFilterSql(info, filters, filterMode, filterGroup);
  // 同一排序器保留显式顺序并补可靠键；合法旧SQL字节不变，重复非法规则不再放行。
  const orderSql = buildTableReadOrder(info, sort);
  return { sql: `SELECT * FROM ${qualified(info.database, info.name)}${where?' WHERE '+where:''}${orderSql ? ' ORDER BY ' + orderSql : ''} LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}`, params };
}

/** 全旧值比较避免丢失更新；唯一键是可靠定位的必要条件，不能仅凭 LIMIT 1 写入。 */
export interface SqlSearchKey { sql: string; params: CellValue[] }
export function buildChanges(info: TableInfo, changes: RowChange[], options?: {
  binaryText?: 'cast'; searchKey?: SqlSearchKey; searchKeys?: readonly SqlSearchKey[]; allowUnkeyedInsert?: true;
}): SqlPreview {
  if (info.engine.toUpperCase() !== 'INNODB') throw new Error('仅允许对 InnoDB 事务表集中提交修改');
  if (!info.editableKey.length && (!options?.allowUnkeyedInsert || changes.length !== 1 || changes[0].kind !== 'insert'))
    throw new Error('此表没有全部非空的主键或唯一键，数据仅可读取');
  const columns = new Map(info.columns.map(column => [column.name, column]));
  const table = qualified(info.database, info.name);
  const statements: SqlPreview['statements'] = [];
  if (options?.searchKeys && (options.searchKey || options.searchKeys.length !== changes.length)) throw Error('批量写入定位不完整');
  for (const [index, change] of changes.entries()) {
    const params: CellValue[] = [];
    const values = change.kind === 'delete' ? [] : Object.entries(change.values);
    for (const [name] of values) {
      const column = columns.get(name);
      if (!column) throw new Error(`未知字段：${name}`);
      if (column.generated) throw new Error(`生成列不能手动赋值：${name}`);
    }
    if (change.kind === 'insert') {
      statements.push({ sql: values.length ? `INSERT INTO ${table} (${values.map(([name]) => identifier(name)).join(', ')}) VALUES (${values.map(([name, value]) => typedCellPlaceholder(columns.get(name)!, value)).join(', ')})` : `INSERT INTO ${table} () VALUES ()`, params: values.map(([, value]) => value) });
      continue;
    }
    if (change.kind === 'update' && !values.length) continue;
    for (const name of columns.keys()) if (!Object.hasOwn(change.before, name)) throw new Error(`缺少完整原始行：${name}，请刷新数据后重试`);
    for (const name of info.editableKey) if (change.before[name] === null || change.before[name] === undefined) throw new Error('原始行唯一键不得为空');
    // 键条件保持可用索引；全文本旧值另做精确比较，不受 CI/AI/PAD SPACE 排序规则影响。
    const keyClauses: string[] = [];
    const searchKey = options?.searchKeys?.[index] ?? options?.searchKey;
    if (searchKey) {
      keyClauses.push(searchKey.sql);
      params.push(...searchKey.params);
    } else for (const name of info.editableKey) {
      params.push(change.before[name]);
      keyClauses.push(`${identifier(name)} <=> ${typedCellPlaceholder(columns.get(name)!, change.before[name])}`);
    }
    // 非文本可靠键已由同一before值精确定位；实测部分版本重复大整数条件会异常不命中，去重避免该路径。
    // 文本键的索引比较受CI/AI/PAD SPACE影响，仍须保留下面独立的UTF-8字节旧值检查。
    const originalClauses = [...columns.values()].filter(column => !info.editableKey.includes(column.name) || /^(?:CHAR|VARCHAR|TINYTEXT|TEXT|MEDIUMTEXT|LONGTEXT|ENUM|SET|JSON)\b/i.test(column.type)).map(column => {
      params.push(change.before[column.name]);
      // 先统一到连接字符集再取字节，否则 latin1 的 é 与 UTF-8 参数会产生假冲突。
      if (/^(?:CHAR|VARCHAR|TINYTEXT|TEXT|MEDIUMTEXT|LONGTEXT|ENUM|SET|JSON)\b/i.test(column.type)) {
        // 新的严格只读核验显式选择现代语法；既有预览/提交缺省SQL与参数字节保持不变。
        if (options?.binaryText === 'cast') return `CAST(CONVERT(${identifier(column.name)} USING utf8mb4) AS BINARY) <=> CAST(CONVERT(? USING utf8mb4) AS BINARY)`;
        return `BINARY CONVERT(${identifier(column.name)} USING utf8mb4) <=> BINARY CONVERT(? USING utf8mb4)`;
      }
      // BLOB/二进制列原生比较已按字节执行；数值和日期维持服务器自身的类型语义。
      return `${identifier(column.name)} <=> ${typedCellPlaceholder(column, change.before[column.name])}`;
    });
    const where = [...keyClauses, ...originalClauses].join(' AND ');
    if (change.kind === 'delete') statements.push({ sql: `DELETE FROM ${table} WHERE ${where}`, params });
    else statements.push({ sql: `UPDATE ${table} SET ${values.map(([name, value]) => `${identifier(name)} = ${typedCellPlaceholder(columns.get(name)!, value)}`).join(', ')} WHERE ${where}`, params: [...values.map(([, value]) => value), ...params] });
  }
  return { sql: statements.map(statement => statement.sql + ';\n-- 参数：' + JSON.stringify(statement.params)).join('\n\n'), statements, warnings: ['提交时在同一事务内校验完整原始行；并发冲突会回滚整批修改。'] };
}

// MySQL 8.4 会先按有符号整数推断直接 CAST 的参数；先用精确十进制容纳完整的无符号范围。
export const mysqlUnsignedDecimalParameter = 'CAST(CAST(? AS DECIMAL(20,0)) AS UNSIGNED)';

/** BIT 的驱动 Buffer 是位字节而非整数文本；赋值、定位和乐观锁必须统一按无符号整数解码。 */
export function typedCellPlaceholder(column: Pick<ColumnInfo, 'name' | 'type'>, value: CellValue): string {
  if (value === null || !/^BIT\b/i.test(column.type)) return '?';
  const width = Number(/^BIT\((\d+)\)/i.exec(column.type)?.[1] ?? 1);
  if (!Number.isInteger(width) || width < 1 || width > 64) throw new Error(`字段 ${column.name} 的 BIT 声明宽度无效`);
  const maximum = (1n << BigInt(width)) - 1n;
  if (typeof value === 'object') {
    validateReferenceValues([value]);
    const bytes = Buffer.from(value.base64, 'base64');
    if (!bytes.length || bytes.length > Math.ceil(width / 8) || BigInt('0x' + bytes.toString('hex')) > maximum) throw new Error(`字段 ${column.name} 的二进制值超过 BIT(${width}) 位范围或缺少位字节`);
    return 'CAST(CONV(HEX(?),16,10) AS UNSIGNED)';
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error(`字段 ${column.name} 的 BIT 数值必须使用精确字符串或安全整数`);
  const text = typeof value === 'boolean' ? (value ? '1' : '0') : String(value);
  if (!/^\d+$/.test(text) || BigInt(text) > maximum) throw new Error(`字段 ${column.name} 的值必须在 BIT(${width}) 无符号整数范围内`);
  return mysqlUnsignedDecimalParameter;
}

/** 类型只接收受支持的类型语法，不接收任意 SQL 片段。 */
export function columnType(value: string): string {
  const type = value.trim();
  if (/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|FLOAT|DOUBLE|REAL|BIT|BOOL|BOOLEAN)(?:\(\d{1,5}(?:\s*,\s*\d{1,5})?\))?(?:\s+UNSIGNED)?(?:\s+ZEROFILL)?$/i.test(type) || /^(?:CHAR|VARCHAR|BINARY|VARBINARY)\(\d{1,5}\)$/i.test(type) || /^(?:DATE|YEAR|TIME|DATETIME|TIMESTAMP)(?:\([0-6]\))?$/i.test(type) || /^(?:TINYTEXT|TEXT|MEDIUMTEXT|LONGTEXT|TINYBLOB|BLOB|MEDIUMBLOB|LONGBLOB|JSON|GEOMETRY|POINT|LINESTRING|POLYGON|MULTIPOINT|MULTILINESTRING|MULTIPOLYGON|GEOMETRYCOLLECTION)$/i.test(type)) return type.toUpperCase();
  if (/^(?:ENUM|SET)\(\s*'(?:[^'\\]|'')*'(?:\s*,\s*'(?:[^'\\]|'')*')*\s*\)$/i.test(type)) return type;
  throw new Error(`字段类型不受支持或包含非法 SQL：${value}`);
}

/** 新旧设计共用同一列渲染规则，默认值及类型处理不能因索引入口分叉。 */
function renderDesignColumn(column: TableDesign['columns'][number] & TableCreateTimeColumn, noBackslashEscapes: boolean, provenEncoding?: { charset: string; collation: string }): string {
  if (Object.hasOwn(column, 'generated')) throw Error('生成列必须使用新表专属已编译计划，普通字段渲染不能丢弃生成表达式');
  if (Object.hasOwn(column, 'collation') && !provenEncoding) throw Error(tableCreateColumnEncodingMessages.legacy);
  let sql = `${identifier(column.name)} ${columnType(column.type)}${provenEncoding ? ` CHARACTER SET ${provenEncoding.charset} COLLATE ${provenEncoding.collation}` : ''} ${column.nullable ? 'NULL' : 'NOT NULL'}`;
  if (column.defaultValue !== undefined) {
    const value = column.defaultValue;
    sql += ' DEFAULT ' + (value === null ? 'NULL' : /^(?:DATE|DATETIME|TIMESTAMP|TIME)\b/i.test(column.type) && temporalDefault(value) ? value.toUpperCase() : stringLiteral(value, noBackslashEscapes));
  }
  if (column.autoIncrement) sql += ' AUTO_INCREMENT';
  sql += tableCreateOnUpdateSql(column);
  if (column.comment) sql += ' COMMENT ' + stringLiteral(column.comment, noBackslashEscapes);
  return sql;
}

/** 普通与生成新表共用同一键/外键渲染，名称、列映射与动作校验不能因入口分叉。 */
function renderDesignConstraints(design: Pick<TableDesign, 'indexes' | 'foreignKeys'>, names: ReadonlySet<string>) {
  const localColumns = (items: string[]) => {
    if (!items.length || new Set(items).size !== items.length || items.some(name => !names.has(name))) throw new Error('索引或外键包含空、重复或不存在的字段');
    return items.map(identifier).join(', ');
  };
  if (new Set(design.indexes.map(index => index.name)).size !== design.indexes.length) throw new Error('索引名称重复');
  if (new Set(design.foreignKeys.map(key => key.name)).size !== design.foreignKeys.length) throw new Error('外键名称重复');
  const indexes = design.indexes.map(index => index.name === 'PRIMARY' ? `PRIMARY KEY (${localColumns(index.columns)})` : `${index.unique ? 'UNIQUE ' : ''}KEY ${identifier(index.name)} (${localColumns(index.columns)})`);
  const foreignKeys = design.foreignKeys.map(key => {
    if (key.columns.length !== key.referencedColumns.length || !key.columns.length) throw new Error('外键与引用字段数量必须一致');
    if (![key.onDelete, key.onUpdate].every(action => ['RESTRICT', 'CASCADE', 'SET NULL', 'NO ACTION'].includes(action.toUpperCase()))) throw new Error('外键动作无效');
    return `CONSTRAINT ${identifier(key.name)} FOREIGN KEY (${localColumns(key.columns)}) REFERENCES ${qualified(key.referencedDatabase, key.referencedTable)} (${key.referencedColumns.map(identifier).join(', ')}) ON DELETE ${key.onDelete.toUpperCase()} ON UPDATE ${key.onUpdate.toUpperCase()}`;
  });
  return { indexes, foreignKeys };
}

/** 以完整设计和现状生成结构差异；保留未变索引/外键，同名外键修改明确分步预览。 */
export function buildDesign(design: TableDesign, original?: TableInfo, noBackslashEscapes = false, newTableEncoding?: { charset: string; collation: string }): SqlPreview {
  if (design.columns.some(column => Object.hasOwn(column, 'collation'))) throw Error(tableCreateColumnEncodingMessages.legacy);
  if (design.columns.some(column => Object.hasOwn(column, 'generated'))) throw Error('生成列不能进入旧整表生成器；请使用新建表专属生成计划');
  // 新键只属于新表专属合同，旧整表ALTER不能借额外属性扩展写能力。
  if ((original || design.originalName !== undefined) && design.columns.some(column => Object.hasOwn(column, 'onUpdate'))) throw Error('新表自动更新时间不能用于旧整表ALTER入口');
  // 仅新建用途可传显式配对；已有表即便误传也拒绝，不转成ALTER或数据编码转换。
  if (newTableEncoding && (original || design.originalName !== undefined || newTableEncoding.charset !== design.charset || typeof newTableEncoding.collation !== 'string' || !/^[A-Za-z0-9_]{1,255}$/.test(newTableEncoding.collation))) throw new Error('显式新表编码选项无效或用于已有对象');
  if (!design.columns.length) throw new Error('表至少需要一个字段');
  const names = new Set(design.columns.map(column => column.name));
  if (names.size !== design.columns.length) throw new Error('字段名重复');
  if (!['INNODB', 'MYISAM', 'MEMORY', 'ARIA', 'ARCHIVE', 'CSV'].includes(design.engine.toUpperCase())) throw new Error('不支持的存储引擎');
  if (!/^[a-zA-Z0-9_]+$/.test(design.charset)) throw new Error('字符集名称无效');
  const literal = (value: string) => stringLiteral(value, noBackslashEscapes);
  /** 先验证类型，再生成列定义；文本字段的时间样式默认值仍按文字量处理。 */
  const columnSql = (column: TableDesign['columns'][number]) => renderDesignColumn(column, noBackslashEscapes);
  const { indexes, foreignKeys } = renderDesignConstraints(design, names);
  const preserveCollation = newTableEncoding?.collation ?? (original?.charset === design.charset ? original.collation : undefined);
  if (preserveCollation && !/^[a-zA-Z0-9_]+$/.test(preserveCollation)) throw new Error('原表排序规则名称无效');
  const options = `ENGINE=${design.engine.toUpperCase()} DEFAULT CHARACTER SET=${design.charset}${preserveCollation ? ' COLLATE=' + preserveCollation : ''} COMMENT=${literal(design.comment)}`;
  let sql: string;
  const preliminary: string[] = [];
  if (!original) sql = `CREATE TABLE ${qualified(design.database, design.name)} (\n  ${[...design.columns.map(columnSql), ...indexes, ...foreignKeys].join(',\n  ')}\n) ${options}`;
  else {
    if (original.columns.some(column => column.generated)) throw new Error('含生成列的表请通过 SQL 定义编辑，避免设计器丢失生成表达式');
    const oldNames = new Set(original.columns.map(column => column.name));
    const retained = new Set(design.columns.map(column => column.originalName ?? column.name));
    // 字段改名由服务器同步更新索引/FK的本表列引用，等价设计无需删除重建。
    const renamed = new Map(design.columns.map(column => [column.originalName ?? column.name, column.name]));
    const sameColumns = (left: string[], right: string[]) => left.length === right.length && left.every((name, index) => (renamed.get(name) ?? name) === right[index]);
    const unchangedIndexes = new Set(original.indexes.filter(old => design.indexes.some(next => next.name === old.name && next.unique === old.unique && sameColumns(old.columns, next.columns))).map(index => index.name));
    const unchangedForeignKeys = new Set(original.foreignKeys.filter(old => design.foreignKeys.some(next => next.name === old.name && sameColumns(old.columns, next.columns) && next.referencedDatabase === old.referencedDatabase && next.referencedTable === old.referencedTable && JSON.stringify(next.referencedColumns) === JSON.stringify(old.referencedColumns) && next.onUpdate.toUpperCase() === old.onUpdate.toUpperCase() && next.onDelete.toUpperCase() === old.onDelete.toUpperCase())).map(key => key.name));
    const removedForeignKeys = original.foreignKeys.filter(key => !unchangedForeignKeys.has(key.name));
    const reusedNames = removedForeignKeys.filter(key => design.foreignKeys.some(next => next.name === key.name));
    // MySQL 同一 ALTER 内 DROP/ADD 同名 FK 会报重复；先单独删除，并在预览中说明非原子边界。
    if (reusedNames.length) preliminary.push(`ALTER TABLE ${qualified(design.database, original.name)}\n  ${reusedNames.map(key => `DROP FOREIGN KEY ${identifier(key.name)}`).join(',\n  ')}`);
    const changes: string[] = [
      ...removedForeignKeys.filter(key => !reusedNames.includes(key)).map(key => `DROP FOREIGN KEY ${identifier(key.name)}`),
      ...original.indexes.filter(index => !unchangedIndexes.has(index.name)).map(index => index.name === 'PRIMARY' ? 'DROP PRIMARY KEY' : `DROP INDEX ${identifier(index.name)}`),
    ];
    for (const column of original.columns) if (!retained.has(column.name)) changes.push(`DROP COLUMN ${identifier(column.name)}`);
    design.columns.forEach((column, index) => {
      const oldName = column.originalName ?? column.name;
      const action = oldNames.has(oldName) ? `CHANGE COLUMN ${identifier(oldName)}` : 'ADD COLUMN';
      changes.push(`${action} ${columnSql(column)}${index ? ' AFTER ' + identifier(design.columns[index - 1].name) : ' FIRST'}`);
    });
    changes.push(...indexes.filter((_, index) => !unchangedIndexes.has(design.indexes[index].name)).map(index => 'ADD ' + index), ...foreignKeys.filter((_, index) => !unchangedForeignKeys.has(design.foreignKeys[index].name)).map(key => 'ADD ' + key), options);
    if (design.name !== original.name) changes.push(`RENAME TO ${qualified(design.database, design.name)}`);
    sql = `ALTER TABLE ${qualified(design.database, original.name)}\n  ${changes.join(',\n  ')}`;
  }
  const statements = [...preliminary, sql].map(statement => ({ sql: statement, params: [] }));
  const warnings = original ? ['MySQL/MariaDB 的 DDL 通常会隐式提交，执行后不能通过事务回滚。', '仅删除或重建已变更的索引和外键；请检查预览中的结构差异。'] : [];
  if (preliminary.length) warnings.push('同名外键的修改需要分两条 ALTER 执行：第一条删除旧外键，第二条修改表并添加新外键。若第二条失败或操作被取消，旧外键已删除，需按原定义恢复；执行期间应暂停相关写入。');
  return { sql: statements.map(statement => statement.sql + ';').join('\n\n'), statements, warnings };
}

/** 前缀只从结构化计划渲染；不接受rawSQL，不替换旧生成结果，公共buildDesign接口保持。 */
export function buildPrefixTableDesign(input: TableCreateDraft, facts: TableCreatePrefixFacts, noBackslashEscapes = false, encoding?: { charset: string; collation: string }, columnCatalog?: TableCreateEncodingCatalog): SqlPreview {
  const design = tableCreateDraftSchema.parse(input), plan = planTableCreateIndexes(design, facts);
  if (tableCreateHasColumnEncoding(design)) planTableCreateColumnEncodings(design, columnCatalog);
  if (design.columns.some(column => Object.hasOwn(column, 'generated'))) throw Error('带生成列的前缀新表必须使用专属生成计划');
  if (encoding && (encoding.charset !== design.charset || !/^[A-Za-z0-9_]{1,255}$/.test(encoding.collation))) throw Error('新表编码配对无效');
  const indexes = plan.indexes.map(index => {
    const parts = index.keyParts.map(part => identifier(part.columnName) + (part.prefixLength === undefined ? '' : `(${part.prefixLength})`)).join(', ');
    return index.name === 'PRIMARY' ? `PRIMARY KEY (${parts})` : `${index.unique ? 'UNIQUE ' : ''}KEY ${identifier(index.name)} (${parts})`;
  });
  const sql = `CREATE TABLE ${qualified(design.database, design.name)} (\n  ${[...design.columns.map(column => renderDesignColumn(column, noBackslashEscapes, column.collation)), ...indexes].join(',\n  ')}\n) ENGINE=INNODB DEFAULT CHARACTER SET=${design.charset}${encoding ? ' COLLATE=' + encoding.collation : ''} ROW_FORMAT=DYNAMIC COMMENT=${stringLiteral(design.comment, noBackslashEscapes)}`;
  return { sql: sql + ';', statements: [{ sql, params: [] }], warnings: [] };
}

/** 列配对从完整目录重新规划；独立生成整条CREATE，绝不替换旧SQL或丢弃新字段。 */
export function buildColumnEncodedTableDesign(input: TableCreateDraft, catalog: TableCreateEncodingCatalog, noBackslashEscapes = false, encoding?: { charset: string; collation: string }): SqlPreview {
  const design = tableCreateDraftSchema.parse(input); planTableCreateColumnEncodings(design, catalog);
  if (!tableCreateHasColumnEncoding(design) || tableCreateHasPrefix(design) || design.columns.some(column => Object.hasOwn(column, 'generated'))) throw Error(tableCreateColumnEncodingMessages.legacy);
  const names = new Set(design.columns.map(column => column.name));
  if (names.size !== design.columns.length || !['INNODB', 'MYISAM', 'MEMORY', 'ARIA', 'ARCHIVE', 'CSV'].includes(design.engine.toUpperCase()) || !/^[A-Za-z0-9_]{1,64}$/.test(design.charset) || encoding && (encoding.charset !== design.charset || !/^[A-Za-z0-9_]{1,255}$/.test(encoding.collation))) throw Error('新表字段编码设计或表选项无效');
  const { indexes, foreignKeys } = renderDesignConstraints({ indexes: design.indexes.map(index => ({ name: index.name, unique: index.unique, columns: tableCreateIndexParts(index).map(part => part.columnName) })), foreignKeys: design.foreignKeys }, names);
  const sql = `CREATE TABLE ${qualified(design.database, design.name)} (\n  ${[...design.columns.map(column => renderDesignColumn(column, noBackslashEscapes, column.collation)), ...indexes, ...foreignKeys].join(',\n  ')}\n) ENGINE=${design.engine.toUpperCase()} DEFAULT CHARACTER SET=${design.charset}${encoding ? ' COLLATE=' + encoding.collation : ''} COMMENT=${stringLiteral(design.comment, noBackslashEscapes)}`;
  if (Buffer.byteLength(sql) > 4 * 1024 * 1024 || splitSql(sql, noBackslashEscapes).length !== 1) throw Error('新表字段编码SQL超过预算或不是单条CREATE');
  return { sql: sql + ';', statements: [{ sql, params: [] }], warnings: [] };
}

/** 生成列只取受控AST编译结果；普通列和键仍走原渲染，不替换legacy SQL字符串或降级丢属性。 */
export function buildGeneratedTableDesign(input: TableCreateDraft, facts: TableCreateGeneratedFacts, noBackslashEscapes = false, encoding?: { charset: string; collation: string }, prefixFacts?: TableCreatePrefixFacts, columnCatalog?: TableCreateEncodingCatalog): SqlPreview {
  const design = tableCreateDraftSchema.parse(input), generated = planTableCreateGeneratedColumns(design, facts), names = new Set(design.columns.map(column => column.name));
  if (tableCreateHasColumnEncoding(design)) planTableCreateColumnEncodings(design, columnCatalog);
  if (!generated.columns.length || names.size !== design.columns.length || design.engine.toUpperCase() !== 'INNODB' || !/^[A-Za-z0-9_]+$/.test(design.charset)) throw Error('生成新表设计、引擎或字符集无效');
  if (encoding && (encoding.charset !== design.charset || !/^[A-Za-z0-9_]{1,255}$/.test(encoding.collation))) throw Error('生成新表编码配对无效');
  const prefix = tableCreateHasPrefix(design); if (prefix && !prefixFacts) throw Error('生成新表缺少实际前缀能力');
  const indexPlan = prefix ? planTableCreateIndexes(design, prefixFacts!) : undefined;
  const { indexes: ordinaryIndexes, foreignKeys } = renderDesignConstraints({ indexes: design.indexes.map(index => ({ name: index.name, unique: index.unique, columns: tableCreateIndexParts(index).map(part => part.columnName) })), foreignKeys: design.foreignKeys }, names);
  const indexes = indexPlan ? indexPlan.indexes.map(index => { const parts = index.keyParts.map(part => identifier(part.columnName) + (part.prefixLength === undefined ? '' : `(${part.prefixLength})`)).join(', '); return index.name === 'PRIMARY' ? `PRIMARY KEY (${parts})` : `${index.unique ? 'UNIQUE ' : ''}KEY ${identifier(index.name)} (${parts})`; }) : ordinaryIndexes;
  const columns = design.columns.map((column, ordinal) => {
    const value = generated.columns.find(value => value.ordinal === ordinal && value.name === column.name);
    if (!column.generated) { if (value) throw Error('普通新表列混入生成计划'); return renderDesignColumn(column, noBackslashEscapes, column.collation); }
    if (!value || value.storage !== column.generated.storage) throw Error('生成新表列与已编译计划不一致');
    return `${identifier(column.name)} ${columnType(column.type)} GENERATED ALWAYS AS (${value.sql}) ${value.storage}${column.comment ? ' COMMENT ' + stringLiteral(column.comment, noBackslashEscapes) : ''}`;
  });
  const sql = `CREATE TABLE ${qualified(design.database, design.name)} (\n  ${[...columns, ...indexes, ...foreignKeys].join(',\n  ')}\n) ENGINE=INNODB DEFAULT CHARACTER SET=${design.charset}${encoding ? ' COLLATE=' + encoding.collation : ''}${prefix ? ' ROW_FORMAT=DYNAMIC' : ''} COMMENT=${stringLiteral(design.comment, noBackslashEscapes)}`;
  if (Buffer.byteLength(sql) > 4 * 1024 * 1024 || splitSql(sql, noBackslashEscapes).length !== 1) throw Error('生成新表SQL超过预算或不是单条CREATE');
  return { sql: sql + ';', statements: [{ sql, params: [] }], warnings: [] };
}

/** SQL 导出使用十六进制文字量，避免字符集、反斜线模式和二进制数据改变原值。 */
export function exportLiteral(value: CellValue): string {
  if (value === null) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new Error('不能导出非有限数字'); return String(value); }
  if (typeof value === 'object') return `X'${Buffer.from(value.base64, 'base64').toString('hex')}'`;
  return `_utf8mb4 X'${Buffer.from(value, 'utf8').toString('hex')}'`;
}

/** 把受控模板的值占位符变成模式无关的文字量，跳过引用名称内部的问号。 */
export function inlineParameters(sql: string, params: CellValue[]): string {
  let result = '', position = 0, quoted = false;
  for (let index = 0; index < sql.length; index++) {
    const char = sql[index];
    if (char === '`') {
      result += char;
      if (quoted && sql[index + 1] === '`') { result += '`'; index++; }
      else quoted = !quoted;
    } else if (char === '?' && !quoted) {
      if (position >= params.length) throw new Error('SQL 模板缺少参数');
      result += exportLiteral(params[position++]);
    } else result += char;
  }
  if (position !== params.length || quoted) throw new Error('SQL 模板参数或引用标识符不完整');
  return result;
}
