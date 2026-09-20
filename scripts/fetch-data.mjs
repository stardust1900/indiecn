/**
 * 构建前的数据抓取脚本（由 npm 的 predev / prebuild 钩子自动调用）。
 *
 * 设计目标：快 + 稳
 *   1. 顺序抓取 4 个 Markdown（GitHub raw 对并发连接敏感，顺序显著降低超时），单文件 30s 超时，失败自动重试 2 次
 *   2. 优先使用 curl 下载（本环境下 Node 的 fetch 连 GitHub raw 经常连接超时，curl 稳定）；无 curl 时回退到 node fetch
 *   3. 携带 If-None-Match，命中 304 直接复用 .cache
 *   4. 任何失败都回退到 .cache / src/data/snapshot，构建永不中断
 *   5. 结束后打印来源（network/cache/snapshot）、条目数与总耗时
 *
 * 参数：
 *   --force    忽略 ETag 强制重新下载
 *   --offline  完全不联网（SKIP_FETCH=1 等价）
 *   --soft     允许静默失败（已存在缓存/快照即可）
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BASE_URL, SOURCES } from '../src/lib/sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = path.join(ROOT, '.cache');
const SNAPSHOT_DIR = path.join(ROOT, 'src', 'data', 'snapshot');
const META_FILE = path.join(CACHE_DIR, 'meta.json');
const TMP_BODY = path.join(CACHE_DIR, '.tmp-body');
const TMP_HEAD = path.join(CACHE_DIR, '.tmp-head');

const MAX_TIME = 30;
const MAX_ATTEMPTS = 3;

const argv = process.argv.slice(2);
const FORCE = argv.includes('--force') || process.env.FORCE_FETCH === '1';
const OFFLINE = argv.includes('--offline') || process.env.SKIP_FETCH === '1';
const SOFT = argv.includes('--soft') || OFFLINE;

const startedAt = Date.now();
const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function loadMeta() {
  try {
    return JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function countItems(text) {
  let n = 0;
  for (const line of text.split('\n')) {
    if (/^\s*\*\s+/.test(line) && line.includes('](')) n += 1;
  }
  return n;
}

/** 使用 curl 下载；返回 { status, body?, etag? }；失败抛错 */
function curlDownload(url, etag) {
  const args = ['-sSL', '--max-time', String(MAX_TIME), '--compressed', '-D', TMP_HEAD, '-o', TMP_BODY, url];
  if (etag) args.push('-H', `If-None-Match: ${etag}`);
  const res = spawnSync('curl', args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`curl exit ${res.status}`);
  const head = readText(TMP_HEAD) ?? '';
  const status = Number(/HTTP\/\d\.\d\s+(\d+)/i.exec(head)?.[1] ?? 0);
  const newEtag = /etag:\s*(\S+)/i.exec(head)?.[1]?.replace(/^"|"$/g, '') ?? null;
  if (status === 304) return { status, etag: newEtag };
  const body = readText(TMP_BODY) ?? '';
  return { status, body, etag: newEtag };
}

/** node fetch 兜底（无 curl 环境） */
async function nodeDownload(url, etag) {
  const headers = { 'accept-encoding': 'gzip, deflate' };
  if (etag) headers['if-none-match'] = etag;
  const res = await fetch(url, { headers, redirect: 'follow' });
  if (res.status === 304) return { status: 304, etag: res.headers.get('etag') };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.text();
  return { status: res.status, body, etag: res.headers.get('etag') };
}

async function download(url, etag) {
  const useCurl = spawnSync('curl', ['--version'], { encoding: 'utf8' }).status === 0;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return useCurl ? curlDownload(url, etag) : await nodeDownload(url, etag);
    } catch (error) {
      if (attempt < MAX_ATTEMPTS) {
        await sleep(500 * attempt);
        continue;
      }
      throw error;
    }
  }
}

async function resolveSource(source, meta) {
  const cacheFile = path.join(CACHE_DIR, source.file);
  const snapshotFile = path.join(SNAPSHOT_DIR, source.file);
  const cached = readText(cacheFile);
  const snapshot = readText(snapshotFile);

  if (OFFLINE) {
    if (cached) return { text: cached, from: 'cache' };
    if (snapshot) return { text: snapshot, from: 'snapshot' };
    return { text: '', from: 'none' };
  }

  const entry = meta[source.key];
  const etag = !FORCE && cached ? entry?.etag ?? null : null;

  try {
    const { status, body, etag: newEtag } = await download(BASE_URL + source.remote, etag);
    if (status === 304 && cached) return { text: cached, from: 'cache', etag };
    if (status === 304) {
      const fb = snapshot ?? cached ?? '';
      return { text: fb, from: fb === snapshot ? 'snapshot' : 'cache', etag };
    }
    if (!body || body.length < 1024) throw new Error(`响应内容异常（${body?.length ?? 0} 字节）`);
    return { text: body, from: 'network', etag: newEtag };
  } catch (error) {
    const fallback = cached ? 'cache' : snapshot ? 'snapshot' : 'none';
    const reason = error?.name === 'AbortError' ? '请求超时' : error.message;
    if (fallback === 'none') {
      console.warn(`  ! ${source.tab} 拉取失败（${reason}），无可用兜底数据`);
      return { text: '', from: 'none' };
    }
    console.warn(`  ! ${source.tab} 拉取失败（${reason}），回退到 ${fallback}`);
    return { text: fallback === 'cache' ? cached : snapshot, from: fallback };
  }
}

async function main() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
  const meta = loadMeta();
  const nextMeta = { ...meta };

  console.log(
    `[fetch] ${OFFLINE ? '离线模式' : FORCE ? '强制刷新' : '增量拉取'} · ${SOURCES.length} 个数据源 · ${BASE_URL}`,
  );

  const results = [];
  for (const source of SOURCES) {
    const { text, from, etag } = await resolveSource(source, meta);

    if (from === 'network' && text) {
      fs.writeFileSync(path.join(CACHE_DIR, source.file), text, 'utf8');
      fs.writeFileSync(path.join(SNAPSHOT_DIR, source.file), text, 'utf8');
    }

    nextMeta[source.key] = {
      etag: etag ?? meta[source.key]?.etag ?? null,
      fetchedAt: new Date().toISOString(),
      bytes: text ? Buffer.byteLength(text) : 0,
      from,
    };
    results.push({ source, from, items: text ? countItems(text) : 0, bytes: text ? Buffer.byteLength(text) : 0 });
  }

  // 清理临时文件
  for (const f of [TMP_BODY, TMP_HEAD]) {
    try {
      fs.unlinkSync(f);
    } catch {
      /* ignore */
    }
  }

  fs.writeFileSync(META_FILE, JSON.stringify(nextMeta, null, 2), 'utf8');

  let totalItems = 0;
  let totalBytes = 0;
  for (const r of results) {
    totalItems += r.items;
    totalBytes += r.bytes;
    const kb = (r.bytes / 1024).toFixed(0).padStart(4);
    console.log(`  ✓ ${r.source.tab.padEnd(6, '　')} ${String(r.items).padStart(5)} 条  ${kb.padStart(5)} KB  来源: ${r.from}`);
  }

  if (totalItems === 0) {
    console.warn('[fetch] 警告：所有数据源均为空，请检查网络或手动执行 node scripts/fetch-data.mjs --force');
  } else {
    console.log(
      `[fetch] 完成：共 ${totalItems} 条，${(totalBytes / 1024).toFixed(0)} KB，耗时 ${Date.now() - startedAt}ms（${pad(new Date().getHours())}:${pad(new Date().getMinutes())}:${pad(new Date().getSeconds())}）`,
    );
  }
}

main().catch((error) => {
  console.error(`[fetch] 失败：${error.message}`);
  process.exit(1);
});
