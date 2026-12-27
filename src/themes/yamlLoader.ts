import * as yaml from 'js-yaml';
import { MAX_THEME_ID_LENGTH, validateThemeRaw } from './validator';
import { isBuiltinThemeId, themeRegistry } from './registry';
import { persistCustomThemes } from './persistence';
import { generateUniqueId } from './cssGenerator';
import type { ThemeImportResult } from './types';

export type { ThemeImportResult } from './types';

/**
 * 从 YAML 字符串解析并注册一个主题。
 * 如果 id 不提供，会从 name 或 YAML 内的 id 自动生成。
 * ID 冲突策略：与内置或任何已注册主题冲突时，生成真正唯一的新 ID（-2、-3…），
 * 绝不覆盖内置主题，也不静默覆盖已有自定义主题。
 * 返回导入结果（成功时包含最终使用的 theme.id）。
 */
export function importThemeFromYaml(yamlContent: string, id?: string): ThemeImportResult {
  if (typeof yamlContent !== 'string') {
    return { success: false, error: 'YAML 内容必须为字符串' };
  }

  let parsed: unknown;

  try {
    parsed = yaml.load(yamlContent);
  } catch (e) {
    const message = e instanceof Error ? e.message : '未知解析错误';
    return { success: false, error: `YAML 解析失败: ${message}` };
  }

  // YAML 解析为标量等情况
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { success: false, error: 'YAML 内容无效：需要一个对象格式的主题定义' };
  }

  const result = validateThemeRaw(parsed, id);
  if (!result.success) {
    return result;
  }

  // 统一冲突处理：内置 ID 即使尚未写入注册表也视为已占用
  result.theme.id = generateUniqueId(
    result.theme.id,
    (candidate) => isBuiltinThemeId(candidate) || themeRegistry.has(candidate)
  );

  if (!themeRegistry.register(result.theme)) {
    return { success: false, error: '主题注册失败：主题 ID 不合法或受到内置主题保护' };
  }

  persistCustomThemes();
  return result;
}

/**
 * 从 File 对象（浏览器）导入 YAML 主题
 */
export function importThemeFromFile(file: File): Promise<ThemeImportResult> {
  return new Promise((resolve) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      const content = e.target?.result;
      if (typeof content !== 'string') {
        resolve({ success: false, error: '无法读取文件内容' });
        return;
      }

      // 从文件名生成合法 ASCII ID；冲突会在 importThemeFromYaml 中继续唯一化
      const id = filenameToId(file.name);
      const result = importThemeFromYaml(content, id);
      resolve(result);
    };

    reader.onerror = () => {
      resolve({ success: false, error: '文件读取失败' });
    };

    reader.readAsText(file);
  });
}

/**
 * 从 YAML 文本读取并返回主题定义（不注册）。
 */
export function parseThemeYaml(yamlContent: string, id?: string): ThemeImportResult {
  if (typeof yamlContent !== 'string') {
    return { success: false, error: 'YAML 内容必须为字符串' };
  }

  let parsed: unknown;

  try {
    parsed = yaml.load(yamlContent);
  } catch (e) {
    const message = e instanceof Error ? e.message : '未知解析错误';
    return { success: false, error: `YAML 解析失败: ${message}` };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { success: false, error: 'YAML 内容无效' };
  }

  return validateThemeRaw(parsed, id);
}

/**
 * 从文件名生成合法 ASCII 主题 ID：小写，非字母数字替换为连字符并规范化。
 * 始终返回满足 isValidThemeId 的 ID（不会保留中文、引号、花括号等字符）。
 */
export function filenameToId(filename: string): string {
  const base = (typeof filename === 'string' ? filename : '')
    .replace(/\.(yaml|yml)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_THEME_ID_LENGTH)
    .replace(/-+$/g, '');
  return base || 'imported-theme';
}
