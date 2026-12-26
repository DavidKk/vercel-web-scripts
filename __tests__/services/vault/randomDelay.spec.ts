import { VAULT_MAX_DELAY_MS, VAULT_MIN_DELAY_MS, withVaultRandomDelay } from '@/services/vault/randomDelay'

describe('Vault Server Mandatory Random Delay Tarpit', () => {
  it('should define default 2000ms to 5000ms server delay bounds', () => {
    expect(VAULT_MIN_DELAY_MS).toBe(2_000)
    expect(VAULT_MAX_DELAY_MS).toBe(5_000)
  })

  it('should hold fast responses until the randomized delay window completes', async () => {
    const started = Date.now()
    const result = await withVaultRandomDelay(async () => ({ ok: true }), { minMs: 80, maxMs: 140 })
    const elapsed = Date.now() - started

    expect(result).toEqual({ ok: true })
    expect(elapsed).toBeGreaterThanOrEqual(75)
    expect(elapsed).toBeLessThan(350)
  })

  it('should apply the exact same randomized delay window even when the handler throws or fails auth', async () => {
    const started = Date.now()
    await expect(
      withVaultRandomDelay(
        async () => {
          throw new Error('UNAUTHORIZED_TEST')
        },
        { minMs: 80, maxMs: 140 }
      )
    ).rejects.toThrow('UNAUTHORIZED_TEST')
    const elapsed = Date.now() - started

    expect(elapsed).toBeGreaterThanOrEqual(75)
  })
})
