'use client'

import { useCallback, useEffect, useState } from 'react'
import { LuCheck, LuChrome, LuCpu, LuDownload, LuLoaderCircle, LuRefreshCw, LuSparkles, LuTrash2, LuZap } from 'react-icons/lu'

import { useWorkspaceAgent } from '@/components/agent/workspace-agent'
import { ensureServiceLocalWorkers } from '@/components/agent/workspace-agent/localWorkers'
import { useLocale } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Button, Input, Select, type SelectOption, Switch } from '@/components/ui'
import { BROWSER_AI_MODEL_ID, BROWSER_AI_MODEL_NAME, type BrowserAiStatus, ensureBrowserAiSession, getBrowserAiAvailability } from '@/shared/agent/browser-ai-client'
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
 * Stacked SettingsSectionCard-style controls aligned with YGGIT for:
 *   1. Chrome Built-in Browser AI (Gemini Nano)
 *   2. Browser-local ONNX LLM (WebGPU / WASM)
 *   3. Unified Granite 97M INT8 Capability Embedding
 */
export function LocalWebModelCard() {
  const { locale } = useLocale()
  const isZh = locale === 'zh' || locale === 'cht'
  const { selectModel } = useWorkspaceAgent()
  const { success: notifySuccess, error: notifyError } = useNotification()

  const [browserAiStatus, setBrowserAiStatus] = useState<BrowserAiStatus>('unsupported')
  const [browserAiPercent, setBrowserAiPercent] = useState<number | undefined>(undefined)
  const [browserAiBusy, setBrowserAiBusy] = useState(false)
  const [browserAiTestResult, setBrowserAiTestResult] = useState<{ ok: boolean; label: string } | null>(null)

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

  const refreshBrowserAi = useCallback(async () => {
    const info = await getBrowserAiAvailability()
    setBrowserAiStatus(info.status)
    setBrowserAiPercent(info.percent)
  }, [])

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
    void refreshBrowserAi()
    void refreshLocal(selectedModelId)
    void refreshEmb()
    return subscribeCapabilityEmbeddingSettings(() => {
      setEmbEnabled(isCapabilityEmbeddingEnabled())
      setEmbReady(isCapabilityEmbeddingMarkedReady())
    })
  }, [refreshBrowserAi, refreshEmb, refreshLocal, selectedModelId])

  const handlePrepareBrowserAi = async () => {
    setBrowserAiBusy(true)
    setBrowserAiTestResult(null)
    const startedAt = Date.now()
    try {
      const session = await ensureBrowserAiSession({
        onStatusChange: (status, percent) => {
          setBrowserAiStatus(status)
          setBrowserAiPercent(percent)
        },
      })
      session.destroy?.()
      const elapsed = Math.max(0, Date.now() - startedAt)
      setBrowserAiTestResult({ ok: true, label: isZh ? `可用 · ${elapsed}ms` : `Ready · ${elapsed}ms` })
      notifySuccess(isZh ? `Chrome 内置模型 Gemini Nano 已就绪（${elapsed}ms）。` : `Chrome built-in Gemini Nano is ready (${elapsed}ms).`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : isZh ? '初始化 Chrome 内置模型失败。' : 'Failed to initialize Chrome Built-in AI.'
      setBrowserAiTestResult({ ok: false, label: isZh ? '检测失败' : 'Failed' })
      notifyError(msg)
    } finally {
      setBrowserAiBusy(false)
      await refreshBrowserAi()
    }
  }

  const handleUseBrowserAi = () => {
    selectModel('browser-ai', BROWSER_AI_MODEL_ID)
    notifySuccess(isZh ? `已切换 Kiki 当前模型为 ${BROWSER_AI_MODEL_NAME}。` : `Switched Kiki active model to ${BROWSER_AI_MODEL_NAME}.`)
  }

  const browserAiBadge =
    browserAiStatus === 'downloading'
      ? isZh
        ? `下载中 (${browserAiPercent ?? 0}%)…`
        : `Downloading (${browserAiPercent ?? 0}%)…`
      : browserAiStatus === 'preparing'
        ? isZh
          ? '正在初始化…'
          : 'Preparing…'
        : browserAiStatus === 'available'
          ? isZh
            ? '已就绪'
            : 'Ready'
          : browserAiStatus === 'downloadable'
            ? isZh
              ? '可下载'
              : 'Downloadable'
            : browserAiStatus === 'unavailable'
              ? isZh
                ? '不可用'
                : 'Unavailable'
              : isZh
                ? '不支持'
                : 'Unsupported'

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
    <div className="mt-4 flex flex-col gap-3">
      {/* Card 1: Chrome Built-in Browser AI (YGGIT SettingsSectionCard) */}
      <section className="flex flex-col gap-3 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-3 shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--mm-border-subtle)] pb-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)]">
              <LuChrome className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-xs font-bold text-[var(--mm-ink-strong)]">{isZh ? 'Browser AI (Chrome 内置 Gemini Nano)' : 'Browser AI (Chrome Built-in Gemini Nano)'}</h3>
              <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">
                {isZh
                  ? '调用 Chrome 内置 Prompt API（LanguageModel），跨站点共享浏览器自带模型缓存，无需 API Key。'
                  : 'Uses Chrome Built-in Prompt API (LanguageModel). Shares browser-managed weights across sites with zero API key.'}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-2 py-0.5 text-[10px] font-medium text-[var(--mm-ink-muted)]">
            {browserAiBadge}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--mm-ink-muted)]">
            <span>
              {BROWSER_AI_MODEL_NAME} · <code>browser://language-model</code>
            </span>
            <button
              type="button"
              onClick={() => void refreshBrowserAi()}
              disabled={browserAiBusy}
              aria-label={isZh ? '刷新可用性' : 'Refresh availability'}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
            >
              <LuRefreshCw className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {browserAiTestResult ? (
              <span
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                  browserAiTestResult.ok
                    ? 'border-[var(--mm-success-border)] bg-[var(--mm-success-bg)] text-[var(--mm-success-text)]'
                    : 'border-[var(--mm-danger-border)] bg-[var(--mm-danger-bg)] text-[var(--mm-danger-text)]'
                }`}
              >
                {browserAiTestResult.ok ? <LuCheck className="h-3 w-3" aria-hidden="true" /> : null}
                <span>{browserAiTestResult.label}</span>
              </span>
            ) : null}
            <Button variant="secondary" size="sm" onClick={handleUseBrowserAi} disabled={browserAiStatus === 'unsupported' || browserAiStatus === 'unavailable'}>
              <span>{isZh ? '设为 Kiki 当前模型' : 'Use in Kiki'}</span>
            </Button>
            <Button
              variant={browserAiStatus === 'available' ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => void handlePrepareBrowserAi()}
              disabled={browserAiBusy || browserAiStatus === 'unsupported' || browserAiStatus === 'unavailable'}
            >
              {browserAiBusy ? (
                <LuLoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : browserAiStatus === 'available' ? (
                <LuZap className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <LuDownload className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {browserAiBusy
                  ? isZh
                    ? '检测中…'
                    : 'Testing…'
                  : browserAiStatus === 'available'
                    ? isZh
                      ? '测试可用性'
                      : 'Test Ready'
                    : isZh
                      ? '下载 / 初始化'
                      : 'Download / Init'}
              </span>
            </Button>
          </div>
        </div>
      </section>

      {/* Card 2: Browser-Local ONNX LLM (YGGIT SettingsSectionCard horizontal rows) */}
      <section className="flex flex-col gap-3 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-3 shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--mm-border-subtle)] pb-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)]">
              <LuCpu className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-xs font-bold text-[var(--mm-ink-strong)]">{isZh ? 'Web 本地对话模型 (WebGPU / WASM)' : 'Browser-Local LLM (WebGPU / WASM)'}</h3>
              <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">
                {isZh ? '权重一次下载至浏览器缓存，完全本地推理，无需 API Key。' : 'Cached once in browser CacheStorage; runs locally with zero API key.'}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-2 py-0.5 text-[10px] font-medium text-[var(--mm-ink-muted)]">
            {localStatus || (localReady ? (isZh ? '已就绪' : 'Ready') : isZh ? '未下载' : 'Not cached')}
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--mm-ink-strong)]">{isZh ? '模型预设' : 'Model Preset'}</div>
              <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">
                {isZh ? '选择缓存在当前源下的轻量化 ONNX 对话模型。' : 'Choose a quantized ONNX model cached in this origin.'}
              </p>
            </div>
            <div className="w-full shrink-0 sm:w-80">
              <Select
                value={selectedModelId}
                options={modelOptions}
                onChange={(val) => {
                  setSelectedModelId(val)
                }}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-[var(--mm-border-subtle)] pt-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--mm-ink-strong)]">{isZh ? 'Hugging Face 镜像（可选）' : 'Hugging Face Mirror (Optional)'}</div>
              <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">{isZh ? '可选填镜像地址以加速权重下载。' : 'Optional mirror host for faster downloads.'}</p>
            </div>
            <div className="w-full shrink-0 sm:w-80">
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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mm-border-subtle)] pt-2.5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--mm-ink-muted)]">
            <span>
              {localCache.fileCount} {isZh ? '个文件' : 'files'} · {formatModelBytes(localCache.bytes)}
            </span>
            <button
              type="button"
              onClick={() => void refreshLocal(selectedModelId)}
              disabled={localBusy}
              aria-label={isZh ? '刷新缓存状态' : 'Refresh cache status'}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
            >
              <LuRefreshCw className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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

      {/* Card 3: Capability Embedding (Exact YGGIT ToolEmbeddingSettingsCard layout) */}
      <section className="flex flex-col gap-3 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-3 shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--mm-border-subtle)] pb-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] text-[var(--mm-ink-muted)]">
              <LuSparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-xs font-bold text-[var(--mm-ink-strong)]">{isZh ? '能力 Embedding (Granite 97M INT8)' : 'Capability Embedding (Granite 97M INT8)'}</h3>
              <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">
                {isZh ? '统一多语言向量检索（BM25 + 语义相似度），帮助 Kiki 精准理解工具能力。' : 'Unified multilingual BM25 + semantic retrieval for live WebMCP capabilities.'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-2 py-0.5 text-[10px] font-medium text-[var(--mm-ink-muted)]">
              {embStatus || (embReady ? (isZh ? '已就绪' : 'Ready') : isZh ? '未下载' : 'Not cached')}
            </span>
            <Switch checked={embEnabled} onChange={(val) => void handleToggleEmb(val)} disabled={embBusy} />
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--mm-ink-strong)]">Granite Embedding 97M Multilingual R2 (INT8)</div>
            <p className="mt-0.5 text-xs text-[var(--mm-ink-muted)]">
              {isZh ? '可选 HF 镜像地址（约 98MB）；关闭时自动使用 L0 BM25。' : 'Optional HF mirror (~98MB); falls back to L0 BM25 when disabled.'}
            </p>
          </div>
          <div className="w-full shrink-0 sm:w-80">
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

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--mm-border-subtle)] pt-2.5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--mm-ink-muted)]">
            <span>
              {embCache.fileCount} {isZh ? '个文件' : 'files'} · {formatModelBytes(embCache.bytes)}
            </span>
            <button
              type="button"
              onClick={() => void refreshEmb()}
              disabled={embBusy}
              aria-label={isZh ? '刷新缓存状态' : 'Refresh cache status'}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
            >
              <LuRefreshCw className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
