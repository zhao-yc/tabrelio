import { createHash } from 'node:crypto';
import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import type { PostgresMysqlTransferPreviewInput } from '../shared/postgresMysqlTransfer';
import type { PostgresStructureResult } from '../shared/postgresStructure';
import { transferColumnExpression, type TransferRowTable } from './mysqlDataTransfer';
import type { PostgresConnection } from './postgres/connection';
import { readPostgresStructureFacts } from './postgres/relationStructure';
import { readPostgresTransferRelation } from './postgres/tableTransfer';
import { readPostgresOwnedSequences } from './postgres/tableBackup';
import { identifier, qualified, stringLiteral } from './sql';

type Entry = PostgresMysqlTransferPreviewInput['tables'][number];
type Column = PostgresStructureResult['columns'][number];
type WireColumn = TransferRowTable['columns'][number];
type Field = { source: string; column: WireColumn; nullable: boolean; sql: string; identity?: string; width: number };
type Index = { kind: 'primary' | 'unique' | 'ordinary'; name: string; columns: string[]; sql: string };
const objects = { p: 'primary', u: 'unique' } as const;
const kinds = { a: 'NO ACTION', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL' } as const;
const intTypes = new Map([['20', ['BIGINT', 8]], ['21', ['SMALLINT', 2]], ['23', ['INT', 4]]]) as ReadonlyMap<string, readonly [string, number]>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const nameFor = (table: string, kind: string, name: string) => 'tabrelio_' + hash([table, kind, name]).slice(0, 28);
const defaults = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const charset = ' ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';

export interface CreateTargetFacts { dialect: 'mysql' | 'mariadb'; noBackslashEscapes: boolean; pageSize: number; }
export interface PostgresMysqlCreateTarget {
  target: string; entry: Entry; write: TransferRowTable; fields: Field[]; indexes: Index[]; notes: string[];
  comment?: string; foreign: { name: string; parent: string; columns: string[]; remote: string[]; onUpdate: string; onDelete: string }[];
  sourceStamp: string;
}

/** 类型与长度参数来自限定的 PostgreSQL 内置类型和 typmod，不把源端类型定义直接送给目标。 */
export function postgresMysqlCreateType(oid: string, type: string, facts: CreateTargetFacts): { sql: string; kind: string; width: number; binary?: true; note?: string } {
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
  if (['25', '1042', '1043', '114', '3802'].includes(oid)) return { sql: 'LONGTEXT', kind: 'LONGTEXT', width: Infinity,
    ...(['114', '3802'].includes(oid) ? { note: 'JSON 按原文存入 LONGTEXT' } : oid !== '25' ? { note: '字符字段转换为 LONGTEXT' } : {}) };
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
  if (type.kind === 'VARCHAR' || type.kind === 'DATE' || type.kind === 'DATETIME') {
    const match = /^'((?:[^']|'')*)'::(?:text|character varying|character|uuid|date|timestamp(?: without time zone)?)$/.exec(raw);
    if (match && !/[\\\x00]/.test(match[1])) return stringLiteral(match[1].replaceAll("''", "'"), facts.noBackslashEscapes);
  }
}

/** 源端结构、主键顺序、索引和外键都从原生目录读取，DDL 只从验证后的模型生成。 */
export async function preparePostgresMysqlCreations(connection: PostgresConnection, input: PostgresMysqlTransferPreviewInput, facts: CreateTargetFacts) {
  const output: PostgresMysqlCreateTarget[] = [];
  const structures: PostgresStructureResult[] = [];
  for (const entry of input.tables) {
    const relation = await readPostgresTransferRelation(connection, entry.source, undefined, 'ACCESS SHARE');
    const { oid, output: structure } = await readPostgresStructureFacts(connection, entry.source);
    if (oid !== relation.oid) throw Error('来源表目录已变化，请重新预览');
    const native = new Map(structure.columns.map(column => [column.name, column]));
    const sourceTypes = new Map(relation.columns.map((column, index) => [column.name, relation.typeOids[index]]));
    const names = new Map(entry.fields.map(field => [field.source, field.target]));
    const notes: string[] = [];
    if (relation.kind === 'p') notes.push('分区来源合并为一张目标 InnoDB 表');
    const fields: Field[] = entry.fields.map(field => {
      const column = native.get(field.source), oid = sourceTypes.get(field.source), name = mysqlBackupTableName.parse(field.target);
      if (!column || !oid) throw Error('来源字段「' + field.source + '」已不存在');
      const type = postgresMysqlCreateType(oid, column.type, facts);
      if (type.note) notes.push('字段「' + column.name + '」' + type.note);
      if (column.generation) notes.push('生成字段「' + column.name + '」按普通字段复制已有计算结果');
      const parts = [identifier(name), type.sql, column.nullable ? 'NULL' : 'NOT NULL'];
      const constant = portableDefault(column, type, facts);
      if (constant) parts.push('DEFAULT ' + constant);
      else if (column.defaultExpression && !column.identity) notes.push('字段「' + column.name + '」的默认表达式需要在目标重新配置');
      if (column.comment !== null && !column.comment.includes('\0') && [...column.comment].length <= 1024)
        parts.push('COMMENT ' + stringLiteral(column.comment, facts.noBackslashEscapes));
      if (oid === '16') parts.push('CHECK (' + identifier(name) + ' IN (0,1))');
      return { source: field.source, nullable: column.nullable, width: type.width, sql: parts.join(' '),
        column: { name, type: type.sql, typeName: type.kind, binary: !!type.binary, allowsOmission: column.nullable || !!constant,
          expression: transferColumnExpression(identifier(name), type.kind, !!type.binary), typeSignature: type.sql } };
    });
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
      const name = kind === 'primary' ? 'PRIMARY' : nameFor(entry.target, 'index', index.name);
      const list = columns.map((column, i) => identifier(column!) + (parts[i].descending && kind !== 'primary' ? ' DESC' : '')).join(', ');
      indexes.push({ name, kind, columns: columns as string[], sql: (kind === 'primary' ? 'PRIMARY KEY' :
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
    if (structure.constraints.some(constraint => constraint.kind === 'c' || constraint.kind === 'x'))
      notes.push('来源 CHECK 和排斥约束需要在目标重新配置');
    if (structure.columns.some(column => ['text', 'character varying', 'character'].some(type => column.type.startsWith(type))))
      notes.push('字符字段使用目标 utf8mb4_bin 排序规则');
    structures.push(structure);
    output.push({ target: entry.target, entry, fields, indexes, notes, foreign: [],
      comment: structure.comment && !structure.comment.includes('\0') && [...structure.comment].length <= 2048 ? structure.comment : undefined,
      write: { name: entry.target, dialect: facts.dialect, columns: fields.map(field => field.column) },
      sourceStamp: hash([relation.stamp, structure.columns, structure.constraints, structure.indexes, structure.comment, fields.map(field => field.identity)]) });
  }
  for (const [index, creation] of output.entries()) {
    const names = new Map(creation.fields.map(field => [field.source, field.column.name]));
    for (const constraint of structures[index].constraints) {
      const foreign = constraint.foreign;
      if (!foreign || constraint.inherited) continue;
      const parents = output.filter((_, index) => structures[index].schema === foreign.schema && structures[index].name === foreign.table);
      const self = structures[index].schema === foreign.schema && structures[index].name === foreign.table;
      const parent = self ? creation : parents.length === 1 ? parents[0] : undefined;
      const parentFields = new Map(parent?.fields.map(field => [field.source, field.column.name]));
      const local = foreign.pairs.map(pair => names.get(pair.local)), remote = foreign.pairs.map(pair => parentFields.get(pair.remote));
      if (!parent || local.some(column => !column) || remote.some(column => !column) || !foreign.enforced || !constraint.validated ||
        foreign.match !== 's' || !(foreign.onUpdate in kinds) || !(foreign.onDelete in kinds) ||
        !parent.indexes.some(key => key.kind !== 'ordinary' && JSON.stringify(key.columns) === JSON.stringify(remote)) ||
        local.some((column, index) => creation.fields.find(field => field.column.name === column)?.column.type !==
          parent.fields.find(field => field.column.name === remote[index])?.column.type)) {
        creation.notes.push('外键「' + constraint.name + '」需要在目标配对父表、唯一键及兼容字段');
        continue;
      }
      if (constraint.deferrable) creation.notes.push('外键「' + constraint.name + '」在目标使用立即校验');
      creation.foreign.push({ name: nameFor(creation.target, 'fk', constraint.name), parent: parent.target,
        columns: local as string[], remote: remote as string[], onUpdate: kinds[foreign.onUpdate as keyof typeof kinds],
        onDelete: kinds[foreign.onDelete as keyof typeof kinds] });
    }
  }
  return output;
}

export function postgresMysqlCreationSql(plan: PostgresMysqlCreateTarget, database: string, facts: CreateTargetFacts,
  names: ReadonlyMap<string, string>, comment = plan.comment) {
  const table = qualified(database, names.get(plan.target)!);
  const identity = plan.fields.find(field => field.identity)?.identity;
  const create = 'CREATE TABLE ' + table + ' (\n  ' + [...plan.fields.map(field => field.sql), ...plan.indexes.map(index => index.sql)].join(',\n  ') + '\n)' + charset +
    (identity ? ' AUTO_INCREMENT=' + identity : '') + (comment ? ' COMMENT=' + stringLiteral(comment, facts.noBackslashEscapes) : '');
  const foreign = plan.foreign.map(key => 'ALTER TABLE ' + table + ' ADD CONSTRAINT ' + identifier(key.name) +
    ' FOREIGN KEY (' + key.columns.map(identifier).join(', ') + ') REFERENCES ' + qualified(database, names.get(key.parent)!) +
    ' (' + key.remote.map(identifier).join(', ') + ') ON UPDATE ' + key.onUpdate + ' ON DELETE ' + key.onDelete);
  return { create, foreign };
}
