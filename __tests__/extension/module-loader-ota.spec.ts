describe('module-loader OTA preset-core resolution (non-store build)', () => {
  const storage = new Map<string, unknown>()
  const originalFetch = globalThis.fetch
  const originalChrome = (globalThis as { chrome?: unknown }).chrome

  async function importLoader() {
    jest.resetModules()
    return import('@ext/runtime/module-loader')
  }

  beforeEach(() => {
    storage.clear()
    ;(globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        getURL: (p: string) => `chrome-extension://test-ext/${p}`,
      },
      storage: {
        local: {
          get: jest.fn(async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys]
            const out: Record<string, unknown> = {}
            for (const k of list) {
              if (storage.has(k)) {
                out[k] = storage.get(k)
              }
            }
            return out
          }),
          set: jest.fn(async (items: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(items)) {
              storage.set(k, v)
            }
          }),
        },
      },
      tabs: {
        sendMessage: jest.fn(async () => undefined),
      },
    }
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    ;(globalThis as { chrome?: unknown }).chrome = originalChrome
    jest.restoreAllMocks()
  })

  function makeResponse(body: string, status = 200, headers: Record<string, string> = {}) {
    const headerEntries = Object.entries(headers)
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: {
        entries: () => headerEntries[Symbol.iterator](),
      },
      text: async () => body,
    } as unknown as Response
  }

  const baseEntry = {
    scriptKey: 'abc123456789',
    baseUrl: 'https://scripts.example.com',
    gmScope: 'main',
    developMode: false,
    enabledScripts: { 'demo.js': true },
  }

  it('should fetch remote OTA preset-core from manifest and cache its hash in non-store builds', async () => {
    const remotePresetCode = '/* remote-ota-preset-v2 */'
    const remoteHash = '1111111111111111111111111111111111111111'
    const fetchMock = jest.fn(async (url: string) => {
      if (url.includes('module-manifest.json')) {
        return makeResponse(
          JSON.stringify({
            projectVersion: '0.2.3',
            modules: [
              {
                id: 'preset-core',
                url: `https://scripts.example.com/static/abc123456789/${remoteHash}/preset.js`,
                hash: { algorithm: 'sha1', value: remoteHash },
              },
              {
                id: 'script-bundle',
                url: 'https://scripts.example.com/static/abc123456789/bundlehash/tampermonkey-remote.js',
              },
            ],
          }),
          200,
          { etag: '"manifest-etag-1"' }
        )
      }
      if (url.includes(`${remoteHash}/preset.js`)) {
        return makeResponse(remotePresetCode, 200, { etag: `"${remoteHash}"` })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { loadRuntimeEntry } = await importLoader()
    const result = await loadRuntimeEntry(baseEntry, true, 'trace-ota-1', 101)

    expect(result.type).toBe('ready')
    if (result.type === 'ready') {
      expect(result.presetText).toBe(remotePresetCode)
      expect(result.runtimeScriptUrl).toBe('https://scripts.example.com/static/abc123456789/bundlehash/tampermonkey-remote.js')
    }
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(`${remoteHash}/preset.js`), expect.any(Object))
  })

  it('should fall back to bundled preset.js when remote preset-core returns 404', async () => {
    const bundledCode = '/* bundled-fallback-preset */'
    const fetchMock = jest.fn(async (url: string) => {
      if (url.includes('module-manifest.json')) {
        return makeResponse(JSON.stringify({ modules: [] }), 200, { etag: '"manifest-etag-2"' })
      }
      if (url === 'chrome-extension://test-ext/preset.js') {
        return makeResponse(bundledCode, 200)
      }
      if (url.includes('/preset.js')) {
        return makeResponse('Not Found', 404)
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { loadRuntimeEntry } = await importLoader()
    const result = await loadRuntimeEntry(baseEntry, true, 'trace-ota-2', 102)

    expect(result.type).toBe('ready')
    if (result.type === 'ready') {
      expect(result.presetText).toBe(bundledCode)
    }
  })

  it('should fall back to bundled preset.js when network is disabled and cache is empty', async () => {
    const bundledCode = '/* offline-bundled-preset */'
    const fetchMock = jest.fn(async (url: string) => {
      if (url === 'chrome-extension://test-ext/preset.js') {
        return makeResponse(bundledCode, 200)
      }
      throw new Error(`Unexpected remote fetch while offline: ${url}`)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { loadRuntimeEntry } = await importLoader()
    const result = await loadRuntimeEntry(baseEntry, false, 'trace-ota-3', 103)

    expect(result.type).toBe('ready')
    if (result.type === 'ready') {
      expect(result.presetText).toBe(bundledCode)
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('chrome-extension://test-ext/preset.js')
  })

  it('should recover from bundled 404 fallback and upgrade to remote OTA preset-core once available', async () => {
    const bundledCode = '/* bundled-temp-fallback */'
    const remoteCode = '/* recovered-remote-ota-preset */'
    const remoteHash = '2222222222222222222222222222222222222222'
    let remoteAvailable = false

    const fetchMock = jest.fn(async (url: string) => {
      if (url.includes('module-manifest.json')) {
        return makeResponse(
          JSON.stringify({
            modules: [
              {
                id: 'preset-core',
                url: `https://scripts.example.com/static/abc123456789/${remoteHash}/preset.js`,
                hash: { algorithm: 'sha1', value: remoteHash },
              },
            ],
          }),
          200,
          { etag: '"manifest-etag-recover"' }
        )
      }
      if (url.includes(`${remoteHash}/preset.js`)) {
        if (!remoteAvailable) {
          return makeResponse('Not Found', 404)
        }
        return makeResponse(remoteCode, 200, { etag: `"${remoteHash}"` })
      }
      if (url === 'chrome-extension://test-ext/preset.js') {
        return makeResponse(bundledCode, 200)
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { loadRuntimeEntry } = await importLoader()
    const first = await loadRuntimeEntry(baseEntry, true, 'trace-ota-4a', 104)
    expect(first.type).toBe('ready')
    if (first.type === 'ready') {
      expect(first.presetText).toBe(bundledCode)
    }

    // Next load: remote preset becomes available; SWR revalidation upgrades cached 'bundled' to remote OTA
    remoteAvailable = true
    await loadRuntimeEntry(baseEntry, true, 'trace-ota-4b', 104)
    // Wait a tick for background SWR promise to complete
    await new Promise((resolve) => setTimeout(resolve, 20))

    const third = await loadRuntimeEntry(baseEntry, true, 'trace-ota-4c', 104)
    expect(third.type).toBe('ready')
    if (third.type === 'ready') {
      expect(third.presetText).toBe(remoteCode)
    }
  })
})
