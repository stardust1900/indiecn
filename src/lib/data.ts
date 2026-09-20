import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBoard } from './parse';
import type { Board, BoardKey, BoardMeta } from './types';
import { BOARD_ORDER, REPO_URL, SOURCES } from './sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE_DIR = path.join(ROOT, '.cache');
const SNAPSHOT_DIR = path.join(ROOT, 'src', 'data', 'snapshot');

function readText(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function loadMarkdown(file: string): string {
  const cached = readText(path.join(CACHE_DIR, file));
  if (cached) return cached;
  const snapshot = readText(path.join(SNAPSHOT_DIR, file));
  if (snapshot) return snapshot;
  throw new Error(
    `缺少数据文件 ${file}：请先执行 npm run fetch（或 node scripts/fetch-data.mjs）拉取数据`,
  );
}

function buildBoards(): Record<BoardKey, Board> {
  const raw = SOURCES.map((source) => ({
    source,
    projects: parseBoard(loadMarkdown(source.file), source.key),
  }));

  const boardList: BoardMeta[] = raw.map(({ source, projects }) => ({
    key: source.key,
    tab: source.tab,
    title: source.title,
    total: projects.length,
  }));

  const boards = {} as Record<BoardKey, Board>;
  for (const { source, projects } of raw) {
    const authors = new Set<string>();
    let latestDate = '';
    for (const project of projects) {
      if (project.author) authors.add(project.author.toLowerCase());
      if (project.date && project.date > latestDate) latestDate = project.date;
    }
    boards[source.key] = {
      key: source.key,
      tab: source.tab,
      title: source.title,
      subtitle: source.subtitle,
      sourceUrl: `${REPO_URL}/blob/master/${source.remote}`,
      projects,
      total: projects.length,
      authors: authors.size,
      latestDate,
      boardList,
    };
  }
  return boards;
}

let boardsCache: Record<BoardKey, Board> | null = null;

/** 构建期只解析一次，4 个页面共享 */
export function getBoards(): Record<BoardKey, Board> {
  if (!boardsCache) boardsCache = buildBoards();
  return boardsCache;
}

export function getBoard(key: BoardKey): Board {
  return getBoards()[key];
}

export function getBoardOrder(): BoardKey[] {
  return BOARD_ORDER;
}
