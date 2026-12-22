import { executeLivePageTool, getLivePageTools, publishLivePageTools } from '@/initializer/webmcp'

describe('livePageTools (multi-scope WebMCP registry)', () => {
  it('supports concurrent scopes, executes registered tools, and cleans up cleanly', async () => {
    const unsubShell = publishLivePageTools('app-shell', [
      {
        name: 'mm_nav_get_state',
        description: 'Get shell state',
        inputSchema: { type: 'object', properties: {} },
        execute: () => ({ ok: true, pathname: '/settings/models' }),
      },
    ])
    const unsubPage = publishLivePageTools('models-list', [
      {
        name: 'mm_models_list',
        description: 'List models',
        inputSchema: { type: 'object', properties: {} },
        execute: async () => ({ ok: true, count: 2 }),
      },
    ])

    const names = getLivePageTools().map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining(['mm_nav_get_state', 'mm_models_list']))

    await expect(executeLivePageTool('mm_models_list')).resolves.toEqual({ ok: true, count: 2 })
    expect(await executeLivePageTool('mm_nav_get_state')).toEqual({ ok: true, pathname: '/settings/models' })

    unsubPage()
    expect(getLivePageTools().map((t) => t.name)).not.toContain('mm_models_list')
    expect(getLivePageTools().map((t) => t.name)).toContain('mm_nav_get_state')

    unsubShell()
    expect(getLivePageTools()).toEqual([])
  })
})
