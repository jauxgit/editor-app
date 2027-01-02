import type { Language, LanguageSupport } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { useEffect, useReducer } from 'react';
import type { Plugin } from 'unified';
import type { Command } from './commands';

/** 惰性语言加载器：首次需要时才动态 import 对应语言包 */
export interface LazyLanguageLoader {
  /** 共享缓存键：同一插件内相同 key 只创建一次 LanguageSupport 实例 */
  key: string;
  load: () => Promise<LanguageSupport>;
}

/** 模式无关的插件快捷键（key 形如 Mod-b / Mod-Shift-- / Mod->） */
export interface PluginKeybinding {
  key: string;
  run: () => boolean | void;
}

export interface MarkEditPlugin {
  id: string;
  name: string;
  description?: string;
  version: string;

  /** CM6 扩展 */
  extensions?: Extension | Extension[];

  /** 命令面板命令 */
  commands?: Command[];

  /** 代码块语言支持 */
  codeLanguages?: Record<string, LanguageSupport>;

  /** 文件扩展名 → 全文件语言支持（如 .java → java()） */
  fileExtensions?: Record<string, LanguageSupport>;

  /** 惰性代码块语言加载器（按需动态 import，避免进入首屏包） */
  codeLanguageLoaders?: Record<string, LazyLanguageLoader>;

  /** 惰性文件扩展名语言加载器（按需动态 import，避免进入首屏包） */
  fileExtensionLoaders?: Record<string, LazyLanguageLoader>;

  /** remark/rehype 管线插件 */
  remarkPlugins?: [Plugin, unknown?][];
  rehypePlugins?: [Plugin, unknown?][];

  /** 生命周期 */
  activate?: () => void | Promise<void>;
  deactivate?: () => void | Promise<void>;

  /** 编辑区右键菜单项 */
  contextMenuItems?: ContextMenuItem[];

  /** 双模式通用快捷键（WYSIWYG 与源码模式均生效） */
  keybindings?: PluginKeybinding[];
}

/** 右键菜单项定义 */
export interface ContextMenuItem {
  id: string;
  /** 分隔线项可省略 label */
  label?: string;
  /** 菜单分隔线 */
  divider?: boolean;
  /** 快捷键提示文本 */
  shortcut?: string;
  /** 点击执行 */
  action?: () => void;
}

export class PluginRegistry {
  private plugins = new Map<string, MarkEditPlugin>();
  private activeIds = new Set<string>();
  private builtinIds = new Set<string>();
  private listeners = new Set<() => void>();
  private _version = 0;
  private externalLoadToken = 0;
  private languageCache = new Map<string, LanguageSupport>();
  private languagePromises = new Map<string, Promise<LanguageSupport | null>>();

  get version() {
    return this._version;
  }

  private notify() {
    for (const fn of this.listeners) fn();
  }

  private changed() {
    this._version++;
    this.notify();
  }

  register(plugin: MarkEditPlugin, builtin = false) {
    this.plugins.set(plugin.id, plugin);
    this.activeIds.add(plugin.id);
    if (builtin) this.builtinIds.add(plugin.id);
    this.changed();
  }

  /**
   * 注册外置插件：未禁用时先 await activate 再加入 activeIds；
   * 已禁用则只注册不激活，避免「未激活却被 deactivate」。
   */
  async registerExternal(plugin: MarkEditPlugin, disabled = false): Promise<void> {
    this.plugins.set(plugin.id, plugin);
    this.activeIds.delete(plugin.id);
    try {
      if (!disabled) {
        await plugin.activate?.();
        this.activeIds.add(plugin.id);
      }
    } catch (err) {
      console.error(`[plugin] activate failed for ${plugin.id}:`, err);
    }
    this.changed();
  }

  unregister(id: string) {
    this.clearLanguageCache(id);
    this.plugins.delete(id);
    this.activeIds.delete(id);
    this.changed();
  }

  /** 清除某插件命名空间下的已缓存语言包与在途加载记录 */
  private clearLanguageCache(pluginId: string) {
    const prefix = `${pluginId}:`;
    for (const key of [...this.languageCache.keys()]) {
      if (key.startsWith(prefix)) this.languageCache.delete(key);
    }
    for (const key of [...this.languagePromises.keys()]) {
      if (key.startsWith(prefix)) this.languagePromises.delete(key);
    }
  }

  get(id: string): MarkEditPlugin | undefined {
    return this.plugins.get(id);
  }

  has(id: string): boolean {
    return this.plugins.has(id);
  }

  async activate(id: string) {
    const p = this.plugins.get(id);
    if (!p || this.activeIds.has(id)) return;
    await p.activate?.();
    this.activeIds.add(id);
    this.changed();
  }

  async deactivate(id: string) {
    const p = this.plugins.get(id);
    if (!p || !this.activeIds.has(id)) return;
    await p.deactivate?.();
    this.activeIds.delete(id);
    this.changed();
  }

  isActive(id: string): boolean {
    return this.activeIds.has(id);
  }

  /** 收集所有激活插件的 CM6 扩展（扁平化） */
  getAllExtensions(): Extension[] {
    const result: Extension[] = [];
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (p?.extensions) {
        const exts = Array.isArray(p.extensions) ? p.extensions : [p.extensions];
        result.push(...exts);
      }
    }
    return result;
  }

  /** 收集所有激活插件的命令 */
  getAllCommands(): Command[] {
    const result: Command[] = [];
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (p?.commands) result.push(...p.commands);
    }
    return result;
  }

  /** 合并所有激活插件的 codeLanguages（后者覆盖前者） */
  getCodeLanguages(): Record<string, LanguageSupport> {
    const result: Record<string, LanguageSupport> = {};
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (!p) continue;
      if (p.codeLanguages) Object.assign(result, p.codeLanguages);
      if (p.codeLanguageLoaders) {
        for (const [name, loader] of Object.entries(p.codeLanguageLoaders)) {
          const lang = this.languageCache.get(`${p.id}:${loader.key}`);
          if (lang) result[name] = lang;
        }
      }
    }
    return result;
  }

  /** 构建 getCodeParser 函数供 @codemirror/lang-markdown 使用 */
  getCodeParser(): (info: string) => Language | null {
    const langs = this.getCodeLanguages();
    return (info: string): Language | null => {
      const lang = langs[info];
      return lang?.language ?? null;
    };
  }

  /** 合并所有激活插件的 fileExtensions（后者覆盖前者） */
  getFileExtensions(): Record<string, LanguageSupport> {
    const result: Record<string, LanguageSupport> = {};
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (!p) continue;
      if (p.fileExtensions) Object.assign(result, p.fileExtensions);
      if (p.fileExtensionLoaders) {
        for (const [ext, loader] of Object.entries(p.fileExtensionLoaders)) {
          const lang = this.languageCache.get(`${p.id}:${loader.key}`);
          if (lang) result[ext] = lang;
        }
      }
    }
    return result;
  }

  /** 根据文件路径查找对应的全文件 LanguageSupport，无匹配返回 null */
  getFileLanguage(path: string): LanguageSupport | null {
    const ext = fileExtensionOf(path);
    if (!ext) return null;
    const map = this.getFileExtensions();
    return map[ext] ?? null;
  }

  /** 通知语言包已加载完成（触发编辑器 Compartment 热更新） */
  notifyLanguageLoaded() {
    this.changed();
  }

  private loadLanguage(
    plugin: MarkEditPlugin,
    loader: LazyLanguageLoader,
  ): Promise<LanguageSupport | null> {
    const key = `${plugin.id}:${loader.key}`;
    const cached = this.languageCache.get(key);
    if (cached) return Promise.resolve(cached);
    const pending = this.languagePromises.get(key);
    if (pending) return pending;
    const promise = loader
      .load()
      .then((lang) => {
        // 插件被注销/重载清空缓存后，旧的在途加载不得回写过期语言包
        if (this.languagePromises.get(key) !== promise) return lang;
        this.languageCache.set(key, lang);
        this.notifyLanguageLoaded();
        return lang;
      })
      .catch((err) => {
        console.error(`[plugin] failed to load language ${key}:`, err);
        return null;
      })
      .finally(() => {
        if (this.languagePromises.get(key) === promise) this.languagePromises.delete(key);
      });
    this.languagePromises.set(key, promise);
    return promise;
  }

  /** 该文件扩展名是否注册了惰性语言加载器 */
  hasFileLanguageLoader(path: string): boolean {
    const ext = fileExtensionOf(path);
    if (!ext) return false;
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (p?.fileExtensionLoaders?.[ext]) return true;
    }
    return false;
  }

  /** 按文件路径异步加载代码语言（已加载或不存在时返回当前结果） */
  async ensureFileLanguage(path: string): Promise<LanguageSupport | null> {
    const loaded = this.getFileLanguage(path);
    if (loaded) return loaded;
    const ext = fileExtensionOf(path);
    if (!ext) return null;
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      const loader = p?.fileExtensionLoaders?.[ext];
      if (p && loader) {
        const lang = await this.loadLanguage(p, loader);
        if (lang) return lang;
      }
    }
    return null;
  }

  /** 按名称异步加载代码块语言（Markdown 围栏语言按需点亮） */
  async ensureCodeLanguages(names: Iterable<string>): Promise<void> {
    const wanted = new Set<string>();
    for (const name of names) {
      const key = String(name).toLowerCase();
      if (key) wanted.add(key);
    }
    if (wanted.size === 0) return;
    const pending: Promise<LanguageSupport | null>[] = [];
    const scheduled = new Set<string>();
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (!p) continue;
      for (const name of wanted) {
        if (p.codeLanguages?.[name]) continue;
        const loader = p.codeLanguageLoaders?.[name];
        if (!loader) continue;
        const key = `${p.id}:${loader.key}`;
        if (this.languageCache.has(key) || scheduled.has(key)) continue;
        scheduled.add(key);
        pending.push(this.loadLanguage(p, loader));
      }
    }
    if (pending.length > 0) await Promise.all(pending);
  }

  /** 收集所有激活插件的 remark 插件 */
  getRemarkPlugins(): [Plugin, unknown?][] {
    const result: [Plugin, unknown?][] = [];
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (p?.remarkPlugins) result.push(...p.remarkPlugins);
    }
    return result;
  }

  /** 收集所有激活插件注册的右键菜单项 */
  getContextMenuItems(): ContextMenuItem[] {
    const result: ContextMenuItem[] = [];
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (p?.contextMenuItems) result.push(...p.contextMenuItems);
    }
    return result;
  }

  /** 收集所有激活插件的双模式快捷键 */
  getKeybindings(): PluginKeybinding[] {
    const result: PluginKeybinding[] = [];
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (p?.keybindings) result.push(...p.keybindings);
    }
    return result;
  }

  /** 收集所有激活插件的 rehype 插件 */
  getRehypePlugins(): [Plugin, unknown?][] {
    const result: [Plugin, unknown?][] = [];
    for (const id of this.activeIds) {
      const p = this.plugins.get(id);
      if (p?.rehypePlugins) result.push(...p.rehypePlugins);
    }
    return result;
  }

  /** 清除并重新加载所有外置插件 */
  async reloadExternal() {
    // 先逐个反激活外置插件（单个失败不阻断其他插件卸载）
    const externalIds: string[] = [];
    for (const [id] of this.plugins) {
      if (!this.builtinIds.has(id)) {
        externalIds.push(id);
      }
    }
    for (const id of externalIds) {
      const p = this.plugins.get(id);
      if (p && this.activeIds.has(id)) {
        try {
          await p.deactivate?.();
        } catch (err) {
          console.error(`[plugin] deactivate failed for ${id}:`, err);
        }
      }
    }
    for (const id of externalIds) {
      this.clearLanguageCache(id);
      this.activeIds.delete(id);
      this.plugins.delete(id);
    }
    // 递增令牌使动态 import URL 变化，绕过 ESM 模块缓存
    this.externalLoadToken++;
    this.changed();
    await this.scanExternal();
  }

  /** React 订阅：注册表变更时通知组件重渲染。返回取消订阅函数 */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** 列出所有已注册插件（供管理 UI 使用） */
  listAll(): {
    id: string;
    name: string;
    version: string;
    description?: string;
    active: boolean;
  }[] {
    const result: {
      id: string;
      name: string;
      version: string;
      description?: string;
      active: boolean;
    }[] = [];
    for (const [id, p] of this.plugins) {
      result.push({
        id,
        name: p.name,
        version: p.version,
        description: p.description,
        active: this.activeIds.has(id),
      });
    }
    return result;
  }

  /** 扫描并加载外置插件（动态 import ESM 模块） */
  async scanExternal() {
    if (!window.electronAPI) return;
    const manifests = await window.electronAPI.scanPlugins();
    const disabledIds = this.getDisabledPluginIds();
    for (const m of manifests) {
      if (this.has(m.id)) continue; // 不覆盖已有插件（含内置）
      try {
        // 附带递增 ?v= 参数绕过 ESM 缓存；完整协议 URL 保证 dev/production 走同一协议处理器
        const mod = await import(
          /* @vite-ignore */ `markedit://plugins/${m.id}/${m.entry}?v=${this.externalLoadToken}`
        );
        if (mod.default) {
          await this.registerExternal(
            {
              ...mod.default,
              id: m.id,
              name: m.name || mod.default.name || m.id,
              version: m.version || mod.default.version || '0.0.0',
              description: m.description || mod.default.description,
            },
            disabledIds.has(m.id),
          );
        }
      } catch (e) {
        console.error(`[plugin] failed to load ${m.id}:`, e);
      }
    }
  }

  private getDisabledPluginIds(): Set<string> {
    try {
      const raw = localStorage.getItem('markedit-settings');
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      const list = parsed?.state?.disabledPlugins;
      return Array.isArray(list) ? new Set(list as string[]) : new Set();
    } catch {
      return new Set();
    }
  }
}

export const pluginRegistry = new PluginRegistry();

const SHIFTED_SYMBOLS = new Set([
  '~', '!', '@', '#', '$', '%', '^', '&', '*', '(', ')', '_', '+',
  '{', '}', '|', ':', '"', '<', '>', '?',
]);

const CODE_BY_KEY: Record<string, string> = {
  '-': 'Minus',
  '=': 'Equal',
  '`': 'Backquote',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  '>': 'Period',
};

interface ParsedKeybinding {
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

function parseKeybinding(bindingKey: string): ParsedKeybinding {
  const parts = bindingKey.split('-');
  const parsed: ParsedKeybinding = {
    mod: false,
    ctrl: false,
    meta: false,
    shift: false,
    alt: false,
    key: '',
  };
  let index = 0;
  while (index < parts.length - 1) {
    const token = parts[index].toLowerCase();
    if (token === 'mod') parsed.mod = true;
    else if (token === 'ctrl' || token === 'control') parsed.ctrl = true;
    else if (token === 'cmd' || token === 'meta') parsed.meta = true;
    else if (token === 'shift') parsed.shift = true;
    else if (token === 'alt' || token === 'option') parsed.alt = true;
    else break;
    index++;
  }
  // 剩余部分整体作为按键：支持 Mod-Shift--（key 为 -）与 Mod->（key 为 >）
  parsed.key = parts.slice(index).join('-');
  return parsed;
}

function matchesEventKey(
  event: Pick<KeyboardEvent, 'key' | 'code'>,
  key: string,
  explicitShift: boolean,
): boolean {
  if (!key) return false;
  const lowerKey = key.toLowerCase();
  const eventKey = (event.key || '').toLowerCase();
  const isSingle = key.length === 1;

  if (isSingle && /[a-z0-9]/.test(lowerKey)) {
    if (eventKey === lowerKey) return true;
    const code = /[a-z]/.test(lowerKey)
      ? `Key${lowerKey.toUpperCase()}`
      : `Digit${lowerKey}`;
    return event.code === code;
  }

  if (eventKey === lowerKey) return true;

  // 显式 Shift + 基础键：如 Shift+Minus 的 event.key 为 '_'，需按物理键回退匹配
  if (explicitShift && CODE_BY_KEY[key] && event.code === CODE_BY_KEY[key]) return true;
  return false;
}

/** 判断键盘事件是否匹配插件的平台无关快捷键描述 */
export function matchPluginKeybinding(
  event: KeyboardEvent,
  bindingKey: string,
  isMac: boolean,
): boolean {
  const parsed = parseKeybinding(bindingKey);
  if (!parsed.key) return false;

  let wantCtrl = parsed.ctrl;
  let wantMeta = parsed.meta;
  if (parsed.mod) {
    if (isMac) wantMeta = true;
    else wantCtrl = true;
  }

  if (event.ctrlKey !== wantCtrl) return false;
  if (event.metaKey !== wantMeta) return false;
  if (event.altKey !== parsed.alt) return false;

  const isShiftedSymbol = parsed.key.length === 1 && SHIFTED_SYMBOLS.has(parsed.key);
  const shiftExpected = parsed.shift || isShiftedSymbol;
  if (!(isShiftedSymbol && !parsed.shift)) {
    if (event.shiftKey !== shiftExpected) return false;
  }

  return matchesEventKey(event, parsed.key, parsed.shift);
}

/**
 * 在插件绑定列表中按顺序消费快捷键：
 * 组合态直接忽略；绑定返回 false 时继续尝试后续同键绑定；返回 void/true 视为已消费。
 */
export function runPluginKeybindings(
  event: KeyboardEvent,
  bindings: PluginKeybinding[],
  isMac: boolean,
): boolean {
  if (event.isComposing || event.keyCode === 229) return false;
  for (const binding of bindings) {
    if (!matchPluginKeybinding(event, binding.key, isMac)) continue;
    if (binding.run() !== false) return true;
  }
  return false;
}

function fileExtensionOf(path: string): string | null {
  const dot = path.lastIndexOf('.');
  if (dot < 0) return null;
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (dot < slash) return null;
  return path.slice(dot).toLowerCase();
}

/** React hook：订阅插件注册表变更 */
export function usePlugins(): PluginRegistry {
  const [, forceUpdate] = useReducer((x) => x + 1, 0);
  useEffect(() => pluginRegistry.subscribe(forceUpdate), []);
  return pluginRegistry;
}
