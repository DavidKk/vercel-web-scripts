#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * i18n completeness & untranslated-value checker (modeled after YGGIT).
 *
 * Checks every locale declared in `shared/i18n/locales.ts`:
 *   1. Distinct message bundle exists (catches silent aliasing to `en` or `zh`).
 *   2. Exact leaf key parity with `en` (reports missing & extra keys).
 *   3. Non-empty string values and matching `{placeholder}` tokens.
 *   4. Suspiciously untranslated values (`value.trim() === enValue.trim()`),
 *      ignoring brand names, acronyms, URLs, and code identifiers.
 *
 * Usage:
 *   node scripts/check-i18n.mjs          # exits 1 on key/placeholder/empty/alias errors
 *   node scripts/check-i18n.mjs --strict # also exits 1 if any untranslated values exist
 */

import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const STRICT = process.argv.includes('--strict')

const ALLOW_SAME_AS_EN_PATTERNS = [
  'API(\\s+Key)?',
  'Base\\s+URL',
  'URL|URI|ID|OK|JSON|YAML|CSS|HTML|DOM|JS|TS',
  'MCP|WebMCP|SDK|CLI|LLM|ONNX|WASM|WebGPU|INT8|OTA',
  'SSO|PKCE|OAuth|Git|GitHub|Vercel|Turso',
  'Magky|MagickMonkey|Kiki|Signet(\\s+(SSO|sub))?',
  'CPA|Magpie|Ollama|DeepSeek|OpenAI|Claude|Gemini',
  'Embedding|Agents?(\\s+Skills?)?|Skills?|Scripts?',
  'Token|Cron|SSE|HTTP|HTTPS|CN|Default',
  'Debug|Info|Warn|Error|Trace',
  'v?\\d[\\d.\\s/A-Za-z-]*',
  'https?:\\/\\/\\S+',
  '\\*:\\/\\/\\S+',
  'sk-[.\\s]*',
  '[^\\p{L}]+',
]
const ALLOW_SAME_AS_EN_RE = new RegExp(`^(${ALLOW_SAME_AS_EN_PATTERNS.join('|')})$`, 'iu')

function loadTsModule(filePath, cache = new Map()) {
  const resolved = resolveTsFile(filePath)
  if (cache.has(resolved)) return cache.get(resolved)

  const source = fs.readFileSync(resolved, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    fileName: resolved,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  })

  const mod = { exports: {} }
  cache.set(resolved, mod.exports)

  const localRequire = (specifier) => {
    if (specifier.startsWith('.')) {
      return loadTsModule(path.resolve(path.dirname(resolved), specifier), cache)
    }
    return require(specifier)
  }

  const wrapper = vm.runInThisContext(`(function(exports, require, module, __filename, __dirname) {\n${outputText}\n})`, {
    filename: resolved,
  })
  wrapper(mod.exports, localRequire, mod, resolved, path.dirname(resolved))
  cache.set(resolved, mod.exports)
  return mod.exports
}

function resolveTsFile(base) {
  const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c
  }
  throw new Error(`Cannot resolve TypeScript module: ${base}`)
}

function collectLeafEntries(node, prefix = '', out = new Map()) {
  if (node == null || typeof node !== 'object' || Array.isArray(node)) {
    out.set(prefix, node)
    return out
  }
  for (const [key, value] of Object.entries(node)) {
    const next = prefix ? `${prefix}.${key}` : key
    if (value != null && typeof value === 'object' && !Array.isArray(value)) {
      collectLeafEntries(value, next, out)
    } else {
      out.set(next, value)
    }
  }
  return out
}

function extractPlaceholders(value) {
  const matches = value.match(/\{(\w+)\}/g) ?? []
  return [...new Set(matches)].sort()
}

const { LOCALES } = loadTsModule(path.join(ROOT, 'shared/i18n/locales.ts'))
const { MESSAGES } = loadTsModule(path.join(ROOT, 'shared/i18n/messages/index.ts'))

const enEntries = collectLeafEntries(MESSAGES.en)
const zhEntries = collectLeafEntries(MESSAGES.zh)
const enKeys = [...enEntries.keys()].sort()

let hasHardErrors = false
let hasUntranslated = false

console.log(`i18n check — reference locale: en (${enKeys.length} keys), locales: ${LOCALES.join(', ')}\n`)

for (const locale of LOCALES) {
  const bundle = MESSAGES[locale]
  if (!bundle) {
    console.error(`[FAIL] ${locale}: missing from MESSAGES`)
    hasHardErrors = true
    continue
  }

  const isAliasedToEn = locale !== 'en' && bundle === MESSAGES.en
  const isAliasedToZh = locale !== 'zh' && bundle === MESSAGES.zh

  const entries = collectLeafEntries(bundle)
  const keys = [...entries.keys()].sort()
  const missingKeys = enKeys.filter((k) => !entries.has(k))
  const extraKeys = keys.filter((k) => !enEntries.has(k))
  const emptyKeys = []
  const placeholderMismatches = []
  const untranslatedKeys = []

  for (const key of enKeys) {
    const val = entries.get(key)
    const refVal = enEntries.get(key)
    if (typeof val !== 'string' || val.trim().length === 0) {
      emptyKeys.push(key)
      continue
    }
    if (typeof refVal === 'string') {
      const exp = extractPlaceholders(refVal)
      const act = extractPlaceholders(val)
      if (JSON.stringify(exp) !== JSON.stringify(act)) {
        placeholderMismatches.push({ key, exp, act })
      }
      if (locale !== 'en' && val.trim() === refVal.trim() && !ALLOW_SAME_AS_EN_RE.test(refVal.trim())) {
        untranslatedKeys.push(key)
      }
    }
  }

  const issues = []
  if (isAliasedToEn) {
    issues.push('ALIASED_TO_EN (no dedicated translation file)')
    hasHardErrors = true
  }
  if (isAliasedToZh) {
    issues.push('ALIASED_TO_ZH (no dedicated translation file)')
    hasHardErrors = true
  }
  if (missingKeys.length > 0) {
    issues.push(`missing=${missingKeys.length} (${missingKeys.slice(0, 5).join(', ')})`)
    hasHardErrors = true
  }
  if (extraKeys.length > 0) {
    issues.push(`extra=${extraKeys.length} (${extraKeys.slice(0, 5).join(', ')})`)
    hasHardErrors = true
  }
  if (emptyKeys.length > 0) {
    issues.push(`empty=${emptyKeys.length} (${emptyKeys.slice(0, 5).join(', ')})`)
    hasHardErrors = true
  }
  if (placeholderMismatches.length > 0) {
    issues.push(
      `placeholders=${placeholderMismatches.length} (${placeholderMismatches
        .slice(0, 3)
        .map((m) => m.key)
        .join(', ')})`
    )
    hasHardErrors = true
  }

  if (issues.length > 0) {
    console.log(`[FAIL] ${locale.padEnd(5)} — ${issues.join(' | ')}`)
  } else if (untranslatedKeys.length > 0 && locale !== 'en') {
    hasUntranslated = true
    const preview = untranslatedKeys.slice(0, 8).join(', ')
    const extra = untranslatedKeys.length > 8 ? ` (+${untranslatedKeys.length - 8} more)` : ''
    console.log(`[WARN] ${locale.padEnd(5)} — ${keys.length} keys ok | untranslated=${untranslatedKeys.length}: ${preview}${extra}`)
  } else {
    console.log(`[PASS] ${locale.padEnd(5)} — ${keys.length} keys ok`)
  }
}

console.log(`\nSummary: en=${enKeys.length}, zh=${zhEntries.size} keys.`)

if (hasHardErrors || (STRICT && hasUntranslated)) {
  process.exit(1)
}
