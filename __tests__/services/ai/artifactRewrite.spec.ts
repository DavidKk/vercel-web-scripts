import { getServerAiStatus, resolveServerAiRewriteConfig, rewriteArtifactContent } from '@/services/ai/artifactRewrite'
import { sendOpenApiChatCompletion } from '@/shared/agent/openapi-client'

jest.mock('@/shared/agent/openapi-client', () => ({
  sendOpenApiChatCompletion: jest.fn(),
}))

const mockSend = sendOpenApiChatCompletion as jest.MockedFunction<typeof sendOpenApiChatCompletion>

describe('artifactRewrite service', () => {
  const originalEnv = process.env

  beforeEach(() => {
    jest.resetAllMocks()
    process.env = { ...originalEnv }
    delete process.env.AI_BASE_URL
    delete process.env.AI_API_KEY
    delete process.env.AI_MODEL
    delete process.env.AI_PROVIDER
    delete process.env.GEMINI_API_KEY
    delete process.env.GEMINI_MODEL
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should return unconfigured when no env vars are set', () => {
    expect(resolveServerAiRewriteConfig()).toBeNull()
    expect(getServerAiStatus()).toEqual({
      configured: false,
      provider: 'unconfigured',
      model: 'Not configured',
    })
  })

  it('should resolve loopback CPA endpoint without requiring AI_API_KEY', () => {
    process.env.AI_PROVIDER = 'cpa'
    process.env.AI_BASE_URL = 'http://localhost:8317/v1'
    process.env.AI_MODEL = 'gpt-4.1-mini'

    const cfg = resolveServerAiRewriteConfig()
    expect(cfg).toMatchObject({
      provider: 'cpa',
      baseUrl: 'http://localhost:8317/v1',
      model: 'gpt-4.1-mini',
      apiKey: '',
    })
    expect(getServerAiStatus()).toEqual({
      configured: true,
      provider: 'cpa',
      model: 'gpt-4.1-mini',
    })
  })

  it('should fallback to GEMINI_API_KEY via OpenAI-compatible endpoint', () => {
    process.env.GEMINI_API_KEY = 'gem-test-key'

    const cfg = resolveServerAiRewriteConfig()
    expect(cfg).toMatchObject({
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey: 'gem-test-key',
      model: 'gemini-2.5-flash',
    })
  })

  it('should strip outer markdown fence for Skill rewrites and reject empty output', async () => {
    process.env.AI_BASE_URL = 'http://127.0.0.1:8317/v1'
    process.env.AI_MODEL = 'claude-sonnet'

    mockSend.mockResolvedValueOnce({
      text: '```markdown\n---\nname: demo\ndescription: updated\n---\n\n# Demo\n```',
      latencyMs: 12,
    })

    const out = await rewriteArtifactContent({
      content: '---\nname: demo\n---\n\n# Old',
      filePath: 'demo.skill.md',
      instruction: 'update description',
      language: 'markdown',
    })
    expect(out).toBe('---\nname: demo\ndescription: updated\n---\n\n# Demo')

    mockSend.mockResolvedValueOnce({
      text: '   ',
      latencyMs: 5,
    })
    await expect(
      rewriteArtifactContent({
        content: 'const x = 1',
        filePath: 'demo.ts',
        instruction: 'noop',
        language: 'typescript',
      })
    ).rejects.toThrow(/empty content/i)
  })
})
