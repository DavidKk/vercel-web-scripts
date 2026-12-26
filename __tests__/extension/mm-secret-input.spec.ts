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

  it('should merge trailing action buttons and eye toggle in mm-input-combobox mode and support setEditableValue', () => {
    const el = document.createElement('mm-secret-input') as MmSecretInput
    el.className = 'mm-input-combobox'
    el.innerHTML = `
      <div class="mm-input-trailing-group">
        <span class="mm-input-inline-divider" aria-hidden="true"></span>
        <button type="submit" class="mm-input-inline-btn mm-input-inline-btn--accent" data-ref="unlock-btn">Unlock</button>
      </div>
    `
    document.body.append(el)

    expect(el.classList.contains('mm-input-combobox')).toBe(true)
    const group = el.querySelector<HTMLElement>('.mm-input-trailing-group')!
    expect(group).not.toBeNull()

    const eyeBtn = group.querySelector<HTMLButtonElement>('.mm-secret-eye-btn')!
    const unlockBtn = group.querySelector<HTMLButtonElement>('[data-ref="unlock-btn"]')!
    expect(eyeBtn).not.toBeNull()
    expect(eyeBtn.classList.contains('mm-input-inline-chevron')).toBe(true)
    expect(eyeBtn.classList.contains('hidden')).toBe(true)
    expect(unlockBtn.textContent).toBe('Unlock')

    el.setEditableValue('my-master-passphrase')
    const input = el.querySelector<HTMLInputElement>('input.mm-secret-input-field')!
    expect(input.value).toBe('my-master-passphrase')
    expect(el.getRawValue()).toBe('my-master-passphrase')
    expect(eyeBtn.classList.contains('hidden')).toBe(false)
    expect((input.style as CSSStyleDeclaration & { webkitTextSecurity?: string }).webkitTextSecurity).toBe('disc')

    eyeBtn.click()
    expect((input.style as CSSStyleDeclaration & { webkitTextSecurity?: string }).webkitTextSecurity).toBe('none')

    el.reset(false)
    expect(input.value).toBe('')
    expect(el.getRawValue()).toBe('')
    expect(eyeBtn.classList.contains('hidden')).toBe(true)
    el.remove()
  })

  it('should sync placeholder property and attribute updates to inner input for i18n autoLocalize', () => {
    const el = document.createElement('mm-secret-input') as MmSecretInput
    el.setAttribute('placeholder', 'Enter Master Passphrase')
    document.body.append(el)

    const input = el.querySelector<HTMLInputElement>('input.mm-secret-input-field')!
    expect(input.placeholder).toBe('Enter Master Passphrase')

    el.placeholder = '输入主口令'
    expect(el.getAttribute('placeholder')).toBe('输入主口令')
    expect(input.placeholder).toBe('输入主口令')

    el.setAttribute('placeholder', 'Re-enter Master Passphrase')
    expect(input.placeholder).toBe('Re-enter Master Passphrase')
    el.remove()
  })
})
