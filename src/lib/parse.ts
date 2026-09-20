import type { BoardKey, LinkItem, Project, Status } from './types';

/** 日期标题：`### 2026 年 9 月 19 号添加`（空格可有可无） */
const DATE_HEADING_RE = /^#{2,4}\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*号/;
/** 作者标题：`#### littlePig-zzf - [Github](https://...)` */
const AUTHOR_HEADING_RE = /^####\s+(.+?)\s*$/;
/** 项目条目：`* :white_check_mark: [名称](链接)：描述` */
const ITEM_RE = /^\s*\*\s+/;
/** Markdown 链接（URL 内部允许出现一层小括号） */
const LINK_RE = /\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)/g;
/** 尾部的附加链接：` - [更多介绍](https://...)` */
const TAIL_LINK_RE = /\s+[-–—]\s+\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)\s*$/;
const HR_RE = /^-{3,}$/;

const STATUS_BY_EMOJI: Record<string, Status> = {
  white_check_mark: 'online',
  heavy_check_mark: 'online',
  ballot_box_with_check: 'online',
  rocket: 'online',
  clock8: 'wip',
  clock: 'wip',
  construction: 'wip',
  hammer_and_wrench: 'wip',
  x: 'dead',
  heavy_multiplication_x: 'dead',
  skull: 'dead',
};

const pad2 = (n: string) => (n.length === 1 ? `0${n}` : n);

/** 项目名哈希 → 色相，保证同一项目每次构建配色一致 */
function hashHue(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 360;
}

/** 去掉行内 Markdown 标记，只保留可读文本 */
function cleanInline(input: string): string {
  return input
    .replace(/\[([^\]]*)\]\(((?:[^()]|\([^()]*\))*)\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectStatus(head: string): Status {
  const match = /:\s*([a-z0-9_+-]+)\s*:/i.exec(head);
  if (match) {
    const status = STATUS_BY_EMOJI[match[1].toLowerCase()];
    if (status) return status;
  }
  return 'online';
}

function extractLinks(text: string): LinkItem[] {
  const links: LinkItem[] = [];
  LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LINK_RE.exec(text)) !== null) {
    const url = match[2].trim();
    if (!url) continue;
    const label = cleanInline(match[1]);
    links.push({ label: label || '链接', url });
  }
  return links;
}

function parseAuthorHeading(raw: string): { name: string; links: LinkItem[] } {
  let firstIndex = -1;
  LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LINK_RE.exec(raw)) !== null) {
    if (firstIndex < 0) firstIndex = match.index;
  }
  let name = (firstIndex >= 0 ? raw.slice(0, firstIndex) : raw).trim();
  name = name
    .replace(/^[-–—\s]+/, '')
    .replace(/[\s,，、;；*]+$/, '')
    .replace(/[-–—]\s*$/, '')
    .replace(/\s*[-–—]\s*(Github|GitHub|博客|网站|主页|推特|X)$/i, '')
    .trim();
  return { name: name || '匿名开发者', links: extractLinks(raw) };
}

interface ItemContext {
  board: BoardKey;
  date: string;
  dateLabel: string;
  author: string;
  authorLinks: LinkItem[];
  seq: number;
}

function parseItem(line: string, ctx: ItemContext): Project | null {
  const body = line.replace(ITEM_RE, '').trim();
  LINK_RE.lastIndex = 0;
  const first = LINK_RE.exec(body);
  if (!first) return null;

  const name = cleanInline(first[1]);
  const url = first[2].trim();
  if (!name || !url) return null;

  const status = detectStatus(body.slice(0, first.index));
  let rest = body.slice(first.index + first[0].length);

  // 附加链接只从尾部剥离，避免误伤描述中间的内联链接
  const extraLinks: LinkItem[] = [];
  for (;;) {
    const tail = TAIL_LINK_RE.exec(rest);
    if (!tail) break;
    extraLinks.unshift({ label: cleanInline(tail[1]) || '链接', url: tail[2].trim() });
    rest = rest.slice(0, tail.index);
  }

  const desc = cleanInline(rest.replace(/^\s*[：:]\s*/, ''));

  return {
    id: `${ctx.board}-${ctx.seq}`,
    name,
    url,
    desc,
    status,
    date: ctx.date,
    dateLabel: ctx.dateLabel,
    author: ctx.author,
    authorLinks: ctx.authorLinks,
    extraLinks,
    hue: hashHue(name),
  };
}

/**
 * 单遍线性扫描 Markdown → 结构化项目列表。
 * 总量约 800KB，纯字符串处理，实测 < 100ms，且不依赖任何 markdown 解析库。
 */
export function parseBoard(markdown: string, board: BoardKey): Project[] {
  const projects: Project[] = [];
  const lines = markdown.split(/\r?\n/);

  let started = false; // 出现第一个日期标题后才开始收集，跳过文件头部说明
  let inComment = false;
  let date = '';
  let dateLabel = '';
  let author = '';
  let authorLinks: LinkItem[] = [];
  let seq = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (inComment) {
      if (line.includes('-->')) inComment = false;
      continue;
    }
    if (line.startsWith('<!--')) {
      if (!line.includes('-->')) inComment = true;
      continue;
    }

    const dateMatch = DATE_HEADING_RE.exec(line);
    if (dateMatch) {
      started = true;
      const [, y, m, d] = dateMatch;
      date = `${y}-${pad2(m)}-${pad2(d)}`;
      dateLabel = `${y} 年 ${Number(m)} 月 ${Number(d)} 号`;
      author = '';
      authorLinks = [];
      continue;
    }

    if (!started) continue;
    if (HR_RE.test(line)) continue;

    const authorMatch = AUTHOR_HEADING_RE.exec(line);
    if (authorMatch) {
      const parsed = parseAuthorHeading(authorMatch[1]);
      author = parsed.name;
      authorLinks = parsed.links;
      continue;
    }

    if (ITEM_RE.test(line) && line.includes('](')) {
      seq += 1;
      const project = parseItem(line, {
        board,
        date,
        dateLabel,
        author,
        authorLinks,
        seq,
      });
      if (project) projects.push(project);
    }
  }

  // 统一按日期倒序（文件本身已是倒序，此处兜底排序不稳定的情况）
  projects.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
  return projects;
}

export const STATUS_LABEL: Record<Status, string> = {
  online: '已上线',
  wip: '开发中',
  dead: '已停止',
};
