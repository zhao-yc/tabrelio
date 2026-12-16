import { createHash } from 'node:crypto';
import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { postgresRelationName } from '../shared/postgresSql';
import type { PostgresMysqlTransferPreviewInput } from '../shared/postgresMysqlTransfer';
import type { PostgresStructureResult } from '../shared/postgresStructure';
import { mysqlCheckText, projectCrossEngineCheck, readPostgresCheckText } from './crossEngineStructureChecks';
import { projectStructureDefault, readPostgresCastText, readPostgresStructureDefault, structureDefaultSql,
  timestampStructureDefaultSql } from './crossEngineStructureDefaults';
import { mysqlJsonDefaultSql, nativeMysqlJsonDefaults, readPostgresJsonDefault } from './crossEngineJsonDefaults';
import { postgresClockOrInterval } from './crossEngineTime';
import { mysqlForeignColumnFamily } from './crossEngineStructureForeignKeys';
import { transferColumnExpression, type TransferTable } from './mysqlDataTransfer';
import type { PostgresConnection } from './postgres/connection';
import { readPostgresStructureFacts } from './postgres/relationStructure';
import { readPostgresTransferRelation } from './postgres/tableTransfer';
import { readPostgresScalarTransferEnums } from './postgres/tableTransferEnums';
import { readPostgresOwnedSequences } from './postgres/tableBackup';
import { identifier, stringLiteral } from './sql';
import type { StructureTaskContext } from './structureDefinition';
import type { CreateTargetFacts, MysqlTransferCreation } from './mysqlTransferNewTable';

type Entry = PostgresMysqlTransferPreviewInput['tables'][number];
type Column = PostgresStructureResult['columns'][number];
type Field = MysqlTransferCreation['fields'][number];
type Index = MysqlTransferCreation['indexes'][number];
const objects = { p: 'primary', u: 'unique' } as const;
const kinds = { a: 'NO ACTION', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL' } as const;
const intTypes = new Map([['20', ['BIGINT', 8]], ['21', ['SMALLINT', 2]], ['23', ['INT', 4]]]) as ReadonlyMap<string, readonly [string, number]>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const mysqlCreationObjectName = (table: string, kind: string, name: string) => 'tabrelio_' + hash([table, kind, name]).slice(0, 28);
const defaults = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export interface PostgresMysqlCreateTarget extends MysqlTransferCreation {
  entry: Entry; notes: string[]; sourceStamp: string;
}

type Parent = { relation: ReturnType<typeof postgresRelationName>; target: string;
  fields: Map<string, TransferTable['columns'][number]>; keys: readonly string[][] };

/** 已有父表只使用传输清单中显式映射的字段及目录已核对的普通唯一键。 */
export function postgresMysqlExistingParent(entry: Entry, table: TransferTable): Parent {
  const columns = new Map(table.columns.map(column => [column.name, column]));
  const keys = table.indexes.filter(index => (index.kind === 'primary' || index.kind === 'unique') && index.method === 'BTREE' &&
    !index.opaqueReasons.length && index.parts.every(part => part.columnName && !part.prefixLength && part.direction !== 'desc' && !part.opaqueReasons.length));
  return { relation: postgresRelationName(entry.source), target: table.name, fields: new Map(entry.fields.map(field => [field.source, columns.get(field.target)!])),
    keys: keys.map(index => index.parts.map(part => part.columnName!)) };
}

/** 类型与长度参数来自限定的 PostgreSQL 内置类型和 typmod，不把源端类型定义直接送给目标。 */
export function postgresMysqlCreateType(oid: string, type: string,
  facts: Pick<CreateTargetFacts, 'dialect'> & Partial<Pick<CreateTargetFacts, 'noBackslashEscapes' | 'emptyStringIsNull'>>,
  enumLabels?: readonly string[]): { sql: string; kind: string; width: number; binary?: true; note?: string; enumLabels?: readonly string[] } {
  if (enumLabels) {
    // InnoDB 会裁掉 ENUM 标签末尾的空格。新表须按来源成员的原始顺序完整回读。
    if (!enumLabels.length || enumLabels.length > 65535 || enumLabels.some(label =>
      label.endsWith(' ') || [...label].length > 255 || label.includes('\0') ||
      facts.emptyStringIsNull && label === ''))
      throw Error('来源枚举类型「' + type + '」的成员无法在目标 ENUM 中完整保留');
    return { sql: 'ENUM(' + enumLabels.map(label => stringLiteral(label, facts.noBackslashEscapes)).join(', ') + ')',
      kind: 'ENUM', width: enumLabels.length > 255 ? 2 : 1, enumLabels };
  }
  const integer = intTypes.get(oid);
  if (integer) return { sql: integer[0], kind: integer[0], width: integer[1] };
  if (oid === '16') return { sql: 'TINYINT UNSIGNED', kind: 'TINYINT', width: 1 };
  if (oid === '700') return { sql: 'FLOAT', kind: 'FLOAT', width: 4 };
  if (oid === '701') return { sql: 'DOUBLE', kind: 'DOUBLE', width: 8 };
  if (oid === '17') return { sql: 'LONGBLOB', kind: 'LONGBLOB', width: Infinity, binary: true };
  if (oid === '2950') return { sql: 'VARCHAR(36)', kind: 'VARCHAR', width: 144 };
  if (oid === '1042' || oid === '1043') {
    const size = Number(/\((\d+)\)$/.exec(type)?.[1]);
    if (Number.isSafeInteger(size) && size > 0 && size <= 768)
      return { sql: 'VARCHAR(' + size + ')', kind: 'VARCHAR', width: size * 4,
        ...(oid === '1042' ? { note: '定长字符转换为 VARCHAR' } : {}) };
  }
  if (oid === '3802' || oid === '114' && facts.dialect === 'mariadb') return { sql: 'JSON', kind: 'JSON', width: Infinity,
    ...(facts.dialect === 'mysql' ? { note: '写入原生 JSON 前核对成员及数值' } : {}) };
  if (['25', '1042', '1043', '114'].includes(oid)) return { sql: 'LONGTEXT', kind: 'LONGTEXT', width: Infinity,
    ...(oid === '114' ? { note: 'JSON 按原文存入 LONGTEXT' } : oid !== '25' ? { note: '字符字段转换为 LONGTEXT' } : {}) };
  if (oid === '1700') {
    const size = /^numeric\((\d+),\s*(-?\d+)\)$/.exec(type);
    if (size) {
      const p = Number(size[1]), s = Number(size[2]);
      if (p > 0 && p <= 65 && s >= 0 && s <= p && s <= (facts.dialect === 'mysql' ? 30 : 38))
        return { sql: 'DECIMAL(' + p + ',' + s + ')', kind: 'DECIMAL', width: 32 };
    }
    return { sql: 'LONGTEXT', kind: 'LONGTEXT', width: Infinity, note: '目标定点数精度无法覆盖来源声明，按精确文本保存' };
  }
  if (oid === '1082') return { sql: 'DATE', kind: 'DATE', width: 3 };
  if (oid === '1083' || oid === '1186') {
    const time = postgresClockOrInterval(type);
    if (time) return { sql: 'TIME(' + time.precision + ')', kind: 'TIME', width: 6,
      ...(time.kind === 'duration' ? { note: '仅可保存 TIME 范围内的时分秒时长' } : {}) };
  }
  if (oid === '1114' || oid === '1184') {
    const precision = Number(/\(([0-6])\)/.exec(type)?.[1] ?? 6);
    return { sql: 'DATETIME(' + precision + ')', kind: 'DATETIME', width: 8,
      ...(oid === '1184' ? { note: '带时区时间戳按 UTC 写入 DATETIME' } : {}) };
  }
  if (oid === '1560') {
    const width = Number(/^bit\((\d+)\)$/.exec(type)?.[1] ?? 1);
    if (Number.isInteger(width) && width >= 1 && width <= 64) return { sql: 'BIT(' + width + ')', kind: 'BIT', width: Math.ceil(width / 8) };
  }
  throw Error('来源类型「' + type + '」无法映射到新表字段');
}

function portableDefault(column: Column, type: ReturnType<typeof postgresMysqlCreateType>, facts: CreateTargetFacts) {
  const raw = column.defaultExpression;
  if (!raw) return;
  if (/^null(?:::.*)?$/i.test(raw)) return 'NULL';
  if (type.kind === 'TINYINT' && (raw === 'true' || raw === 'false')) return raw === 'true' ? '1' : '0';
  if (['BIGINT', 'INT', 'SMALLINT', 'DECIMAL', 'FLOAT', 'DOUBLE'].includes(type.kind)) {
    const number = /^'([+\-0-9.eE]+)'::(?:bigint|integer|smallint|numeric|real|double precision)$/.exec(raw)?.[1] ?? raw;
    if (defaults.test(number)) return number;
  }
  // 只重编译规范的 SQL 字面量，源端函数和其他表达式进入预览说明。
  if (type.kind === 'VARCHAR') {
    const match = /^'((?:[^']|'')*)'::(?:text|character varying|character|uuid)$/.exec(raw);
    if (match && !/[\\\x00]/.test(match[1])) return stringLiteral(match[1].replaceAll("''", "'"), facts.noBackslashEscapes);
  }
}

/** 只迁移目录反编译的同类型枚举常量。默认函数仍由用户重新配置。 */
function enumDefaultLabel(column: Column, labels: readonly string[]): string | undefined {
  const label = readPostgresCastText(column.defaultExpression, column.type);
  if (label !== undefined && labels.includes(label)) return label;
}

/** 源端结构、主键顺序、索引和外键都从原生目录读取，DDL 只从验证后的模型生成。 */
export async function preparePostgresMysqlCreations(context: StructureTaskContext, connection: PostgresConnection, input: Pick<PostgresMysqlTransferPreviewInput, 'tables'>,
  facts: CreateTargetFacts, planForeign = true, existingParents: readonly Parent[] = []) {
  await connection.query('SET LOCAL standard_conforming_strings = on', undefined, { rows: 0, bytes: 0 });
  const output: PostgresMysqlCreateTarget[] = [];
  const structures: PostgresStructureResult[] = [];
  for (const entry of input.tables) {
    const relation = await readPostgresTransferRelation(connection, entry.source, undefined, 'ACCESS SHARE');
    const { oid, output: structure } = await readPostgresStructureFacts(connection, entry.source);
    if (oid !== relation.oid) throw Error('来源表目录已变化，请重新预览');
    const native = new Map(structure.columns.map(column => [column.name, column]));
    const checkText = structure.constraints.some(constraint => constraint.check) ? await readPostgresCheckText(connection, oid) : undefined;
    const enums = await readPostgresScalarTransferEnums(connection, oid);
    const sourceTypes = new Map(relation.columns.map((column, index) => [column.name, relation.typeOids[index]]));
    const names = new Map(entry.fields.map(field => [field.source, field.target]));
    const notes: string[] = [];
    if (relation.kind === 'p') notes.push('分区来源合并为一张目标 InnoDB 表');
    const fields: Field[] = entry.fields.map(field => {
      const column = native.get(field.source), oid = sourceTypes.get(field.source), name = mysqlBackupTableName.parse(field.target);
      if (!column || !oid) throw Error('来源字段「' + field.source + '」已不存在');
      const type = postgresMysqlCreateType(oid, column.type, facts, enums.get(field.source)?.type.labels);
      if (type.note) notes.push('字段「' + column.name + '」' + type.note);
      if (column.generation) notes.push('生成字段「' + column.name + '」' + (entry.mode === 'create-structure'
        ? '转换为普通字段，生成公式需要在目标重新配置' : '按普通字段复制已有计算结果'));
      const parts = [identifier(name), type.sql, column.nullable ? 'NULL' : 'NOT NULL'];
      const sourceDefault = readPostgresStructureDefault(column.defaultExpression, column.type);
      const projected = projectStructureDefault(sourceDefault, false);
      const enumDefault = type.enumLabels && enumDefaultLabel(column, type.enumLabels);
      const jsonDefault = oid === '114' || oid === '3802' ? readPostgresJsonDefault(column.defaultExpression, column.type) : undefined;
      const defaultSql = jsonDefault !== undefined ? mysqlJsonDefaultSql(jsonDefault) :
        enumDefault !== undefined ? stringLiteral(enumDefault, facts.noBackslashEscapes) :
        projected?.kind === 'timestamp' ? timestampStructureDefaultSql(projected, type.sql, false) :
        projected?.kind === 'temporal' ? structureDefaultSql(projected, type.sql, false,
          facts.noBackslashEscapes, facts.emptyStringIsNull, undefined, facts.dialect) :
          portableDefault(column, type, facts);
      if (defaultSql) parts.push('DEFAULT ' + defaultSql);
      else if (column.defaultExpression && !column.identity) notes.push('字段「' + column.name + '」的默认表达式需要在目标重新配置');
      else if (type.enumLabels && !column.nullable && !column.defaultExpression)
        notes.push('目标 ENUM「' + name + '」省略字段时可使用首个成员作为隐式默认值');
      if (defaultSql && sourceDefault?.kind === 'timestamp' && sourceDefault.clock === 'transaction')
        notes.push('字段「' + column.name + '」的时间默认值采用目标语句开始时间');
      if (column.comment !== null && !column.comment.includes('\0') && [...column.comment].length <= 1024)
        parts.push('COMMENT ' + stringLiteral(column.comment, facts.noBackslashEscapes));
      if (oid === '16') parts.push('CHECK (' + identifier(name) + ' IN (0,1))');
      return { source: field.source, nullable: column.nullable, width: type.width, sql: parts.join(' '),
        ...(defaultSql && (projected?.kind === 'timestamp' || projected?.kind === 'temporal') ? { timeDefault: projected } : {}),
        ...(enumDefault !== undefined ? { enumDefault } : {}),
        ...(jsonDefault !== undefined ? { jsonDefault } : {}),
        column: { name, type: type.sql, typeName: type.kind, binary: !!type.binary, allowsOmission: column.nullable || !!defaultSql,
          expression: transferColumnExpression(identifier(name), type.kind, !!type.binary), typeSignature: type.sql,
          ...(type.enumLabels ? { enumLabels: type.enumLabels } : {}),
          ...(['VARCHAR', 'LONGTEXT', 'ENUM'].includes(type.kind) ? { characterEncoding: { charset: 'utf8mb4', collation: 'utf8mb4_bin' } } : {}) } };
    });
    await nativeMysqlJsonDefaults(context, facts.dialect, fields.flatMap(({ column, jsonDefault }) =>
      column.typeName === 'JSON' && jsonDefault !== undefined ? [{ name: column.name, value: jsonDefault }] : []));
    const mapped = new Map(fields.map(field => [field.column.name, field]));
    const constraints = new Map(structure.constraints.map(item => [item.name, item]));
    const indexes: Index[] = [];
    for (const index of structure.indexes) {
      const parts = index.parts?.filter(part => part.key) ?? [];
      const columns = parts.map(part => part.column && names.get(part.column));
      const width = columns.reduce((total, column) => total + (column ? mapped.get(column)!.width : Infinity), 0);
      const maximum = Math.min(3072, facts.pageSize * 3 / 16);
      const constraint = index.constraint ? constraints.get(index.constraint) : undefined;
      if (index.method !== 'btree' || !index.valid || !index.ready || !parts.length || columns.some(column => !column) ||
        width > maximum || parts.length > 16 || index.nullsNotDistinct || constraint?.deferrable ||
        index.parts?.some(part => !part.key) || /\)\s+(WHERE|WITH)\b/i.test(index.definition)) {
        notes.push('来源索引「' + index.name + '」的类型、字段或键宽需要在目标重新配置');
        continue;
      }
      const kind = index.primary ? objects.p : index.unique ? objects.u : 'ordinary';
      const name = kind === 'primary' ? 'PRIMARY' : mysqlCreationObjectName(entry.target, 'index', index.name);
      const descending = parts.map(part => part.descending && kind !== 'primary');
      const list = columns.map((column, i) => identifier(column!) + (descending[i] ? ' DESC' : '')).join(', ');
      indexes.push({ name, kind, columns: columns as string[], descending, sql: (kind === 'primary' ? 'PRIMARY KEY' :
        (kind === 'unique' ? 'UNIQUE KEY ' : 'KEY ') + identifier(name)) + ' (' + list + ')' });
    }
    const identities = structure.columns.filter(column => column.identity);
    if (identities.length) {
      const sequences = await readPostgresOwnedSequences(connection, oid);
      for (const column of identities) {
        const field = mapped.get(names.get(column.name) ?? ''), sequence = sequences.get(column.name);
        if (identities.length === 1 && field && sequence && !sequence.cycle && sequence.settings.increment === '1' && intTypes.has(sourceTypes.get(column.name)!) &&
          indexes.some(index => index.columns[0] === field.column.name)) {
          const state = await connection.query('SELECT last_value::text, is_called FROM ' + sequence.name, undefined, { rows: 1, bytes: 1024 });
          const { c0: last, c1: called } = state.rows[0] ?? {};
          if (typeof last === 'string' && /^\d{1,19}$/.test(last) && (called === 't' || called === 'f')) {
            const next = BigInt(last) + (called === 't' ? 1n : 0n);
            if (next > 0n && next <= BigInt(sequence.settings.maximum)) {
              field.identity = String(next); field.sql += ' AUTO_INCREMENT';
              if (column.identity === 'a') notes.push('字段「' + column.name + '」转换为 AUTO_INCREMENT，可显式写入已有值');
              continue;
            }
          }
        }
        notes.push('字段「' + column.name + '」保留已有数值，身份序列需要在目标重新配置');
      }
    }
    const checkDialect = { dialect: facts.dialect, oracleText: facts.oracleText,
      mode: { ansiQuotes: false, noBackslashEscapes: facts.noBackslashEscapes } };
    // 保留可能级联改写或删除记录的外键。CHECK 与这类外键共用子键时不能保证来源行为。
    const cascadingColumns = new Set(structure.constraints.flatMap(({ foreign }) => foreign &&
      (!['a', 'r'].includes(foreign.onUpdate) || !['a', 'r'].includes(foreign.onDelete)) ?
      foreign.pairs.map(pair => pair.local) : []));
    // 来源快照以 pg_catalog 为搜索路径反编译。函数和自定义运算符不会混入目标的内置比较。
    const checks = structure.constraints.flatMap(({ name, check, inherited, validated }) => {
      if (!check) return [];
      const expression = validated && check.enforced && !inherited && !check.noInherit &&
        projectCrossEngineCheck(check.expression, 'postgresql', checkDialect, reference => {
          const source = native.get(reference), field = mapped.get(names.get(reference) ?? '');
          if (!source || !field || source.generation || source.identity || field.identity || cascadingColumns.has(reference)) return;
          const { charset, collation } = field.column.characterEncoding ?? {};
          return { name: field.column.name, type: field.column.type, sourceType: source.type,
            checkText: mysqlCheckText(facts.dialect, field.column.type, charset, collation),
            sourceCheckText: checkText?.get(reference) ?? null };
        });
      if (!expression) {
        notes.push('来源 CHECK「' + name + '」需要在目标重新配置');
        return [];
      }
      if (check.comment) notes.push('来源 CHECK「' + name + '」的备注需要在目标重新配置');
      return [{ name: mysqlCreationObjectName(entry.target, 'check', name), expression }];
    });
    if (structure.constraints.some(constraint => constraint.kind === 'x')) notes.push('来源排斥约束需要在目标重新配置');
    if (structure.columns.some(column => ['text', 'character varying', 'character'].some(type => column.type.startsWith(type))))
      notes.push('字符字段使用目标 utf8mb4_bin 排序规则');
    structures.push(structure);
    output.push({ target: entry.target, entry, fields, indexes, checks, notes, foreign: [],
      comment: structure.comment && !structure.comment.includes('\0') && [...structure.comment].length <= 2048 ? structure.comment : undefined,
      write: { name: entry.target, dialect: facts.dialect, columns: fields.map(field => field.column) },
      sourceStamp: hash([relation.stamp, structure.columns, structure.constraints, structure.indexes, structure.comment,
        fields.map(field => field.identity), checkText && [...checkText], fields.map(field => field.column.enumLabels)]) });
  }
  // 结构比较按完整配对清单另行解析父表，包含已经存在的目标。
  if (!planForeign) return output;
  const newParents: Parent[] = output.map((creation, index) => ({ relation: structures[index], target: creation.target,
    fields: new Map(creation.fields.map(field => [field.source, field.column])),
    keys: creation.indexes.filter(key => key.kind !== 'ordinary' && !key.descending?.some(Boolean)).map(key => key.columns) }));
  const allParents = [...newParents, ...existingParents];
  for (const [index, creation] of output.entries()) {
    const own = newParents[index];
    for (const constraint of structures[index].constraints) {
      const foreign = constraint.foreign;
      if (!foreign || constraint.inherited) continue;
      const parents = allParents.filter(parent => parent.relation.schema === foreign.schema && parent.relation.name === foreign.table);
      const self = own.relation.schema === foreign.schema && own.relation.name === foreign.table;
      const parent = self ? own : parents.length === 1 ? parents[0] : undefined;
      const local = foreign.pairs.map(pair => own.fields.get(pair.local));
      const remote = foreign.pairs.map(pair => parent?.fields.get(pair.remote));
      if (!parent || !local.every(column => column !== undefined) || !remote.every(column => column !== undefined) || !foreign.enforced || !constraint.validated ||
        foreign.match !== 's' || !(foreign.onUpdate in kinds) || !(foreign.onDelete in kinds) ||
        !parent.keys.some(key => key.length === remote.length && key.every((column, position) => column === remote[position].name)) ||
        local.some((column, position) => {
          const target = remote[position];
          return mysqlForeignColumnFamily(column.type) !== mysqlForeignColumnFamily(target.type) ||
            JSON.stringify(column.enumLabels) !== JSON.stringify(target.enumLabels) ||
            column.characterEncoding?.charset !== target.characterEncoding?.charset ||
            column.characterEncoding?.collation !== target.characterEncoding?.collation;
        })) {
        creation.notes.push('外键「' + constraint.name + '」需要在目标配对父表、唯一键及兼容字段');
        continue;
      }
      if (constraint.deferrable) creation.notes.push('外键「' + constraint.name + '」在目标使用立即校验');
      creation.foreign.push({ name: mysqlCreationObjectName(creation.target, 'fk', constraint.name), parent: parent.target,
        columns: local.map(column => column.name), remote: remote.map(column => column.name), onUpdate: kinds[foreign.onUpdate as keyof typeof kinds],
        onDelete: kinds[foreign.onDelete as keyof typeof kinds] });
    }
  }
  return output;
}
