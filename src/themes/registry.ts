import type { ThemeDefinition, ThemeGroup } from './types';
import { builtinThemes } from './builtin';
import { generateThemeCss } from './cssGenerator';
import { isValidThemeId, validateThemeRaw } from './validator';

/** 内置主题 ID 集合（唯一来源：builtinThemes） */
const BUILTIN_THEME_IDS: ReadonlySet<string> = new Set(builtinThemes.map((theme) => theme.id));

/** 判断 ID 是否为内置主题 */
export function isBuiltinThemeId(id: string): boolean {
  return BUILTIN_THEME_IDS.has(id);
}

export interface RegisterThemeOptions {
  /**
   * 是否允许覆盖已存在的内置主题。
   * 仅启动时注册内置主题列表使用；导入/恢复等外部路径不得传入。
   */
  allowBuiltinOverwrite?: boolean;
}

/**
 * 主题注册表 — 管理所有内置和导入的主题。
 * 提供注册、查找、获取集合的能力。
 */
class ThemeRegistry {
  private themes = new Map<string, ThemeDefinition>();
  private styleElement: HTMLStyleElement | null = null;

  /**
   * 注册一个主题。
   * - 拒绝不合法的主题 ID 或未通过完整校验的主题定义；
   * - 默认保护内置主题，禁止自定义主题以相同 ID 覆盖内置主题；
   * - 只有显式 allowBuiltinOverwrite 才允许替换内置主题（启动注册内置主题时使用）。
   */
  register(theme: ThemeDefinition, options: RegisterThemeOptions = {}): boolean {
    if (!theme || typeof theme.id !== 'string' || !isValidThemeId(theme.id)) {
      console.warn('[ThemeRegistry] 拒绝注册：主题 ID 不合法');
      return false;
    }
    if (BUILTIN_THEME_IDS.has(theme.id) && !options.allowBuiltinOverwrite) {
      console.warn(`[ThemeRegistry] 拒绝覆盖内置主题: ${theme.id}`);
      return false;
    }
    // 深度防御：即使绕过导入/恢复路径直接调用 register，也必须通过完整主题校验
    const validation = validateThemeRaw(theme, theme.id);
    if (!validation.success) {
      console.warn(`[ThemeRegistry] 拒绝注册不合法的主题定义: ${validation.error}`);
      return false;
    }
    this.themes.set(theme.id, validation.theme);
    return true;
  }

  /** 批量注册主题。 */
  registerAll(themes: ThemeDefinition[], options: RegisterThemeOptions = {}): void {
    for (const theme of themes) {
      this.register(theme, options);
    }
  }

  /** 通过 ID 获取主题。 */
  get(id: string): ThemeDefinition | undefined {
    return this.themes.get(id);
  }

  /** 获取所有主题。 */
  getAll(): ThemeDefinition[] {
    return Array.from(this.themes.values());
  }

  /** 按分组获取主题。 */
  getByGroup(group: ThemeGroup): ThemeDefinition[] {
    return this.getAll().filter((t) => t.group === group);
  }

  /** 获取所有亮色主题。 */
  getLightThemes(): ThemeDefinition[] {
    return this.getByGroup('light');
  }

  /** 获取所有暗色主题。 */
  getDarkThemes(): ThemeDefinition[] {
    return this.getByGroup('dark');
  }

  /** 获取已注册的主题数量。 */
  get count(): number {
    return this.themes.size;
  }

  /** 检查主题是否已注册。 */
  has(id: string): boolean {
    return this.themes.has(id);
  }

  /** 移除一个主题。 */
  remove(id: string): boolean {
    return this.themes.delete(id);
  }

  private clearStyleElement(): void {
    if (this.styleElement) {
      this.styleElement.remove();
      this.styleElement = null;
    }
  }

  /** 应用指定主题 — 将主题 CSS 变量注入到 document 中。 */
  applyTheme(themeId: string): void {
    const theme = this.get(themeId);
    if (!theme) {
      console.warn(`[ThemeRegistry] 主题 "${themeId}" 未找到`);
      // 找不到主题时清理旧主题样式，避免残留上一个主题的变量
      this.clearStyleElement();
      return;
    }

    let css: string;
    try {
      // 生成器内部会完整校验主题；任何非法主题都会被拒绝注入
      css = generateThemeCss(theme);
    } catch (e) {
      const message = e instanceof Error ? e.message : '未知校验错误';
      console.warn(`[ThemeRegistry] 拒绝注入不合法的主题 "${themeId}": ${message}`);
      this.clearStyleElement();
      return;
    }

    // 移除旧的 style 元素
    this.clearStyleElement();

    this.styleElement = document.createElement('style');
    // theme.id 已由生成器校验为 ASCII 安全 ID
    this.styleElement.id = `theme-vars-${theme.id}`;
    this.styleElement.textContent = css;
    document.head.appendChild(this.styleElement);
  }

  /** 清理注册表 */
  clear(): void {
    this.themes.clear();
    this.clearStyleElement();
  }
}

/** 全局主题注册表单例 */
export const themeRegistry = new ThemeRegistry();
