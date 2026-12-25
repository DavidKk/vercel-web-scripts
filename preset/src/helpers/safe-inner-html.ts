import { clearElementChildren, isTrustedTypesHtmlError, parseSafeHtmlFragment, setSafeInnerHtml } from '@shared/dom/safe-html'
import { applyMagkyShadowStyles } from '@shared/styles/injected-styles'

export { isTrustedTypesHtmlError }

/** CSS text stored on {@link mountUiTemplateShell} templates (not inlined as a `<style>` node). */
const TEMPLATE_STYLE_CONTENT = Symbol('vwsTemplateStyleContent')

function appendHtmlToFragment(fragment: DocumentFragment, html: string): void {
  const parsed = parseSafeHtmlFragment(html)
  while (parsed.firstChild) {
    fragment.appendChild(parsed.firstChild)
  }
}

/**
 * Clear element children without using `innerHTML = ''` (Trusted Types safe).
 * @param element Target element or shadow root
 */
export function GME_clearElement(element: Element | ShadowRoot): void {
  clearElementChildren(element)
}

/**
 * Assign HTML to an element or shadow root.
 * Uses `<template>` on normal pages; falls back to DOMParser or zero-sink DOM builder under strict Trusted Types.
 * @param element Target element or shadow root
 * @param html HTML string to assign
 */
export function GME_setInnerHTML(element: Element | ShadowRoot, html: string): void {
  setSafeInnerHtml(element, html)
}

type TemplateWithStyle = HTMLTemplateElement & { [TEMPLATE_STYLE_CONTENT]?: string }

function storeTemplateStyleContent(template: HTMLTemplateElement, styleContent: string): void {
  ;(template as TemplateWithStyle)[TEMPLATE_STYLE_CONTENT] = styleContent
}

function readTemplateStyleContent(template: HTMLTemplateElement): string | undefined {
  return (template as TemplateWithStyle)[TEMPLATE_STYLE_CONTENT]
}

/**
 * Apply component CSS to a shadow root. Prefer constructable stylesheets so strict page CSP
 * does not block preset UI on error pages (inline `<style>` is still subject to `style-src`).
 * @param shadowRoot Open shadow root for a preset UI custom element
 * @param cssText Bundled component stylesheet text
 */
export function applyShadowStyles(shadowRoot: ShadowRoot, cssText: string): void {
  applyMagkyShadowStyles(shadowRoot, cssText)
}

/**
 * Move a `<template>` element's contents into a shadow root or host without `innerHTML`.
 * When the template was created by {@link mountUiTemplateShell}, bundled CSS is applied via
 * {@link applyShadowStyles} instead of an inline `<style>` child.
 * @param target Shadow root or element to receive template children
 * @param template Template element created by {@link mountUiTemplateShell}
 */
export function adoptTemplateContent(target: Element | ShadowRoot, template: HTMLTemplateElement): void {
  while (target.firstChild) {
    target.removeChild(target.firstChild)
  }
  while (template.content.firstChild) {
    target.appendChild(template.content.firstChild)
  }

  const styleContent = readTemplateStyleContent(template)
  if (styleContent && target instanceof ShadowRoot) {
    target.adoptedStyleSheets = []
    applyShadowStyles(target, styleContent)
  }
}

/**
 * Mount the standard preset UI template shell used by custom elements.
 * @param container Host custom element
 * @param styleContent CSS for the shadow template
 * @param htmlContent Inner HTML for the shadow template
 */
export function mountUiTemplateShell(container: HTMLElement, styleContent: string, htmlContent: string): void {
  const template = document.createElement('template')
  storeTemplateStyleContent(template, styleContent)
  appendHtmlToFragment(template.content, htmlContent)
  container.appendChild(template)
}
