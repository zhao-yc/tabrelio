import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { readTransferRows, type TransferContext, type TransferRows, type TransferRowTable, type TransferValues } from './mysqlDataTransfer';
import { TableFilteredUpdateSpool } from './tableFilteredUpdateSpool';

const chunkBytes = 512 * 1024;
const chunkRows = 100;
const nonceBytes = 12;
const tagBytes = 16;

/** 只把加密分块写入已有的私有暂存文件。密钥和跨顺序回读摘要仅在本次任务内存中存在。 */
export class MysqlDataTransferStaging {
  readonly digestKey: Buffer;
  private readonly encryptionKey = randomBytes(32);
  private readonly files: TableFilteredUpdateSpool[] = [];
  private bytes = 0;

  constructor(digestKey?: Buffer) {
    this.digestKey = digestKey ? Buffer.from(digestKey) : randomBytes(32);
  }

  async stage(context: TransferContext, endpoint: MysqlDataTransferEndpoint, table: TransferRowTable, budget: { rows: number; bytes: number },
    sourceWhere?: string, observe?: (row: TransferValues) => void | Promise<void>): Promise<TransferRows> {
    return this.stageRows(context.checkCancelled, accept => readTransferRows(context, endpoint, table, budget, this.digestKey, {
      where: sourceWhere, accept: async (row, bytes) => { await observe?.(row); await accept(row, bytes); },
    }));
  }

  /** 各数据库源端共用已认证的暂存格式和文件预算，回读时不依赖源连接。 */
  async stageRows(check: () => void, read: (accept: (row: TransferValues, bytes: number) => Promise<void>) => Promise<TransferRows>): Promise<TransferRows> {
    const file = await TableFilteredUpdateSpool.create(check), tableIndex = this.files.length;
    this.files.push(file);
    let batch: TransferValues[] = [], batchBytes = 0, sequence = 0;
    const flush = async () => {
      if (!batch.length) return;
      const nonce = randomBytes(nonceBytes);
      const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, nonce);
      cipher.setAAD(Buffer.from(tableIndex + '/' + sequence++));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(batch), 'utf8'), cipher.final()]);
      const payload = Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
      await file.append({ values: [{ type: 'binary', base64: payload.toString('base64') }], timestampEpochs: [] }, check, additional => {
        if (this.bytes + additional > limits.spoolBytes) throw Error('加密暂存超过本次数据传输的文件上限');
        this.bytes += additional;
      });
      batch = []; batchBytes = 0;
    };
    const summary = await read(async (row, bytes) => {
      if (batch.length >= chunkRows || batchBytes + bytes > chunkBytes) await flush();
      batch.push(row); batchBytes += bytes;
    });
    await flush();
    await file.seal(check);
    return summary;
  }

  async *read(tableIndex: number, table: TransferRowTable, expected: TransferRows, check: () => void): AsyncGenerator<TransferValues[]> {
    let records = 0, sequence = 0;
    for await (const { values } of this.files[tableIndex].read(check)) {
      const cell = values[0];
      if (values.length !== 1 || typeof cell !== 'object' || !cell || cell.type !== 'binary') throw Error('数据传输暂存格式无效');
      const payload = Buffer.from(cell.base64, 'base64');
      if (payload.length <= nonceBytes + tagBytes) throw Error('数据传输暂存分块不完整');
      const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, payload.subarray(0, nonceBytes));
      decipher.setAAD(Buffer.from(tableIndex + '/' + sequence++));
      decipher.setAuthTag(payload.subarray(nonceBytes, nonceBytes + tagBytes));
      const batch: unknown = JSON.parse(Buffer.concat([decipher.update(payload.subarray(nonceBytes + tagBytes)), decipher.final()]).toString('utf8'));
      if (!Array.isArray(batch) || !batch.length || batch.length > chunkRows || batch.some(row =>
        !Array.isArray(row) || row.length !== table.columns.length || row.some(value => value !== null && typeof value !== 'string')))
        throw Error('数据传输暂存记录无效');
      records += batch.length;
      if (records > expected.records) throw Error('数据传输暂存记录数已变化');
      yield batch;
    }
    if (records !== expected.records) throw Error('数据传输暂存记录数已变化');
  }

  async dispose(): Promise<void> {
    this.encryptionKey.fill(0);
    this.digestKey.fill(0);
    const removed = await Promise.allSettled(this.files.map(file => file.dispose()));
    if (removed.some(result => result.status === 'rejected')) throw Error('加密数据暂存文件清理失败');
  }
}
