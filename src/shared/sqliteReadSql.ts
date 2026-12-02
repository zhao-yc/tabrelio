import { sqliteTableBrowseLimits as limits, sqliteTablePageSchema, sqliteQueryBuilderPageSchema, isSqliteTextFilter,
  type SqliteTableColumn, type SqliteTableFilter, type SqliteTablePageInput } from './sqliteTableBrowse';
import { compileQueryBuilderSummary, type QueryBuilderSummary } from './queryBuilderSummary';
import type { FilterGroup } from './contracts';
import { validateSqliteBuilderGroup } from './sqliteQueryBuilderGroups';
import { queryBuilderOffsetSchema } from './queryBuilderOffset';

export type SqliteReadParameter = { kind: 'storage-type'; value: 'text' | 'integer' | 'real' | 'blob' } | { kind: 'operand'; value: NonNullable<SqliteTableFilter['value']> } | { kind: 'count'; value: number };
export const sqliteReadSqlLimits = { utf8Bytes: 4 * 1024 * 1024, utf16Bytes: 2 * 1024 * 1024, limit: 1000000 } as const;
/** 对准确目录标识符逐个引用；问号、引号与注释marker都仅为名称内容。 */
export function quoteSqliteIdentifier(name: string): string { return '"' + name.replaceAll('"', '""') + '"'; }

/** 平衡分组使批量主键查询的表达式深度不会随记录数线性增加。 */
export function joinSqliteConditions(parts: readonly string[], separator: string): string {
  if (parts.length <= 32) return parts.join(separator);
  const middle = Math.floor(parts.length / 2);
  return '(' + joinSqliteConditions(parts.slice(0, middle), separator) + separator +
    joinSqliteConditions(parts.slice(middle), separator) + ')';
}

/** 固定关联的唯一谓词编译器；调用方负责同事务核对元数据，永不从SQL文本反向截取WHERE。 */
export function buildSqliteRelationPredicate(relation: NonNullable<SqliteTablePageInput['relation']>, field: (name: string) => string, render: (parameter: SqliteReadParameter) => string): string {
  if (relation.values.some(value => value.kind === 'null')) return '0';
  return 'EXISTS (SELECT 1 FROM "main".' + quoteSqliteIdentifier(relation.parentTable) + ' AS "__dbark_related_parent" WHERE ' + relation.parentColumns.flatMap((name, i) => ['"__dbark_related_parent".' + quoteSqliteIdentifier(name) + ' = ' + render({ kind: 'operand', value: relation.values[i] as NonNullable<SqliteTableFilter['value']> }), '"__dbark_related_parent".' + quoteSqliteIdentifier(name) + ' = +' + field(relation.childColumns[i])]).join(' AND ') + ')';
}

type SqliteFilterSet = Pick<SqliteTablePageInput, 'mode' | 'filters'>;
type SqliteQuerySummary = QueryBuilderSummary & { having?: SqliteFilterSet & { group?: FilterGroup } };
interface SqliteJoinProjection { from: string; field(name: string): string }

/** WHERE 和 HAVING 复用存储类型、NULL 与字面量语义；列或聚合表达式由调用方核对。 */
export function sqliteFilterCondition(input: SqliteFilterSet, field: (name: string) => string,
  render: (parameter: SqliteReadParameter) => string, group?: FilterGroup): string {
  const operators = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;
  function compile(filter: SqliteTableFilter): string {
    const column = field(filter.column);
    // 停用仍经过完整合同和字段白名单，不可借停用绕过名称、值格式或全组预算。
    if (filter.enabled === false) return '';
    if (filter.operator === 'isNull' || filter.operator === 'notNull') return column + (filter.operator === 'isNull' ? ' IS NULL' : ' IS NOT NULL');
    // 混合类型集合是一条完整条件；NOT取整个集合补集，保留未选择的NULL及其它类型。
    if (filter.operator === 'oneOf' || filter.operator === 'notOneOf') {
      const choices = filter.selectedValues!.map(value => value.kind === 'null' ? column + ' IS NULL' : '(typeof(' + column + ') = ' + render({ kind: 'storage-type', value: value.kind }) + ' AND ' + column + ' IS ' + render({ kind: 'operand', value }) + ')');
      return (filter.operator === 'notOneOf' ? 'NOT ' : '') + '(' + choices.join(' OR ') + ')';
    }
    // 同型列表仍限制真实存储类型，NOT IN不把NULL或另一类型当成普通不等值。
    if (filter.operator === 'in' || filter.operator === 'notIn') {
      const values = filter.values!, kind = values[0].kind, type = render({ kind: 'storage-type', value: kind === 'blob' ? 'blob' : kind });
      return '(typeof(' + column + ') = ' + type + ' AND ' + column + (filter.operator === 'in' ? ' IN (' : ' NOT IN (') + values.map(value => render({ kind: 'operand', value })).join(', ') + '))';
    }
    const value = filter.value!, type = render({ kind: 'storage-type', value: value.kind === 'blob' ? 'blob' : value.kind }), operand = render({ kind: 'operand', value });
    // 原生BETWEEN包含两端，不重排边界；NOT BETWEEN仍保留原动态存储类型限制。
    if (filter.operator === 'between' || filter.operator === 'notBetween') return '(typeof(' + column + ') = ' + type + ' AND ' + column + (filter.operator === 'between' ? ' BETWEEN ' : ' NOT BETWEEN ') + operand + ' AND ' + render({ kind: 'operand', value: filter.secondValue! }) + ')';
    let comparison: string;
    if (isSqliteTextFilter(filter.operator)) {
      if (filter.operator === 'textEquals') {
        comparison = 'CAST(' + column + ' AS BLOB) = CAST(' + operand + ' AS BLOB)';
      } else if (filter.operator === 'endsWith' || filter.operator === 'notEndsWith') {
        // TEXT length遇NUL即停止；完整字节比较保留后缀。SQLite空BLOB的substr返回NULL，显式恢复空字节。
        const bytes = 'CAST(' + column + ' AS BLOB)', length = 'length(CAST(' + operand + ' AS BLOB))';
        comparison = 'coalesce(substr(' + bytes + ', length(' + bytes + ') - ' + length + ' + 1), zeroblob(0)) ' + (filter.operator === 'endsWith' ? '=' : '<>') + ' CAST(' + render({ kind: 'operand', value }) + ' AS BLOB)';
      } else {
        const match = 'instr(' + column + ', ' + operand + ')';
        comparison = match + ({ contains: ' > 0', notContains: ' = 0', startsWith: ' = 1', notStartsWith: ' <> 1' } as const)[filter.operator];
      }
    } else comparison = column + ' ' + operators[filter.operator] + ' ' + operand;
    return '(typeof(' + column + ') = ' + type + ' AND ' + comparison + ')';
  }
  const tree = validateSqliteBuilderGroup(input.filters.length, input.mode, group);
  if (!tree) return input.filters.map(compile).filter(Boolean).join(input.mode === 'and' ? ' AND ' : ' OR ');
  // 停用叶和因此没有启用叶的子组不生成 SQL，避免 OR/AND 空组改变结果。
  function visit(node: FilterGroup): string {
    const parts = node.children.map(child => typeof child === 'number' ? compile(input.filters[child]) : visit(child)).filter(Boolean);
    return parts.length ? '(' + parts.join(node.mode === 'all' ? ' AND ' : ' OR ') + ')' : '';
  }
  return visit(tree);
}

/** 绑定分页与字面查询共用同一构造器；由render决定占位/字面，不在SQL文本中猜问号。 */
function build(source: SqliteTablePageInput, columns: readonly SqliteTableColumn[], selected: readonly string[] | undefined, complete: boolean, render: (parameter: SqliteReadParameter) => string, project?: (qualifiedColumn: string) => string, explicitLimit?: number, distinct = false, summary?: SqliteQuerySummary, join?: SqliteJoinProjection, outputAliases?: ReadonlyMap<string, string>, filterGroup?: FilterGroup, explicitOffset = 0): string {
  const schema = join ? sqliteQueryBuilderPageSchema : sqliteTablePageSchema;
  const input = schema.parse(source), names = new Set(columns.map(column => column.name));
  if (input.searchRecordRef) throw Error('SQLite 搜索命中不能转换为普通表筛选');
  if (!columns.length || columns.length > limits.columns || names.size !== columns.length) throw Error('SQLite表没有可浏览列或列目录超过预算');
  const alias = project || input.relation ? '"__dbark_source"' : undefined;
  const field = join?.field ?? ((name: string) => {
    if (!names.has(name)) throw Error('SQLite筛选或排序列已不存在，请刷新表结构');
    return (alias ? alias + '.' : '') + quoteSqliteIdentifier(name);
  });
  const output = selected ?? columns.map(column => column.name);
  if (!summary && (!output.length || output.length > limits.columns || new Set(output).size !== output.length)) throw Error('SQLite导出列为空、重复或超过预算');
  const grouped = summary && compileQueryBuilderSummary(summary, field, quoteSqliteIdentifier, '', join ? name => name : undefined);
  // 关联条件始终与整组普通筛选AND；父列在左，+子列去掉子亲和性，保留父collation。
  const where = sqliteFilterCondition(input, field, render, filterGroup);
  const relation = input.relation;
  const association = relation ? buildSqliteRelationPredicate(relation, field, render) : '';
  // 汇总条件复用表页的累计值和参数预算，原始行筛选不受聚合条件影响。
  const havingInput = summary?.having;
  const having = grouped && havingInput
    ? sqliteFilterCondition(schema.parse({ ...input, mode: havingInput.mode, filters: havingInput.filters }), grouped.havingField, render, havingInput.group)
    : '';
  const table = '"main".' + quoteSqliteIdentifier(input.table);
  // 带输出别名时，显式限定原表的排序字段以避开同名结果列。
  const order = grouped?.order ?? input.sort.map(sort => (outputAliases?.size && !join ? table + '.' : '') +
    field(sort.column) + (sort.direction === 'asc' ? ' ASC' : ' DESC'));
  // SQLite 要求 OFFSET 同时有 LIMIT，-1 表示只跳过行而不截断后续结果。
  const count = (value: number) => render({ kind: 'count', value });
  const fullLimit = explicitLimit ?? (explicitOffset ? -1 : undefined);
  const pagination = complete
    ? (fullLimit === undefined ? '' : ' LIMIT ' + count(fullLimit)) + (explicitOffset ? ' OFFSET ' + count(explicitOffset) : '')
    : ' LIMIT ' + count(input.limit + 1) + ' OFFSET ' + count(input.offset);
  const from = join?.from ?? (table + (alias ? ' AS ' + alias : ''));
  const projection = grouped?.projection ?? output.map(name => {
    const column = field(name);
    const outputName = outputAliases?.get(name) ?? (project || join ? name : undefined);
    return (project ? project(column) : column) + (outputName === undefined ? '' : ' AS ' + quoteSqliteIdentifier(outputName));
  }).join(', ');
  return (distinct ? 'SELECT DISTINCT ' : 'SELECT ') + projection + ' FROM ' + from
    + (association ? ' WHERE ' + (where ? '(' + where + ') AND ' : '') + '(' + association + ')' : where ? ' WHERE ' + where : '') + (grouped?.groupBy ?? '') + (having ? ' HAVING ' + having : '') + (order.length ? ' ORDER BY ' + order.join(', ') : '') + pagination;
}

/** 原Main分页保留逐字SQL和参数顺序，typed token由Main转换为原driver绑定合同。 */
export function buildSqliteReadPlan(source: SqliteTablePageInput, columns: readonly SqliteTableColumn[], selected?: readonly string[], complete = false, project?: (qualifiedColumn: string) => string): { sql: string; parameters: SqliteReadParameter[] } {
  const parameters: SqliteReadParameter[] = [], sql = build(source, columns, selected, complete, parameter => { parameters.push(parameter); return '?'; }, project); return { sql, parameters };
}
/** 普通TEXT按数据库编码解释，控制换行不进入SQL原文，避免编辑器EOL规范化改变筛选值。 */
function textLiteral(value: string): string {
  const quote = (text: string) => "'" + text.replaceAll("'", "''") + "'";
  const controls = ['\0', '\r', '\n'].filter(character => value.includes(character));
  if (!controls.length) return quote(value);
  // 一次扫描集合后找缺失码点；连续控制字符不增加表达式深度，最多三层replace。
  const used = new Set<number>(); for (const point of value) used.add(point.codePointAt(0)!);
  let code = 0xe000, encoded = value;
  const replacements = controls.map(character => { while (used.has(code)) code++; const sentinel = String.fromCodePoint(code++); used.add(sentinel.codePointAt(0)!); encoded = encoded.replaceAll(character, sentinel); return { sentinel, point: character.codePointAt(0)! }; });
  return replacements.reduce((sql, item) => 'replace(' + sql + ', ' + quote(item.sentinel) + ', char(' + item.point + '))', quote(encoded));
}
/** 精确数值不加CAST亲和性；REAL整数文本补.0，仍保显式浮点类型与负零。 */
function literal(parameter: SqliteReadParameter): string {
  if (parameter.kind === 'storage-type') return "'" + parameter.value + "'";
  if (parameter.kind === 'count') return String(parameter.value);
  const value = parameter.value;
  if (value.kind === 'text') return textLiteral(value.value);
  if (value.kind === 'blob') return "X'" + value.value + "'";
  if (value.kind === 'integer') return BigInt(value.value).toString();
  const number = Number(value.value); if (Object.is(number, -0)) return '-0.0'; const canonical = String(number); return /[.eE]/.test(canonical) ? canonical : canonical + '.0';
}
/** 生成完整匹配SELECT，默认不带页长/offset；只能选择目录字段与显式受限LIMIT。 */
export function buildSqliteFilteredSelect(source: SqliteTablePageInput, columns: readonly SqliteTableColumn[], selected: readonly string[], limit?: number, distinct = false, summary?: SqliteQuerySummary, join?: SqliteJoinProjection, outputAliases?: ReadonlyMap<string, string>, filterGroup?: FilterGroup, offset = 0): string {
  if (!Array.isArray(selected)) throw Error('SQLite查询必须明确选择字段');
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > sqliteReadSqlLimits.limit)) throw Error('SQLite查询行数上限必须为1至1000000的整数');
  const sql = build(source, columns, selected, true, literal, undefined, limit, distinct, summary, join, outputAliases, filterGroup, queryBuilderOffsetSchema.parse(offset));
  if (sql.length * 2 > sqliteReadSqlLimits.utf16Bytes || new TextEncoder().encode(sql).byteLength > sqliteReadSqlLimits.utf8Bytes) throw Error('SQLite生成查询超过文本预算，请减少字段或筛选条件'); return sql;
}
