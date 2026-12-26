/**
 * Shared types and `{{vault:key}}` template expansion helpers for Magky Secret Vault
 * across Preset userscript runtime, Isolated Content Script bridge, Extension Background, and Admin UI.
 */

import { isValidVaultSecretKey } from './host-matcher'
import type { VaultSecretType } from './vault-crypto'

/**
 * Decrypted secret result returned to authorized userscripts by `GME_getSecret(key)`.
 */
export interface GME_VaultSecretResult {
  /** Vault secret key identifier */
  key: string
  /** Secret item type (`login` or `secret`) */
  type: VaultSecretType
  /** Optional login username when `type === 'login'` */
  username?: string
  /** Decrypted secret password, token, or API key */
  value: string
}

/**
 * Multi-field login form selector/element descriptor accepted by `GME_fillSecret`.
 */
export interface GME_FillSecretFieldMap {
  /** Selector or input element to receive `username` */
  username?: string | HTMLElement
  /** Selector or input element to receive `value` (password) */
  password?: string | HTMLElement
  /** Alias of `password` for single-value secret inputs */
  value?: string | HTMLElement
}

/**
 * Target accepted by `GME_fillSecret`: a single CSS selector, a single input element, or a `{ username, password }` map.
 */
export type GME_FillSecretTarget = string | HTMLElement | GME_FillSecretFieldMap

/**
 * Optional behavior flags for `GME_fillSecret`.
 */
export interface GME_FillSecretOptions {
  /** Which field to fill when `target` is a single selector or element (defaults to `'value'`) */
  field?: 'value' | 'username'
}

/**
 * Zero-plaintext result returned by `GME_fillSecret` after isolated DOM injection.
 */
export interface GME_FillSecretResult {
  /** True when at least one target input was filled */
  ok: boolean
  /** Names of fields filled (`username`, `password`, `value`) */
  filled: Array<'username' | 'password' | 'value'>
  /** Actionable error message when `ok === false` */
  error?: string
}

/**
 * Options for `GME_ensureSecret(key, options?)` when prompting in the native Side Panel if missing.
 */
export interface GME_EnsureSecretOptions {
  /** Credential kind shown in the Side Panel capture card when missing (defaults to `'login'`) */
  type?: VaultSecretType
  /** Human-readable display label shown in the Side Panel card (defaults to `secretKey`) */
  label?: string
  /** Optional context hint explaining why the script needs this credential */
  description?: string
  /** Default E2EE cloud sync toggle state in the Side Panel card (defaults to `true`) */
  syncEnabled?: boolean
  /** Force opening the Side Panel capture card to update/overwrite an existing credential */
  forceUpdate?: boolean
  /** When `false`, ensures the credential is stored without returning plaintext `value` to script JS */
  returnValue?: boolean
}

/** Session storage key broadcasting an active Vault Side Panel prompt (`unlock` or `capture`). */
export const VAULT_PENDING_PROMPT_SESSION_KEY = 'vws_vault_pending_prompt_v1'

/**
 * Pending interactive Vault unlock or credential-capture request rendered inside the Chrome Native Side Panel.
 */
export interface PendingVaultSidepanelPrompt {
  /** Unique prompt request identifier */
  requestId: string
  /** Prompt mode: `'unlock'` (existing secret, session locked) or `'capture'` (missing/forced secret input) */
  kind: 'unlock' | 'capture'
  /** Originating browser tab ID */
  tabId: number
  /** Canonical hostname locked to the originating tab (e.g. `erp.company.com`) */
  host: string
  /** Calling userscript filename */
  scriptFile: string
  /** Requested Vault secret key */
  secretKey: string
  /** True when the Vault is currently locked and also requires Master Passphrase entry */
  needsUnlock: boolean
  /** Default credential type for `'capture'` prompts */
  secretType?: VaultSecretType
  /** Human-readable label shown in `'capture'` prompts */
  label?: string
  /** Optional context hint from script */
  description?: string
  /** Default `syncEnabled` checkbox value for `'capture'` prompts */
  defaultSyncEnabled?: boolean
  /** True when at least one local WebAuthn device passkey can unlock the session */
  hasPasskeyUnlock?: boolean
  /** True when local 6-digit TOTP quick-unlock slot is active on this device */
  hasTotpQuickUnlock?: boolean
  /** Creation epoch ms */
  createdAt: number
}

/**
 * WebAuthn device key protection mode (`prf` hardware derivation vs `local-assertion` verified challenge + IndexedDB seal).
 */
export type VaultPasskeyMode = 'prf' | 'local-assertion'

/**
 * Non-sensitive metadata for a registered local WebAuthn device unlock credential.
 */
export interface VaultPasskeySummary {
  /** Base64url WebAuthn credential ID */
  id: string
  /** User-assigned device name (e.g. `MacBook Touch ID`) */
  label: string
  /** Key wrapping mode (`prf` or `local-assertion`) */
  mode: VaultPasskeyMode
  /** Base64url 32-byte PRF evaluation salt (present when `mode === 'prf'`) */
  prfSalt?: string
  /** Optional authenticator transport hints (`internal`, `usb`, `nfc`, `ble`, `hybrid`) */
  transports?: string[]
  /** Registration timestamp in ms */
  createdAt: number
  /** Last successful unlock timestamp in ms */
  lastUsedAt: number | null
}

/**
 * Ephemeral TOTP setup draft generated locally before user verifies the 6-digit authenticator code.
 */
export interface VaultTotpSetupDraft {
  /** Uppercase RFC 4648 Base32 secret */
  secret: string
  /** Standard `otpauth://totp/...` URI */
  otpauthUri: string
  /** Offline-rendered `<svg>` QR code markup */
  qrSvg: string
}

/**
 * Non-sensitive Vault item metadata summary safe for Admin locked state and Kiki `ext_vault_list`.
 */
export interface VaultPublicItemSummary {
  /** Unique item key */
  key: string
  /** Non-sensitive display label */
  labelHint: string
  /** Item kind (`login` or `secret`) */
  type: VaultSecretType
  /** Canonical allowed domain patterns */
  allowedHosts: string[]
  /** Multi-device E2EE sync enabled flag */
  syncEnabled: boolean
  /** Prompt confirmation on every script read */
  requireConfirmEachUse?: boolean
  /** Revision number */
  version: number
  /** Last updated epoch ms */
  updatedAt: number
}

/**
 * Lifecycle state of the local Secret Vault instance.
 */
export type VaultLifecycleState = 'uninitialized' | 'needs_pairing' | 'locked' | 'unlocked'

/**
 * Public Vault status snapshot exposed to `admin.html#vault`, Popup, and `ext_vault_list`.
 */
export interface VaultStatusSnapshot {
  /** Current Vault lifecycle state */
  state: VaultLifecycleState
  /** Active Vault UUID when initialized or discovered on server */
  vaultId: string | null
  /** Idle auto-lock timeout in minutes (`0` = lock on browser close only) */
  autoLockMinutes: number
  /** Epoch timestamp (ms) until which passphrase entry is rate-limited (`0` when not cooling down) */
  lockedUntil: number
  /** Consecutive failed unlock attempts */
  failedAttempts: number
  /** Last successful cloud sync timestamp in ms */
  lastSyncAt: number | null
  /** Public metadata of active Vault items (never includes plaintext or ciphertexts) */
  items: VaultPublicItemSummary[]
  /** Locally registered WebAuthn device keys capable of passwordless unlock on this browser */
  passkeys?: VaultPasskeySummary[]
  /** True when TOTP 2FA is enabled on this Vault */
  totpEnabled?: boolean
  /** True when the 6-digit TOTP local quick-unlock slot is active (auto-wiped after 5 consecutive bad TOTP tries) */
  totpQuickUnlockAvailable?: boolean
  /** Remaining unused one-time TOTP recovery codes */
  totpRemainingRecoveryCodes?: number
  /** True when the connected cloud server reports TOTP 2FA protection enabled */
  cloudTotpEnabled?: boolean
  /** True when an unpaired cloud Vault requires a 6-digit TOTP code to pull its ciphertexts */
  cloudTotpRequired?: boolean
}

/**
 * Parsed `{{vault:key}}` / `{{vault:key.username}}` / `{{vault:key.value}}` placeholder reference.
 */
export interface VaultTemplateMatch {
  /** Full matched token (e.g. `{{vault:github_pat}}`) */
  rawToken: string
  /** Referenced Vault secret key */
  key: string
  /** Requested field (`value` by default, or `username`) */
  field: 'value' | 'username'
}

const VAULT_TEMPLATE_RE = /\{\{vault:([a-zA-Z0-9_.-]{1,74})\}\}/g

/**
 * Extract all `{{vault:key}}` / `{{vault:key.username}}` / `{{vault:key.value}}` placeholders
 * from an outbound request header map and optional string body.
 * @param headers Optional XHR request headers
 * @param body Optional XHR string body
 * @returns Deduplicated array of parsed placeholder matches
 */
export function extractVaultTemplateMatches(headers?: Record<string, string>, body?: string): VaultTemplateMatch[] {
  const seen = new Map<string, VaultTemplateMatch>()
  const scan = (text: string) => {
    VAULT_TEMPLATE_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = VAULT_TEMPLATE_RE.exec(text)) !== null) {
      const rawToken = match[0]
      const rawPath = match[1]
      let key = rawPath
      let field: 'value' | 'username' = 'value'
      if (rawPath.endsWith('.username') && rawPath.length > '.username'.length) {
        key = rawPath.slice(0, -'.username'.length)
        field = 'username'
      } else if (rawPath.endsWith('.value') && rawPath.length > '.value'.length) {
        key = rawPath.slice(0, -'.value'.length)
        field = 'value'
      }
      if (!isValidVaultSecretKey(key)) {
        continue
      }
      if (!seen.has(rawToken)) {
        seen.set(rawToken, { rawToken, key, field })
      }
    }
  }

  if (headers && typeof headers === 'object') {
    for (const val of Object.values(headers)) {
      if (typeof val === 'string' && val.includes('{{vault:')) {
        scan(val)
      }
    }
  }
  if (typeof body === 'string' && body.includes('{{vault:')) {
    scan(body)
  }
  return Array.from(seen.values())
}

/**
 * Replace `{{vault:...}}` placeholders in a string using a resolved token -> replacement map.
 * @param text Input header value or body string
 * @param replacements Map from `rawToken` (e.g. `{{vault:api_key}}`) to resolved secret field
 * @returns Expanded string
 */
export function applyVaultTemplateReplacements(text: string, replacements: ReadonlyMap<string, string>): string {
  if (!text || !text.includes('{{vault:') || replacements.size === 0) {
    return text
  }
  let out = text
  for (const [token, val] of replacements.entries()) {
    if (out.includes(token)) {
      out = out.split(token).join(val)
    }
  }
  return out
}
