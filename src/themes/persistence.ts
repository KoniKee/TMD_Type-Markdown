import type { ThemeDefinition } from './types';
import { builtinThemes } from './builtin';
import { themeRegistry } from './registry';
import { isValidThemeId, validateThemeRaw } from './validator';

const STORAGE_KEY = 'md-editor-custom-themes';

/** 内置主题 ID 集合（从 builtinThemes 派生，避免硬编码漂移） */
const BUILTIN_THEME_IDS: ReadonlySet<string> = new Set(builtinThemes.map((theme) => theme.id));

/** 将自定义主题列表保存到 localStorage */
export function persistCustomThemes(): void {
  const all = themeRegistry.getAll();
  // 内置主题永不写入自定义主题存储；非法 ID 也不持久化
  const custom = all.filter((t) => !BUILTIN_THEME_IDS.has(t.id) && isValidThemeId(t.id));

  try {
    // 只存 variables（可序列化数据），不存运行时引用
    const data = custom.map((t: ThemeDefinition) => ({
      id: t.id,
      name: t.name,
      group: t.group,
      variables: t.variables,
      preview: t.preview,
      description: t.description,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.warn('[ThemePersistence] 保存自定义主题失败:', e);
  }
}

/**
 * 从 localStorage 恢复并注册所有自定义主题。
 * 复用与导入完全一致的 validateThemeRaw 校验器：
 * - 非法 JSON/非数组数据直接清理；
 * - 非法/未知变量、非法 ID/name/group 的条目跳过；
 * - 与内置主题 ID 冲突的条目跳过，绝不覆盖内置主题；
 * - 与已注册主题（含存储内重复条目）冲突的条目跳过，不静默覆盖；
 * - 有非法条目被跳过时回写清理后的存储。
 */
export function restoreCustomThemes(): void {
  let parsed: unknown;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    parsed = JSON.parse(raw);
  } catch (e) {
    console.warn('[ThemePersistence] 恢复自定义主题失败，清除损坏的数据:', e);
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    return;
  }

  if (!Array.isArray(parsed)) {
    console.warn('[ThemePersistence] 自定义主题数据不是数组，已清除');
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    return;
  }

  let skipped = false;

  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      skipped = true;
      continue;
    }

    const candidate = item as Record<string, unknown>;
    const id = candidate.id;
    if (typeof id !== 'string' || !isValidThemeId(id)) {
      skipped = true;
      console.warn('[ThemePersistence] 跳过主题 ID 不合法的自定义主题');
      continue;
    }

    // 内置主题受保护：即使内置主题尚未注册，也不允许自定义条目占用内置 ID
    if (BUILTIN_THEME_IDS.has(id)) {
      skipped = true;
      console.warn(`[ThemePersistence] 跳过与内置主题冲突的自定义主题: ${id}`);
      continue;
    }

    // 存储内重复 ID 或与当前注册表已有主题冲突时跳过
    if (themeRegistry.has(id)) {
      skipped = true;
      console.warn(`[ThemePersistence] 跳过重复主题 ID 的自定义主题: ${id}`);
      continue;
    }

    // 与导入路径复用同一套严格校验器
    const result = validateThemeRaw(candidate, id);
    if (!result.success) {
      skipped = true;
      console.warn(`[ThemePersistence] 跳过不合法的自定义主题 "${id}": ${result.error}`);
      continue;
    }

    if (!themeRegistry.register(result.theme)) {
      skipped = true;
    }
  }

  if (skipped) {
    try {
      persistCustomThemes();
    } catch (e) {
      console.warn('[ThemePersistence] 清理非法自定义主题数据失败:', e);
    }
  }
}
