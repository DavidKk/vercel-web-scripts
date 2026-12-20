'use client'

import { useCallback, useEffect, useState } from 'react'
import { LuCpu, LuDownload, LuSparkles, LuTrash2 } from 'react-icons/lu'

import { useWorkspaceAgent } from '@/components/agent/workspace-agent'
import { ensureServiceLocalWorkers } from '@/components/agent/workspace-agent/localWorkers'
import { useLocale } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Input, Select, type SelectOption, Switch } from '@/components/ui'
import { clearBrowserLocalModelStorage, ensureBrowserLocalModel } from '@/shared/agent/browser-local-client'
import {
  getCapabilityEmbeddingMirrorUrl,
  inspectCapabilityEmbeddingModelCache,
  isCapabilityEmbeddingEnabled,
  isCapabilityEmbeddingMarkedReady,
  setCapabilityEmbeddingEnabled,
  setCapabilityEmbeddingMirrorUrl,
  subscribeCapabilityEmbeddingSettings,
} from '@/shared/agent/capability-embedding-cache'
import { clearCapabilityEmbeddingStorage, ensureCapabilityEmbeddingModel } from '@/shared/agent/capability-embedding-client'
import { CAPABILITY_EMBEDDING_MODEL_SPEC } from '@/shared/agent/capability-retrieval-types'
import {
  formatModelBytes,
  getLocalModelMirrorUrl,
  getLocalModelSpec,
  inspectLocalModelCache,
  isLocalModelMarkedReady,
  LOCAL_BROWSER_MODELS,
  type LocalModelCacheInfo,
  setLocalModelMirrorUrl,
} from '@/shared/agent/local-models'

const EMPTY_CACHE: LocalModelCacheInfo = { supported: true, fileCount: 0, bytes: 0 }

/**
 * Settings card for Web (browser-local) ONNX LLM models and unified Granite 97M INT8
 * Capability Embedding used by Kiki inside the Magky web workspace.
 */
export function LocalWebModelCard() {
  const { locale } = useLocale()
  const isZh = locale === 'zh' || locale === 'cht'
  const { selectModel } = useWorkspaceAgent()
  const { success: notifySuccess, error: notifyError } = useNotification()

  const [selectedModelId, setSelectedModelId] = useState<string>(LOCAL_BROWSER_MODELS[0].id)
  const [localMirror, setLocalMirror] = useState('')
  const [localCache, setLocalCache] = useState<LocalModelCacheInfo>(EMPTY_CACHE)
  const [localReady, setLocalReady] = useState(false)
  const [localStatus, setLocalStatus] = useState<string>('')
  const [localBusy, setLocalBusy] = useState(false)

  const [embEnabled, setEmbEnabled] = useState(false)
  const [embMirror, setEmbMirror] = useState('')
  const [embCache, setEmbCache] = useState<LocalModelCacheInfo>(EMPTY_CACHE)
  const [embReady, setEmbReady] = useState(false)
  const [embStatus, setEmbStatus] = useState<string>('')
  const [embBusy, setEmbBusy] = useState(false)

  const modelOptions: SelectOption[] = LOCAL_BROWSER_MODELS.map((m) => ({
    value: m.id,
    label: m.name,
  }))

  const refreshLocal = useCallback(async (modelId: string) => {
    const spec = getLocalModelSpec(modelId)
    const info = await inspectLocalModelCache(spec.repository)
    setLocalCache(info)
    setLocalReady(isLocalModelMarkedReady(spec.id) || (info.fileCount > 0 && info.bytes >= spec.estimatedBytes * 0.7))
  }, [])

  const refreshEmb = useCallback(async () => {
    const info = await inspectCapabilityEmbeddingModelCache()
    setEmbCache(info)
    setEmbEnabled(isCapabilityEmbeddingEnabled())
    setEmbReady(isCapabilityEmbeddingMarkedReady() || (info.fileCount > 0 && info.bytes >= CAPABILITY_EMBEDDING_MODEL_SPEC.estimatedBytes * 0.7))
  }, [])

  useEffect(() => {
    ensureServiceLocalWorkers()
    setLocalMirror(getLocalModelMirrorUrl())
    setEmbMirror(getCapabilityEmbeddingMirrorUrl())
    void refreshLocal(selectedModelId)
    void refreshEmb()
    return subscribeCapabilityEmbeddingSettings(() => {
      setEmbEnabled(isCapabilityEmbeddingEnabled())
      setEmbReady(isCapabilityEmbeddingMarkedReady())
    })
  }, [refreshEmb, refreshLocal, selectedModelId])

  const handleDownloadLocal = async () => {
    const spec = getLocalModelSpec(selectedModelId)
    setLocalModelMirrorUrl(localMirror)
    setLocalBusy(true)
    try {
      await ensureBrowserLocalModel({
        modelId: spec.id,
        mirrorUrl: localMirror,
        onProgress: (p) => {
          if (p.phase === 'downloading') {
            setLocalStatus(isZh ? `下载中 (${p.percent ?? 0}%)…` : `Downloading (${p.percent ?? 0}%)…`)
          } else if (p.phase === 'preparing') {
            setLocalStatus(isZh ? '正在初始化运行时…' : 'Preparing runtime…')
          } else if (p.phase === 'ready') {
            setLocalStatus('')
          } else if (p.phase === 'failed') {
            setLocalStatus(isZh ? '加载失败' : 'Failed')
          }
        },
      })
      notifySuccess(isZh ? `本地 Web 模型 ${spec.name} 已就绪。` : `Browser-local model ${spec.name} is ready.`)
    } catch {
      notifyError(isZh ? '加载本地 Web 模型失败。' : 'Failed to load browser-local model.')
    } finally {
      setLocalBusy(false)
      await refreshLocal(selectedModelId)
    }
  }

  const handleUseLocal = () => {
    const spec = getLocalModelSpec(selectedModelId)
    selectModel('browser-local', spec.id)
    notifySuccess(isZh ? `已切换 Kiki 当前模型为 ${spec.name}。` : `Switched Kiki active model to ${spec.name}.`)
  }

  const handleClearLocal = async () => {
    const spec = getLocalModelSpec(selectedModelId)
    const removed = await clearBrowserLocalModelStorage(spec.repository)
    notifySuccess(isZh ? `已清理 ${removed} 个缓存文件。` : `Cleared ${removed} cached file(s).`)
    await refreshLocal(selectedModelId)
  }

  const handleDownloadEmb = async () => {
    setCapabilityEmbeddingMirrorUrl(embMirror)
    setEmbBusy(true)
    try {
      await ensureCapabilityEmbeddingModel({
        mirrorUrl: embMirror,
        onProgress: (p) => {
          if (p.phase === 'downloading') {
            setEmbStatus(isZh ? `下载中 (${p.percent ?? 0}%)…` : `Downloading (${p.percent ?? 0}%)…`)
          } else if (p.phase === 'preparing') {
            setEmbStatus(isZh ? '正在初始化运行时…' : 'Preparing runtime…')
          } else if (p.phase === 'ready') {
            setEmbStatus('')
          } else if (p.phase === 'failed') {
            setEmbStatus(isZh ? '加载失败' : 'Failed')
          }
        },
      })
      setCapabilityEmbeddingEnabled(true)
      notifySuccess(isZh ? '能力 Embedding 模型已就绪。' : 'Capability Embedding model is ready.')
    } catch {
      setCapabilityEmbeddingEnabled(false)
      notifyError(isZh ? '加载 Embedding 失败，已自动回退 L0 BM25。' : 'Failed to load Embedding model. Using L0 BM25 fallback.')
    } finally {
      setEmbBusy(false)
      await refreshEmb()
    }
  }

  const handleToggleEmb = async (checked: boolean) => {
    if (!checked) {
      setCapabilityEmbeddingEnabled(false)
      await refreshEmb()
      return
    }
    if (embReady) {
      setCapabilityEmbeddingEnabled(true)
      await refreshEmb()
      return
    }
    await handleDownloadEmb()
  }

  const handleClearEmb = async () => {
    const removed = await clearCapabilityEmbeddingStorage()
    setCapabilityEmbeddingEnabled(false)
    notifySuccess(isZh ? `已清理 ${removed} 个 Embedding 缓存文件与动态向量。` : `Cleared ${removed} Embedding file(s) and dynamic vectors.`)
    await refreshEmb()
  }

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      {/* Browser-Local ONNX LLM Card */}
      <section className="flex flex-col rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)]">
              <LuCpu className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-[var(--mm-ink-strong)]">{isZh ? 'Web 本地对话模型 (WebGPU / WASM)' : 'Browser-Local LLM (WebGPU / WASM)'}</h3>
              <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">
                {isZh ? '权重一次下载至浏览器缓存，完全本地推理，无需 API Key。' : 'Cached once in browser CacheStorage; runs locally with zero API key.'}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-2 py-0.5 text-[10px] font-medium text-[var(--mm-ink-muted)]">
            {localStatus || (localReady ? (isZh ? '已就绪' : 'Ready') : isZh ? '未下载' : 'Not cached')}
          </span>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--mm-ink-strong)]">{isZh ? '模型预设' : 'Model Preset'}</label>
            <Select
              value={selectedModelId}
              options={modelOptions}
              onChange={(val) => {
                setSelectedModelId(val)
              }}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--mm-ink-strong)]">{isZh ? 'Hugging Face 镜像（可选）' : 'Hugging Face Mirror (Optional)'}</label>
            <Input
              value={localMirror}
              placeholder="https://hf-mirror.com/"
              onChange={(e) => {
                setLocalMirror(e.target.value)
                setLocalModelMirrorUrl(e.target.value)
              }}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mm-border)] pt-3">
          <span className="text-[11px] text-[var(--mm-ink-muted)]">
            {localCache.fileCount} {isZh ? '个文件' : 'files'} · {formatModelBytes(localCache.bytes)}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => void handleClearLocal()} disabled={localBusy}>
              <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? '清理' : 'Clear'}</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleUseLocal}>
              <span>{isZh ? '设为 Kiki 当前模型' : 'Use in Kiki'}</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleDownloadLocal()} disabled={localBusy}>
              <LuDownload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? '下载并加载' : 'Download'}</span>
            </Button>
          </div>
        </div>
      </section>

      {/* Capability Embedding Card */}
      <section className="flex flex-col rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)]">
              <LuSparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-[var(--mm-ink-strong)]">{isZh ? '能力 Embedding (Granite 97M INT8)' : 'Capability Embedding (Granite 97M INT8)'}</h3>
              <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">
                {isZh ? '统一多语言向量检索（BM25 + 语义相似度），帮助 Kiki 精准理解工具能力。' : 'Unified multilingual BM25 + semantic retrieval for live WebMCP capabilities.'}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-2 py-0.5 text-[10px] font-medium text-[var(--mm-ink-muted)]">
            {embStatus || (embReady ? (isZh ? '已就绪' : 'Ready') : isZh ? '未下载' : 'Not cached')}
          </span>
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)]/60 px-3 py-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--mm-ink-strong)]">{isZh ? '启用语义 Embedding' : 'Enable Semantic Embedding'}</p>
              <p className="text-[11px] text-[var(--mm-ink-muted)]">
                {isZh ? '单线程 WASM 本地计算 384 维向量（约 98MB），关闭时自动使用 L0 BM25。' : 'Single-thread WASM 384-dim vectors (~98MB); falls back to L0 BM25.'}
              </p>
            </div>
            <Switch checked={embEnabled} onChange={(val) => void handleToggleEmb(val)} disabled={embBusy} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--mm-ink-strong)]">{isZh ? 'Hugging Face 镜像（可选）' : 'Hugging Face Mirror (Optional)'}</label>
            <Input
              value={embMirror}
              placeholder="https://hf-mirror.com/"
              onChange={(e) => {
                setEmbMirror(e.target.value)
                setCapabilityEmbeddingMirrorUrl(e.target.value)
              }}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mm-border)] pt-3">
          <span className="text-[11px] text-[var(--mm-ink-muted)]">
            {embCache.fileCount} {isZh ? '个文件' : 'files'} · {formatModelBytes(embCache.bytes)}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => void handleClearEmb()} disabled={embBusy}>
              <LuTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? '清理' : 'Clear'}</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleDownloadEmb()} disabled={embBusy}>
              <LuDownload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? '下载并启用' : 'Download & Enable'}</span>
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
