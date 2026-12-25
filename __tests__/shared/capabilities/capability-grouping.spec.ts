import { buildCapabilitySuiteGroups } from '@shared/capabilities/capability-grouping'

describe('buildCapabilitySuiteGroups', () => {
  it('should group paired Skill, Probe, and Dynamic Site Adapters into one suite while keeping user scripts separate', () => {
    const scripts = [
      { file: 'shopline-debug.ts', content: '// @version 0.3.5' },
      { file: 'douyin-auto-like.ts', content: '// @version 0.13.0' },
      { file: 'bilibili-auto-like.ts', content: '// @version 0.1.0' },
      {
        file: 'video-auto-like.probe.ts',
        content: '// ==UserScript==\n// @skill video-auto-like.skill.md\n// @magky-role probe\n// ==/UserScript==',
      },
      {
        file: 'video-auto-like.dyn.youtube.com.ts',
        content: '// ==UserScript==\n// @skill video-auto-like.skill.md\n// @magky-role materialized\n// @magky-site youtube.com\n// ==/UserScript==',
      },
      {
        file: 'video-auto-like.dyn.acfun.cn.ts',
        content: '// ==UserScript==\n// @skill video-auto-like.skill.md\n// @magky-role materialized\n// @magky-site acfun.cn\n// ==/UserScript==',
      },
    ]
    const skills = [{ file: 'video-auto-like.skill.md' }, { file: 'page-summary.skill.md' }]

    const result = buildCapabilitySuiteGroups({
      scripts,
      getScriptFile: (s) => s.file,
      getScriptContent: (s) => s.content,
      skills,
      getSkillFile: (sk) => sk.file,
    })

    expect(result.suites).toHaveLength(1)
    const suite = result.suites[0]!
    expect(suite.capabilityId).toBe('video-auto-like')
    expect(suite.skill?.file).toBe('video-auto-like.skill.md')
    expect(suite.probes.map((p) => p.file)).toEqual(['video-auto-like.probe.ts'])
    expect(suite.adapters.map((a) => a.file)).toEqual(['video-auto-like.dyn.acfun.cn.ts', 'video-auto-like.dyn.youtube.com.ts'])
    expect(suite.allFiles).toEqual(['video-auto-like.skill.md', 'video-auto-like.probe.ts', 'video-auto-like.dyn.acfun.cn.ts', 'video-auto-like.dyn.youtube.com.ts'])

    // User's own standalone scripts remain strictly in standaloneScripts
    expect(result.standaloneScripts.map((s) => s.file)).toEqual(['bilibili-auto-like.ts', 'douyin-auto-like.ts', 'shopline-debug.ts'])

    // Prompt-only skill without scripts remains in standaloneSkills
    expect(result.standaloneSkills.map((s) => s.file)).toEqual(['page-summary.skill.md'])
  })
})
