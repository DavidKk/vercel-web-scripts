import type { BrowserAiStatus } from './browser-ai-client'
import type { BrowserLocalProgress } from './browser-local-client'

/** Snapshot emitted whenever local model download or cold-start progress updates. */
export interface LocalStartupProgressUpdate {
  /** Short localized status label (e.g. `Cold start: loading local model into memory…` or `Downloading local model (42%)…`). */
  label: string
  /** Optional secondary detail line for expandable thinking logs. */
  detail?: string
  /** Determinate or asymptotic percentage (`0..100`), or `null` when model is warm / streaming has begun. */
  percent: number | null
}

/** Configuration for `createLocalStartupProgressTracker`. */
export interface LocalStartupProgressOptions {
  /** Display kind (`browser-ai` built-in model vs `browser-local` WebGPU/WASM ONNX model). */
  provider: 'browser-ai' | 'browser-local'
  /** Whether to render Simplified Chinese copy (`zh` / `cht` fallback handled via `isZh`). */
  isZh?: boolean
  /** Callback invoked whenever label or progress bar percentage changes. */
  onUpdate: (update: LocalStartupProgressUpdate) => void
}

/** Controller returned by `createLocalStartupProgressTracker`. */
export interface LocalStartupProgressTracker {
  /** Adapter for `generateBrowserAiTurn({ onStatusChange })`. */
  onBrowserAiStatus: (status: BrowserAiStatus, percent?: number) => void
  /** Adapter for `generateBrowserLocalTurn({ onProgress })`. */
  onBrowserLocalProgress: (progress: BrowserLocalProgress) => void
  /** Wrap `onDelta` so the startup progress bar hides immediately upon receiving the first token. */
  wrapOnDelta: (onDelta?: (delta: string) => void) => (delta: string) => void
  /** Stop any active cold-start interval and clear the progress bar. */
  stop: () => void
}

/**
 * Create a unified progress controller for Browser Built-in AI (`Gemini Nano` / `Edge AI`)
 * and Browser-Local ONNX (`WebGPU` / `WASM`) startup inside Extension Sidepanel, In-Page Pill, and Drawer.
 *
 * - During weight downloads (`downloading`), forwards real `0%–99%` byte percentages.
 * - During first-run disk-to-VRAM / shader compilation cold start (`preparing`), smoothly advances
 *   an asymptotic `10% → 92%` progress bar so the UI never appears frozen during the 3–10s cold load.
 * - Automatically stops and clears (`percent: null`) when the first token streams or `stop()` is called.
 *
 * @param options Provider type, locale flag, and UI update callback
 * @returns Progress adapter callbacks and cleanup handle
 */
export function createLocalStartupProgressTracker(options: LocalStartupProgressOptions): LocalStartupProgressTracker {
  const { provider, isZh = false, onUpdate } = options
  const isBuiltIn = provider === 'browser-ai'

  let coldTimer: ReturnType<typeof setInterval> | null = null
  let cleared = false
  let activeColdPct = 0

  function stopColdTimer(): void {
    if (coldTimer !== null) {
      clearInterval(coldTimer)
      coldTimer = null
    }
  }

  function startColdTicker(detail?: string): void {
    if (cleared || coldTimer !== null) return
    const startedAt = Date.now()
    activeColdPct = 10
    const coldLabel = isBuiltIn
      ? isZh
        ? '首次冷启动，正在加载浏览器内置模型…'
        : 'Cold-starting built-in browser model…'
      : isZh
        ? '正在初始化本地 WebGPU / WASM 模型…'
        : 'Loading local WebGPU / WASM model…'
    const coldDetail =
      detail ||
      (isBuiltIn
        ? isZh
          ? '正在将浏览器内置模型载入内存'
          : 'Loading on-device browser AI into memory.'
        : isZh
          ? '正在初始化本地推理运行时'
          : 'Initializing WebGPU / WASM local inference runtime.')

    onUpdate({ label: `${coldLabel} (${activeColdPct}%)`, detail: coldDetail, percent: activeColdPct })

    coldTimer = setInterval(() => {
      if (cleared) {
        stopColdTimer()
        return
      }
      const elapsed = Date.now() - startedAt
      const next = Math.min(92, Math.round(10 + 82 * (1 - Math.exp(-elapsed / 3000))))
      if (next > activeColdPct) {
        activeColdPct = next
        onUpdate({ label: `${coldLabel} (${activeColdPct}%)`, detail: coldDetail, percent: activeColdPct })
      }
    }, 140)
  }

  function stop(): void {
    stopColdTimer()
    if (!cleared) {
      cleared = true
      onUpdate({ label: '', percent: null })
    }
  }

  function onBrowserAiStatus(status: BrowserAiStatus, percent?: number): void {
    if (cleared) return
    if (status === 'downloading') {
      stopColdTimer()
      const pct = Math.max(4, Math.min(99, Math.round(percent ?? 4)))
      const label = isZh ? `正在下载浏览器内置模型 (${pct}%)…` : `Downloading built-in browser AI (${pct}%)…`
      const detail = isZh ? '正在拉取浏览器内置本地模型权重' : 'Downloading on-device browser AI weights.'
      onUpdate({ label, detail, percent: pct })
      return
    }
    if (status === 'preparing') {
      startColdTicker()
      return
    }
    if (status === 'available') {
      stopColdTimer()
      onUpdate({ label: '', percent: null })
    }
  }

  function onBrowserLocalProgress(progress: BrowserLocalProgress): void {
    if (cleared) return
    if (progress.phase === 'downloading') {
      stopColdTimer()
      const pct = Math.max(4, Math.min(99, Math.round(progress.percent ?? 4)))
      const label = isZh ? `正在下载本地模型 (${pct}%)…` : `Downloading local model (${pct}%)…`
      onUpdate({ label, detail: progress.detail, percent: pct })
      return
    }
    if (progress.phase === 'preparing') {
      startColdTicker(progress.detail)
      return
    }
    if (progress.phase === 'ready' || progress.phase === 'failed') {
      stopColdTimer()
      onUpdate({ label: '', percent: null })
    }
  }

  function wrapOnDelta(onDelta?: (delta: string) => void): (delta: string) => void {
    let sawFirstDelta = false
    return (delta: string) => {
      if (!sawFirstDelta && delta) {
        sawFirstDelta = true
        stop()
      }
      onDelta?.(delta)
    }
  }

  return {
    onBrowserAiStatus,
    onBrowserLocalProgress,
    wrapOnDelta,
    stop,
  }
}
