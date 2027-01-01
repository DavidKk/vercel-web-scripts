'use client'

import { type ReactElement, useEffect, useState } from 'react'
import { FiCheck, FiCopy, FiDownload, FiFolderPlus, FiLink2, FiPackage, FiSliders } from 'react-icons/fi'

import { HOME_EXTENSION_SECTION_ID } from '@/app/components/home/deploy'
import type { HomeCopyDeck } from '@/app/components/home/homeCopy'
import { homeUi } from '@/app/components/home/palette'
import { CHROME_EXTENSION_ZIP_FILENAME, CHROME_EXTENSION_ZIP_PATH } from '@/shared/chrome-extension-download'

/** Props for the Chrome extension installation guide section. */
export interface HomeExtensionSectionProps {
  /** Localized copy deck for the extension installation guide. */
  copy: HomeCopyDeck['extension']
  /** Optional wrapper CSS class name. */
  className?: string
}

const CHROME_EXTENSIONS_URL = 'chrome://extensions'
const STEP_ICONS = [FiDownload, FiSliders, FiFolderPlus, FiLink2] as const

/**
 * Render the 4-step Chrome MV3 extension download, installation, and workspace pairing guide.
 * Automatically resolves the latest extension version and download URL from `/api/extension/version`,
 * falling back to the built-in `/downloads/magickmonkey-chrome-extension.zip` bundle.
 * @param props Localized extension installation copy and optional className
 * @returns Extension installation guide section
 */
export function HomeExtensionSection(props: HomeExtensionSectionProps): ReactElement {
  const { copy, className = '' } = props
  const [downloadUrl, setDownloadUrl] = useState<string>(CHROME_EXTENSION_ZIP_PATH)
  const [version, setVersion] = useState<string | null>(null)
  const [copiedUrl, setCopiedUrl] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetch('/api/extension/version')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { version?: unknown; downloadUrl?: unknown } | null) => {
        if (cancelled || !data) return
        if (typeof data.version === 'string' && data.version.trim()) {
          setVersion(data.version.trim())
        }
        if (typeof data.downloadUrl === 'string' && data.downloadUrl.trim()) {
          setDownloadUrl(data.downloadUrl.trim())
        }
      })
      .catch(() => {
        // Keep static fallback ZIP path when offline
      })
    return () => {
      cancelled = true
    }
  }, [])

  function handleCopyExtensionsUrl(): void {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return
    void navigator.clipboard.writeText(CHROME_EXTENSIONS_URL).then(() => {
      setCopiedUrl(true)
      window.setTimeout(() => setCopiedUrl(false), 1800)
    })
  }

  return (
    <section id={HOME_EXTENSION_SECTION_ID} className={`mx-auto max-w-7xl scroll-mt-20 px-4 py-8 sm:px-6 sm:py-12 ${className}`}>
      <div className={`p-7 sm:p-10 ${homeUi.sectionPanel}`}>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <span className={homeUi.eyebrow}>{copy.eyebrow}</span>
            <h2 className={`mt-4 text-pretty text-2xl leading-[1.3] tracking-[-0.02em] sm:text-3xl ${homeUi.heading}`}>{copy.title}</h2>
            <p className={`mt-3 text-pretty text-[15px] leading-[1.75] ${homeUi.body}`}>{copy.subtitle}</p>
          </div>

          <div className="flex shrink-0 flex-col items-start gap-2.5 sm:flex-row sm:items-center lg:flex-col lg:items-end">
            <a
              href={downloadUrl}
              download={CHROME_EXTENSION_ZIP_FILENAME}
              className={`inline-flex min-h-[46px] items-center gap-2 whitespace-nowrap px-5 py-3 text-sm font-semibold ${homeUi.btnPrimary}`}
            >
              <FiDownload className="h-4 w-4 shrink-0" />
              <span>{copy.downloadCta}</span>
              {version ? <span className="rounded-md bg-white/20 px-1.5 py-0.5 font-mono text-xs font-medium">v{version}</span> : null}
            </a>

            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200/80 bg-slate-100/80 px-3 py-1 text-xs font-medium text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300">
              <FiPackage className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-sky-400" />
              <span>{copy.storeComingSoon}</span>
            </span>
          </div>
        </div>

        {/* 4-Step Installation Grid with subgrid baseline alignment across languages */}
        <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-x-5 lg:gap-y-0">
          {copy.steps.map((step, index) => {
            const Icon = STEP_ICONS[index]
            return (
              <li key={step.title} className={`flex flex-col p-5 sm:p-6 lg:row-span-4 lg:grid lg:grid-rows-subgrid ${homeUi.cardInner}`}>
                <div className="flex items-center justify-between gap-2 pb-4">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-blue-500/10 font-mono text-xs font-bold text-blue-600 ring-1 ring-inset ring-blue-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25">
                    {index + 1}
                  </span>
                  <Icon className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                </div>

                <h3 className={`pb-2.5 text-pretty text-[15px] font-semibold leading-[1.4] ${homeUi.heading}`}>{step.title}</h3>
                <p className={`flex-1 text-[13.5px] leading-[1.72] ${homeUi.body}`}>{step.body}</p>

                {index === 1 ? (
                  <div className="pt-4">
                    <div className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 dark:border-slate-700/80 dark:bg-slate-900/90">
                      <code className="font-mono text-[11px] text-blue-600 dark:text-sky-300">{CHROME_EXTENSIONS_URL}</code>
                      <button
                        type="button"
                        onClick={handleCopyExtensionsUrl}
                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        {copiedUrl ? <FiCheck className="h-3.5 w-3.5 text-emerald-500" /> : <FiCopy className="h-3.5 w-3.5" />}
                        <span>{copiedUrl ? copy.copiedUrlLabel : copy.copyUrlLabel}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div aria-hidden />
                )}
              </li>
            )
          })}
        </ol>

        {/* Bottom Tip for Chrome MV3 OTA sync */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-500/15 bg-blue-500/[0.05] px-4 py-3 text-xs leading-[1.65] text-slate-700 dark:border-sky-400/20 dark:bg-sky-400/[0.06] dark:text-slate-300 sm:px-5 sm:text-[13px]">
          <span>{copy.tip}</span>
          <span className="font-mono text-xs font-semibold text-blue-600 dark:text-sky-300">Chrome · Edge · Arc · Brave (MV3)</span>
        </div>
      </div>
    </section>
  )
}
