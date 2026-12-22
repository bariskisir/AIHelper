export const APP_LOCALES = ['en', 'tr', 'de', 'fr', 'pt', 'zh', 'es', 'ru', 'ja', 'ko'] as const
export const THEME_MODES = ['system', 'light', 'dark'] as const
export const RESOLVED_THEMES = ['light', 'dark'] as const
export const NAVBAR_POSITIONS = ['left', 'top'] as const
export const ACCENT_COLORS = [
  'default',
  'orange',
  'bark',
  'sage',
  'olive',
  'viridian',
  'prussian-green',
  'blue',
  'purple',
  'magenta',
  'red',
] as const
export const PAGE_ZOOM_LIMITS = { min: 0.5, max: 2, step: 0.1, default: 1 } as const
export const WINDOW_OPACITY_LIMITS = { min: 0.1, max: 1, step: 0.1, default: 1 } as const
export const SIDEBAR_WIDTH_LIMITS = { min: 180, max: 420, default: 232 } as const
export const TIME_FORMATS = ['24-hour', '12-hour'] as const
export const TRAY_ICON_PRESETS = ['default', 'bluetooth', 'weather'] as const
export const SESSION_FORMATS = ['txt', 'json'] as const
export const LOG_LEVELS = ['error', 'warn', 'info', 'debug', 'verbose'] as const
export const SCAN_MODES = ['text', 'image'] as const
export const AI_PROVIDER_TYPES = ['chatgpt', 'openai'] as const
export const SYSTEM_AI_PROVIDER_IDS = ['chatgpt', 'openrouter', 'deepseek'] as const
export const THINKING_LEVELS = [
  'off',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
  'persistent',
] as const
export const THINKING_LEVEL_MAX_LENGTH = 100
export const isKnownThinkingLevel = (value: string): value is (typeof THINKING_LEVELS)[number] =>
  (THINKING_LEVELS as readonly string[]).includes(value)
export const VERBOSITY_LEVELS = ['low', 'medium', 'high'] as const
export const SERVICE_TIERS = ['normal', 'fast'] as const
export const SHORTCUT_ACTIONS = ['scan-text', 'scan-image', 'repeat-text', 'repeat-image'] as const
