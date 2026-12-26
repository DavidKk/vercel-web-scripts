import type { NextRequest } from 'next/server'

import { api } from '@/initializer/controller'
import { jsonSuccess, jsonUnauthorized, standardResponseError } from '@/initializer/response'
import { checkVaultSyncAccessGate, softDeleteVaultSyncItem } from '@/services/turso/vaultStore'
import { withVaultRandomDelay } from '@/services/vault/randomDelay'
import { resolveVaultOwnerUserId } from '@/services/vault/vaultRouteAuth'
import { isValidVaultSecretKey } from '@/shared/vault/host-matcher'

export interface VaultKeyParams {
  key: string
}

/**
 * DELETE /api/v1/vault/items/:key — soft-delete a zero-knowledge Vault envelope across synced devices.
 * Enforces mandatory 2s~5s cryptographic random response delay across all status codes.
 */
export const DELETE = api<VaultKeyParams>(async (req: NextRequest, context) => {
  return withVaultRandomDelay(async () => {
    const userId = await resolveVaultOwnerUserId(req, 'settings:write')
    if (!userId) {
      return jsonUnauthorized()
    }

    const gate = await checkVaultSyncAccessGate(userId, {
      vaultKeyProof: req.headers.get('x-magky-vault-key-proof'),
      totpCode: req.headers.get('x-magky-vault-totp'),
    })
    if (!gate.allowed) {
      return standardResponseError('VAULT_TOTP_REQUIRED: Cloud Vault 2FA verification required.', { code: 403 }).toJsonResponse(403)
    }

    const { key: rawKey } = await context.params
    const secretKey = decodeURIComponent(rawKey ?? '').trim()
    if (!isValidVaultSecretKey(secretKey)) {
      return standardResponseError('Invalid Vault secret key', { code: 400 }).toJsonResponse(400)
    }

    const deleted = await softDeleteVaultSyncItem(userId, secretKey)
    return jsonSuccess({ key: secretKey, deleted, serverTime: Date.now() })
  })
})
