'use client'

import { type CSSProperties, useState } from 'react'
import { LuEye, LuEyeOff } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'

export interface SecretInputProps {
  id?: string
  /** Whether a secret is already persisted on the server (renders masked fake dots with NO eye button). */
  configured?: boolean
  /** Write-only guard: never displays pre-filled defaultValue in plaintext; treats non-empty as configured. */
  defaultValue?: string
  value: string
  onChange: (value: string) => void
  onClear?: () => void
  placeholder?: string
  clearLabel?: string
  disabled?: boolean
  ariaLabel?: string
  className?: string
}

/**
 * Custom write-only secret/API-key input WITHOUT `type="password"` (modeled after YGGIT):
 * - Sealed state (already saved): shows fixed fake mask dots (`••••••••`) with NO eye button and NO clear button.
 * - Editing state (user types a new value): returns to input mode with an eye toggle (color-only hover)
 *   to show/hide ONLY the newly entered value during this edit session.
 */
export function SecretInput({
  id = 'custom-secret-input',
  configured = false,
  defaultValue,
  value,
  onChange,
  placeholder = 'sk-...',
  disabled = false,
  ariaLabel = 'API Key',
  className = '',
}: SecretInputProps) {
  const [editing, setEditing] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const effectiveConfigured = configured || Boolean(defaultValue?.trim())
  const sealed = effectiveConfigured && !editing && !value
  const showEye = Boolean(value) && !disabled

  const maskStyle: CSSProperties = {
    WebkitTextSecurity: sealed || (Boolean(value) && !revealed) ? 'disc' : 'none',
  } as CSSProperties

  return (
    <div className={`relative w-full ${className}`}>
      <input
        id={id}
        type="text"
        name="custom_api_secret_token"
        autoComplete="off"
        spellCheck={false}
        data-webmcp-sensitive=""
        data-1p-ignore="true"
        data-lpignore="true"
        data-bwignore="true"
        data-form-type="other"
        disabled={disabled}
        value={sealed ? '••••••••' : value}
        placeholder={effectiveConfigured && editing ? '••••••••' : placeholder}
        aria-label={ariaLabel}
        style={maskStyle}
        onFocus={() => {
          if (!disabled && !editing) setEditing(true)
        }}
        onBlur={() => {
          if (!value.trim()) {
            setEditing(false)
            setRevealed(false)
          }
        }}
        onChange={(e) => {
          if (!editing) setEditing(true)
          const next = e.target.value
          if (!next) setRevealed(false)
          onChange(next)
        }}
        className={`box-border h-9 w-full rounded-md border border-[var(--mm-border)] bg-[var(--mm-input-bg)] px-3 font-mono text-xs text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] outline-none transition-colors hover:border-[var(--mm-border-hover)] focus:border-[var(--mm-accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
          showEye ? 'pr-9' : ''
        }`}
      />

      {showEye ? (
        <div className="absolute right-1.5 top-1/2 -translate-y-1/2">
          <Tooltip content={revealed ? 'Hide' : 'Show'} placement="top">
            <button
              type="button"
              aria-label={revealed ? 'Hide secret' : 'Show secret'}
              onClick={() => setRevealed((prev) => !prev)}
              className="inline-flex h-6 w-6 items-center justify-center rounded bg-transparent text-[var(--mm-ink-muted)] transition-colors hover:text-[var(--mm-ink-strong)]"
            >
              {revealed ? <LuEyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <LuEye className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
          </Tooltip>
        </div>
      ) : null}
    </div>
  )
}
