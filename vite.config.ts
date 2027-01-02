import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf-8'))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      treeshake: {
        // 预览引擎仅通过懒加载 chunk 实际调用；声明无副作用后，入口 markdown.ts 的
        // 兼容 re-export 会被完整 tree-shake，不产生对引擎 chunk 的静态 side-effect import
        moduleSideEffects: [
          { test: /src[\\/]lib[\\/]markdownEngine\.ts$/, sideEffects: false },
        ],
      },
      output: {
        // 首屏稳定依赖单独成块；@codemirror/lang-* 等动态 import 保持独立懒加载 chunk。
        // 配合上方 moduleSideEffects 声明，入口 markdown.ts 的兼容 re-export 被完整
        // tree-shake，markdown-engine（unified / highlight.js）仅在打开预览时加载。
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 40,
            },
            {
              name: 'codemirror-core',
              priority: 30,
              test: /node_modules[\\/]@codemirror[\\/](state|view|language|commands|search|autocomplete)[\\/]|node_modules[\\/]@lezer[\\/](common|highlight|lr)[\\/]|node_modules[\\/](crelt|style-mod|w3c-keyname)[\\/]/,
            },
            {
              name: 'codemirror-markdown',
              priority: 25,
              // 仅 Markdown 编辑器自身的语言包进入此块；HTML/CSS/JS 移出到独立 chunk
              test: /node_modules[\\/]@codemirror[\\/]lang-markdown[\\/]|node_modules[\\/]@lezer[\\/]markdown[\\/]/,
            },
            {
              name: 'codemirror-embedded-langs',
              priority: 26,
              // @codemirror/lang-markdown 静态依赖 lang-html/css/javascript，优先级需高于
              // codemirror-markdown 才能从递归依赖中拆出，避免混入同一块
              test: /node_modules[\\/]@codemirror[\\/]lang-(html|css|javascript)[\\/]|node_modules[\\/]@lezer[\\/](html|css|javascript)[\\/]/,
            },
            {
              name: 'app-shared',
              priority: 20,
              // 首屏与懒加载预览共享的轻量模块：显式归入 app-shared，避免被 markdown-engine
              // 依赖递归吸收后反过来把引擎 chunk 变成入口的静态依赖
              test: /src[\\/](lib[\\/](commands|editorAdapter|editorFonts|editorThemes|i18n|pathUtils|pluginApi|pluginRegistry|urlSafety|highlightThemes|rehype-code-labels|rehype-toc)|stores[\\/]editorStore)\.ts$|node_modules[\\/](zustand|rehype-slug|github-slugger|hast-util-heading-rank|hast-util-to-string|unist-util-[^\\/]+)[\\/]/,
            },
            {
              name: 'highlight-core',
              priority: 16,
              test: /node_modules[\\/]highlight\.js[\\/](lib|es)[\\/]core\.js$/,
            },
            {
              name: 'tiptap-wysiwyg',
              priority: 15,
              // TipTap/ProseMirror 富文本内核仅由懒加载的所见即所得编辑器引用；
              // 与 mdast 序列化拆开，避免单个按需块超过 500 kB
              test: /node_modules[\\/](@tiptap[\\/]|prosemirror-|orderedmap[\\/]|rope-sequence[\\/]|linkifyjs[\\/]|fast-equals[\\/])/,
            },
            {
              name: 'markdown-mdast',
              priority: 14,
              // mdast 序列化及其轻量工具仅由所见即所得编辑器按需加载，
              // 与 TipTap 内核拆分后仍保持首屏与源码模式零负担
              test: /node_modules[\\/](remark-stringify[\\/]|mdast-util-to-markdown[\\/]|mdast-util-to-string[\\/]|mdast-util-phrasing[\\/]|longest-streak[\\/]|zwitch[\\/]|decode-named-character-reference[\\/]|micromark-util-(?:character|classify-character|decode-string|decode-numeric-character-reference)[\\/]|character-entities[^\\/]*[\\/])/,
            },
            {
              name: 'export-docx',
              priority: 15,
              // Word (.docx) 导出引擎仅在用户点击「导出 Word」时动态加载，不进入首屏包
              test: /node_modules[\\/]docx[\\/]/,
            },
            {
              name: 'markdown-engine',
              priority: 10,
              test: /src[\\/]lib[\\/]markdownEngine\.ts$/,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
  },
})
