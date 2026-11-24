/**
 * Unit tests for machine-level sensitive data filter.
 */

import { isPasswordField, sanitizeFormInputs, sanitizePageObservation, sanitizeString } from '@/shared/agent/sensitive-filter'

describe('sensitive-filter', () => {
  describe('sanitizeString', () => {
    it('should redact credit card numbers with [PROTECTED_CARD_NUMBER]', () => {
      const text = 'Payment card: 4532-1234-5678-9012 for user'
      const sanitized = sanitizeString(text)
      expect(sanitized).toBe('Payment card: [PROTECTED_CARD_NUMBER] for user')
    })

    it('should redact JWT tokens with [PROTECTED_JWT_TOKEN]', () => {
      const text = 'Bearer token: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
      const sanitized = sanitizeString(text)
      expect(sanitized).toContain('[PROTECTED_JWT_TOKEN]')
    })

    it('should strip document.cookie occurrences to empty quotes', () => {
      const text = 'User cookie was document.cookie = "sessionId=xyz123";'
      const sanitized = sanitizeString(text)
      expect(sanitized).not.toContain('sessionId=xyz123')
      expect(sanitized).toContain('""')
    })
  })

  describe('sanitizePageObservation', () => {
    it('should recursively redact sensitive object keys and credentials', () => {
      const observation = {
        title: 'Dashboard',
        authToken: 'secret_jwt_xyz',
        user: {
          name: 'Alice',
          apiKey: 'sk-1234567890abcdef',
          nested: {
            password: 'my-super-secret-password',
            cardNumber: '4111 2222 3333 4444',
          },
        },
        logs: ['User cookie is document.cookie'],
      }

      const sanitized = sanitizePageObservation(observation)

      expect(sanitized.authToken).toBe('[REDACTED_CREDENTIAL]')
      expect(sanitized.user.apiKey).toBe('[REDACTED_CREDENTIAL]')
      expect(sanitized.user.nested.password).toBe('[REDACTED_CREDENTIAL]')
      expect(sanitized.user.nested.cardNumber).toBe('[PROTECTED_CARD_NUMBER]')
      expect(sanitized.user.name).toBe('Alice')
      expect(sanitized.title).toBe('Dashboard')
      expect(sanitized.logs[0]).toBe('User cookie is ""')
    })
  })

  describe('isPasswordField & sanitizeFormInputs', () => {
    it('should identify password input types and autocomplete attributes', () => {
      expect(isPasswordField({ type: 'password' })).toBe(true)
      expect(isPasswordField({ type: 'text', autocomplete: 'current-password' })).toBe(true)
      expect(isPasswordField({ type: 'text', name: 'user_password' })).toBe(true)
      expect(isPasswordField({ type: 'text', id: 'txtPassword' })).toBe(true)
      expect(isPasswordField({ type: 'text', name: 'username' })).toBe(false)
    })

    it('should enforce write-only rule by masking password values', () => {
      const formInputs = [
        { type: 'text', name: 'username', value: 'alice_dev' },
        { type: 'password', name: 'password', value: 'secret123456' },
      ]

      const sanitized = sanitizeFormInputs(formInputs)

      expect(sanitized[0].value).toBe('alice_dev')
      expect(sanitized[1].value).toBe('[PROTECTED_PASSWORD_INPUT]')
    })
  })
})
