'use client'

import Image from 'next/image'
import { useState } from 'react'
import { LuCheck, LuShieldCheck, LuX } from 'react-icons/lu'

import { useLocaleCode } from '@/components/i18n/LocaleProvider'
import { Button } from '@/components/ui'

interface AuthorizeClientProps {
  username: string
  redirectUri: string
  state: string
  codeChallenge: string
  codeChallengeMethod: string
  deviceName: string
  deviceId: string
  scopes: string[]
}

const SCOPE_LABELS: Record<string, { zh: string; en: string }> = {
  'settings:read': { zh: '读取个人同步配置与规则', en: 'Read personal sync settings & rules' },
  'settings:write': { zh: '保存个人同步配置与规则', en: 'Save personal sync settings & rules' },
  'scripts:read': { zh: '读取脚本元数据与运行时状态', en: 'Read script metadata & runtime status' },
  'skills:read': { zh: '读取已启用的平台 Skills', en: 'Read enabled platform Skills' },
}

export function AuthorizeClient({ username, redirectUri, state, codeChallenge, codeChallengeMethod, deviceName, deviceId, scopes }: AuthorizeClientProps) {
  const locale = useLocaleCode()
  const isZh = locale === 'zh'
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleApprove = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/extension/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          redirectUri,
          state,
          codeChallenge,
          codeChallengeMethod,
          deviceName,
          deviceId: deviceId || undefined,
          scopes,
        }),
      })
      const json = (await res.json().catch(() => null)) as { message?: string; data?: { redirectUrl?: string } } | null
      if (!res.ok || !json?.data?.redirectUrl) {
        setError(json?.message || `HTTP ${res.status}`)
        return
      }
      window.location.href = json.data.redirectUrl
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeny = () => {
    const callbackUrl = new URL(redirectUri)
    callbackUrl.searchParams.set('error', 'access_denied')
    callbackUrl.searchParams.set('state', state)
    window.location.href = callbackUrl.toString()
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--mm-canvas)] p-4 text-[var(--mm-ink)]">
      <section className="w-full max-w-md rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6 shadow-xl">
        <div className="flex items-center gap-3 border-b border-[var(--mm-border-subtle)] pb-4">
          <Image src="/logo.png" alt="Magky logo" width={36} height={36} className="rounded-lg shrink-0" priority />
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-[var(--mm-ink-strong)]">{isZh ? '授权 Magky 浏览器插件' : 'Authorize Magky Extension'}</h1>
            <p className="mt-0.5 text-[11px] text-[var(--mm-ink-muted)]">{isZh ? `当前账号：${username}` : `Signed in as ${username}`}</p>
          </div>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          <div className="flex items-center gap-2 rounded-md border border-[var(--mm-border)] bg-[var(--mm-canvas)] px-3 py-2">
            <LuShieldCheck className="h-4 w-4 shrink-0 text-[var(--mm-accent-text)]" aria-hidden="true" />
            <div className="min-w-0">
              <div className="font-medium text-[var(--mm-ink-strong)]">{deviceName}</div>
              <div className="text-[10px] text-[var(--mm-ink-muted)]">
                {isZh ? '将签发可随时吊销的短期会话凭据（PKCE S256），不暴露固定主 Token。' : 'Issues a revocable short-lived session (PKCE S256) with no static master token.'}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-[var(--mm-ink-muted)]">{isZh ? '请求权限范围' : 'Requested permissions'}</div>
            <ul className="space-y-1 rounded-md border border-[var(--mm-border-subtle)] bg-[var(--mm-canvas)]/50 p-2.5">
              {scopes.map((scope) => (
                <li key={scope} className="flex items-center gap-2 text-[11px] text-[var(--mm-ink)]">
                  <LuCheck className="h-3.5 w-3.5 shrink-0 text-[var(--mm-success-text)]" aria-hidden="true" />
                  <span>{SCOPE_LABELS[scope] ? (isZh ? SCOPE_LABELS[scope].zh : SCOPE_LABELS[scope].en) : scope}</span>
                </li>
              ))}
            </ul>
          </div>

          {error ? (
            <div className="rounded-md border border-[var(--mm-danger-border)] bg-[var(--mm-danger-bg)] px-3 py-2 text-[11px] text-[var(--mm-danger-text)]">{error}</div>
          ) : null}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <Button variant="secondary" disabled={submitting} onClick={handleDeny}>
            <LuX className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isZh ? '拒绝' : 'Deny'}</span>
          </Button>
          <Button variant="primary" disabled={submitting} onClick={() => void handleApprove()}>
            <LuCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isZh ? '允许授权' : 'Authorize'}</span>
          </Button>
        </div>
      </section>
    </div>
  )
}
