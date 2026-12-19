'use client'

import { useRequest } from 'ahooks'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { FiCheck, FiEye, FiEyeOff, FiGithub, FiLock, FiUser } from 'react-icons/fi'

import type { AlertImperativeHandler } from '@/components/Alert'
import Alert from '@/components/Alert'
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher'
import { Spinner } from '@/components/Spinner'
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher'
import { Vercel2FALoginButton } from '@/components/Vercel2FALoginButton'
import { repositoryUrl } from '@/config/package'
import { useOAuthLoginContext, withOAuthLogin } from '@/services/oauth-login/withOAuthLogin'
import { tracedFetch } from '@/shared/traced-fetch'

export interface LoginFormProps {
  enable2FA?: boolean
  redirectUrl?: string
  /** When set, shows “Continue with Signet” (auth center base URL; see `getSignetAuthCenterOrigin`). */
  vercel2FAOrigin?: string | null
  /** Hosted Signet SDK URL from the server (`getSignetSdkModuleUrl()`); required when `vercel2FAOrigin` is set. */
  signetSdkModuleUrl?: string
}

function LoginForm(props: LoginFormProps) {
  const { enable2FA, redirectUrl = '/editor', vercel2FAOrigin, signetSdkModuleUrl } = props
  const oauth = useOAuthLoginContext()

  if (oauth.isHandlingCallback) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-[var(--mm-canvas)] gap-4">
        <Spinner color="text-[var(--mm-accent)]" />
        <p className="text-[var(--mm-ink)] text-sm">Validating third-party login...</p>
      </div>
    )
  }

  // const launchingOAuth = oauth.status === 'launching'
  // const redirectingOAuth = oauth.status === 'redirecting'
  // const oauthDisabled = !oauth.available || launchingOAuth || redirectingOAuth

  // const handleOAuthClick = () => {
  //   oauth.resetError()
  //   oauth.launch()
  // }

  // const oauthButtonLabel = (() => {
  //   if (!oauth.available) {
  //     return 'Third-party login is disabled'
  //   }
  //   if (launchingOAuth) {
  //     return 'Preparing secure handshake...'
  //   }
  //   if (redirectingOAuth) {
  //     return 'Redirecting to third-party login...'
  //   }
  //   return 'Vercel 2FA Login'
  // })()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(true)
  const [access2FAToken, setAccess2FAToken] = useState('')
  const [complete, setComplete] = useState(false)
  const alertRef = useRef<AlertImperativeHandler>(null)
  const router = useRouter()

  const { run: submit, loading: submitting } = useRequest(
    async () => {
      if (!username || !password) {
        throw new Error('Username and password are required')
      }

      const response = await tracedFetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, token: access2FAToken, rememberMe }),
      })

      if (!response.ok) {
        throw new Error('Invalid username or password')
      }
    },
    {
      manual: true,
      throttleWait: 1000,
      onSuccess: () => {
        router.push(redirectUrl)
        setComplete(true)
      },
      onError: (error: Error) => {
        alertRef.current?.show(error.message, { type: 'error' })
      },
    }
  )

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    submit()
  }

  useEffect(() => {
    if (username && password && access2FAToken) {
      submit()
    }
  }, [username, password, access2FAToken])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const params = new URLSearchParams(window.location.search)
    const err = params.get('vf2fa_error')
    if (!err) {
      return
    }
    const message =
      err === 'missing_token'
        ? 'Signet login missing token. Try again.'
        : err === 'invalid_state'
          ? 'Signet login state check failed. Try signing in again.'
          : err === 'verify_failed'
            ? 'Could not verify login with the auth center. Check auth center origin env (see getSignetAuthCenterOrigin) and auth center logs.'
            : `Signet login error: ${err}`
    alertRef.current?.show(message, { type: 'error' })
    params.delete('vf2fa_error')
    const qs = params.toString()
    const path = qs ? `${window.location.pathname}?${qs}` : window.location.pathname
    window.history.replaceState(null, '', path)
  }, [])

  const githubUrl = repositoryUrl || 'https://github.com/DavidKk/vercel-web-scripts'
  const inputClass =
    'mt-1 w-full px-3.5 py-2.5 bg-[var(--mm-input-bg)] border border-[var(--mm-border)] rounded-md text-[var(--mm-ink)] placeholder:text-[var(--mm-ink-subtle)] placeholder:tracking-normal text-sm focus:ring-2 focus:ring-[var(--mm-accent)]/25 focus:border-[var(--mm-accent)] focus:outline-none transition-colors'
  const inputWithLeftIconClass =
    'mt-1 w-full pl-10 pr-3.5 py-2.5 bg-[var(--mm-input-bg)] border border-[var(--mm-border)] rounded-md text-[var(--mm-ink)] placeholder:text-[var(--mm-ink-subtle)] placeholder:tracking-normal text-sm focus:ring-2 focus:ring-[var(--mm-accent)]/25 focus:border-[var(--mm-accent)] focus:outline-none transition-colors'
  const passwordInputClass =
    'mt-1 w-full pl-10 pr-10 py-2.5 bg-[var(--mm-input-bg)] border border-[var(--mm-border)] rounded-md text-[var(--mm-ink)] placeholder:text-[var(--mm-ink-subtle)] placeholder:tracking-normal text-sm focus:ring-2 focus:ring-[var(--mm-accent)]/25 focus:border-[var(--mm-accent)] focus:outline-none transition-colors'

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[var(--mm-canvas)] px-4 py-8 text-[var(--mm-ink)]">
      {/* Top-right theme/locale + GitHub link */}
      <div className="absolute top-4 right-4 flex items-center gap-1.5">
        <ThemeSwitcher compact />
        <LocaleSwitcher compact />
        {githubUrl && (
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--mm-ink-muted)] hover:text-[var(--mm-ink-strong)] hover:bg-[var(--mm-hover)] transition-colors"
            title="View on GitHub"
          >
            <FiGithub className="w-4 h-4" />
          </a>
        )}
      </div>
      <form onSubmit={handleSubmit} className="w-full max-w-md rounded-xl border border-[var(--mm-border)] bg-[var(--mm-surface)] p-6" style={{ boxShadow: 'var(--mm-shadow)' }}>
        <div className="mb-5 flex flex-col items-center gap-3">
          <Link href="/" className="flex flex-col items-center gap-3 rounded-md hover:opacity-90 transition-opacity" aria-label="Magky home">
            <Image src="/logo.png" alt="Magky logo" width={72} height={72} className="rounded-md" priority />
            <h1 className="text-xl font-semibold text-[var(--mm-ink-strong)]">Magky</h1>
          </Link>
          <p className="text-center text-sm text-[var(--mm-ink-muted)]">Sign in to open the script editor</p>
        </div>

        <div className="flex flex-col items-center gap-3">
          <div className="relative w-full">
            <FiUser className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mm-ink-subtle)]" />
            <input type="text" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Username" required className={inputWithLeftIconClass} />
          </div>

          <div className="relative w-full">
            <FiLock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mm-ink-subtle)]" />
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Password"
              required
              className={passwordInputClass}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-2 top-1/2 rounded p-1 text-[var(--mm-ink-subtle)] -translate-y-1/2 transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              title={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <FiEyeOff className="h-4 w-4" /> : <FiEye className="h-4 w-4" />}
            </button>
          </div>

          {enable2FA && (
            <input
              value={access2FAToken}
              onChange={(event) => setAccess2FAToken(event.target.value)}
              placeholder="2FA Code"
              maxLength={6}
              pattern="\d{6}"
              required
              className={`${inputClass} text-center tracking-[1em]`}
            />
          )}

          <label className="flex w-full cursor-pointer select-none items-center gap-2 text-sm text-[var(--mm-ink-muted)]">
            <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
              <input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} className="peer sr-only" />
              <span className="absolute inset-0 rounded border border-[var(--mm-border)] bg-[var(--mm-input-bg)] transition-colors peer-checked:border-[var(--mm-accent)] peer-checked:bg-[var(--mm-accent)]" />
              <FiCheck className="relative h-3 w-3 text-white opacity-0 transition-opacity peer-checked:opacity-100" />
            </span>
            <span>Remember me</span>
          </label>

          <button
            disabled={submitting || complete}
            type="submit"
            className="relative w-full bg-[var(--mm-accent)] text-white px-4 py-2.5 rounded-md text-sm font-medium hover:bg-[var(--mm-accent-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {submitting ? (
              <div>
                <span className="w-6 h-6 absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
                  <Spinner />
                </span>
                &nbsp;
              </div>
            ) : complete ? (
              <span>Redirecting to dashboard, please wait...</span>
            ) : (
              <span>Login</span>
            )}
          </button>

          <div className="w-full max-w-lg">
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[var(--mm-border-subtle)]"></div>
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="px-2 bg-[var(--mm-surface)] text-[var(--mm-ink-subtle)]">Or</span>
              </div>
            </div>
          </div>

          {vercel2FAOrigin && signetSdkModuleUrl ? (
            <Vercel2FALoginButton authCenterOrigin={vercel2FAOrigin} signetSdkModuleUrl={signetSdkModuleUrl} postLoginPath={redirectUrl} rememberMe={rememberMe} />
          ) : (
            <p className="text-xs text-[var(--mm-ink-subtle)] text-center max-w-lg leading-relaxed">
              Optional: set <code className="font-mono text-[var(--mm-ink-muted)]">SIGNET_SDK_URL</code> to your hosted{' '}
              <code className="font-mono text-[var(--mm-ink-muted)]">signet-client.mjs</code> (same-origin Signet); see{' '}
              <code className="font-mono text-[var(--mm-ink-muted)]">.env.example</code>.
            </p>
          )}

          <Alert ref={alertRef} />
        </div>

        {/* {oauth.available && (
          <>
            <div className="text-center text-sm text-gray-500 w-full">- Or continue with a trusted vercel-2fa account -</div>
            <button
              type="button"
              onClick={handleOAuthClick}
              disabled={oauthDisabled}
              className="relative w-full max-w-lg border border-indigo-500 text-indigo-600 px-4 py-2 rounded disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {(launchingOAuth || redirectingOAuth) && (
                <span className="w-6 h-6 absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
                  <Spinner />
                </span>
              )}
              <span className={launchingOAuth || redirectingOAuth ? 'opacity-60' : undefined}>{oauthButtonLabel}</span>
            </button>
            {oauth.error && <p className="text-sm text-red-500 text-center w-full">{oauth.error}</p>}
          </>
        )} */}
      </form>
    </div>
  )
}

export default withOAuthLogin(LoginForm)
