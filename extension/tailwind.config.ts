import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Config } from 'tailwindcss'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** MagickMonkey extension UI palette (clean admin shell + bright magic accents + dark mode). */
const mmPalette = {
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
  darkMode: ['class', '[data-theme="dark"]'],
  content: [path.join(__dirname, 'src/**/*.{ts,html,ejs}'), path.join(__dirname, '../shared/agent/**/*.{ts,tsx}'), path.join(__dirname, '../shared/ui/**/*.ts')],
  safelist: ['mm-script-stage-badge--stable', 'mm-script-stage-badge--alpha'],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        mm: { ...mmPalette },
      },
      fontSize: {
        'mm-page': ['var(--mm-text-page)', { lineHeight: '1.35' }],
        'mm-title': ['var(--mm-text-title)', { lineHeight: '1.35' }],
        'mm-body': ['var(--mm-text-body)', { lineHeight: '1.5' }],
        'mm-ui': ['var(--mm-text-ui)', { lineHeight: '1.4' }],
        'mm-caption': ['var(--mm-text-caption)', { lineHeight: '1.4' }],
        'mm-micro': ['var(--mm-text-micro)', { lineHeight: '1.2' }],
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
