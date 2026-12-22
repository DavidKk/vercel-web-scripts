/**
 * Extension Admin panel (`#agents/embedding`) for managing the unified
 * Granite 97M INT8 multilingual capability embedding model (Tools + Skills + Scripts).
 */

import { ensureExtensionLocalWorkers } from '@ext/shared/local-workers'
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
import { autoLocalize, subscribeLocale, t } from '@shared/i18n'

import { subscribeAdminViewActivated } from '../admin/mm-admin-view-lifecycle'
import type { MmButton } from '../mm-form-components/mm-button'
import { bindScrollIndicator } from '../mm-form-components/scroll-indicator'
import { hydrateMmIcons } from '../mm-icons'
import { showMmNotification } from '../mm-notification'

export class MmEmbeddingApp extends HTMLElement {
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
      if (route.subview === 'embedding') {
        void this.refreshEmbeddingState()
      }
    })
    this.unsubscribeLocale = subscribeLocale(() => {
      void this.refreshEmbeddingState()
    })

    const embMirror = this.querySelector<HTMLInputElement>('[data-ref="embedding-mirror"]')
    if (embMirror) embMirror.value = getCapabilityEmbeddingMirrorUrl()

    void this.refreshEmbeddingState()
  }

  disconnectedCallback(): void {
    this.unsubscribeAutoLocalize?.()
    this.unsubscribeAdminView?.()
    this.unsubscribeLocale?.()
  }

  private getMmButton(selector: string): MmButton | null {
    const el = this.querySelector<HTMLElement>(selector)
    return (el?.closest('mm-button') as MmButton | null) ?? null
  }

  private bindEvents(): void {
    this.querySelector('[data-ref="embedding-mirror"]')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLInputElement).value
      setCapabilityEmbeddingMirrorUrl(val)
    })

    this.querySelector<HTMLInputElement>('[data-ref="embedding-enabled"]')?.addEventListener('change', (ev) => {
      const input = ev.currentTarget as HTMLInputElement
      void this.handleToggleEmbedding(input.checked)
    })

    this.querySelector('[data-action="embedding-download"]')?.addEventListener('click', () => {
      void this.handleDownloadEmbedding()
    })
    this.querySelector('[data-action="embedding-clear"]')?.addEventListener('click', () => {
      void this.handleClearEmbedding()
    })
  }

  private async refreshEmbeddingState(): Promise<void> {
    const info = await inspectCapabilityEmbeddingModelCache()
    const ready = isCapabilityEmbeddingMarkedReady() || (info.fileCount > 0 && info.bytes >= CAPABILITY_EMBEDDING_MODEL_SPEC.estimatedBytes * 0.7)
    const enabled = isCapabilityEmbeddingEnabled()

    const sw = this.querySelector<HTMLInputElement>('[data-ref="embedding-enabled"]')
    if (sw) sw.checked = enabled

    const statusEl = this.querySelector<HTMLElement>('[data-ref="embedding-status"]')
    if (statusEl) {
      statusEl.textContent = ready ? t('agents.localLlmStatusReady') : t('agents.localLlmStatusIdle')
      statusEl.classList.toggle('border-emerald-500/30', ready)
      statusEl.classList.toggle('bg-emerald-500/10', ready)
      statusEl.classList.toggle('text-emerald-700', ready)
      statusEl.classList.toggle('dark:text-emerald-300', ready)
      statusEl.classList.toggle('border-mm-border-light', !ready)
      statusEl.classList.toggle('bg-mm-muted', !ready)
      statusEl.classList.toggle('text-mm-text-muted', !ready)
    }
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

    const btn = this.getMmButton('[data-action="embedding-download"]')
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

export function defineMmEmbeddingApp(): void {
  if (!customElements.get('mm-embedding-app')) {
    customElements.define('mm-embedding-app', MmEmbeddingApp)
  }
}
