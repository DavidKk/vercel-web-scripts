import fs from 'node:fs'
import path from 'node:path'

import { getEnvExampleUrl, getRepositoryBrowseUrl, getVercelDeployUrl } from '@/app/components/home/deploy'
import { stepKikiPhase } from '@/app/components/home/HeroKiki3DStage'
import { getHomeCopy, HOME_COPY_BY_LOCALE } from '@/app/components/home/homeCopy'
import { KIKI_IDLE_SPRITE_DATA_URL, KIKI_WORKING_SPRITE_DATA_URL } from '@/preset/src/ui/agent-pill/kiki-sprites'
import { LOCALES } from '@/shared/i18n'

describe('Magky v2 branding, 3D SVG Kiki sprites, and homepage copy', () => {
  const repoRoot = process.cwd()

  it('should provide compact animated 3D SVG data URLs for in-page Kiki idle and working states', () => {
    expect(KIKI_IDLE_SPRITE_DATA_URL.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(KIKI_WORKING_SPRITE_DATA_URL.startsWith('data:image/svg+xml;base64,')).toBe(true)

    const idleSvg = Buffer.from(KIKI_IDLE_SPRITE_DATA_URL.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8')
    const workingSvg = Buffer.from(KIKI_WORKING_SPRITE_DATA_URL.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8')

    expect(idleSvg).toContain('<svg')
    expect(idleSvg).toContain('prefers-reduced-motion: reduce')
    expect(workingSvg).toContain('<svg')
    expect(workingSvg).toContain('kOrbit')
    expect(Buffer.byteLength(idleSvg, 'utf8')).toBeLessThan(16384)
    expect(Buffer.byteLength(workingSvg, 'utf8')).toBeLessThan(16384)
  })

  it('should resolve localized homepage copy for all 10 supported locales', () => {
    expect(LOCALES).toHaveLength(10)
    const englishHeadline = getHomeCopy('en').hero.titleAccent

    for (const locale of LOCALES) {
      const deck = getHomeCopy(locale)
      expect(deck).toBe(HOME_COPY_BY_LOCALE[locale])
      expect(deck.nav.openWorkspace.length).toBeGreaterThan(0)
      expect(deck.hero.eyebrow.length).toBeGreaterThan(0)
      expect(deck.hero.highlights).toHaveLength(3)
      expect(deck.pillarsSection.cards).toHaveLength(3)
      expect(deck.extension.steps).toHaveLength(4)
      expect(deck.extension.downloadCta.length).toBeGreaterThan(0)
      expect(deck.pipeline.steps).toHaveLength(5)
      expect(deck.deploy.notes).toHaveLength(3)
      expect(deck.hero.nanoChat.introText.length).toBeGreaterThan(0)
      expect(deck.hero.nanoChat.quickPrompts).toHaveLength(3)
      expect(deck.hero.nanoChat.coldStartLabel.length).toBeGreaterThan(0)
      expect(deck.hero.nanoChat.placeholder.length).toBeGreaterThan(0)
      expect(deck.hero.nanoChat.readyBadge.length).toBeGreaterThan(0)
      expect(JSON.stringify(deck)).not.toContain('`')
      expect(JSON.stringify(deck)).not.toContain('⌘J')
      expect(JSON.stringify(deck)).not.toContain('Ctrl+J')
      expect(JSON.stringify(deck)).not.toContain('Cmd+J')
      if (locale !== 'en') {
        expect(deck.hero.titleAccent).not.toBe(englishHeadline)
      }
    }

    expect(getHomeCopy('zh').nav.openWorkspace).toBe('进入工作台')
    expect(getHomeCopy('cht').nav.openWorkspace).toBe('進入工作台')
    expect(getHomeCopy('cht').deploy.dockerDesc).toContain('資料卷')
    expect(getHomeCopy('cht').pillarsSection.title).not.toContain('终端')
    expect(getHomeCopy('ja').nav.openWorkspace).toBe('ワークスペース')
    expect(getHomeCopy('fr').nav.openWorkspace).toBe('Ouvrir l’espace')
    expect(getHomeCopy('de').nav.openWorkspace).toBe('Workspace öffnen')
    expect(getHomeCopy('es').nav.openWorkspace).toBe('Abrir espacio')
    expect(getHomeCopy('ru').nav.openWorkspace).toBe('Открыть студию')
    expect(getHomeCopy('pt-BR').nav.openWorkspace).toBe('Abrir workspace')
    expect(getHomeCopy('ko').nav.openWorkspace).toBe('워크스페이스')
  })

  it('should construct valid repository and Vercel one-click deploy URLs', () => {
    const repoUrl = getRepositoryBrowseUrl()
    expect(repoUrl).toMatch(/^https:\/\/github\.com\//)
    expect(getVercelDeployUrl()).toContain(encodeURIComponent(repoUrl))
    expect(getEnvExampleUrl()).toBe(`${repoUrl}/blob/main/.env.example`)
  })

  it('should ship clean Magky v2 brand icons and Kiki SVG assets across public and extension directories', () => {
    const requiredAssets = [
      'public/logo.svg',
      'public/favicon.svg',
      'public/favicon.ico',
      'public/logo.png',
      'public/images/kiki-idle.svg',
      'public/images/kiki-working.svg',
      'public/images/kiki-idle-static.png',
      'public/images/kiki-working-static.png',
      'extension/icons/icon16.png',
      'extension/icons/icon32.png',
      'extension/icons/icon48.png',
      'extension/icons/icon128.png',
      'extension/icons/kiki-idle.svg',
      'extension/icons/kiki-working.svg',
    ]

    for (const relPath of requiredAssets) {
      const absPath = path.join(repoRoot, relPath)
      expect(fs.existsSync(absPath)).toBe(true)
      expect(fs.statSync(absPath).size).toBeGreaterThan(100)
    }

    const logoSvg = fs.readFileSync(path.join(repoRoot, 'public/logo.svg'), 'utf8')
    expect(logoSvg.toUpperCase()).not.toContain('VECTOSOLVE')
    expect(fs.readFileSync(path.join(repoRoot, 'app/favicon.ico'))).toEqual(fs.readFileSync(path.join(repoRoot, 'public/favicon.ico')))
  })

  it('should advance Kiki float and tail phases smoothly without jump when switching idle and working states', () => {
    // Simulate 120 seconds of idle run time so phase is large, then blend working from 0 -> 1
    let phases: [number, number] = [0, 0]
    for (let i = 0; i < 7200; i += 1) {
      phases = stepKikiPhase(phases, 1 / 60, 0)
    }

    let prevSinFloat = Math.sin(phases[0])
    let prevSinWag = Math.sin(phases[1])
    for (let step = 1; step <= 30; step += 1) {
      const workFactor = step / 30
      phases = stepKikiPhase(phases, 1 / 60, workFactor)
      const nextSinFloat = Math.sin(phases[0])
      const nextSinWag = Math.sin(phases[1])
      // Per-frame delta at 60fps must remain tiny (< 0.1 rad), never jumping across cycles
      expect(Math.abs(nextSinFloat - prevSinFloat)).toBeLessThan(0.1)
      expect(Math.abs(nextSinWag - prevSinWag)).toBeLessThan(0.1)
      prevSinFloat = nextSinFloat
      prevSinWag = nextSinWag
    }
  })
})
