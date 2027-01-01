import type { LanguageSupport } from '@codemirror/language';
import type { LazyLanguageLoader, MarkEditPlugin } from '../../lib/pluginRegistry';

/**
 * 13 个 CM6 语言包全部改为惰性动态 import：
 * 首次启动（纯 Markdown 源码模式）不会把它们同步打入首屏入口包，
 * 打开对应代码文件或 Markdown 围栏语言时再按需加载并复用单例。
 */
function loader(
  key: string,
  load: () => Promise<LanguageSupport>,
): LazyLanguageLoader {
  return { key, load };
}

export function codeLanguagesPlugin(): MarkEditPlugin {
  const js = loader('js', () => import('@codemirror/lang-javascript').then((m) => m.javascript()));
  const jsx = loader('jsx', () =>
    import('@codemirror/lang-javascript').then((m) => m.javascript({ jsx: true })),
  );
  const ts = loader('ts', () =>
    import('@codemirror/lang-javascript').then((m) => m.javascript({ typescript: true })),
  );
  const tsx = loader('tsx', () =>
    import('@codemirror/lang-javascript').then((m) =>
      m.javascript({ typescript: true, jsx: true }),
    ),
  );
  const py = loader('py', () => import('@codemirror/lang-python').then((m) => m.python()));
  const json = loader('json', () => import('@codemirror/lang-json').then((m) => m.json()));
  const css = loader('css', () => import('@codemirror/lang-css').then((m) => m.css()));
  const html = loader('html', () => import('@codemirror/lang-html').then((m) => m.html()));
  const java = loader('java', () => import('@codemirror/lang-java').then((m) => m.java()));
  const cpp = loader('cpp', () => import('@codemirror/lang-cpp').then((m) => m.cpp()));
  const go = loader('go', () => import('@codemirror/lang-go').then((m) => m.go()));
  const rust = loader('rust', () => import('@codemirror/lang-rust').then((m) => m.rust()));
  const php = loader('php', () => import('@codemirror/lang-php').then((m) => m.php()));
  const sql = loader('sql', () => import('@codemirror/lang-sql').then((m) => m.sql()));
  const xml = loader('xml', () => import('@codemirror/lang-xml').then((m) => m.xml()));
  const yaml = loader('yaml', () => import('@codemirror/lang-yaml').then((m) => m.yaml()));

  return {
    id: 'core.code-languages',
    name: 'Code Block Languages',
    description: 'Provides language support for code blocks',
    version: '1.0.0',
    codeLanguageLoaders: {
      javascript: js,
      js,
      jsx,
      typescript: ts,
      ts,
      tsx,
      python: py,
      py,
      json,
      css,
      html,
      java,
      cpp,
      c: cpp,
      'c++': cpp,
      go,
      rust,
      php,
      sql,
      xml,
      yaml,
      toml: yaml,
      csharp: java,
      'c#': java,
      kotlin: java,
      scala: java,
      swift: java,
      bash: js,
      sh: js,
    },
    fileExtensionLoaders: {
      '.js': js,
      '.mjs': js,
      '.cjs': js,
      '.jsx': jsx,
      '.ts': ts,
      '.mts': ts,
      '.cts': ts,
      '.tsx': tsx,
      '.py': py,
      '.json': json,
      '.css': css,
      '.html': html,
      '.htm': html,
      '.java': java,
      '.cs': java,
      '.cpp': cpp,
      '.c': cpp,
      '.h': cpp,
      '.hpp': cpp,
      '.go': go,
      '.rs': rust,
      '.php': php,
      '.sql': sql,
      '.xml': xml,
      '.yaml': yaml,
      '.yml': yaml,
      '.kt': java,
      '.kts': java,
      '.scala': java,
      '.swift': java,
      '.sh': js,
      '.bash': js,
    },
  };
}
