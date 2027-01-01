'use client'

import Image from 'next/image'
import type { ReactElement } from 'react'
import { FiArrowRight, FiGithub } from 'react-icons/fi'

import { getReadmeDeployUrl, getRepositoryBrowseUrl } from '@/app/components/home/deploy'
import type { HomeCopyDeck } from '@/app/components/home/homeCopy'
import { homeUi } from '@/app/components/home/palette'

/** Props for the homepage footer component. */
export interface HomeFooterProps {
  /** Localized footer copy deck. */
  copy: HomeCopyDeck['footer']
}

/**
 * Render the Magky homepage footer with brand mark and AI/WebMCP documentation links.
 * @param props Localized footer strings
 * @returns Homepage `<footer>` element
 */
export function HomeFooter(props: HomeFooterProps): ReactElement {
  const { copy } = props
  const githubUrl = getRepositoryBrowseUrl()

  return (
    <footer className="border-t border-slate-200/80 bg-white/60 backdrop-blur dark:border-slate-800/80 dark:bg-[#070b16]/80">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <Image src="/logo.svg" alt="Magky logo" width={30} height={30} className="rounded-lg shadow-sm" />
          <div>
            <p className={`text-sm font-bold ${homeUi.heading}`}>Magky</p>
            <p className={`mt-0.5 text-xs sm:text-sm ${homeUi.muted}`}>{copy.tagline}</p>
          </div>
        </div>

        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1.5 ${homeUi.body} transition hover:text-blue-600 dark:hover:text-sky-300`}
          >
            <FiGithub className="h-4 w-4" />
            <span>GitHub</span>
          </a>
          <a href={getReadmeDeployUrl()} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-1.5 ${homeUi.link}`}>
            <span>{copy.deployGuide}</span>
            <FiArrowRight className="h-3.5 w-3.5" />
          </a>
          <a href="/docs/scripts-ai-skill.md" className={`inline-flex items-center gap-1.5 ${homeUi.link}`}>
            <span>{copy.aiSkillDoc}</span>
            <FiArrowRight className="h-3.5 w-3.5" />
          </a>
          <a href="/docs/gme-webmcp-skill.md" className={`inline-flex items-center gap-1.5 ${homeUi.link}`}>
            <span>{copy.webmcpSkillDoc}</span>
            <FiArrowRight className="h-3.5 w-3.5" />
          </a>
          <a href="/docs/scripts-function-tools.json" className={`inline-flex items-center gap-1.5 ${homeUi.body} transition hover:text-blue-600 dark:hover:text-sky-300`}>
            <span>{copy.toolsJson}</span>
          </a>
        </nav>
      </div>
    </footer>
  )
}
