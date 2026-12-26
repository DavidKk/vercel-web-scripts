import type { NextRequest } from 'next/server'

import { api } from '@/initializer/controller'
import { jsonSuccess, jsonUnauthorized, standardResponseError } from '@/initializer/response'
import { checkVaultSyncAccessGate, getVaultSyncSnapshot, purgeUserVault, upsertVaultSyncPayload, verifyVaultCloudTotpOrRecovery } from '@/services/turso/vaultStore'
import { withVaultRandomDelay } from '@/services/vault/randomDelay'
import { resolveVaultOwnerUserId } from '@/services/vault/vaultRouteAuth'

/**
 * GET /api/v1/vault — pull zero-knowledge E2EE Vault config and ciphertext envelopes.
 * Enforces mandatory 2s~5s cryptographic random response delay across all status codes,
 * plus optional TOTP 2FA gate when accessed from an unpaired device without `X-Magky-Vault-Key-Proof`.
 */
export const GET = api(async (req: NextRequest) => {
  return withVaultRandomDelay(async () => {
    const userId = await resolveVaultOwnerUserId(req, 'settings:read')
    if (!userId) {
      return jsonUnauthorized()
    }
    const url = new URL(req.url)
    const sinceRaw = Number(url.searchParams.get('since') ?? 0)
    const since = Number.isFinite(sinceRaw) && sinceRaw > 0 ? sinceRaw : 0
    const strictPair = url.searchParams.get('requirePair') === '1'

    const gate = await checkVaultSyncAccessGate(userId, {
      vaultKeyProof: req.headers.get('x-magky-vault-key-proof'),
      totpCode: req.headers.get('x-magky-vault-totp'),
    })
    if (!gate.allowed) {
      if (strictPair) {
        return standardResponseError('VAULT_TOTP_REQUIRED: Enter your 6-digit 2FA code or recovery code to pair this device.', { code: 403 }).toJsonResponse(403)
      }
      return jsonSuccess({
        vaultConfig: null,
        items: [],
        totpEnabled: true,
        totpRequired: true,
        serverTime: Date.now(),
      })
    }

    const snapshot = await getVaultSyncSnapshot(userId, { since })
    return jsonSuccess(snapshot)
  })
})

/**
 * PUT /api/v1/vault — push zero-knowledge E2EE Vault config and/or ciphertext envelopes.
 * Enforces mandatory 2s~5s cryptographic random response delay across all status codes.
 */
export const PUT = api(async (req: NextRequest) => {
  return withVaultRandomDelay(async () => {
    const userId = await resolveVaultOwnerUserId(req, 'settings:write')
    if (!userId) {
      return jsonUnauthorized()
    }
    const vaultKeyProof = req.headers.get('x-magky-vault-key-proof')
    const gate = await checkVaultSyncAccessGate(userId, {
      vaultKeyProof,
      totpCode: req.headers.get('x-magky-vault-totp'),
    })
    if (!gate.allowed) {
      return standardResponseError('VAULT_TOTP_REQUIRED: Cloud Vault 2FA verification required.', { code: 403 }).toJsonResponse(403)
    }

    const body = (await req.json().catch(() => null)) as { vaultConfig?: unknown; items?: unknown[] } | null
    if (!body || typeof body !== 'object') {
      return standardResponseError('Invalid JSON payload', { code: 400 }).toJsonResponse(400)
    }
    try {
      const result = await upsertVaultSyncPayload(userId, body, undefined, { vaultKeyProof })
      return jsonSuccess(result)
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Invalid Vault sync payload'
      return standardResponseError(msg, { code: 400 }).toJsonResponse(400)
    }
  })
})

/**
 * DELETE /api/v1/vault — completely purge the authenticated user's cloud-synced Vault config and items.
 * Enforces mandatory 2s~5s cryptographic random response delay AND requires `X-Magky-Vault-Totp` when cloud 2FA is enabled.
 */
export const DELETE = api(async (req: NextRequest) => {
  return withVaultRandomDelay(async () => {
    const userId = await resolveVaultOwnerUserId(req, 'settings:write')
    if (!userId) {
      return jsonUnauthorized()
    }
    const totpCheck = await verifyVaultCloudTotpOrRecovery(userId, req.headers.get('x-magky-vault-totp'))
    if (!totpCheck.ok) {
      return standardResponseError('VAULT_TOTP_REQUIRED: Enter your 6-digit 2FA code or recovery code to purge cloud Vault data.', { code: 403 }).toJsonResponse(403)
    }
    const result = await purgeUserVault(userId)
    return jsonSuccess(result)
  })
})
