/**
 * End-to-end smoke test demonstrating a paired Web Script + SKILL.md workflow
 * ("video auto-like after 15 minutes of real playback").
 */

import { rankCapabilitiesWithBm25 } from '@/shared/agent/capability-bm25'
import { isManagedScriptFilename } from '@/shared/managed-script-files'
import { hasBlockingSecrets, scanContentForSecrets } from '@/shared/security/secret-rules'
import { isManagedSkillFilename, toManagedSkillFilename } from '@/shared/skills/filenames'
import { buildSkillsSystemPrompt, matchSkillsForContext } from '@/shared/skills/matcher'
import { parseSkillMarkdown } from '@/shared/skills/parser'
import type { SkillDescriptor } from '@/shared/skills/types'

const DEMO_SKILL_MD = `---
name: video-auto-like
description: Automatically like videos on supported sites after 15 minutes of real playback time.
version: 1.0.0
compactHint: Use get_watch_state, set_auto_like, and like_video WebMCP tools; never click if already liked.
triggers:
  scope: page
  matches:
    - *://www.youtube.com/watch*
    - *://www.bilibili.com/video/*
  keywords:
    - video
    - like
    - auto-like
    - watch time
    - 15 minutes
  requiredTools:
    - like_video
  scripts:
    - video-watch-like.ts
  allowManual: true
  allowAgentSelect: true
  autoRun: ask
---

# Video Auto-Like Workflow

1. Check current playback status with \`vws.{scriptKey}.get_watch_state\`.
2. Verify accumulated real playback time reaches the threshold (default: 900s / 15 min).
3. Only call \`vws.{scriptKey}.like_video\` when \`alreadyLiked === false\`.
4. If the current video site lacks an adapter, inspect the DOM and update \`video-watch-like.ts\` via \`ext_scripts_upsert\`.
`

const DEMO_SCRIPT_TS = `// ==UserScript==
// @name         Video Watch Auto-Like
// @version      1.0.0
// @description  Track real playback time and expose WebMCP tools for idempotent auto-like after 15 minutes.
// @match        *://www.youtube.com/watch*
// @match        *://www.bilibili.com/video/*
// @skill        video-auto-like.skill.md
// ==/UserScript==

const DEFAULT_THRESHOLD_SEC = 15 * 60
const state = { videoKey: location.pathname + location.search, watchedSec: 0, liked: false, enabled: true, thresholdSec: DEFAULT_THRESHOLD_SEC }
void GME_registerWebMcpTool({
  name: 'get_watch_state',
  description: 'Return accumulated playback seconds and like state.',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
  execute: () => ({ ...state }),
})
void GME_registerWebMcpTool({
  name: 'like_video',
  description: 'Idempotently like the active video when not already liked.',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: false },
  execute: () => ({ ok: true }),
})
`

describe('paired Script + Skill demo (video-auto-like)', () => {
  it('validates parsing, matching, capability retrieval, prompt generation, and secret scanning', () => {
    const parsed = parseSkillMarkdown(DEMO_SKILL_MD)
    const skillFile = toManagedSkillFilename(parsed.name)
    const scriptFile = 'video-watch-like.ts'

    expect(isManagedSkillFilename(skillFile)).toBe(true)
    expect(isManagedScriptFilename(scriptFile)).toBe(true)
    expect(parsed.triggers?.autoRun).toBe('ask')
    expect(parsed.triggers?.scripts).toEqual(['video-watch-like.ts'])
    expect(parsed.triggers?.requiredTools).toEqual(['like_video'])
    expect(DEMO_SCRIPT_TS).toContain(`// @skill        ${skillFile}`)

    const skill: SkillDescriptor = {
      id: 'local:video-auto-like',
      name: parsed.name,
      description: parsed.description,
      version: parsed.version,
      compactHint: parsed.compactHint,
      triggers: parsed.triggers,
      content: DEMO_SKILL_MD,
      body: parsed.body,
      source: { type: 'local', uri: 'local://video-auto-like', filename: skillFile },
      enabled: true,
    }

    // 1. Matches YouTube via RULES URL (never YAML keywords or triggers.matches)
    const ytMatch = matchSkillsForContext([skill], {
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      userText: 'auto like after 15 minutes',
      toolNames: ['vws.demo.like_video'],
      skillRules: [{ script: skillFile, wildcard: '*://www.youtube.com/watch*', targetType: 'skill', enabled: true }],
      intent: 'agent',
    })
    expect(ytMatch).toHaveLength(1)
    expect(ytMatch[0].score).toBeGreaterThan(0)
    expect(buildSkillsSystemPrompt(ytMatch, 'full')).toContain('video-watch-like.ts')

    // 2. Matches another video site (e.g. Vimeo) when that site exposes a `like_video` tool
    const otherMatch = matchSkillsForContext([skill], {
      url: 'https://vimeo.com/123456',
      userText: 'watch video',
      toolNames: ['like_video'],
      intent: 'agent',
    })
    expect(otherMatch).toHaveLength(1)
    expect(otherMatch[0].reasons.join(' ')).toContain('like_video')

    // 3. Hybrid retriever ranks both Skill and Script at the top
    const bm25 = rankCapabilitiesWithBm25('like video after 15 minutes', [
      { id: 'skill:video-auto-like', kind: 'skill', name: parsed.name, description: parsed.description, detail: parsed.triggers?.keywords?.join(' ') },
      {
        id: 'script:video-watch-like.ts',
        kind: 'script',
        name: 'Video Watch Auto-Like',
        description: 'Track real playback time and expose WebMCP tools for idempotent auto-like after 15 minutes.',
      },
      { id: 'tool:ext_scripts_list', kind: 'tool', name: 'ext_scripts_list', description: 'List managed scripts.' },
    ])
    expect(bm25[0].item.kind === 'skill' || bm25[0].item.kind === 'script').toBe(true)
    expect(bm25[1].item.kind === 'skill' || bm25[1].item.kind === 'script').toBe(true)

    // 4. Passes programmatic secret scan with zero findings
    const findings = [...scanContentForSecrets(skillFile, DEMO_SKILL_MD), ...scanContentForSecrets(scriptFile, DEMO_SCRIPT_TS)]
    expect(findings).toHaveLength(0)
    expect(hasBlockingSecrets(findings)).toBe(false)
  })
})
