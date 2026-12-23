import { createHash } from 'node:crypto';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import { sqliteCopySourceSchema, sqliteDriverLimits, type SqliteValue } from '../engine/sqlite/protocol';
import { sameSqliteTableTransferMatchKey, sqliteTableExistingTransferLimits as limits, type SqliteExistingTransferMode,
  type SqliteTableExistingTransferDraft, type SqliteTableTransferMatchKey } from '../shared/sqliteTableCreate';
import { readSqliteSchemaRows as read } from './sqliteSchemaExport';
import { assertSqliteTransferForeignKeyCheck, prepareSqliteTransferForeignKeys,
  type SqliteTransferForeignKeyCheck, type SqliteTransferParentWrite } from './sqliteTableTransferForeignKeys';
import { readSqliteTransferUniqueKeys } from './sqliteTableTransferKeys';
import { buildSqliteTransferPredicate, quoteSqliteIdentifier as quote, readSqliteTableCatalogue, type SqliteTableBrowseControl, type SqliteTableCatalogue } from './sqliteTableBrowse';

export class SqliteExistingTransferMismatch extends Error {}
const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());
const qualify = (schema: string, table: string) => schema + '.' + quote(table);
/** 文本按数据库编码字节比较，显式类型用于区分相同字节的TEXT与BLOB。 */
const project = (fields: string[]) => fields.flatMap(column => [
  `typeof(${column})`, `CASE WHEN typeof(${column})='text' THEN CAST(${column} AS BLOB) ELSE ${column} END`,
]).join(', ');

interface TransferTable {
  source: string;
  target: string;
  mode: SqliteExistingTransferMode;
  rows: number;
  matched: number;
  updated: number;
  inserted: number;
  deleted: number;
  matchKey?: SqliteTableTransferMatchKey;
  compareFields?: { source: string; target: string; key: boolean }[];
  filteredTarget?: true;
  foreignKeyRemaps?: number;
  waitsForParents?: true;
}
interface TransferWrite {
  select: string;
  sql: string;
  rows: number;
  parameters: SqliteValue[];
  targetScopeParameters?: SqliteValue[];
}
type Mapping = { expression: string; right: string; sourceField?: string }[];
type Replacement = { table: string; parents: string[]; remove: TransferWrite };
type TransferStep = { sql: string; write?: TransferWrite; checks?: TransferChecks; keyCheck?: 'primary' | 'unique'; parameters?: SqliteValue[] };

interface TransferChecks {
  foreignKeys: SqliteTransferForeignKeyCheck[];
  matched?: { select: string; parameters: SqliteValue[]; rows: number; fingerprint: string };
}

function orderTransferPairs(tables: SqliteTableExistingTransferDraft['tables']) {
  const waiting = new Map(tables.map(pair => [fold(pair.name), pair]));
  const ordered: typeof tables = [];
  while (waiting.size) {
    const ready = [...waiting].filter(([, pair]) => !(pair.foreignKeyRemaps ?? []).some(link => waiting.has(fold(link.target.table))));
    if (!ready.length) throw Error('SQLite 同批外键转换形成依赖循环，无法按父表先写入');
    for (const [name, pair] of ready) {
      waiting.delete(name);
      ordered.push(pair);
    }
  }
  return ordered;
}


/** 内容摘要保留原生存储类型和重复记录，扫描顺序变化不影响预览。 */
async function fingerprintRows(driver: SqliteDriverSession, sql: string, parameters: SqliteValue[], rows: number, control: SqliteTableBrowseControl) {
  const digests: string[] = [];
  const result = await driver.execute(sql, { parameters, maxRows: Math.max(1, rows), maxBytes: limits.resultBytes, onBatch: batch => {
    control.check();
    for (const row of batch.rows) digests.push(createHash('sha256').update(JSON.stringify(row)).digest('hex'));
  } });
  control.check();
  if (result.statements.length !== 1 || result.statements[0].truncated || result.statements[0].rows !== rows || digests.length !== rows)
    throw Error('SQLite 传输的原始记录超出核对预算或未完整读取');
  return createHash('sha256').update(digests.sort().join('')).digest('hex');
}

/** 先清空批内子表，避免 CASCADE 及 SET NULL 等修改原计划之外的记录。NO ACTION 可延迟到提交。 */
function replacementDeleteOrder(replacements: readonly Replacement[]): Replacement[] {
  const waiting = new Map(replacements.map(entry => [fold(entry.table), entry]));
  const ordered: Replacement[] = [];
  while (waiting.size) {
    const referenced = new Set([...waiting.values()].filter(entry => entry.remove.rows).flatMap(entry => entry.parents));
    const ready = [...waiting.entries()].filter(([name]) => !referenced.has(name));
    if (!ready.length) throw Error('选中表的删除外键动作形成循环，无法安全替换记录');
    for (const [name, entry] of ready) {
      waiting.delete(name);
      ordered.push(entry);
    }
  }
  return ordered;
}

function primaryColumns(catalogue: SqliteTableCatalogue): SqliteValue[][] {
  return catalogue.xinfo.filter(row => typeof row[5] === 'object' && row[5]?.type === 'integer' && row[5].value !== '0')
    .sort((left, right) => Number((left[5] as { value: string }).value) - Number((right[5] as { value: string }).value));
}

/** 行号主键和索引主键分别读取真实定义，避免按字段名称猜测复合键及排序规则。 */
async function primaryKey(driver: SqliteDriverSession, table: string, catalogue: SqliteTableCatalogue, mapped: Mapping, control: SqliteTableBrowseControl) {
  const columns = primaryColumns(catalogue);
  if (!columns.length) throw Error('按主键传输需要目标表声明主键');
  const indexes = await read(driver, 'SELECT name FROM pragma_index_list(?,\'main\') WHERE origin=\'pk\' LIMIT 2', [table], 2, control);
  if (indexes.length > 1 || !indexes.length && (columns.length !== 1 || typeof columns[0][2] !== 'string' || fold(columns[0][2]) !== 'integer'))
    throw Error('SQLite 目标主键定义无法确认');
  const index = indexes[0]?.[0];
  const keyParts = typeof index === 'string' ? await read(driver, 'SELECT name,coll FROM pragma_index_xinfo(?,\'main\') WHERE "key"=1 ORDER BY seqno', [index], limits.columns + 1, control) : undefined;
  if (keyParts && keyParts.length !== columns.length) throw Error('SQLite 目标主键索引范围无法确认');
  return columns.map((column, position) => {
    const [keyName, collation] = keyParts?.[position] ?? [column[1], 'BINARY'];
    const pair = mapped.find(item => item.right === keyName);
    if (!pair || keyName !== column[1] || typeof collation !== 'string' || typeof column[2] !== 'string')
      throw Error('按主键传输需要映射全部目标主键字段');
    return { ...pair, collation, type: column[2] };
  });
}

/** 声明的名称及有序列都要与真实唯一索引吻合。排序规则由目标目录提供。 */
async function businessKey(driver: SqliteDriverSession, table: string, catalogue: SqliteTableCatalogue,
  selection: SqliteTableTransferMatchKey, mapped: Mapping, control: SqliteTableBrowseControl) {
  const [choice] = await readSqliteTransferUniqueKeys(driver, table, catalogue.columns, control, selection.name);
  if (!choice || !sameSqliteTableTransferMatchKey(choice.key, selection)) throw Error('目标唯一匹配键已变化或不可用，请重新选择');
  return choice.parts.map(({ column, collation }) => {
    const pair = mapped.find(item => item.right === column), type = catalogue.columns.find(item => item.name === column)?.declaredType;
    if (!pair || type === undefined) throw Error('请映射所选匹配键的全部字段');
    return { ...pair, collation, type };
  });
}

/** 编译已有普通表的列配对。已有记录的写入和新记录的插入分开，保留已有列及原主键。 */
export async function prepareSqliteExistingTransfer(driver: SqliteDriverSession, input: SqliteTableExistingTransferDraft, control: SqliteTableBrowseControl) {
  const sourceSchema = driver.copySourceIdentity ? sqliteCopySourceSchema : 'main';
  const tables: TransferTable[] = [], steps: TransferStep[] = [];
  const replacements: Replacement[] = [];
  const fingerprints: unknown[] = [await read(driver, 'PRAGMA ' + sourceSchema + '.schema_version', [], 1, control)];
  function write(write: TransferWrite) {
    steps.push({ sql: write.sql, write });
  }
  const parentWrites = new Map<string, SqliteTransferParentWrite>();
  const originalOrder = new Map(input.tables.map((pair, index) => [pair.name, index]));
  let total = 0, totalDeleted = 0;
  for (const [position, pair] of orderTransferPairs(input.tables).entries()) {
    const mode = pair.mode ?? input.mode, firstStep = steps.length;
    const from = qualify(sourceSchema, pair.source), into = qualify('main', pair.name);
    const relation = await read(driver, `SELECT schema,name,CAST(strict AS TEXT),CAST(wr AS TEXT) FROM pragma_table_list WHERE type='table' AND
      (schema='${sourceSchema}' AND name=? COLLATE BINARY OR schema='main' AND name=? COLLATE BINARY)`, [pair.source, pair.name], 2, control);
    const destination = relation.find(([schema, name]) => schema === 'main' && name === pair.name);
    if (relation.length !== 2 || !destination) throw Error('SQLite 传输的来源和目标必须是不同的普通表');
    if ((await read(driver, "SELECT 1 FROM main.sqlite_schema WHERE type='trigger' AND tbl_name=? COLLATE NOCASE LIMIT 1", [pair.name], 1, control)).length)
      throw Error('目标表存在触发器，无法核对仅写入所选记录的结果');
    const source = await readSqliteTableCatalogue(driver, pair.source, control, sourceSchema);
    const target = await readSqliteTableCatalogue(driver, pair.name, control);
    const filter = pair.sourceFilter && buildSqliteTransferPredicate(pair.sourceFilter, source.columns);
    const parameters = filter ? filter.parameters : [];
    /** 计数、临时键、对照与写入共用同一个受限范围。 */
    const where = (extra?: string) => {
      const conditions = [filter ? filter.sql : '', extra].filter(Boolean).join(' AND ');
      return conditions ? ' WHERE ' + conditions : '';
    };
    const sourceNames = new Map(source.columns.map(column => [fold(column.name), column.name]));
    const targetNames = new Map(target.columns.filter(column => !column.generated).map(column => [fold(column.name), column.name]));
    const primaryNames = new Set(primaryColumns(target).map(column => column[1] as string));
    const count = (await read(driver, `SELECT CAST(count(*) AS TEXT) FROM (SELECT 1 FROM ${from} AS s${where()} LIMIT ${limits.rows + 1})`, parameters, 1, control))[0]?.[0];
    if (typeof count !== 'string' || !/^\d+$/.test(count) || (total += Number(count)) > limits.rows)
      throw Error(`单批 SQLite 传输最多 ${limits.rows} 行`);
    const rows = Number(count);
    const links = await prepareSqliteTransferForeignKeys(driver, pair.source, pair.name, pair.foreignKeyRemaps ?? [],
      parentWrites, from + ' AS s', where, parameters, control, position, sourceSchema);
    const tableChecks: TransferChecks | undefined = links.deferred.length ? { foreignKeys: links.deferred } : undefined;
    // 业务键配对让目标主键按本库规则生成。转换过的外键字段优先使用目标父键。
    const mapping = pair.columns ?? source.columns.filter(column => {
      if (column.generated) return false;
      if (!pair.matchKey && !links.columns.size) return true;
      const targetName = targetNames.get(fold(column.name));
      return targetName !== undefined && (!pair.matchKey || !primaryNames.has(targetName) || pair.matchKey.columns.includes(targetName));
    }).map(column => ({ source: column.name, name: column.name }));
    const mapped: Mapping = mapping.map(({ source, name }) => {
      const left = sourceNames.get(fold(source)), right = targetNames.get(fold(name));
      if (!left || !right) throw Error(`字段映射不可用：${source} → ${name}。请核对来源字段和可写目标字段`);
      const converted = links.columns.get(fold(right));
      return converted ? { right, expression: converted.expression } : { right, expression: `s.${quote(left)}`, sourceField: left };
    });
    const included = new Set(mapped.map(column => fold(column.right)));
    for (const [name, { expression }] of links.columns) if (!included.has(name)) mapped.push({ right: targetNames.get(name)!, expression });
    if (!mapped.length || mapped.length > limits.columns) throw Error(`每张 SQLite 表须映射 1 至 ${limits.columns} 个字段`);
    parentWrites.set(fold(pair.name), { source: pair.source, sourceFilter: pair.sourceFilter, mayInsert: mode !== 'update-existing',
      from: links.from, converted: links.columns,
      fields: new Map(mapped.flatMap(column => column.sourceField ? [[fold(column.right), column.sourceField]] : [])) });
    const left = mapped.map(column => column.expression), right = mapped.map(column => quote(column.right));
    if (links.columns.size) fingerprints.push([links.fingerprints,
      await fingerprintRows(driver, `SELECT ${project([...left, ...links.sourceKeys])} FROM ${links.from}${where()}`, parameters, rows, control)]);
    const insert = (filter: string, returning = project(right)) =>
      `INSERT OR ABORT INTO ${into} (${right.join(', ')}) SELECT ${left.join(', ')} FROM ${links.from}${filter} RETURNING ${returning}`;
    const selected = `SELECT ${project(left)} FROM ${links.from}${where()}`;
    // 同文件预览绑定选定的原值。替换和外键转换已有各自完整的行摘要。
    if (sourceSchema === 'main' && mode !== 'replace' && !links.columns.size)
      fingerprints.push(await fingerprintRows(driver, selected, parameters, rows, control));
    let compareFields: TransferTable['compareFields'];
    let matched = 0, updated = 0, inserted = rows, deleted = 0;
    if (mode === 'replace') {
      const targetFilter = pair.targetFilter && buildSqliteTransferPredicate(pair.targetFilter, target.columns, 'target');
      const targetWhere = targetFilter ? ' WHERE ' + targetFilter.sql : '';
      const targetParameters = targetFilter?.parameters ?? [];
      // 写入语句同时绑定来源选择和目标范围，受同一条 SQLite 语句的原生变量上限约束。
      if (parameters.length + targetParameters.length > sqliteDriverLimits.columns)
        throw Error('SQLite 两端筛选参数合计超出单条写入的限额，请减少列表值或条件数量');
      const count = (await read(driver, `SELECT CAST(count(*) AS TEXT) FROM (SELECT 1 FROM ${into}${targetWhere} LIMIT ${limits.rows + 1})`,
        targetParameters, 1, control))[0]?.[0];
      if (typeof count !== 'string' || !/^\d+$/.test(count) || (totalDeleted += Number(count)) > limits.rows)
        throw Error(`单批 SQLite 替换最多删除 ${limits.rows} 行目标记录`);
      deleted = Number(count);
      const allNames = new Set(target.columns.map(column => fold(column.name)));
      const rowid = destination[3] === '0'
        ? ['rowid', '_rowid_', 'oid'].find(name => !allNames.has(name)) : undefined;
      const existing = project([...target.columns.map(column => column.name), ...(rowid ? [rowid] : [])].map(quote));
      const targetSelect = `SELECT ${existing} FROM ${into}${targetWhere}`;
      fingerprints.push([
        await fingerprintRows(driver, selected, parameters, rows, control),
        await fingerprintRows(driver, targetSelect, targetParameters, deleted, control),
      ]);
      const parents = (await read(driver, `SELECT DISTINCT "table" COLLATE NOCASE FROM pragma_foreign_key_list(?, 'main') WHERE on_delete <> 'NO ACTION'`,
        [pair.name], limits.columns, control)).map(([name]) => {
        if (typeof name !== 'string') throw Error('SQLite 目标外键目录不完整');
        return fold(name);
      }).filter(name => name !== fold(pair.name));
      // 在目标原生值上判断新增记录，覆盖未映射字段的默认值和生成列。
      const returning = targetFilter ? `${project(right)}, CASE WHEN ${targetFilter.sql} THEN 1 ELSE 0 END` : undefined;
      replacements.push({ table: pair.name, parents,
        remove: { sql: `DELETE FROM ${into}${targetWhere} RETURNING ${targetFilter ? existing : '1'}`,
          select: targetFilter ? targetSelect : `SELECT 1 FROM ${into}`, rows: deleted, parameters: targetParameters } });
      write({ sql: insert(where(), returning), select: selected, rows, parameters,
        ...(targetFilter ? { targetScopeParameters: targetParameters } : {}) });
    } else if (mode === 'append') write({ sql: insert(where()), select: selected, rows, parameters });
    else {
      const keys = pair.matchKey ? await businessKey(driver, pair.name, target, pair.matchKey, mapped, control) :
        await primaryKey(driver, pair.name, target, mapped, control);
      const keyNames = new Set(keys.map(column => column.right));
      // 唯一键传输可能省略目标自增主键。比较必须沿用实际映射，转换后的父键不能按来源原值比较。
      if (keys.every(column => column.sourceField)) compareFields = mapped.flatMap(column => column.sourceField
        ? [{ source: column.sourceField, target: column.right, key: keyNames.has(column.right) }] : []);
      const keep = new Set([...keyNames, ...primaryNames]);
      const byKey = keys.map(column => `d.${quote(column.right)} COLLATE ${quote(column.collation)} = +${column.expression}`).join(' AND ');
      const targetMatch = `EXISTS (SELECT 1 FROM ${into} AS d WHERE ${byKey})`;
      const match = (await read(driver, `SELECT CAST(count(*) AS TEXT) FROM ${links.from}${where(targetMatch)}`, parameters, 1, control))[0]?.[0];
      if (typeof match !== 'string' || !/^\d+$/.test(match) || Number(match) > rows) throw Error('SQLite 目标匹配键数量无效');
      matched = Number(match);
      if (tableChecks) {
        // 目标父键可以因本批生成而变化，但按键传输确认过的目标记录集合不能变化。
        const identity = [...new Set([...keys.map(column => `d.${quote(column.right)}`),
          ...[...primaryNames].map(name => `d.${quote(name)}`), ...links.sourceKeys,
          ...mapped.filter(column => column.sourceField).map(column => column.expression)])];
        const select = `SELECT ${project(identity)} FROM ${links.from} JOIN ${into} AS d ON ${byKey}${where()}`;
        tableChecks.matched = { select, parameters, rows: matched, fingerprint: await fingerprintRows(driver, select, parameters, matched, control) };
        fingerprints.push(tableChecks.matched.fingerprint);
      }

      // 临时键表只用于按目标亲和性及排序规则判重，NULL和重复键会在目标写入前被拒绝。
      const keyTable = qualify('temp', `dbark_merge_keys_${position + 1}`);
      const keyColumns = keys.map((_, index) => quote(`key_${index + 1}`));
      const definitions = keys.map((key, index) => keyColumns[index] + (key.type ? ' ' + quote(key.type) : '') + ' COLLATE ' + quote(key.collation) + ' NOT NULL');
      const strict = destination[2] === '1';
      steps.push({ sql: `CREATE TEMP TABLE ${keyTable} (${definitions.join(', ')}, PRIMARY KEY (${keyColumns.join(', ')})) WITHOUT ROWID${strict ? ', STRICT' : ''}` },
        { sql: `INSERT OR ABORT INTO ${keyTable} SELECT ${keys.map(key => key.expression).join(', ')} FROM ${links.from}${where()}`,
          keyCheck: pair.matchKey ? 'unique' : 'primary', parameters },
        { sql: `DROP TABLE ${keyTable}` });

      const nonKey = mapped.filter(column => !keep.has(column.right));
      const update = mode !== 'skip-existing' && nonKey.length > 0;
      // 未映射的业务表主键也要参与回读，防止原匹配键关联到另一条内部记录。
      const extraPrimary = pair.matchKey ? [...primaryNames].filter(name => !mapped.some(column => column.right === name)) : [];
      const extraExpected = extraPrimary.map(name => `d.${quote(name)}`);
      if (pair.matchKey || mode !== 'merge') {
        // 将匹配标记与准确来源值一起核对，匹配总数不变也不能换一批记录。更新额外按目标原键复核会覆盖的字段。
        const scope = await fingerprintRows(driver, `SELECT ${targetMatch}, ${project(left)} FROM ${links.from}${where()}`, parameters, rows, control);
        const originals = update ? await fingerprintRows(driver,
          `SELECT ${project([...mapped.map(column => `d.${quote(column.right)}`), ...extraExpected])} FROM ${links.from} JOIN ${into} AS d ON ${byKey}${where()}`,
          parameters, matched, control) : undefined;
        fingerprints.push([scope, originals]);
      }
      if (update) {
        updated = matched;
        const expected = mapped.map(column => keep.has(column.right) ? `d.${quote(column.right)}` : column.expression);
        const assignments = nonKey.map(column => `${quote(column.right)} = ${column.expression}`).join(', ');
        write({ sql: `UPDATE OR ABORT ${into} AS d SET ${assignments} FROM ${links.from}${where(byKey)} RETURNING ${project([...right, ...extraPrimary.map(quote)])}`,
          select: `SELECT ${project([...expected, ...extraExpected])} FROM ${links.from} JOIN ${into} AS d ON ${byKey}${where()}`, rows: updated, parameters });
      }
      inserted = mode === 'update-existing' ? 0 : rows - matched;
      if (mode !== 'update-existing') {
        const missing = where(`NOT ${targetMatch}`);
        write({ sql: insert(missing), select: `SELECT ${project(left)} FROM ${links.from}${missing}`, rows: inserted, parameters });
      }
      fingerprints.push([keys, matched, pair.matchKey]);
    }
    if (tableChecks) steps[firstStep].checks = tableChecks;
    tables.push({ source: pair.source, target: pair.name, mode, rows, matched, updated, inserted, deleted,
      ...(compareFields ? { compareFields } : {}),
      ...(pair.matchKey ? { matchKey: pair.matchKey } : {}), ...(pair.targetFilter ? { filteredTarget: true } : {}),
      ...(pair.foreignKeyRemaps?.length ? { foreignKeyRemaps: pair.foreignKeyRemaps.length } : {}),
      ...(tableChecks ? { waitsForParents: true } : {}) });
    fingerprints.push([mode, source.schemaKey, target.schemaKey, mapped, count]);
  }
  // 先按删除动作处理所有替换范围，随后按父键依赖写入，校验始终跟随对应语句。
  const ordered: TransferStep[] = [{ sql: 'PRAGMA defer_foreign_keys = ON' },
    ...replacementDeleteOrder(replacements).map(({ remove }) => ({ sql: remove.sql, write: remove })), ...steps];
  const writes: Record<number, TransferWrite> = {}, keyChecks: Record<number, 'primary' | 'unique'> = {};
  const checks: Record<number, TransferChecks> = {}, bound: Record<number, SqliteValue[]> = {};
  for (const [index, step] of ordered.entries()) {
    if (step.write) writes[index] = step.write;
    if (step.checks) checks[index] = step.checks;
    if (step.keyCheck) keyChecks[index] = step.keyCheck;
    if (step.parameters?.length) bound[index] = step.parameters;
  }
  tables.sort((left, right) => originalOrder.get(left.target)! - originalOrder.get(right.target)!);
  return { compiled: { sql: ordered.map(step => step.sql), storedSql: [], parameters: bound }, sourceKey: createHash('sha256').update(JSON.stringify(fingerprints)).digest('hex'),
    tables, writes, keyChecks, checks };
}

/** 在依赖表的第一条写语句前核对已落入当前事务的父键和原预览匹配集合。 */
export async function runSqliteExistingTransferChecks(driver: SqliteDriverSession, checks: TransferChecks, control: SqliteTableBrowseControl) {
  for (const check of checks.foreignKeys) await assertSqliteTransferForeignKeyCheck(driver, check, control);
  const matched = checks.matched;
  if (!matched) return;
  let fingerprint: string;
  try {
    fingerprint = await fingerprintRows(driver, matched.select, matched.parameters, matched.rows, control);
  } catch {
    control.check();
    throw new SqliteExistingTransferMismatch('父表写入后子表匹配范围已变化或无法核对');
  }
  if (fingerprint !== matched.fingerprint) throw new SqliteExistingTransferMismatch('父表写入后子表匹配范围已变化');
}

/** RETURNING顺序无约定，按精确原生值以多重集合核对当前语句写入的全部记录。 */
export async function runSqliteVerifiedTransfer(driver: SqliteDriverSession, write: TransferWrite, control: SqliteTableBrowseControl) {
  const rows = new Map<string, number>();
  const key = (values: SqliteValue[]) => JSON.stringify(values);
  const capture = (values: SqliteValue[]) => { const identity = key(values); rows.set(identity, (rows.get(identity) ?? 0) + 1); };
  const options = { parameters: write.parameters, maxRows: Math.max(1, write.rows), maxBytes: limits.resultBytes };
  const source = await driver.execute(write.select, { ...options, onBatch: ({ rows }) => { control.check(); rows.forEach(capture); } });
  if (source.statements.length !== 1 || source.statements[0].truncated || source.statements[0].rows !== write.rows)
    throw new SqliteExistingTransferMismatch('SQLite 来源记录已变化或超过传输校验预算');
  control.check();
  const before = await changeCounts(driver, control);
  let matches = true, outsideScope = false;
  const scoped = write.targetScopeParameters;
  const result = await driver.execute(write.sql, { ...options,
    parameters: scoped ? [...write.parameters, ...scoped] : write.parameters, onBatch: batch => {
    control.check();
    for (const row of batch.rows) {
      if (scoped) {
        const inside = row.at(-1);
        outsideScope ||= typeof inside !== 'object' || inside?.type !== 'integer' || inside.value !== '1';
      }
      const identity = key(scoped ? row.slice(0, -1) : row), count = rows.get(identity);
      if (!count) matches = false;
      else if (count === 1) rows.delete(identity);
      else rows.set(identity, count - 1);
    }
  } });
  const facts = result.statements[0], after = await changeCounts(driver, control);
  const unintended = after.total - before.total !== after.direct;
  return { result, unintended, outsideScope, matches: matches && rows.size === 0 && facts?.rows === write.rows &&
    after.direct === BigInt(write.rows) && facts.changes === String(write.rows) };
}

/** 累计变化包含外键级联，changes()只统计当前语句直接修改的记录。 */
async function changeCounts(driver: SqliteDriverSession, control: SqliteTableBrowseControl) {
  const [row] = await read(driver, 'SELECT CAST(total_changes() AS TEXT), CAST(changes() AS TEXT)', [], 1, control);
  const [total, direct] = row ?? [];
  if (typeof total !== 'string' || !/^\d+$/.test(total) || typeof direct !== 'string' || !/^\d+$/.test(direct)) throw Error('SQLite 累计写入事实无效');
  return { total: BigInt(total), direct: BigInt(direct) };
}
