import { keymap } from '@codemirror/view'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { getActiveEditorView } from './lib/commands'
import { getActiveEditorAdapter } from './lib/editorAdapter'
import { createPluginEditorAPI } from './lib/pluginApi'

// 暴露插件 API 到 window，第三方插件可通过 window.markeditAPI 访问
const markeditAPI = {
  getActiveEditorView,
  /** 创建 CM6 键盘快捷键扩展（keymap.of 的包装） */
  keymapOf: (bindings: Parameters<typeof keymap.of>[0]) => keymap.of(bindings),
  /** 双模式统一活动编辑器适配器 */
  getActiveEditor: getActiveEditorAdapter,
  /** 模式无关的统一编辑 API */
  editor: createPluginEditorAPI(),
}
;(window as Window & { markeditAPI?: typeof markeditAPI }).markeditAPI = markeditAPI

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
