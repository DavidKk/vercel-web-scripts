/**
 * @jest-environment jsdom
 */

/**
 * Unit tests for in-page quick answer card and code block detection.
 */

import { AgentQuickCardController } from '@/preset/src/ui/agent-pill/agent-quick-card'

describe('agent-quick-card', () => {
  let cardEl: HTMLElement
  let controller: AgentQuickCardController
  const onClose = jest.fn()
  const onMinimize = jest.fn()
  const onSaveScript = jest.fn()

  beforeEach(() => {
    document.body.innerHTML = `
      <div class="agent-quick-card hidden">
        <div class="quick-card-head">
          <div class="quick-card-title"><span>Kiki</span></div>
          <button data-action="close-card">Close</button>
          <button data-action="minimize-card">Min</button>
        </div>
        <div class="quick-card-body">
          <div class="quick-card-stream-text"></div>
          <div class="quick-card-status hidden">
            <span class="quick-card-spinner"></span>
            <span class="quick-card-status-text"></span>
          </div>
          <div class="live-code-box hidden">
            <pre class="live-code-content"></pre>
            <button data-action="run-code">Run</button>
            <button data-action="undo-code">Undo</button>
            <button data-action="save-code">Save</button>
          </div>
        </div>
      </div>
    `
    cardEl = document.querySelector('.agent-quick-card') as HTMLElement
    controller = new AgentQuickCardController(cardEl, {
      onClose,
      onMinimize,
      onSaveScript,
    })
    jest.clearAllMocks()
  })

  it('should toggle visibility between show and hide', () => {
    expect(controller.isVisible()).toBe(false)
    controller.show()
    expect(controller.isVisible()).toBe(true)
    controller.hide()
    expect(controller.isVisible()).toBe(false)
  })

  it('should stream text and detect embedded executable javascript blocks', () => {
    controller.show()
    const sampleStream = `Here is a script to remove ads:
\`\`\`javascript
const ads = document.querySelectorAll('.ad-banner');
ads.forEach(ad => ad.remove());
\`\`\`
Let me know if you need modifications.`

    controller.updateStream(sampleStream)

    const streamEl = cardEl.querySelector('.quick-card-stream-text')
    expect(streamEl?.textContent).toContain('Here is a script to remove ads:')
    expect(streamEl?.querySelector('pre code')?.textContent).toContain("document.querySelectorAll('.ad-banner')")

    const codeBox = cardEl.querySelector('.live-code-box')
    expect(codeBox?.classList.contains('hidden')).toBe(false)

    const codePreview = cardEl.querySelector('.live-code-content')
    expect(codePreview?.textContent).toContain("document.querySelectorAll('.ad-banner')")
  })

  it('should trigger onSaveScript when save button is clicked with active code', () => {
    controller.updateStream(`\`\`\`js\nconsole.log("hello");\n\`\`\``)

    const saveBtn = cardEl.querySelector('[data-action="save-code"]') as HTMLButtonElement
    saveBtn.click()

    expect(onSaveScript).toHaveBeenCalledWith('console.log("hello");')
  })

  it('should render thinking status inside the content body rather than the title header', () => {
    controller.show()
    controller.setStatus('Thinking…')

    const headEl = cardEl.querySelector('.quick-card-head') as HTMLElement
    const bodyStatusEl = cardEl.querySelector('.quick-card-body .quick-card-status') as HTMLElement
    const bodyStatusTextEl = cardEl.querySelector('.quick-card-body .quick-card-status-text') as HTMLElement

    expect(headEl.textContent).not.toContain('Thinking…')
    expect(bodyStatusEl.classList.contains('hidden')).toBe(false)
    expect(bodyStatusTextEl.textContent).toBe('Thinking…')
    expect(controller.hasContent()).toBe(true)

    controller.setStatus('')
    expect(bodyStatusEl.classList.contains('hidden')).toBe(true)
  })
})
