/**
 * Unit tests for web-bridge sanitization of extension model profiles.
 */

import { mergeWebModelProfilesPreservingSealedKeys, stripSecretsFromModelProfilesJson } from '@/extension/src/shared/model-profiles-vault'

describe('extension/src/shared/model-profiles-vault', () => {
  it('strips both plaintext apiKey and sealedApiKey when responding to web origins', () => {
    const raw = JSON.stringify({
      activeProfileId: 'p1',
      profiles: [
        {
          id: 'p1',
          name: 'OpenAI',
          config: { provider: 'openai', model: 'gpt-4o', apiKey: 'sk-should-never-leak' },
          sealedApiKey: { __magkySealed: 1, iv: 'abc', ct: 'xyz' },
        },
        {
          id: 'p2',
          name: 'Local',
          config: { provider: 'ollama', model: 'llama3' },
        },
      ],
    })

    const stripped = stripSecretsFromModelProfilesJson(raw)
    expect(stripped).not.toBeNull()
    expect(stripped).not.toContain('sk-should-never-leak')
    expect(stripped).not.toContain('sealedApiKey')
    const parsed = JSON.parse(stripped!) as { profiles: Array<{ id: string; config: { hasApiKey: boolean; apiKey?: string } }> }
    expect(parsed.profiles[0].config.hasApiKey).toBe(true)
    expect(parsed.profiles[0].config.apiKey).toBeUndefined()
    expect(parsed.profiles[1].config.hasApiKey).toBe(false)
  })

  it('preserves existing sealedApiKey and drops plaintext apiKey sent from web origins', () => {
    const existing = JSON.stringify({
      activeProfileId: 'p1',
      profiles: [
        {
          id: 'p1',
          name: 'OpenAI',
          config: { provider: 'openai', model: 'gpt-4o' },
          sealedApiKey: { __magkySealed: 1, iv: 'iv1', ct: 'ct1' },
        },
      ],
    })
    const incoming = JSON.stringify({
      activeProfileId: 'p1',
      profiles: [
        {
          id: 'p1',
          name: 'OpenAI Renamed',
          config: { provider: 'openai', model: 'gpt-4.1', apiKey: 'sk-dropped-plaintext' },
        },
      ],
    })

    const merged = mergeWebModelProfilesPreservingSealedKeys(existing, incoming)
    expect(merged).not.toBeNull()
    expect(merged).not.toContain('sk-dropped-plaintext')
    const parsed = JSON.parse(merged!) as { profiles: Array<{ name: string; config: { apiKey?: string }; sealedApiKey: { iv: string } }> }
    expect(parsed.profiles[0].name).toBe('OpenAI Renamed')
    expect(parsed.profiles[0].config.apiKey).toBeUndefined()
    expect(parsed.profiles[0].sealedApiKey).toEqual({ __magkySealed: 1, iv: 'iv1', ct: 'ct1' })
  })
})
