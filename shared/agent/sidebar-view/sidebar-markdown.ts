import DOMPurify from 'dompurify'
import { marked } from 'marked'

marked.setOptions({
  gfm: true,
  breaks: false,
})

function fallbackSanitizeMarkdownHtml(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|form|input|button)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|input|button)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(href|src)\s*=\s*(['"])\s*javascript:[^'"]*\2/gi, '$1=$2#$2')
}

/**
 * Convert Agent markdown to sanitized HTML for shared sidebar chat display.
 * @param markdown Raw model text (markdown)
 * @returns Safe HTML string
 */
export function renderAgentMarkdownToHtml(markdown: string): string {
  const source = String(markdown ?? '')
  if (!source.trim()) {
    return ''
  }

  const parsed = marked.parse(source, { async: false })
  const html = typeof parsed === 'string' ? parsed : String(parsed)
  try {
    return String(
      DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
        FORBID_ATTR: ['style'],
      })
    )
  } catch {
    // Under strict MAIN-world Trusted Types allowlists (e.g. YouTube), DOMPurify's internal
    // DOMParser / policy creation can throw; strip dangerous tags/attrs before zero-sink DOM render.
    return fallbackSanitizeMarkdownHtml(html)
  }
}
