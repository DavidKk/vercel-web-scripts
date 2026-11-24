import { formatRuntimeSummary } from '@ext/ui/popup/popup-runtime-summary'

describe('formatRuntimeSummary', () => {
  it('should format zero counts correctly', () => {
    expect(formatRuntimeSummary(0, 0)).toBe('0 servers · 0 scripts')
  })

  it('should format singular count with singular nouns', () => {
    expect(formatRuntimeSummary(1, 1)).toBe('1 server · 1 script')
  })

  it('should format regular plural counts correctly', () => {
    expect(formatRuntimeSummary(2, 3)).toBe('2 servers · 3 scripts')
    expect(formatRuntimeSummary(12, 45)).toBe('12 servers · 45 scripts')
  })

  it('should cap display length at 99+ when counts exceed 99', () => {
    expect(formatRuntimeSummary(100, 10)).toBe('99+ servers · 10 scripts')
    expect(formatRuntimeSummary(5, 250)).toBe('5 servers · 99+ scripts')
    expect(formatRuntimeSummary(120, 999)).toBe('99+ servers · 99+ scripts')
  })

  it('should handle edge cases like negative numbers and non-finite numbers', () => {
    expect(formatRuntimeSummary(-1, NaN)).toBe('0 servers · 0 scripts')
  })
})
