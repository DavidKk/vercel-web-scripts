#!/usr/bin/env node
/**
 * Zip extension build output for distribution:
 * - Default (Full / OTA self-install): `extension/dist` → `public/downloads/magickmonkey-chrome-extension.zip`
 * - Store (`VITE_EXT_ENV=prod`): `extension/dist-store` → `public/downloads/magickmonkey-chrome-extension-store.zip`
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createScriptLogger } from './logger.mjs'

const log = createScriptLogger('pack-extension-zip')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const isStoreBuild = process.env.VITE_EXT_ENV === 'prod'
const distDir = path.join(repoRoot, isStoreBuild ? 'extension/dist-store' : 'extension/dist')
const manifestPath = path.join(distDir, 'manifest.json')
const outDir = path.join(repoRoot, 'public/downloads')
const outZipName = isStoreBuild ? 'magickmonkey-chrome-extension-store.zip' : 'magickmonkey-chrome-extension.zip'
const outZip = path.join(outDir, outZipName)

if (!existsSync(manifestPath)) {
  log.error(`Missing ${manifestPath}. Run ${isStoreBuild ? 'pnpm run build:extension:store' : 'pnpm run build:extension'} first.`)
  process.exit(1)
}

function assertReleaseBundleClean(dir) {
  const errors = []
  function walk(cur) {
    for (const name of readdirSync(cur)) {
      const full = path.join(cur, name)
      if (statSync(full).isDirectory()) {
        walk(full)
        continue
      }
      const rel = path.relative(dir, full)
      if (rel.endsWith('.map')) {
        errors.push(`Source map leaked into release dist: ${rel}`)
      }
      if (rel.endsWith('.js')) {
        const code = readFileSync(full, 'utf8')
        if (/\bmm-(?:scripts|logs|permissions|models|sidepanel)-debug-panel\b/.test(code)) {
          errors.push(`Debug panel leaked into release bundle: ${rel}`)
        }
        if (/http:\/\/localhost:7272/.test(code)) {
          errors.push(`Default localhost:7272 leaked into release bundle: ${rel}`)
        }
      }
    }
  }
  walk(dir)
  if (errors.length > 0) {
    for (const err of errors) {
      log.error(err)
    }
    process.exit(1)
  }
}

assertReleaseBundleClean(distDir)

const hasZip = spawnSync('which', ['zip'], { encoding: 'utf8' }).status === 0
if (!hasZip) {
  log.error('`zip` CLI not found. Install zip (macOS: built-in; Linux: apt install zip).')
  process.exit(1)
}

mkdirSync(outDir, { recursive: true })
rmSync(outZip, { force: true })

const zipArgs = ['-r', '-q', outZip, '.', '-x', '*.map']
const result = spawnSync('zip', zipArgs, { cwd: distDir, encoding: 'utf8' })
if (result.status !== 0) {
  log.error(result.stderr || 'zip command failed')
  process.exit(result.status ?? 1)
}

const sizeKb = Math.round(statSync(outZip).size / 1024)
log.info(`Wrote ${outZip} (${sizeKb} KB)`)
