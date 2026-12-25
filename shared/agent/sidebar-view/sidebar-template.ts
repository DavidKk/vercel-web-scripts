import { setSafeInnerHtml } from '@shared/dom/safe-html'
import { t } from '@shared/i18n'

import { SIDEBAR_ICONS, type SidebarIconName } from './sidebar-icons'
import { renderAgentMarkdownToHtml } from './sidebar-markdown'

export interface SidebarQuickPromptSpec {
  icon: SidebarIconName
  titleKey: 'sidepanel.quickAnalyzeTitle' | 'sidepanel.quickToolsTitle' | 'sidepanel.quickRulesTitle'
  descKey: 'sidepanel.quickAnalyzeDesc' | 'sidepanel.quickToolsDesc' | 'sidepanel.quickRulesDesc'
  promptKey: 'sidepanel.quickAnalyzePrompt' | 'sidepanel.quickToolsPrompt' | 'sidepanel.quickRulesPrompt'
}

export const SIDEBAR_QUICK_PROMPTS: readonly SidebarQuickPromptSpec[] = [
  {
    icon: 'scripts',
    titleKey: 'sidepanel.quickAnalyzeTitle',
    descKey: 'sidepanel.quickAnalyzeDesc',
    promptKey: 'sidepanel.quickAnalyzePrompt',
  },
  {
    icon: 'chatSparkle',
    titleKey: 'sidepanel.quickToolsTitle',
    descKey: 'sidepanel.quickToolsDesc',
    promptKey: 'sidepanel.quickToolsPrompt',
  },
  {
    icon: 'settings',
    titleKey: 'sidepanel.quickRulesTitle',
    descKey: 'sidepanel.quickRulesDesc',
    promptKey: 'sidepanel.quickRulesPrompt',
  },
] as const

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Shared empty state markup used by both native Side Panel and injected <magky-agent-drawer>.
 */
export function buildSidebarEmptyStateHtml(avatarUrl: string): string {
  const cards = SIDEBAR_QUICK_PROMPTS.map(
    (item) => `
      <button type="button" class="mm-sidepanel-quick-card flex w-full items-start gap-2.5 rounded-lg border border-solid border-mm-border p-2.5 px-3 text-left cursor-pointer transition-colors" data-action="quick-prompt" data-prompt-key="${item.promptKey}">
        <span class="mm-sidepanel-quick-icon mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center" aria-hidden="true">${SIDEBAR_ICONS[item.icon]}</span>
        <span class="mm-sidepanel-quick-copy flex min-w-0 flex-col">
          <span class="mm-sidepanel-quick-title text-mm-ui font-medium">${escapeHtml(t(item.titleKey))}</span>
          <span class="mm-sidepanel-quick-desc mt-0.5 text-mm-caption leading-[1.4]">${escapeHtml(t(item.descKey))}</span>
        </span>
      </button>
    `
  ).join('')

  return `
    <div class="mm-sidepanel-empty-hero flex flex-col items-center text-center">
      <div class="mm-sidepanel-empty-avatar-wrap mb-1.5 inline-flex h-[76px] w-[76px] shrink-0 items-center justify-center select-none">
        <img src="${escapeHtml(avatarUrl)}" width="76" height="76" alt="Kiki" draggable="false" class="mm-sidepanel-empty-avatar block h-full w-full object-contain pointer-events-none" />
      </div>
      <p class="mm-sidepanel-empty-title m-0 text-mm-title font-semibold">Kiki</p>
      <p class="mm-sidepanel-empty-hint m-0 mt-1 max-w-[320px] text-mm-caption leading-[1.55]">${escapeHtml(t('sidepanel.startHint'))}</p>
    </div>
    <div class="mm-sidepanel-quick-list flex flex-col gap-2">${cards}</div>
  `
}

/**
 * Shared shell HTML for the injected <magky-agent-drawer>, aligned 1:1 with `sidepanel.html`.
 */
export function buildInjectedDrawerShellHtml(avatarUrl: string): string {
  return `
    <aside class="drawer fixed top-0 right-0 bottom-0 flex w-[390px] max-w-[calc(100vw-24px)] flex-col pointer-events-auto" role="complementary" aria-label="Kiki Agent Drawer">
      <div class="resize-handle absolute top-0 bottom-0 left-[-3px] z-[60] w-1.5 cursor-col-resize" data-ref="resize" aria-hidden="true"></div>
      <div class="mm-sidepanel-page flex h-full min-h-0 flex-col">
        <div class="mm-sidepanel-header relative z-50 shrink-0 select-none">
          <div class="mm-sidepanel-header-chat flex h-11 items-center justify-between gap-2 px-3" data-ref="header-chat">
            <span class="mm-sidepanel-brand-title min-w-0 truncate text-mm-ui font-semibold">Kiki</span>
            <div class="mm-sidepanel-session-actions flex shrink-0 items-center gap-0.5">
              <div class="mm-sidepanel-session-picker relative inline-flex shrink-0" data-ref="session-picker">
                <button
                  type="button"
                  class="mm-sidepanel-icon-btn mm-sidepanel-session-trigger inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent p-0 cursor-pointer transition-colors"
                  data-ref="session-trigger"
                  aria-haspopup="menu"
                  aria-expanded="false"
                  title="${escapeHtml(t('sidepanel.chats'))}"
                  aria-label="${escapeHtml(t('sidepanel.chats'))}"
                >
                  <span class="mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center" aria-hidden="true">${SIDEBAR_ICONS.fingerprint}</span>
                </button>
                <div class="mm-sidepanel-session-menu absolute right-0 top-[calc(100%+6px)] z-[60] flex max-h-72 w-[270px] max-w-[calc(100vw-24px)] flex-col overflow-y-auto rounded-lg p-1" data-ref="session-menu" hidden role="menu" aria-label="${escapeHtml(t('sidepanel.chats'))}"></div>
              </div>
              <button
                type="button"
                data-action="new-session"
                class="mm-sidepanel-icon-btn inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent p-0 cursor-pointer transition-colors"
                title="${escapeHtml(t('sidepanel.newChat'))}"
                aria-label="${escapeHtml(t('sidepanel.newChat'))}"
              >
                <span class="mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center">${SIDEBAR_ICONS.plus}</span>
              </button>
              <button
                type="button"
                data-ref="model-popover-trigger"
                class="mm-sidepanel-icon-btn inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent p-0 cursor-pointer transition-colors"
                aria-haspopup="dialog"
                aria-expanded="false"
                title="${escapeHtml(t('agent.quickSwitchModel'))}"
                aria-label="${escapeHtml(t('agent.quickSwitchModel'))}"
              >
                <span class="mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center">${SIDEBAR_ICONS.sliders}</span>
              </button>
              <button
                type="button"
                data-action="native-panel"
                class="mm-sidepanel-icon-btn inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent p-0 cursor-pointer transition-colors"
                title="${escapeHtml(t('popup.agentSidePanel'))}"
                aria-label="${escapeHtml(t('popup.agentSidePanel'))}"
              >
                <span class="mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center">${SIDEBAR_ICONS.panelRight}</span>
              </button>
              <button
                type="button"
                data-action="close"
                class="mm-sidepanel-icon-btn inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent p-0 cursor-pointer transition-colors"
                title="${escapeHtml(t('common.close'))}"
                aria-label="${escapeHtml(t('common.close'))}"
              >
                <span class="mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center">${SIDEBAR_ICONS.close}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="mm-sidepanel-main flex min-h-0 flex-1 flex-col" data-ref="chat-main">
          <div class="mm-sidepanel-chat-stage relative min-h-0 flex-1" data-ref="chat-stage" data-empty="true">
            <div class="mm-sidepanel-empty absolute inset-0 z-[1] flex-col justify-center gap-4 overflow-y-auto px-3 py-6" data-ref="chat-empty">${buildSidebarEmptyStateHtml(avatarUrl)}</div>
            <div class="mm-sidepanel-chat-log flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3" data-ref="chat-log" aria-live="polite"></div>
          </div>

          <div class="mm-sidepanel-composer shrink-0">
            <div class="mm-sidepanel-composer-shell relative">
              <textarea
                data-ref="chat-input"
                rows="2"
                class="mm-sidepanel-composer-input block max-h-28 min-h-[44px] w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 font-sans text-mm-ui leading-[1.55] outline-none"
                placeholder="${escapeHtml(t('sidepanel.messagePlaceholder'))}"
                aria-label="Agent message"
              ></textarea>
              <div class="mm-sidepanel-composer-footer flex items-center justify-between gap-2 px-2.5 pt-0.5 pb-2">
                <p class="mm-sidepanel-chat-status m-0 min-w-0 flex-1 truncate text-mm-caption" data-ref="chat-status" role="status"></p>
                <div class="mm-sidepanel-composer-actions ml-auto flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-action="stop-chat"
                    class="mm-sidepanel-stop-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-0 p-0 text-white cursor-pointer transition-colors"
                    hidden
                    title="${escapeHtml(t('sidepanel.stop'))}"
                    aria-label="${escapeHtml(t('sidepanel.stop'))}"
                  >
                    <span class="mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center">${SIDEBAR_ICONS.stop}</span>
                  </button>
                  <button
                    type="button"
                    data-action="send-chat"
                    class="mm-sidepanel-send-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-0 p-0 text-white cursor-pointer transition-colors"
                    title="${escapeHtml(t('sidepanel.send'))}"
                    aria-label="${escapeHtml(t('sidepanel.send'))}"
                    disabled
                  >
                    <span class="mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center">${SIDEBAR_ICONS.send}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  `
}

/**
 * Create a styled user / assistant / error message element matching `mm-sidepanel-app`.
 */
export function createSidebarMessageElement(role: 'user' | 'assistant' | 'error', content: string, onCopy?: (text: string) => void): HTMLElement {
  const row = document.createElement('div')
  const alignCls = role === 'user' ? 'items-end' : 'items-start'
  row.className = `mm-sidepanel-message mm-sidepanel-message--${role === 'user' ? 'user' : 'assistant'} flex w-full flex-col gap-1 ${alignCls}`

  if (role === 'user') {
    const bubble = document.createElement('div')
    bubble.className =
      'mm-sidepanel-bubble mm-sidepanel-bubble--user max-w-[85%] rounded-2xl px-3 py-2 text-mm-ui leading-[1.55] text-white whitespace-pre-wrap break-words select-text'
    bubble.textContent = content
    row.appendChild(bubble)
  } else if (role === 'error') {
    const bubble = document.createElement('div')
    bubble.className = 'mm-sidepanel-bubble mm-sidepanel-bubble--error max-w-[85%] rounded-2xl px-3 py-2 text-mm-ui leading-[1.55] whitespace-pre-wrap break-words select-text'
    bubble.textContent = content
    row.appendChild(bubble)
  } else {
    const md = document.createElement('div')
    md.className = 'mm-sidepanel-markdown min-w-0 max-w-[92%] rounded-2xl px-3 py-2.5 text-mm-ui leading-[1.55] select-text'
    setSafeInnerHtml(md, renderAgentMarkdownToHtml(content))
    row.appendChild(md)
  }

  if (onCopy && content.trim()) {
    const meta = document.createElement('div')
    meta.className = 'mm-sidepanel-message-meta flex items-center gap-1.5 px-0.5 text-mm-caption'
    const copyBtn = document.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'mm-sidepanel-message-action inline-flex h-5 w-5 items-center justify-center rounded-sm border-0 bg-transparent p-0 cursor-pointer transition-colors'
    copyBtn.title = t('common.copy')
    copyBtn.setAttribute('aria-label', t('common.copy'))
    setSafeInnerHtml(copyBtn, `<span class="mm-icon-slot inline-flex h-3.5 w-3.5 items-center justify-center">${SIDEBAR_ICONS.copy}</span>`)
    copyBtn.addEventListener('click', () => onCopy(content))
    meta.appendChild(copyBtn)
    row.appendChild(meta)
  }

  return row
}
