import { DEFAULT_MODEL_PROFILE, deleteModelProfile, parseModelProfiles, serializeModelProfiles, upsertModelProfile } from '@/shared/agent/model-profiles'
import type { AgentModelProfile, ModelChannelStore } from '@/shared/agent/types'

describe('model-profiles', () => {
  it('should parse null or invalid raw input to default store', () => {
    const fallbackNull = parseModelProfiles(null)
    expect(fallbackNull.activeProfileId).toBe('default')
    expect(fallbackNull.profiles).toHaveLength(1)
    expect(fallbackNull.profiles[0].id).toBe('default')

    const fallbackInvalid = parseModelProfiles('not-a-json')
    expect(fallbackInvalid.activeProfileId).toBe('default')
    expect(fallbackInvalid.profiles).toHaveLength(1)
  })

  it('should serialize and parse model profiles correctly - round-trip', () => {
    const customProfile: AgentModelProfile = {
      id: 'custom-1',
      name: 'My OpenAI Profile',
      config: {
        provider: 'openai',
        model: 'gpt-4o',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test-12345',
        stream: true,
        temperature: 0.7,
      },
      filter: {
        whitelist: ['gpt-4o', 'gpt-4o-mini'],
        blacklist: ['o1-preview'],
      },
      isDefault: false,
    }

    const store: ModelChannelStore = {
      activeProfileId: 'custom-1',
      profiles: [{ ...DEFAULT_MODEL_PROFILE }, customProfile],
    }

    const serialized = serializeModelProfiles(store)
    expect(typeof serialized).toBe('string')

    const parsed = parseModelProfiles(serialized)
    expect(parsed.activeProfileId).toBe('custom-1')
    expect(parsed.profiles).toHaveLength(2)

    const restored = parsed.profiles.find((p) => p.id === 'custom-1')
    expect(restored).toBeDefined()
    expect(restored?.name).toBe('My OpenAI Profile')
    expect(restored?.config.apiKey).toBe('sk-test-12345')
    expect(restored?.config.provider).toBe('openai')
    expect(restored?.filter?.whitelist).toEqual(['gpt-4o', 'gpt-4o-mini'])
    expect(restored?.filter?.blacklist).toEqual(['o1-preview'])
  })

  it('should upsert model profile correctly - insert and update', () => {
    const initialStore: ModelChannelStore = {
      activeProfileId: 'default',
      profiles: [{ ...DEFAULT_MODEL_PROFILE }],
    }

    const newProfile: AgentModelProfile = {
      id: 'profile-2',
      name: 'Ollama Profile',
      config: {
        provider: 'ollama',
        model: 'qwen2.5-coder',
        baseUrl: 'http://localhost:11434/v1',
      },
    }

    // Insert
    const insertedStore = upsertModelProfile(initialStore, newProfile)
    expect(insertedStore.profiles).toHaveLength(2)
    expect(insertedStore.profiles.find((p) => p.id === 'profile-2')?.name).toBe('Ollama Profile')

    // Update existing
    const updatedProfile: AgentModelProfile = {
      ...newProfile,
      name: 'Updated Ollama Name',
    }
    const updatedStore = upsertModelProfile(insertedStore, updatedProfile)
    expect(updatedStore.profiles).toHaveLength(2)
    expect(updatedStore.profiles.find((p) => p.id === 'profile-2')?.name).toBe('Updated Ollama Name')
  })

  it('should delete model profile correctly and adjust active profile', () => {
    const profileA: AgentModelProfile = {
      id: 'p-a',
      name: 'Profile A',
      config: { provider: 'deepseek', model: 'deepseek-chat' },
    }
    const profileB: AgentModelProfile = {
      id: 'p-b',
      name: 'Profile B',
      config: { provider: 'openai', model: 'gpt-4o' },
    }

    const store: ModelChannelStore = {
      activeProfileId: 'p-a',
      profiles: [profileA, profileB],
    }

    // Delete active profile A -> should auto-switch active to profile B
    const afterDelete = deleteModelProfile(store, 'p-a')
    expect(afterDelete.profiles).toHaveLength(1)
    expect(afterDelete.profiles[0].id).toBe('p-b')
    expect(afterDelete.activeProfileId).toBe('p-b')

    // Delete remaining profile B -> should fallback to default profile
    const afterDeleteAll = deleteModelProfile(afterDelete, 'p-b')
    expect(afterDeleteAll.profiles).toHaveLength(1)
    expect(afterDeleteAll.profiles[0].id).toBe('default')
  })
})
