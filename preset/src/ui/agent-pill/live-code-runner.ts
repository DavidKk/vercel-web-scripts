/**
 * Sandboxed in-page JavaScript execution runner with document.cookie masking and DOM tracking.
 */

import { sanitizePageObservation, sanitizeString } from '@shared/agent/sensitive-filter'

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

export const MAGKY_AGENT_ELEMENT_ATTR = 'data-magky-agent-element'
export const VWS_AGENT_ELEMENT_ATTR = MAGKY_AGENT_ELEMENT_ATTR
const LEGACY_AGENT_ELEMENT_ATTR = 'data-vws-agent-element'

export interface SandboxExecutionResult {
  ok: boolean
  result?: unknown
  logs: string[]
  error?: string
  modifiedCount?: number
}

/**
 * Execute dynamic JavaScript code safely within the current page context.
 * Masks document.cookie, tracks created DOM elements, and sanitizes return values.
 * @param code JavaScript code string to execute
 * @param doc Document instance, defaults to global document
 * @returns Execution result with sanitized output, logs, and modified element count
 */
export async function executeInPageSandbox(code: string, doc: Document = document): Promise<SandboxExecutionResult> {
  if (IS_STORE_BUILD) {
    return {
      ok: false,
      logs: [],
      error: 'Direct ad-hoc JavaScript execution is disabled in the store build. Save the snippet as a userscript to run it via Chrome User Scripts.',
    }
  }
  const logs: string[] = []
  let modifiedCount = 0

  const customConsole = {
    log: (...args: unknown[]): void => {
      logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '))
    },
    info: (...args: unknown[]): void => {
      logs.push('[INFO] ' + args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '))
    },
    warn: (...args: unknown[]): void => {
      logs.push('[WARN] ' + args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '))
    },
    error: (...args: unknown[]): void => {
      logs.push('[ERROR] ' + args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '))
    },
  }

  const proxiedDocument = new Proxy(doc, {
    get(target, prop, receiver) {
      if (prop === 'cookie') {
        return ''
      }
      if (prop === 'createElement') {
        return function (tagName: string, options?: ElementCreationOptions): HTMLElement {
          const el = target.createElement(tagName, options)
          el.setAttribute(VWS_AGENT_ELEMENT_ATTR, 'true')
          modifiedCount++
          return el
        }
      }
      const val = Reflect.get(target, prop, receiver)
      return typeof val === 'function' ? val.bind(target) : val
    },
    set(target, prop, value, receiver) {
      if (prop === 'cookie') {
        // Disallow setting document.cookie from live agent runner
        return true
      }
      return Reflect.set(target, prop, value, receiver)
    },
  })

  try {
    const sandboxFn = new Function(
      'console',
      'document',
      `
      return (async function() {
        ${code}
      })();
    `
    )

    const rawResult = await sandboxFn(customConsole, proxiedDocument)
    const sanitizedResult = sanitizePageObservation(rawResult)
    const sanitizedLogs = logs.map(sanitizeString)

    return {
      ok: true,
      result: sanitizedResult,
      logs: sanitizedLogs,
      modifiedCount,
    }
  } catch (err) {
    const sanitizedLogs = logs.map(sanitizeString)
    return {
      ok: false,
      logs: sanitizedLogs,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * Remove all DOM elements inserted or tagged during agent live sandbox executions.
 * Restores original page DOM without full page refresh.
 * @param doc Document instance, defaults to global document
 * @returns Number of removed elements
 */
export function undoSandboxModifications(doc: Document = document): number {
  const elements = doc.querySelectorAll(`[${MAGKY_AGENT_ELEMENT_ATTR}="true"], [${LEGACY_AGENT_ELEMENT_ATTR}="true"]`)
  const count = elements.length
  elements.forEach((el) => el.remove())
  return count
}
