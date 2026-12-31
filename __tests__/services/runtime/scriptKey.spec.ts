import { createHash } from 'crypto'

import { getTampermonkeyScriptKey } from '@/services/runtime/scriptKey'

describe('getTampermonkeyScriptKey', () => {
  const ORIGINAL_ENV = { ...process.env }

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV }
  })

  it('should prefer explicit SCRIPT_KEY when configured', () => {
    process.env.SCRIPT_KEY = 'a'.repeat(64)
    process.env.GIST_ID = 'legacy-gist-id'

    expect(getTampermonkeyScriptKey()).toBe('a'.repeat(64))
  })

  it('should fall back to sha256(GIST_ID) for legacy Gist deployments', () => {
    delete process.env.SCRIPT_KEY
    process.env.GIST_ID = 'legacy-gist-id'

    expect(getTampermonkeyScriptKey()).toBe(createHash('sha256').update('legacy-gist-id').digest('hex'))
  })

  it('should derive a stable local SHA-256 script key from SETTINGS_ENCRYPTION_KEY when GIST_ID is omitted', () => {
    delete process.env.SCRIPT_KEY
    process.env.GIST_ID = ''
    process.env.SETTINGS_ENCRYPTION_KEY = 'local-docker-enc-key'

    const expected = createHash('sha256').update('magky-workspace:local-docker-enc-key').digest('hex')
    expect(getTampermonkeyScriptKey()).toBe(expected)
    expect(getTampermonkeyScriptKey()).toHaveLength(64)
  })
})
