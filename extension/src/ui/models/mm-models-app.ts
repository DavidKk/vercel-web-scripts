/**
 * Model channels management controller for extension admin dashboard.
 */

import { deleteModelProfile, MODEL_PROFILES_STORAGE_KEY, parseModelProfiles, serializeModelProfiles, setActiveModelProfile, upsertModelProfile } from '@shared/agent/model-profiles'
import { fetchRemoteModels, testAgentConnection } from '@shared/agent/openapi-client'
import { AGENT_PRESETS } from '@shared/agent/presets'
import type { AgentModelProfile, AgentProviderType, ModelChannelStore } from '@shared/agent/types'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateMmIcons, setIconSlotKey, setIconSlotLoading } from '../mm-icons'
import { initMmTooltipDelegation } from '../shared/mm-tooltip'

export type BaseUrlSuggestion = {
  id: string
  url: string
  label: string
  modelsEndpoint?: string
}

export const BASE_URL_SUGGESTIONS: Record<string, BaseUrlSuggestion[]> = {
  gpt: [
    { id: 'openai-official', url: 'https://api.openai.com/v1', label: 'OpenAI 官方 (Official OpenAPI)' },
    { id: 'cpa', url: 'http://localhost:8317/v1', label: 'CPA (CLIProxyAPI: localhost:8317)' },
    { id: 'magpie', url: 'http://127.0.0.1:3425/v1', label: 'Magpie (yetone/magpie: 127.0.0.1:3425)', modelsEndpoint: 'http://127.0.0.1:3425/v1/codex/models' },
  ],
  openai: [
    { id: 'openai-official', url: 'https://api.openai.com/v1', label: 'OpenAI 官方 (Official OpenAPI)' },
    { id: 'cpa', url: 'http://localhost:8317/v1', label: 'CPA (CLIProxyAPI: localhost:8317)' },
    { id: 'magpie', url: 'http://127.0.0.1:3425/v1', label: 'Magpie (yetone/magpie: 127.0.0.1:3425)', modelsEndpoint: 'http://127.0.0.1:3425/v1/codex/models' },
  ],
  deepseek: [{ id: 'deepseek-official', url: 'https://api.deepseek.com/v1', label: 'DeepSeek 官方 (Official API)' }],
  claude: [{ id: 'claude-official', url: 'https://api.anthropic.com/v1', label: 'Anthropic Claude (Official API)' }],
  gemini: [{ id: 'gemini-official', url: 'https://generativelanguage.googleapis.com/v1beta', label: 'Google Gemini (Official API)' }],
  ollama: [{ id: 'ollama-local', url: 'http://localhost:11434/v1', label: 'Ollama 本地服务 (localhost:11434)' }],
  custom: [
    { id: 'openai-official', url: 'https://api.openai.com/v1', label: 'OpenAI 官方 (Official OpenAPI)' },
    { id: 'cpa', url: 'http://localhost:8317/v1', label: 'CPA (CLIProxyAPI: localhost:8317)' },
    { id: 'magpie', url: 'http://127.0.0.1:3425/v1', label: 'Magpie (yetone/magpie: 127.0.0.1:3425)', modelsEndpoint: 'http://127.0.0.1:3425/v1/codex/models' },
    { id: 'ollama-local', url: 'http://localhost:11434/v1', label: 'Ollama 本地服务 (localhost:11434)' },
  ],
}

/**
 * Extension admin web component for managing LLM model channels.
 */
export class MmModelsApp extends HTMLElement {
  private bound = false
  private store: ModelChannelStore | null = null
  private selectedProfileId: string | null = null
  private isCreateMode = false
  private storageListener: ((changes: Record<string, chrome.storage.StorageChange>, area: string) => void) | undefined
  private unsubscribeAdminView: (() => void) | undefined
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined
  private isApiKeyVisible = false
  private statusClearTimer: ReturnType<typeof setTimeout> | undefined
  private availableModels: Array<{ id: string; name: string }> = []
  private isFetchingModels = false
  private onDocClickBound: ((e: MouseEvent) => void) | undefined

  connectedCallback(): void {
    if (this.bound) return
    this.bound = true

    hydrateMmIcons(this)
    initMmTooltipDelegation(this)
    this.bindEvents()

    const listScroll = this.querySelector<HTMLElement>('[data-ref="list-scroll"]')
    if (listScroll) bindScrollIndicator(listScroll)
    const detailScroll = this.querySelector<HTMLElement>('.mm-servers-detail-scroll')
    if (detailScroll) bindScrollIndicator(detailScroll)

    this.onDocClickBound = (e: MouseEvent) => {
      const modelShell = this.querySelector('.mm-model-input-suggestion-shell')
      if (modelShell && !modelShell.contains(e.target as Node)) {
        this.closeModelSuggestions()
      }
      const baseUrlShell = this.querySelector('.mm-base-url-input-suggestion-shell')
      if (baseUrlShell && !baseUrlShell.contains(e.target as Node)) {
        this.closeBaseUrlSuggestions()
      }
    }
    document.addEventListener('click', this.onDocClickBound)

    this.unsubscribeAutoLocalize = autoLocalize(this)

    this.unsubscribeAdminView = subscribeAdminViewActivated('models', () => {
      void this.reload()
    })

    this.unsubscribeLocale = subscribeLocale(() => {
      this.renderList()
    })

    if (typeof chrome !== 'undefined' && chrome?.storage?.onChanged) {
      this.storageListener = (changes, area) => {
        if (area === 'local' && changes[MODEL_PROFILES_STORAGE_KEY]) {
          void this.reload()
        }
      }
      chrome.storage.onChanged.addListener(this.storageListener)
    }

    void this.reload()
  }

  disconnectedCallback(): void {
    if (this.onDocClickBound) {
      document.removeEventListener('click', this.onDocClickBound)
      this.onDocClickBound = undefined
    }
    if (this.storageListener && typeof chrome !== 'undefined' && chrome?.storage?.onChanged) {
      chrome.storage.onChanged.removeListener(this.storageListener)
      this.storageListener = undefined
    }
    if (this.statusClearTimer) {
      clearTimeout(this.statusClearTimer)
      this.statusClearTimer = undefined
    }
    this.unsubscribeAdminView?.()
    this.unsubscribeAdminView = undefined
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAutoLocalize = undefined
    this.unsubscribeLocale?.()
    this.unsubscribeLocale = undefined
  }

  /**
   * Reload model channels store from chrome.storage.local (with localStorage fallback).
   */
  async reload(): Promise<void> {
    try {
      let raw: string | null = null
      if (typeof chrome !== 'undefined' && chrome?.storage?.local) {
        const data = await chrome.storage.local.get(MODEL_PROFILES_STORAGE_KEY)
        raw = (data[MODEL_PROFILES_STORAGE_KEY] as string | undefined) ?? null
      }
      if (!raw && typeof window !== 'undefined' && window.localStorage) {
        raw = window.localStorage.getItem(MODEL_PROFILES_STORAGE_KEY)
      }
      this.store = parseModelProfiles(raw)
    } catch {
      this.store = parseModelProfiles(null)
    }

    if (!this.selectedProfileId && !this.isCreateMode && this.store.profiles.length > 0) {
      this.selectedProfileId = this.store.activeProfileId || this.store.profiles[0].id
    }

    this.renderList()
    this.renderDetail()
  }

  private setStatus(message: string, isError = false, timeoutMs = 3500): void {
    const statusEl = this.querySelector<HTMLElement>('[data-ref="status"]')
    if (!statusEl) return
    statusEl.textContent = message
    statusEl.classList.toggle('text-mm-danger', isError)
    statusEl.classList.toggle('text-mm-success', !isError && Boolean(message))

    if (this.statusClearTimer) {
      clearTimeout(this.statusClearTimer)
      this.statusClearTimer = undefined
    }
    if (message && timeoutMs > 0) {
      this.statusClearTimer = setTimeout(() => {
        if (statusEl.textContent === message) {
          statusEl.textContent = ''
          statusEl.classList.remove('text-mm-danger', 'text-mm-success')
        }
      }, timeoutMs)
    }
  }

  private bindEvents(): void {
    this.querySelector('[data-action="add-model"]')?.addEventListener('click', () => {
      this.enterCreateMode()
    })

    this.querySelector('[data-action="save-model"]')?.addEventListener('click', () => {
      void this.saveCurrentForm()
    })

    this.querySelector('[data-action="delete-model"]')?.addEventListener('click', () => {
      void this.deleteCurrentProfile()
    })

    this.querySelector('[data-action="set-active-model"]')?.addEventListener('click', () => {
      void this.setActiveProfile()
    })

    this.querySelector('[data-action="test-model-connection"]')?.addEventListener('click', () => {
      void this.testCurrentConnection()
    })

    this.querySelector('[data-action="toggle-api-key"]')?.addEventListener('click', () => {
      this.toggleApiKeyVisibility()
    })

    const baseUrlInput = this.querySelector<HTMLInputElement>('[data-ref="base-url"]')
    baseUrlInput?.addEventListener('focus', () => {
      this.openBaseUrlSuggestions()
    })
    baseUrlInput?.addEventListener('input', () => {
      this.openBaseUrlSuggestions()
      this.renderBaseUrlSuggestions()
    })

    this.querySelector('[data-action="toggle-base-url-suggestions"]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.toggleBaseUrlSuggestions()
    })

    const baseUrlSuggestionsMenu = this.querySelector<HTMLElement>('[data-ref="base-url-suggestions-menu"]')
    baseUrlSuggestionsMenu?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-url]')
      if (!btn) return
      const selectedUrl = btn.dataset.url || ''
      const suggestionId = btn.dataset.suggestionId || ''
      const endpoint = btn.dataset.modelsEndpoint || ''

      if (baseUrlInput) {
        baseUrlInput.value = selectedUrl
        baseUrlInput.dispatchEvent(new Event('input', { bubbles: true }))
        baseUrlInput.dispatchEvent(new Event('change', { bubbles: true }))
      }

      const modelsEndpointInput = this.querySelector<HTMLInputElement>('[data-ref="models-endpoint"]')
      if (modelsEndpointInput) {
        if (suggestionId === 'magpie' || endpoint) {
          modelsEndpointInput.value = endpoint || (suggestionId === 'magpie' ? 'http://127.0.0.1:3425/v1/codex/models' : '/models')
          modelsEndpointInput.dispatchEvent(new Event('input', { bubbles: true }))
          modelsEndpointInput.dispatchEvent(new Event('change', { bubbles: true }))
        }
      }

      this.closeBaseUrlSuggestions()
      void this.fetchRemoteModelsList()
    })

    const modelIdInput = this.querySelector<HTMLInputElement>('[data-ref="model-id"]')
    modelIdInput?.addEventListener('focus', () => {
      this.openModelSuggestions()
    })
    modelIdInput?.addEventListener('input', () => {
      this.openModelSuggestions()
      this.renderModelSuggestions()
    })

    this.querySelector('[data-action="toggle-model-suggestions"]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.toggleModelSuggestions()
    })

    const suggestionsMenu = this.querySelector<HTMLElement>('[data-ref="model-suggestions-menu"]')
    suggestionsMenu?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-model-id]')
      if (!btn) return
      const modelId = btn.dataset.modelId
      if (modelId && modelIdInput) {
        modelIdInput.value = modelId
        modelIdInput.dispatchEvent(new Event('input', { bubbles: true }))
        modelIdInput.dispatchEvent(new Event('change', { bubbles: true }))
      }
      this.closeModelSuggestions()
    })

    this.querySelector('[data-action="fetch-models"]')?.addEventListener('click', () => {
      void this.fetchRemoteModelsList()
    })

    const selectEl = this.querySelector('#modelProviderSelect')
    selectEl?.addEventListener('mm-select-change', (event: Event) => {
      const customEv = event as CustomEvent<{ value: string }>
      this.handleProviderChange((customEv.detail?.value || 'custom') as AgentProviderType)
    })

    const providerInput = this.querySelector<HTMLInputElement>('input[data-ref="provider"]')
    providerInput?.addEventListener('change', () => {
      this.handleProviderChange((providerInput.value || 'custom') as AgentProviderType)
    })

    const listEl = this.querySelector<HTMLUListElement>('[data-ref="model-list"]')
    listEl?.addEventListener('click', (event) => {
      const item = (event.target as HTMLElement).closest<HTMLElement>('[data-profile-id]')
      if (!item) return
      const profileId = item.dataset.profileId
      if (profileId) {
        this.isCreateMode = false
        this.selectedProfileId = profileId
        this.renderList()
        this.renderDetail()
      }
    })
  }

  private toggleApiKeyVisibility(): void {
    const input = this.querySelector<HTMLInputElement>('[data-ref="api-key"]')
    const icon = this.querySelector<HTMLElement>('[data-ref="api-key-visibility-icon"]')
    if (!input || !icon) return

    this.isApiKeyVisible = !this.isApiKeyVisible
    input.type = this.isApiKeyVisible ? 'text' : 'password'
    setIconSlotKey(icon, this.isApiKeyVisible ? 'eyeOff' : 'eye')
  }

  private handleProviderChange(provider: AgentProviderType): void {
    const preset = AGENT_PRESETS[provider] || AGENT_PRESETS.custom
    const baseUrlInput = this.querySelector<HTMLInputElement>('[data-ref="base-url"]')
    const modelsEndpointInput = this.querySelector<HTMLInputElement>('[data-ref="models-endpoint"]')
    const modelIdInput = this.querySelector<HTMLInputElement>('[data-ref="model-id"]')
    const nameInput = this.querySelector<HTMLInputElement>('[data-ref="name"]')

    if (baseUrlInput && preset.baseUrl) {
      baseUrlInput.value = preset.baseUrl
    }
    if (modelsEndpointInput) {
      modelsEndpointInput.value = ''
    }
    if (modelIdInput && preset.defaultModel) {
      modelIdInput.value = preset.defaultModel
    }
    if (nameInput && (!nameInput.value || Object.values(AGENT_PRESETS).some((p) => p.name === nameInput.value))) {
      nameInput.value = preset.name
    }

    this.availableModels = [...(preset.models || [])]
    this.renderModelSuggestions()
    this.closeModelSuggestions()
  }

  private enterCreateMode(): void {
    this.isCreateMode = true
    this.selectedProfileId = null
    this.renderList()

    const defaultPreset = AGENT_PRESETS.deepseek
    const nameInput = this.querySelector<HTMLInputElement>('[data-ref="name"]')
    const baseUrlInput = this.querySelector<HTMLInputElement>('[data-ref="base-url"]')
    const modelsEndpointInput = this.querySelector<HTMLInputElement>('[data-ref="models-endpoint"]')
    const apiKeyInput = this.querySelector<HTMLInputElement>('[data-ref="api-key"]')
    const modelIdInput = this.querySelector<HTMLInputElement>('[data-ref="model-id"]')
    const whitelistInput = this.querySelector<HTMLInputElement>('[data-ref="whitelist"]')
    const blacklistInput = this.querySelector<HTMLInputElement>('[data-ref="blacklist"]')

    if (nameInput) nameInput.value = defaultPreset.name
    if (baseUrlInput) baseUrlInput.value = defaultPreset.baseUrl
    if (modelsEndpointInput) modelsEndpointInput.value = ''
    if (apiKeyInput) apiKeyInput.value = ''
    if (modelIdInput) modelIdInput.value = defaultPreset.defaultModel
    if (whitelistInput) whitelistInput.value = ''
    if (blacklistInput) blacklistInput.value = ''

    this.availableModels = [...defaultPreset.models]
    this.renderModelSuggestions()
    this.closeModelSuggestions()

    this.setProviderSelectValue('deepseek')

    const emptyPane = this.querySelector('[data-ref="detail-empty"]')
    const formPane = this.querySelector('[data-ref="detail-form"]')
    if (emptyPane) emptyPane.classList.add('hidden')
    if (formPane) formPane.classList.remove('hidden')

    this.setStatus('')
  }

  private setProviderSelectValue(provider: string): void {
    const providerInput = this.querySelector<HTMLInputElement>('input[data-ref="provider"]')
    if (!providerInput) return
    providerInput.value = provider

    const selectEl = providerInput.closest('mm-select')
    if (selectEl) {
      const option = selectEl.querySelector<HTMLElement>(`[data-value="${provider}"]`)
      const valueEl = selectEl.querySelector('[data-ref="select-value"]')
      if (option && valueEl) {
        valueEl.textContent = option.dataset.label || option.textContent?.trim() || ''
        selectEl.querySelectorAll<HTMLElement>('[data-value]').forEach((opt) => {
          opt.setAttribute('aria-selected', String(opt === option))
        })
      }
    }
  }

  private renderList(): void {
    const listEl = this.querySelector<HTMLUListElement>('[data-ref="model-list"]')
    const emptyNotice = this.querySelector<HTMLElement>('[data-ref="model-list-empty"]')
    const scrollContainer = this.querySelector<HTMLElement>('[data-ref="list-scroll"]')
    if (!listEl || !this.store) return

    listEl.replaceChildren()
    const profiles = this.store.profiles

    if (profiles.length === 0) {
      listEl.classList.add('hidden')
      emptyNotice?.classList.remove('hidden')
      scrollContainer?.classList.add('is-empty')
      return
    }

    listEl.classList.remove('hidden')
    emptyNotice?.classList.add('hidden')
    scrollContainer?.classList.remove('is-empty')

    for (const profile of profiles) {
      const isSelected = !this.isCreateMode && profile.id === this.selectedProfileId
      const isActive = profile.id === this.store.activeProfileId
      const preset = AGENT_PRESETS[profile.config.provider] || AGENT_PRESETS.custom

      const li = document.createElement('li')
      li.className = 'mm-options-service-row'
      li.dataset.profileId = profile.id

      const card = document.createElement('div')
      card.className = 'mm-options-service-card'
      card.setAttribute('role', 'option')
      card.dataset.profileId = profile.id
      card.setAttribute('aria-selected', String(isSelected))

      const body = document.createElement('button')
      body.type = 'button'
      body.className = 'mm-options-service-item-body'

      const label = document.createElement('span')
      label.className = 'mm-options-service-item-label'
      label.textContent = profile.name

      const meta = document.createElement('span')
      meta.className = 'mm-options-service-item-meta'
      meta.textContent = `${profile.config.model} · ${profile.config.baseUrl || preset.baseUrl}`

      const badges = document.createElement('span')
      badges.className = 'mm-options-service-item-badges'

      const providerBadge = document.createElement('span')
      providerBadge.className = 'mm-options-service-badge'
      providerBadge.textContent = preset.name
      badges.appendChild(providerBadge)

      if (isActive) {
        const activeBadge = document.createElement('span')
        activeBadge.className = 'mm-options-service-badge is-active'
        activeBadge.textContent = t('models.active')
        badges.appendChild(activeBadge)
      }

      body.append(label, meta, badges)
      card.appendChild(body)
      li.appendChild(card)
      listEl.appendChild(li)
    }
  }

  private renderDetail(): void {
    const emptyPane = this.querySelector('[data-ref="detail-empty"]')
    const formPane = this.querySelector('[data-ref="detail-form"]')
    if (!emptyPane || !formPane || !this.store) return

    if (this.isCreateMode) {
      emptyPane.classList.add('hidden')
      formPane.classList.remove('hidden')
      return
    }

    const profile = this.store.profiles.find((p) => p.id === this.selectedProfileId)
    if (!profile) {
      emptyPane.classList.remove('hidden')
      formPane.classList.add('hidden')
      return
    }

    emptyPane.classList.add('hidden')
    formPane.classList.remove('hidden')

    const nameInput = this.querySelector<HTMLInputElement>('[data-ref="name"]')
    const baseUrlInput = this.querySelector<HTMLInputElement>('[data-ref="base-url"]')
    const modelsEndpointInput = this.querySelector<HTMLInputElement>('[data-ref="models-endpoint"]')
    const apiKeyInput = this.querySelector<HTMLInputElement>('[data-ref="api-key"]')
    const modelIdInput = this.querySelector<HTMLInputElement>('[data-ref="model-id"]')
    const whitelistInput = this.querySelector<HTMLInputElement>('[data-ref="whitelist"]')
    const blacklistInput = this.querySelector<HTMLInputElement>('[data-ref="blacklist"]')

    if (nameInput) nameInput.value = profile.name
    if (baseUrlInput) baseUrlInput.value = profile.config.baseUrl || ''
    if (modelsEndpointInput) modelsEndpointInput.value = profile.config.modelsEndpoint || ''
    if (apiKeyInput) apiKeyInput.value = profile.config.apiKey || ''
    if (modelIdInput) modelIdInput.value = profile.config.model
    if (whitelistInput) whitelistInput.value = (profile.filter?.whitelist || []).join(', ')
    if (blacklistInput) blacklistInput.value = (profile.filter?.blacklist || []).join(', ')

    const preset = AGENT_PRESETS[profile.config.provider] || AGENT_PRESETS.custom
    const modelItems = [...(preset.models || [])]
    if (profile.config.model && !modelItems.some((m) => m.id === profile.config.model)) {
      modelItems.unshift({ id: profile.config.model, name: profile.config.model })
    }
    this.availableModels = modelItems
    this.renderModelSuggestions()
    this.closeModelSuggestions()

    this.setProviderSelectValue(profile.config.provider)
  }

  private async saveCurrentForm(): Promise<void> {
    if (!this.store) return

    const name = this.querySelector<HTMLInputElement>('[data-ref="name"]')?.value.trim() || 'Custom Channel'
    const provider = (this.querySelector<HTMLInputElement>('input[data-ref="provider"]')?.value || 'custom') as AgentProviderType
    const baseUrl = this.querySelector<HTMLInputElement>('[data-ref="base-url"]')?.value.trim() || AGENT_PRESETS[provider]?.baseUrl
    const modelsEndpoint = this.querySelector<HTMLInputElement>('[data-ref="models-endpoint"]')?.value.trim() || undefined
    const apiKey = this.querySelector<HTMLInputElement>('[data-ref="api-key"]')?.value.trim() || undefined
    const model = this.querySelector<HTMLInputElement>('[data-ref="model-id"]')?.value.trim() || 'default'

    const whitelist = (this.querySelector<HTMLInputElement>('[data-ref="whitelist"]')?.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const blacklist = (this.querySelector<HTMLInputElement>('[data-ref="blacklist"]')?.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    const effectiveId = this.isCreateMode || !this.selectedProfileId ? `channel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` : this.selectedProfileId

    const nextProfile: AgentModelProfile = {
      id: effectiveId,
      name,
      config: {
        provider,
        baseUrl,
        modelsEndpoint,
        apiKey,
        model,
        stream: true,
      },
      filter: whitelist.length > 0 || blacklist.length > 0 ? { whitelist, blacklist } : undefined,
    }

    const updatedStore = upsertModelProfile(this.store, nextProfile)
    this.store = updatedStore
    this.selectedProfileId = effectiveId
    this.isCreateMode = false

    const serialized = serializeModelProfiles(updatedStore)
    await chrome.storage.local.set({ [MODEL_PROFILES_STORAGE_KEY]: serialized })
    this.renderList()
    this.renderDetail()
    this.setStatus(t('models.saved'))
  }

  private async deleteCurrentProfile(): Promise<void> {
    if (!this.store || !this.selectedProfileId || this.store.profiles.length <= 1) return
    if (!window.confirm(t('models.deleteConfirm'))) return

    const updatedStore = deleteModelProfile(this.store, this.selectedProfileId)
    this.store = updatedStore
    this.selectedProfileId = updatedStore.profiles[0].id
    this.isCreateMode = false

    const serialized = serializeModelProfiles(updatedStore)
    await chrome.storage.local.set({ [MODEL_PROFILES_STORAGE_KEY]: serialized })
    this.renderList()
    this.renderDetail()
    this.setStatus(t('models.delete'))
  }

  private async setActiveProfile(): Promise<void> {
    if (!this.store || !this.selectedProfileId) return
    const updatedStore = setActiveModelProfile(this.store, this.selectedProfileId)
    this.store = updatedStore

    const serialized = serializeModelProfiles(updatedStore)
    await chrome.storage.local.set({ [MODEL_PROFILES_STORAGE_KEY]: serialized })
    this.renderList()
    this.setStatus(t('models.active'))
  }

  private async testCurrentConnection(): Promise<void> {
    const testBtnText = this.querySelector<HTMLElement>('[data-ref="test-btn-text"]')
    if (testBtnText) testBtnText.textContent = t('models.testing')
    this.setStatus(t('models.testing'))

    const provider = (this.querySelector<HTMLInputElement>('input[data-ref="provider"]')?.value || 'custom') as AgentProviderType
    const baseUrl = this.querySelector<HTMLInputElement>('[data-ref="base-url"]')?.value.trim() || AGENT_PRESETS[provider]?.baseUrl
    const modelsEndpoint = this.querySelector<HTMLInputElement>('[data-ref="models-endpoint"]')?.value.trim() || undefined
    const apiKey = this.querySelector<HTMLInputElement>('[data-ref="api-key"]')?.value.trim() || undefined
    const model = this.querySelector<HTMLInputElement>('[data-ref="model-id"]')?.value.trim() || 'default'

    try {
      const res = await testAgentConnection({
        provider,
        baseUrl,
        modelsEndpoint,
        apiKey,
        model,
      })

      if (res.ok) {
        const msg = `${t('models.connectionSuccessful')} (${res.latencyMs}ms)`
        if (testBtnText) testBtnText.textContent = `OK (${res.latencyMs}ms)`
        this.setStatus(msg)
      } else {
        const msg = `${t('models.connectionFailed')}: ${res.error || 'Request failed'}`
        if (testBtnText) testBtnText.textContent = 'Error'
        this.setStatus(msg, true, 6000)
      }
    } catch (err) {
      const msg = `${t('models.connectionFailed')}: ${err instanceof Error ? err.message : String(err)}`
      if (testBtnText) testBtnText.textContent = 'Error'
      this.setStatus(msg, true, 6000)
    } finally {
      setTimeout(() => {
        if (testBtnText) testBtnText.textContent = t('models.testConnection')
      }, 3000)
    }
  }

  private getBaseUrlSuggestionsForCurrentProvider(): BaseUrlSuggestion[] {
    const provider = (this.querySelector<HTMLInputElement>('input[data-ref="provider"]')?.value || 'openai') as string
    return BASE_URL_SUGGESTIONS[provider] || BASE_URL_SUGGESTIONS.openai || []
  }

  private openBaseUrlSuggestions(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="base-url-suggestions-menu"]')
    if (!menu) return
    this.renderBaseUrlSuggestions()
    menu.classList.remove('hidden')
  }

  private closeBaseUrlSuggestions(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="base-url-suggestions-menu"]')
    menu?.classList.add('hidden')
  }

  private toggleBaseUrlSuggestions(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="base-url-suggestions-menu"]')
    if (!menu) return
    if (menu.classList.contains('hidden')) {
      this.openBaseUrlSuggestions()
    } else {
      this.closeBaseUrlSuggestions()
    }
  }

  private renderBaseUrlSuggestions(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="base-url-suggestions-menu"]')
    const input = this.querySelector<HTMLInputElement>('[data-ref="base-url"]')
    if (!menu) return

    menu.replaceChildren()
    const query = (input?.value || '').trim().toLowerCase()
    const suggestions = this.getBaseUrlSuggestionsForCurrentProvider()

    const filtered = suggestions.filter((item) => {
      if (!query) return true
      return item.label.toLowerCase().includes(query) || item.url.toLowerCase().includes(query) || item.id.toLowerCase().includes(query)
    })

    if (filtered.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'mm-model-suggestion-empty'
      empty.textContent = 'No suggestions for this provider'
      menu.appendChild(empty)
      return
    }

    for (const item of filtered) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'mm-model-suggestion-item'
      if (input && input.value.trim() === item.url) {
        btn.classList.add('is-selected')
        btn.setAttribute('aria-selected', 'true')
      } else {
        btn.setAttribute('aria-selected', 'false')
      }
      btn.dataset.url = item.url
      btn.dataset.suggestionId = item.id
      btn.dataset.modelsEndpoint = item.modelsEndpoint || ''
      btn.setAttribute('role', 'option')

      const idSpan = document.createElement('span')
      idSpan.className = 'mm-model-suggestion-id'
      idSpan.textContent = item.label
      btn.appendChild(idSpan)

      const urlSpan = document.createElement('span')
      urlSpan.className = 'mm-model-suggestion-name'
      urlSpan.textContent = item.url
      btn.appendChild(urlSpan)

      menu.appendChild(btn)
    }
  }

  private openModelSuggestions(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="model-suggestions-menu"]')
    if (!menu) return
    this.renderModelSuggestions()
    menu.classList.remove('hidden')
  }

  private closeModelSuggestions(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="model-suggestions-menu"]')
    menu?.classList.add('hidden')
  }

  private toggleModelSuggestions(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="model-suggestions-menu"]')
    if (!menu) return
    if (menu.classList.contains('hidden')) {
      this.openModelSuggestions()
    } else {
      this.closeModelSuggestions()
    }
  }

  private renderModelSuggestions(): void {
    const menu = this.querySelector<HTMLElement>('[data-ref="model-suggestions-menu"]')
    const input = this.querySelector<HTMLInputElement>('[data-ref="model-id"]')
    if (!menu) return

    menu.replaceChildren()
    const query = (input?.value || '').trim().toLowerCase()

    const filtered = this.availableModels.filter((item) => {
      if (!query) return true
      return item.id.toLowerCase().includes(query) || item.name.toLowerCase().includes(query)
    })

    if (filtered.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'mm-model-suggestion-empty'
      empty.textContent = t('models.selectOrTypeModel')
      menu.appendChild(empty)
      return
    }

    for (const item of filtered) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'mm-model-suggestion-item'
      if (input && input.value.trim() === item.id) {
        btn.classList.add('is-selected')
        btn.setAttribute('aria-selected', 'true')
      } else {
        btn.setAttribute('aria-selected', 'false')
      }
      btn.dataset.modelId = item.id
      btn.setAttribute('role', 'option')

      const idSpan = document.createElement('span')
      idSpan.className = 'mm-model-suggestion-id'
      idSpan.textContent = item.id
      btn.appendChild(idSpan)

      if (item.name && item.name !== item.id) {
        const nameSpan = document.createElement('span')
        nameSpan.className = 'mm-model-suggestion-name'
        nameSpan.textContent = item.name
        btn.appendChild(nameSpan)
      }

      menu.appendChild(btn)
    }
  }

  private async fetchRemoteModelsList(): Promise<void> {
    if (this.isFetchingModels) return

    const fetchBtn = this.querySelector<HTMLButtonElement>('[data-action="fetch-models"]')
    const fetchIcon = this.querySelector<HTMLElement>('[data-ref="fetch-models-icon"]')
    const fetchText = this.querySelector<HTMLElement>('[data-ref="fetch-models-text"]')
    const provider = (this.querySelector<HTMLInputElement>('input[data-ref="provider"]')?.value || 'custom') as AgentProviderType
    const baseUrl = this.querySelector<HTMLInputElement>('[data-ref="base-url"]')?.value.trim() || AGENT_PRESETS[provider]?.baseUrl
    const modelsEndpoint = this.querySelector<HTMLInputElement>('[data-ref="models-endpoint"]')?.value.trim() || undefined
    const apiKey = this.querySelector<HTMLInputElement>('[data-ref="api-key"]')?.value.trim() || undefined

    this.isFetchingModels = true
    if (fetchBtn) fetchBtn.disabled = true
    if (fetchIcon) setIconSlotLoading(fetchIcon, true)
    if (fetchText) fetchText.textContent = t('models.fetchingModels')

    try {
      const res = await fetchRemoteModels({
        provider,
        baseUrl,
        modelsEndpoint,
        apiKey,
        model: '',
      })

      if (res.ok && res.models.length > 0) {
        const map = new Map<string, { id: string; name: string }>()
        for (const m of res.models) {
          map.set(m.id, m)
        }
        for (const m of this.availableModels) {
          if (!map.has(m.id)) {
            map.set(m.id, m)
          }
        }
        this.availableModels = Array.from(map.values())
        this.openModelSuggestions()
        this.setStatus(t('models.fetchModelsSuccess', { count: res.models.length }))
      } else {
        const errMsg = res.error ? `${t('models.fetchModelsFailed')}: ${res.error}` : t('models.fetchModelsFailed')
        this.setStatus(errMsg, true, 6000)
      }
    } catch (err) {
      const msg = `${t('models.fetchModelsFailed')}: ${err instanceof Error ? err.message : String(err)}`
      this.setStatus(msg, true, 6000)
    } finally {
      this.isFetchingModels = false
      if (fetchBtn) fetchBtn.disabled = false
      if (fetchIcon) setIconSlotLoading(fetchIcon, false)
      if (fetchText) fetchText.textContent = t('models.fetchModels')
    }
  }
}

/**
 * Register mm-models-app custom element.
 */
export function defineMmModelsApp(): void {
  if (!customElements.get('mm-models-app')) {
    customElements.define('mm-models-app', MmModelsApp)
  }
}
