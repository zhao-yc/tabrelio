import { parseTransferJsonTree } from '../shared/jsonLexicalTree';
import type { TransferRowTable, TransferValues } from './mysqlDataTransfer';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';

/** 跨连接试转按有界批次执行。只把目标已经核验的记录交给摘要和写入暂存。 */
export function bufferJsonTransferRows(normalize: ((rows: TransferValues[]) => Promise<void>) | undefined,
  accept: (row: TransferValues) => Promise<void>) {
  const batch: TransferValues[] = [];
  let bytes = 0;
  const flush = async () => {
    if (!normalize || !batch.length) return;
    await normalize(batch);
    for (const row of batch) await accept(row);
    batch.length = 0;
    bytes = 0;
  };
  return { flush, async push(row: TransferValues) {
    if (!normalize) return accept(row);
    const size = row.reduce((length, value) => length + (value?.length ?? 0) + 8, 0);
    if (batch.length >= 64 || bytes + size > 512 * 1024) await flush();
    batch.push(row);
    bytes += size;
  } };
}

/** 保留数值的十进制有效位，只统一指数、补零等写法。 */
function numberProof(raw: string, pgJsonb: boolean) {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) throw Error('JSON 数字格式无法核对');
  const [, sign, integral, fraction = '', exponent = '0'] = match;
  const digits = (integral + fraction).replace(/^0+/, '');
  if (!digits) {
    if (pgJsonb && sign) throw Error('PostgreSQL jsonb 无法保留 JSON 负零');
    return sign + '0';
  }
  const significant = digits.replace(/0+$/, ''), compactExponent = exponent.replace(/^([+-]?)0+(?=\d)/, '$1');
  if (compactExponent.length > 9) throw Error('JSON 数字指数超出目标可核对范围');
  const power = Number(compactExponent) - fraction.length + digits.length - significant.length;
  return sign + significant + 'e' + power;
}

/** 文本型 JSON 只检查语法，保留原有空白、重复成员和数字写法。 */
export function readCrossEngineJsonText(source: string) {
  const tree = parseTransferJsonTree(source);
  if (tree.status !== 'ready') throw Error(tree.reason);
  return tree;
}

/** 比较对象内容、数组顺序和精确数值。二进制 JSON 的成员覆盖在写入前拒绝。 */
export function crossEngineJsonProof(source: string, pgJsonb = false): string {
  const tree = readCrossEngineJsonText(source);
  const string = (value: string) => {
    // Unicode 模式下只会匹配孤立代理项，合法的补充平面字符作为一个码点读取。
    if (/[\ud800-\udfff]/u.test(value) || pgJsonb && value.includes('\0')) throw Error('JSON 含目标无法保存的 Unicode 字符');
    return JSON.stringify(value);
  };
  const visit = (index: number): string => {
    const node = tree.nodes[index];
    if (node.kind === 'object') {
      const members = [...node.members].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
      return '{' + members.map((member, slot) => {
        if (slot && members[slot - 1].key === member.key) throw Error('JSON 含重复的对象成员名');
        return string(member.key) + ':' + visit(member.valueNode);
      }).join(',') + '}';
    }
    if (node.kind === 'array') return '[' + node.elements.map(visit).join(',') + ']';
    const raw = source.slice(node.start, node.end);
    if (node.kind === 'number') return numberProof(raw, pgJsonb);
    return node.kind === 'string' ? string(JSON.parse(raw)) : raw;
  };
  return visit(tree.root);
}

/** 在目标连接上只读试转。MySQL 使用其原生序列化结果，MariaDB 核对 JSON_VALID 后保留原文。 */
export function mysqlJsonTransferNormalizer(context: StructureTaskContext, table: Pick<TransferRowTable, 'dialect'> & {
  columns: readonly Pick<TransferRowTable['columns'][number], 'name' | 'typeName'>[];
}) {
  const indexes = table.columns.flatMap((column, index) => column.typeName === 'JSON' ? [index] : []);
  if (!indexes.length) return;
  const native = table.dialect === 'mysql';
  const convert = native ? 'HEX(CAST(CAST(CONVERT(? USING utf8mb4) AS JSON) AS CHAR CHARACTER SET utf8mb4))' :
    'JSON_VALID(CONVERT(? USING utf8mb4))';
  return async (rows: TransferValues[]) => {
    const documents = rows.flatMap((row, index) => indexes.flatMap(column => {
      const raw = row[column];
      if (raw === null) return [];
      return [{ index, column, source: Buffer.from(raw, 'hex') }];
    }));
    for (let start = 0; start < documents.length; start += 64) {
      const part = documents.slice(start, start + 64);
      const proofs = native ? part.map(document => {
        try { return crossEngineJsonProof(document.source.toString('utf8')); }
        catch (error) {
          throw Error('目标字段「' + table.columns[document.column].name + '」的' + (error as Error).message);
        }
      }) : [];
      const result = await structureTaskQuery<Record<string, string | Buffer | number>[]>(context, 'SELECT ' + part.map((_, slot) =>
        `${convert} AS c${slot}`).join(', '),
        undefined, part.map(document => document.source)).catch(() => {
          context.checkCancelled();
          throw Error('目标 MySQL／MariaDB 无法转换本批 JSON 文档');
        });
      const warnings = await structureTaskQuery<unknown[]>(context, 'SHOW WARNINGS LIMIT 1');
      if (warnings.rows.length || result.rows.length !== 1) throw Error('无法无损核对目标 JSON 的写入格式');
      for (const [slot, document] of part.entries()) {
        const value = result.rows[0]['c' + slot];
        const name = table.columns[document.column].name;
        if (!native) {
          if (value !== 1 && value !== '1') throw Error('目标字段「' + name + '」要求有效的 JSON 文档');
          continue;
        }
        const raw = Buffer.isBuffer(value) ? value.toString('ascii') : value;
        if (typeof raw !== 'string' || !/^(?:[0-9A-F]{2})+$/i.test(raw) ||
            crossEngineJsonProof(Buffer.from(raw, 'hex').toString('utf8')) !== proofs[slot])
          throw Error('目标字段「' + name + '」的 JSON 内容经 MySQL 转换后会丢失精度或改变');
        rows[document.index][document.column] = raw.toUpperCase();
      }
    }
  };
}
