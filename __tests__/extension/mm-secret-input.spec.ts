/**
 * @jest-environment jsdom
 */

import { MmSecretInput } from '@ext/ui/mm-form-components/mm-secret-input'

beforeAll(() => {
  if (!customElements.get('mm-secret-input')) {
    customElements.define('mm-secret-input', MmSecretInput)
  }
})

describe('mm-secret-input (YGGIT write-only secret input)', () => {
  it('shows fake mask dots with no eye button for pre-supplied value/default-value or saved secrets', () => {
    const el = document.createElement('mm-secret-input') as MmSecretInput
    el.setAttribute('value', 'sk-real-secret-value')
    el.setAttribute('default-value', 'sk-another-secret')
    document.body.append(el)

    const input = el.querySelector('input')!
    const eyeBtn = el.querySelector<HTMLButtonElement>('.mm-secret-eye-btn')!
    expect(input.type).toBe('text')
    expect(input.value).toBe('••••••••')
    expect(input.value).not.toContain('sk-real-secret-value')
    expect(eyeBtn.classList.contains('hidden')).toBe(true)
    expect(el.querySelector('.mm-secret-clear-btn')).toBeNull()
    expect(el.hasAttribute('value')).toBe(false)
    expect(el.hasAttribute('default-value')).toBe(false)
    expect(el.hasEffectiveValue()).toBe(true)
    expect(el.getPendingValue()).toBe('')
    el.remove()
  })

  it('switches to editable input with eye toggle when typing, then seals again after reset(true)', () => {
    const el = document.createElement('mm-secret-input') as MmSecretInput
    document.body.append(el)
    el.reset(true)

    const input = el.querySelector('input')!
    const eyeBtn = el.querySelector<HTMLButtonElement>('.mm-secret-eye-btn')!
    expect(input.value).toBe('••••••••')
    expect(eyeBtn.classList.contains('hidden')).toBe(true)

    input.dispatchEvent(new FocusEvent('focus'))
    expect(input.value).toBe('')
    expect(eyeBtn.classList.contains('hidden')).toBe(true)

    input.value = 'sk-new-key'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(eyeBtn.classList.contains('hidden')).toBe(false)
    expect(el.getPendingValue()).toBe('sk-new-key')

    eyeBtn.click()
    expect((input.style as CSSStyleDeclaration & { webkitTextSecurity?: string }).webkitTextSecurity).toBe('none')
    eyeBtn.click()
    expect((input.style as CSSStyleDeclaration & { webkitTextSecurity?: string }).webkitTextSecurity).toBe('disc')

    el.reset(true)
    expect(input.value).toBe('••••••••')
    expect(eyeBtn.classList.contains('hidden')).toBe(true)
    expect(el.getPendingValue()).toBe('')
    el.remove()
  })
})
