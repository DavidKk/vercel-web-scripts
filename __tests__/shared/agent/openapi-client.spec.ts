import {
  buildAuthHeaders,
  buildModelsCandidateUrls,
  extractModelsFromResponse,
  fetchRemoteModels,
  resolveChatCompletionsEndpoint,
  resolveModelsEndpoint,
  sendOpenApiChatCompletion,
  streamOpenApiChat,
  testAgentConnection,
} from '@/shared/agent/openapi-client'
import { AGENT_PRESETS } from '@/shared/agent/presets'
import type { EphemeralAgentConfig } from '@/shared/agent/types'

describe('openapi-client', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    jest.restoreAllMocks()
  })

  describe('resolveChatCompletionsEndpoint', () => {
    it('should resolve default preset endpoint when baseUrl is omitted', () => {
      const config: EphemeralAgentConfig = {
        provider: 'deepseek',
        model: 'deepseek-chat',
      }
      expect(resolveChatCompletionsEndpoint(config)).toBe('https://api.deepseek.com/v1/chat/completions')
    })

    it('should append /chat/completions when baseUrl is provided without it', () => {
      const config: EphemeralAgentConfig = {
        provider: 'custom',
        model: 'custom-model',
        baseUrl: 'https://my-gateway.example.com/v1/',
      }
      expect(resolveChatCompletionsEndpoint(config)).toBe('https://my-gateway.example.com/v1/chat/completions')
    })

    it('should keep endpoint unchanged when baseUrl already ends with /chat/completions', () => {
      const config: EphemeralAgentConfig = {
        provider: 'custom',
        model: 'custom-model',
        baseUrl: 'https://my-gateway.example.com/v1/chat/completions',
      }
      expect(resolveChatCompletionsEndpoint(config)).toBe('https://my-gateway.example.com/v1/chat/completions')
    })
  })

  describe('buildAuthHeaders', () => {
    it('should include Bearer token for standard providers', () => {
      const config: EphemeralAgentConfig = {
        provider: 'deepseek',
        model: 'deepseek-chat',
        apiKey: 'sk-test-key',
      }
      const headers = buildAuthHeaders(config)
      expect(headers['Authorization']).toBe('Bearer sk-test-key')
      expect(headers['Content-Type']).toBe('application/json')
    })

    it('should include x-api-key for Claude provider', () => {
      const config: EphemeralAgentConfig = {
        provider: 'claude',
        model: 'claude-3-5-sonnet-20241022',
        apiKey: 'sk-ant-test-key',
      }
      const headers = buildAuthHeaders(config)
      expect(headers['x-api-key']).toBe('sk-ant-test-key')
      expect(headers['anthropic-version']).toBe('2023-06-01')
      expect(headers['Authorization']).toBeUndefined()
    })

    it('should omit auth headers when apiKey is missing', () => {
      const config: EphemeralAgentConfig = {
        provider: 'ollama',
        model: 'qwen2.5-coder',
      }
      const headers = buildAuthHeaders(config)
      expect(headers['Authorization']).toBeUndefined()
      expect(headers['Content-Type']).toBe('application/json')
    })
  })

  describe('testAgentConnection', () => {
    it('should return ok true and measured latency when probe succeeds', async () => {
      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ choices: [{ message: { content: 'pong' } }] }),
      })
      globalThis.fetch = mockFetch as any

      const config: EphemeralAgentConfig = {
        provider: 'deepseek',
        model: 'deepseek-chat',
        apiKey: 'sk-test',
      }

      const result = await testAgentConnection(config)
      expect(result.ok).toBe(true)
      expect(typeof result.latencyMs).toBe('number')
      expect(result.error).toBeUndefined()
      expect(mockFetch).toHaveBeenCalledTimes(1)
    })

    it('should return ok false and error message when server responds with error status', async () => {
      const mockFetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ error: { message: 'Incorrect API key provided' } }),
      })
      globalThis.fetch = mockFetch as any

      const config: EphemeralAgentConfig = {
        provider: 'openai',
        model: 'gpt-4o',
        apiKey: 'invalid-key',
      }

      const result = await testAgentConnection(config)
      expect(result.ok).toBe(false)
      expect(result.error).toContain('Incorrect API key provided')
    })

    it('should return ok false and network error message on fetch rejection', async () => {
      const mockFetch = jest.fn().mockRejectedValue(new Error('Network connection timeout'))
      globalThis.fetch = mockFetch as any

      const config: EphemeralAgentConfig = {
        provider: 'ollama',
        model: 'qwen2.5-coder',
        baseUrl: 'http://127.0.0.1:11434/v1',
      }

      const result = await testAgentConnection(config)
      expect(result.ok).toBe(false)
      expect(result.error).toBe('Network connection timeout')
    })
  })

  describe('sendOpenApiChatCompletion', () => {
    it('should send chat completion and parse non-streaming response with tool calls', async () => {
      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: 'Hello! I can help you with that.',
                tool_calls: [
                  {
                    id: 'call_abc123',
                    type: 'function',
                    function: {
                      name: 'vws_page_click',
                      arguments: '{"index":2}',
                    },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        }),
      })
      globalThis.fetch = mockFetch as any

      const config: EphemeralAgentConfig = {
        provider: 'deepseek',
        model: 'deepseek-chat',
        apiKey: 'test-key',
      }

      const response = await sendOpenApiChatCompletion({
        config,
        messages: [{ role: 'user', content: 'click button' }],
        tools: [
          {
            type: 'function',
            function: {
              name: 'vws_page_click',
              description: 'Click button',
              parameters: { type: 'object' },
            },
          },
        ],
      })

      expect(response.text).toBe('Hello! I can help you with that.')
      expect(response.finishReason).toBe('tool_calls')
      expect(response.toolCalls).toHaveLength(1)
      expect(response.toolCalls?.[0].id).toBe('call_abc123')
      expect(response.toolCalls?.[0].function.name).toBe('vws_page_click')
      expect(response.toolCalls?.[0].function.arguments).toBe('{"index":2}')
    })
  })

  describe('streamOpenApiChat', () => {
    it('should parse incremental SSE text and assemble tool calls chunks', async () => {
      const sseChunks = [
        'data: {"choices":[{"delta":{"content":"Thinking"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" process..."}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"vws_page_fill","arguments":"{\\"text\\""}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":":\\"hello\\"}"}}]}}]}\n\n',
        'data: [DONE]\n\n',
      ]

      const encoder = new TextEncoder()
      let chunkIndex = 0

      const mockReader = {
        read: jest.fn().mockImplementation(async () => {
          if (chunkIndex < sseChunks.length) {
            const val = encoder.encode(sseChunks[chunkIndex])
            chunkIndex += 1
            return { done: false, value: val }
          }
          return { done: true, value: undefined }
        }),
      }

      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        body: {
          getReader: () => mockReader,
        },
      })
      globalThis.fetch = mockFetch as any

      const config: EphemeralAgentConfig = {
        provider: 'openai',
        model: 'gpt-4o',
        apiKey: 'sk-test',
      }

      const deltas: string[] = []
      const response = await streamOpenApiChat({
        config,
        messages: [{ role: 'user', content: 'fill form' }],
        onDelta: (text) => deltas.push(text),
      })

      expect(deltas.join('')).toBe('Thinking process...')
      expect(response.text).toBe('Thinking process...')
      expect(response.toolCalls).toHaveLength(1)
      expect(response.toolCalls?.[0].id).toBe('call_1')
      expect(response.toolCalls?.[0].function.name).toBe('vws_page_fill')
      expect(response.toolCalls?.[0].function.arguments).toBe('{"text":"hello"}')
    })
  })

  describe('resolveModelsEndpoint', () => {
    it('should use default /models with preset baseUrl when omitted', () => {
      const config: EphemeralAgentConfig = {
        provider: 'gpt',
        model: 'gpt-4o',
      }
      expect(resolveModelsEndpoint(config)).toBe('https://api.openai.com/v1/models')
    })

    it('should resolve origin-relative modelsEndpoint against base origin', () => {
      const config: EphemeralAgentConfig = {
        provider: 'custom',
        model: 'custom-model',
        baseUrl: 'https://gateway.example.com/v1',
        modelsEndpoint: '/api/v1/custom-models',
      }
      expect(resolveModelsEndpoint(config)).toBe('https://gateway.example.com/api/v1/custom-models')
    })

    it('should use full URL modelsEndpoint directly', () => {
      const config: EphemeralAgentConfig = {
        provider: 'custom',
        model: 'custom-model',
        baseUrl: 'https://gateway.example.com/v1',
        modelsEndpoint: 'https://models.service.internal/catalog',
      }
      expect(resolveModelsEndpoint(config)).toBe('https://models.service.internal/catalog')
    })
  })

  describe('extractModelsFromResponse', () => {
    it('should extract OpenAI format models list', () => {
      const payload = {
        data: [
          { id: 'gpt-4o-mini', object: 'model' },
          { id: 'gpt-4o', object: 'model' },
        ],
      }
      const models = extractModelsFromResponse(payload)
      expect(models).toEqual([
        { id: 'gpt-4o', name: 'gpt-4o' },
        { id: 'gpt-4o-mini', name: 'gpt-4o-mini' },
      ])
    })

    it('should extract Ollama format models list', () => {
      const payload = {
        models: [
          { name: 'qwen2.5-coder:latest', model: 'qwen2.5-coder:latest' },
          { name: 'deepseek-r1:14b', model: 'deepseek-r1:14b' },
        ],
      }
      const models = extractModelsFromResponse(payload)
      expect(models).toEqual([
        { id: 'deepseek-r1:14b', name: 'deepseek-r1:14b' },
        { id: 'qwen2.5-coder:latest', name: 'qwen2.5-coder:latest' },
      ])
    })

    it('should deduplicate and handle plain string arrays', () => {
      const payload = ['model-b', 'model-a', 'model-b']
      const models = extractModelsFromResponse(payload)
      expect(models).toEqual([
        { id: 'model-a', name: 'model-a' },
        { id: 'model-b', name: 'model-b' },
      ])
    })

    it('should return empty array for invalid input', () => {
      expect(extractModelsFromResponse(null)).toEqual([])
      expect(extractModelsFromResponse({})).toEqual([])
    })
  })

  describe('fetchRemoteModels', () => {
    it('should fetch and parse remote models successfully', async () => {
      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [{ id: 'gpt-4o', name: 'GPT-4o Flagship' }],
        }),
      })
      globalThis.fetch = mockFetch as any

      const config: EphemeralAgentConfig = {
        provider: 'gpt',
        model: 'gpt-4o',
        apiKey: 'sk-test',
      }

      const res = await fetchRemoteModels(config)
      expect(res.ok).toBe(true)
      expect(res.models).toEqual([{ id: 'gpt-4o', name: 'GPT-4o Flagship' }])
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.openai.com/v1/models',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({
            Authorization: 'Bearer sk-test',
          }),
        })
      )
    })

    it('should return error when server returns failure status', async () => {
      const mockFetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ error: { message: 'Incorrect API key provided' } }),
      })
      globalThis.fetch = mockFetch as any

      const config: EphemeralAgentConfig = {
        provider: 'gpt',
        model: 'gpt-4o',
        apiKey: 'sk-invalid',
      }

      const res = await fetchRemoteModels(config)
      expect(res.ok).toBe(false)
      expect(res.error).toBe('Incorrect API key provided')
    })
  })

  describe('gpt and YGGIT-aligned gateway presets', () => {
    it('should have gpt, cpa, magpie, lm-studio, vercel-free, and kilo-free defined in AGENT_PRESETS', () => {
      expect(AGENT_PRESETS.gpt.baseUrl).toBe('https://api.openai.com/v1')
      expect(AGENT_PRESETS.cpa.baseUrl).toBe('http://localhost:8317/v1')
      expect(AGENT_PRESETS.cpa.requiresKey).toBe(false)
      expect(AGENT_PRESETS.magpie.modelsEndpoint).toBe('http://127.0.0.1:3425/v1/codex/models')
      expect(AGENT_PRESETS['lm-studio'].baseUrl).toBe('http://127.0.0.1:1234/v1')
      expect(AGENT_PRESETS['vercel-free'].baseUrl).toBe('https://ai-gateway.vercel.sh/v1')
      expect(AGENT_PRESETS['kilo-free'].baseUrl).toBe('https://ai-gateway.kilo.ai/api/v1')
    })

    it('resolves origin-relative, base-relative, and fallback model catalog URLs', () => {
      expect(
        resolveModelsEndpoint({
          provider: 'magpie',
          model: '',
          baseUrl: 'http://127.0.0.1:3425/v1',
          modelsEndpoint: '/v1/codex/models',
        })
      ).toBe('http://127.0.0.1:3425/v1/codex/models')

      expect(
        resolveModelsEndpoint({
          provider: 'cpa',
          model: '',
          baseUrl: 'http://localhost:8317/v1',
          modelsEndpoint: '/models',
        })
      ).toBe('http://localhost:8317/v1/models')

      const ollamaUrls = buildModelsCandidateUrls({ provider: 'ollama', model: '', baseUrl: 'http://localhost:11434/v1' })
      expect(ollamaUrls).toEqual(['http://localhost:11434/v1/models', 'http://localhost:11434/api/tags'])

      const geminiUrls = buildModelsCandidateUrls({ provider: 'gemini', model: '', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' })
      expect(geminiUrls).toEqual([
        'https://generativelanguage.googleapis.com/v1beta/openai/models',
        'https://generativelanguage.googleapis.com/v1beta/openai/v1/models',
        'https://generativelanguage.googleapis.com/v1beta/models',
      ])
    })

    it('builds provider-specific auth headers including vercel-free and gemini', () => {
      expect(buildAuthHeaders({ provider: 'vercel-free', model: '', apiKey: 'vg-key' })).toMatchObject({
        'x-ai-gateway-api-key': 'vg-key',
        Authorization: 'Bearer vg-key',
      })
      expect(buildAuthHeaders({ provider: 'gemini', model: '', apiKey: 'gm-key' })).toMatchObject({
        'x-goog-api-key': 'gm-key',
      })
      expect(buildAuthHeaders({ provider: 'cpa', model: '' })).toEqual({
        'Content-Type': 'application/json',
      })
    })
  })
})
