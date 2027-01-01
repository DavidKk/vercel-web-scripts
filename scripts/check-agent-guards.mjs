#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * Deterministic repository guard script (modeled after YGGIT).
 *
 * AI coding agents frequently skip reading `.ai/` or `SKILL.md` docs; these hard
 * checks enforce non-negotiable engineering & Agent safety rules in pre-commit and CI.
 *
 * Usage:
 *   node scripts/check-agent-guards.mjs
 *   pnpm run check:guards
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const IGNORE_DIRS = new Set(['node_modules', '.next', 'dist', 'coverage', '.git', 'test-results', '.playwright-mcp'])

const NATIVE_SELECT_ALLOWLIST = new Set(['extension/src/ui/permissions/mm-permissions-debug-panel.ts', 'extension/src/ui/models/mm-models-debug-panel.ts'])

const violations = []

function report(rule, relPath, line, message, doc) {
  violations.push({ rule, relPath, line, message, doc })
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walkFiles(full, exts, out)
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full)
    }
  }
  return out
}

function toRel(fullPath) {
  return path.relative(ROOT, fullPath).split(path.sep).join('/')
}

function checkRegexRule({ dirs, exts, regex, rule, message, doc, allowFile }) {
  for (const dir of dirs) {
    for (const file of walkFiles(path.join(ROOT, dir), exts)) {
      const rel = toRel(file)
      if (allowFile?.(rel)) continue
      const content = fs.readFileSync(file, 'utf8')
      const lines = content.split(/\r?\n/)
      lines.forEach((lineText, idx) => {
        if (regex.test(lineText)) {
          report(rule, rel, idx + 1, message, doc)
        }
      })
    }
  }
}

// 1. No keyword/regex-based user-intent classification
checkRegexRule({
  dirs: ['shared/agent', 'shared/skills', 'extension/src/ui/sidepanel', 'preset/src/ui/agent-pill'],
  exts: ['.ts', '.tsx'],
  regex: /\b(COMPLEX_PATTERNS|MULTI_STEP_PATTERNS)\b|自动点赞|自动回复/,
  rule: 'no-keyword-intent',
  message: 'Do not use hardcoded keyword/regex patterns to classify user intent.',
  doc: 'docs/architecture/engineering-standards.md',
  allowFile: (rel) => rel.includes('.spec.') || rel === 'shared/skills/presets.ts',
})

{
  const matcherFile = path.join(ROOT, 'shared/skills/matcher.ts')
  if (fs.existsSync(matcherFile)) {
    const content = fs.readFileSync(matcherFile, 'utf8')
    const matchFnStart = content.indexOf('export function matchSkillsForContext')
    if (matchFnStart >= 0) {
      const matchFnEnd = content.indexOf('export function buildSkillsSystemPrompt', matchFnStart)
      const matchFnBody = matchFnEnd >= 0 ? content.slice(matchFnStart, matchFnEnd) : content.slice(matchFnStart)
      if (/triggers\?\.keywords/.test(matchFnBody) || /queryLower\.includes/.test(matchFnBody)) {
        report(
          'no-keyword-intent',
          'shared/skills/matcher.ts',
          content.slice(0, matchFnStart).split(/\r?\n/).length,
          'matchSkillsForContext must not match user prompt intent via keywords or name substrings.',
          'docs/technical/skills-taxonomy.md'
        )
      }
    }
  }
}

// 2. No native browser dialogs (alert / confirm / prompt)
checkRegexRule({
  dirs: ['extension/src', 'preset/src', 'shared'],
  exts: ['.ts', '.tsx'],
  regex: /\bwindow\.(alert|confirm|prompt)\s*\(/,
  rule: 'no-native-dialog',
  message: 'Never call native window.alert/confirm/prompt; use showCustomConfirm or inline UI.',
  doc: 'docs/architecture/engineering-standards.md#3-ui-form-components-standards-zero-native-browser-ui',
  allowFile: (rel) => rel.includes('.spec.'),
})

// 3. No native <select> in extension production HTML/EJS/UI
checkRegexRule({
  dirs: ['extension/src/html', 'extension/src/ui'],
  exts: ['.html', '.ejs', '.ts'],
  regex: /<select\b/i,
  rule: 'no-native-select',
  message: 'Never use native <select>; use <mm-select> or <mm-search-select>.',
  doc: 'docs/architecture/engineering-standards.md#3-ui-form-components-standards-zero-native-browser-ui',
  allowFile: (rel) => rel.includes('.spec.') || NATIVE_SELECT_ALLOWLIST.has(rel),
})

// 4. No hardcoded site-specific domain sniffers in extension shell/bridge
checkRegexRule({
  dirs: ['extension/src/shell', 'extension/src/bridge'],
  exts: ['.ts'],
  regex: /\b(youtube\.com|bilibili\.com|douyin\.com|tiktok\.com)\b/i,
  rule: 'no-domain-sniffer',
  message: 'Do not hardcode site-specific domain sniffers in extension core; use Pattern 3 probe scripts.',
  doc: 'docs/technical/model-capability-tiers.md',
  allowFile: (rel) => rel.includes('.spec.'),
})

// 4b. No legacy injected custom element / host names (<vercel-web-script-*>, <vws-agent-*>)
const LEGACY_INJECTED_TAG_REGEX = new RegExp(
  [
    '\\b(?:',
    'vercel-web-script-(?:notification|log-viewer|corner-widget|node-selector|marker-highlight-box|marker-label|command-palette)',
    '|vws-agent-(?:pill|drawer)',
    '|vws-permission-modal-host',
    '|vws-custom-confirm-host',
    ')\\b',
  ].join('')
)

checkRegexRule({
  dirs: ['preset/src', 'extension/src', 'shared', 'components', 'app'],
  exts: ['.ts', '.tsx', '.css', '.html', '.ejs'],
  regex: LEGACY_INJECTED_TAG_REGEX,
  rule: 'no-legacy-injected-tags',
  message: 'Use unified <magky-*> / #magky-* names for all injected elements and hosts.',
  doc: 'docs/technical/injected-ui-magky-branding-and-tailwind.md',
  allowFile: (rel) => rel.includes('.spec.') || rel === 'shared/agent/web-storage-client.ts',
})

// 4c. No raw .innerHTML = assignment in injected / shared UI (Trusted Types sink safety)
checkRegexRule({
  dirs: ['preset/src', 'shared', 'extension/src/bridge'],
  exts: ['.ts', '.tsx'],
  regex: /\.innerHTML\s*=/,
  rule: 'no-raw-innerhtml-sink',
  message: 'Do not assign .innerHTML directly in injected/shared UI; use setSafeInnerHtml / GME_setInnerHTML / replaceChildren.',
  doc: 'docs/technical/injected-ui-magky-branding-and-tailwind.md',
  allowFile: (rel) => rel.includes('.spec.') || rel === 'shared/dom/safe-html.ts',
})

// 5. Mandatory runtime Agent safety invariants
function assertFileContains(relPath, needles, rule, doc) {
  const full = path.join(ROOT, relPath)
  if (!fs.existsSync(full)) {
    report(rule, relPath, 1, `Expected file missing: ${relPath}`, doc)
    return
  }
  const content = fs.readFileSync(full, 'utf8')
  for (const needle of needles) {
    if (!content.includes(needle)) {
      report(rule, relPath, 1, `Missing required invariant "${needle}".`, doc)
    }
  }
}

assertFileContains(
  'components/agent/workspace-agent/WorkspaceAgentContext.tsx',
  ['DESTRUCTIVE_PAGE_TOOLS', 'showCustomConfirm', 'destructiveDeniedThisTurn', 'waitForRouteAndTools'],
  'agent-safety-invariant',
  'docs/technical/browser-agent-baseline-test-cases.md'
)

assertFileContains(
  'shared/skills/presets.ts',
  ['already_adapted', 'ext_scripts_list', 'GME_requestAgent', 'GME_reportProbeStatus'],
  'agent-safety-invariant',
  'docs/technical/browser-agent-baseline-test-cases.md'
)

assertFileContains(
  'preset/src/ui/agent-pill/agent-pill-element.ts',
  ['formatCompactToolSignature', "replace(/\\./g, '__')"],
  'agent-safety-invariant',
  'docs/technical/browser-agent-baseline-test-cases.md'
)

// Single-side Tailwind borders (`border-t/b/l/r/x/y` + `border-solid/dashed/dotted`) in preflight-disabled
// Extension / Shadow DOM templates MUST include `border-0` so UA default 3px `medium` borders never leak onto other sides.
for (const dir of ['shared', 'preset/src', 'extension/src']) {
  for (const file of walkFiles(path.join(ROOT, dir), ['.ts', '.tsx', '.ejs', '.html'])) {
    const rel = toRel(file)
    if (rel.includes('.spec.')) continue
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
    lines.forEach((lineText, idx) => {
      if (/\bborder-(?:solid|dashed|dotted)\b/.test(lineText) && /\bborder-[tblrxy](?:-\d+)?\b/.test(lineText) && !/\bborder-0\b/.test(lineText)) {
        report(
          'preflight-single-side-border',
          rel,
          idx + 1,
          'Single-side border with border-solid/dashed/dotted in preflight-disabled UI must include `border-0` (e.g. `border-0 border-b border-solid`).',
          'docs/technical/injected-ui-magky-branding-and-tailwind.md'
        )
      }
    })
  }
}

if (violations.length > 0) {
  console.error(`\n[check-agent-guards] FAILED with ${violations.length} violation(s):\n`)
  for (const v of violations) {
    console.error(`  - [${v.rule}] ${v.relPath}:${v.line}: ${v.message}`)
    console.error(`      Doc: ${v.doc}`)
  }
  console.error('')
  process.exit(1)
}

console.log('[check-agent-guards] OK — all deterministic agent & engineering guards passed.')
