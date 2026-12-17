import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync,
  copyFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { resolve, join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const sqliteNativeSource = join(root, 'src/engine/sqlite/nativeRows.c');
export const sqliteNativeHeaders = Object.freeze({
  'sqlite3.h': '8e43a79982422f4720685f62839718f0e41410c1b71355aa32af3615ccd9e31d',
  'sqlite3ext.h': 'ac9645e5c9ff0cf176efdd6e75cb5e98f46295d38e02db5c4d208826a39ab4be',
});
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sdkVersion = 'v24.17.0';
const headerBytes = { 'sqlite3.h': 690055, 'sqlite3ext.h': 39175 };
const windowsZig = 'zig-x86_64-windows-0.15.2';
const windowsZigHash = '3a0ed1e8799a2f8ce2a6e6290a9ff22e6906f8227865911fb7ddedc3cc14cb0c';
const windowsZigBytes = 92614574;

async function verifyCachedInput(path, { name, bytes, sha256 }) {
  const file = statSync(path);
  if (!file.isFile() || file.size !== bytes) throw Error(name + ' 缓存大小或类型不符，原件已保留');
  const hash = createHash('sha256');
  for await (const block of createReadStream(path)) hash.update(block);
  if (hash.digest('hex') !== sha256) throw Error(name + ' 缓存 SHA-256 不符，原件已保留');
}

/** 各来源使用同一份已固定的字节数和摘要；只在流完整且验证成功后发布缓存文件。 */
export async function prepareSqliteBuildInput(target, input) {
  if (existsSync(target)) return verifyCachedInput(target, input);
  const { name, bytes, sha256, sources } = input;
  const directory = dirname(target);
  mkdirSync(directory, { recursive: true });
  const staging = mkdtempSync(join(directory, 'download-'));
  const failures = [];
  try {
    for (const [index, { url, timeout, headers }] of sources.entries()) {
      const host = new URL(url).host;
      const file = join(staging, String(index));
      const signal = AbortSignal.timeout(timeout);
      console.log('获取 SQLite 构建依赖 ' + name + ' · ' + host);
      try {
        const response = await fetch(url, { signal, headers, redirect: 'error' });
        if (response.status !== 200 || !response.body) {
          await response.body?.cancel();
          throw Error('HTTP ' + response.status);
        }
        let received = 0;
        const hash = createHash('sha256');
        await pipeline(response.body, async function* (chunks) {
          for await (const chunk of chunks) {
            received += chunk.byteLength;
            if (received > bytes) throw Error('响应大于固定字节数');
            hash.update(chunk);
            yield chunk;
          }
        }, createWriteStream(file, { flags: 'wx' }), { signal });
        if (received !== bytes || hash.digest('hex') !== sha256) throw Error('响应大小或 SHA-256 不符');
      } catch (reason) {
        const error = new Error(host + ' · ' + (signal.aborted ? '下载超时' : reason instanceof Error ? reason.message : '下载失败'), { cause: reason });
        failures.push(error);
        console.warn(name + ' · ' + error.message);
        continue;
      }
      try { renameSync(file, target); }
      catch (reason) {
        // 另一个构建抢先发布时，继续使用的只能是同样通过校验的文件。
        if (!existsSync(target)) throw reason;
        await verifyCachedInput(target, input);
      }
      console.log('已核验 SQLite 构建依赖 ' + name + ' · ' + host);
      return;
    }
    throw new AggregateError(failures, name + ' 下载未完成（' + failures.map(failure => failure.message).join('；') + '）');
  } finally {
    rmSync(staging, { recursive: true });
  }
}

/** 固定公共SDK逐字节校验；临时文件写完才发布，不把半份下载交给其它构建。 */
export async function prepareSqliteNativeSdk() {
  const directory = join(root, '.cache/sqlite-raw-sdk-node24.17.0');
  for (const [name, sha256] of Object.entries(sqliteNativeHeaders)) {
    await prepareSqliteBuildInput(join(directory, name), { name, sha256, bytes: headerBytes[name], sources: [
      { url: 'https://raw.githubusercontent.com/nodejs/node/' + sdkVersion + '/deps/sqlite/' + name, timeout: 30000 },
      { url: 'https://api.github.com/repos/nodejs/node/contents/deps/sqlite/' + name + '?ref=' + sdkVersion, timeout: 30000,
        headers: { Accept: 'application/vnd.github.raw+json' } },
    ] });
  }
  return directory;
}

/** Windows编译器仅放项目忽略目录；固定版本与官方ZIP摘要，不安装到系统或读取CC注入。 */
async function compiler() {
  if (process.platform !== 'win32') return { executable: 'cc', prefix: [] };
  if (process.arch !== 'x64') throw Error('当前Windows原生构建仅支持x64');
  const directory = join(root, '.tools/zig'), installation = join(directory, 'verified-' + windowsZigHash.slice(0, 12));
  const executable = join(installation, windowsZig, 'zig.exe');
  if (!existsSync(executable)) {
    const systemRoot = process.env.SystemRoot;
    if (!systemRoot || !/^[A-Za-z]:\\Windows$/i.test(systemRoot)) throw Error('Windows系统工具目录未经确认');
    const archive = join(directory, 'archive.zip'), upstream = 'ziglang.org/download/0.15.2/' + windowsZig + '.zip';
    await prepareSqliteBuildInput(archive, { name: windowsZig, bytes: windowsZigBytes, sha256: windowsZigHash, sources: [
      { url: 'https://mirror.bazel.build/' + upstream, timeout: 120000 },
      { url: 'https://' + upstream, timeout: 120000 },
    ] });
    // 解包进独占目录，只有系统 tar 正常退出且入口完整时才原子发布工具链。
    const staging = mkdtempSync(join(directory, 'extract-'));
    const install = spawnSync(join(systemRoot, 'System32/tar.exe'), ['-xf', archive, '-C', staging], { shell: false, windowsHide: true, encoding: 'utf8' });
    const executablePresent = existsSync(join(staging, windowsZig, 'zig.exe')), records = join(root, '.cache/sqlite-native-build');
    mkdirSync(records, { recursive: true });
    writeFileSync(join(records, 'compiler-extract.json'), JSON.stringify({ status: install.status, signal: install.signal, error: install.error?.message, stdout: install.stdout, stderr: install.stderr, executablePresent }, null, 2));
    if (install.error || install.status !== 0 || install.signal || !executablePresent) {
      if (install.stdout) process.stderr.write(install.stdout);
      if (install.stderr) process.stderr.write(install.stderr);
      throw Error('SQLite原生编译器解包未完成或缺少 zig.exe，保留目录 ' + staging, { cause: install.error });
    }
    try { renameSync(staging, installation); }
    catch (reason) {
      if (!existsSync(executable)) throw reason;
      rmSync(staging, { recursive: true });
    }
  }
  return { executable, prefix: ['cc'] };
}

/** 只编译自研C源码，不链接另一个SQLite；macOS产物同时包含两架构并保持开发签名。 */
export async function compileSqliteNative(output) {
  const sdk = await prepareSqliteNativeSdk(), cc = await compiler();
  const args = [...cc.prefix, process.platform === 'darwin' ? '-dynamiclib' : '-shared', ...(process.platform === 'win32' ? [] : ['-fPIC']), ...(process.platform === 'darwin' ? ['-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0'] : []), '-O2', '-Wall', '-Wextra', '-Werror', '-I', sdk, sqliteNativeSource, '-o', output];
  const cache = join(root, '.cache'); mkdirSync(dirname(output), { recursive: true });
  const result = spawnSync(cc.executable, args, { cwd: dirname(output), shell: false, windowsHide: true, encoding: 'utf8', env: { ...process.env, ZIG_GLOBAL_CACHE_DIR: join(cache, 'zig-global'), ZIG_LOCAL_CACHE_DIR: join(cache, 'zig-local') } });
  const record = { status: result.status, signal: result.signal, error: result.error?.message, stdout: result.stdout, stderr: result.stderr };
  writeFileSync(join(dirname(output), 'compile.json'), JSON.stringify(record, null, 2));
  if (result.error || result.status !== 0 || result.signal) {
    // CI须保留编译器原始诊断；只输出本次子进程结果，不转储可能含凭据的环境变量。
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    throw Error('SQLite自研原生模块编译失败，原记录保留于 ' + join(dirname(output), 'compile.json'), { cause: result.error });
  }
  if (process.platform === 'darwin') {
    const signed = spawnSync('/usr/bin/codesign', ['--force', '--sign', '-', '--timestamp=none', output], { shell: false, windowsHide: true, encoding: 'utf8' });
    if (signed.error || signed.status !== 0 || signed.signal) throw Error('SQLite开发原生模块签名失败');
  }
  return record;
}

/** 内容寻址文件避免覆盖仍被旧worker加载的库；只替换本构建拥有的固定清单。 */
export async function buildSqliteNative(outputDirectory) {
  if (!['win32', 'darwin', 'linux'].includes(process.platform)) throw Error('当前平台尚无SQLite原生构建');
  const cache = join(root, '.cache/sqlite-native-build'); mkdirSync(cache, { recursive: true });
  const sourceHash = digest(readFileSync(sqliteNativeSource)), builderHash = digest(readFileSync(fileURLToPath(import.meta.url))), key = digest(Buffer.from(JSON.stringify({ sourceHash, builderHash, platform: process.platform, arch: process.platform === 'darwin' ? 'universal' : process.arch, headers: sqliteNativeHeaders }))), pointer = join(cache, key + '.json');
  let artifact;
  if (existsSync(pointer)) {
    artifact = JSON.parse(readFileSync(pointer, 'utf8')); const file = join(cache, artifact.directory, artifact.manifest.file);
    if (digest(readFileSync(file)) !== artifact.manifest.sha256) throw Error('SQLite原生构建缓存损坏，保留现场');
  } else {
    const directory = mkdtempSync(join(cache, 'compile-')), extension = process.platform === 'win32' ? 'dll' : process.platform === 'darwin' ? 'dylib' : 'so', raw = join(directory, 'native.' + extension);
    await compileSqliteNative(raw); const bytes = readFileSync(raw), sha256 = digest(bytes), file = 'dbark-sqlite-' + sha256 + '.' + extension;
    copyFileSync(raw, join(directory, file));
    artifact = { directory: basename(directory), manifest: { version: 1, platform: process.platform, architectures: process.platform === 'darwin' ? ['arm64', 'x64'] : [process.arch], file, bytes: bytes.length, sha256, sourceHash } };
    const temporary = join(directory, 'cache.json'); writeFileSync(temporary, JSON.stringify(artifact)); renameSync(temporary, pointer);
  }
  mkdirSync(outputDirectory, { recursive: true }); const manifest = artifact.manifest;
  const target = join(outputDirectory, manifest.file);
  // 同名就是同内容；禁止覆盖Windows仍映射的DLL，损坏文件也不得静默修复。
  if (existsSync(target)) {
    if (digest(readFileSync(target)) !== manifest.sha256) throw Error('SQLite目标原生资源损坏，保留现场');
  } else copyFileSync(join(cache, artifact.directory, manifest.file), target);
  const temporary = join(mkdtempSync(join(outputDirectory, 'manifest-')), 'manifest.json'); writeFileSync(temporary, JSON.stringify(manifest)); renameSync(temporary, join(outputDirectory, 'manifest.json'));
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) throw Error('SQLite原生构建不接受额外参数');
  await buildSqliteNative(join(root, 'src/engine/sqlite/sqlite-native'));
  await buildSqliteNative(join(root, 'dist/main/sqlite-native'));
  console.log('SQLite固定原生资源已构建并核摘要');
}
