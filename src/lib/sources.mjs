/**
 * 数据源定义：Astro（src/lib/data.ts）与构建脚本（scripts/fetch-data.mjs）共用同一份配置。
 */
export const PROJ_URL = 'https://github.com/stardust1900/indiecn';
export const REPO_URL = 'https://github.com/1c7/chinese-independent-developer';
export const REPO_BRANCH = 'master';
export const BASE_URL = `https://raw.githubusercontent.com/1c7/chinese-independent-developer/${REPO_BRANCH}/`;

export const SOURCES = [
  {
    key: 'main',
    tab: '主版面',
    title: '中国独立开发者项目列表',
    subtitle: '打开即用的网站 / App / 桌面应用，来自 1c7/chinese-independent-developer 主版面',
    remote: 'README.md',
    file: 'README.md',
  },
  {
    key: 'programmer',
    tab: '程序员版面',
    title: '程序员版面',
    subtitle: '面向会敲命令行的开发者：开源项目、CLI 工具、库与脚手架',
    remote: '.github/pages/README-Programmer-Edition.md',
    file: 'README-Programmer-Edition.md',
  },
  {
    key: 'game',
    tab: '游戏版面',
    title: '游戏版面',
    subtitle: '独立开发者做的游戏，以及围绕游戏的工具与资料站',
    remote: '.github/pages/README-Game.md',
    file: 'README-Game.md',
  },
  {
    key: 'archive',
    tab: '存档版面',
    title: '2018 ~ 2023 存档',
    subtitle: '因 GitHub README 渲染限制单独存档的早期项目',
    remote: '.github/pages/README-Archive.md',
    file: 'README-Archive.md',
  },
];

export const BOARD_ORDER = SOURCES.map((s) => s.key);
