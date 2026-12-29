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
const distDir = path.resolve(__dirname, '../dist')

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
}

const extensionEntryJs = ['background.js', 'popup.js', 'admin.js', 'sidepanel.js', 'content-bridge.js', 'page-launcher.js', 'page-tools-main.js']
for (const name of extensionEntryJs) {
  const file = path.join(distDir, name)
  if (!existsSync(file)) {
    errors.push(`Missing extension entry bundle: ${name}`)
    continue
  }
  const code = readFileSync(file, 'utf8')
  if (/\bmm-(?:scripts|logs|permissions|models|sidepanel)-debug-panel\b/.test(code)) {
    errors.push(`Debug panel leaked into store bundle: ${name}`)
  }
  if (code.includes('http://localhost:7272')) {
    errors.push(`Default localhost:7272 URL leaked into store bundle: ${name}`)
  }
  if (/\beval\s*\(/.test(code)) {
    errors.push(`eval() call found in store bundle: ${name}`)
  }
}

if (errors.length > 0) {
  for (const err of errors) {
    log.error(err)
  }
  process.exit(1)
}

log.info('Store bundle audit passed — clean for Chrome Web Store packaging.')
