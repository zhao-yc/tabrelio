import { writesExistingSqliteTables, type SqliteTableCreatePreviewInput } from '../shared/sqliteTableCreate';
import type { SqliteStructureSyncApplyInput, SqliteStructureSyncCommand } from '../shared/sqliteStructureSync';
import { sqliteStructureSyncObjectLimit } from '../shared/sqliteStructureSync';
import { structureSyncReceiptSchema, type StructureSyncReceipt } from '../shared/structureSyncReceipt';
import { sqliteStructurePreviewKinds } from './sqliteStructureScripts';

type Kind = typeof sqliteStructurePreviewKinds[keyof typeof sqliteStructurePreviewKinds];
const writers = { indexes: 'sqlite.indexes.apply', columns: 'sqlite.columns.apply', rebuild: 'sqlite.tableRebuild.apply',
  objects: 'sqlite.objects.apply', create: 'sqlite.tableCreate.apply' } as const satisfies Record<Kind, SqliteStructureSyncCommand>;
type TargetObject = { table: string; kind?: 'view' | 'trigger'; create?: true };
export interface SqliteStructurePublishedPreview {
  previewId: string;
  target: { connectionId: string; table?: string; name?: string; kind?: 'view' | 'trigger' };
  tables?: string[];
  createdTables?: string[];
  createdViews?: string[];
  views?: string[];
  triggers?: { name: string; action: string }[];
  action?: string;
  viewReplacements?: { name: string }[];
}
type Plan = { writer: SqliteStructureSyncCommand; connectionId: string; objects: TargetObject[] };
const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

/** 仅从通过原主进程发布门的预览记录对象名。完整 SQL 始终留在原预览管理器。 */
export class SqliteStructureSyncPlans {
  private readonly documents = new WeakMap<object, Map<string, Plan>>();

  remember(document: object, kind: Kind, plan: SqliteStructurePublishedPreview, createInput?: SqliteTableCreatePreviewInput) {
    const { target, tables, views, triggers } = plan;
    const objects: TargetObject[] = [];
    if (kind === 'objects') {
      if (target.kind === 'trigger') {
        for (const trigger of triggers ?? (target.name ? [{ name: target.name, action: plan.action }] : []))
          objects.push({ table: trigger.name, kind: 'trigger', ...(trigger.action === 'create' && { create: true }) });
      } else {
        const replacements = new Set(plan.viewReplacements?.map(view => view.name));
        for (const name of views ?? (target.name ? [target.name] : []))
          objects.push({ table: name, kind: 'view', ...(plan.action === 'create' && !replacements.has(name) && { create: true }) });
      }
    } else {
      const first = target.table && (kind !== 'create' || !views?.length) ? [target.table] : [];
      const copy = createInput && 'copy' in createInput ? createInput.copy : undefined;
      const writingTables = new Set(copy && 'tables' in copy
        ? copy.tables.filter(table => writesExistingSqliteTables(table.mode ?? copy.mode)).map(table => table.name) : []);
      for (const table of tables ?? first)
        objects.push({ table, ...(kind === 'create' && !writingTables.has(table) && { create: true }) });
      for (const table of plan.createdTables ?? []) objects.push({ table, create: true });
      for (const table of (kind === 'create' ? views : plan.createdViews) ?? []) objects.push({ table, kind: 'view', create: true });
      for (const trigger of triggers ?? []) objects.push({ table: trigger.name, kind: 'trigger', ...(trigger.action === 'create' && { create: true }) });
    }
    if (!objects.length || objects.length > sqliteStructureSyncObjectLimit) return;
    const entries = this.documents.get(document) ?? new Map<string, Plan>();
    const limit = 320; // 五类原生预览最多各保留 64 个。
    if (entries.size >= limit) entries.delete(entries.keys().next().value!);
    entries.set(plan.previewId, { writer: writers[kind], connectionId: target.connectionId, objects });
    this.documents.set(document, entries);
  }

  /** 源配对只用于显示。原生入口仍负责领取预览并校验有效期和连接身份。 */
  receipt(document: object, request: SqliteStructureSyncApplyInput, displayName: (id: string) => string | undefined): StructureSyncReceipt | undefined {
    const entries = this.documents.get(document);
    const plan = entries?.get(request.input.previewId);
    if (!plan || plan.writer !== request.command) return;
    entries!.delete(request.input.previewId);
    const targetConnection = displayName(plan.connectionId);
    if (!targetConnection) return;
    const sourceConnection = request.sourceConnectionId && displayName(request.sourceConnectionId);
    const tables = plan.objects.map(object => {
      const pair = request.pairs?.find(item => item.kind === (object.kind ?? 'table') && fold(item.target) === fold(object.table));
      return { ...object, selected: 1, verified: 0, warnings: null, stage: 'pending',
        ...(sourceConnection && { source: { connection: sourceConnection, database: 'main', ...(pair && { table: pair.source }) } }),
      };
    });
    const first = tables.length === 1 ? tables[0] : undefined;
    const parsed = structureSyncReceiptSchema.safeParse({
      mode: first ? 'single' : 'batch', planned: tables.length, sqliteWriter: plan.writer, outcome: 'pending', tables,
      target: { connection: targetConnection, database: 'main', dialect: 'sqlite', ...(first && { table: first.table }) },
    });
    return parsed.success ? parsed.data : undefined;
  }
}
