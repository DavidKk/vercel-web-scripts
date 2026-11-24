import Link from 'next/link'
import React from 'react'
import { FiCode, FiCpu, FiExternalLink } from 'react-icons/fi'

import { repositoryUrl } from '@/config/package'

interface SettingsLayoutProps {
  children: React.ReactNode
}

/**
 * Common layout shell for settings pages with brand navigation.
 * @param props Component props
 * @returns React layout component
 */
export default function SettingsLayout(props: SettingsLayoutProps): React.ReactElement {
  const { children } = props

  return (
    <div className="min-h-screen bg-[#111318] text-[#e6eaf0]">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-[#2a303a] bg-[#111318]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5 font-semibold text-[#e6eaf0] hover:text-blue-400 transition-colors">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-bold text-sm shadow-sm">M</span>
              <span>MagickMonkey</span>
            </Link>

            <nav className="flex items-center gap-1 sm:gap-2">
              <Link href="/settings/models" className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-blue-400 bg-blue-500/10 border border-blue-500/20">
                <FiCpu className="h-3.5 w-3.5" />
                <span>模型接入</span>
              </Link>
              <Link
                href="/editor"
                className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#9ba1b0] hover:text-[#e6eaf0] hover:bg-[#1c212b] transition-colors"
              >
                <FiCode className="h-3.5 w-3.5" />
                <span>脚本编辑器</span>
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <a href={repositoryUrl} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1.5 text-xs text-[#9ba1b0] hover:text-[#e6eaf0] transition-colors">
              <span>GitHub</span>
              <FiExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  )
}
