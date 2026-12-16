import { randomUUID } from 'node:crypto';
import type { CrossEngineStructureComparison } from '../shared/crossEngineStructureCompare';
import { crossEngineStructureReportFormat, crossEngineStructureReportZh as text, type CrossEngineStructureReport,
  type CrossEngineStructureReportInput, type CrossEngineStructureReportRoute } from '../shared/crossEngineStructureReport';

export class CrossEngineStructureReports {
  private readonly snapshots = new WeakMap<object, { id: string; revision: number; report: CrossEngineStructureReport }>();

  /** 每份主文档只冻结最近一次比较。保留所有表的差异和补建提示，排除执行能力与原生 SQL。 */
  capture(document: object, revision: number, route: CrossEngineStructureReportRoute, result: CrossEngineStructureComparison): string {
    const id = randomUUID();
    const report: CrossEngineStructureReport = {
      format: crossEngineStructureReportFormat, version: 1, comparedAt: new Date().toISOString(),
      source: route.source, target: route.target,
      tables: result.tables.map(({ source, target, sourceComment, targetComment, columns, keys, foreignKeys, checks, creation }) => ({
        source, target, sourceComment, targetComment, creation,
        columns: columns.filter(column => column.changes.length > 0),
        keys: keys.filter(key => key.status !== 'same'),
        foreignKeys: (foreignKeys ?? []).filter(key => key.status !== 'same'),
        checks: (checks ?? []).filter(check => check.status !== 'same'),
      })),
    };
    this.snapshots.set(document, { id, revision, report });
    return id;
  }

  /** 文件对话框等待期间重新检查快照，避免在另一份比较生成后写出过期报告。 */
  current(document: object, revision: number, id: string): CrossEngineStructureReport {
    const snapshot = this.snapshots.get(document);
    if (!snapshot || snapshot.id !== id || snapshot.revision !== revision) throw Error(text.expired);
    return snapshot.report;
  }

  encode(document: object, revision: number, { snapshotId, tableIndex }: CrossEngineStructureReportInput) {
    const report = this.current(document, revision, snapshotId);
    const table = tableIndex === undefined ? undefined : report.tables[tableIndex];
    if (tableIndex !== undefined && !table) throw Error(text.tableMissing);
    const tables = table ? [table] : report.tables;
    return { json: JSON.stringify({ ...report, tables }) + '\n', tableCount: tables.length };
  }
}
