/**
 * Isolated World DOM Blind-Filler for `GME_fillSecret`.
 * Resolves DOM `<input>` / `<textarea>` targets inside the Isolated Content Script, requests decryption
 * directly from Background over `chrome.runtime.sendMessage`, sets input values via native prototype
 * value setters (compatible with React/Vue controlled forms), and returns ONLY `{ ok, filled }`
 * so raw passwords never enter the page's Main World JavaScript memory.
 */

import type { ScriptPermissionRequest } from '@shared/script-permission'
import type { GME_FillSecretResult, GME_VaultSecretResult } from '@shared/vault/vault-types'

import type { ShellResponse } from '../shared/messages'

export const VAULT_DOM_TARGET_ATTR = 'data-magky-vault-target'

/**
 * Serialized bridge descriptor passed from Main World `GME_fillSecret` to Isolated Content Script.
 */
export interface SerializedVaultFillDescriptor {
  /** Single selector or `[data-magky-vault-target="..."]` selector */
  singleSelector?: string
  /** Requested field when using `singleSelector` (`'value'` or `'username'`) */
  singleField?: 'value' | 'username'
  /** Multi-field login selectors */
  usernameSelector?: string
  /** Password field selector */
  passwordSelector?: string
  /** Generic secret value field selector */
  valueSelector?: string
}

function locateAndCleanElement(selector: string | undefined): HTMLInputElement | HTMLTextAreaElement | null {
  if (!selector || typeof selector !== 'string' || !selector.trim()) {
    return null
  }
  let el: Element | null = null
  try {
    el = document.querySelector(selector)
  } catch {
    return null
  }
  if (!el) {
    return null
  }
  if (el.hasAttribute(VAULT_DOM_TARGET_ATTR)) {
    el.removeAttribute(VAULT_DOM_TARGET_ATTR)
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return el
  }
  // Support wrapper components containing a nested `<input>` / `<textarea>`
  const nested = el.querySelector('input, textarea')
  if (nested instanceof HTMLInputElement || nested instanceof HTMLTextAreaElement) {
    return nested
  }
  return null
}

function cleanupTransientTargetAttributes(descriptor: SerializedVaultFillDescriptor): void {
  const selectors = [descriptor.singleSelector, descriptor.usernameSelector, descriptor.passwordSelector, descriptor.valueSelector]
  for (const sel of selectors) {
    if (sel && sel.includes(VAULT_DOM_TARGET_ATTR)) {
      try {
        document.querySelector(sel)?.removeAttribute(VAULT_DOM_TARGET_ATTR)
      } catch {
        // Ignore invalid selector
      }
    }
  }
}

function writeNativeInputValue(element: HTMLInputElement | HTMLTextAreaElement, secretValue: string): void {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
  if (descriptor?.set) {
    descriptor.set.call(element, secretValue)
  } else {
    element.value = secretValue
  }
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
}

/**
 * Execute isolated zero-plaintext DOM filling for `GME_fillSecret`.
 * @param descriptor Serialized target selectors from `gm-bridge.ts`
 * @param secretKey Vault secret key identifier
 * @param permission Active userscript permission context
 * @returns Non-sensitive fill summary (`{ ok, filled, error? }`)
 */
export async function executeIsolatedVaultDomFill(
  descriptor: SerializedVaultFillDescriptor,
  secretKey: string,
  permission?: ScriptPermissionRequest
): Promise<GME_FillSecretResult> {
  try {
    // Verify at least one target DOM input exists BEFORE prompting unlock or decrypting
    const singleEl = locateAndCleanElement(descriptor.singleSelector)
    const userEl = locateAndCleanElement(descriptor.usernameSelector)
    const passEl = locateAndCleanElement(descriptor.passwordSelector)
    const valEl = locateAndCleanElement(descriptor.valueSelector)

    if (!singleEl && !userEl && !passEl && !valEl) {
      return {
        ok: false,
        filled: [],
        error: 'Target <input> or <textarea> element not found on page.',
      }
    }

    const response = (await chrome.runtime.sendMessage({
      type: 'VAULT_CONSUME_SECRET',
      details: {
        key: secretKey,
        permission,
      },
    })) as ShellResponse

    if (!response?.ok) {
      return {
        ok: false,
        filled: [],
        error: response?.error || 'Failed to access Vault secret.',
      }
    }

    const secret = (response as { ok: true; data?: GME_VaultSecretResult }).data
    if (!secret || typeof secret.value !== 'string') {
      return {
        ok: false,
        filled: [],
        error: 'Empty or invalid secret payload returned from Vault.',
      }
    }

    const filled: Array<'username' | 'password' | 'value'> = []
    if (singleEl) {
      const targetField = descriptor.singleField === 'username' ? 'username' : 'value'
      const textToFill = targetField === 'username' ? (secret.username ?? '') : secret.value
      if (!textToFill) {
        return {
          ok: false,
          filled: [],
          error: `Vault item "${secretKey}" does not contain a "${targetField}" value.`,
        }
      }
      writeNativeInputValue(singleEl, textToFill)
      filled.push(targetField)
    } else {
      if (userEl && secret.username) {
        writeNativeInputValue(userEl, secret.username)
        filled.push('username')
      }
      if (passEl) {
        writeNativeInputValue(passEl, secret.value)
        filled.push('password')
      }
      if (valEl && valEl !== passEl) {
        writeNativeInputValue(valEl, secret.value)
        filled.push('value')
      }
    }

    return {
      ok: filled.length > 0,
      filled,
      ...(filled.length === 0 ? { error: 'No matching credential fields available to fill.' } : {}),
    }
  } finally {
    cleanupTransientTargetAttributes(descriptor)
  }
}
