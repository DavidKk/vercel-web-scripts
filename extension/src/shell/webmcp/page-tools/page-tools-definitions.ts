import type { VwsWebMcpToolInput } from '@shared/webmcp/types'

import type { PageControllerAdapter } from './page-controller-adapter'
import {
  clipboardCopy,
  consoleErrorWatch,
  domBatchActions,
  domExtractTable,
  domFind,
  domGetText,
  domHighlight,
  domHover,
  domMutationWatch,
  domWaitFor,
  formSelect,
  iframeProbe,
  keyboardPress,
  mediaControl,
  pageStorageRead,
  popupDetect,
  popupDismiss,
} from './page-tools-dom'

function resolveDoc(adapter: PageControllerAdapter): Document {
  return adapter.getDocument?.() ?? document
}

type PageToolDefinition = Omit<VwsWebMcpToolInput, 'execute'> & {
  localName: string
  execute: (adapter: PageControllerAdapter, input: Record<string, unknown>) => unknown | Promise<unknown>
}

function asIndex(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return null
  }
  return value
}

/**
 * Builtin page tool definitions (localName only; canonical prefix applied at register).
 */
export function getPageToolDefinitions(): PageToolDefinition[] {
  return [
    {
      localName: 'snapshot',
      name: 'snapshot',
      description:
        'Return a compact interactive DOM text map with element indices (links, buttons, inputs). Use for UI structure, visible controls, and before click/fill. Not for document.title alone — use page_meta for that.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          viewportOnly: {
            type: 'boolean',
            description: 'Reserved; currently ignored — full-page interactive map is always returned.',
          },
        },
      },
      execute: (adapter, input) => {
        void input.viewportOnly
        return adapter.snapshot()
      },
    },
    {
      localName: 'outline',
      name: 'outline',
      description:
        'Return page headings (h1–h6 / role=heading) as markdown plus structured headings[] and h1Count. Use for questions about H1/H2 text, heading counts, or section titles. Prefer this over page_meta for heading content.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {},
      },
      execute: (adapter) => adapter.outline(),
    },
    {
      localName: 'page_meta',
      name: 'page_meta',
      description:
        'Return only URL, document.title, and visibilityState. Does NOT include headings, H1 text, body copy, or UI elements — use outline for headings and snapshot for interactive UI.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {},
      },
      execute: (adapter) => adapter.pageMeta(),
    },
    {
      localName: 'click',
      name: 'click',
      description: 'Click an interactive element by index from the latest snapshot.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        required: ['index'],
        properties: {
          index: { type: 'integer', minimum: 0 },
        },
      },
      execute: (adapter, input) => {
        const index = asIndex(input.index)
        if (index == null) {
          return { ok: false, error: 'index_out_of_range', message: 'index must be a non-negative integer' }
        }
        return adapter.click(index)
      },
    },
    {
      localName: 'fill',
      name: 'fill',
      description: 'Type text into an element by snapshot index.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        required: ['index', 'text'],
        properties: {
          index: { type: 'integer', minimum: 0 },
          text: { type: 'string', maxLength: 8000 },
          clear: { type: 'boolean' },
        },
      },
      execute: (adapter, input) => {
        const index = asIndex(input.index)
        if (index == null) {
          return { ok: false, error: 'index_out_of_range', message: 'index must be a non-negative integer' }
        }
        if (typeof input.text !== 'string') {
          return { ok: false, error: 'action_failed', message: 'text must be a string' }
        }
        return adapter.fill(index, input.text, input.clear !== false)
      },
    },
    {
      localName: 'scroll',
      name: 'scroll',
      description: 'Scroll the page or an indexed element.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          down: { type: 'boolean' },
          numPages: { type: 'number', minimum: 0.1, maximum: 10 },
          index: { type: 'integer', minimum: 0 },
        },
      },
      execute: (adapter, input) => {
        const index = input.index === undefined ? undefined : asIndex(input.index)
        if (input.index !== undefined && index == null) {
          return { ok: false, error: 'index_out_of_range', message: 'index must be a non-negative integer' }
        }
        const numPages = typeof input.numPages === 'number' ? input.numPages : 1
        return adapter.scroll({
          down: input.down !== false,
          numPages,
          index: index ?? undefined,
        })
      },
    },
    {
      localName: 'dom_find',
      name: 'dom_find',
      description: 'Find visible DOM elements by CSS selector, text, role, aria-label, or placeholder.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          text: { type: 'string' },
          role: { type: 'string' },
          label: { type: 'string' },
          placeholder: { type: 'string' },
          visibleOnly: { type: 'boolean' },
          limit: { type: 'integer', minimum: 1, maximum: 20 },
        },
      },
      execute: (adapter, input) => domFind(resolveDoc(adapter), input as Parameters<typeof domFind>[1]),
    },
    {
      localName: 'dom_get_text',
      name: 'dom_get_text',
      description: 'Read visible text, non-password input value, and safe attributes of a matched element.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          text: { type: 'string' },
          includeAttributes: { type: 'boolean' },
        },
      },
      execute: (adapter, input) => domGetText(resolveDoc(adapter), input as Parameters<typeof domGetText>[1]),
    },
    {
      localName: 'popup_detect',
      name: 'popup_detect',
      description: 'Detect visible modals, dialogs, cookie banners, or overlays and candidate safe close buttons.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {} },
      execute: (adapter) => popupDetect(resolveDoc(adapter)),
    },
    {
      localName: 'popup_dismiss',
      name: 'popup_dismiss',
      description: 'Click the safest verified close/dismiss button on an active popup/modal/banner. Refuses destructive or payment buttons.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          popupIndex: { type: 'integer', minimum: 0 },
          label: { type: 'string' },
        },
      },
      execute: (adapter, input) => popupDismiss(resolveDoc(adapter), input as Parameters<typeof popupDismiss>[1]),
    },
    {
      localName: 'dom_wait_for',
      name: 'dom_wait_for',
      description: 'Wait until a CSS selector or visible text appears or disappears (bounded timeout up to 10s).',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          text: { type: 'string' },
          state: { type: 'string', enum: ['visible', 'hidden'] },
          timeoutMs: { type: 'integer', minimum: 100, maximum: 10000 },
        },
      },
      execute: (adapter, input) => domWaitFor(resolveDoc(adapter), input as Parameters<typeof domWaitFor>[1]),
    },
    {
      localName: 'dom_highlight',
      name: 'dom_highlight',
      description: 'Temporarily outline matching DOM element(s) so the user can visually confirm them.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          text: { type: 'string' },
          durationMs: { type: 'integer', minimum: 300, maximum: 10000 },
        },
      },
      execute: (adapter, input) => domHighlight(resolveDoc(adapter), input as Parameters<typeof domHighlight>[1]),
    },
    {
      localName: 'form_select',
      name: 'form_select',
      description: 'Select an option in a native <select> control by value or visible label.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          text: { type: 'string' },
          value: { type: 'string' },
          label: { type: 'string' },
        },
      },
      execute: (adapter, input) => formSelect(resolveDoc(adapter), input as Parameters<typeof formSelect>[1]),
    },
    {
      localName: 'keyboard_press',
      name: 'keyboard_press',
      description: 'Dispatch a safe navigation key (Escape, Enter, Tab, Arrow*, Space, Backspace) to an element.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        required: ['key'],
        properties: {
          key: { type: 'string' },
          selector: { type: 'string' },
        },
      },
      execute: (adapter, input) => keyboardPress(resolveDoc(adapter), input as Parameters<typeof keyboardPress>[1]),
    },
    {
      localName: 'clipboard_copy',
      name: 'clipboard_copy',
      description: 'Copy explicit non-sensitive text to the clipboard (blocks potential secrets).',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        required: ['text'],
        properties: { text: { type: 'string', maxLength: 8000 } },
      },
      execute: (adapter, input) => clipboardCopy(resolveDoc(adapter), input as Parameters<typeof clipboardCopy>[1]),
    },
    {
      localName: 'dom_extract_table',
      name: 'dom_extract_table',
      description: 'Extract headers and rows from a visible HTML <table> as structured JSON.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          maxRows: { type: 'integer', minimum: 1, maximum: 40 },
        },
      },
      execute: (adapter, input) => domExtractTable(resolveDoc(adapter), input as Parameters<typeof domExtractTable>[1]),
    },
    {
      localName: 'dom_hover',
      name: 'dom_hover',
      description: 'Trigger hover/mouseover events on a matched element to reveal menus or tooltips.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          text: { type: 'string' },
        },
      },
      execute: (adapter, input) => domHover(resolveDoc(adapter), input as Parameters<typeof domHover>[1]),
    },
    {
      localName: 'media_control',
      name: 'media_control',
      description: 'Inspect or control visible <video>/<audio> elements (status, play, pause, mute, unmute, seek).',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['status', 'play', 'pause', 'mute', 'unmute', 'seek'] },
          seconds: { type: 'number', minimum: 0 },
          index: { type: 'integer', minimum: 0 },
        },
      },
      execute: (adapter, input) => mediaControl(resolveDoc(adapter), input as Parameters<typeof mediaControl>[1]),
    },
    {
      localName: 'page_storage_read',
      name: 'page_storage_read',
      description: 'Read non-sensitive localStorage/sessionStorage keys with automatic secret redaction.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          area: { type: 'string', enum: ['local', 'session'] },
          prefix: { type: 'string' },
        },
      },
      execute: (adapter, input) => pageStorageRead(resolveDoc(adapter), input as Parameters<typeof pageStorageRead>[1]),
    },
    {
      localName: 'dom_batch_actions',
      name: 'dom_batch_actions',
      description: 'Execute up to 10 sequential atomic DOM actions (wait, click, select, press, hover, popup_dismiss) stopping on first error.',
      annotations: { readOnlyHint: false },
      inputSchema: {
        type: 'object',
        required: ['steps'],
        properties: {
          steps: {
            type: 'array',
            maxItems: 10,
            items: {
              type: 'object',
              required: ['action'],
              properties: {
                action: { type: 'string', enum: ['wait', 'click', 'select', 'press', 'hover', 'popup_dismiss'] },
                selector: { type: 'string' },
                text: { type: 'string' },
                value: { type: 'string' },
                label: { type: 'string' },
                key: { type: 'string' },
                timeoutMs: { type: 'integer' },
              },
            },
          },
        },
      },
      execute: (adapter, input) => domBatchActions(resolveDoc(adapter), input as Parameters<typeof domBatchActions>[1]),
    },
    {
      localName: 'iframe_probe',
      name: 'iframe_probe',
      description: 'Inspect iframe elements on the page, reporting same-origin accessibility and cross-origin boundaries.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {} },
      execute: (adapter) => iframeProbe(resolveDoc(adapter)),
    },
    {
      localName: 'console_error_watch',
      name: 'console_error_watch',
      description: 'Install passive error listener (idempotent) and return redacted recent runtime error/rejection entries.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {} },
      execute: (adapter) => consoleErrorWatch(resolveDoc(adapter)),
    },
    {
      localName: 'dom_mutation_watch',
      name: 'dom_mutation_watch',
      description: 'Start, poll, or stop a bounded MutationObserver (max 30s) watching newly added DOM nodes matching selector/text.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['start', 'poll', 'stop'] },
          selector: { type: 'string' },
          text: { type: 'string' },
          ttlMs: { type: 'integer', minimum: 1000, maximum: 30000 },
        },
      },
      execute: (adapter, input) => domMutationWatch(resolveDoc(adapter), input as Parameters<typeof domMutationWatch>[1]),
    },
  ]
}
