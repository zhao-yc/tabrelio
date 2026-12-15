import { z } from 'zod';
import { postgresRecordMatchConfirmation, type PostgresRecordMatchPreviewInput, type PostgresTableApplyInput,
  type PostgresTablePreview, type PostgresTableReleaseCommandInput } from '../shared/postgresTable';

type Scope = Pick<PostgresRecordMatchPreviewInput, 'tabId' | 'connectionId' | 'database' | 'table' | 'pageToken'>;
type Binding = Scope & { revision: number; expires: number; token: string; rows: number; mode: PostgresRecordMatchPreviewInput['conflict']['mode'] };

function samePage(left: Scope, right: Scope): boolean {
  return left.tabId === right.tabId && left.connectionId === right.connectionId && left.database === right.database &&
    left.table === right.table && left.pageToken === right.pageToken;
}

/** 只登记原文档预览的范围和计数。行值、SQL 及匹配键继续由引擎的预览持有。 */
export class PostgresRecordMatchPreviews {
  private documents = new WeakMap<object, Map<string, Binding>>();
  constructor(private readonly now = Date.now) {}

  remember(document: object, revision: number, input: PostgresRecordMatchPreviewInput, preview: PostgresTablePreview): void {
    const match = preview?.recordMatch, now = this.now();
    if (!match || !z.uuid().safeParse(preview.previewToken).success || match.rows !== input.rows.length || match.mode !== input.conflict.mode ||
        match.key?.id !== input.conflict.keyId || match.confirmation !== postgresRecordMatchConfirmation(input) ||
        !Number.isSafeInteger(match.expiresAt) || match.expiresAt <= now || match.expiresAt > now + 5 * 60_000)
      throw Error('PostgreSQL 匹配写入预览与原范围不一致');
    const registered = this.documents.get(document) ?? new Map<string, Binding>();
    for (const [tabId, binding] of registered) if (binding.expires <= now || binding.revision !== revision) registered.delete(tabId);
    const { connectionId, database, table, tabId, pageToken } = input;
    registered.set(tabId, { connectionId, database, table, tabId, pageToken, revision, expires: match.expiresAt,
      token: preview.previewToken, rows: match.rows, mode: match.mode });
    this.documents.set(document, registered);
  }

  /** Main 的回执登记只允许同一文档消费一次，实际写入仍由引擎独立复核。 */
  take(document: object, revision: number, input: PostgresTableApplyInput): Binding {
    const registered = this.documents.get(document), binding = registered?.get(input.tabId);
    if (!binding || binding.revision !== revision || binding.expires <= this.now() || !samePage(binding, input) ||
        binding.token !== input.previewToken || input.confirmedRows !== undefined || input.confirmedTarget !== postgresRecordMatchConfirmation(binding))
      throw Error('PostgreSQL 匹配写入的原预览已变化或失效');
    registered!.delete(input.tabId);
    return binding;
  }

  release(document: object, input: PostgresTableReleaseCommandInput): void {
    const registered = this.documents.get(document), binding = registered?.get(input.tabId);
    if (binding && samePage(binding, input) && (!input.previewToken || binding.token === input.previewToken)) registered!.delete(input.tabId);
  }

  clear(): void { this.documents = new WeakMap(); }
}
