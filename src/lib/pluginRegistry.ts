import type { Language, LanguageSupport } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { useEffect, useReducer } from 'react';
import type { Plugin } from 'unified';
import type { Command } from './commands';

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

  /** remark/rehype 管线插件 */
  remarkPlugins?: [Plugin, unknown?][];
  rehypePlugins?: [Plugin, unknown?][];

  /** 生命周期 */
  activate?: () => void | Promise<void>;
  deactivate?: () => void | Promise<void>;

  /** 编辑区右键菜单项 */
  contextMenuItems?: ContextMenuItem[];
}

/** 右键菜单项定义 */
export interface ContextMenuItem {
  id: string;
  label: string;
  /** 菜单分隔线 */
  divider?: boolean;
  /** 快捷键提示文本 */
  shortcut?: string;
  /** 点击执行 */
  action: () => void;
}

export class PluginRegistry {
  private plugins = new Map<string, MarkEditPlugin>();
  private activeIds = new Set<string>();
  private builtinIds = new Set<string>();
  private listeners = new Set<() => void>();
  private _version = 0;
  private externalLoadToken = 0;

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
    this.plugins.delete(id);
    this.activeIds.delete(id);
    this.changed();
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
      if (p?.codeLanguages) Object.assign(result, p.codeLanguages);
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
      if (p?.fileExtensions) Object.assign(result, p.fileExtensions);
    }
    return result;
  }

  /** 根据文件路径查找对应的全文件 LanguageSupport，无匹配返回 null */
  getFileLanguage(path: string): LanguageSupport | null {
    const ext = '.' + path.split('.').pop()?.toLowerCase();
    if (!ext || ext === '.') return null;
    const map = this.getFileExtensions();
    return map[ext] ?? null;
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

/** React hook：订阅插件注册表变更 */
export function usePlugins(): PluginRegistry {
  const [, forceUpdate] = useReducer((x) => x + 1, 0);
  useEffect(() => pluginRegistry.subscribe(forceUpdate), []);
  return pluginRegistry;
}
