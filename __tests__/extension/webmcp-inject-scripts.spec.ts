import { buildExecuteToolCode, buildListToolsProbeCode } from '@ext/shell/webmcp/webmcp-inject-scripts'

describe('webmcp-inject-scripts', () => {
  it('buildListToolsProbeCode includes registry and testing API probes', () => {
    const code = buildListToolsProbeCode()
    expect(code).toContain('modelContextTesting')
    expect(code).toContain('navigator.modelContext')
    expect(code).toContain('document.modelContext')
    expect(code).toContain('__VWS_WEBMCP_TOOL_REGISTRY__')
    expect(code).toContain('__VWS_WEBMCP_PAGE_TOOL_HINTS__')
    expect(code).toContain('pageHintEntries')
    expect(code).toContain('listTools')
    expect(code).toContain('getTools')
    expect(code).toContain('__GLOBAL__')
  })

  it('buildExecuteToolCode supports modelContextTesting and modelContext fallbacks', () => {
    const code = buildExecuteToolCode('vws.demo.toggle', { visible: false })
    expect(code).toContain('"vws.demo.toggle"')
    expect(code).toContain('"visible":false')
    expect(code).toContain('executeTool')
    // Chrome WebMCP testing API requires args as a JSON string, not an object.
    expect(code).toContain('executeTool(name,JSON.stringify(args))')
    // Newer Chrome modelContext.executeTool expects a Tool object from getTools() with fallback to string name.
    expect(code).toContain('ctx.executeTool(found,args)')
    expect(code).toContain('ctx.executeTool(name,args)')
    expect(code).toContain('navCtx?.executeTool')
    expect(code).toContain('docCtx?.executeTool')
  })

  it('buildExecuteToolCode executes Tool object on document.modelContext when string name throws TypeError', async () => {
    const toolObj = { name: 'mm_test', execute: jest.fn(() => ({ ok: true })) }
    const executeTool = jest.fn((first: unknown) => {
      if (typeof first === 'string') {
        throw new TypeError("parameter 1 is not of type 'Tool'.")
      }
      if (first === toolObj) {
        return { ok: true, mode: 'tool_object' }
      }
      throw new Error('unexpected arg')
    })
    const prevDocument = (globalThis as { document?: unknown }).document
    const prevNavigator = (globalThis as { navigator?: unknown }).navigator
    ;(globalThis as { navigator?: unknown }).navigator = {}
    ;(globalThis as { document?: unknown }).document = {
      modelContext: {
        getTools: async () => [toolObj],
        executeTool,
      },
    }
    try {
      const code = buildExecuteToolCode('mm_test', { a: 1 })
      const res = (await eval(code)) as { ok: boolean; result?: unknown }
      expect(res).toEqual({ ok: true, result: { ok: true, mode: 'tool_object' } })
      expect(executeTool).toHaveBeenCalledWith(toolObj, { a: 1 })
    } finally {
      ;(globalThis as { document?: unknown }).document = prevDocument
      ;(globalThis as { navigator?: unknown }).navigator = prevNavigator
    }
  })

  it('buildExecuteToolCode escapes quotes in tool names', () => {
    const code = buildExecuteToolCode('vws.demo."unsafe"', {})
    expect(code).not.toContain('"vws.demo."unsafe""')
    expect(code).toContain('\\"unsafe\\"')
  })
})
