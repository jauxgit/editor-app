// MarkEdit 外置插件：MD 语法快捷插入（v2，所见即所得与源码双模式）
// 菜单与快捷键统一走 window.markeditAPI.editor，不直接依赖 CM6 编辑器实例。

function getEditor() {
  return window.markeditAPI?.editor ?? null
}

function runCommand(method, ...args) {
  const editor = getEditor()
  if (!editor || typeof editor[method] !== 'function') return false
  return editor[method](...args) !== false
}

const keyboardBindings = [
  // ── 行内样式 ──
  { key: 'Mod-b', run: () => runCommand('toggleBold') },
  { key: 'Mod-i', run: () => runCommand('toggleItalic') },
  { key: 'Mod-`', run: () => runCommand('toggleInlineCode') },

  // ── 标题 ──
  { key: 'Mod-1', run: () => runCommand('setHeading', 1) },
  { key: 'Mod-2', run: () => runCommand('setHeading', 2) },
  { key: 'Mod-3', run: () => runCommand('setHeading', 3) },
  { key: 'Mod-4', run: () => runCommand('setHeading', 4) },
  { key: 'Mod-5', run: () => runCommand('setHeading', 5) },
  { key: 'Mod-6', run: () => runCommand('setHeading', 6) },

  // ── 块级 ──
  { key: 'Mod-Shift-c', run: () => runCommand('insertCodeBlock') },
  { key: 'Mod-Shift-l', run: () => runCommand('insertLink') },
  { key: 'Mod-Shift-i', run: () => runCommand('insertImage') },

  // ── 列表 / 引用 / 分隔线 ──
  { key: 'Mod-Shift--', run: () => runCommand('toggleBulletList') },
  { key: 'Mod-Shift-1', run: () => runCommand('toggleOrderedList') },
  { key: 'Mod->', run: () => runCommand('toggleBlockquote') },
  { key: 'Mod-Shift-x', run: () => runCommand('insertHorizontalRule') },
]

export default {
  id: 'md-syntax',
  name: 'Markdown Syntax',
  version: '2.0.0',
  description: '所见即所得与源码双模式：右键菜单与快捷键插入 Markdown 基础语法',

  // 模式无关的快捷键，由双编辑内核统一转发
  keybindings: keyboardBindings,

  contextMenuItems: [
    // ── 标题 ──
    { id: 'md-syntax.h1', label: 'Heading 1', shortcut: 'Mod+1', action: () => runCommand('setHeading', 1) },
    { id: 'md-syntax.h2', label: 'Heading 2', shortcut: 'Mod+2', action: () => runCommand('setHeading', 2) },
    { id: 'md-syntax.h3', label: 'Heading 3', shortcut: 'Mod+3', action: () => runCommand('setHeading', 3) },
    { id: 'md-syntax.h4', label: 'Heading 4', shortcut: 'Mod+4', action: () => runCommand('setHeading', 4) },
    { id: 'md-syntax.h5', label: 'Heading 5', shortcut: 'Mod+5', action: () => runCommand('setHeading', 5) },
    { id: 'md-syntax.h6', label: 'Heading 6', shortcut: 'Mod+6', action: () => runCommand('setHeading', 6) },

    { id: 'md-syntax.div1', divider: true },

    // ── 行内样式 ──
    { id: 'md-syntax.bold', label: 'Bold', shortcut: 'Mod+B', action: () => runCommand('toggleBold') },
    { id: 'md-syntax.italic', label: 'Italic', shortcut: 'Mod+I', action: () => runCommand('toggleItalic') },
    { id: 'md-syntax.code', label: 'Inline Code', shortcut: 'Mod+`', action: () => runCommand('toggleInlineCode') },

    { id: 'md-syntax.div2', divider: true },

    // ── 块级 ──
    { id: 'md-syntax.code-block', label: 'Code Block', shortcut: 'Mod+Shift+C', action: () => runCommand('insertCodeBlock') },
    { id: 'md-syntax.link', label: 'Link', shortcut: 'Mod+Shift+L', action: () => runCommand('insertLink') },
    { id: 'md-syntax.image', label: 'Image', shortcut: 'Mod+Shift+I', action: () => runCommand('insertImage') },

    { id: 'md-syntax.div3', divider: true },

    // ── 列表 / 引用 / 分隔线 ──
    { id: 'md-syntax.ul', label: 'Bullet List', shortcut: 'Mod+Shift+-', action: () => runCommand('toggleBulletList') },
    { id: 'md-syntax.ol', label: 'Numbered List', shortcut: 'Mod+Shift+1', action: () => runCommand('toggleOrderedList') },
    { id: 'md-syntax.quote', label: 'Blockquote', shortcut: 'Mod+>', action: () => runCommand('toggleBlockquote') },
    { id: 'md-syntax.hr', label: 'Horizontal Rule', shortcut: 'Mod+Shift+X', action: () => runCommand('insertHorizontalRule') },
  ],
}
