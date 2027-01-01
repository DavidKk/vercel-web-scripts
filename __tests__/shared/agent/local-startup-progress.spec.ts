import { createLocalStartupProgressTracker, type LocalStartupProgressUpdate } from '@/shared/agent/local-startup-progress'

describe('createLocalStartupProgressTracker', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('should report determinate download percentages and smooth cold-start progress ticks until first token arrives', () => {
    const updates: LocalStartupProgressUpdate[] = []
    const tracker = createLocalStartupProgressTracker({
      provider: 'browser-ai',
      isZh: true,
      onUpdate: (u) => updates.push(u),
    })

    tracker.onBrowserAiStatus('downloading', 32)
    expect(updates[updates.length - 1]).toMatchObject({
      label: '正在下载浏览器内置模型 (32%)…',
      percent: 32,
    })

    tracker.onBrowserAiStatus('preparing')
    expect(updates[updates.length - 1]?.percent).toBe(10)

    jest.advanceTimersByTime(1500)
    const latestPct = updates[updates.length - 1]?.percent ?? 0
    expect(latestPct).toBeGreaterThan(25)
    expect(latestPct).toBeLessThanOrEqual(92)

    const deltas: string[] = []
    const wrapped = tracker.wrapOnDelta((d) => deltas.push(d))
    wrapped('你好！')
    expect(deltas).toEqual(['你好！'])
    expect(updates[updates.length - 1]).toEqual({ label: '', percent: null })
  })
})
