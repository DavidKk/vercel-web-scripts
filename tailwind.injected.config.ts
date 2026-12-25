import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Config } from 'tailwindcss'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * Strict `px`-only spacing scale for Shadow DOM components injected into third-party web pages.
 * Never emit `rem` units — host websites frequently override `html { font-size: 10px }` or `62.5%`.
 */
const PX_SPACING: Record<string, string> = {
  px: '1px',
  '0': '0px',
  '0.5': '2px',
  '1': '4px',
  '1.5': '6px',
  '2': '8px',
  '2.5': '10px',
  '3': '12px',
  '3.5': '14px',
  '4': '16px',
  '5': '20px',
  '6': '24px',
  '7': '28px',
  '8': '32px',
  '9': '36px',
  '10': '40px',
  '11': '44px',
  '12': '48px',
  '14': '56px',
  '16': '64px',
  '20': '80px',
  '24': '96px',
  '28': '112px',
  '32': '128px',
  '36': '144px',
  '40': '160px',
  '44': '176px',
  '48': '192px',
  '52': '208px',
  '56': '224px',
  '60': '240px',
  '64': '256px',
  '72': '288px',
  '80': '320px',
  '96': '384px',
}

/** Unified Magky semantic palette backed by `--mm-color-*` RGB triplets. */
export const mmPalette = {
  canvas: 'rgb(var(--mm-color-canvas) / <alpha-value>)',
  surface: 'rgb(var(--mm-color-surface) / <alpha-value>)',
  muted: 'rgb(var(--mm-color-muted) / <alpha-value>)',
  border: 'rgb(var(--mm-color-border) / <alpha-value>)',
  'border-light': 'rgb(var(--mm-color-border-light) / <alpha-value>)',
  accent: 'rgb(var(--mm-color-accent) / <alpha-value>)',
  'accent-hover': 'rgb(var(--mm-color-accent-hover) / <alpha-value>)',
  'accent-soft': 'rgb(var(--mm-color-accent-soft) / <alpha-value>)',
  magic: 'rgb(var(--mm-color-magic) / <alpha-value>)',
  'magic-soft': 'rgb(var(--mm-color-magic-soft) / <alpha-value>)',
  cyan: 'rgb(var(--mm-color-cyan) / <alpha-value>)',
  'cyan-soft': 'rgb(var(--mm-color-cyan-soft) / <alpha-value>)',
  ink: 'rgb(var(--mm-color-ink) / <alpha-value>)',
  secondary: 'rgb(var(--mm-color-secondary) / <alpha-value>)',
  'text-muted': 'rgb(var(--mm-color-text-muted) / <alpha-value>)',
  label: 'rgb(var(--mm-color-label) / <alpha-value>)',
  icon: 'rgb(var(--mm-color-icon) / <alpha-value>)',
  danger: 'rgb(var(--mm-color-danger) / <alpha-value>)',
  'danger-soft': 'rgb(var(--mm-color-danger-soft) / <alpha-value>)',
  warn: 'rgb(var(--mm-color-warn) / <alpha-value>)',
  'warn-hover': 'rgb(var(--mm-color-warn-hover) / <alpha-value>)',
  'warn-soft': 'rgb(var(--mm-color-warn-soft) / <alpha-value>)',
  success: 'rgb(var(--mm-color-success) / <alpha-value>)',
  'success-soft': 'rgb(var(--mm-color-success-soft) / <alpha-value>)',
} as const

export default {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: [
    path.join(__dirname, 'preset/src/ui/**/*.{ts,html,css}'),
    path.join(__dirname, 'shared/agent/**/*.{ts,tsx,css}'),
    path.join(__dirname, 'shared/ui/**/*.ts'),
    path.join(__dirname, 'shared/styles/**/*.css'),
    path.join(__dirname, 'extension/src/bridge/permission-modal.ts'),
  ],
  corePlugins: {
    preflight: false,
    container: false,
  },
  theme: {
    spacing: PX_SPACING,
    borderRadius: {
      none: '0px',
      sm: '4px',
      DEFAULT: '6px',
      md: '6px',
      lg: '8px',
      xl: '10px',
      '2xl': '12px',
      '3xl': '16px',
      full: '9999px',
    },
    fontSize: {
      xs: ['11px', { lineHeight: '1.4' }],
      sm: ['12px', { lineHeight: '1.45' }],
      base: ['13px', { lineHeight: '1.5' }],
      lg: ['15px', { lineHeight: '1.35' }],
      xl: ['16px', { lineHeight: '1.35' }],
      'mm-page': ['15px', { lineHeight: '1.35' }],
      'mm-title': ['14px', { lineHeight: '1.35' }],
      'mm-body': ['13px', { lineHeight: '1.5' }],
      'mm-ui': ['12px', { lineHeight: '1.4' }],
      'mm-caption': ['11px', { lineHeight: '1.4' }],
      'mm-micro': ['10px', { lineHeight: '1.2' }],
    },
    extend: {
      colors: {
        mm: { ...mmPalette },
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', '"PingFang SC"', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        mm: 'var(--mm-shadow)',
        'mm-sm': 'var(--mm-shadow-sm)',
        'mm-glow': 'var(--mm-shadow-glow)',
      },
    },
  },
  plugins: [],
} satisfies Config
