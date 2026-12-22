import { checkAccess } from '@/services/auth/access'
import { getCurrentSessionUser } from '@/services/auth/session'
import { isValidExtensionRedirectUri, sanitizeExtensionScopes } from '@/services/turso/extensionSessions'

import { AuthorizeClient } from './AuthorizeClient'

export const dynamic = 'force-dynamic'

export default async function ExtensionAuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const str = (key: string) => (typeof params[key] === 'string' ? (params[key] as string).trim() : '')

  const redirectUri = str('redirect_uri')
  const state = str('state')
  const codeChallenge = str('code_challenge')
  const codeChallengeMethod = str('code_challenge_method') || 'S256'
  const deviceName = str('device_name') || 'Magky Chrome Extension'
  const deviceId = str('device_id')
  const rawScopes = str('scope')
  const scopes = sanitizeExtensionScopes(rawScopes ? rawScopes.split(/[\s,]+/).filter(Boolean) : undefined)

  const currentUrl = `/extension/authorize?${new URLSearchParams(
    Object.entries({
      redirect_uri: redirectUri,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: codeChallengeMethod,
      device_name: deviceName,
      ...(deviceId ? { device_id: deviceId } : {}),
      ...(rawScopes ? { scope: rawScopes } : {}),
    })
  ).toString()}`

  await checkAccess({ isApiRouter: false, redirectUrl: currentUrl })

  if (!isValidExtensionRedirectUri(redirectUri) || !state || codeChallengeMethod !== 'S256' || codeChallenge.length < 43) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--mm-canvas)] p-4 text-xs text-[var(--mm-danger-text)]">
        Invalid extension authorization request parameters.
      </div>
    )
  }

  const session = await getCurrentSessionUser()
  const username = session?.user.username || 'User'

  return (
    <AuthorizeClient
      username={username}
      redirectUri={redirectUri}
      state={state}
      codeChallenge={codeChallenge}
      codeChallengeMethod={codeChallengeMethod}
      deviceName={deviceName}
      deviceId={deviceId}
      scopes={scopes}
    />
  )
}
