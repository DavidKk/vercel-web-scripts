import type { TaskComplexityLevel } from '@shared/agent/task-complexity'
import { setSafeInnerHtml } from '@shared/dom/safe-html'
import { t } from '@shared/i18n'

import { SIDEBAR_ICONS } from './sidebar-icons'

export type UpgradeBannerDecision = 'switch' | 'continue' | 'cancelled'

export interface UpgradeBannerOptions {
  targetLabel: string
  level: TaskComplexityLevel
  countdownSeconds?: number
}

export interface UpgradeBannerHandle {
  element: HTMLElement
  promise: Promise<UpgradeBannerDecision>
  cancel: () => void
}

/**
 * Mount a non-blocking countdown banner recommending upgrade from a compact on-device model
 * to a configured higher-capability model. Auto-continues on the current model when the timer hits 0.
 */
export function mountUpgradeCountdownBanner(container: HTMLElement, options: UpgradeBannerOptions): UpgradeBannerHandle {
  const totalSeconds = Math.max(1, Math.round(options.countdownSeconds ?? 10))
  let remaining = totalSeconds
  let settled = false
  let timer: ReturnType<typeof setInterval> | null = null

  const root = document.createElement('div')
  root.className = 'mm-sidepanel-upgrade-banner relative mx-3 mt-2 flex flex-col gap-2 overflow-hidden rounded-[10px] px-3 pt-3 pb-2.5'
  root.setAttribute('role', 'status')
  root.setAttribute('aria-live', 'polite')

  const progress = document.createElement('div')
  progress.className = 'mm-sidepanel-upgrade-progress absolute top-0 right-0 left-0 h-[3px] pointer-events-none'
  progress.setAttribute('aria-hidden', 'true')
  const progressBar = document.createElement('div')
  progressBar.className = 'mm-sidepanel-upgrade-progress-bar h-full w-full'
  progressBar.style.width = '100%'
  progress.appendChild(progressBar)

  const head = document.createElement('div')
  head.className = 'mm-sidepanel-upgrade-head flex items-start gap-2'

  const icon = document.createElement('span')
  icon.className = 'mm-sidepanel-upgrade-icon mt-[1px] inline-flex h-4 w-4 shrink-0'
  setSafeInnerHtml(icon, SIDEBAR_ICONS.chatSparkle)

  const message = document.createElement('p')
  message.className = 'mm-sidepanel-upgrade-text m-0 text-mm-caption leading-[1.5]'

  const updateText = () => {
    const levelLabel = options.level === 'complex' ? t('sidepanel.upgradeLevelComplex') : t('sidepanel.upgradeLevelMultiStep')
    message.textContent = t('sidepanel.upgradeBannerDesc', {
      level: levelLabel,
      model: options.targetLabel,
      seconds: remaining,
    })
  }
  updateText()

  head.append(icon, message)

  const actions = document.createElement('div')
  actions.className = 'mm-sidepanel-upgrade-actions flex items-center justify-end gap-1.5'

  const switchBtn = document.createElement('button')
  switchBtn.type = 'button'
  switchBtn.className =
    'mm-sidepanel-upgrade-btn mm-sidepanel-upgrade-btn--primary rounded-md border border-solid border-transparent px-2.5 py-1 text-mm-caption font-medium text-white cursor-pointer transition-colors'
  switchBtn.textContent = t('sidepanel.upgradeSwitchNow')

  const continueBtn = document.createElement('button')
  continueBtn.type = 'button'
  continueBtn.className =
    'mm-sidepanel-upgrade-btn mm-sidepanel-upgrade-btn--ghost rounded-md border border-solid bg-transparent px-2.5 py-1 text-mm-caption font-medium cursor-pointer transition-colors'
  continueBtn.textContent = t('sidepanel.upgradeContinueCurrent', { seconds: remaining })

  actions.append(switchBtn, continueBtn)
  root.append(progress, head, actions)
  container.appendChild(root)

  // Smooth linear drain across the full countdown duration.
  const startProgressDrain = () => {
    progressBar.style.transition = `width ${totalSeconds}s linear`
    progressBar.style.width = '0%'
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(startProgressDrain))
  } else {
    setTimeout(startProgressDrain, 16)
  }

  let resolveDecision: ((decision: UpgradeBannerDecision) => void) | null = null
  const promise = new Promise<UpgradeBannerDecision>((resolve) => {
    resolveDecision = resolve
  })

  const cleanup = (decision: UpgradeBannerDecision) => {
    if (settled) return
    settled = true
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    root.remove()
    resolveDecision?.(decision)
    resolveDecision = null
  }

  switchBtn.addEventListener('click', () => cleanup('switch'))
  continueBtn.addEventListener('click', () => cleanup('continue'))

  timer = setInterval(() => {
    remaining -= 1
    if (remaining <= 0) {
      cleanup('continue')
      return
    }
    updateText()
    continueBtn.textContent = t('sidepanel.upgradeContinueCurrent', { seconds: remaining })
  }, 1000)

  return {
    element: root,
    promise,
    cancel: () => cleanup('cancelled'),
  }
}
