import type { AgentModelProfile } from '@/shared/agent/types'
import { isExtensionSyncKey, isLocalModelBaseUrl, mergeModelProfilesWithRemote, sortByWorkspaceType } from '@/shared/sync/extension-settings'

describe('shared extension settings sync helpers', () => {
  describe('isLocalModelBaseUrl', () => {
    it('should detect localhost, 127.0.0.0/8, and IPv6 loopback URLs', () => {
      expect(isLocalModelBaseUrl('http://localhost:8317/v1')).toBe(true)
      expect(isLocalModelBaseUrl('http://127.0.0.1:11434/v1')).toBe(true)
      expect(isLocalModelBaseUrl('http://127.0.0.2:8080')).toBe(true)
      expect(isLocalModelBaseUrl('http://[::1]:3425/v1')).toBe(true)
      expect(isLocalModelBaseUrl('localhost:8000')).toBe(true)
    })

    it('should return false for remote hosts or empty/invalid strings', () => {
      expect(isLocalModelBaseUrl('https://api.openai.com/v1')).toBe(false)
      expect(isLocalModelBaseUrl('https://llm.internal.example.com/v1')).toBe(false)
      expect(isLocalModelBaseUrl('')).toBe(false)
      expect(isLocalModelBaseUrl('   ')).toBe(false)
    })
  })

  describe('isExtensionSyncKey', () => {
    it('should allow whitelisted keys and reject blacklisted/unknown keys', () => {
      expect(isExtensionSyncKey('url_rules')).toBe(true)
      expect(isExtensionSyncKey('agent_prefs')).toBe(true)
      expect(isExtensionSyncKey('agent_pill')).toBe(true)
      expect(isExtensionSyncKey('ui_prefs')).toBe(true)
      expect(isExtensionSyncKey('artifact_states')).toBe(true)

      expect(isExtensionSyncKey('vws_gm_token')).toBe(false)
      expect(isExtensionSyncKey('vws_extension_services')).toBe(false)
      expect(isExtensionSyncKey('__proto__')).toBe(false)
      expect(isExtensionSyncKey('apiKey')).toBe(false)
    })
  })

  describe('sortByWorkspaceType', () => {
    const items = [
      { name: 'zeta-org', ownerType: 'Organization' as const },
      { name: 'magickmonkey-workspace', ownerType: 'Organization' as const },
      { name: 'alpha-user', ownerType: 'User' as const },
      { name: 'magickmonkey-workspace', ownerType: 'User' as const },
    ]

    it('should place User items first on personal instances and prefer fixed workspace name', () => {
      const sorted = sortByWorkspaceType(items, 'personal', 'magickmonkey-workspace')
      expect(sorted.map((i) => `${i.ownerType}:${i.name}`)).toEqual([
        'User:magickmonkey-workspace',
        'User:alpha-user',
        'Organization:magickmonkey-workspace',
        'Organization:zeta-org',
      ])
    })

    it('should place Organization items first on team instances and prefer fixed workspace name', () => {
      const sorted = sortByWorkspaceType(items, 'team', 'magickmonkey-workspace')
      expect(sorted.map((i) => `${i.ownerType}:${i.name}`)).toEqual([
        'Organization:magickmonkey-workspace',
        'Organization:zeta-org',
        'User:magickmonkey-workspace',
        'User:alpha-user',
      ])
    })
  })

  describe('mergeModelProfilesWithRemote', () => {
    it('should always preserve local loopback profiles and update remote non-local profiles without wiping local apiKey', () => {
      const localProfiles: AgentModelProfile[] = [
        {
          id: 'local-cpa',
          name: 'Local CPA',
          config: { provider: 'openai', model: 'gpt-4.1', baseUrl: 'http://127.0.0.1:8317/v1', apiKey: 'local-key', stream: true },
        },
        {
          id: 'remote-1',
          name: 'Old DeepSeek',
          config: { provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'my-local-ds-key', stream: true },
        },
      ]

      const merged = mergeModelProfilesWithRemote(localProfiles, [
        {
          id: 'local-cpa',
          name: 'Should Not Override Local',
          provider: 'openai',
          baseUrl: 'http://127.0.0.1:9999/v1',
          defaultModel: 'override-attempt',
          enabled: true,
          syncKey: false,
          hasApiKey: false,
          updatedAt: 2000,
        },
        {
          id: 'remote-1',
          name: 'DeepSeek Pro',
          provider: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          defaultModel: 'deepseek-reasoner',
          enabled: true,
          syncKey: false,
          hasApiKey: false,
          updatedAt: 2000,
        },
        {
          id: 'remote-2',
          name: 'Cloud Gateway',
          provider: 'custom',
          baseUrl: 'https://gateway.example.com/v1',
          defaultModel: 'model-a',
          enabled: true,
          syncKey: false,
          hasApiKey: false,
          updatedAt: 3000,
        },
      ])

      expect(merged.find((p) => p.id === 'local-cpa')?.name).toBe('Local CPA')
      expect(merged.find((p) => p.id === 'local-cpa')?.config.baseUrl).toBe('http://127.0.0.1:8317/v1')
      expect(merged.find((p) => p.id === 'remote-1')?.name).toBe('DeepSeek Pro')
      expect(merged.find((p) => p.id === 'remote-1')?.config.model).toBe('deepseek-reasoner')
      expect(merged.find((p) => p.id === 'remote-1')?.config.apiKey).toBe('my-local-ds-key')
      expect(merged.find((p) => p.id === 'remote-2')?.name).toBe('Cloud Gateway')
    })
  })
})
