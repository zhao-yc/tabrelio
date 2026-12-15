import { describe, expect, it, vi } from 'vitest';
import { SchemaCompareTasks } from '../../src/engine/schemaCompareTasks';
import * as schemaApply from '../../src/engine/schemaCompareApply';
import * as schemaCompare from '../../src/engine/schemaCompare';
import * as structure from '../../src/engine/structureDefinition';
import type { TaskEvent } from '../../src/shared/contracts';
import { comparisonSnapshot as snapshot } from './schema-compare-fixtures';

const source = snapshot('`id` int, `a` int', 'source'), target = snapshot('`id` int', 'target');
const input = { taskId: 'compare', source: source.target, target: target.target };
function harness() {
  let now = Date.now(); const events: TaskEvent[] = [];
  const host = { read: vi.fn(async (value: typeof source.target, _taskId: string, _names?: readonly string[]) => value.table === 'source' ? source : target), cancel: vi.fn(async (_id: string) => undefined) };
  const tasks = new SchemaCompareTasks(host, event => events.push(event), () => now);
  return { tasks, host, events, advance: (ms: number) => { now += ms; } };
}
describe('跨连接比较任务与快照生命周期', () => {
  it('串行读取、公共进度与内部任务分离，预览只用可信快照', async () => {
    const h = harness(); const report = await h.tasks.compare(input, 7);
    expect(h.host.read.mock.calls.map(([value]) => value.table)).toEqual(['source', 'target']);
    expect(h.host.read.mock.calls[0][1]).not.toBe(input.taskId);
    expect(h.events.map(event => event.status)).toEqual(['running', 'running', 'completed']);
    expect(h.events.every(event => event.taskId === input.taskId)).toBe(true);
    expect(h.tasks.preview({ snapshotId: report.snapshotId, selections: [{ category: 'columns', name: 'a' }] }, 7).statements).toHaveLength(1);
  });
  it('仅从源端可信定义提取外键候选，交给目标短会话核验', async () => {
    const h = harness();
    const withKey = snapshot('`id` int, CONSTRAINT `fk_source` FOREIGN KEY (`id`) REFERENCES `parent` (`id`)', 'source');
    h.host.read.mockResolvedValueOnce(withKey);
    await h.tasks.compare(input, 7);
    expect(h.host.read.mock.calls.map(([, , names]) => names)).toEqual([undefined, ['fk_source']]);
  });
  it('重读摘要忽略表级自增计数，仍绑定真实定义、目录身份和连接修订', async () => {
    const h = harness();
    const byTarget = async (next: typeof target, revision = 7) => {
      h.host.read.mockResolvedValueOnce(source).mockResolvedValueOnce(next);
      return h.tasks.compare(input, revision);
    };
    const before = await byTarget(target);
    h.advance(10);
    const incremented = await byTarget({ ...target, source: `${target.source} AUTO_INCREMENT=17` });
    expect(incremented.snapshotId).not.toBe(before.snapshotId);
    expect(incremented.comparisonStamp).toBe(before.comparisonStamp);
    const comment = await byTarget({ ...target, source: `${target.source} COMMENT='AUTO_INCREMENT=17'` });
    expect(comment.comparisonStamp).not.toBe(before.comparisonStamp);
    expect((await byTarget({ ...target, identity: '另一服务器身份' })).comparisonStamp).not.toBe(before.comparisonStamp);
    expect((await byTarget(target, 8)).comparisonStamp).not.toBe(before.comparisonStamp);
  });
  it('取消等待实际释放，晚到成功不缓存，也不启动目标读取', async () => {
    const h = harness(); let done!: () => void, release!: () => void;
    h.host.read.mockImplementationOnce(async () => { await new Promise<void>(resolve => { done = resolve; }); return source; });
    h.host.cancel.mockImplementationOnce(async () => { await new Promise<void>(resolve => { release = resolve; }); done(); });
    const work = h.tasks.compare(input, 1); const rejected = expect(work).rejects.toThrow('已取消');
    const cancel = h.tasks.cancel(input.taskId); let ended = false; void cancel.then(() => { ended = true; });
    await Promise.resolve(); expect(ended).toBe(false); expect(h.tasks.has(input.taskId)).toBe(true);
    release(); await cancel; await rejected;
    expect(h.host.read).toHaveBeenCalledTimes(1); expect(h.events.at(-1)?.status).toBe('cancelled'); expect(h.tasks.has(input.taskId)).toBe(false);
  });
  it('取消控制失败保持失败状态，不能谎报服务器已取消', async () => {
    const h = harness(); let fail!: (error: Error) => void;
    h.host.read.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    h.host.cancel.mockImplementationOnce(async () => { fail(new Error('读取中断')); throw new Error('取消控制失败'); });
    const work = h.tasks.compare(input, 1); const failed = expect(work).rejects.toThrow();
    await expect(h.tasks.cancel(input.taskId)).rejects.toThrow('取消控制失败'); await failed;
    expect(h.events.at(-1)?.status).toBe('failed');
  });
  it('读取失败不返回部分比较；快照过期、配置修订或断连必须重新比较', async () => {
    const h = harness(); h.host.read.mockRejectedValueOnce(new Error('权限不足'));
    await expect(h.tasks.compare(input, 1)).rejects.toThrow('权限不足'); expect(h.host.read).toHaveBeenCalledTimes(1);
    const report = await h.tasks.compare(input, 1), request = { snapshotId: report.snapshotId, selections: [{ category: 'columns' as const, name: 'a' }] };
    expect(() => h.tasks.preview(request, 2)).toThrow('配置已变化');
    h.advance(120001); expect(() => h.tasks.preview(request, 1)).toThrow('已过期');
    const newer = await h.tasks.compare(input, 1); await h.tasks.close(target.target.connectionId);
    expect(() => h.tasks.preview({ ...request, snapshotId: newer.snapshotId }, 1)).toThrow('已过期');
  });
  it('快照数量和同时活动任务都有上限，释放后可继续比较', async () => {
    const h = harness(); const reports = [];
    for (let i = 0; i < 8; i++) reports.push(await h.tasks.compare({ ...input, taskId: String(i) }, 1));
    await expect(h.tasks.compare(input, 1)).rejects.toThrow('快照已达上限'); h.tasks.release(reports[0].snapshotId);
    await h.tasks.compare(input, 1);
    await h.tasks.close(); const gates: (() => void)[] = [];
    h.host.read.mockImplementation(async value => { await new Promise<void>(resolve => gates.push(resolve)); return value.table === 'source' ? source : target; });
    const first = h.tasks.compare({ ...input, taskId: '1' }, 1), second = h.tasks.compare({ ...input, taskId: '2' }, 1);
    await expect(h.tasks.compare({ ...input, taskId: '3' }, 1)).rejects.toThrow('繁忙');
    gates.splice(0).forEach(resolve => resolve()); await vi.waitFor(() => expect(gates).toHaveLength(2)); gates.splice(0).forEach(resolve => resolve()); await Promise.all([first, second]);
  });
});

it('后执行的父列改名回读不符时，批次保留父表成功回执并将先执行的子表标为需核对', async () => {
  const makeTable = (table: string, parent: string, destination: boolean) => {
    const field = destination ? 'old_code' : 'new_code';
    const definition = `\`${field}\` int NOT NULL, UNIQUE KEY \`uq\` (\`${field}\`), ` +
      `CONSTRAINT \`fk_${table}\` FOREIGN KEY (\`${field}\`) REFERENCES \`${parent}\` (\`${field}\`) ON DELETE RESTRICT ON UPDATE RESTRICT`;
    const side = destination ? 'target' : 'source', result = snapshot(definition, table, side);
    return { ...result, target: { ...result.target, connectionId: side }, originalMode: 'STRICT_TRANS_TABLES', normalizedMode: 'STRICT_TRANS_TABLES',
      namespace: { identifierCase: 0 as const, serverIdentity: side } };
  };
  const sides = [['a', 'b'], ['b', 'a']].map(([table, parent]) => ({
    source: makeTable(table, parent, false), target: makeTable(table, parent, true),
  }));
  const read = async (value: typeof source.target) => sides.find(item => item.source.target.table === value.table)![value.database === 'target' ? 'target' : 'source'];
  const write = async <T,>(_target: unknown, _taskId: string, action: (context: structure.StructureTaskContext) => Promise<T>) =>
    action({} as structure.StructureTaskContext);
  const childAfterOwnRename = { ...sides[0].target, source: sides[0].target.source
    .replaceAll('`old_code`', '`new_code`').replace('REFERENCES `b` (`new_code`)', 'REFERENCES `b` (`old_code`)') };
  const events: TaskEvent[] = [];
  const afterParent = vi.spyOn(schemaCompare, 'readSchemaComparisonTarget').mockResolvedValue(childAfterOwnRename);
  const precheck = vi.spyOn(schemaApply, 'checkSchemaSynchronizationTarget').mockResolvedValue(undefined);
  const query = vi.spyOn(structure, 'structureTaskQuery').mockResolvedValue({ rows: [], fields: [] });
  const apply = vi.spyOn(schemaApply, 'applySchemaSynchronization').mockImplementation(async (_context, _source, target, _preview, _sql,
    submitting, _check, onVerified) => {
    submitting();
    if (target.target.table === 'a') onVerified?.(childAfterOwnRename);
    return { status: 'verified', changed: 1, warningCount: 0, target: target.target };
  });
  try {
    const tasks = new SchemaCompareTasks({ read, cancel: async () => {}, write, writeBatch: write }, event => events.push(event));
    const owner = 'cycle-owner', plans = [];
    for (const [index, side] of sides.entries()) {
      const report = await tasks.compare({ source: side.source.target, target: side.target.target, taskId: 'cycle-' + index }, 1, owner);
      const preview = tasks.preview({ snapshotId: report.snapshotId, selections: [{ category: 'columns', name: 'new_code' }],
        columnPairs: [{ source: 'new_code', target: 'old_code' }] }, 1, owner);
      expect(preview.synchronization, JSON.stringify(preview.blocked)).toBeDefined();
      plans.push({ snapshotId: report.snapshotId, previewId: preview.synchronization!.previewId });
    }
    const { connectionId, database } = sides[0].target.target;
    const batch = { target: { connectionId, database }, plans };
    expect(tasks.planBatch(batch, 1, owner).plans).toEqual(plans);
    const result = await tasks.applyBatch({ ...batch, taskId: 'cycle-apply', confirmation: database, acknowledge: true }, 1, owner);
    expect(afterParent).toHaveBeenCalledWith(expect.anything(), sides[0].target.target, expect.anything());
    expect(result).toMatchObject({ status: 'incomplete', tables: [{ status: 'unverified', changed: 0 }, { status: 'verified', changed: 1 }] });
    expect(events.filter(event => event.structureSyncProgress?.finished).at(-1)?.structureSyncProgress?.tables)
      .toMatchObject([{ table: 'a', stage: 'unverified' }, { table: 'b', stage: 'verified' }]);
  } finally {
    for (const mock of [afterParent, precheck, query, apply]) mock.mockRestore();
  }
});

describe('批量触发器计划的作用域检查', () => {
  const owner = 'batch-owner';
  const scope = { connectionId: 'destination', database: 'target' };

  function table(name: string, side: 'source' | 'target', trigger?: string, addedColumn = false) {
    const result = snapshot(addedColumn ? '`id` int, `extra` int' : '`id` int', name, side);
    result.target.connectionId = side === 'target' ? scope.connectionId : 'origin';
    result.namespace = { serverIdentity: side, identifierCase: 0 };
    result.originalMode = result.normalizedMode = 'STRICT_TRANS_TABLES';
    result.triggers = { definitions: trigger ? [{ name: trigger, order: 1, body: 'INSERT INTO parent VALUES (NEW.id)',
      event: 'INSERT', timing: 'AFTER', definer: 'owner@%', sqlMode: 'STRICT_TRANS_TABLES', charset: 'utf8mb4',
      collation: 'utf8mb4_bin', databaseCollation: 'utf8mb4_bin' }] : [] };
    return result;
  }

  function fixture(sources: ReturnType<typeof table>[], targets: ReturnType<typeof table>[]) {
    const read = vi.fn(async ({ table, database }: typeof source.target) =>
      (database === 'source' ? sources : targets).find(snapshot => snapshot.target.table === table)!);
    const unused = async (): Promise<never> => { throw Error('预览阶段不应执行数据库写入'); };
    const tasks = new SchemaCompareTasks({ read, cancel: async () => {}, write: unused, writeBatch: unused, readTriggers: unused }, () => {});
    async function preview(index: number, category: 'columns' | 'triggers', name: string) {
      const report = await tasks.compare({ source: sources[index].target, target: targets[index].target, taskId: 'preview' + index }, 1, owner);
      const preview = tasks.preview({ snapshotId: report.snapshotId, selections: [{ category, name }] }, 1, owner);
      expect(preview.synchronization).toBeDefined();
      return { snapshotId: report.snapshotId, previewId: preview.synchronization!.previewId };
    }
    return { tasks, preview };
  }

  it('拒绝同一数据库下的跨表触发器重名', async () => {
    const { tasks, preview } = fixture([table('a', 'source', 'audit'), table('b', 'source', 'audit')], [table('a', 'target'), table('b', 'target')]);
    const plans = [await preview(0, 'triggers', 'audit'), await preview(1, 'triggers', 'audit')];
    expect(() => tasks.planBatch({ target: scope, plans }, 1, owner)).toThrow('触发器名称冲突');
  });

  it('触发器依赖表同批修改字段时，预览拒绝使用旧结构证明授权安装', async () => {
    const { tasks, preview } = fixture([table('a', 'source', 'audit'), table('parent', 'source', undefined, true)],
      [table('a', 'target'), table('parent', 'target')]);
    const plans = [await preview(0, 'triggers', 'audit'), await preview(1, 'columns', 'extra')];
    expect(() => tasks.planBatch({ target: scope, plans }, 1, owner)).toThrow('触发器依赖的目标表 "parent" 同批还有影响定义的变更');
  });
});
