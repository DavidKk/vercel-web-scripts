import type { NextRequest } from 'next/server'

import { api } from '@/initializer/controller'
import { jsonSuccess, jsonUnauthorized, standardResponseError } from '@/initializer/response'
import { configureVaultCloudTotp } from '@/services/turso/vaultStore'
import { withVaultRandomDelay } from '@/services/vault/randomDelay'
import { resolveVaultOwnerUserId } from '@/services/vault/vaultRouteAuth'

/**
 * POST /api/v1/vault/totp — enable or disable TOTP 2FA protection on the user's cloud Vault.
 * Enforces mandatory 2s~5s cryptographic random response delay across all status codes.
 */
export const POST = api(async (req: NextRequest) => {
  return withVaultRandomDelay(async () => {
    const userId = await resolveVaultOwnerUserId(req, 'settings:write')
    if (!userId) {
      return jsonUnauthorized()
    }

    const body = (await req.json().catch(() => null)) as {
      action?: 'enable' | 'disable'
      vaultId?: string
      secret?: string
      recoveryHashes?: string[]
      code?: string
    } | null
    if (!body || (body.action !== 'enable' && body.action !== 'disable')) {
      return standardResponseError('Invalid action (expected "enable" or "disable").', { code: 400 }).toJsonResponse(400)
    }

    try {
      if (body.action === 'enable') {
        if (!body.vaultId || !body.secret || !body.code) {
          return standardResponseError('Missing vaultId, secret, or 6-digit TOTP code.', { code: 400 }).toJsonResponse(400)
        }
        const res = await configureVaultCloudTotp(userId, {
          action: 'enable',
          vaultId: body.vaultId,
          secret: body.secret,
          recoveryHashes: Array.isArray(body.recoveryHashes) ? body.recoveryHashes : [],
          code: body.code,
          vaultKeyProof: req.headers.get('x-magky-vault-key-proof'),
        })
        return jsonSuccess(res)
      }

      if (!body.code) {
        return standardResponseError('6-digit TOTP code or recovery code is required to disable 2FA.', { code: 400 }).toJsonResponse(400)
      }
      const res = await configureVaultCloudTotp(userId, {
        action: 'disable',
        code: body.code,
      })
      return jsonSuccess(res)
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to update cloud Vault 2FA.'
      return standardResponseError(msg, { code: 400 }).toJsonResponse(400)
    }
  })
})
