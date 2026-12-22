import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { runInContext } from 'node:vm';
import ts from 'typescript';
import { mainColumnsHarness, deferred } from './main-columns-owner-harness';
import { readBinaryCellFile, writeBinaryCellFile, writeTextCellFile } from '../../src/main/binaryCellFiles';
import { binaryCellFileText, textCellFileTitle } from '../../src/shared/binaryCellFiles';
import { gridRangePngText } from '../../src/shared/gridRangePng';
import { ExportReservations } from '../../src/main/exportReservations';
import { assertSqliteExportDestination } from '../../src/main/sqliteExportDestination';
import { readStructureReportFile } from '../../src/main/structureReportFiles';
import { structureCompareBatchReportFormat, structureCompareReportBytes, structureCompareReportZh } from '../../src/shared/structureCompareReport';

let main: ReturnType<typeof mainColumnsHarness>, directory: string;
const bytes = Buffer.from('EFBBBF00FF22275C0D0AE4B8AD', 'hex');
const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=';

/** 真实IPC/dispatch及文件IO，只替换Electron选择器；退出等待函数同样从生产AST提取。 */
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'dbark-binary-cell-files-main-'));
  main = mainColumnsHarness();
  const source = readFileSync(new URL('../../src/main/index.ts', import.meta.url), 'utf8'), tree = ts.createSourceFile('index.ts', source, ts.ScriptTarget.Latest, true);
  const declaration = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'queryFileOperation');
  if (!declaration) throw Error('未找到真实退出文件等待函数');
  Object.assign(main.context.store, { connections: () => [] });
  Object.assign(main.context, { readStructureReportFile, structureCompareReportZh });
  Object.assign(main.context, { queryFileOperations: new Set(), binaryCellFileActive: false, binaryCellFileText, textCellFileTitle, gridRangePngText, basename, extname, randomUUID, readBinaryCellFile, writeBinaryCellFile, writeTextCellFile, assertSqliteExportDestination, exportReservations: new ExportReservations(), dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() } });
  runInContext(ts.transpileModule(declaration.getText(tree), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, main.context);
  main.request.mockImplementation(async () => { throw Error('二进制文件禁止调用Engine'); });
});
/** 仅清理本例自建的隔离临时目录。 */
afterEach(async () => { await rm(directory, { recursive: true }); vi.restoreAllMocks(); });
const openDialog = () => main.context.dialog.showOpenDialog as ReturnType<typeof vi.fn>;
const saveDialog = () => main.context.dialog.showSaveDialog as ReturnType<typeof vi.fn>;

describe('主窗口读取结构差异文件', () => {
  const command = 'structureCompare.report.open';
  it('只接受原生选择的一个有效文件，拒绝路径、越权字段和多选，取消与读取均不调用引擎', async () => {
    const path = join(directory, '复核.json');
    const source = { connection: '来源', database: 'main', table: 'a' };
    const report = { format: structureCompareBatchReportFormat, version: 1, engine: 'sqlite',
      comparisons: [{ status: 'failed', object: 'table', source, target: { ...source, connection: '目标' } }] };
    await writeFile(path, '\uFEFF' + JSON.stringify(report));
    for (const input of [{ path }, { fileToken: 'x' }, { report }]) expect((await main.invoke(command, input)).ok).toBe(false);
    expect(openDialog()).not.toHaveBeenCalled();
    openDialog().mockResolvedValueOnce({ canceled: true, filePaths: [path] })
      .mockResolvedValueOnce({ canceled: false, filePaths: [path, path] }).mockResolvedValue({ canceled: false, filePaths: [path] });
    expect(await main.run(command, {})).toBeNull();
    expect((await main.invoke(command, {})).ok).toBe(false);
    expect(await main.run(command, {})).toEqual({ name: '复核.json', report });
    expect(openDialog().mock.calls[0][1]).toEqual({ title: structureCompareReportZh.open, properties: ['openFile'],
      filters: [{ name: structureCompareReportZh.fileType, extensions: ['json'] }] });
    for (const raw of [Buffer.from([255, 254]), '无效 JSON', JSON.stringify({ ...report, token: '内部信息' }),
      JSON.stringify({ ...report, version: 2 }), JSON.stringify({ ...report, comparisons: Array(49).fill(report.comparisons[0]) })]) {
      await writeFile(path, raw);
      const response = await main.invoke(command, {});
      expect(response.ok).toBe(false);
      expect(JSON.stringify(response)).not.toContain(directory);
      expect(JSON.stringify(response)).not.toContain('内部信息');
    }
    await truncate(path, structureCompareReportBytes + 1);
    await expect(readStructureReportFile(path, () => {})).rejects.toThrow(structureCompareReportZh.openLimit);
    expect(main.request).not.toHaveBeenCalled(); expect(main.context.files.size).toBe(0);
  });

  it('文件选择期间导航失效，拒绝读取并解除文件互斥和退出等待', async () => {
    const wait = deferred();
    openDialog().mockReturnValue(wait.promise);
    const operation = main.invoke(command, {});
    expect(main.context.queryFileOperations.size).toBe(1);
    expect((await main.invoke(command, {})).ok).toBe(false);
    main.windows[0].webContents.mainFrame.url = 'app://新文档';
    wait.resolve({ canceled: false, filePaths: [join(directory, '未授权.json')] });
    expect((await operation).ok).toBe(false);
    expect(main.context.binaryCellFileActive).toBe(false);
    expect(main.context.queryFileOperations.size).toBe(0);
    expect(main.request).not.toHaveBeenCalled();
  });
});

describe('二进制单元格真实Main入口', () => {
  it('选区 PNG 拒绝非图片和非 PNG 路径，确认后沿原字节写入', async () => {
    const base64 = pngBase64;
    expect((await main.invoke('gridRange.savePng', { base64: bytes.toString('base64') })).ok).toBe(false);
    expect(saveDialog()).not.toHaveBeenCalled();
    const guard = join(directory, '原值.txt');
    await writeFile(guard, bytes);
    saveDialog().mockResolvedValueOnce({ canceled: false, filePath: guard });
    expect((await main.invoke('gridRange.savePng', { base64 })).ok).toBe(false);
    expect(await readFile(guard)).toEqual(bytes);
    const output = join(directory, '选区.png');
    const png = Buffer.from(base64, 'base64');
    saveDialog().mockResolvedValueOnce({ canceled: false, filePath: output });
    expect(await main.run('gridRange.savePng', { base64 })).toEqual({ bytes: png.length, name: '选区.png' });
    expect(saveDialog()).toHaveBeenLastCalledWith(expect.anything(), { title: gridRangePngText.title, defaultPath: gridRangePngText.name,
      filters: [{ name: gridRangePngText.filter, extensions: ['png'] }] });
    expect(await readFile(output)).toEqual(png);
    expect(main.request).not.toHaveBeenCalled();
  });

  it('选区 PNG 的最新位置只供同一文档写入一次，迟到和重放均保留目标原内容', async () => {
    const first = join(directory, '原位置.png'), second = join(directory, '新位置.png');
    await writeFile(first, bytes); await writeFile(second, bytes);
    expect((await main.invoke('gridRange.choosePng', { filePath: first })).ok).toBe(false);
    expect((await main.invoke('gridRange.savePng', { base64: pngBase64, fileToken: randomUUID() })).ok).toBe(false);
    expect(saveDialog()).not.toHaveBeenCalled();
    const choose = async (filePath: string) => {
      saveDialog().mockResolvedValueOnce({ canceled: false, filePath });
      return main.run('gridRange.choosePng', {});
    };
    const before = await choose(first), active = await choose(second);
    expect(active).toEqual({ token: expect.any(String), name: '新位置.png' });
    expect(await readFile(second)).toEqual(bytes);
    expect((await main.invoke('gridRange.savePng', { base64: pngBase64, fileToken: before.token })).ok).toBe(false);
    expect(await readFile(first)).toEqual(bytes);
    const png = Buffer.from(pngBase64, 'base64');
    expect(await main.run('gridRange.savePng', { base64: pngBase64, fileToken: active.token })).toEqual({ bytes: png.length, name: '新位置.png' });
    expect(await readFile(second)).toEqual(png);
    await writeFile(second, bytes);
    expect((await main.invoke('gridRange.savePng', { base64: pngBase64, fileToken: active.token })).ok).toBe(false);
    const oldDocument = await choose(second);
    main.windows[0].webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    expect((await main.invoke('gridRange.savePng', { base64: pngBase64, fileToken: oldDocument.token })).ok).toBe(false);
    expect(await readFile(second)).toEqual(bytes);
    expect(saveDialog()).toHaveBeenCalledTimes(3);
    expect(main.context.files.size).toBe(0);
    expect(main.request).not.toHaveBeenCalled();
  });
  it('精确载入BOM/NUL/FF及零字节，回执只有basename和完整字节', async () => {
    const path = join(directory, '完整.bin'); await writeFile(path, bytes);
    openDialog().mockResolvedValue({ canceled: false, filePaths: [path] });
    expect(await main.run('binaryCellFiles.open', {})).toEqual({ base64: bytes.toString('base64'), bytes: bytes.length, name: '完整.bin' });
    await writeFile(path, Buffer.alloc(0));
    expect(await main.run('binaryCellFiles.open', {})).toEqual({ base64: '', bytes: 0, name: '完整.bin' });
    expect(openDialog().mock.calls[0][1]).toEqual({ title: binaryCellFileText.openTitle, properties: ['openFile'], filters: [{ name: binaryCellFileText.allFiles, extensions: ['*'] }] });
    expect(main.request).not.toHaveBeenCalled(); expect(main.tasks.size).toBe(0); expect(main.context.files.size).toBe(0); expect(main.context.queryFileOperations.size).toBe(0);
  });

  it('另存完整原值及空文件，释放实际目标占用，不建任务或文件token', async () => {
    const path = join(directory, '输出.bin'); await writeFile(path, '原文件');
    saveDialog().mockResolvedValue({ canceled: false, filePath: path });
    expect(await main.run('binaryCellFiles.save', { base64: bytes.toString('base64'), suggestedName: 'binary-cell.bin' })).toEqual({ bytes: bytes.length, name: '输出.bin' });
    expect(await readFile(path)).toEqual(bytes);
    expect(await main.run('binaryCellFiles.save', { base64: '' })).toEqual({ bytes: 0, name: '输出.bin' });
    expect(await readFile(path)).toEqual(Buffer.alloc(0)); expect(await readdir(directory)).toEqual(['输出.bin']);
    expect(saveDialog().mock.calls[0][1]).toEqual({ title: binaryCellFileText.saveTitle, defaultPath: binaryCellFileText.defaultName, filters: [{ name: binaryCellFileText.allFiles, extensions: ['*'] }] });
    const release = await main.context.exportReservations.acquire(path); release();
    expect(main.request).not.toHaveBeenCalled(); expect(main.tasks.size).toBe(0); expect(main.context.files.size).toBe(0);
  });

  it('取消两个选择器均不读取或写入文件', async () => {
    const path = join(directory, '保留.bin'); await writeFile(path, bytes);
    openDialog().mockResolvedValue({ canceled: true, filePaths: [path] }); saveDialog().mockResolvedValue({ canceled: true, filePath: path });
    expect(await main.run('binaryCellFiles.open', {})).toBe(null); expect(await main.run('binaryCellFiles.save', { base64: '' })).toBe(null);
    expect(await readFile(path)).toEqual(bytes); expect(main.context.queryFileOperations.size).toBe(0);
  });

  it('文本另存共享原文档门，晚回的选择不能覆盖已存在目标', async () => {
    const path = join(directory, '文本.txt'), wait = deferred();
    await writeFile(path, bytes);
    expect((await main.invoke('cellFiles.saveText', { text: '新值', filePath: path })).ok).toBe(false);
    expect(saveDialog()).not.toHaveBeenCalled();
    saveDialog().mockReturnValue(wait.promise);
    const operation = main.invoke('cellFiles.saveText', { text: '新值' });
    expect(main.context.queryFileOperations.size).toBe(1);
    expect((await main.invoke('binaryCellFiles.save', { base64: '' })).ok).toBe(false);
    main.windows[0].webContents.mainFrame.url = 'app://新文档';
    wait.resolve({ canceled: false, filePath: path });
    expect((await operation).ok).toBe(false);
    expect(await readFile(path)).toEqual(bytes);
    expect(main.context.queryFileOperations.size).toBe(0);
    expect(main.request).not.toHaveBeenCalled();
  });

  it('实际校验拒绝路径、getter、继承字段及不规范Base64，选择器零调用', async () => {
    const getter = vi.fn(() => bytes.toString('base64')), access = Object.defineProperty({}, 'base64', { get: getter, enumerable: true });
    for (const input of [{ base64: '', path: '任意路径' }, { base64: 'AB==' }, { base64: '', suggestedName: '../外部.bin' }, Object.create({ base64: '' }), access]) expect((await main.invoke('binaryCellFiles.save', input)).ok).toBe(false);
    expect((await main.invoke('binaryCellFiles.open', { path: '任意路径' })).ok).toBe(false);
    expect(getter).not.toHaveBeenCalled(); expect(openDialog()).not.toHaveBeenCalled(); expect(saveDialog()).not.toHaveBeenCalled();
  });

  it.each(['frame', 'origin', 'shutdown'] as const)('%s来源失败不能打开选择器', async kind => {
    const sender = main.event();
    if (kind === 'frame') sender.senderFrame = { ...sender.senderFrame };
    if (kind === 'origin') sender.senderFrame.url = 'app://其它文档';
    if (kind === 'shutdown') main.context.shuttingDown = true;
    expect((await main.invoke('binaryCellFiles.open', {}, sender)).ok).toBe(false); expect(openDialog()).not.toHaveBeenCalled();
  });

  it.each(['open', 'save'] as const)('等待%s时保持退出集合与互斥，导航后不碰所选文件', async kind => {
    const path = join(directory, '保留.bin'), wait = deferred(); await writeFile(path, bytes);
    (kind === 'open' ? openDialog() : saveDialog()).mockReturnValue(wait.promise);
    const operation = main.invoke('binaryCellFiles.' + kind, kind === 'open' ? {} : { base64: '' });
    expect(main.context.queryFileOperations.size).toBe(1);
    expect((await main.invoke('binaryCellFiles.open', {})).ok).toBe(false);
    main.windows[0].webContents.mainFrame.url = 'app://新文档';
    wait.resolve(kind === 'open' ? { canceled: false, filePaths: [path] } : { canceled: false, filePath: path });
    expect((await operation).ok).toBe(false); expect(await readFile(path)).toEqual(bytes); expect(await readdir(directory)).toEqual(['保留.bin']);
    expect(main.context.queryFileOperations.size).toBe(0); expect(main.context.binaryCellFileActive).toBe(false);
  });

  it('导出目标已占用时拒绝覆盖，锁恢复后可明确重新保存', async () => {
    const path = join(directory, '保留.bin'); await writeFile(path, bytes); saveDialog().mockResolvedValue({ canceled: false, filePath: path });
    const release = await main.context.exportReservations.acquire(path);
    expect((await main.invoke('binaryCellFiles.save', { base64: '' })).ok).toBe(false); expect(await readFile(path)).toEqual(bytes);
    release(); await main.run('binaryCellFiles.save', { base64: '' }); expect((await readFile(path)).length).toBe(0); expect(main.context.queryFileOperations.size).toBe(0);
  });
});
