/**
 * @jest-environment jsdom
 */

/**
 * Unit tests for in-page live sandbox runner and DOM restoration.
 */

import { executeInPageSandbox, undoSandboxModifications, VWS_AGENT_ELEMENT_ATTR } from '@/preset/src/ui/agent-pill/live-code-runner'

describe('live-code-runner', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"><h1>Original App</h1></div>'
    // Ensure document.cookie is set in jsdom
    try {
      document.cookie = 'auth_token=super_secret_cookie_token_123'
    } catch {
      // ignore
    }
  })

  it('should prevent access to document.cookie inside sandbox execution', async () => {
    const code = `
      const cookieVal = document.cookie;
      return { cookie: cookieVal };
    `
    const result = await executeInPageSandbox(code, document)

    expect(result.ok).toBe(true)
    const payload = result.result as { cookie: string }
    expect(payload.cookie).not.toContain('super_secret_cookie_token_123')
    expect(payload.cookie).toBe('[MASKED_CREDENTIAL]')
  })

  it('should capture, redact, and return console logs and return value', async () => {
    const code = `
      console.log("Card is: 4532-1234-5678-9012");
      console.warn("Auth token: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c");
      return { status: "success", count: 42 };
    `
    const result = await executeInPageSandbox(code, document)

    expect(result.ok).toBe(true)
    expect(result.logs[0]).toContain('[PROTECTED_CARD_NUMBER]')
    expect(result.logs[1]).toContain('[MASKED_JWT_TOKEN]')
    expect(result.result).toEqual({ status: 'success', count: 42 })
  })

  it('should track DOM elements created inside sandbox and support undo', async () => {
    const code = `
      const banner = document.createElement('div');
      banner.id = 'agent-banner';
      banner.textContent = 'Temporary Agent Banner';
      document.getElementById('app').appendChild(banner);
      return { bannerId: banner.id };
    `
    const result = await executeInPageSandbox(code, document)

    expect(result.ok).toBe(true)
    expect(result.modifiedCount).toBe(1)

    const banner = document.getElementById('agent-banner')
    expect(banner).not.toBeNull()
    expect(banner?.getAttribute(VWS_AGENT_ELEMENT_ATTR)).toBe('true')

    // Undo modifications
    const undoneCount = undoSandboxModifications(document)
    expect(undoneCount).toBe(1)
    expect(document.getElementById('agent-banner')).toBeNull()
    expect(document.getElementById('app')?.textContent).toBe('Original App')
  })

  it('should catch runtime errors gracefully and return error details', async () => {
    const code = `
      throw new Error("Syntax or runtime error in script");
    `
    const result = await executeInPageSandbox(code, document)

    expect(result.ok).toBe(false)
    expect(result.error).toContain('Syntax or runtime error in script')
  })
})
