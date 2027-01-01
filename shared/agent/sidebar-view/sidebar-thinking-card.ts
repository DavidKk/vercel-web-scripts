import { setSafeInnerHtml } from '@shared/dom/safe-html'

import { SIDEBAR_ICONS } from './sidebar-icons'

export type AgentThinkingOutcome = 'done' | 'stopped' | 'error'

export interface SidebarThinkingCardHooks {
  /** Optional hook to hydrate an icon slot using host icon system (extension `hydrateIconSlot`). */
  hydrateIcon?: (el: HTMLElement, key: 'chatSparkle' | 'chevronDown' | 'alertCircle', loading?: boolean) => void
  /** Optional hook to update an icon slot key when finalizing. */
  setIcon?: (el: HTMLElement, key: 'chatSparkle' | 'alertCircle') => void
}

/**
 * Format elapsed thinking time for the Thinking card header (Codex-style).
 * @param startedAtMs Epoch ms when thinking started
 * @param endedAtMs Epoch ms when thinking ended
 * @returns Human-readable duration label
 */
export function formatThinkingDuration(startedAtMs: number, endedAtMs: number): string {
  const seconds = Math.max(0, (endedAtMs - startedAtMs) / 1000)
  if (seconds < 10) {
    return `${seconds.toFixed(1)}s`
  }
  return `${Math.round(seconds)}s`
}

/**
 * Build an ephemeral Codex-style Thinking card shared by Side Panel and <magky-agent-drawer>.
 */
export function createSidebarThinkingCard(hooks?: SidebarThinkingCardHooks): HTMLElement {
  const root = document.createElement('div')
  root.className = 'mm-sidepanel-message mm-sidepanel-message--thinking flex w-full flex-col items-start gap-1'
  root.dataset.ref = 'thinking-card'
  root.dataset.thinkingState = 'running'

  const card = document.createElement('div')
  card.className = 'mm-sidepanel-thinking w-full max-w-[92%] overflow-hidden rounded-2xl'

  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'mm-sidepanel-thinking-toggle flex w-full items-center gap-2 border-0 bg-transparent px-3 py-2 text-left text-inherit cursor-pointer transition-colors'
  toggle.setAttribute('aria-expanded', 'false')
  toggle.dataset.role = 'thinking-toggle'

  const icon = document.createElement('span')
  icon.className = 'mm-sidepanel-thinking-icon flex h-6 w-6 shrink-0 items-center justify-center rounded-md'
  icon.dataset.role = 'thinking-icon'
  const iconSlot = document.createElement('span')
  iconSlot.className = 'mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center'
  iconSlot.dataset.icon = 'chatSparkle'
  icon.appendChild(iconSlot)
  if (hooks?.hydrateIcon) {
    hooks.hydrateIcon(iconSlot, 'chatSparkle', true)
  } else {
    setSafeInnerHtml(iconSlot, SIDEBAR_ICONS.spinner)
  }

  const titleWrap = document.createElement('span')
  titleWrap.className = 'mm-sidepanel-thinking-titles flex min-w-0 flex-1 flex-col gap-0.5'

  const title = document.createElement('span')
  title.className = 'mm-sidepanel-thinking-title truncate text-mm-ui font-semibold'
  title.dataset.role = 'thinking-title'
  title.textContent = 'Thinking'

  const phase = document.createElement('span')
  phase.className = 'mm-sidepanel-thinking-phase truncate text-mm-caption'
  phase.dataset.role = 'thinking-phase'
  phase.textContent = 'Starting…'

  titleWrap.append(title, phase)

  const chevron = document.createElement('span')
  chevron.className = 'mm-sidepanel-thinking-chevron flex shrink-0 transition-transform duration-150'
  chevron.dataset.icon = 'chevronDown'
  if (hooks?.hydrateIcon) {
    hooks.hydrateIcon(chevron, 'chevronDown', false)
  } else {
    setSafeInnerHtml(chevron, SIDEBAR_ICONS.chevronDown)
  }

  toggle.append(icon, titleWrap, chevron)

  const body = document.createElement('div')
  body.className = 'mm-sidepanel-thinking-body px-3 py-2'
  body.dataset.role = 'thinking-body'
  body.hidden = true

  const log = document.createElement('ul')
  log.className = 'mm-sidepanel-thinking-log m-0 flex list-none flex-col gap-1.5 p-0'
  log.dataset.role = 'thinking-log'
  body.appendChild(log)

  toggle.addEventListener('click', () => {
    const expanded = body.hidden
    body.hidden = !expanded
    toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false')
  })

  const progressWrap = document.createElement('div')
  progressWrap.className = 'mm-sidepanel-thinking-progress px-3 pb-2.5'
  progressWrap.dataset.role = 'thinking-progress'
  progressWrap.hidden = true
  progressWrap.setAttribute('role', 'progressbar')
  progressWrap.setAttribute('aria-valuemin', '0')
  progressWrap.setAttribute('aria-valuemax', '100')

  const progressTrack = document.createElement('div')
  progressTrack.className = 'h-1.5 w-full overflow-hidden rounded-full'
  progressTrack.style.background = 'rgba(148, 163, 184, 0.22)'

  const progressFill = document.createElement('div')
  progressFill.className = 'h-full rounded-full transition-[width] duration-200 ease-out'
  progressFill.dataset.role = 'thinking-progress-fill'
  progressFill.style.width = '0%'
  progressFill.style.background = 'linear-gradient(90deg, #38bdf8 0%, #3b82f6 52%, #6366f1 100%)'

  progressTrack.appendChild(progressFill)
  progressWrap.appendChild(progressTrack)

  card.append(toggle, progressWrap, body)
  root.appendChild(card)
  return root
}

/**
 * Update or hide the startup progress bar inside a Thinking card.
 * @param root Thinking card root element
 * @param progressPercent Percentage in `[0, 100]`, or `null` to hide the progress bar
 */
export function setSidebarThinkingProgress(root: HTMLElement, progressPercent: number | null): void {
  const progressWrap = root.querySelector('[data-role="thinking-progress"]') as HTMLElement | null
  const progressFill = root.querySelector('[data-role="thinking-progress-fill"]') as HTMLElement | null
  if (!progressWrap || !progressFill) return
  if (typeof progressPercent !== 'number' || !Number.isFinite(progressPercent)) {
    progressWrap.hidden = true
    return
  }
  const clamped = Math.max(0, Math.min(100, Math.round(progressPercent)))
  progressWrap.hidden = false
  progressWrap.setAttribute('aria-valuenow', String(clamped))
  progressFill.style.width = `${clamped}%`
}

/**
 * Append a phase line, update the header subtitle, and optionally update the startup progress bar on a Thinking card.
 * @param root Thinking card root element
 * @param text Header phase text
 * @param detail Optional detail line appended to the expandable thinking log
 * @param progressPercent Optional progress percentage (`0..100`) or `null` to hide
 */
export function updateSidebarThinkingCard(root: HTMLElement, text: string, detail?: string, progressPercent?: number | null): void {
  if (progressPercent !== undefined) {
    setSidebarThinkingProgress(root, progressPercent)
  }
  if (!text.trim() && progressPercent === null) {
    return
  }
  const phase = root.querySelector('[data-role="thinking-phase"]')
  if (phase && text.trim()) {
    phase.textContent = text
  }

  const log = root.querySelector('[data-role="thinking-log"]')
  if (!(log instanceof HTMLElement)) {
    return
  }
  const line = detail?.trim() || text.replace(/\s*\(\d+%\)[.…]?$/u, '').trim()
  if (!line) {
    return
  }
  const last = log.lastElementChild
  if (last?.textContent === line) {
    return
  }
  const item = document.createElement('li')
  item.className = 'mm-sidepanel-thinking-log-item relative pl-3 text-mm-caption leading-[1.5]'
  item.textContent = line
  log.appendChild(item)
}

/**
 * Mark the Thinking card complete and collapse the body by default.
 */
export function finalizeSidebarThinkingCard(
  root: HTMLElement,
  outcome: AgentThinkingOutcome,
  startedAtMs: number,
  endedAtMs: number,
  hooks?: Pick<SidebarThinkingCardHooks, 'setIcon'>
): void {
  root.dataset.thinkingState = outcome === 'done' ? 'done' : outcome

  const title = root.querySelector('[data-role="thinking-title"]')
  const phase = root.querySelector('[data-role="thinking-phase"]')
  const duration = formatThinkingDuration(startedAtMs, endedAtMs)

  if (outcome === 'done') {
    if (title) title.textContent = `Thought for ${duration}`
    if (phase) phase.textContent = 'Done'
  } else if (outcome === 'stopped') {
    if (title) title.textContent = `Stopped after ${duration}`
    if (phase) phase.textContent = 'Stopped'
  } else {
    if (title) title.textContent = `Interrupted after ${duration}`
    if (phase) phase.textContent = 'Error'
  }

  const iconSlot = root.querySelector('[data-role="thinking-icon"] .mm-icon-slot') as HTMLElement | null
  if (iconSlot) {
    const key = outcome === 'error' ? 'alertCircle' : 'chatSparkle'
    if (hooks?.setIcon) {
      hooks.setIcon(iconSlot, key)
    } else {
      setSafeInnerHtml(iconSlot, outcome === 'error' ? SIDEBAR_ICONS.alertCircle : SIDEBAR_ICONS.chatSparkle)
    }
  }

  const body = root.querySelector('[data-role="thinking-body"]') as HTMLElement | null
  const toggle = root.querySelector('[data-role="thinking-toggle"]') as HTMLButtonElement | null
  if (body && toggle) {
    body.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
  }
  setSidebarThinkingProgress(root, null)
}
