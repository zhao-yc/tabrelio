import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import { sameConnectionFamily } from '../shared/connectionDialect';
import { dataTransferProfileLimits } from '../shared/dataTransferProfiles';
import { bindTransferProfileFile, transferProfileConnectionIds, transferProfileFileApplySchema, transferProfileFileEnds,
  transferProfileFileExportSchema, transferProfileFileIdentity, transferProfileFileReleaseSchema, transferProfileFileSchema,
  transferProfileFileSlots, type TransferProfileFile, type TransferProfileFileImport, type TransferProfileFilePreview,
  type TransferProfileKind } from '../shared/dataTransferProfileFile';
import type { LocalStore } from './storage';

const stores = {
  mysql: ['readMysqlDataTransferProfile', 'mutateMysqlDataTransferProfiles'],
  postgres: ['readPostgresDataTransferProfile', 'mutatePostgresDataTransferProfiles'],
  postgres_batch: ['readPostgresBatchDataTransferProfile', 'mutatePostgresBatchDataTransferProfiles'],
  cross_engine: ['readCrossEngineTransferProfile', 'mutateCrossEngineTransferProfiles'],
  sqlite: ['readSqliteDataTransferProfile', 'mutateSqliteDataTransferProfiles'],
} as const;
type ProfileFileStore = Pick<LocalStore, typeof stores[TransferProfileKind][number] | 'connections' | 'connectionRevision'>;
export interface TransferProfileFileOwner { document: object; assertCurrent(): void; }
interface PendingImport { token: string; data: TransferProfileFile; revision: number; expires: number; }
const stale = '方案文件预览已失效，请重新选择文件';
const invalid = '请选择有效的 Tabrelio 传输方案 JSON 文件，文件大小不能超过 2 MiB';

/** 限量读取同一打开的文件，拒绝读取期间发生修改的方案。 */
async function readProfileFile(path: string): Promise<TransferProfileFile> {
  const file = await open(path, 'r');
  try {
    const before = await file.stat(), limit = dataTransferProfileLimits.bytes;
    if (!before.isFile() || before.size < 1 || before.size > limit) throw Error(invalid);
    const chunks: Buffer[] = [];
    let total = 0;
    while (total <= limit) {
      const buffer = Buffer.allocUnsafe(Math.min(65536, limit + 1 - total));
      const { bytesRead } = await file.read(buffer, 0, buffer.length, total);
      if (!bytesRead) break;
      total += bytesRead;
      if (total > limit) throw Error(invalid);
      chunks.push(buffer.subarray(0, bytesRead));
    }
    const after = await file.stat();
    if (total !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) throw Error(stale);
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, total));
      return transferProfileFileSchema.parse(JSON.parse(text));
    } catch { throw Error(invalid); }
  } finally { await file.close(); }
}

/** 只交换已保存配置。文件读取后的绑定和落库使用持有原快照的文档。 */
export class DataTransferProfileFiles {
  private readonly previews = new WeakMap<object, PendingImport>();
  private readonly choosing = new WeakSet<object>();
  constructor(private readonly store: ProfileFileStore, private readonly now = Date.now) {}

  private async fileOperation<T>(owner: TransferProfileFileOwner, action: (check: () => void, revision: number) => Promise<T>) {
    if (this.choosing.has(owner.document)) throw Error('正在读取或保存传输方案文件');
    const revision = this.store.connectionRevision();
    const check = () => {
      owner.assertCurrent();
      if (revision !== this.store.connectionRevision()) throw Error(stale);
    };
    check(); this.choosing.add(owner.document);
    try { return await action(check, revision); }
    finally { this.choosing.delete(owner.document); }
  }

  export(owner: TransferProfileFileOwner, raw: unknown, choose: () => Promise<string | undefined>,
    write: (path: string, bytes: Buffer, check: () => void) => Promise<void>) {
    const { kind, selected } = transferProfileFileExportSchema.parse(raw);
    return this.fileOperation(owner, async check => {
      const read = stores[kind][0];
      this.store[read]({ selected });
      const path = await choose(); check();
      if (!path) return null;
      const configuration = this.store[read]({ selected }), connections = this.store.connections();
      const connectionNames = transferProfileConnectionIds(configuration).map(id => connections.find(connection => connection.id === id)?.name);
      const file = transferProfileFileSchema.parse({ ...transferProfileFileIdentity, kind, connectionNames,
        profile: { name: selected.name, configuration: bindTransferProfileFile(configuration, transferProfileFileSlots) } });
      const bytes = Buffer.from(JSON.stringify(file) + '\n', 'utf8');
      if (bytes.length > dataTransferProfileLimits.bytes) throw Error(invalid);
      await write(path, bytes, check);
      return { name: selected.name };
    });
  }

  inspect(owner: TransferProfileFileOwner, kind: TransferProfileKind, choose: () => Promise<string | undefined>): Promise<TransferProfileFilePreview | null> {
    return this.fileOperation(owner, async (check, revision) => {
      const path = await choose(); check();
      if (!path) return null;
      const data = await readProfileFile(path); check();
      if (kind !== data.kind) throw Error('方案文件与当前传输入口不匹配，请在对应的传输窗口导入');
      const token = randomUUID(), [source, target] = transferProfileFileEnds(data);
      this.previews.set(owner.document, { token, data, revision, expires: this.now() + 10 * 60_000 });
      return { token, name: data.profile.name, source, target };
    });
  }

  apply(owner: TransferProfileFileOwner, raw: unknown): TransferProfileFileImport {
    owner.assertCurrent();
    const { token, name, sourceId, targetId } = transferProfileFileApplySchema.parse(raw);
    const pending = this.previews.get(owner.document);
    if (this.choosing.has(owner.document) || pending?.token !== token || pending.expires <= this.now() ||
        pending.revision !== this.store.connectionRevision()) throw Error(stale);
    const { data } = pending, connections = this.store.connections();
    const ids = [sourceId, targetId] as const;
    transferProfileFileEnds(data).forEach((end, index) => {
      const connection = connections.find(item => item.id === ids[index]);
      if (!connection || !sameConnectionFamily(connection.dialect, end.dialect)) throw Error('请为两端选择数据库类型匹配的已保存连接');
    });
    // 复用方案的新增事务。重名或绑定无效时可修正输入，已保存的原方案不会被覆盖。
    const profiles = this.store[stores[data.kind][1]]({ kind: 'add', profile: { name,
      configuration: bindTransferProfileFile(data.profile.configuration, ids) } });
    this.previews.delete(owner.document);
    return { name, profiles };
  }

  release(owner: TransferProfileFileOwner, raw: unknown): void {
    owner.assertCurrent();
    const { token } = transferProfileFileReleaseSchema.parse(raw);
    if (this.previews.get(owner.document)?.token === token) this.previews.delete(owner.document);
  }
}
