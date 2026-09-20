export type BoardKey = 'main' | 'programmer' | 'game' | 'archive';

/** 项目状态：已上线 / 开发中 / 已关闭或缺乏维护 */
export type Status = 'online' | 'wip' | 'dead';

export interface LinkItem {
  label: string;
  url: string;
}

export interface Project {
  id: string;
  name: string;
  url: string;
  desc: string;
  status: Status;
  /** ISO 日期，如 2026-09-19；缺失时为空串 */
  date: string;
  /** 展示用日期，如 2026 年 9 月 19 号 */
  dateLabel: string;
  author: string;
  authorLinks: LinkItem[];
  extraLinks: LinkItem[];
  /** 0-359，由项目名哈希生成，用于卡片主色 */
  hue: number;
}

export interface Board {
  key: BoardKey;
  tab: string;
  title: string;
  subtitle: string;
  sourceUrl: string;
  projects: Project[];
  total: number;
  authors: number;
  latestDate: string;
  boardList: BoardMeta[];
}

export interface BoardMeta {
  key: BoardKey;
  tab: string;
  title: string;
  total: number;
}
