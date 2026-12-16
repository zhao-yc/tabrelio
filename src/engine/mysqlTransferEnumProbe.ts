import { randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import type { TableColumnDefinition, TableDefinitionContext } from '../shared/tableColumnPatches';
import { identifier, qualified, stringLiteral } from './sql';
import { structureTaskQuery as query, type StructureTaskContext } from './structureDefinition';
import { editableColumnType } from './tableColumnDefinition';

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export class MysqlEnumTemporaryProbeRequired extends Error {}

/** 目录可能把无法表示的 Unicode 成员显示为问号。数量证据仍可用于原生序号回读。 */
export function mysqlEnumCatalogue(column: TableColumnDefinition, context: TableDefinitionContext) {
  const enumeration = editableColumnType(column, context);
  if (enumeration?.kind !== 'enumeration' || enumeration.type !== 'ENUM') return;
  const values = enumeration.values;
  const labels = new Set(values).size === values.length && values.every(label => !/[?\x00\uFFFD]/u.test(label)) ? values : undefined;
  return { count: values.length, labels };
}

function member(row: { ordinal: number | string; value: string | null }) {
  const ordinal = Number(row.ordinal);
  if (!Number.isSafeInteger(ordinal) || ordinal < 1 || ordinal > 65535 || row.value === null || !/^(?:[0-9A-F]{2})*$/.test(row.value))
    throw Error('无法核对 ENUM 的实际成员，或默认值使用了错误序号 0');
  return { ordinal, label: utf8.decode(Buffer.from(row.value, 'hex')) };
}

/** 目录有损时只复制列定义到连接私有临时表，按已核对的序号读取实际标签。 */
export async function probeMysqlTransferEnum(context: StructureTaskContext, database: string, table: string, column: string,
  count: number, readDefault: boolean) {
  const temporary = qualified(database, 'tabrelio_enum_' + randomUUID().replaceAll('-', ''));
  const target = qualified(database, table);
  const read = 'SELECT label_value + 0 AS ordinal, HEX(CONVERT(label_value USING utf8mb4)) AS value FROM ' + temporary;
  // 即使 SELECT 为空，服务器也要求额外的列可取默认值。槽位 0 用于测试原生默认成员。
  await query(context, `CREATE TEMPORARY TABLE ${temporary} (seq INT PRIMARY KEY DEFAULT 0) ENGINE=InnoDB
    AS SELECT ${identifier(column)} AS label_value FROM ${target} WHERE FALSE`);
  const labels: string[] = [];
  let defaultMember: ReturnType<typeof member> | undefined;
  try {
    if (readDefault) {
      const { rows: inserted } = await query<ResultSetHeader>(context, `INSERT INTO ${temporary} (seq) VALUES (0)`);
      const { rows } = await query<Parameters<typeof member>[0][]>(context, read + ' WHERE seq = 0');
      if (inserted.warningStatus !== 0 || inserted.affectedRows !== 1 || rows.length !== 1) throw Error('无法核对 ENUM 默认值');
      defaultMember = member(rows[0]);
    }
    for (let start = 0; start < count; start += 256) {
      context.checkCancelled();
      const last = Math.min(start + 256, count);
      const values = Array.from({ length: last - start }, (_, index) => {
        const position = start + index + 1;
        return `(${position}, ${position})`;
      }).join(', ');
      const { rows: inserted } = await query<ResultSetHeader>(context, `INSERT INTO ${temporary} (seq, label_value) VALUES ${values}`);
      const { rows } = await query<Parameters<typeof member>[0][]>(context, read + ` WHERE seq BETWEEN ${start + 1} AND ${last} ORDER BY seq`);
      if (inserted.warningStatus !== 0 || inserted.affectedRows !== last - start || rows.length !== last - start)
        throw Error('无法完整回读 ENUM 成员');
      for (const row of rows) {
        const value = member(row);
        if (value.ordinal !== labels.length + 1) throw Error('ENUM 成员序号与来源定义不一致');
        labels.push(value.label);
      }
    }
    return { labels, defaultMember };
  } finally { await query(context, 'DROP TEMPORARY TABLE ' + temporary); }
}

/** 在 ALTER 前验证目标排序规则实际选中的成员，避免目标比较规则把标签解释为其它值。 */
export async function assertMysqlEnumDefault(context: StructureTaskContext, database: string, labels: readonly string[],
  charset: string, collation: string, value: string, noBackslashEscapes: boolean) {
  const temporary = qualified(database, 'tabrelio_enum_' + randomUUID().replaceAll('-', ''));
  const type = 'ENUM(' + labels.map(label => stringLiteral(label, noBackslashEscapes)).join(', ') + ')';
  await query(context, 'CREATE TEMPORARY TABLE ' + temporary + ' (v ' + type + ' CHARACTER SET ' +
    identifier(charset) + ' COLLATE ' + identifier(collation) + ' DEFAULT ' + stringLiteral(value, noBackslashEscapes) + ') ENGINE=InnoDB');
  try {
    const { rows: inserted } = await query<ResultSetHeader>(context, 'INSERT INTO ' + temporary + ' () VALUES ()');
    const { rows } = await query<Parameters<typeof member>[0][]>(context,
      'SELECT v + 0 AS ordinal, HEX(CONVERT(v USING utf8mb4)) AS value FROM ' + temporary);
    if (inserted.warningStatus !== 0 || inserted.affectedRows !== 1 || rows.length !== 1 ||
        member(rows[0]).label !== value || Number(rows[0].ordinal) !== labels.indexOf(value) + 1)
      throw Error('目标 ENUM 的默认值无法在目标排序规则下按原标签保存');
  } finally { await query(context, 'DROP TEMPORARY TABLE ' + temporary); }
}
