'use client'

import Image from 'next/image'
import Link from 'next/link'
import type { ReactElement } from 'react'
import type { IconType } from 'react-icons'
import { FiArrowRight, FiCheckCircle, FiCloud, FiCode, FiCpu, FiDownload, FiExternalLink, FiGithub, FiLayers } from 'react-icons/fi'

import {
  getRepositoryBrowseUrl,
  getVercelDeployUrl,
  HOME_DEPLOY_SECTION_ID,
  HOME_EXTENSION_SECTION_ID,
  HOME_FEATURES_SECTION_ID,
  HOME_PIPELINE_SECTION_ID,
} from '@/app/components/home/deploy'
import { HeroKiki3DStage } from '@/app/components/home/HeroKiki3DStage'
import { getHomeCopy } from '@/app/components/home/homeCopy'
import { HomeDeploySection } from '@/app/components/home/HomeDeploySection'
import { HomeExtensionSection } from '@/app/components/home/HomeExtensionSection'
import { HomeFooter } from '@/app/components/home/HomeFooter'
import { homeUi, pillarAccentStyles } from '@/app/components/home/palette'
import { useLocaleCode } from '@/components/i18n/LocaleProvider'
import { LocaleSwitcher } from '@/components/i18n/LocaleSwitcher'
import { ThemeSwitcher } from '@/components/theme/ThemeSwitcher'

const PILLAR_CONFIG: ReadonlyArray<{ icon: IconType; accent: keyof typeof pillarAccentStyles }> = [
  { icon: FiCpu, accent: 'cyan' },
  { icon: FiCode, accent: 'blue' },
  { icon: FiCloud, accent: 'indigo' },
]

/**
 * Redesigned Magky homepage featuring the new Magky-v2 brand identity, light/dark adaptive
 * glassmorphism, 10-locale copy, and the interactive mouse-tracking WebGL2 3D Kiki Hero stage.
 * @returns Full landing page layout
 */
export default function HomeLanding(): ReactElement {
  const locale = useLocaleCode()
  const copy = getHomeCopy(locale)
  const githubUrl = getRepositoryBrowseUrl()
  const deployUrl = getVercelDeployUrl()

  return (
    <div className={`home-landing relative min-h-screen overflow-x-hidden font-sans ${homeUi.canvas}`}>
      {/* Atmospheric subtle grid & soft brand glows */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(59,130,246,0.045)_1px,transparent_1px),linear-gradient(90deg,rgba(59,130,246,0.045)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:linear-gradient(to_bottom,black_0%,black_68%,transparent_100%)] dark:bg-[linear-gradient(rgba(148,163,184,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.04)_1px,transparent_1px)]"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-44 left-[8%] h-[30rem] w-[30rem] rounded-full bg-sky-400/15 blur-[120px] dark:bg-blue-500/12" />
        <div className="absolute top-[10%] right-[4%] h-[26rem] w-[26rem] rounded-full bg-indigo-400/15 blur-[120px] dark:bg-indigo-500/12" />
      </div>

      {/* Sticky Glass Header */}
      <header className={`sticky top-0 z-40 border-b backdrop-blur-xl backdrop-saturate-150 ${homeUi.header}`}>
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 rounded-xl transition hover:opacity-90" aria-label="Magky home">
            <Image src="/logo.svg" alt="Magky logo" width={34} height={34} className="rounded-[9px] shadow-sm" priority />
            <span className={`text-base font-bold tracking-tight ${homeUi.heading}`}>Magky</span>
          </Link>

          <nav className="hidden items-center gap-1.5 md:flex">
            <a
              href={`#${HOME_FEATURES_SECTION_ID}`}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium ${homeUi.body} transition hover:bg-slate-200/60 hover:text-slate-900 dark:hover:bg-slate-800/80 dark:hover:text-white`}
            >
              {copy.nav.features}
            </a>
            <a
              href={`#${HOME_EXTENSION_SECTION_ID}`}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium ${homeUi.body} transition hover:bg-slate-200/60 hover:text-slate-900 dark:hover:bg-slate-800/80 dark:hover:text-white`}
            >
              {copy.nav.extension}
            </a>
            <a
              href={`#${HOME_PIPELINE_SECTION_ID}`}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium ${homeUi.body} transition hover:bg-slate-200/60 hover:text-slate-900 dark:hover:bg-slate-800/80 dark:hover:text-white`}
            >
              {copy.nav.pipeline}
            </a>
            <a
              href={`#${HOME_DEPLOY_SECTION_ID}`}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium ${homeUi.body} transition hover:bg-slate-200/60 hover:text-slate-900 dark:hover:bg-slate-800/80 dark:hover:text-white`}
            >
              {copy.nav.deploy}
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <LocaleSwitcher compact />
            <ThemeSwitcher compact />
            <a
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub"
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${homeUi.body} transition hover:bg-slate-200/60 hover:text-slate-900 dark:hover:bg-slate-800/80 dark:hover:text-white`}
            >
              <FiGithub className="h-4 w-4" />
              <span className="hidden sm:inline">GitHub</span>
            </a>
            <Link href="/login?redirectUrl=%2Feditor" className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold sm:px-4 sm:text-sm ${homeUi.btnPrimary}`}>
              <span>{copy.nav.openWorkspace}</span>
              <FiArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero Section: Left Value Prop + Right Interactive 3D WebGL Kiki Stage */}
        <section className="mx-auto max-w-7xl px-4 pb-12 pt-12 sm:px-6 sm:pb-16 sm:pt-16 lg:pt-20">
          <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-14">
            <div className="lg:col-span-7">
              <span className={homeUi.eyebrow}>{copy.hero.eyebrow}</span>
              <h1 className={`mt-6 text-4xl font-extrabold leading-[1.2] tracking-[-0.025em] sm:text-5xl sm:leading-[1.18] lg:text-[3.4rem] ${homeUi.heading}`}>
                {copy.hero.titleLead}
                <span className={`mt-2 block sm:mt-2.5 ${homeUi.titleGradient}`}>{copy.hero.titleAccent}</span>
              </h1>
              <p className={`mt-6 max-w-xl text-[15.5px] leading-[1.8] sm:text-[17px] sm:leading-[1.82] ${homeUi.body}`}>{copy.hero.subtitle}</p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  href="/login?redirectUrl=%2Feditor"
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap px-6 py-3 text-sm font-semibold ${homeUi.btnPrimary}`}
                >
                  <span>{copy.hero.primaryCta}</span>
                  <FiArrowRight className="h-4 w-4 shrink-0" />
                </Link>
                <a
                  href={`#${HOME_EXTENSION_SECTION_ID}`}
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap px-5 py-3 text-sm font-semibold ${homeUi.btnSecondary}`}
                >
                  <FiDownload className="h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
                  <span>{copy.hero.extensionCta}</span>
                </a>
                <a
                  href={`#${HOME_DEPLOY_SECTION_ID}`}
                  className={`inline-flex min-h-[46px] items-center justify-center gap-2 whitespace-nowrap px-4 py-3 text-sm font-semibold ${homeUi.btnSecondary}`}
                >
                  <span>{copy.hero.secondaryCta}</span>
                </a>
                <a
                  href={deployUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex min-h-[46px] items-center justify-center gap-1.5 whitespace-nowrap px-2.5 py-3 text-sm font-medium ${homeUi.link}`}
                >
                  <span>{copy.hero.vercelCta}</span>
                  <FiExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-2.5">
                {copy.hero.highlights.map((item) => (
                  <div
                    key={item}
                    className="inline-flex min-h-[36px] items-center gap-2 whitespace-nowrap rounded-full border border-slate-200/85 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm backdrop-blur sm:text-[13px] dark:border-slate-800/90 dark:bg-[#111a30]/80 dark:text-slate-200"
                  >
                    <FiCheckCircle className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-sky-400" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5">
              <HeroKiki3DStage
                locale={locale}
                idleLabel={copy.hero.kikiIdleLabel}
                workingLabel={copy.hero.kikiWorkingLabel}
                hintText={copy.hero.kikiHint}
                chipAsk={copy.hero.chipAsk}
                chipRuntime={copy.hero.chipRuntime}
                chipMcp={copy.hero.chipMcp}
                nanoChat={copy.hero.nanoChat}
              />
            </div>
          </div>
        </section>

        {/* Three Core Pillars Bento Grid */}
        <section id={HOME_FEATURES_SECTION_ID} className="mx-auto max-w-7xl scroll-mt-20 px-4 py-12 sm:px-6 sm:py-16">
          <div className="max-w-3xl">
            <span className={homeUi.eyebrow}>{copy.pillarsSection.eyebrow}</span>
            <h2 className={`mt-4 text-pretty text-2xl leading-[1.3] tracking-[-0.02em] sm:text-3xl ${homeUi.heading}`}>{copy.pillarsSection.title}</h2>
            <p className={`mt-3 text-pretty text-[15px] leading-[1.75] ${homeUi.body}`}>{copy.pillarsSection.subtitle}</p>
          </div>

          <div className="mt-9 grid gap-6 lg:grid-cols-3 lg:gap-x-6 lg:gap-y-0">
            {copy.pillarsSection.cards.map((card, index) => {
              const { icon: Icon, accent } = PILLAR_CONFIG[index]
              const styles = pillarAccentStyles[accent]
              return (
                <article
                  key={card.title}
                  className={`flex flex-col p-7 transition-[border-color,box-shadow,transform] duration-200 sm:p-8 lg:row-span-4 lg:grid lg:grid-rows-subgrid ${homeUi.sectionPanel} ${styles.hover}`}
                >
                  <div className="flex items-center justify-between gap-3 pb-5">
                    <div className={`inline-flex shrink-0 rounded-2xl p-3 ring-1 ring-inset ${styles.icon}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="shrink-0 whitespace-nowrap rounded-full border border-slate-200/80 bg-slate-100/80 px-3 py-1 text-xs font-semibold text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300">
                      {card.badge}
                    </span>
                  </div>
                  <h3 className={`pb-3 text-pretty text-lg leading-[1.35] sm:text-xl ${homeUi.heading}`}>{card.title}</h3>
                  <p className={`pb-6 text-[14.5px] leading-[1.75] ${homeUi.body}`}>{card.summary}</p>
                  <ul className="space-y-3 border-t border-slate-200/70 pt-5 dark:border-slate-800/80">
                    {card.bullets.map((bullet) => (
                      <li key={bullet} className="flex items-start gap-2.5 text-[13.5px] leading-[1.65] text-slate-700 dark:text-slate-200">
                        <span className={`mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full ${styles.dot}`} />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              )
            })}
          </div>
        </section>

        {/* Chrome MV3 Extension 4-Step Installation Guide */}
        <HomeExtensionSection copy={copy.extension} />

        {/* Runtime Pipeline Architecture Strip */}
        <section id={HOME_PIPELINE_SECTION_ID} className="mx-auto max-w-7xl scroll-mt-20 px-4 py-8 sm:px-6 sm:py-12">
          <div className={`p-7 sm:p-10 ${homeUi.sectionPanel}`}>
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-sky-400">
                <FiLayers className="h-4 w-4 shrink-0" />
                <span>{copy.pipeline.eyebrow}</span>
              </div>
              <h2 className={`mt-2.5 text-pretty text-xl leading-[1.3] tracking-[-0.02em] sm:text-2xl ${homeUi.heading}`}>{copy.pipeline.title}</h2>
              <p className={`mt-2.5 text-pretty text-sm leading-[1.75] sm:text-[15px] ${homeUi.body}`}>{copy.pipeline.subtitle}</p>
            </div>

            <div className="mt-7 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5 lg:gap-x-3.5 lg:gap-y-0">
              {copy.pipeline.steps.map((step, index) => (
                <div key={step.label} className={`flex flex-col p-4 sm:p-5 lg:row-span-3 lg:grid lg:grid-rows-subgrid ${homeUi.cardInner}`}>
                  <div className="flex items-center justify-between gap-2 pb-2">
                    <span className="font-mono text-[11px] font-bold tracking-wider text-blue-600/85 dark:text-sky-400/85">0{index + 1}</span>
                    {index < copy.pipeline.steps.length - 1 ? <FiArrowRight className="hidden h-3.5 w-3.5 shrink-0 text-blue-500/45 lg:block" /> : null}
                  </div>
                  <div className={`pb-1.5 text-pretty text-sm font-semibold leading-[1.4] ${homeUi.heading}`}>{step.label}</div>
                  <div className={`text-xs leading-[1.65] ${homeUi.muted}`}>{step.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Self-Host & Deploy Section */}
        <div className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6 sm:pb-24 sm:pt-12">
          <HomeDeploySection copy={copy.deploy} />
        </div>
      </main>

      <HomeFooter copy={copy.footer} />
    </div>
  )
}
