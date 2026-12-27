/**
 * TMD Type-Markdown 主题系统
 *
 * 特性：
 * - 支持从 YAML 文件导入自定义主题
 * - 运行时 CSS 变量注入
 * - 内置 8 个主题（天青、晨光、琥珀、霜华、墨夜、星云、极光、紫藤）
 * - 完整的主题验证
 */

import { builtinThemes } from './builtin';

export { themeRegistry, isBuiltinThemeId } from './registry';
export { importThemeFromYaml, importThemeFromFile, parseThemeYaml, filenameToId } from './yamlLoader';
export { validateThemeRaw, isValidThemeId, THEME_VARIABLE_KEYS } from './validator';
export { generateThemeCss } from './cssGenerator';
export { builtinThemes } from './builtin';

export type {
  ThemeDefinition,
  ThemeVariables,
  ThemeGroup,
  ThemeMeta,
  ThemeImportResult,
  CssVariableValue,
} from './types';

export { REQUIRED_VARIABLES } from './types';

/** 内置主题 ID 列表（从内置主题定义派生，避免硬编码漂移） */
export const BUILTIN_THEME_IDS: readonly string[] = builtinThemes.map((theme) => theme.id);
