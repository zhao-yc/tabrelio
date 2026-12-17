import { expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, statSync, utimesSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';

const { buildSqliteNative, prepareSqliteBuildInput } = await import(new URL('../../scripts/build-sqlite-native.mjs', import.meta.url).href);

const bytes = Buffer.from('固定的构建输入');
const input = {
  name: '测试构建输入', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
  sources: [
    { url: 'https://primary.example/input', timeout: 50 },
    { url: 'https://fallback.example/input', timeout: 500 },
  ],
};

it('下载超时后使用备用来源，校验完成才发布并复用缓存', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dbark-build-input-')), target = join(directory, 'input');
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      const signal = options!.signal!;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }))
    .mockImplementationOnce(async () => {
      expect(existsSync(target)).toBe(false);
      return new Response(new Uint8Array(bytes));
    });
  vi.stubGlobal('fetch', fetch);
  try {
    await prepareSqliteBuildInput(target, input);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(input.sources.map(source => source.url));
    expect(readFileSync(target)).toEqual(bytes);
    expect(readdirSync(directory)).toEqual(['input']);
    await prepareSqliteBuildInput(target, input);
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
    rmSync(directory, { recursive: true });
  }
});

it('拒绝超长和同尺寸错摘要的文件，损坏缓存保留现场', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dbark-build-input-')), target = join(directory, 'input');
  const damaged = Buffer.alloc(bytes.length);
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(new Uint8Array(bytes.length + 1)))
    .mockResolvedValueOnce(new Response(new Uint8Array(damaged)));
  vi.stubGlobal('fetch', fetch);
  try {
    await expect(prepareSqliteBuildInput(target, input)).rejects.toThrow(/primary\.example.*响应大于.*fallback\.example.*SHA-256/);
    expect(readdirSync(directory)).toEqual([]);
    writeFileSync(target, damaged);
    await expect(prepareSqliteBuildInput(target, input)).rejects.toThrow('缓存 SHA-256 不符');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(readFileSync(target)).toEqual(damaged);
  } finally {
    vi.unstubAllGlobals();
    rmSync(directory, { recursive: true });
  }
});

/** 验证重复构建不覆盖已发布的同内容资源；坏文件原样保留，避免隐藏损坏现场。 */
it('原生构建复用同摘要文件，拒绝覆盖损坏文件', async () => {
  const parent = realpathSync.native(tmpdir()), directory = mkdtempSync(join(parent, 'dbark-native-build-'));
  let accepted = false;
  try {
    const first = await buildSqliteNative(directory), file = join(directory, first.file), marker = new Date('2000-01-01T00:00:00Z');
    utimesSync(file, marker, marker); const before = statSync(file).mtimeMs;
    expect(await buildSqliteNative(directory)).toEqual(first); expect(statSync(file).mtimeMs).toBe(before);
    const damaged = Buffer.from('本例损坏资源'); writeFileSync(file, damaged);
    await expect(buildSqliteNative(directory)).rejects.toThrow('SQLite目标原生资源损坏');
    expect(readFileSync(file)).toEqual(damaged); accepted = true;
  } finally {
    if (accepted) {
      expect(dirname(realpathSync.native(directory))).toBe(parent); expect(basename(directory).startsWith('dbark-native-build-')).toBe(true);
      rmSync(directory, { recursive: true });
    }
  }
});
