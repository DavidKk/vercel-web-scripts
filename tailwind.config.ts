import type { Config } from 'tailwindcss'

export default {
  darkMode: ['selector', '[data-theme="dark"]'],
  content: ['./pages/**/*.{js,ts,jsx,tsx,mdx}', './components/**/*.{js,ts,jsx,tsx,mdx}', './app/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        background: 'var(--background)',
        foreground: 'var(--foreground)',
      },
      fontFamily: {
        sans: ['var(--mm-font-sans)'],
        mono: ['var(--mm-font-mono)'],
      },
      fontSize: {
        'mm-page': ['var(--mm-text-page)', { lineHeight: '1.35' }],
        'mm-title': ['var(--mm-text-title)', { lineHeight: '1.35' }],
        'mm-body': ['var(--mm-text-body)', { lineHeight: '1.5' }],
        'mm-ui': ['var(--mm-text-ui)', { lineHeight: '1.4' }],
        'mm-caption': ['var(--mm-text-caption)', { lineHeight: '1.4' }],
        'mm-micro': ['var(--mm-text-micro)', { lineHeight: '1.2' }],
      },
      keyframes: {
        'fade-out': {
          '0%': { opacity: '1' },
          '100%': { opacity: '0' },
        },
      },
      animation: {
        'fade-out': 'fade-out .26s forwards',
      },
    },
  },
  plugins: [],
} satisfies Config
