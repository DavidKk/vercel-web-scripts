import { encodeQrCodeMatrix, renderQrCodeSvg } from '@/shared/vault/qr-svg'
import {
  buildVaultTotpUri,
  computeVaultTotpCode,
  decodeTotpBase32,
  encodeTotpBase32,
  generateVaultTotpRecoveryCodes,
  generateVaultTotpSecret,
  hashVaultTotpRecoveryCode,
  verifyVaultTotpCode,
} from '@/shared/vault/vault-totp'

describe('vault-totp & offline qr-svg primitives', () => {
  it('should round-trip RFC 4648 Base32 secrets without data loss', () => {
    const secret = generateVaultTotpSecret(20)
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
    const decoded = decodeTotpBase32(secret)
    expect(decoded.byteLength).toBe(20)
    expect(encodeTotpBase32(decoded)).toBe(secret)
  })

  it('should match official RFC 6238 SHA-1 test vectors and enforce +-30s clock-drift tolerance', async () => {
    // Official RFC 6238 Appendix B SHA-1 seed: ASCII "12345678901234567890" -> Base32 "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    await expect(computeVaultTotpCode(rfcSecret, 59_000)).resolves.toBe('287082')
    await expect(computeVaultTotpCode(rfcSecret, 1_111_111_109_000)).resolves.toBe('081804')
    await expect(computeVaultTotpCode(rfcSecret, 1_234_567_890_000)).resolves.toBe('005924')

    const secret = generateVaultTotpSecret(20)
    const now = Date.now()
    const code = await computeVaultTotpCode(secret, now)
    expect(code).toMatch(/^\d{6}$/)

    await expect(verifyVaultTotpCode({ secret, code, timestampMs: now })).resolves.toBe(true)
    await expect(verifyVaultTotpCode({ secret, code, timestampMs: now + 29_000 })).resolves.toBe(true)
    const wrongCode = code === '000000' ? '999999' : '000000'
    await expect(verifyVaultTotpCode({ secret, code: wrongCode, timestampMs: now })).resolves.toBe(false)
  })

  it('should generate formatted one-time recovery codes and domain-separated SHA-256 digests', async () => {
    const codes = generateVaultTotpRecoveryCodes(8)
    expect(codes).toHaveLength(8)
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    }

    const hashA = await hashVaultTotpRecoveryCode('vault-1', codes[0])
    const hashLowercaseNoDash = await hashVaultTotpRecoveryCode('vault-1', codes[0].toLowerCase().replace('-', ''))
    const hashOtherVault = await hashVaultTotpRecoveryCode('vault-2', codes[0])

    expect(hashA).toBe(hashLowercaseNoDash)
    expect(hashA).not.toBe(hashOtherVault)
  })

  it('should render valid offline QR Code SVG matrices for otpauth:// URIs with zero network calls', () => {
    const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
    const uri = buildVaultTotpUri({ secret, accountName: '8f12c9a0', issuer: 'Magky Vault' })
    expect(uri).toContain('otpauth://totp/')
    expect(uri).toContain(`secret=${secret}`)

    const matrix = encodeQrCodeMatrix(uri)
    expect(matrix.length).toBeGreaterThanOrEqual(29)
    expect(matrix.length).toBe(matrix[0].length)
    // Top-left 7x7 finder pattern outer corners must be dark
    expect(matrix[0][0]).toBe(true)
    expect(matrix[0][6]).toBe(true)
    expect(matrix[6][0]).toBe(true)
    expect(matrix[3][3]).toBe(true)

    const svg = renderQrCodeSvg(uri, { sizePx: 168, margin: 2 })
    expect(svg.startsWith('<svg ')).toBe(true)
    expect(svg).toContain('aria-label="TOTP QR Code"')
    expect(svg).toContain('<path d="M')
  })
})
