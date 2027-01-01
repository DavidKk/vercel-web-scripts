'use client'

import { type ReactElement, useState } from 'react'
import { FiArrowRight, FiCheck, FiCloud, FiCopy, FiExternalLink, FiGithub, FiHardDrive, FiLock, FiServer, FiUsers } from 'react-icons/fi'

import { getEnvExampleUrl, getReadmeDeployUrl, getRepositoryBrowseUrl, getVercelDeployUrl, HOME_DEPLOY_SECTION_ID } from '@/app/components/home/deploy'
import type { HomeCopyDeck } from '@/app/components/home/homeCopy'
import { homeUi } from '@/app/components/home/palette'

/** Props for the homepage self-hosting and deployment section. */
export interface HomeDeploySectionProps {
  /** Localized copy deck for the deploy section. */
  copy: HomeCopyDeck['deploy']
  /** Optional wrapper CSS class name. */
  className?: string
}

const DOCKER_QUICKSTART_CMD = `git clone https://github.com/magky-ai/magky.git
cd magky && cp .env.example .env
docker compose up -d --build`

const CLOUD_ENV_VARS = ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'SETTINGS_ENCRYPTION_KEY', 'JWT_SECRET', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'] as const

const NOTE_ICONS = [FiServer, FiLock, FiUsers] as const

/**
 * Render the dual-mode Self-Host section covering zero-cloud local Docker + SQLite
 * and 1-click Vercel + Turso + GitHub workspace deployment.
 * @param props Localized deployment copy and optional className
 * @returns Self-hosting section card
 */
export function HomeDeploySection(props: HomeDeploySectionProps): ReactElement {
  const { copy, className = '' } = props
  const [mode, setMode] = useState<'docker' | 'vercel'>('docker')
  const [copied, setCopied] = useState(false)

  const githubUrl = getRepositoryBrowseUrl()
  const deployUrl = getVercelDeployUrl()

  function handleCopyDockerCommand(): void {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return
    void navigator.clipboard.writeText(DOCKER_QUICKSTART_CMD).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    })
  }

  return (
    <section id={HOME_DEPLOY_SECTION_ID} className={`relative scroll-mt-24 p-7 sm:p-10 ${homeUi.sectionPanel} ${className}`}>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          <span className={homeUi.eyebrow}>{copy.eyebrow}</span>
          <h2 className={`mt-4 text-pretty text-2xl leading-[1.3] tracking-[-0.02em] sm:text-3xl ${homeUi.heading}`}>{copy.title}</h2>
          <p className={`mt-3 text-pretty text-[15px] leading-[1.75] ${homeUi.body}`}>{copy.subtitle}</p>
        </div>

        {/* Deployment Mode Switcher */}
        <div
          role="tablist"
          aria-label="Deployment mode"
          className="inline-flex w-fit max-w-full shrink-0 flex-wrap items-center gap-1 rounded-2xl border border-slate-200/90 bg-slate-100/90 p-1.5 sm:flex-nowrap dark:border-slate-800 dark:bg-slate-900/90"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'docker'}
            onClick={() => setMode('docker')}
            className={`inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              mode === 'docker'
                ? 'bg-white text-blue-600 shadow-sm dark:bg-slate-800 dark:text-sky-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <FiHardDrive className="h-4 w-4 shrink-0" />
            <span>{copy.tabDocker}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'vercel'}
            onClick={() => setMode('vercel')}
            className={`inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              mode === 'vercel'
                ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-800 dark:text-indigo-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <FiCloud className="h-4 w-4 shrink-0" />
            <span>{copy.tabVercel}</span>
          </button>
        </div>
      </div>

      {/* Active Mode Panel */}
      {mode === 'docker' ? (
        <div className={`mt-7 p-6 ${homeUi.cardInner}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2.5">
                <h3 className={`text-base leading-[1.4] sm:text-lg ${homeUi.heading}`}>{copy.dockerTitle}</h3>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">{copy.dockerBadge}</span>
              </div>
              <p className={`mt-2 text-sm leading-[1.72] ${homeUi.body}`}>{copy.dockerDesc}</p>
            </div>
            <button type="button" onClick={handleCopyDockerCommand} className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold ${homeUi.btnSecondary}`}>
              {copied ? <FiCheck className="h-3.5 w-3.5 text-emerald-500" /> : <FiCopy className="h-3.5 w-3.5" />}
              <span>{copied ? copy.copiedLabel : copy.copyLabel}</span>
            </button>
          </div>
          <pre className="mt-4 overflow-x-auto rounded-xl border border-slate-800 bg-[#0b1120] p-4 font-mono text-xs leading-[1.75] text-sky-200 sm:text-[13px]">
            <code>{DOCKER_QUICKSTART_CMD}</code>
          </pre>
        </div>
      ) : (
        <div className={`mt-7 p-6 ${homeUi.cardInner}`}>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="max-w-2xl">
              <h3 className={`text-base leading-[1.4] sm:text-lg ${homeUi.heading}`}>{copy.vercelTitle}</h3>
              <p className={`mt-2 text-sm leading-[1.72] ${homeUi.body}`}>{copy.vercelDesc}</p>
            </div>
            <a
              href={deployUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex shrink-0 items-center gap-2 px-5 py-2.5 text-sm font-semibold ${homeUi.btnPrimary}`}
            >
              <span>{copy.vercelButton}</span>
              <FiExternalLink className="h-4 w-4" />
            </a>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {CLOUD_ENV_VARS.map((envName) => (
              <code
                key={envName}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-sky-300"
              >
                {envName}
              </code>
            ))}
          </div>
        </div>
      )}

      {/* Three Ownership Guarantees with subgrid baseline alignment across languages */}
      <div className="mt-6 grid gap-5 lg:grid-cols-3 lg:gap-x-5 lg:gap-y-0">
        {copy.notes.map((note, idx) => {
          const Icon = NOTE_ICONS[idx]
          return (
            <div key={note.title} className={`flex flex-col p-5 sm:p-6 lg:row-span-3 lg:grid lg:grid-rows-subgrid ${homeUi.cardInner}`}>
              <div className="pb-3.5">
                <div className="inline-flex rounded-xl bg-blue-500/10 p-2.5 text-blue-600 ring-1 ring-inset ring-blue-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <h3 className={`pb-2 text-pretty text-[15px] font-semibold leading-[1.4] ${homeUi.heading}`}>{note.title}</h3>
              <p className={`text-[13.5px] leading-[1.7] ${homeUi.muted}`}>{note.body}</p>
            </div>
          )
        })}
      </div>

      {/* Reference Links */}
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-200/70 pt-5 text-sm dark:border-slate-800/80">
        <a href={getEnvExampleUrl()} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1.5 ${homeUi.link}`}>
          <span>{copy.links.envExample}</span>
          <FiExternalLink className="h-3.5 w-3.5" />
        </a>
        <a href={getReadmeDeployUrl()} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1.5 ${homeUi.link}`}>
          <span>{copy.links.deployGuide}</span>
          <FiArrowRight className="h-3.5 w-3.5" />
        </a>
        <a
          href={githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-1.5 ${homeUi.body} transition hover:text-blue-600 dark:hover:text-sky-300`}
        >
          <FiGithub className="h-4 w-4" />
          <span>{copy.links.sourceCode}</span>
        </a>
      </div>
    </section>
  )
}
