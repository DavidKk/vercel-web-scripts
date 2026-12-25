/**
 * Shared probe wake confirmation banner mounted inside Chrome Side Panel (`mm-sidepanel-app`)
 * and `<magky-agent-drawer>` so wake prompts are visible even when the Side Panel hides `<magky-agent-pill>`.
 */

import type { PendingAgentWakeRecord } from '@shared/agent/agent-wake'
import { setSafeInnerHtml } from '@shared/dom/safe-html'
import { currentLocale } from '@shared/i18n'

import { SIDEBAR_ICONS } from './sidebar-icons'

export type WakeBannerDecision = 'accept' | 'dismiss' | 'cancelled'

export interface WakeBannerHandle {
  /** Mounted banner element. */
  element: HTMLElement
  /** Wake identifier currently displayed. */
  wakeId: string
  /** Promise resolving when the user accepts, dismisses, or cancels the banner. */
  promise: Promise<WakeBannerDecision>
  /** Programmatically remove the banner without triggering execution. */
  cancel: () => void
}

/**
 * Mount a non-blocking wake confirmation card inside the sidebar above the composer.
 * @param container Parent container (e.g. `[data-ref="chat-main"]`)
 * @param wake Pending wake record emitted by `GME_requestAgent`
 * @param beforeElement Optional sibling element to insert before (e.g. `.mm-sidepanel-composer`)
 * @returns Handle with `element`, `wakeId`, `promise`, and `cancel()`
 */
export function mountSidebarWakeBanner(container: HTMLElement, wake: PendingAgentWakeRecord, beforeElement?: HTMLElement | null): WakeBannerHandle {
  let settled = false
  const isZh = currentLocale() === 'zh'

  const root = document.createElement('div')
  root.className = 'mm-sidepanel-upgrade-banner relative mx-3 mt-2 flex flex-col gap-2 overflow-hidden rounded-[10px] px-3 pt-2.5 pb-2.5'
  root.setAttribute('role', 'status')
  root.setAttribute('aria-live', 'polite')
  root.setAttribute('data-wake-id', wake.wakeId)

  const head = document.createElement('div')
  head.className = 'mm-sidepanel-upgrade-head flex items-start gap-2'

  const icon = document.createElement('span')
  icon.className = 'mm-sidepanel-upgrade-icon mt-[1px] inline-flex h-4 w-4 shrink-0'
  setSafeInnerHtml(icon, SIDEBAR_ICONS.chatSparkle)

  const message = document.createElement('p')
  message.className = 'mm-sidepanel-upgrade-text m-0 text-mm-caption leading-[1.5]'
  message.textContent =
    wake.confirmPrompt ||
    (wake.intentMode === 'always_agent'
      ? isZh
        ? `探针请求唤醒 Kiki（${wake.reason}），是否立即运行？`
        : `Probe requested Kiki (${wake.reason}). Run now?`
      : isZh
        ? `探针检测到待适配页面（${wake.reason}），是否生成当前站点专属脚本？`
        : `Probe detected unadapted page (${wake.reason}). Materialize a site script now?`)

  head.append(icon, message)

  const actions = document.createElement('div')
  actions.className = 'mm-sidepanel-upgrade-actions flex items-center justify-end gap-1.5'

  const acceptBtn = document.createElement('button')
  acceptBtn.type = 'button'
  acceptBtn.className =
    'mm-sidepanel-upgrade-btn mm-sidepanel-upgrade-btn--primary rounded-md border border-solid border-transparent px-2.5 py-1 text-mm-caption font-medium text-white cursor-pointer transition-colors'
  acceptBtn.textContent = wake.intentMode === 'always_agent' ? (isZh ? '运行' : 'Run') : isZh ? '生成' : 'Generate'

  const dismissBtn = document.createElement('button')
  dismissBtn.type = 'button'
  dismissBtn.className =
    'mm-sidepanel-upgrade-btn mm-sidepanel-upgrade-btn--ghost rounded-md border border-solid bg-transparent px-2.5 py-1 text-mm-caption font-medium cursor-pointer transition-colors'
  dismissBtn.textContent = isZh ? '忽略' : 'Dismiss'

  actions.append(acceptBtn, dismissBtn)
  root.append(head, actions)

  if (beforeElement && beforeElement.parentElement === container) {
    container.insertBefore(root, beforeElement)
  } else {
    container.appendChild(root)
  }

  let resolveDecision: ((decision: WakeBannerDecision) => void) | null = null
  const promise = new Promise<WakeBannerDecision>((resolve) => {
    resolveDecision = resolve
  })

  const finish = (decision: WakeBannerDecision) => {
    if (settled) return
    settled = true
    root.remove()
    resolveDecision?.(decision)
    resolveDecision = null
  }

  acceptBtn.addEventListener('click', () => finish('accept'))
  dismissBtn.addEventListener('click', () => finish('dismiss'))

  return {
    element: root,
    wakeId: wake.wakeId,
    promise,
    cancel: () => finish('cancelled'),
  }
}
