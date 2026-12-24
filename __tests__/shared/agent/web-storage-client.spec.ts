/**
 * @jest-environment jsdom
 */

/**
 * Tests for Web UI storage client and extension bridge sync.
 */

import { DEFAULT_MODEL_PROFILE, MODEL_PROFILES_STORAGE_KEY, serializeModelProfiles } from '@/shared/agent/model-profiles'
import type { ModelChannelStore } from '@/shared/agent/types'
import { loadWebModelProfiles, saveWebModelProfiles, subscribeExtensionAgentSession, subscribeWebModelProfiles } from '@/shared/agent/web-storage-client'

describe('web-storage-client', () => {
  beforeEach(() => {
    window.localStorage.clear()
    jest.clearAllMocks()
  })

  it('should return default profile store when localStorage is empty', async () => {
    const store = await loadWebModelProfiles()
    expect(store.activeProfileId).toBe(DEFAULT_MODEL_PROFILE.id)
    expect(store.profiles).toHaveLength(1)
    expect(store.profiles[0].id).toBe(DEFAULT_MODEL_PROFILE.id)
  })

  it('should load stored profiles from localStorage correctly', async () => {
    const customStore: ModelChannelStore = {
      activeProfileId: 'custom-1',
      profiles: [
        {
          id: 'custom-1',
          name: 'My Custom Ollama',
          config: {
            provider: 'ollama',
            model: 'llama3:8b',
            baseUrl: 'http://localhost:11434/v1',
          },
        },
      ],
    }
    window.localStorage.setItem(MODEL_PROFILES_STORAGE_KEY, serializeModelProfiles(customStore))

    const loaded = await loadWebModelProfiles()
    expect(loaded.activeProfileId).toBe('custom-1')
    expect(loaded.profiles[0].name).toBe('My Custom Ollama')
    expect(loaded.profiles[0].config.provider).toBe('ollama')
  })

  it('should persist profiles to localStorage and trigger change listeners', async () => {
    const customStore: ModelChannelStore = {
      activeProfileId: 'test-profile',
      profiles: [
        {
          id: 'test-profile',
          name: 'OpenAI Test',
          config: {
            provider: 'openai',
            model: 'gpt-4o',
          },
        },
      ],
    }

    const listener = jest.fn()
    const unsubscribe = subscribeWebModelProfiles(listener)

    await saveWebModelProfiles(customStore)

    const stored = window.localStorage.getItem(MODEL_PROFILES_STORAGE_KEY)
    expect(stored).toBeTruthy()
    expect(JSON.parse(stored!).activeProfileId).toBe('test-profile')
    expect(listener).toHaveBeenCalledWith(customStore)

    unsubscribe()
  })

  it('should notify subscribers when extension pushes model profile and active session updates', () => {
    const profileListener = jest.fn()
    const sessionListener = jest.fn()
    const unsubProfiles = subscribeWebModelProfiles(profileListener)
    const unsubSessions = subscribeExtensionAgentSession(sessionListener)

    const syncedStore: ModelChannelStore = {
      activeProfileId: 'free-1',
      profiles: [
        {
          id: 'free-1',
          name: 'Free',
          config: {
            provider: 'custom',
            model: 'workbuddy/hy4flash-free',
            baseUrl: 'https://example.com/v1',
          },
        },
      ],
    }

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          source: 'MAGICKMONKEY_EXTENSION',
          type: 'MAGICKMONKEY_MODEL_PROFILES_CHANGED',
          payload: { raw: serializeModelProfiles(syncedStore) },
        },
      })
    )
    expect(profileListener).toHaveBeenCalledWith(expect.objectContaining({ activeProfileId: 'free-1' }))

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          source: 'MAGICKMONKEY_EXTENSION',
          type: 'MAGICKMONKEY_AGENT_SESSIONS_CHANGED',
          payload: {
            sessionId: 'sess-123',
            messages: [
              { kind: 'user', text: 'Hello Kiki', createdAt: 1000 },
              { kind: 'assistant', text: 'Hi there!', createdAt: 1001 },
            ],
          },
        },
      })
    )
    expect(sessionListener).toHaveBeenCalledWith({
      sessionId: 'sess-123',
      messages: [
        { kind: 'user', text: 'Hello Kiki', createdAt: 1000 },
        { kind: 'assistant', text: 'Hi there!', createdAt: 1001 },
      ],
    })

    unsubProfiles()
    unsubSessions()
  })
})
