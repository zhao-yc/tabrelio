import { createCrossEngineSyncReceipt, type DataSyncReceipt } from '../shared/dataSyncReceipt';
import { crossEngineSyncPreviewExpired } from '../shared/dataSyncSqlReview';
import type { CrossEngineSyncPreviewInput, CrossEngineTransferApplyInput, PostgresMysqlTransferPreview } from '../shared/postgresMysqlTransfer';

interface SyncGrant {
  source: CrossEngineSyncPreviewInput['source'];
  target: CrossEngineSyncPreviewInput['target'];
  reverse: boolean;
  revision: number;
  expires: number;
  confirmation?: string;
  receipt: DataSyncReceipt;
}

/** 仅保留可信预览的目标及计数。能力跟随原文档和连接修订，一次认领后立即消费。 */
export class CrossEngineSyncPreviews {
  private readonly documents = new WeakMap<object, Map<string, SyncGrant>>();

  constructor(private readonly now = Date.now) {}

  capture(document: object, request: CrossEngineSyncPreviewInput, revision: number, preview: PostgresMysqlTransferPreview,
    source: NonNullable<DataSyncReceipt['source']>, target: DataSyncReceipt['target'] & { dialect: NonNullable<DataSyncReceipt['source']>['dialect'] }) {
    const expires = Date.parse(preview.expiresAt), now = this.now();
    if (!Number.isFinite(expires) || expires <= now) throw Error('跨库同步预览已到期，请重新预览');
    const grants = this.documents.get(document) ?? new Map<string, SyncGrant>();
    for (const [id, grant] of grants) if (grant.expires <= now) grants.delete(id);
    if (grants.has(preview.previewId)) throw Error('跨库同步预览编号已使用，请重新预览');
    grants.set(preview.previewId, { source: { ...request.source }, target: { ...request.target }, reverse: 'direction' in request,
      revision, expires, confirmation: preview.confirmation, receipt: createCrossEngineSyncReceipt(source, target, request.selection.rows, preview) });
    this.documents.set(document, grants);
  }

  claim(document: object, request: CrossEngineTransferApplyInput, revision: number) {
    const grant = this.documents.get(document)?.get(request.previewId);
    if (!grant) return undefined;
    if (grant.expires <= this.now() || grant.revision !== revision || grant.reverse !== ('direction' in request) ||
        grant.source.connectionId !== request.source.connectionId || grant.source.database !== request.source.database ||
        grant.target.connectionId !== request.target.connectionId || grant.target.database !== request.target.database)
      throw Error('跨库同步预览或绑定的连接已变化，请重新预览');
    if (grant.confirmation && grant.confirmation !== request.confirmation) throw Error('请输入预览中的目标数据库名称以确认所选删除');
    this.release(document, request.previewId);
    return grant.receipt;
  }

  read(document: object, previewId: string, revision: number): Readonly<SyncGrant> {
    const grant = this.documents.get(document)?.get(previewId);
    if (!grant || grant.expires <= this.now() || grant.revision !== revision) throw Error(crossEngineSyncPreviewExpired);
    return grant;
  }

  release(document: object, previewId: string): void {
    this.documents.get(document)?.delete(previewId);
  }
}
