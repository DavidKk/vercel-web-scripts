'use client'

import { marked } from 'marked'
import { type FocusEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react'
import { LuCheck, LuCodeXml, LuCopy, LuEye } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'

import { ScrollArea } from './ScrollArea'

export interface MarkdownComposerProps {
  id?: string
  value: string
  onChange: (next: string) => void
  editorLabel?: string
  placeholder?: string
  readOnly?: boolean
  minHeight?: number
  maxHeight?: number
  className?: string
}

interface SplitFrontmatter {
  entries: Array<{ key: string; value: string }>
  body: string
}

/**
 * Extract simple YAML frontmatter key/value pairs from the start of a Markdown document.
 */
function splitMarkdownFrontmatter(raw: string): SplitFrontmatter {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/)
  if (!match) {
    return { entries: [], body: raw }
  }
  const entries: Array<{ key: string; value: string }> = []
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!kv) continue
    const key = kv[1].trim()
    const value = kv[2].trim().replace(/^['"]|['"]$/g, '')
    if (key && value) {
      entries.push({ key, value })
    }
  }
  return { entries, body: match[2] ?? '' }
}

/**
 * Strip dangerous tags, inline event handlers, and `javascript:`/`vbscript:` URLs from rendered HTML.
 */
function sanitizeMarkdownHtml(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|meta|link)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select|meta|link)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data):[^"]*"|'\s*(?:javascript|vbscript|data):[^']*')/gi, '$1="#"')
}

/**
 * Click-to-edit Markdown composer modeled after YGGIT `MarkdownComposer`:
 * - Defaults to Markdown Preview whenever content is non-empty (or `readOnly` is true).
 * - Clicking the Preview body enters Code mode (preserving drag-to-copy text selection).
 * - Blurring outside or pressing Escape returns to Preview unless pinned to Code via the toolbar toggle.
 * - Read-only mode supports toggling Preview / Code inspection and one-click copy.
 */
export function MarkdownComposer({
  id,
  value,
  onChange,
  editorLabel = 'SKILL.md',
  placeholder,
  readOnly = false,
  minHeight = 320,
  maxHeight = 560,
  className = '',
}: MarkdownComposerProps) {
  const [isEditing, setIsEditing] = useState(() => !readOnly && !value.trim())
  const [codePinned, setCodePinned] = useState(false)
  const [copied, setCopied] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const showCode = isEditing || codePinned

  useEffect(() => {
    if (showCode && !readOnly && textareaRef.current) {
      textareaRef.current.focus({ preventScroll: true })
    }
  }, [showCode, readOnly])

  const { entries: frontmatterEntries, body } = useMemo(() => splitMarkdownFrontmatter(value), [value])

  const renderedHtml = useMemo(() => {
    if (!body.trim()) return ''
    const parsed = marked.parse(body, { gfm: true, breaks: false, async: false })
    return sanitizeMarkdownHtml(typeof parsed === 'string' ? parsed : '')
  }, [body])

  async function handleCopy() {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Ignore clipboard failures
    }
  }

  function handlePreviewClick(event: MouseEvent<HTMLDivElement>) {
    if (readOnly) return
    const target = event.target as HTMLElement
    if (target.closest('a, button, input, select, textarea')) return
    const selection = window.getSelection()
    if (selection && selection.toString().length > 0) return
    setIsEditing(true)
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (readOnly || codePinned) return
    const next = event.relatedTarget as Node | null
    if (next && wrapperRef.current?.contains(next)) return
    if (value.trim()) {
      setIsEditing(false)
    }
  }

  return (
    <div
      ref={wrapperRef}
      onBlur={handleBlur}
      className={`overflow-hidden rounded-lg border border-[var(--mm-border)] bg-[var(--mm-input-bg)] transition-colors focus-within:border-[var(--mm-accent)] ${className}`}
    >
      <div className="flex h-8 items-center justify-between gap-2 border-b border-[var(--mm-border-subtle)] bg-[var(--mm-surface-2)]/70 px-3 select-none">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-[11px] font-medium text-[var(--mm-ink-strong)]">{editorLabel}</span>
          <span className="rounded bg-[var(--mm-surface)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--mm-ink-muted)]">{showCode ? 'Code' : 'Preview'}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {value ? (
            <Tooltip content={copied ? 'Copied' : 'Copy Markdown'} placement="top">
              <button
                type="button"
                aria-label={copied ? 'Copied' : 'Copy Markdown'}
                onClick={() => void handleCopy()}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
              >
                {copied ? <LuCheck className="h-3.5 w-3.5 text-[var(--mm-success-text)]" aria-hidden="true" /> : <LuCopy className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            </Tooltip>
          ) : null}

          <Tooltip content={showCode ? 'Switch to Preview' : 'Switch to Code'} placement="top">
            <button
              type="button"
              aria-pressed={showCode}
              aria-label={showCode ? 'Switch to Preview' : 'Switch to Code'}
              onClick={() => {
                if (showCode) {
                  setCodePinned(false)
                  setIsEditing(false)
                } else {
                  setCodePinned(true)
                  setIsEditing(true)
                }
              }}
              className={`inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors ${
                showCode ? 'bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]' : 'text-[var(--mm-ink-muted)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]'
              }`}
            >
              {showCode ? <LuEye className="h-3 w-3" aria-hidden="true" /> : <LuCodeXml className="h-3 w-3" aria-hidden="true" />}
              <span>{showCode ? 'Preview' : 'Code'}</span>
            </button>
          </Tooltip>
        </div>
      </div>

      {showCode ? (
        <textarea
          ref={textareaRef}
          id={id}
          readOnly={readOnly}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !codePinned && value.trim()) {
              e.preventDefault()
              setIsEditing(false)
            }
          }}
          placeholder={placeholder}
          style={{ minHeight, maxHeight }}
          className="block w-full resize-y bg-transparent px-3.5 py-3 font-mono text-xs leading-relaxed text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] outline-none"
        />
      ) : (
        <ScrollArea style={{ maxHeight }} className="w-full">
          <div onClick={handlePreviewClick} style={{ minHeight }} className={`px-4 py-3.5 text-xs leading-relaxed text-[var(--mm-ink)] ${readOnly ? '' : 'cursor-text'}`}>
            {frontmatterEntries.length > 0 ? (
              <div className="mb-3 flex flex-wrap gap-1.5 border-b border-[var(--mm-border-subtle)] pb-2.5">
                {frontmatterEntries.map((entry) => (
                  <span
                    key={entry.key}
                    className="inline-flex max-w-full items-center gap-1 rounded border border-[var(--mm-border)] bg-[var(--mm-surface-2)]/80 px-2 py-0.5 text-[10px]"
                  >
                    <span className="font-mono font-semibold text-[var(--mm-ink-muted)]">{entry.key}:</span>
                    <span className="truncate text-[var(--mm-ink-strong)]">{entry.value}</span>
                  </span>
                ))}
              </div>
            ) : null}

            {renderedHtml ? (
              <div
                className="space-y-2.5 [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-[var(--mm-ink-strong)] [&_h1]:mt-3 [&_h1:first-child]:mt-0 [&_h1]:pb-1 [&_h1]:border-b [&_h1]:border-[var(--mm-border-subtle)] [&_h2]:text-sm [&_h2]:font-semibold [&_h2]:text-[var(--mm-ink-strong)] [&_h2]:mt-3.5 [&_h3]:text-xs [&_h3]:font-semibold [&_h3]:text-[var(--mm-ink-strong)] [&_h3]:mt-2.5 [&_p]:leading-relaxed [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1 [&_code]:rounded [&_code]:bg-[var(--mm-surface-2)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[11px] [&_code]:text-[var(--mm-ink-strong)] [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:border-[var(--mm-border)] [&_pre]:bg-[var(--mm-surface)] [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--mm-accent)]/50 [&_blockquote]:pl-3 [&_blockquote]:text-[var(--mm-ink-muted)] [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-[var(--mm-border)] [&_th]:bg-[var(--mm-surface-2)] [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold [&_td]:border [&_td]:border-[var(--mm-border)] [&_td]:px-2.5 [&_td]:py-1.5 [&_a]:text-[var(--mm-accent-text)] [&_a]:underline [&_hr]:border-[var(--mm-border-subtle)]"
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            ) : (
              <p className="text-[var(--mm-ink-subtle)]">{placeholder || 'No content yet.'}</p>
            )}
          </div>
        </ScrollArea>
      )}
    </div>
  )
}
