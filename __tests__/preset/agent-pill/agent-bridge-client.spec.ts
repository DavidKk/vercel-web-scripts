/**
 * @jest-environment jsdom
 */

import { executeDirectPageWebMcpTool, listDirectPageWebMcpTools, mergeAndPrioritizeWebMcpTools } from '@/preset/src/ui/agent-pill/agent-bridge-client'

describe('agent-bridge-client WebMCP detection & execution', () => {
  const originalTesting = (navigator as unknown as { modelContextTesting?: unknown }).modelContextTesting
  const originalModelContext = (navigator as unknown as { modelContext?: unknown }).modelContext

  afterEach(() => {
    Object.defineProperty(navigator, 'modelContextTesting', { value: originalTesting, configurable: true, writable: true })
    Object.defineProperty(navigator, 'modelContext', { value: originalModelContext, configurable: true, writable: true })
  })

  it('discovers and executes tools via navigator.modelContextTesting', async () => {
    const executeTool = jest.fn().mockResolvedValue(JSON.stringify({ ok: true, count: 3 }))
    Object.defineProperty(navigator, 'modelContextTesting', {
      configurable: true,
      writable: true,
      value: {
        listTools: jest.fn().mockResolvedValue([{ name: 'site_search', description: 'Search site', annotations: { readOnlyHint: true } }]),
        executeTool,
      },
    })

    const tools = await listDirectPageWebMcpTools()
    expect(tools).toEqual([
      {
        name: 'site_search',
        description: 'Search site',
        inputSchema: undefined,
        provider: 'native',
        readOnlyHint: true,
        source: 'direct',
      },
    ])

    const res = await executeDirectPageWebMcpTool('site_search', { query: 'agent' })
    expect(executeTool).toHaveBeenCalledWith('site_search', JSON.stringify({ query: 'agent' }))
    expect(res).toEqual({ ok: true, result: { ok: true, count: 3 } })
  })

  it('falls back to navigator.modelContext.getTools and execute handler', async () => {
    const execute = jest.fn().mockResolvedValue({ saved: true })
    Object.defineProperty(navigator, 'modelContextTesting', { value: undefined, configurable: true, writable: true })
    Object.defineProperty(navigator, 'modelContext', {
      configurable: true,
      writable: true,
      value: {
        getTools: jest.fn().mockResolvedValue([{ name: 'page_action', description: 'Run action', execute }]),
      },
    })

    const tools = await listDirectPageWebMcpTools()
    expect(tools.map((t) => t.name)).toEqual(['page_action'])

    const res = await executeDirectPageWebMcpTool('page_action', { id: 1 })
    expect(execute).toHaveBeenCalledWith({ id: 1 })
    expect(res).toEqual({ ok: true, result: { saved: true } })
  })

  it('deduplicates and prioritizes custom script -> site-native -> vws.page.*', () => {
    const merged = mergeAndPrioritizeWebMcpTools(
      [
        { name: 'vws.page.snapshot', provider: 'magickmonkey' },
        { name: 'vws.demo.run', provider: 'magickmonkey' },
      ],
      [
        { name: 'vws.demo.run', provider: 'magickmonkey' },
        { name: 'site_checkout', provider: 'native' },
      ]
    )
    expect(merged.map((t) => t.name)).toEqual(['vws.demo.run', 'site_checkout', 'vws.page.snapshot'])
    expect(merged.find((t) => t.name === 'vws.demo.run')?.source).toBe('bridge')
    expect(merged.find((t) => t.name === 'site_checkout')?.source).toBe('direct')
  })
})
