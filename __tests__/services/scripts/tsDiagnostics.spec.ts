import { checkUserscriptTypeScript } from '@/services/scripts/tsDiagnostics.server'

describe('checkUserscriptTypeScript server & editor parity', () => {
  it('should report zero false-positive TS2367 diagnostics when GM_getValue receives boolean, number, or string literals', () => {
    const source = [
      'const STORAGE_KEY = "douyin-auto-next-enabled"',
      'const isEnabled = (): boolean => GM_getValue(STORAGE_KEY, true) !== false',
      'const getRetryCount = (): number => GM_getValue("retries", 0) + 1',
      'const isDarkTheme = (): boolean => GM_getValue("theme", "light") === "dark"',
      'GME_debug("initialized", isEnabled(), getRetryCount(), isDarkTheme())',
      'GME_notification("Warning toast alias", "warning")',
    ].join('\n')

    const diagnostics = checkUserscriptTypeScript('douyin-auto-next.ts', source)
    expect(diagnostics).toEqual([])
  })

  it('should isolate top-level script constants across consecutive checks without TS2451 collisions', () => {
    const scriptA = 'const STORAGE_KEY = "a"\nfunction init() { GME_info(STORAGE_KEY) }\ninit()\n'
    const scriptB = 'const STORAGE_KEY = "b"\nfunction init() { GME_info(STORAGE_KEY) }\ninit()\n'

    expect(checkUserscriptTypeScript('script-a.ts', scriptA)).toEqual([])
    expect(checkUserscriptTypeScript('script-b.ts', scriptB)).toEqual([])
  })

  it('should detect un-narrowed DOM Element property access errors for Agent self-healing', () => {
    const buggyAdapter = [
      'const video = document.querySelector("#ACPlayer video")',
      'if (video && !video.paused) {',
      '  const likeBtn = document.querySelector(".like-btn")',
      '  likeBtn?.click()',
      '}',
    ].join('\n')

    const diagnostics = checkUserscriptTypeScript('video-auto-like.dyn.example.com.ts', buggyAdapter)
    const codes = diagnostics.map((d) => d.code)
    expect(codes).toContain(2339)
    expect(diagnostics.some((d) => d.message.includes("Property 'paused' does not exist on type 'Element'"))).toBe(true)
    expect(diagnostics.some((d) => d.message.includes("Property 'click' does not exist on type 'Element'"))).toBe(true)
  })
})
