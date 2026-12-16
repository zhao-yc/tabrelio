import { postgresTableTransferLimits } from '../shared/postgresTableTransfer';

interface StructureScriptPreview {
  token: string;
  revision: number;
  sourceConnectionId: string;
  targetConnectionId: string;
  database: string;
  statements: readonly string[];
  expires: number;
}
/** 缓存引擎已返回的 SQL，同一文档的新操作使旧预览和迟到的响应一起失效。 */
export class PostgresStructureScripts {
  private readonly documents = new WeakMap<object, { preview?: StructureScriptPreview }>();

  begin(document: object, revision: number, sourceConnectionId: string, target: { connectionId: string; database: string }) {
    const slot: { preview?: StructureScriptPreview } = {};
    this.documents.set(document, slot);
    return (token: string, statements: readonly string[]) => {
      if (this.documents.get(document) !== slot) return;
      slot.preview = { token, revision, sourceConnectionId, targetConnectionId: target.connectionId,
        database: target.database, statements: [...statements], expires: Date.now() + postgresTableTransferLimits.lifetimeMs };
    };
  }

  read(document: object, token: string, revision: number): StructureScriptPreview {
    const preview = this.documents.get(document)?.preview;
    if (!preview || preview.token !== token || preview.revision !== revision || preview.expires <= Date.now())
      throw Error('结构同步预览已过期或变更，请重新预览');
    return preview;
  }
}
