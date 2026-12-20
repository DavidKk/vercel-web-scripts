'use client'

import { type CSSProperties, useState } from 'react'
import { LuX } from 'react-icons/lu'

import { Tooltip } from '@/components/Tooltip'

export interface SecretInputProps {
  id?: string
  /** Whether a secret is already persisted on the server (renders masked read-only dots until cleared). */
  configured?: boolean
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
 * Custom masked secret/API-key input WITHOUT `type="password"`, preventing browsers and
 * password managers (1Password / Bitwarden / LastPass) from showing save-password prompts.
 * Strictly write-only: saved values show fixed mask dots and cannot be revealed in plaintext.
 * Modeled after YGGIT `ConfiguredSecretInput`.
 */
export function SecretInput({
  id = 'custom-secret-input',
  configured = false,
  value,
  onChange,
  onClear,
  placeholder = 'sk-...',
  clearLabel = 'Clear',
  disabled = false,
  ariaLabel = 'API Key',
  className = '',
}: SecretInputProps) {
  const [editing, setEditing] = useState(false)
  const sealed = configured && !editing && !value
  const hasValue = sealed || Boolean(value)

  const maskStyle: CSSProperties = {
    WebkitTextSecurity: sealed || value ? 'disc' : 'none',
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
        placeholder={configured && editing ? '••••••••' : placeholder}
        aria-label={ariaLabel}
        style={maskStyle}
        onFocus={() => {
          if (!disabled) setEditing(true)
        }}
        onBlur={() => {
          if (!value.trim()) setEditing(false)
        }}
        onChange={(e) => {
          if (!editing) setEditing(true)
          onChange(e.target.value)
        }}
        className={`box-border h-9 w-full rounded-md border border-[var(--mm-border)] bg-[var(--mm-input-bg)] px-3 font-mono text-xs text-[var(--mm-ink)] placeholder-[var(--mm-ink-subtle)] outline-none transition-colors hover:border-[var(--mm-border-hover)] focus:border-[var(--mm-accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
          hasValue && !disabled ? 'pr-9' : ''
        }`}
      />

      {hasValue && !disabled ? (
        <div className="absolute right-1.5 top-1/2 -translate-y-1/2">
          <Tooltip content={clearLabel} placement="top">
            <button
              type="button"
              aria-label={clearLabel}
              onClick={() => {
                onChange('')
                onClear?.()
                setEditing(true)
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--mm-ink-muted)] transition-colors hover:bg-[var(--mm-hover)] hover:text-[var(--mm-ink-strong)]"
            >
              <LuX className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      ) : null}
    </div>
  )
}
