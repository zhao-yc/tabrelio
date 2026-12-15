import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import { sameConnectionFamily } from '../shared/connectionDialect';
import { profileFileApplySchema, profileFileReleaseSchema, type ProfileFileEnd, type ProfileFileImport, type ProfileFilePreview,
  type ProfileFileSelection } from '../shared/profileFile';
import type { LocalStore } from './storage';

interface ProfileDocument { profile: { name: string }; }
interface ProfileFileFormat<Scope, Document extends ProfileDocument> {
  maxBytes: number;
  mismatch: string;
  exportRequest(raw: unknown): { scope: Scope; selected: ProfileFileSelection };
  read(scope: Scope, selected: ProfileFileSelection): Document;
  parse(raw: unknown): Document;
  matches(scope: Scope, document: Document): boolean;
  ends(document: Document): [ProfileFileEnd, ProfileFileEnd];
  save(document: Document, name: string, ids: readonly [string, string]): ProfileFileSelection[];
}
export interface ProfileFileOwner { document: object; assertCurrent(): void; }
interface PendingImport<Document> { token: string; data: Document; revision: number; expires: number; }
type ConnectionStore = Pick<LocalStore, 'connections' | 'connectionRevision'>;
const choosing = new WeakSet<object>();
const stale = '方案文件预览已失效，请重新选择文件';
const invalid = '请选择有效的 Tabrelio 方案 JSON 文件，文件大小不能超过 2 MiB';

/** 限量读取同一打开的文件，拒绝读取期间发生修改的方案。 */
async function readProfileFile(path: string, limit: number): Promise<string> {
  const file = await open(path, 'r');
  try {
    const before = await file.stat();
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
    try { return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, total)); }
    catch { throw Error(invalid); }
  } finally { await file.close(); }
}

/** 文件读取后的连接绑定和落库使用原文档持有的不可变配置。 */
export class ProfileFiles<Scope, Document extends ProfileDocument> {
  private readonly previews = new WeakMap<object, PendingImport<Document>>();
  constructor(private readonly store: ConnectionStore, private readonly format: ProfileFileFormat<Scope, Document>, private readonly now = Date.now) {}

  private async fileOperation<T>(owner: ProfileFileOwner, action: (check: () => void, revision: number) => Promise<T>) {
    if (choosing.has(owner.document)) throw Error('正在读取或保存方案文件');
    const revision = this.store.connectionRevision();
    const check = () => {
      owner.assertCurrent();
      if (revision !== this.store.connectionRevision()) throw Error(stale);
    };
    check(); choosing.add(owner.document);
    try { return await action(check, revision); }
    finally { choosing.delete(owner.document); }
  }

  export(owner: ProfileFileOwner, raw: unknown, choose: () => Promise<string | undefined>,
    write: (path: string, bytes: Buffer, check: () => void) => Promise<void>) {
    const { scope, selected } = this.format.exportRequest(raw);
    return this.fileOperation(owner, async check => {
      this.format.read(scope, selected);
      const path = await choose(); check();
      if (!path) return null;
      const document = this.format.read(scope, selected);
      const bytes = Buffer.from(JSON.stringify(document) + '\n', 'utf8');
      if (bytes.length > this.format.maxBytes) throw Error(invalid);
      await write(path, bytes, check);
      return { name: selected.name };
    });
  }

  inspect(owner: ProfileFileOwner, scope: Scope, choose: () => Promise<string | undefined>): Promise<ProfileFilePreview | null> {
    return this.fileOperation(owner, async (check, revision) => {
      const path = await choose(); check();
      if (!path) return null;
      const text = await readProfileFile(path, this.format.maxBytes); check();
      let data: Document;
      try { data = this.format.parse(JSON.parse(text)); }
      catch { throw Error(invalid); }
      if (!this.format.matches(scope, data)) throw Error(this.format.mismatch);
      const token = randomUUID(), [source, target] = this.format.ends(data);
      this.previews.set(owner.document, { token, data, revision, expires: this.now() + 10 * 60_000 });
      return { token, name: data.profile.name, source, target };
    });
  }

  apply(owner: ProfileFileOwner, raw: unknown): ProfileFileImport {
    owner.assertCurrent();
    const { token, name, sourceId, targetId } = profileFileApplySchema.parse(raw);
    const pending = this.previews.get(owner.document);
    if (choosing.has(owner.document) || pending?.token !== token || pending.expires <= this.now() ||
        pending.revision !== this.store.connectionRevision()) throw Error(stale);
    const { data } = pending, connections = this.store.connections();
    const ids = [sourceId, targetId] as const;
    this.format.ends(data).forEach((end, index) => {
      const connection = connections.find(item => item.id === ids[index]);
      if (!connection || !sameConnectionFamily(connection.dialect, end.dialect)) throw Error('请为两端选择数据库类型匹配的已保存连接');
    });
    // 由各方案的原新增事务验证配置。重名、路由无效或磁盘故障时可修正后再提交。
    const profiles = this.format.save(data, name, ids);
    this.previews.delete(owner.document);
    return { name, profiles };
  }

  release(owner: ProfileFileOwner, raw: unknown): void {
    owner.assertCurrent();
    const { token } = profileFileReleaseSchema.parse(raw);
    if (this.previews.get(owner.document)?.token === token) this.previews.delete(owner.document);
  }
}
