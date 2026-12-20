/**
 * Extension Admin panel (`#agents/local`) for managing:
 *   1. Browser-local ONNX LLM models (WebGPU / WASM via Transformers.js)
 *   2. Unified Granite 97M INT8 Capability Embedding model (Tools + Skills + Scripts)
 */

import { ensureExtensionLocalWorkers } from '@ext/shared/local-workers'
import { hasStoredExtensionModelProfiles, loadExtensionModelProfilesStore, saveExtensionModelProfilesStore } from '@ext/shared/model-profiles-vault'
import { clearBrowserLocalModelStorage, ensureBrowserLocalModel } from '@shared/agent/browser-local-client'
import {
  getCapabilityEmbeddingMirrorUrl,
  inspectCapabilityEmbeddingModelCache,
  isCapabilityEmbeddingEnabled,
  isCapabilityEmbeddingMarkedReady,
  setCapabilityEmbeddingEnabled,
  setCapabilityEmbeddingMirrorUrl,
} from '@shared/agent/capability-embedding-cache'
import { clearCapabilityEmbeddingStorage, ensureCapabilityEmbeddingModel } from '@shared/agent/capability-embedding-client'
import { CAPABILITY_EMBEDDING_MODEL_SPEC } from '@shared/agent/capability-retrieval-types'
import { formatModelBytes, getLocalModelMirrorUrl, getLocalModelSpec, inspectLocalModelCache, isLocalModelMarkedReady, setLocalModelMirrorUrl } from '@shared/agent/local-models'
import { parseModelProfiles, setActiveModelProfile, upsertModelProfile } from '@shared/agent/model-profiles'
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import type { MmButton } from '../mm-form-components/mm-button'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateMmIcons } from '../mm-icons'
import { showMmNotification } from '../mm-notification'

export class MmLocalModelsApp extends HTMLElement {
  private bound = false
  private unsubscribeAutoLocalize: (() => void) | undefined
  private unsubscribeAdminView: (() => void) | undefined
  private unsubscribeLocale: (() => void) | undefined

  connectedCallback(): void {
    if (this.bound) return
    this.bound = true

    ensureExtensionLocalWorkers()
    hydrateMmIcons(this)
    const scroller = this.querySelector<HTMLElement>('.mm-servers-detail-scroll')
    if (scroller) bindScrollIndicator(scroller)

    this.bindEvents()
    this.unsubscribeAutoLocalize = autoLocalize(this)
    this.unsubscribeAdminView = subscribeAdminViewActivated('agents', (route) => {
      if (route.subview === 'local') {
        void this.refreshAll()
      }
    })
    this.unsubscribeLocale = subscribeLocale(() => {
      void this.refreshAll()
    })

    const localMirror = this.querySelector<HTMLInputElement>('[data-ref="local-llm-mirror"]')
    if (localMirror) localMirror.value = getLocalModelMirrorUrl()
    const embMirror = this.querySelector<HTMLInputElement>('[data-ref="embedding-mirror"]')
    if (embMirror) embMirror.value = getCapabilityEmbeddingMirrorUrl()

    void this.refreshAll()
  }

  disconnectedCallback(): void {
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAdminView?.()
    this.unsubscribeLocale?.()
  }

  private getSelectedModelId(): string {
    return this.querySelector<HTMLInputElement>('[data-ref="local-llm-model"]')?.value || 'qwen3.5-0.8b-q4'
  }

  private bindEvents(): void {
    this.querySelector('[data-ref="local-llm-model"]')?.addEventListener('change', () => {
      void this.refreshLocalLlmState()
    })

    this.querySelector('[data-ref="local-llm-mirror"]')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLInputElement).value
      setLocalModelMirrorUrl(val)
    })

    this.querySelector('[data-ref="embedding-mirror"]')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLInputElement).value
      setCapabilityEmbeddingMirrorUrl(val)
    })

    this.querySelector<HTMLInputElement>('[data-ref="embedding-enabled"]')?.addEventListener('change', (ev) => {
      const input = ev.currentTarget as HTMLInputElement
      void this.handleToggleEmbedding(input.checked)
    })

    this.querySelector('[data-action="local-llm-download"]')?.addEventListener('click', () => {
      void this.handleDownloadLocalLlm()
    })
    this.querySelector('[data-action="local-llm-activate"]')?.addEventListener('click', () => {
      void this.handleActivateLocalLlm()
    })
    this.querySelector('[data-action="local-llm-clear"]')?.addEventListener('click', () => {
      void this.handleClearLocalLlm()
    })

    this.querySelector('[data-action="embedding-download"]')?.addEventListener('click', () => {
      void this.handleDownloadEmbedding()
    })
    this.querySelector('[data-action="embedding-clear"]')?.addEventListener('click', () => {
      void this.handleClearEmbedding()
    })
  }

  private async refreshAll(): Promise<void> {
    await Promise.all([this.refreshLocalLlmState(), this.refreshEmbeddingState()])
  }

  private async refreshLocalLlmState(): Promise<void> {
    const spec = getLocalModelSpec(this.getSelectedModelId())
    const info = await inspectLocalModelCache(spec.repository)
    const ready = isLocalModelMarkedReady(spec.id) || (info.fileCount > 0 && info.bytes >= spec.estimatedBytes * 0.7)

    const cacheEl = this.querySelector<HTMLElement>('[data-ref="local-llm-cache"]')
    if (cacheEl) {
      cacheEl.textContent = t('agents.localLlmCacheLabel').replace('{files}', String(info.fileCount)).replace('{size}', formatModelBytes(info.bytes))
    }
    const statusEl = this.querySelector<HTMLElement>('[data-ref="local-llm-status"]')
    if (statusEl) {
      statusEl.textContent = ready ? t('agents.localLlmStatusReady') : t('agents.localLlmStatusIdle')
    }
  }

  private async refreshEmbeddingState(): Promise<void> {
    const info = await inspectCapabilityEmbeddingModelCache()
    const ready = isCapabilityEmbeddingMarkedReady() || (info.fileCount > 0 && info.bytes >= CAPABILITY_EMBEDDING_MODEL_SPEC.estimatedBytes * 0.7)
    const enabled = isCapabilityEmbeddingEnabled()

    const sw = this.querySelector<HTMLInputElement>('[data-ref="embedding-enabled"]')
    if (sw) sw.checked = enabled

    const cacheEl = this.querySelector<HTMLElement>('[data-ref="embedding-cache"]')
    if (cacheEl) {
      cacheEl.textContent = t('agents.localLlmCacheLabel').replace('{files}', String(info.fileCount)).replace('{size}', formatModelBytes(info.bytes))
    }
    const statusEl = this.querySelector<HTMLElement>('[data-ref="embedding-status"]')
    if (statusEl) {
      statusEl.textContent = ready ? t('agents.localLlmStatusReady') : t('agents.localLlmStatusIdle')
    }
  }

  private async handleDownloadLocalLlm(): Promise<void> {
    const spec = getLocalModelSpec(this.getSelectedModelId())
    const mirror = this.querySelector<HTMLInputElement>('[data-ref="local-llm-mirror"]')?.value.trim() || ''
    setLocalModelMirrorUrl(mirror)

    const btn = this.querySelector<MmButton>('[data-action="local-llm-download"]')
    const statusEl = this.querySelector<HTMLElement>('[data-ref="local-llm-status"]')
    btn?.setState?.('loading')

    try {
      await ensureBrowserLocalModel({
        modelId: spec.id,
        mirrorUrl: mirror,
        onProgress: (p) => {
          if (!statusEl) return
          if (p.phase === 'downloading') {
            statusEl.textContent = t('agents.localLlmStatusDownloading').replace('{percent}', String(p.percent ?? 0))
          } else if (p.phase === 'preparing') {
            statusEl.textContent = t('agents.localLlmStatusPreparing')
          } else if (p.phase === 'ready') {
            statusEl.textContent = t('agents.localLlmStatusReady')
          } else if (p.phase === 'failed') {
            statusEl.textContent = t('agents.localLlmStatusFailed')
          }
        },
      })
      showMmNotification(t('agents.localLlmDownloadSuccessToast').replace('{model}', spec.name), 'success')
    } catch {
      showMmNotification(t('agents.localLlmDownloadFailedToast'), 'error')
    } finally {
      btn?.setState?.('idle')
      await this.refreshLocalLlmState()
    }
  }

  private async handleActivateLocalLlm(): Promise<void> {
    const spec = getLocalModelSpec(this.getSelectedModelId())
    const store = (await hasStoredExtensionModelProfiles()) ? await loadExtensionModelProfilesStore() : parseModelProfiles(null)
    const profileId = 'browser-local-default'
    let next = upsertModelProfile(store, {
      id: profileId,
      name: 'Browser Local (Web)',
      config: {
        provider: 'browser-local',
        model: spec.id,
        baseUrl: 'browser://local-onnx',
        stream: true,
      },
    })
    next = setActiveModelProfile(next, profileId)
    await saveExtensionModelProfilesStore(next)
    showMmNotification(t('agents.localLlmActivatedToast').replace('{model}', spec.name), 'success')
  }

  private async handleClearLocalLlm(): Promise<void> {
    const spec = getLocalModelSpec(this.getSelectedModelId())
    const removed = await clearBrowserLocalModelStorage(spec.repository)
    showMmNotification(t('agents.localLlmClearedToast').replace('{count}', String(removed)), 'info')
    await this.refreshLocalLlmState()
  }

  private async handleToggleEmbedding(checked: boolean): Promise<void> {
    if (!checked) {
      setCapabilityEmbeddingEnabled(false)
      await this.refreshEmbeddingState()
      return
    }
    const info = await inspectCapabilityEmbeddingModelCache()
    const cached = isCapabilityEmbeddingMarkedReady() || (info.fileCount > 0 && info.bytes >= CAPABILITY_EMBEDDING_MODEL_SPEC.estimatedBytes * 0.7)
    if (cached) {
      setCapabilityEmbeddingEnabled(true)
      await this.refreshEmbeddingState()
      return
    }
    await this.handleDownloadEmbedding()
  }

  private async handleDownloadEmbedding(): Promise<void> {
    const mirror = this.querySelector<HTMLInputElement>('[data-ref="embedding-mirror"]')?.value.trim() || ''
    setCapabilityEmbeddingMirrorUrl(mirror)

    const btn = this.querySelector<MmButton>('[data-action="embedding-download"]')
    const statusEl = this.querySelector<HTMLElement>('[data-ref="embedding-status"]')
    btn?.setState?.('loading')

    try {
      await ensureCapabilityEmbeddingModel({
        mirrorUrl: mirror,
        onProgress: (p) => {
          if (!statusEl) return
          if (p.phase === 'downloading') {
            statusEl.textContent = t('agents.localLlmStatusDownloading').replace('{percent}', String(p.percent ?? 0))
          } else if (p.phase === 'preparing') {
            statusEl.textContent = t('agents.localLlmStatusPreparing')
          } else if (p.phase === 'ready') {
            statusEl.textContent = t('agents.localLlmStatusReady')
          } else if (p.phase === 'failed') {
            statusEl.textContent = t('agents.localLlmStatusFailed')
          }
        },
      })
      setCapabilityEmbeddingEnabled(true)
      showMmNotification(t('agents.embeddingReadyToast'), 'success')
    } catch {
      setCapabilityEmbeddingEnabled(false)
      showMmNotification(t('agents.embeddingFailedToast'), 'error')
    } finally {
      btn?.setState?.('idle')
      await this.refreshEmbeddingState()
    }
  }

  private async handleClearEmbedding(): Promise<void> {
    const removed = await clearCapabilityEmbeddingStorage()
    setCapabilityEmbeddingEnabled(false)
    showMmNotification(t('agents.embeddingClearedToast').replace('{count}', String(removed)), 'info')
    await this.refreshEmbeddingState()
  }
}

export function defineMmLocalModelsApp(): void {
  if (!customElements.get('mm-local-models-app')) {
    customElements.define('mm-local-models-app', MmLocalModelsApp)
  }
}
