'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { LuBan, LuKeyRound, LuPencil } from 'react-icons/lu'

import { useT } from '@/components/i18n/LocaleProvider'
import { useNotification } from '@/components/Notification'
import { Tooltip } from '@/components/Tooltip'
import { Button, CardList } from '@/components/ui'
import { usePageWebMcp } from '@/initializer/webmcp'
import type { PublicApiToken } from '@/services/turso/apiTokens'

import { AdminPageFrame } from '../_components/AdminPageFrame'
import { LocalTime } from '../_components/LocalTime'

interface TokensPanelProps {
  initialApiTokens: PublicApiToken[]
  basePath?: string
}

/**
 * API tokens list card (`/admin/tokens` or `/settings/tokens`), matching users & models:
 * top-right Add Token button links to `${basePath}/new`; row actions use icon + tooltip only.
 */
export function TokensPanel({ initialApiTokens, basePath = '/admin/tokens' }: TokensPanelProps) {
  const t = useT()
  const router = useRouter()
  const { error: notifyError, success: notifySuccess } = useNotification()
  const [tokens, setTokens] = useState<PublicApiToken[]>(initialApiTokens)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const trimmedQuery = query.trim().toLowerCase()
  const filteredTokens = trimmedQuery ? tokens.filter((tok) => `${tok.name} ${tok.tokenPrefix} ${(tok.scopes ?? []).join(' ')}`.toLowerCase().includes(trimmedQuery)) : tokens

  const webMcpRef = useRef<{
    tokens: PublicApiToken[]
    basePath: string
    setQuery: (q: string) => void
    refresh: () => Promise<void>
    navigate: (href: string) => void
  } | null>(null)
  webMcpRef.current = {
    tokens,
    basePath,
    setQuery,
    refresh: refreshTokens,
    navigate: (href) => router.push(href),
  }
  usePageWebMcp('tokens-list', () => [
    {
      name: 'mm_tokens_list',
      description: 'List API tokens metadata (never exposes secret values).',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute() {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Tokens page inactive.' }
        return {
          ok: true,
          count: ctx.tokens.length,
          tokens: ctx.tokens.map((tok) => ({ id: tok.id, name: tok.name, prefix: tok.tokenPrefix, scopes: tok.scopes, revokedAt: tok.revokedAt })),
        }
      },
    },
    {
      name: 'mm_tokens_search',
      description: 'Filter API tokens list by query text.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
      execute(raw) {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Tokens page inactive.' }
        const next = typeof raw?.query === 'string' ? raw.query : ''
        ctx.setQuery(next)
        return { ok: true, query: next }
      },
    },
    {
      name: 'mm_tokens_refresh',
      description: 'Reload API tokens metadata from server.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Tokens page inactive.' }
        await ctx.refresh()
        return { ok: true }
      },
    },
    {
      name: 'mm_tokens_navigate',
      description: 'Navigate to create a new token or edit an existing one by id.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, additionalProperties: false },
      execute(raw) {
        const ctx = webMcpRef.current
        if (!ctx) return { ok: false, error: 'Tokens page inactive.' }
        const id = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : ''
        const href = id ? `${ctx.basePath}/${encodeURIComponent(id)}` : `${ctx.basePath}/new`
        ctx.navigate(href)
        return { ok: true, href }
      },
    },
  ])

  async function refreshTokens() {
    const res = await fetch('/api/admin/tokens', { cache: 'no-store' })
    const json = (await res.json().catch(() => null)) as { data?: { tokens?: PublicApiToken[] } } | null
    if (res.ok && Array.isArray(json?.data?.tokens)) {
      setTokens(json.data.tokens)
    }
  }

  async function handleRevokeToken(id: string) {
    setBusyId(id)
    try {
      const res = await fetch(`/api/admin/tokens?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      const json = (await res.json().catch(() => null)) as { message?: string } | null
      if (!res.ok) {
        notifyError(json?.message || `HTTP ${res.status}`)
        return
      }
      notifySuccess(json?.message || 'OK')
      await refreshTokens()
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <AdminPageFrame titleKey="admin.tokensTitle" subtitleKey="admin.tokensSubtitle">
      <CardList
        title={t('admin.tokensListTitle')}
        description={t('admin.tokensCardDesc')}
        count={filteredTokens.length}
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder={t('common.search')}
        addAction={{ href: `${basePath}/new`, label: t('admin.addTokenBtn') }}
        isEmpty={filteredTokens.length === 0}
        emptyTitle={trimmedQuery ? t('common.noData') : t('admin.noTokensYet')}
      >
        {filteredTokens.map((tok) => {
          const isRevoked = Boolean(tok.revokedAt)
          const busy = busyId === tok.id

          return (
            <li key={tok.id} className="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-[var(--mm-hover)]/50">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface)] text-[var(--mm-ink-muted)]">
                  <LuKeyRound className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`${basePath}/${encodeURIComponent(tok.id)}`}
                      className="truncate text-xs font-semibold text-[var(--mm-ink-strong)] transition-colors hover:text-[var(--mm-accent-text)]"
                    >
                      {tok.name}
                    </Link>
                    <code className="rounded bg-[var(--mm-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[var(--mm-accent-text)]">{tok.tokenPrefix}…</code>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-medium uppercase leading-none"
                      style={{
                        backgroundColor: isRevoked ? 'var(--mm-danger-bg)' : 'var(--mm-success-bg)',
                        color: isRevoked ? 'var(--mm-danger-text)' : 'var(--mm-success-text)',
                      }}
                    >
                      {isRevoked ? 'revoked' : 'active'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--mm-ink-muted)]">
                    <span className="font-mono">{tok.scopes.join(', ')}</span>
                    <span className="text-[var(--mm-ink-subtle)]">·</span>
                    <span>
                      {t('admin.lastUsed')}: <LocalTime ts={tok.lastUsedAt} />
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <Tooltip content={t('admin.editToken')} placement="top">
                  <Link
                    href={`${basePath}/${encodeURIComponent(tok.id)}`}
                    aria-label={t('admin.editToken')}
                    className="box-border inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-[var(--mm-ink-muted)] transition-colors hover:border-[var(--mm-border)] hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
                  >
                    <LuPencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </Tooltip>

                {!isRevoked ? (
                  !busy ? (
                    <Tooltip content={t('admin.revoke')} placement="top">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('admin.revoke')}
                        className="w-8 px-0 hover:text-[var(--mm-danger-text)]"
                        onClick={() => void handleRevokeToken(tok.id)}
                      >
                        <LuBan className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </Tooltip>
                  ) : (
                    <Button variant="ghost" size="sm" aria-label={t('admin.revoke')} disabled disabledReason={t('admin.working')} className="w-8 px-0">
                      <LuBan className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  )
                ) : null}
              </div>
            </li>
          )
        })}
      </CardList>
    </AdminPageFrame>
  )
}
