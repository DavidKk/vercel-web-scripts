'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { DiAsterisk } from 'react-icons/di'
import { FiLock, FiPlay, FiPlayCircle, FiUnlock } from 'react-icons/fi'
import { LuSettings } from 'react-icons/lu'
import { MdOutlineCloudUpload } from 'react-icons/md'

import { WorkspaceAgentToggle } from '@/components/agent/workspace-agent'
import { UserMenu, type UserMenuUser } from '@/components/auth/UserMenu'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useT } from '@/components/i18n/LocaleProvider'
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher'
import { Spinner } from '@/components/Spinner'
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher'
import { Tooltip } from '@/components/Tooltip'
import type { ScriptOtaPolicy } from '@/shared/script-ota-policy'

const iconBtnBase = 'h-8 w-8 inline-flex items-center justify-center rounded-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors'
const iconBtn = `${iconBtnBase} text-[var(--mm-ink-muted)] hover:text-[var(--mm-ink-strong)] hover:bg-[var(--mm-hover)]`
/** Logo blue gradient — used for Push to Cloud */
const iconBtnActiveBrand =
  'h-8 inline-flex items-center justify-center rounded-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors bg-gradient-to-br from-[#1769fb] to-[#52acff] text-white hover:from-[#0f59e3] hover:to-[#3385fa] hover:text-white'
const iconBtnActiveGreen = `${iconBtnBase} bg-[#22c55e] text-white hover:bg-[#16a34a] hover:text-white`
const iconBtnActiveBlue = `${iconBtnBase} bg-[var(--mm-accent)] text-white hover:bg-[var(--mm-accent-hover)] hover:text-white`

export type EditorArtifactType = 'script' | 'skill' | 'config' | null

interface EditorHeaderProps {
  scriptKey: string
  displayUsername: string
  currentUser: UserMenuUser
  onSave: () => void
  onPublishStable?: () => void
  canPublishStable?: boolean
  activeScriptFilename?: string | null
  activeArtifactType?: EditorArtifactType
  activeScriptOta?: ScriptOtaPolicy | null
  onLockVersion?: () => void
  onUnlockVersion?: () => void
  isSaving: boolean
  isEditorDevMode: boolean
  onToggleEditorDevMode: () => void
  isCompiling: boolean
  onToggleRules?: () => void
  isRulesOpen?: boolean
  onNotify?: (type: 'success' | 'error' | 'warning', message: string) => void
}

/**
 * Editor header: brand left, integration + tool icons, user menu with logout on the right.
 */
export default function EditorHeader({
  displayUsername,
  currentUser,
  onSave,
  onPublishStable,
  canPublishStable = false,
  activeScriptFilename = null,
  activeArtifactType = null,
  activeScriptOta = null,
  onLockVersion,
  onUnlockVersion,
  isSaving,
  isEditorDevMode,
  onToggleEditorDevMode,
  isCompiling,
  onToggleRules,
  isRulesOpen = false,
}: EditorHeaderProps) {
  const t = useT()
  const isSkillMode = activeArtifactType === 'skill'
  const [publishMenuOpen, setPublishMenuOpen] = useState(false)
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false)
  const publishMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!publishMenuOpen) return
    function onDocClick(e: MouseEvent) {
      if (!publishMenuRef.current?.contains(e.target as Node)) {
        setPublishMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [publishMenuOpen])

  const handlePublishAlpha = () => {
    setPublishMenuOpen(false)
    onSave()
  }

  const handlePublishStable = () => {
    if (!onPublishStable || !canPublishStable) {
      return
    }
    setPublishMenuOpen(false)
    setPublishConfirmOpen(true)
  }

  const userForMenu: UserMenuUser = currentUser || { username: displayUsername, role: 'user' }

  return (
    <header className="h-11 bg-[var(--mm-header)] border-b border-[var(--mm-border)] flex items-center gap-2 px-3 sticky top-0 z-50">
      <Link href="/" className="flex items-center gap-2 min-w-0 shrink-0 rounded-sm hover:opacity-90 transition-opacity" aria-label="Magky home">
        <Image src="/logo.png" alt="Magky logo" width={24} height={24} className="rounded-sm shrink-0" priority />
        <span className="text-sm text-[var(--mm-ink-strong)] font-medium truncate hidden sm:inline">Magky</span>
      </Link>

      <div className="flex-1 min-w-2" />

      <div className="flex items-center gap-0.5 shrink-0">
        {onToggleRules && (
          <Tooltip content={isRulesOpen ? t('editor.closeRules') : t('editor.rules')} placement="bottom">
            <button type="button" onClick={onToggleRules} disabled={isSaving} className={isRulesOpen ? iconBtnActiveBlue : iconBtn} aria-label={t('editor.rules')}>
              <DiAsterisk className="w-4 h-4" />
            </button>
          </Tooltip>
        )}

        {!isSkillMode && (
          <Tooltip content={isCompiling ? t('editor.compiling') : isEditorDevMode ? t('editor.disableDevMode') : t('editor.devMode')} placement="bottom">
            <button
              type="button"
              onClick={onToggleEditorDevMode}
              disabled={isCompiling}
              className={isEditorDevMode ? iconBtnActiveGreen : iconBtn}
              aria-label={t('editor.devMode')}
            >
              {isCompiling ? (
                <span className="w-4 h-4 flex items-center justify-center">
                  <Spinner />
                </span>
              ) : isEditorDevMode ? (
                <FiPlay className="w-4 h-4" />
              ) : (
                <FiPlayCircle className="w-4 h-4" />
              )}
            </button>
          </Tooltip>
        )}

        {isSkillMode ? (
          <Tooltip content={t('editor.saveSkillTip')} placement="bottom">
            <button
              type="button"
              onClick={handlePublishAlpha}
              disabled={isSaving}
              className={`${iconBtnActiveBrand} ml-1 gap-1.5 px-2.5 text-xs font-medium`}
              aria-label={t('editor.saveSkillTip')}
            >
              {isSaving ? (
                <span className="w-4 h-4 flex items-center justify-center">
                  <Spinner />
                </span>
              ) : (
                <MdOutlineCloudUpload className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">{t('editor.saveSkill')}</span>
            </button>
          </Tooltip>
        ) : (
          <div className="relative ml-1" ref={publishMenuRef}>
            <Tooltip content={t('editor.publishTip')} placement="bottom">
              <button
                type="button"
                onClick={() => setPublishMenuOpen((open) => !open)}
                disabled={isSaving}
                className={`${iconBtnActiveBrand} w-8`}
                aria-label={t('editor.publishTip')}
                aria-expanded={publishMenuOpen}
                aria-haspopup="menu"
              >
                {isSaving ? (
                  <span className="w-4 h-4 flex items-center justify-center">
                    <Spinner />
                  </span>
                ) : (
                  <MdOutlineCloudUpload className="w-4 h-4" />
                )}
              </button>
            </Tooltip>
            {publishMenuOpen ? (
              <div
                className="absolute right-0 top-full mt-1.5 py-1 bg-[var(--mm-surface)] border border-[var(--mm-border)] rounded-lg shadow-xl min-w-[232px] z-[70]"
                style={{ boxShadow: 'var(--mm-shadow)' }}
                role="menu"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="w-full flex items-start gap-2.5 px-3 py-2 text-left hover:bg-[var(--mm-hover)] disabled:opacity-50"
                  disabled={isSaving}
                  onClick={handlePublishAlpha}
                >
                  <span className="mt-0.5 inline-flex shrink-0 items-center rounded-sm bg-[#f59e0b] px-1 py-0.5 text-[8px] font-bold uppercase leading-none text-white">ALP</span>
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-[var(--mm-ink-strong)]">{t('editor.publishAlpha')}</span>
                    <span className="block text-[11px] text-[var(--mm-ink-muted)]">{t('editor.publishAlphaDesc')}</span>
                  </span>
                </button>
                {onPublishStable ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="w-full flex items-start gap-2.5 px-3 py-2 text-left hover:bg-[var(--mm-hover)] disabled:opacity-50"
                    disabled={isSaving || !canPublishStable}
                    onClick={handlePublishStable}
                    title={canPublishStable ? undefined : t('editor.selectScriptFirst')}
                  >
                    <span className="mt-0.5 inline-flex shrink-0 items-center rounded-sm bg-[#22c55e] px-1 py-0.5 text-[8px] font-bold uppercase leading-none text-white">STB</span>
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-[var(--mm-ink-strong)]">{t('editor.publishStable')}</span>
                      <span className="block text-[11px] text-[var(--mm-ink-muted)]">{canPublishStable ? t('editor.publishStableDesc') : t('editor.selectScriptFirst')}</span>
                    </span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </div>

      <span className="mx-1 h-4 w-px bg-[var(--mm-border)] shrink-0" aria-hidden="true" />
      <div className="flex items-center gap-0.5 shrink-0">
        <Tooltip content={t('editor.settings')} placement="bottom">
          <Link href="/settings/rules" className={iconBtn} aria-label={t('editor.settings')}>
            <LuSettings className="w-4 h-4" />
          </Link>
        </Tooltip>

        <ThemeSwitcher compact />
        <LocaleSwitcher compact />
      </div>
      <span className="mx-1 h-4 w-px bg-[var(--mm-border)] shrink-0" aria-hidden="true" />
      <UserMenu
        user={userForMenu}
        extraItems={
          canPublishStable && (onLockVersion || (onUnlockVersion && activeScriptOta?.lockedVersion)) ? (
            <>
              {onLockVersion ? (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)] disabled:opacity-50"
                  disabled={isSaving || Boolean(activeScriptOta?.lockedVersion)}
                  onClick={() => void onLockVersion()}
                >
                  <FiLock className="h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)]" />
                  <span>{t('editor.lockVersion')}</span>
                </button>
              ) : null}
              {onUnlockVersion && activeScriptOta?.lockedVersion ? (
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)] disabled:opacity-50"
                  disabled={isSaving}
                  onClick={() => void onUnlockVersion()}
                >
                  <FiUnlock className="h-3.5 w-3.5 shrink-0 text-[var(--mm-ink-muted)]" />
                  <span>{t('editor.unlockVersion')}</span>
                </button>
              ) : null}
            </>
          ) : undefined
        }
      />
      <WorkspaceAgentToggle />
      <ConfirmDialog
        open={publishConfirmOpen}
        onClose={(value) => {
          setPublishConfirmOpen(false)
          if (value === 'confirm') {
            onPublishStable?.()
          }
        }}
        title={t('editor.publishStable')}
        message={
          `Publish ${activeScriptFilename?.trim() || 'the active script'} to STABLE?\n\n` +
          'This writes a releases snapshot and promotes the script for production users. ' +
          'Clients on the stable track with auto-upgrade may receive this version on their next OTA update.'
        }
        buttons={[
          { label: t('common.cancel'), value: 'cancel' },
          { label: t('common.confirm'), value: 'confirm', variant: 'primary' },
        ]}
      />
    </header>
  )
}
