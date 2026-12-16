import { randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import type { MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import type { CrossEngineStructureDefault } from '../shared/crossEngineStructureCompare';
import type { PostgresMysqlTransferResult } from '../shared/postgresMysqlTransfer';
import { mysqlCheckText, projectCrossEngineCheck } from './crossEngineStructureChecks';
import { readMysqlStructureDefault, sameStructureDefault } from './crossEngineStructureDefaults';
import { mysqlDataTransferServerSeries, readTransferAutoIncrement, readTransferRows, writeTransferRows,
  type TransferContext, type TransferRows, type TransferRowTable } from './mysqlDataTransfer';
import { readTransferTargetGrants, readTransferWriteTarget } from './mysqlDataTransferExisting';
import { setTransferForeignKeyChecks } from './mysqlDataTransferIntegrity';
import { readTransferTableId } from './mysqlDataTransferParents';
import { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import type { MysqlTransferTargetPort } from './mysqlDataTransferTasks';
import { requireInnoDbStrictMode } from './schemaCompareRowFormat';
import { identifier, qualified, stringLiteral } from './sql';
import { structureTaskQuery as query } from './structureDefinition';
import { tableCheckConstraintSql } from './tableCheckPlan';

type WireColumn = TransferRowTable['columns'][number];
type Field = { source: string; column: WireColumn; nullable: boolean; sql: string; identity?: string; width: number;
  enumDefault?: string;
  timestampDefault?: Extract<CrossEngineStructureDefault, { kind: 'timestamp' }> };
type Index = { kind: 'primary' | 'unique' | 'ordinary'; name: string; columns: string[]; sql: string; descending?: boolean[] };
const charset = ' ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';

export interface CreateTargetFacts { dialect: 'mysql' | 'mariadb'; noBackslashEscapes: boolean; oracleText?: boolean;
  emptyStringIsNull?: boolean; pageSize: number; }
export interface MysqlTransferCreation {
  target: string; write: TransferRowTable; fields: Field[]; indexes: Index[];
  comment?: string; checks?: { name: string; expression: string }[];
  foreign: { name: string; parent: string; columns: string[]; remote: string[]; onUpdate: string; onDelete: string }[];
}

export function mysqlTransferCreationSql(plan: MysqlTransferCreation, database: string, facts: CreateTargetFacts,
  names: ReadonlyMap<string, string>, comment = plan.comment) {
  const table = qualified(database, names.get(plan.target)!);
  const identity = plan.fields.find(field => field.identity)?.identity;
  const checks = (plan.checks ?? []).map(check => tableCheckConstraintSql(facts.dialect, { ...check, enforced: true }));
  const definitions = [...plan.fields.map(field => field.sql), ...plan.indexes.map(index => index.sql), ...checks];
  const create = 'CREATE TABLE ' + table + ' (\n  ' + definitions.join(',\n  ') + '\n)' + charset +
    (identity ? ' AUTO_INCREMENT=' + identity : '') + (comment ? ' COMMENT=' + stringLiteral(comment, facts.noBackslashEscapes) : '');
  const foreign = plan.foreign.map(key => 'ALTER TABLE ' + table + ' ADD CONSTRAINT ' + identifier(key.name) +
    ' FOREIGN KEY (' + key.columns.map(identifier).join(', ') + ') REFERENCES ' + qualified(database, names.get(key.parent)!) +
    ' (' + key.remote.map(identifier).join(', ') + ') ON UPDATE ' + key.onUpdate + ' ON DELETE ' + key.onDelete);
  return { create, foreign };
}

type Staged = { name: string; marker: string; plan: MysqlTransferCreation; id?: string; installed: Set<string> };
const sameRows = (a: TransferRows, b: TransferRows) => a.records === b.records && a.bytes === b.bytes && a.digest === b.digest;
const normalizeType = (type: string) => type.toLowerCase().replace(/\b(tinyint|smallint|int|bigint)\(\d+\)/g, '$1')
  .replace(/\b(datetime)\(0\)/g, '$1').replace(/\s+/g, '');
const action = (value: string) => value === 'NO ACTION' ? 'RESTRICT' : value;

export async function targetFacts(context: TransferContext, target: MysqlDataTransferEndpoint) {
  const { version, dialect } = context.managed.status;
  const series = mysqlDataTransferServerSeries(version);
  const parts = version.replace(/^5\.5\.5-/, '').match(/^(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  const code = parts ? parts[0] * 10000 + parts[1] * 100 + parts[2] : 0;
  if (dialect === 'mysql' ? (series !== '8.0' && series !== '8.4') || code < 80021
    : dialect !== 'mariadb' || series !== '10.11' && series !== '11.4')
    throw Error('批量发布需要支持原子 InnoDB 重命名的 MySQL／MariaDB 版本');
  const { rows } = await query<{ host: string; server: string; port: string; account: string; mode: string; pageSize: string;
    identifierCase: string; step: string; offset: string; schemaName: string; schemaCollation: string }[]>(context,
    `SELECT @@hostname AS host, @@server_id AS server, @@port AS port, CURRENT_USER() AS account,
      @@SESSION.sql_mode AS mode, @@innodb_page_size AS pageSize, @@lower_case_table_names AS identifierCase,
      @@SESSION.auto_increment_increment AS step, @@SESSION.auto_increment_offset AS \`offset\`,
      SCHEMA_NAME AS schemaName, DEFAULT_COLLATION_NAME AS schemaCollation FROM information_schema.SCHEMATA
      WHERE BINARY SCHEMA_NAME=BINARY ? LIMIT 2`, undefined, [target.database]);
  const current = rows[0], pageSize = Number(current?.pageSize);
  if (rows.length !== 1 || current.schemaName !== target.database || !/^[A-Z0-9_,]*$/.test(current.mode) ||
    ![4096, 8192, 16384, 32768, 65536].includes(pageSize) || ![0, 1, 2].includes(Number(current.identifierCase)))
    throw Error('无法核对目标数据库及 InnoDB 配置');
  const modes = current.mode.split(',');
  const facts: CreateTargetFacts = { dialect, pageSize, noBackslashEscapes: modes.includes('NO_BACKSLASH_ESCAPES'),
    oracleText: modes.includes('ORACLE'), emptyStringIsNull: modes.includes('EMPTY_STRING_IS_NULL') };
  return { facts, mode: current.mode, identityStep: Number(current.step) === 1 && Number(current.offset) === 1,
    stamp: JSON.stringify([dialect, version, current]), fold: Number(current.identifierCase) !== 0,
    storesLowercase: Number(current.identifierCase) === 1 };
}

export async function assertVacant(context: TransferContext, target: MysqlDataTransferEndpoint, names: string[], fold: boolean) {
  const markers = names.map(() => fold ? 'BINARY LOWER(?)' : 'BINARY ?').join(',');
  const { rows } = await query<{ name: string }[]>(context, `SELECT TABLE_NAME AS name FROM information_schema.TABLES
    WHERE BINARY TABLE_SCHEMA=BINARY ? AND ${fold ? 'BINARY LOWER(TABLE_NAME)' : 'BINARY TABLE_NAME'} IN (${markers}) LIMIT 1`,
  undefined, [target.database, ...names]);
  if (rows.length) throw Error('目标库已有同名关系「' + rows[0].name + '」');
}

async function tableComment(context: TransferContext, target: MysqlDataTransferEndpoint, name: string) {
  const { rows } = await query<{ comment: string }[]>(context, `SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES
    WHERE BINARY TABLE_SCHEMA=BINARY ? AND BINARY TABLE_NAME=BINARY ? LIMIT 1`, undefined, [target.database, name]);
  return rows[0]?.comment;
}

async function configureWrites(context: TransferContext, mode: string) {
  const strict = [...new Set([...mode.split(',').filter(Boolean), 'STRICT_ALL_TABLES', 'NO_ENGINE_SUBSTITUTION', 'NO_AUTO_VALUE_ON_ZERO'])].join(',');
  await query(context, 'SET SESSION lock_wait_timeout=10, SESSION innodb_lock_wait_timeout=10, SESSION sql_mode=?, SESSION time_zone=\'+00:00\'', undefined, [strict]);
  await query(context, context.managed.status.dialect === 'mysql' ? 'SET SESSION max_execution_time=120000' : 'SET SESSION max_statement_time=120');
  await requireInnoDbStrictMode(context);
  await setTransferForeignKeyChecks(context, true);
  await query(context, 'SET SESSION unique_checks=1');
  if (context.managed.status.dialect === 'mariadb') await query(context, 'SET SESSION check_constraint_checks=1');
}

/** 在连接私有的临时列上核对无法完整反编译的枚举成员，并实际读取服务器应用的默认值。 */
async function verifyEnumValues(context: TransferContext, endpoint: MysqlDataTransferEndpoint, table: string, column: WireColumn,
  labels: readonly string[], readLabels: boolean, defaultLabel?: string) {
  const temporary = qualified(endpoint.database, 'tabrelio_enum_' + randomUUID().replaceAll('-', ''));
  const target = qualified(endpoint.database, table);
  // MariaDB 在空 SELECT 上仍要求额外列声明默认值。序号 0 专用于读取实际默认成员。
  await query(context, `CREATE TEMPORARY TABLE ${temporary} (seq INT PRIMARY KEY DEFAULT 0) ENGINE=InnoDB
    AS SELECT ${identifier(column.name)} AS label_value FROM ${target} WHERE FALSE`);
  try {
    if (defaultLabel !== undefined) {
      const { rows: inserted } = await query<ResultSetHeader>(context, `INSERT INTO ${temporary} (seq) VALUES (0)`);
      const { rows } = await query<{ ordinal: number; value: string }[]>(context,
        `SELECT label_value + 0 AS ordinal, HEX(CONVERT(label_value USING utf8mb4)) AS value FROM ${temporary} WHERE seq = 0`);
      if (inserted.warningStatus !== 0 || inserted.affectedRows !== 1 || rows.length !== 1 ||
          Number(rows[0].ordinal) !== labels.indexOf(defaultLabel) + 1 ||
          rows[0].value !== Buffer.from(defaultLabel).toString('hex').toUpperCase())
        throw Error('目标 ENUM「' + column.name + '」的默认值与建表预览不一致');
    }
    for (let start = 0; readLabels && start < labels.length; start += 256) {
      const group = labels.slice(start, start + 256);
      const values = group.map((_, index) => {
        const position = start + index + 1;
        return `(${position}, ${position})`;
      }).join(', ');
      const { rows: inserted } = await query<ResultSetHeader>(context, `INSERT INTO ${temporary} (seq, label_value) VALUES ${values}`);
      const { rows } = await query<{ ordinal: number; value: string }[]>(context,
        `SELECT label_value + 0 AS ordinal, HEX(CONVERT(label_value USING utf8mb4)) AS value FROM ${temporary}
        WHERE seq BETWEEN ${start + 1} AND ${start + group.length} ORDER BY seq`);
      if (inserted.warningStatus !== 0 || inserted.affectedRows !== group.length || rows.length !== group.length ||
          group.some((label, index) => Number(rows[index].ordinal) !== start + index + 1 ||
            rows[index].value !== Buffer.from(label).toString('hex').toUpperCase()))
        throw Error('目标 ENUM「' + column.name + '」的成员或顺序与建表预览不一致');
    }
  } finally { await query(context, 'DROP TEMPORARY TABLE ' + temporary); }
}

/** 同一物理表号、列、索引和约束都须与本次建表计划吻合。 */
async function verifyTable(context: TransferContext, endpoint: MysqlDataTransferEndpoint, staged: Staged,
  name: string, grants: string[], names: ReadonlyMap<string, string>, foreignInstalled: boolean, lock = false) {
  const { table, id } = await readTransferWriteTarget(context, endpoint, name, '迁移', grants, lock, true);
  const expected = staged.plan;
  if (id !== staged.id || table.columns.length !== expected.fields.length || table.columns.some((column, index) => {
    const planned = expected.fields[index].column;
    const sameType = planned.enumLabels ? column.typeName === 'ENUM' && column.enumLabelCount === planned.enumLabels.length &&
      (!column.enumLabels || JSON.stringify(column.enumLabels) === JSON.stringify(planned.enumLabels)) :
      normalizeType(column.type) === normalizeType(planned.type);
    return column.name !== planned.name || !sameType || column.generated;
  }))
    throw Error('目标表「' + name + '」的物理身份或字段定义不一致');
  for (const [index, { column, enumDefault }] of expected.fields.entries()) {
    const readLabels = !table.columns[index].enumLabels;
    if (column.enumLabels && (readLabels || enumDefault !== undefined))
      await verifyEnumValues(context, endpoint, name, column, column.enumLabels, readLabels, enumDefault);
  }
  if (await tableComment(context, endpoint, name) !== (foreignInstalled ? expected.comment ?? '' : staged.marker))
    throw Error('目标表「' + name + '」的注释与建表计划不一致');
  const full = await query<{ Field: string; Null: string; Extra: string; Collation: string | null; Default: string | null }[]>(context,
    'SHOW FULL COLUMNS FROM ' + qualified(endpoint.database, name));
  if (full.rows.length !== expected.fields.length || full.rows.some((row, index) => {
    const field = expected.fields[index];
    return row.Field !== field.column.name || (row.Null === 'YES') !== field.nullable || /\bauto_increment\b/i.test(row.Extra) !== !!field.identity ||
      (['VARCHAR', 'LONGTEXT', 'ENUM'].includes(field.column.typeName) && row.Collation !== 'utf8mb4_bin');
  })) throw Error('目标表「' + name + '」的可空性、自增列或编码不一致');
  if (expected.fields.some((field, index) => {
    if (!field.timestampDefault) return false;
    const sql = full.rows[index].Default;
    const actual = typeof sql === 'string' ? readMysqlStructureDefault({ kind: 'expression', sql }, table.columns[index].type) : undefined;
    return !sameStructureDefault(field.timestampDefault, actual);
  })) throw Error('目标表「' + name + '」的时间默认值与建表预览不一致');
  const indexes = new Map(table.indexes.map(index => [index.name, index]));
  if (expected.indexes.some(index => {
    const actual = indexes.get(index.name);
    return !actual || actual.kind !== index.kind || JSON.stringify(actual.parts.map(part => part.columnName)) !== JSON.stringify(index.columns);
  })) throw Error('目标表「' + name + '」的主键或索引不一致');
  if (expected.checks?.length) {
    const fields = new Map(table.columns.map(column => {
      const { charset, collation } = column.characterEncoding ?? {};
      return [column.name.toLowerCase(), { ...column, checkText: mysqlCheckText(table.dialect, column.type, charset, collation) }] as const;
    }));
    const checkDialect = { ...table.context, oracleText: table.mode.split(',').includes('ORACLE') };
    const checks = new Map(table.checks.map(check => [check.name, check]));
    // 原子改名前后都证明 CHECK 仍绑定到同一批目标字段并处于启用状态。
    for (const check of expected.checks) {
      const actual = checks.get(check.name);
      if (!actual?.enforced || projectCrossEngineCheck(actual.sql, checkDialect, checkDialect,
        field => fields.get(field.toLowerCase())) !== check.expression)
        throw Error('目标表「' + name + '」的 CHECK 与建表预览不一致');
    }
  }
  const plannedKeys = foreignInstalled ? expected.foreign : [];
  const keys = new Map(table.foreignKeys.map(key => [key.name, key]));
  if (table.foreignKeys.length !== plannedKeys.length || plannedKeys.some(key => {
    const actual = keys.get(key.name);
    return !actual || actual.parent.database !== endpoint.database || actual.parent.table !== names.get(key.parent) ||
      JSON.stringify(actual.childColumns) !== JSON.stringify(key.columns) || JSON.stringify(actual.parentColumns) !== JSON.stringify(key.remote) ||
      action(actual.onDelete) !== action(key.onDelete) || action(actual.onUpdate) !== action(key.onUpdate);
  })) throw Error('目标表「' + name + '」的外键绑定不一致');
  const identity = expected.fields.find(field => field.identity)?.identity;
  if (identity && BigInt(await readTransferAutoIncrement(context, endpoint, name)) < BigInt(identity)) throw Error('目标自增编号小于来源预览');
  return table;
}

async function lockStages(context: TransferContext, target: MysqlDataTransferEndpoint, names: string[]) {
  await query(context, 'LOCK TABLES ' + names.map(name => qualified(target.database, name) + ' WRITE').sort().join(', '));
}

/** 只清理能够锁定并证明属于本次操作的中间表，保留外键检查以保护其他表的可能引用。 */
async function cleanup(port: MysqlTransferTargetPort, target: MysqlDataTransferEndpoint, stamp: string, stages: Staged[], existing: readonly string[]) {
  const owned = stages.filter(stage => stage.id);
  if (!owned.length) return;
  await port.target(target, randomUUID(), async context => {
    const facts = await targetFacts(context, target);
    if (facts.stamp !== stamp) throw Error('目标服务器或会话已变化，无法清理中间表');
    await configureWrites(context, facts.mode);
    await lockStages(context, target, [...owned.map(stage => stage.name), ...existing]);
    try {
      for (const stage of owned) if (await readTransferTableId(context, target, stage.name) !== stage.id) throw Error('中间表身份已变化');
      for (const stage of owned) for (const key of stage.installed) {
        await query(context, 'ALTER TABLE ' + qualified(target.database, stage.name) + ' DROP FOREIGN KEY ' + identifier(key));
        stage.id = await readTransferTableId(context, target, stage.name);
      }
      for (const stage of owned) {
        await query(context, 'DROP TABLE ' + qualified(target.database, stage.name));
        stages.splice(stages.indexOf(stage), 1);
      }
    } finally { await query(context, 'UNLOCK TABLES'); }
  });
}

interface PreparedCreation {
  plans: MysqlTransferCreation[];
  evidence: { rows: TransferRows; slot?: number }[];
}

type StructurePublication = {
  existing: string[];
  revalidate(): Promise<void>;
  submitted(): void;
  published(ids: ReadonlyMap<string, string>): Promise<void>;
};

/** 写入和回读使用同一批记录证据。只有整批中间表核对成功才能发布正式名称。 */
export async function publishMysqlTransferCreations(ports: MysqlTransferTargetPort, endpoint: MysqlDataTransferEndpoint,
  taskId: string, stamp: string, finals: string[], key: Buffer | undefined,
  prepare: (context: TransferContext, facts: Awaited<ReturnType<typeof targetFacts>>, staging: MysqlDataTransferStaging) => Promise<PreparedCreation>,
  structure?: StructurePublication,
): Promise<Exclude<PostgresMysqlTransferResult, { status: 'incomplete' }>> {
  const staging = new MysqlDataTransferStaging(key);
  const digestKey = Buffer.from(staging.digestKey);
  const stages: Staged[] = [];
  let renameSubmitted = false, renameAccepted = false, disposed = false;
  let receipt: Extract<PostgresMysqlTransferResult, { status: 'committed' }> | undefined;
  let phase = '核对数据传输预览';
  const existing = structure?.existing ?? [];
  try {
    return await ports.target(endpoint, taskId, async context => {
      const target = await targetFacts(context, endpoint);
      if (target.stamp !== stamp) throw Error('目标数据库或会话条件已变化，请重新预览');
      await assertVacant(context, endpoint, finals, target.fold);
      const observed = await prepare(context, target, staging);
      await configureWrites(context, target.mode);
      const grants = await readTransferTargetGrants(context, '迁移');
      const middle = new Map([...existing.map(name => [name, name] as const),
        ...observed.plans.map(plan => [plan.target, '_tabrelio_stage_' + randomUUID().replaceAll('-', '')] as const)]);
      phase = '创建中间表';
      for (const blueprint of observed.plans) {
        const name = middle.get(blueprint.target)!;
        const created: Staged = { name, marker: 'tabrelio transfer ' + randomUUID(), plan: blueprint, installed: new Set() };
        const { rows: reply } = await query<ResultSetHeader>(context,
          mysqlTransferCreationSql(blueprint, endpoint.database, target.facts, middle, created.marker).create, () => { stages.push(created); });
        const id = await readTransferTableId(context, endpoint, name);
        if (await tableComment(context, endpoint, name) !== created.marker || await readTransferTableId(context, endpoint, name) !== id)
          throw Error('无法确认新建中间表身份');
        created.id = id;
        if (structure && reply.warningStatus !== 0) throw Error('补建目标表返回未核对的警告');
      }
      phase = '写入并核对中间表';
      await query(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await query(context, 'START TRANSACTION');
      for (const [index, stage] of stages.entries()) {
        const table = await verifyTable(context, endpoint, stage, stage.name, grants, middle, false, true);
        const { slot, rows } = observed.evidence[index];
        if (slot === undefined) continue;
        const projection = { ...stage.plan.write, name: table.name };
        for await (const batch of staging.read(slot, projection, rows, context.checkCancelled))
          await writeTransferRows(context, endpoint, projection, batch);
      }
      await query(context, 'COMMIT');
      let locked = false;
      try {
        await lockStages(context, endpoint, [...stages.map(stage => stage.name), ...existing]);
        locked = true;
        phase = '安装并核对中间表外键';
        for (const stage of stages) await verifyTable(context, endpoint, stage, stage.name, grants, middle, false);
        for (const stage of stages) {
          const statements = mysqlTransferCreationSql(stage.plan, endpoint.database, target.facts, middle).foreign;
          for (const [index, statement] of statements.entries()) {
            const { rows: reply } = await query<ResultSetHeader>(context, statement);
            // InnoDB 重建可能改变表号，此处始终持有前一对象的排他锁。
            stage.id = await readTransferTableId(context, endpoint, stage.name);
            stage.installed.add(stage.plan.foreign[index].name);
            if (structure && reply.warningStatus !== 0) throw Error('补建外键返回未核对的警告');
          }
          const { rows: reply } = await query<ResultSetHeader>(context, 'ALTER TABLE ' + qualified(endpoint.database, stage.name) +
            ' COMMENT=' + stringLiteral(stage.plan.comment ?? '', target.facts.noBackslashEscapes));
          stage.id = await readTransferTableId(context, endpoint, stage.name);
          if (structure && reply.warningStatus !== 0) throw Error('补建表备注返回未核对的警告');
        }
        const verifyAll = async (names: Map<string, string>) => {
          for (const [index, stage] of stages.entries()) {
            const name = names.get(stage.plan.target)!;
            await verifyTable(context, endpoint, stage, name, grants, names, true);
            const expected = observed.evidence[index].rows;
            const actual = await readTransferRows(context, endpoint, { ...stage.plan.write, name },
              { rows: expected.records, bytes: expected.bytes }, digestKey);
            if (!sameRows(expected, actual)) throw Error('表「' + name + '」回读与来源预览不一致');
          }
        };
        phase = '核对发布前的字段、外键和记录';
        await verifyAll(middle);
        await assertVacant(context, endpoint, finals, target.fold);
        if (structure) {
          await query(context, 'SET SESSION sql_mode=?', undefined, [target.mode]);
          await structure.revalidate();
          await configureWrites(context, target.mode);
        }
        await staging.dispose();
        disposed = true;
        if (target.facts.dialect === 'mariadb') {
          // MariaDB 拒绝同会话在 LOCK TABLES 下重命名。释放后立刻执行原子重命名，再锁定正式表逐一复核。
          await query(context, 'UNLOCK TABLES');
          locked = false;
        }
        phase = '发布正式表名';
        const rename = 'RENAME TABLE ' + stages.map(stage => qualified(endpoint.database, stage.name) + ' TO ' +
          qualified(endpoint.database, stage.plan.target)).join(', ');
        const { rows: renameReply } = await query<ResultSetHeader>(context, rename, () => { renameSubmitted = true; structure?.submitted(); });
        renameAccepted = true;
        if (structure && renameReply.warningStatus !== 0) throw Error('发布正式表名返回未核对的警告');
        if (!locked) { await lockStages(context, endpoint, [...finals, ...existing]); locked = true; }
        const published = new Map([...finals, ...existing].map(name => [name, name]));
        await verifyAll(published);
        if (structure) {
          await query(context, 'SET SESSION sql_mode=?', undefined, [target.mode]);
          await structure.revalidate();
          await structure.published(new Map(stages.map(stage => [stage.plan.target, stage.id!])));
        }
        receipt = { status: 'committed', tables: stages.map((stage, index) => ({ target: stage.plan.target, records: observed.evidence[index].rows.records, created: true })) };
        return receipt;
      } finally { if (locked) await query(context, 'UNLOCK TABLES'); }
    }, { tables: finals, protected: () => renameSubmitted });
  } catch (reason) {
    if (receipt) return { ...receipt, message: '建表和记录已核对，独立连接收尾待确认' };
    const code = (reason as { code?: string })?.code;
    if (renameAccepted) return { status: 'publishedUnverified', message: '服务器已确认发布正式表名，发布后回读未获确认，请核对目标库' };
    if (renameSubmitted && code !== 'ER_TABLE_EXISTS_ERROR')
      return { status: 'unknown', message: '正式表名的发布回执未知，请核对目标库' };
    if (!stages.length) throw reason;
    try { await cleanup(ports, endpoint, stamp, stages, existing); }
    catch { /* 保留无法证明安全清理的中间表，不按名称猜测归属。 */ }
    const detail = code && /^ER_[A-Z0-9_]{1,70}$/.test(code) ? '（' + code + '）' : '';
    return { status: stages.length ? 'notPublished' : 'rolledBack',
      message: (code === 'ER_TABLE_EXISTS_ERROR' ? '目标同名关系已存在' : phase + '失败' + detail) + '，正式表名未发布' +
        (stages.length ? '，待核对中间表 ' + stages.map(stage => stage.name).join('、') : '，中间表已清理') };
  } finally {
    try { if (!disposed) await staging.dispose(); }
    finally { digestKey.fill(0); }
  }
}
