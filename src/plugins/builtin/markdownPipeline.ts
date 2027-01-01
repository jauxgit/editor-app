import rehypeSlug from 'rehype-slug';
import type { Plugin } from 'unified';
import type { MarkEditPlugin } from '../../lib/pluginRegistry';
import { rehypeCodeLabels, rehypeMarkExplicitLanguage } from '../../lib/rehype-code-labels';
import { rehypeToc } from '../../lib/rehype-toc';

/**
 * 内置 Markdown 管线：锚点、TOC、显式语言标记与代码块标签。
 * GFM（remark-gfm）与代码高亮（rehypeCachedHighlight）由懒加载的预览端按需注入，
 * 避免 remark-gfm / highlight.js / lowlight 被内置插件注册链路带入首屏同步包。
 */
export function markdownPipelinePlugin(): MarkEditPlugin {
  return {
    id: 'core.markdown-pipeline',
    name: 'Markdown Pipeline',
    description: 'Provides a default remark/rehype pipeline for Markdown processing',
    version: '1.0.0',
    remarkPlugins: [],
    rehypePlugins: [
      [rehypeSlug as unknown as Plugin],
      [rehypeToc as unknown as Plugin],
      [rehypeMarkExplicitLanguage as unknown as Plugin],
      [rehypeCodeLabels as unknown as Plugin],
    ],
  };
}
