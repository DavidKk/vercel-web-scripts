/**
 * Theme-adaptive homepage palette tokens aligned with Magky-v2 brand blue-indigo
 * (`#3b82f6 -> #4f46e5`) and Kiki ice-aqua highlights (`#38bdf8`).
 */
export const homePalette = {
  brandBlue: '#3b82f6',
  brandIndigo: '#4f46e5',
  kikiAqua: '#38bdf8',
  kikiCyan: '#22d3ee',
} as const

/** Theme-adaptive Tailwind class bundles utilizing `--mm-*` semantic CSS variables and `dark:` modifiers. */
export const homeUi = {
  canvas: 'bg-[#f5f8ff] text-slate-900 dark:bg-[#080d1a] dark:text-slate-100',
  header: 'border-slate-200/75 bg-white/75 dark:border-slate-800/80 dark:bg-[#080d1a]/75',
  eyebrow:
    'inline-flex items-center gap-2 rounded-full border border-blue-500/20 bg-blue-500/[0.08] px-3 py-1 text-xs font-semibold tracking-wide text-blue-600 dark:border-sky-400/25 dark:bg-sky-400/10 dark:text-sky-300',
  titleGradient: 'bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#06b6d4] bg-clip-text text-transparent dark:from-[#60a5fa] dark:via-[#818cf8] dark:to-[#38e8ff]',
  btnPrimary:
    'rounded-xl bg-gradient-to-r from-[#3b82f6] to-[#4f46e5] text-white shadow-[0_10px_28px_-8px_rgba(59,130,246,0.55)] transition-[filter,transform,box-shadow] hover:brightness-105 active:scale-[0.99]',
  btnSecondary:
    'rounded-xl border border-slate-200/90 bg-white/90 text-slate-800 shadow-sm transition-[border-color,box-shadow,transform] hover:border-blue-400/50 hover:bg-blue-50/50 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-100 dark:hover:border-sky-400/40 dark:hover:bg-slate-800/90',
  sectionPanel:
    'rounded-3xl border border-slate-200/80 bg-white/85 shadow-[0_18px_48px_-20px_rgba(30,64,175,0.10)] backdrop-blur-xl dark:border-slate-800/85 dark:bg-[#0d1426]/85 dark:shadow-[0_24px_60px_-24px_rgba(0,0,0,0.65)]',
  cardInner: 'rounded-2xl border border-slate-200/80 bg-slate-50/80 dark:border-slate-800/90 dark:bg-[#111a30]/75',
  link: 'font-medium text-blue-600 transition hover:text-indigo-600 dark:text-sky-400 dark:hover:text-sky-300',
  heading: 'font-bold tracking-tight text-slate-900 dark:text-white',
  body: 'text-slate-600 dark:text-slate-300',
  muted: 'text-slate-500 dark:text-slate-400',
} as const

/** Per-card accent styles for the three core Magky product pillars. */
export const pillarAccentStyles = {
  cyan: {
    icon: 'bg-sky-500/10 text-sky-600 ring-sky-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25',
    dot: 'bg-sky-500 dark:bg-sky-400',
    hover: 'hover:border-sky-400/50 dark:hover:border-sky-400/40',
  },
  blue: {
    icon: 'bg-blue-500/10 text-blue-600 ring-blue-500/20 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/25',
    dot: 'bg-blue-500 dark:bg-blue-400',
    hover: 'hover:border-blue-400/50 dark:hover:border-blue-400/40',
  },
  indigo: {
    icon: 'bg-indigo-500/10 text-indigo-600 ring-indigo-500/20 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/25',
    dot: 'bg-indigo-500 dark:bg-indigo-400',
    hover: 'hover:border-indigo-400/50 dark:hover:border-indigo-400/40',
  },
} as const
