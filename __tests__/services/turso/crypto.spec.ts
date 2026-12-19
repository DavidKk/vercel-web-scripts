import { decryptSecret, encryptSecret, hashApiToken } from '@/services/turso/crypto'

describe('turso crypto helpers', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv, SETTINGS_ENCRYPTION_KEY: 'unit-test-encryption-key-2026' }
  })

  afterAll(() => {
    process.env = originalEnv
  })

  it('should encrypt and decrypt secrets round-trip with unique IVs', () => {
    const a = encryptSecret('ghp_secret_value')
    const b = encryptSecret('ghp_secret_value')
    expect(a.startsWith('enc:v1:')).toBe(true)
    expect(a).not.toBe(b)
    expect(decryptSecret(a)).toBe('ghp_secret_value')
    expect(decryptSecret(b)).toBe('ghp_secret_value')
  })

  it('should reject tampered ciphertext or missing key', () => {
    const encrypted = encryptSecret('sensitive')
    const parts = encrypted.split(':')
    parts[4] = Buffer.from('tampered').toString('base64')
    expect(() => decryptSecret(parts.join(':'))).toThrow()

    delete process.env.SETTINGS_ENCRYPTION_KEY
    expect(() => encryptSecret('sensitive')).toThrow(/SETTINGS_ENCRYPTION_KEY/)
  })

  it('should hash API tokens deterministically using SHA-256 hex', () => {
    const h1 = hashApiToken('mm_tok_example')
    const h2 = hashApiToken('mm_tok_example')
    expect(h1).toBe(h2)
    expect(h1).toMatch(/^[a-f0-9]{64}$/)
  })
})
