import type { ThemeDefinition, ThemeVariables } from './types';
import {
  MAX_THEME_ID_LENGTH,
  generateId,
  isValidThemeId,
  validateThemeRaw,
  validateThemeVariableValue,
} from './validator';

/**
 * 将主题定义生成为 CSS 字符串（:root 级别变量 + .dark 类）。
 * 生成的 CSS 会注入到 document 中。
 *
 * 安全约定：
 * - 生成前必须通过 validateThemeRaw 完整校验（变量键白名单、值格式、name、id）；
 * - CSS 注释仅使用已校验的 ASCII id，不写入 name；
 * - 每个变量键值拼接前再次经过白名单校验，确保无法逃逸规则块。
 */
export function generateThemeCss(theme: ThemeDefinition): string {
  const validation = validateThemeRaw(theme, theme?.id);
  if (!validation.success) {
    throw new Error(`无法生成主题 CSS：${validation.error}`);
  }

  const safeTheme = validation.theme;
  const varLines = generateVariableDeclarations(safeTheme.variables);

  // 1. 注释只包含已校验的 ASCII ID，避免 name 中的 */ 等字符闭合注释
  let css = `/* Theme: ${safeTheme.id} */\n`;

  // 2. data-theme 属性选择器 — id 已通过 isValidThemeId，不含引号/括号/换行
  css += `[data-theme="${safeTheme.id}"] {\n${varLines}}\n\n`;

  // 3. 如果是 dark 主题，同时生成 .dark 类，确保 Tailwind dark: 前缀生效
  if (safeTheme.group === 'dark') {
    css += `.dark {\n${varLines}}\n`;
  }

  return css;
}

/**
 * 生成变量声明字符串（缩进后）。
 * 对每个键值再次执行白名单校验，任何非法项直接抛错，绝不透传。
 */
function generateVariableDeclarations(variables: ThemeVariables): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(variables)) {
    if (value === undefined || value === null) continue;
    const checked = validateThemeVariableValue(key, value);
    if (!checked.valid) {
      throw new Error(`无法生成主题 CSS：${checked.error}`);
    }
    lines.push(`  --${key}: ${checked.value};`);
  }
  return lines.join('\n');
}

/**
 * 为自定义主题生成真正唯一的合法 ASCII ID：
 * 基础 ID 合法且未被占用时直接使用；冲突时循环尝试 -2、-3… 直到 isTaken 返回 false。
 * 不使用时间戳或随机数，避免同毫秒/随机碰撞。
 */
export function generateUniqueId(base: string, isTaken: (id: string) => boolean = () => false): string {
  const normalizedBase = isValidThemeId(base) ? base : generateId(base);
  if (!isTaken(normalizedBase)) return normalizedBase;

  for (let suffix = 2; ; suffix += 1) {
    const suffixText = `-${suffix}`;
    const maxBaseLength = Math.max(1, MAX_THEME_ID_LENGTH - suffixText.length);
    const trimmedBase = normalizedBase.slice(0, maxBaseLength).replace(/-+$/g, '') || 'theme';
    const candidate = `${trimmedBase}${suffixText}`;
    if (isValidThemeId(candidate) && !isTaken(candidate)) {
      return candidate;
    }
  }
}
