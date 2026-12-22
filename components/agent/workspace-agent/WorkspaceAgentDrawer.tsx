'use client'

import { marked } from 'marked'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { LuBookOpen, LuCheck, LuClock, LuCode, LuCopy, LuLoaderCircle, LuReply, LuSend, LuSettings, LuSquare, LuX } from 'react-icons/lu'

import { useLocale } from '@/components/i18n/LocaleProvider'
import { Tooltip } from '@/components/Tooltip'
import { PanelSplitter, ScrollArea } from '@/components/ui'
import { useWorkspaceType } from '@/components/workspace/WorkspaceProvider'
import type { DrawerUiDebugPreset } from '@/preset/src/ui/agent-pill/agent-drawer-element'
import { mountUpgradeCountdownBanner, type UpgradeBannerHandle } from '@/shared/agent/sidebar-view/sidebar-upgrade-banner'

import { KikiAvatar } from './KikiAvatar'
import { KikiModelSwitcher } from './KikiModelSwitcher'
import { KikiRunInfoPopover } from './KikiRunInfoPopover'
import { KikiSessionPopover } from './KikiSessionPopover'
import { copyAgentText } from './telemetry'
import { MAX_AGENT_DRAWER_WIDTH, MIN_AGENT_DRAWER_WIDTH, useWorkspaceAgent } from './WorkspaceAgentContext'

function sanitizeHtml(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|meta|link)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|meta|link)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/gi, '$1="#"')
}

function AssistantMarkdown({ content }: { content: string }) {
  const html = useMemo(() => {
    const parsed = marked.parse(content, { gfm: true, breaks: true, async: false })
    return sanitizeHtml(typeof parsed === 'string' ? parsed : '')
  }, [content])

  return (
    <div
      className="space-y-2 text-xs leading-relaxed text-[var(--mm-ink)] [&_p]:leading-relaxed [&_ul]:list-disc [&_ul]:pl-4 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_ol]:space-y-1 [&_code]:rounded [&_code]:bg-[var(--mm-surface-2)] [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[11px] [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:border-[var(--mm-border)] [&_pre]:bg-[var(--mm-canvas)] [&_pre]:p-2.5 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_a]:text-[var(--mm-accent-text)] [&_a]:underline"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

interface QuoteDraft {
  messageId: string
  preview: string
  content: string
}

/**
 * Global dock-right AI Agent drawer, modeled after YGGIT `AgentWorkspace`.
 * Persists open state, width, multi-session history, and `Session ID` / `Run ID` / `Trace ID` across pages and reloads.
 */
export function WorkspaceAgentDrawer() {
  const { canUseAgent, open, close, width, adjustWidth, persistWidth, resetWidth, sessionId, messages, sending, currentRunId, currentTraceId, sendMessage, stopRun } =
    useWorkspaceAgent()
  const { locale } = useLocale()
  const workspaceType = useWorkspaceType()
  const pathname = usePathname() || '/'
  const isZh = locale === 'zh' || locale === 'cht'

  const [draft, setDraft] = useState('')
  const [quote, setQuote] = useState<QuoteDraft | null>(null)
  const [isResizing, setIsResizing] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [uiDebugPreset, setUiDebugPreset] = useState<DrawerUiDebugPreset | null>(null)
  const uiDebugBannerHostRef = useRef<HTMLDivElement>(null)
  const activeDebugBannerRef = useRef<UpgradeBannerHandle | null>(null)
  const asideRef = useRef<HTMLElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const endRef = useRef<HTMLDivElement>(null)

  const modelsHref = workspaceType === 'team' ? '/admin/models' : '/settings/models'

  useEffect(() => {
    if (!open) {
      const active = document.activeElement
      if (active instanceof HTMLElement && asideRef.current?.contains(active)) {
        active.blur()
      }
      return
    }
    const timer = window.setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 120)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])

  useEffect(() => {
    if (!open) return
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, sending, open])

  useEffect(() => {
    const onUiDebug = (event: Event) => {
      const preset = (event as CustomEvent<DrawerUiDebugPreset>).detail
      if (!preset) return
      setUiDebugPreset(preset === 'clear' ? null : preset)
    }
    window.addEventListener('mm:kiki_ui_debug', onUiDebug)
    return () => window.removeEventListener('mm:kiki_ui_debug', onUiDebug)
  }, [])

  useEffect(() => {
    activeDebugBannerRef.current?.cancel()
    activeDebugBannerRef.current = null
    if ((uiDebugPreset === 'upgrade-multi' || uiDebugPreset === 'upgrade-complex') && uiDebugBannerHostRef.current) {
      const handle = mountUpgradeCountdownBanner(uiDebugBannerHostRef.current, {
        targetLabel: 'Hy4 flash (FREE) · WorkBuddy',
        level: uiDebugPreset === 'upgrade-complex' ? 'complex' : 'multi_step',
        countdownSeconds: 10,
      })
      activeDebugBannerRef.current = handle
      void handle.promise.then(() => {
        if (activeDebugBannerRef.current === handle) {
          activeDebugBannerRef.current = null
          setUiDebugPreset(null)
        }
      })
    }
    return () => {
      activeDebugBannerRef.current?.cancel()
      activeDebugBannerRef.current = null
    }
  }, [uiDebugPreset])

  const quickPrompts = isZh
    ? [
        { icon: LuCode, title: '编写用户脚本', desc: '说明脚本模板、匹配规则与运行时 API', prompt: '请简要说明如何在 Magky 中编写一个用户脚本，以及推荐使用哪些运行期 API。' },
        {
          icon: LuBookOpen,
          title: '区分两类 Skills',
          desc: '平台 Skills 与页面/脚本 Skills 有什么区别',
          prompt: '请帮我总结 Magky 中平台 Skills 与页面/脚本 Skills 的区别和使用场景。',
        },
        { icon: LuSettings, title: '配置 URL 规则', desc: '如何为指定网站绑定脚本或 Skill', prompt: '如何通过 URL 规则让指定网站只加载对应的脚本或 Skill？' },
      ]
    : [
        {
          icon: LuCode,
          title: 'Write a userscript',
          desc: 'Templates, URL matching, and runtime APIs',
          prompt: 'Explain concisely how to author a Magky userscript and which runtime APIs to use.',
        },
        {
          icon: LuBookOpen,
          title: 'Two Skill types',
          desc: 'Platform Skills vs Page/Script Skills',
          prompt: 'Summarize the difference between Platform Skills and Page/Script Skills in Magky.',
        },
        {
          icon: LuSettings,
          title: 'Configure URL rules',
          desc: 'Scope scripts and Skills to specific sites',
          prompt: 'How do I configure URL rules so specific sites load only matching scripts or Skills?',
        },
      ]

  function markCopied(key: string, value: string) {
    void copyAgentText(value)
    setCopiedKey(key)
    window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600)
  }

  async function handleSubmit() {
    const raw = draft.trim()
    if (!raw || sending) return
    const prompt = quote ? `> ${quote.content.replace(/\n/g, '\n> ')}\n\n${raw}` : raw
    setDraft('')
    setQuote(null)
    await sendMessage(prompt, pathname)
  }

  const canStop = sending && !draft.trim()

  if (!canUseAgent) return null

  return (
    <>
      {open ? (
        <PanelSplitter
          label={isZh ? '调整 Kiki 侧栏宽度（双击复位）' : 'Resize Kiki sidebar (double-click to reset)'}
          value={width}
          min={MIN_AGENT_DRAWER_WIDTH}
          max={MAX_AGENT_DRAWER_WIDTH}
          line={false}
          onResize={(delta) => {
            setIsResizing(true)
            adjustWidth(delta)
          }}
          onResizeEnd={() => {
            setIsResizing(false)
            persistWidth()
          }}
          onAutoFit={() => {
            setIsResizing(false)
            resetWidth()
          }}
        />
      ) : null}

      <aside
        ref={asideRef}
        data-agent-sidebar=""
        role="region"
        aria-label="Kiki"
        aria-hidden={!open || undefined}
        style={{ width: open ? width : 0 }}
        className={`relative z-20 flex h-full max-w-[100vw] shrink-0 flex-col overflow-hidden bg-[var(--mm-surface)] text-[var(--mm-ink)] ${
          isResizing ? 'transition-none' : 'transition-[width] duration-200 ease-out'
        } ${open ? 'border-l border-[var(--mm-border)] shadow-xl' : 'pointer-events-none border-l-0 shadow-none'}`}
      >
        {/* Fixed-width inner container prevents content reflow while sliding open/closed */}
        <div className="flex h-full min-h-0 flex-col" style={{ width }}>
          {/* Drawer header aligned with main page header height (h-11) and YGGIT AgentWorkspace */}
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--mm-border)] bg-[var(--mm-header)] px-3 select-none">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-[var(--mm-ink-strong)]">Kiki</span>
              {sending ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--mm-accent-text)]">
                  <LuLoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>{isZh ? '分析中…' : 'Working…'}</span>
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              <KikiSessionPopover isZh={isZh} />
              <Tooltip content={isZh ? '模型设置' : 'Model Settings'} placement="bottom">
                <Link
                  href={modelsHref}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    close()
                  }}
                  aria-label={isZh ? '模型设置' : 'Model Settings'}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                >
                  <LuSettings className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Tooltip>
              <Tooltip content={isZh ? '收起 (Esc)' : 'Close (Esc)'} placement="bottom">
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur()
                    close()
                  }}
                  aria-label={isZh ? '收起 (Esc)' : 'Close (Esc)'}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                >
                  <LuX className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          </div>

          {/* Message stream */}
          <ScrollArea className="min-h-0 flex-1 px-3 py-3">
            {uiDebugPreset ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-md border border-dashed border-[var(--mm-border)] bg-[var(--mm-surface-2)]/40 px-2.5 py-1.5 text-[10px] font-medium text-[var(--mm-ink-muted)]">
                  <span>UI DEBUG · {uiDebugPreset}</span>
                  <button type="button" onClick={() => setUiDebugPreset(null)} className="text-[var(--mm-accent-text)] hover:underline">
                    {isZh ? '退出预览' : 'Clear'}
                  </button>
                </div>
                {uiDebugPreset === 'empty' ? (
                  <div className="flex flex-col items-center py-8 text-center">
                    <KikiAvatar state="idle" size={76} className="mb-1.5" />
                    <h3 className="text-sm font-semibold text-[var(--mm-ink-strong)]">Kiki</h3>
                    <p className="mt-1 max-w-[320px] text-[11px] leading-relaxed text-[var(--mm-ink-muted)]">
                      {isZh ? '协助编写脚本、管理 Skills、配置 URL 规则与排查问题。' : 'Get help authoring scripts, managing Skills, URL rules, and workspace workflows.'}
                    </p>
                  </div>
                ) : uiDebugPreset === 'upgrade-multi' || uiDebugPreset === 'upgrade-complex' ? (
                  <>
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-xl bg-[var(--mm-accent)] px-3 py-2 text-xs text-white">
                        {uiDebugPreset === 'upgrade-complex' ? '帮我写一个监控视频播放 15 分钟后自动点赞的脚本' : '找出第 1 条规则并打开它的编辑页'}
                      </div>
                    </div>
                    <div ref={uiDebugBannerHostRef} className="-mx-3" />
                  </>
                ) : uiDebugPreset === 'thinking-running' || uiDebugPreset === 'thinking-done' || uiDebugPreset === 'thinking-error' ? (
                  <>
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-xl bg-[var(--mm-accent)] px-3 py-2 text-xs text-white">
                        {uiDebugPreset === 'thinking-error' ? '调用未配置的云端模型' : '把页面切到深色主题'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-dashed border-[var(--mm-border)] bg-[var(--mm-canvas)]/75 px-3 py-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-[var(--mm-ink)]">
                        {uiDebugPreset === 'thinking-running' ? <LuLoaderCircle className="h-3.5 w-3.5 animate-spin text-[var(--mm-accent-text)]" /> : null}
                        <span>
                          {uiDebugPreset === 'thinking-running' ? 'Thinking…' : uiDebugPreset === 'thinking-done' ? 'Thought for 4.2s · Done' : 'Interrupted after 1.3s · Error'}
                        </span>
                      </div>
                    </div>
                    {uiDebugPreset === 'thinking-done' ? (
                      <div className="max-w-[92%] rounded-xl border border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/50 px-3 py-2.5 text-xs text-[var(--mm-ink)]">
                        好的，已切换到深色主题。
                      </div>
                    ) : uiDebugPreset === 'thinking-error' ? (
                      <div
                        className="max-w-[92%] rounded-lg border px-3 py-2 text-xs"
                        style={{ borderColor: 'var(--mm-danger-border)', backgroundColor: 'var(--mm-danger-bg)', color: 'var(--mm-danger-text)' }}
                      >
                        模型鉴权失败，请检查模型渠道配置。
                      </div>
                    ) : null}
                  </>
                ) : uiDebugPreset === 'markdown-sample' ? (
                  <div className="max-w-[92%] rounded-xl border border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/50 px-3 py-2.5">
                    <AssistantMarkdown
                      content={[
                        '### 当前可用能力',
                        '',
                        '- **DOM 操作**：查找节点、读取文本、关闭弹窗',
                        '- **标签页管理**：列出 / 切换 / 新建标签页',
                        '',
                        '```js',
                        "GME_info('WebScript ok!')",
                        '```',
                      ].join('\n')}
                    />
                  </div>
                ) : null}
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col justify-center gap-4 py-6">
                <div className="flex flex-col items-center text-center">
                  <KikiAvatar state={sending ? 'working' : 'idle'} size={76} className="mb-1.5" />
                  <h3 className="text-sm font-semibold text-[var(--mm-ink-strong)]">Kiki</h3>
                  <p className="mt-1 max-w-[280px] text-[11px] leading-relaxed text-[var(--mm-ink-muted)]">
                    {isZh ? '协助编写脚本、管理 Skills、配置 URL 规则与排查问题。' : 'Get help authoring scripts, managing Skills, URL rules, and workspace workflows.'}
                  </p>
                </div>

                <div className="space-y-2">
                  {quickPrompts.map((item) => {
                    const Icon = item.icon
                    return (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => void sendMessage(item.prompt, pathname)}
                        className="flex w-full items-start gap-2.5 rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface-2)]/40 px-3 py-2.5 text-left transition-colors hover:border-[var(--mm-accent)]/50 hover:bg-[var(--mm-accent-soft)]/40"
                      >
                        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--mm-accent-text)]" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--mm-ink-strong)]">{item.title}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{item.desc}</div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user'
                  const isError = msg.role === 'error'
                  const timeLabel = msg.createdAt ? new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''
                  const durationLabel = typeof msg.durationMs === 'number' ? (msg.durationMs >= 1000 ? `${(msg.durationMs / 1000).toFixed(1)}s` : `${msg.durationMs}ms`) : ''

                  return (
                    <div key={msg.id} className={`group flex min-w-0 flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}>
                      {isUser ? (
                        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-[var(--mm-accent)] px-3 py-2 text-xs leading-relaxed text-white select-text">
                          {msg.content}
                        </div>
                      ) : isError ? (
                        <div
                          className="max-w-[92%] rounded-lg border px-3 py-2 text-xs leading-relaxed select-text"
                          style={{ borderColor: 'var(--mm-danger-border)', backgroundColor: 'var(--mm-danger-bg)', color: 'var(--mm-danger-text)' }}
                        >
                          <p>{msg.content}</p>
                          <Link href={modelsHref} onClick={close} className="mt-1.5 inline-block underline">
                            {isZh ? '前往模型设置 →' : 'Open Model Settings →'}
                          </Link>
                        </div>
                      ) : (
                        <div className="max-w-[92%] rounded-xl border border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/50 px-3 py-2.5 select-text">
                          <AssistantMarkdown content={msg.content} />
                        </div>
                      )}

                      {/* Per-message action bar: Copy, Quote, Duration, Telemetry IDs */}
                      <div
                        className={`flex items-center gap-0.5 px-0.5 text-[var(--mm-ink-muted)] transition-opacity opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto ${
                          isUser ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        <Tooltip content={copiedKey === msg.id ? (isZh ? '已复制' : 'Copied') : isZh ? '复制内容' : 'Copy'} placement="top">
                          <button
                            type="button"
                            onClick={() => markCopied(msg.id, msg.content)}
                            aria-label={isZh ? '复制内容' : 'Copy'}
                            className="inline-flex h-5 w-5 items-center justify-center rounded transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                          >
                            {copiedKey === msg.id ? (
                              <LuCheck className="h-3 w-3 text-[var(--mm-success-text)]" aria-hidden="true" />
                            ) : (
                              <LuCopy className="h-3 w-3" aria-hidden="true" />
                            )}
                          </button>
                        </Tooltip>
                        {!isError ? (
                          <Tooltip content={isZh ? '引用追问' : 'Quote reply'} placement="top">
                            <button
                              type="button"
                              onClick={() => {
                                const preview = msg.content.replace(/\s+/g, ' ').trim().slice(0, 48)
                                setQuote({ messageId: msg.id, preview, content: msg.content.slice(0, 600) })
                                window.setTimeout(() => textareaRef.current?.focus(), 0)
                              }}
                              aria-label={isZh ? '引用追问' : 'Quote reply'}
                              className="inline-flex h-5 w-5 items-center justify-center rounded transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                            >
                              <LuReply className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </Tooltip>
                        ) : null}
                        {timeLabel || durationLabel ? (
                          <Tooltip content={`${timeLabel}${timeLabel && durationLabel ? ' · ' : ''}${durationLabel}`} placement="top">
                            <span
                              tabIndex={0}
                              aria-label={`${timeLabel}${timeLabel && durationLabel ? ' · ' : ''}${durationLabel}`}
                              className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                            >
                              <LuClock className="h-3 w-3" aria-hidden="true" />
                            </span>
                          </Tooltip>
                        ) : null}
                        {!isUser ? <KikiRunInfoPopover sessionId={msg.sessionId || sessionId} runId={msg.runId} traceId={msg.traceId} isZh={isZh} side="top" /> : null}
                      </div>
                    </div>
                  )
                })}
                {sending ? (
                  <div className="flex min-w-0 flex-col items-start gap-1">
                    <div className="inline-flex items-center gap-2 rounded-xl border border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/50 px-3 py-2 text-xs text-[var(--mm-ink-muted)]">
                      <LuLoaderCircle className="h-3.5 w-3.5 animate-spin text-[var(--mm-accent-text)]" aria-hidden="true" />
                      <span>{isZh ? '思考中…' : 'Thinking…'}</span>
                    </div>
                    <div className="flex items-center gap-0.5 px-0.5 text-[var(--mm-ink-muted)]">
                      <KikiRunInfoPopover sessionId={sessionId} runId={currentRunId ?? undefined} traceId={currentTraceId ?? undefined} isZh={isZh} side="top" />
                    </div>
                  </div>
                ) : null}
                <div ref={endRef} />
              </div>
            )}
          </ScrollArea>

          {/* Composer (aligned with YGGIT AgentWorkspace: single top border, airy textarea, right send button) */}
          <div className="shrink-0 border-t border-[var(--mm-border)] bg-[var(--mm-surface)]">
            {quote ? (
              <div className="mx-2.5 mt-2 flex items-center justify-between gap-2 rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)]/70 px-2 py-1 text-[11px] text-[var(--mm-ink-muted)]">
                <span className="truncate">{quote.preview}</span>
                <button
                  type="button"
                  onClick={() => setQuote(null)}
                  aria-label={isZh ? '移除引用' : 'Remove quote'}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                >
                  <LuX className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            ) : null}

            <textarea
              ref={textareaRef}
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !e.repeat && !e.nativeEvent.isComposing && !draft && quote) {
                  e.preventDefault()
                  setQuote(null)
                  return
                }
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void handleSubmit()
                }
              }}
              placeholder={isZh ? '输入问题…（Enter 发送，Shift+Enter 换行）' : 'Ask anything… (Enter to send, Shift+Enter for newline)'}
              className="min-h-[44px] max-h-28 w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-xs leading-relaxed text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] outline-none"
            />

            <div className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-0.5">
              {/* Left running status pill (aligned with YGGIT AgentWorkspace) */}
              <div className="flex min-w-0 items-center gap-1.5">
                {sending ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--mm-accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--mm-accent-text)]">
                    <LuLoaderCircle className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                    <span>{isZh ? '1 运行中' : '1 running'}</span>
                  </span>
                ) : null}
              </div>

              {/* Right action: Model switcher + Stop/Send */}
              <div className="flex min-w-0 shrink-0 items-center gap-1.5">
                <KikiModelSwitcher modelsHref={modelsHref} isZh={isZh} onNavigate={close} />
                <Tooltip content={canStop ? (isZh ? '停止' : 'Stop') : isZh ? '发送' : 'Send'} placement="top">
                  <button
                    type="button"
                    disabled={!canStop && (sending || !draft.trim())}
                    onClick={() => (canStop ? stopRun() : void handleSubmit())}
                    aria-label={canStop ? (isZh ? '停止' : 'Stop') : isZh ? '发送' : 'Send'}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--mm-accent)] text-white transition-colors hover:bg-[var(--mm-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {canStop ? (
                      <LuSquare className="h-3 w-3 fill-current" aria-hidden="true" />
                    ) : sending ? (
                      <LuLoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <LuSend className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </Tooltip>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}
