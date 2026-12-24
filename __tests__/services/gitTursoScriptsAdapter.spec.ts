import {
  listHotSkills,
  listWorkspaceSourceFiles,
  lockArtifactVersion,
  publishArtifactStable,
  readWorkspaceArtifactSource,
  resolveActiveGitTursoContext,
  saveWorkspaceArtifacts,
  unlockArtifactVersion,
  updateScriptArtifactMetadata,
} from '@/services/artifacts/gitTursoStore'
import { fetchGist, writeGistFiles } from '@/services/gist'
import {
  deleteManagedScriptFile,
  findManagedScriptFiles,
  getManagedScriptFile,
  listManagedScriptFiles,
  lockManagedScriptVersion,
  patchManagedScriptFile,
  publishManagedScriptStable,
  unlockManagedScriptVersion,
  upsertManagedScriptFile,
} from '@/services/scripts/gistScripts'
import { deleteManagedSkillFile, getManagedSkillFile, listManagedSkillFiles, upsertManagedSkillFile } from '@/services/skills/gistSkills'
import { type ArtifactRecord, getArtifactByKey, getCompiledArtifact, listArtifactsForUser } from '@/services/turso/artifacts'

jest.mock('@/services/gist', () => ({
  fetchGist: jest.fn(),
  getGistInfo: jest.fn(() => ({ gistId: 'gist-id', gistToken: 'gist-token' })),
  readGistFile: jest.fn(),
  writeGistFiles: jest.fn(),
}))

jest.mock('@/services/artifacts/gitTursoStore', () => ({
  listHotSkills: jest.fn(),
  listWorkspaceSourceFiles: jest.fn(),
  lockArtifactVersion: jest.fn(),
  publishArtifactStable: jest.fn(),
  readWorkspaceArtifactSource: jest.fn(),
  resolveActiveGitTursoContext: jest.fn(),
  saveWorkspaceArtifacts: jest.fn(),
  unlockArtifactVersion: jest.fn(),
  updateScriptArtifactMetadata: jest.fn(),
}))

jest.mock('@/services/turso/artifacts', () => ({
  getArtifactByKey: jest.fn(),
  getCompiledArtifact: jest.fn(),
  listArtifactsForUser: jest.fn(),
}))

const mockResolveCtx = jest.mocked(resolveActiveGitTursoContext)
const mockListArtifacts = jest.mocked(listArtifactsForUser)
const mockListWorkspaceSource = jest.mocked(listWorkspaceSourceFiles)
const mockReadWorkspaceSource = jest.mocked(readWorkspaceArtifactSource)
const mockSaveWorkspaceArtifacts = jest.mocked(saveWorkspaceArtifacts)
const mockPublishArtifactStable = jest.mocked(publishArtifactStable)
const mockLockArtifactVersion = jest.mocked(lockArtifactVersion)
const mockUnlockArtifactVersion = jest.mocked(unlockArtifactVersion)
const mockGetArtifactByKey = jest.mocked(getArtifactByKey)
const mockGetCompiledArtifact = jest.mocked(getCompiledArtifact)
const mockListHotSkills = jest.mocked(listHotSkills)
const mockFetchGist = jest.mocked(fetchGist)
const mockWriteGistFiles = jest.mocked(writeGistFiles)

const fakeContext = {
  db: {} as never,
  userId: 'user-1',
  target: { owner: 'DavidKk', repo: 'magickmonkey-workspace', branch: 'dev', token: 'ghp_test' },
}

const sampleScriptSource = `// ==UserScript==
// @name         Shopline Debug
// @version      0.3.5
// @description  Guard non-Shopline pages cleanly
// @match        https://*/*
// @run-at       document-start
// ==/UserScript==

console.log('ready')
`

function makeScriptArtifact(overrides?: Partial<ArtifactRecord>): ArtifactRecord {
  return {
    id: 'art-1',
    userId: 'user-1',
    type: 'script',
    filename: 'shopline-debug.ts',
    gitPath: 'scripts/shopline-debug.ts',
    name: 'Shopline Debug',
    description: 'Guard non-Shopline pages cleanly',
    version: '0.3.5',
    headCommitSha: 'sha-head',
    stableCommitSha: 'sha-stable',
    contentHash: 'abc123',
    byteLength: Buffer.byteLength(sampleScriptSource, 'utf8'),
    metaJson: JSON.stringify({ matches: ['https://*/*'], aliases: ['调试助手'], keywords: ['shopline'] }),
    otaStage: 'alpha',
    autoUpgrade: true,
    lockedVersion: null,
    enabled: true,
    optimisticVer: 1,
    deletedAt: null,
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  }
}

describe('git+turso script and skill integration adapter', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockResolveCtx.mockResolvedValue(fakeContext)
    jest.mocked(updateScriptArtifactMetadata).mockResolvedValue(makeScriptArtifact())
  })

  it('should list and find managed scripts from git+turso without calling legacy gist APIs', async () => {
    const record = makeScriptArtifact({ otaStage: 'stable' })
    mockListArtifacts.mockResolvedValue([record])
    mockListWorkspaceSource.mockResolvedValue({
      files: {
        'shopline-debug.ts': {
          content: sampleScriptSource,
          commitSha: 'sha-head',
          type: 'script',
        },
      },
      updatedAt: 2000,
    })

    const listed = await listManagedScriptFiles()
    expect(mockFetchGist).not.toHaveBeenCalled()
    expect(listed.files).toHaveLength(1)
    expect(listed.files[0]).toMatchObject({
      filename: 'shopline-debug.ts',
      name: 'Shopline Debug',
      version: '0.3.5',
      aliases: ['调试助手'],
      keywords: ['shopline'],
      ota: { stage: 'stable', autoUpgrade: true },
    })

    const found = await findManagedScriptFiles({ query: '调试助手' })
    expect(found.results[0]).toMatchObject({
      filename: 'shopline-debug.ts',
      reasons: expect.arrayContaining(['alias:exact']),
    })
  })

  it('should read, upsert, patch, and delete managed scripts via saveWorkspaceArtifacts when git+turso is active', async () => {
    mockReadWorkspaceSource.mockResolvedValue({
      content: sampleScriptSource,
      record: makeScriptArtifact(),
    })
    mockSaveWorkspaceArtifacts.mockResolvedValue({ saved: [makeScriptArtifact()], deleted: [] })

    const readResult = await getManagedScriptFile('shopline-debug.ts')
    expect(readResult.content).toBe(sampleScriptSource)

    await upsertManagedScriptFile('shopline-debug.ts', sampleScriptSource)
    expect(mockSaveWorkspaceArtifacts).toHaveBeenCalledWith('user-1', [{ file: 'shopline-debug.ts', content: sampleScriptSource }], expect.objectContaining({ actorKind: 'mcp' }))

    const patched = await patchManagedScriptFile({
      filename: 'shopline-debug.ts',
      operations: [{ type: 'replace', search: "console.log('ready')", replace: "console.log('patched')", expectedCount: 1 }],
      validate: true,
    })
    expect(patched.ok).toBe(true)
    expect(patched.operationsApplied).toBe(1)

    await deleteManagedScriptFile('shopline-debug.ts')
    expect(mockSaveWorkspaceArtifacts).toHaveBeenLastCalledWith('user-1', [{ file: 'shopline-debug.ts', content: null }], expect.objectContaining({ actorKind: 'mcp' }))
    expect(mockWriteGistFiles).not.toHaveBeenCalled()
  })

  it('should promote compiled alpha build to stable in turso when publishing stable via MCP/REST', async () => {
    const alphaRecord = makeScriptArtifact({ otaStage: 'alpha' })
    const stableRecord = makeScriptArtifact({ otaStage: 'stable' })
    mockReadWorkspaceSource.mockResolvedValue({
      content: sampleScriptSource,
      record: alphaRecord,
    })
    mockGetArtifactByKey.mockResolvedValueOnce(alphaRecord).mockResolvedValueOnce(stableRecord)
    mockGetCompiledArtifact.mockResolvedValue({
      artifactId: alphaRecord.id,
      track: 'alpha',
      userId: 'user-1',
      commitSha: 'sha-head',
      contentHash: 'hash-alpha',
      wrapperVersion: 2,
      compiledContent: '// vws-wrapper:2\n// vws-track:alpha\nconsole.log("ready")',
      byteLength: 52,
      updatedAt: 2000,
    })
    mockPublishArtifactStable.mockResolvedValue({
      artifactId: alphaRecord.id,
      track: 'stable',
      userId: 'user-1',
      commitSha: 'sha-head',
      contentHash: 'hash-stable',
      wrapperVersion: 2,
      compiledContent: '// vws-wrapper:2\n// vws-track:stable\nconsole.log("ready")',
      byteLength: 53,
      updatedAt: 2001,
    })

    const published = await publishManagedScriptStable('shopline-debug.ts')
    expect(mockPublishArtifactStable).toHaveBeenCalledWith('user-1', 'shopline-debug.ts', { db: fakeContext.db })
    expect(published.ota).toMatchObject({ stage: 'stable', autoUpgrade: true })

    mockLockArtifactVersion.mockResolvedValue(makeScriptArtifact({ otaStage: 'stable', autoUpgrade: false, lockedVersion: '0.3.5' }))
    const locked = await lockManagedScriptVersion('shopline-debug.ts')
    expect(locked.ota).toMatchObject({ lockedVersion: '0.3.5', autoUpgrade: false })

    mockUnlockArtifactVersion.mockResolvedValue(makeScriptArtifact({ otaStage: 'stable', autoUpgrade: true, lockedVersion: null }))
    const unlocked = await unlockManagedScriptVersion('shopline-debug.ts')
    expect(unlocked.ota?.lockedVersion).toBeUndefined()
  })

  it('should read, list, upsert, and delete managed skills via git+turso hot store when active', async () => {
    const skillMarkdown = `---
name: Shopline Probe
description: Detect Shopline storefront context
version: 1.0.0
compactHint: Probe Shopline storefront
---

Inspect window.Shopline before acting.
`
    mockListHotSkills.mockResolvedValue([
      {
        id: 'skill-1',
        filename: 'shopline-probe.skill.md',
        gitPath: 'skills/shopline-probe.skill.md',
        name: 'Shopline Probe',
        description: 'Detect Shopline storefront context',
        version: '1.0.0',
        contentHash: 'h1',
        byteLength: Buffer.byteLength(skillMarkdown, 'utf8'),
        commitSha: 'sha-1',
        enabled: true,
        updatedAt: 3000,
        content: skillMarkdown,
      },
    ])

    const listed = await listManagedSkillFiles({ includeContent: true })
    expect(listed.files).toHaveLength(1)
    expect(listed.files[0]).toMatchObject({
      filename: 'shopline-probe.skill.md',
      name: 'Shopline Probe',
      compactHint: 'Probe Shopline storefront',
      content: skillMarkdown,
    })

    mockGetArtifactByKey.mockResolvedValue({
      ...makeScriptArtifact(),
      id: 'skill-1',
      type: 'skill',
      filename: 'shopline-probe.skill.md',
      gitPath: 'skills/shopline-probe.skill.md',
    })
    mockGetCompiledArtifact.mockResolvedValue({
      artifactId: 'skill-1',
      track: 'alpha',
      userId: 'user-1',
      commitSha: 'sha-1',
      contentHash: 'h1',
      wrapperVersion: 2,
      compiledContent: skillMarkdown,
      byteLength: Buffer.byteLength(skillMarkdown, 'utf8'),
      updatedAt: 3000,
    })

    const single = await getManagedSkillFile('shopline-probe.skill.md')
    expect(single.name).toBe('Shopline Probe')

    await upsertManagedSkillFile('shopline-probe.skill.md', skillMarkdown)
    expect(mockSaveWorkspaceArtifacts).toHaveBeenCalledWith(
      'user-1',
      [{ file: 'shopline-probe.skill.md', content: skillMarkdown }],
      expect.objectContaining({ actorKind: 'agent' })
    )

    await deleteManagedSkillFile('shopline-probe.skill.md')
    expect(mockSaveWorkspaceArtifacts).toHaveBeenLastCalledWith('user-1', [{ file: 'shopline-probe.skill.md', content: null }], expect.objectContaining({ actorKind: 'agent' }))
    expect(mockFetchGist).not.toHaveBeenCalled()
  })
})
