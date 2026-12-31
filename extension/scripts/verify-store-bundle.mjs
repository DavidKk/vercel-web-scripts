#!/usr/bin/env node
/**
 * Static compliance audit for Chrome Web Store production builds (`VITE_EXT_ENV=prod`).
 * Ensures zero sourcemaps, zero debug panel tags/strings, zero DNR permissions,
 * zero ONNX WASM blobs, zero localhost default URLs, and zero `eval(` calls in dist JS.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createScriptLogger } from './logger.mjs'

const log = createScriptLogger('verify-store-bundle')
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(__dirname, '../dist-store')

if (!existsSync(distDir)) {
  log.error(`Missing ${distDir}. Run pnpm run build:extension:store first.`)
  process.exit(1)
}

const errors = []

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) {
      out.push(...walk(full))
    } else {
      out.push(full)
    }
  }
  return out
}

const allFiles = walk(distDir)
for (const file of allFiles) {
  const rel = path.relative(distDir, file)
  if (rel.endsWith('.map')) {
    errors.push(`Source map leaked into store dist: ${rel}`)
  }
  if (/ort-wasm.*\.wasm$/i.test(rel)) {
    errors.push(`ONNX WASM leaked into store dist: ${rel}`)
  }
  if (/strip-csp-rules/i.test(rel)) {
    errors.push(`Legacy CSP DNR file leaked into store dist: ${rel}`)
  }
  if (rel === 'rules.html' || rel === 'scripts.html' || rel === 'servers.html') {
    errors.push(`Legacy redirect HTML leaked into store dist: ${rel}`)
  }
  if (rel.endsWith('.html')) {
    const html = readFileSync(file, 'utf8')
    const inlineScripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].filter((m) => m[1].trim().length > 0)
    if (inlineScripts.length > 0) {
      errors.push(`Inline <script> violates MV3 CSP in store HTML: ${rel}`)
    }
  }
}

const popupHtmlPath = path.join(distDir, 'popup.html')
if (existsSync(popupHtmlPath)) {
  const popupHtml = readFileSync(popupHtmlPath, 'utf8')
  if (popupHtml.includes('data-action="update"') || popupHtml.includes('data-ref="extension-update"')) {
    errors.push('OTA runtime/extension-zip update controls leaked into store popup.html')
  }
}

const adminHtmlPath = path.join(distDir, 'admin.html')
if (existsSync(adminHtmlPath)) {
  const adminHtml = readFileSync(adminHtmlPath, 'utf8')
  if (adminHtml.includes('data-subview="embedding"') || adminHtml.includes('data-value="browser-local"')) {
    errors.push('Unsupported local ONNX/WebGPU UI leaked into store admin.html')
  }
}

const manifestPath = path.join(distDir, 'manifest.json')
if (!existsSync(manifestPath)) {
  errors.push('Missing dist/manifest.json')
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const perms = Array.isArray(manifest.permissions) ? manifest.permissions : []
  for (const forbidden of ['declarativeNetRequest', 'declarativeNetRequestWithHostAccess']) {
    if (perms.includes(forbidden)) {
      errors.push(`Forbidden permission in store manifest: ${forbidden}`)
    }
  }
  const csp = manifest.content_security_policy?.extension_pages ?? ''
  if (csp.includes('wasm-unsafe-eval')) {
    errors.push('Store manifest CSP should not include wasm-unsafe-eval')
  }
  if (!manifest.default_locale) {
    errors.push('Store manifest must set default_locale for _locales i18n')
  }
}

const REQUIRED_STORE_LOCALES = ['en', 'zh_CN', 'zh_TW', 'ja', 'ko', 'de', 'es', 'fr', 'pt_BR', 'ru']
for (const locale of REQUIRED_STORE_LOCALES) {
  const msgPath = path.join(distDir, '_locales', locale, 'messages.json')
  if (!existsSync(msgPath)) {
    errors.push(`Missing locale file in store dist: _locales/${locale}/messages.json`)
    continue
  }
  const parsed = JSON.parse(readFileSync(msgPath, 'utf8'))
  const desc = parsed?.extDescription?.message ?? ''
  if (!desc || desc.length > 132) {
    errors.push(`_locales/${locale}/messages.json extDescription must be 1..132 chars (got ${desc.length})`)
  }
}

const requiredEntryJs = ['background.js', 'popup.js', 'admin.js', 'sidepanel.js', 'content-bridge.js', 'page-launcher.js', 'page-tools-main.js', 'preset.js', 'preset-ui.js']
for (const name of requiredEntryJs) {
  if (!existsSync(path.join(distDir, name))) {
    errors.push(`Missing extension entry bundle: ${name}`)
  }
}

const allDistJs = allFiles.filter((file) => file.endsWith('.js'))
const forbiddenPatterns = [
  { label: 'Debug panel reference', regex: /\bmm-(?:scripts|logs|permissions|models|sidepanel)-debug-panel\b/ },
  { label: 'Default localhost:7272 URL', regex: /http:\/\/localhost:7272/ },
  { label: 'eval() call', regex: /\beval\s*\(/ },
  { label: 'new Function() call', regex: /\bnew\s+Function\b/ },
  { label: 'page_execute_script reference', regex: /\bpage_execute_script\b/ },
  { label: 'MAGICKMONKEY_RUN_PAGE_SANDBOX reference', regex: /\bMAGICKMONKEY_RUN_PAGE_SANDBOX\b/ },
  { label: 'declarativeNetRequest reference', regex: /\bdeclarativeNetRequest\b/ },
  { label: 'Missing local ONNX worker reference', regex: /\b(?:local-llm|capability-embedding)\.worker\.js\b/ },
]

for (const file of allDistJs) {
  const rel = path.relative(distDir, file)
  const code = readFileSync(file, 'utf8')
  for (const check of forbiddenPatterns) {
    if (check.regex.test(code)) {
      errors.push(`${check.label} leaked into store bundle: ${rel}`)
    }
  }
  if (rel === 'preset.js' && /\/preset-ui\.js/.test(code)) {
    errors.push('Remote preset-ui.js fetch path leaked into store preset.js')
  }
  if (rel === 'background.js' && (/preset-core:fetch:/.test(code) || /preset-core:hash-mismatch/.test(code))) {
    errors.push('Remote preset-core OTA fetch path leaked into store background.js')
  }
}

if (errors.length > 0) {
  for (const err of errors) {
    log.error(err)
  }
  process.exit(1)
}

log.info('Store bundle audit passed — clean for Chrome Web Store packaging.')
