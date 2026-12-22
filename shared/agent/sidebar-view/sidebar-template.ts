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
 * Shared empty state markup used by both native Side Panel and injected <vws-agent-drawer>.
 */
export function buildSidebarEmptyStateHtml(avatarUrl: string): string {
  const cards = SIDEBAR_QUICK_PROMPTS.map(
    (item) => `
      <button type="button" class="mm-sidepanel-quick-card" data-action="quick-prompt" data-prompt-key="${item.promptKey}">
        <span class="mm-sidepanel-quick-icon" aria-hidden="true">${SIDEBAR_ICONS[item.icon]}</span>
        <span class="mm-sidepanel-quick-copy">
          <span class="mm-sidepanel-quick-title">${escapeHtml(t(item.titleKey))}</span>
          <span class="mm-sidepanel-quick-desc">${escapeHtml(t(item.descKey))}</span>
        </span>
      </button>
    `
  ).join('')

  return `
    <div class="mm-sidepanel-empty-hero">
      <div class="mm-sidepanel-empty-avatar-wrap">
        <img src="${escapeHtml(avatarUrl)}" width="76" height="76" alt="Kiki" draggable="false" class="mm-sidepanel-empty-avatar" />
      </div>
      <p class="mm-sidepanel-empty-title">Kiki</p>
      <p class="mm-sidepanel-empty-hint">${escapeHtml(t('sidepanel.startHint'))}</p>
    </div>
    <div class="mm-sidepanel-quick-list">${cards}</div>
  `
}

/**
 * Shared shell HTML for the injected <vws-agent-drawer>, aligned 1:1 with `sidepanel.html`.
 */
export function buildInjectedDrawerShellHtml(avatarUrl: string): string {
  return `
    <aside class="drawer" role="complementary" aria-label="Kiki Agent Drawer">
      <div class="resize-handle" data-ref="resize" aria-hidden="true"></div>
      <div class="mm-sidepanel-page">
        <div class="mm-sidepanel-header">
          <div class="mm-sidepanel-header-chat" data-ref="header-chat">
            <span class="mm-sidepanel-brand-title">Kiki</span>
            <div class="mm-sidepanel-session-actions">
              <div class="mm-sidepanel-session-picker" data-ref="session-picker">
                <button
                  type="button"
                  class="mm-sidepanel-icon-btn mm-sidepanel-session-trigger"
                  data-ref="session-trigger"
                  aria-haspopup="menu"
                  aria-expanded="false"
                  title="${escapeHtml(t('sidepanel.chats'))}"
                  aria-label="${escapeHtml(t('sidepanel.chats'))}"
                >
                  <span class="mm-icon-slot" aria-hidden="true">${SIDEBAR_ICONS.fingerprint}</span>
                </button>
                <div class="mm-sidepanel-session-menu" data-ref="session-menu" hidden role="menu" aria-label="${escapeHtml(t('sidepanel.chats'))}"></div>
              </div>
              <button
                type="button"
                data-action="new-session"
                class="mm-sidepanel-icon-btn"
                title="${escapeHtml(t('sidepanel.newChat'))}"
                aria-label="${escapeHtml(t('sidepanel.newChat'))}"
              >
                <span class="mm-icon-slot">${SIDEBAR_ICONS.plus}</span>
              </button>
              <button
                type="button"
                data-action="open-settings"
                class="mm-sidepanel-icon-btn"
                title="${escapeHtml(t('agents.modelsNav'))}"
                aria-label="${escapeHtml(t('agents.modelsNav'))}"
              >
                <span class="mm-icon-slot">${SIDEBAR_ICONS.settings}</span>
              </button>
              <button
                type="button"
                data-action="native-panel"
                class="mm-sidepanel-icon-btn"
                title="${escapeHtml(t('popup.agentSidePanel'))}"
                aria-label="${escapeHtml(t('popup.agentSidePanel'))}"
              >
                <span class="mm-icon-slot">${SIDEBAR_ICONS.panelRight}</span>
              </button>
              <button
                type="button"
                data-action="close"
                class="mm-sidepanel-icon-btn"
                title="${escapeHtml(t('common.close'))}"
                aria-label="${escapeHtml(t('common.close'))}"
              >
                <span class="mm-icon-slot">${SIDEBAR_ICONS.close}</span>
              </button>
            </div>
          </div>
        </div>

        <div class="mm-sidepanel-main" data-ref="chat-main">
          <div class="mm-sidepanel-chat-stage" data-ref="chat-stage" data-empty="true">
            <div class="mm-sidepanel-empty" data-ref="chat-empty">${buildSidebarEmptyStateHtml(avatarUrl)}</div>
            <div class="mm-sidepanel-chat-log" data-ref="chat-log" aria-live="polite"></div>
          </div>

          <div class="mm-sidepanel-composer">
            <div class="mm-sidepanel-composer-shell">
              <textarea
                data-ref="chat-input"
                rows="2"
                class="mm-sidepanel-composer-input"
                placeholder="${escapeHtml(t('sidepanel.messagePlaceholder'))}"
                aria-label="Agent message"
              ></textarea>
              <div class="mm-sidepanel-composer-footer">
                <p class="mm-sidepanel-chat-status" data-ref="chat-status" role="status"></p>
                <div class="mm-sidepanel-composer-actions">
                  <div class="mm-sidepanel-model-picker" data-ref="model-picker">
                    <button
                      type="button"
                      class="mm-sidepanel-model-trigger"
                      data-ref="model-trigger"
                      aria-haspopup="listbox"
                      aria-expanded="false"
                      title="${escapeHtml(t('sidepanel.selectModel'))}"
                      aria-label="${escapeHtml(t('sidepanel.selectModel'))}"
                    >
                      <span class="mm-sidepanel-model-label" data-ref="model-label">Nano</span>
                      <span class="mm-sidepanel-model-chevron" aria-hidden="true">${SIDEBAR_ICONS.chevronDown}</span>
                    </button>
                    <div class="mm-sidepanel-model-menu" data-ref="model-menu" hidden role="listbox" aria-label="Models"></div>
                  </div>
                  <button
                    type="button"
                    data-action="stop-chat"
                    class="mm-sidepanel-stop-btn"
                    hidden
                    title="${escapeHtml(t('sidepanel.stop'))}"
                    aria-label="${escapeHtml(t('sidepanel.stop'))}"
                  >
                    <span class="mm-icon-slot">${SIDEBAR_ICONS.stop}</span>
                  </button>
                  <button
                    type="button"
                    data-action="send-chat"
                    class="mm-sidepanel-send-btn"
                    title="${escapeHtml(t('sidepanel.send'))}"
                    aria-label="${escapeHtml(t('sidepanel.send'))}"
                    disabled
                  >
                    <span class="mm-icon-slot">${SIDEBAR_ICONS.send}</span>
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
  row.className = `mm-sidepanel-message mm-sidepanel-message--${role === 'user' ? 'user' : 'assistant'}`

  if (role === 'user') {
    const bubble = document.createElement('div')
    bubble.className = 'mm-sidepanel-bubble mm-sidepanel-bubble--user'
    bubble.textContent = content
    row.appendChild(bubble)
  } else if (role === 'error') {
    const bubble = document.createElement('div')
    bubble.className = 'mm-sidepanel-bubble mm-sidepanel-bubble--error'
    bubble.textContent = content
    row.appendChild(bubble)
  } else {
    const md = document.createElement('div')
    md.className = 'mm-sidepanel-markdown'
    md.innerHTML = renderAgentMarkdownToHtml(content)
    row.appendChild(md)
  }

  if (onCopy && content.trim()) {
    const meta = document.createElement('div')
    meta.className = 'mm-sidepanel-message-meta'
    const copyBtn = document.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'mm-sidepanel-message-action'
    copyBtn.title = t('common.copy')
    copyBtn.setAttribute('aria-label', t('common.copy'))
    copyBtn.innerHTML = `<span class="mm-icon-slot">${SIDEBAR_ICONS.copy}</span>`
    copyBtn.addEventListener('click', () => onCopy(content))
    meta.appendChild(copyBtn)
    row.appendChild(meta)
  }

  return row
}
