import { defineConfig } from 'astro/config';

// 纯静态输出：构建时拉取数据，产物可直接部署到任意静态托管。
export default defineConfig({
  site: 'https://indie.local',
  output: 'static',
  devToolbar: { enabled: false },
  build: {
    inlineStylesheets: 'auto',
  },
  vite: {
    build: {
      // 数据量大、页面少，关闭 css code split 可让首屏样式一次性就位
      cssCodeSplit: false,
    },
  },
});
