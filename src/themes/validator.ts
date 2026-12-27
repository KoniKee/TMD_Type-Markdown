import type { ThemeDefinition, ThemeVariables, ThemeImportResult, ThemeGroup } from './types';
import { REQUIRED_TOP_KEYS, REQUIRED_VARIABLES } from './types';

/** 主题 ID 最大长度 */
export const MAX_THEME_ID_LENGTH = 64;
/** 主题名称最大长度 */
export const MAX_THEME_NAME_LENGTH = 80;
/** 单个 CSS 变量值最大长度 */
export const MAX_THEME_VARIABLE_LENGTH = 300;

/**
 * 所有合法 CSS 变量名的运行时白名单（唯一来源）。
 * 与 ThemeVariables 接口逐项同步：satisfies 禁止添加类型外的键，
 * 下方类型断言禁止遗漏接口中的键，任何漂移都会在 tsc 阶段报错。
 */
export const THEME_VARIABLE_KEYS = [
  // 主色调
  'primary-50', 'primary-100', 'primary-200', 'primary-300', 'primary-400',
  'primary-500', 'primary-600', 'primary-700', 'primary-800', 'primary-900',
  // 强调色
  'accent-50', 'accent-100', 'accent-200', 'accent-300', 'accent-400',
  'accent-500', 'accent-600', 'accent-700', 'accent-800',
  // 语义色
  'success-500', 'success-600', 'warning-500', 'warning-600', 'error-500', 'error-600',
  // 编辑器
  'editor-bg', 'editor-surface', 'editor-text', 'editor-text-secondary', 'editor-text-muted',
  'editor-border', 'editor-border-focus', 'editor-code-bg', 'editor-heading', 'editor-link',
  'editor-accent', 'editor-quote-bg', 'editor-selection',
  // 侧边栏
  'sidebar-bg', 'sidebar-surface', 'sidebar-text', 'sidebar-text-muted',
  'sidebar-hover', 'sidebar-active', 'sidebar-border',
  // 工具栏
  'toolbar-bg', 'toolbar-hover', 'toolbar-active',
  // 标签栏
  'tab-bg', 'tab-active-bg', 'tab-inactive-bg', 'tab-hover-bg', 'tab-border', 'tab-active-indicator',
  // 标题栏
  'titlebar-bg',
  // 状态栏
  'statusbar-bg', 'statusbar-text',
  // 阴影
  'shadow-sm', 'shadow-md', 'shadow-lg',
  // 圆角
  'radius-sm', 'radius-md', 'radius-lg', 'radius-xl',
  // 过渡
  'transition-fast', 'transition-normal', 'transition-slow',
  // 语法高亮 (hljs)
  'hljs-comment', 'hljs-keyword', 'hljs-string', 'hljs-attr', 'hljs-number', 'hljs-title',
  'hljs-function', 'hljs-params', 'hljs-variable', 'hljs-class', 'hljs-meta', 'hljs-deletion',
  'hljs-regexp', 'hljs-selector-class', 'hljs-selector-id', 'hljs-link', 'hljs-addition',
  'hljs-built_in', 'hljs-literal', 'hljs-type', 'hljs-symbol', 'hljs-bullet',
  // 代码
  'code-inline-bg', 'code-inline-text', 'code-block-bg', 'code-block-container-bg', 'code-block-text',
  // 滚动条
  'scrollbar-track', 'scrollbar-thumb',
  // Markdown Alert
  'alert-note-border', 'alert-note-bg', 'alert-note-text',
  'alert-tip-border', 'alert-tip-bg', 'alert-tip-text',
  'alert-important-border', 'alert-important-bg', 'alert-important-text',
  'alert-warning-border', 'alert-warning-bg', 'alert-warning-text',
  'alert-caution-border', 'alert-caution-bg', 'alert-caution-text',
] as const satisfies readonly (keyof ThemeVariables)[];

type MissingThemeVariableKey = Exclude<keyof ThemeVariables, (typeof THEME_VARIABLE_KEYS)[number]>;
type ExtraThemeVariableKey = Exclude<(typeof THEME_VARIABLE_KEYS)[number], keyof ThemeVariables>;
const _assertThemeVariableKeys: [MissingThemeVariableKey, ExtraThemeVariableKey] extends [never, never]
  ? true
  : never = true;
void _assertThemeVariableKeys;

const THEME_VARIABLE_KEY_SET: ReadonlySet<string> = new Set<string>(THEME_VARIABLE_KEYS);

export type ThemeVariableKind = 'color' | 'length' | 'shadow' | 'transition';

/** 数字：支持整数、小数与 .5 这类写法 */
const NUMBER_SOURCE = '(?:\\d+(?:\\.\\d+)?|\\.\\d+)';

/** 颜色：仅允许 #hex、rgb()/rgba()/hsl()/hsla() 与少量安全关键字 */
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const COLOR_KEYWORD_RE = /^(?:transparent|inherit|initial|unset|revert|currentcolor)$/i;

// 逗号语法：rgb(59, 130, 246) / rgba(59, 130, 246, 0.08) / hsl(210, 50%, 40%)
const COMMA_COLOR_SOURCE =
  `(?:rgb|rgba|hsl|hsla)\\(\\s*${NUMBER_SOURCE}%?\\s*,\\s*${NUMBER_SOURCE}%?\\s*,\\s*${NUMBER_SOURCE}%?` +
  `(?:\\s*,\\s*${NUMBER_SOURCE}%?)?\\s*\\)`;
// 空格/斜杠语法：rgb(0 0 0 / 0.05) / hsl(210 50% 40% / 0.5)
const SPACE_COLOR_SOURCE =
  `(?:rgb|rgba|hsl|hsla)\\(\\s*${NUMBER_SOURCE}%?\\s+${NUMBER_SOURCE}%?\\s+${NUMBER_SOURCE}%?` +
  `(?:\\s*\\/\\s*${NUMBER_SOURCE}%?)?\\s*\\)`;
const COLOR_FUNCTION_SOURCE = `(?:${COMMA_COLOR_SOURCE}|${SPACE_COLOR_SOURCE})`;
const COLOR_FUNCTION_RE = new RegExp(`^(?:${COLOR_FUNCTION_SOURCE})$`, 'i');

const HEX_COLOR_SOURCE = '#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})';
const COLOR_SOURCE =
  `(?:${HEX_COLOR_SOURCE}|${COLOR_FUNCTION_SOURCE}|transparent|inherit|initial|unset|revert|currentcolor)`;

/** 长度：0 或带常见单位的非负长度（圆角等） */
const LENGTH_SOURCE = `(?:0|${NUMBER_SOURCE}(?:px|rem|em|%|vh|vw|vmin|vmax|pt|ch|ex))`;
const LENGTH_RE = new RegExp(`^${LENGTH_SOURCE}$`, 'i');

/** 阴影中的长度允许负值（如 -1px） */
const SHADOW_LENGTH_SOURCE = `(?:0|-?${NUMBER_SOURCE}(?:px|rem|em))`;
const SHADOW_COLOR_SOURCE =
  `(?:${HEX_COLOR_SOURCE}|${COLOR_FUNCTION_SOURCE}|transparent|inherit|currentcolor)`;
// 单个阴影：可选 inset、可选前置颜色、2~4 个长度、可选颜色
const SHADOW_GROUP_SOURCE =
  `(?:inset\\s+)?(?:${SHADOW_COLOR_SOURCE}\\s+)?${SHADOW_LENGTH_SOURCE}` +
  `(?:\\s+${SHADOW_LENGTH_SOURCE}){1,3}(?:\\s+${SHADOW_COLOR_SOURCE})?`;
const SHADOW_RE = new RegExp(
  `^(?:none|inherit|initial|unset|revert|${SHADOW_GROUP_SOURCE}(?:\\s*,\\s*${SHADOW_GROUP_SOURCE})*)$`,
  'i'
);

/** 过渡：一个或两个时间值 + 缓动关键字 / cubic-bezier() / steps() */
const TIME_SOURCE = `${NUMBER_SOURCE}(?:ms|s)`;
const TIMING_FUNCTION_SOURCE =
  `(?:linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end|` +
  `cubic-bezier\\(\\s*-?${NUMBER_SOURCE}\\s*,\\s*-?${NUMBER_SOURCE}\\s*,\\s*-?${NUMBER_SOURCE}\\s*,\\s*-?${NUMBER_SOURCE}\\s*\\)|` +
  `steps\\(\\s*[1-9]\\d*(?:\\s*,\\s*(?:start|end|jump-start|jump-end|jump-none|jump-both))?\\s*\\))`;
const TRANSITION_RE = new RegExp(
  `^(?:${TIME_SOURCE}\\s+${TIMING_FUNCTION_SOURCE}(?:\\s+${TIME_SOURCE})?|${TIME_SOURCE})$`,
  'i'
);

/** 控制字符（换行、回车、制表符等）一律禁止 */
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/** 值字符白名单：仅 ASCII 字母数字、空格及少量无害标点 */
const ALLOWED_VALUE_CHARS_RE = /^[A-Za-z0-9#%(),.\/\s-]+$/;

/** 显式禁止的注入字符与危险片段（大小写不敏感） */
const FORBIDDEN_VALUE_FRAGMENT_RE =
  /(;|\{|\}|\/\*|\*\/|`|<|>|'|"|\\|@|!|url\s*\(|expression\s*\(|javascript\s*:)/i;

/** 主题显示名称中禁止的字符/片段：控制字符、HTML/CSS 语法字符与注释闭合标记 */
const FORBIDDEN_THEME_NAME_RE =
  /[\u0000-\u001f\u007f{};<>"'`\\]|\/\*|\*\/|javascript\s*:|expression\s*\(|url\s*\(/i;

const VARIABLE_FORMAT_HINTS: Record<ThemeVariableKind, string> = {
  color: '需为 #hex、rgb()/rgba()、hsl()/hsla() 或 transparent/inherit 等合法颜色关键字',
  length: '需为 0 或带单位的非负长度（如 4px、0.5rem）',
  shadow: '需为 none 或合法阴影（长度 + 可选颜色，多个阴影用逗号分隔）',
  transition: '需为时间 + 缓动函数（如 150ms ease）',
};

type ValueTextResult = { ok: true; value: string } | { ok: false; error: string };
type ValueValidationResult = { valid: true; value: string } | { valid: false; error: string };

/** 根据变量名判断值类别（所有非阴影/过渡/圆角变量均为颜色） */
export function getThemeVariableKind(key: string): ThemeVariableKind {
  if (key.startsWith('shadow-')) return 'shadow';
  if (key.startsWith('transition-')) return 'transition';
  if (key.startsWith('radius-')) return 'length';
  return 'color';
}

function describeKey(key: string): string {
  const preview = key.length > 80 ? `${key.slice(0, 80)}…` : key;
  return JSON.stringify(preview);
}

/** 通用字符串清洗与注入字符检查（变量值与预览颜色共用） */
function normalizeSafeValue(rawValue: unknown): ValueTextResult {
  if (typeof rawValue !== 'string') {
    return { ok: false, error: '必须是字符串' };
  }
  const value = rawValue.trim();
  if (!value) {
    return { ok: false, error: '值不能为空' };
  }
  if (value.length > MAX_THEME_VARIABLE_LENGTH) {
    return { ok: false, error: `值长度不能超过 ${MAX_THEME_VARIABLE_LENGTH} 个字符` };
  }
  if (CONTROL_CHARS_RE.test(value)) {
    return { ok: false, error: '值不能包含换行、制表符或其他控制字符' };
  }
  if (FORBIDDEN_VALUE_FRAGMENT_RE.test(value)) {
    return { ok: false, error: '值包含不允许的字符或片段' };
  }
  if (!ALLOWED_VALUE_CHARS_RE.test(value)) {
    return { ok: false, error: '值包含不允许的字符' };
  }
  return { ok: true, value };
}

function isColorValue(value: string): boolean {
  return HEX_COLOR_RE.test(value) || COLOR_KEYWORD_RE.test(value) || COLOR_FUNCTION_RE.test(value);
}

function validateColorValue(rawValue: unknown): ValueTextResult {
  const checked = normalizeSafeValue(rawValue);
  if (!checked.ok) return checked;
  if (!isColorValue(checked.value)) {
    return { ok: false, error: VARIABLE_FORMAT_HINTS.color };
  }
  return checked;
}

function isVariableValueFormatValid(kind: ThemeVariableKind, value: string): boolean {
  switch (kind) {
    case 'color':
      return isColorValue(value);
    case 'length':
      return LENGTH_RE.test(value);
    case 'shadow':
      return SHADOW_RE.test(value);
    case 'transition':
      return TRANSITION_RE.test(value);
    default:
      return false;
  }
}

/**
 * 校验单个 CSS 变量的键和值。
 * 变量名必须在白名单内；值必须为字符串、非空、长度受限，并通过分类格式白名单。
 */
export function validateThemeVariableValue(key: string, rawValue: unknown): ValueValidationResult {
  if (!THEME_VARIABLE_KEY_SET.has(key)) {
    return { valid: false, error: `不允许的变量名: ${describeKey(key)}` };
  }
  if (typeof rawValue !== 'string') {
    return { valid: false, error: `变量 ${key} 的值必须是字符串` };
  }
  const checked = normalizeSafeValue(rawValue);
  if (!checked.ok) {
    return { valid: false, error: `变量 ${key} 的${checked.error}` };
  }
  const kind = getThemeVariableKind(key);
  if (!isVariableValueFormatValid(kind, checked.value)) {
    return {
      valid: false,
      error: `变量 ${key} 的值格式不合法：${VARIABLE_FORMAT_HINTS[kind]}`,
    };
  }
  return { valid: true, value: checked.value };
}

/**
 * 验证 YAML 解析后的原始对象是否为合法的主题定义。
 * 返回 { success, theme } 或 { success, error }。
 */
export function validateThemeRaw(raw: unknown, id?: string): ThemeImportResult {
  // 1. 必须是普通对象
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { success: false, error: '主题定义必须是一个对象' };
  }
  const record = raw as Record<string, unknown>;

  // 2. 检查顶层字段
  for (const key of REQUIRED_TOP_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      return { success: false, error: `缺少必需字段: ${key}` };
    }
  }

  // 3. name：非空字符串、长度受限、不含控制字符
  if (typeof record.name !== 'string') {
    return { success: false, error: '主题名称(name)必须是字符串' };
  }
  const name = record.name.trim();
  if (!name) {
    return { success: false, error: '主题名称(name)不能为空' };
  }
  if (name.length > MAX_THEME_NAME_LENGTH) {
    return { success: false, error: `主题名称(name)长度不能超过 ${MAX_THEME_NAME_LENGTH} 个字符` };
  }
  if (FORBIDDEN_THEME_NAME_RE.test(name)) {
    return { success: false, error: '主题名称(name)包含不允许的字符或片段' };
  }

  // 4. group
  const group = record.group;
  if (group !== 'light' && group !== 'dark') {
    return { success: false, error: '主题分组(group)必须是 "light" 或 "dark"' };
  }

  // 5. id：优先使用传入的 id，其次使用原始对象中的 id，否则从 name 生成；全部必须符合 ASCII ID 规则
  let themeId: string;
  if (id !== undefined) {
    if (typeof id !== 'string' || !isValidThemeId(id)) {
      return { success: false, error: invalidThemeIdError('主题 ID(id)') };
    }
    themeId = id;
  } else if (record.id !== undefined) {
    if (typeof record.id !== 'string' || !isValidThemeId(record.id)) {
      return { success: false, error: invalidThemeIdError('主题 ID(id)') };
    }
    themeId = record.id;
  } else {
    themeId = generateId(name);
    if (!isValidThemeId(themeId)) {
      return { success: false, error: invalidThemeIdError('自动生成的主题 ID') };
    }
  }

  // 6. variables 必须是普通对象
  const rawVariables = record.variables;
  if (!rawVariables || typeof rawVariables !== 'object' || Array.isArray(rawVariables)) {
    return { success: false, error: '主题变量(variables)必须是一个对象' };
  }
  const rawVars = rawVariables as Record<string, unknown>;

  // 7. 变量键白名单：未知键直接拒绝，不静默放行
  for (const key of Object.keys(rawVars)) {
    if (!THEME_VARIABLE_KEY_SET.has(key)) {
      return { success: false, error: `包含不允许的 CSS 变量名: ${describeKey(key)}` };
    }
  }

  // 8. 检查必需变量
  const missingVars = REQUIRED_VARIABLES.filter(
    (variable) =>
      !Object.prototype.hasOwnProperty.call(rawVars, variable) ||
      rawVars[variable] === undefined ||
      rawVars[variable] === null
  );
  if (missingVars.length > 0) {
    return {
      success: false,
      error: `缺少必需的 CSS 变量: ${missingVars.join(', ')}`,
    };
  }

  // 9. 逐项校验变量值，仅保留白名单键和已校验的值
  const variables: Partial<Record<keyof ThemeVariables, string>> = {};
  for (const key of THEME_VARIABLE_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(rawVars, key)) continue;
    const rawValue = rawVars[key];
    if (rawValue === undefined) continue;

    const checked = validateThemeVariableValue(key, rawValue);
    if (!checked.valid) {
      return { success: false, error: checked.error };
    }
    variables[key] = checked.value;
  }

  // 10. preview：至多 3 个合法颜色
  let preview: string[] | undefined;
  if (Array.isArray(record.preview) && record.preview.length > 0) {
    const colors: string[] = [];
    for (const item of record.preview.slice(0, 3)) {
      if (typeof item !== 'string') {
        return { success: false, error: '预览颜色(preview)必须是颜色字符串数组' };
      }
      const checked = validateColorValue(item);
      if (!checked.ok) {
        return { success: false, error: `预览颜色(preview)格式不合法：${checked.error}` };
      }
      colors.push(checked.value);
    }
    preview = colors;
  }

  // 11. description：仅接受字符串
  const description = typeof record.description === 'string' ? record.description.trim() : undefined;

  const theme: ThemeDefinition = {
    id: themeId,
    name,
    group: group as ThemeGroup,
    variables: variables as ThemeVariables,
    preview,
    description,
  };

  return { success: true, theme };
}

/** 将名称/字符串规范化为合法 ASCII 主题 ID 的基础部分 */
function normalizeThemeIdBase(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_THEME_ID_LENGTH)
    .replace(/-+$/g, '');
}

/**
 * 从名称生成 ID：转小写，非 ASCII 字母数字替换为连字符并规范化。
 * 始终返回满足 isValidThemeId 的 ASCII ID。
 */
export function generateId(name: string): string {
  const base = normalizeThemeIdBase(typeof name === 'string' ? name : '');
  return base || 'custom-theme';
}

/**
 * 验证主题 ID 是否合法：仅允许小写字母、数字、连字符，且以字母或数字开头。
 */
export function isValidThemeId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= MAX_THEME_ID_LENGTH &&
    /^[a-z0-9][a-z0-9-]*$/.test(id)
  );
}

function invalidThemeIdError(field: string): string {
  return `${field} 不合法：仅允许小写英文字母、数字和连字符，必须以字母或数字开头，且长度不超过 ${MAX_THEME_ID_LENGTH} 个字符`;
}
