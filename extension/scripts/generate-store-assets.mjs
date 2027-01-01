#!/usr/bin/env node
/**
 * Generate Chrome Web Store compliant visual assets (24-bit RGB PNG, zero alpha channel)
 * from the real built `extension/dist-store` UI using Playwright + headless Chrome:
 * - promo-small-440x280.png       (440 x 280)
 * - promo-marquee-1400x560.png    (1400 x 560)
 * - screenshot-1-overview-1280x800.png
 * - screenshot-2-capabilities-1280x800.png
 * - screenshot-3-agent-webmcp-1280x800.png
 * - screenshot-4-vault-privacy-1280x800.png
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'

import { chromium } from '@playwright/test'

import { createScriptLogger } from './logger.mjs'

const log = createScriptLogger('store-assets')
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const distStoreDir = path.join(repoRoot, 'extension/dist-store')
const outDir = path.join(repoRoot, 'extension/store-listing/assets')
const logoPath = path.join(repoRoot, 'public/web-app-manifest-512x512.png')
const kikiPath = path.join(repoRoot, 'public/images/kiki-idle-static.png')

if (!existsSync(distStoreDir)) {
  log.error('Missing extension/dist-store. Run `pnpm run pack:extension:store` first.')
  process.exit(1)
}

mkdirSync(outDir, { recursive: true })

/** Precompute CRC32 table for strict PNG chunk encoding. */
const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n += 1) {
  let c = n
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC_TABLE[n] = c >>> 0
}

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcInput = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([lenBuf, crcInput, crcBuf])
}

/**
 * Encode raw RGBA pixel array into a genuine 24-bit Truecolor RGB PNG (`colorType = 2`, zero alpha).
 * Chrome Web Store rejects 32-bit RGBA PNGs (`colorType = 6`) on Promo Tiles and Screenshots.
 */
function encodeRgb24Png(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth: 8
  ihdr[9] = 2 // colorType: 2 (Truecolor RGB, NO alpha)
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const rowStride = 1 + width * 3
  const rawScanlines = Buffer.alloc(rowStride * height)
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * rowStride
    rawScanlines[rowOffset] = 0
    for (let x = 0; x < width; x += 1) {
      const srcIdx = (y * width + x) * 4
      const dstIdx = rowOffset + 1 + x * 3
      rawScanlines[dstIdx] = rgba[srcIdx]
      rawScanlines[dstIdx + 1] = rgba[srcIdx + 1]
      rawScanlines[dstIdx + 2] = rgba[srcIdx + 2]
    }
  }

  const compressed = zlib.deflateSync(rawScanlines, { level: 9 })
  return Buffer.concat([signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', compressed), pngChunk('IEND', Buffer.alloc(0))])
}

function fileToDataUrl(filePath, mime = 'image/png') {
  return `data:${mime};base64,${readFileSync(filePath).toString('base64')}`
}

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
      const safeRel = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '')
      const fullPath = path.join(rootDir, safeRel === '/' ? 'admin.html' : safeRel)
      if (!fullPath.startsWith(rootDir) || !existsSync(fullPath) || statSync(fullPath).isDirectory()) {
        res.writeHead(404)
        res.end('Not found')
        return
      }
      const ext = path.extname(fullPath).toLowerCase()
      res.writeHead(200, { 'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream' })
      res.end(readFileSync(fullPath))
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` })
    })
  })
}

function buildChromePolyfillInitScript(manifest, enMessages) {
  return ({ manifestData, messagesData }) => {
    const TEAM_KEY = 'ee29a905e1b9811c5b285a14e35ba38614a27d1e387d2df14d1b1271e24be588'
    const PERSONAL_KEY = 'a84c19f27b304d119c83e72150ab62d9f412e8037c65190ab241e8903cd71f42'
    const ts = Date.now()

    try {
      window.localStorage.setItem('magickmonkey.themePref', 'dark')
    } catch {
      // ignore
    }

    const localStore = {
      'magickmonkey.themePref': 'dark',
      vws_locale_preference: 'en',
      vws_shell_network_enabled: true,
      vws_agent_pill_enabled: true,
      vws_agent_chat_sessions: {
        activeSessionId: 'sess-demo-webmcp',
        sessions: [
          {
            id: 'sess-demo-webmcp',
            title: 'Export API table & save WebMCP tool',
            createdAt: ts - 180000,
            updatedAt: ts - 30000,
            messages: [
              {
                id: 'm1',
                kind: 'user',
                text: '/table-data-exporter Extract the SubtleCrypto support table and save a reusable CSV button for MDN.',
                createdAt: ts - 180000,
              },
              {
                id: 'm2',
                kind: 'tool',
                name: 'vws.page.dom_find',
                args: { selector: 'table.bc-table' },
                ok: true,
                summary: 'Found 1 structured table (8 rows × 4 columns)',
                createdAt: ts - 150000,
              },
              {
                id: 'm3',
                kind: 'tool',
                name: 'ext_scripts_upsert',
                args: { file: 'mdn-table-csv.ts' },
                ok: true,
                summary: 'Saved mdn-table-csv.ts (v0.1.0) → Personal Git Workspace',
                createdAt: ts - 90000,
              },
              {
                id: 'm4',
                kind: 'assistant',
                text: 'Extracted all **8 rows** to CSV and saved **`mdn-table-csv.ts`** to your Personal workspace. Future MDN pages now expose a zero-token **Export CSV** WebMCP action automatically.',
                createdAt: ts - 30000,
              },
            ],
          },
        ],
      },
      vws_extension_services_migrated_v1: 1,
      vws_extension_services: {
        activeServiceId: 'svc-personal',
        services: [
          {
            id: 'svc-personal',
            label: 'Personal Git Workspace',
            baseUrl: 'https://scripts.workspace.dev',
            scriptKey: PERSONAL_KEY,
            enabled: true,
            workspaceType: 'personal',
            syncRole: 'primary',
            createdAt: ts - 86400000 * 12,
            updatedAt: ts - 1800000,
          },
          {
            id: 'svc-team',
            label: 'Magky Official Demo Skills',
            baseUrl: 'https://magky.vercel.app',
            scriptKey: TEAM_KEY,
            enabled: true,
            workspaceType: 'team',
            readOnly: true,
            createdAt: ts - 86400000 * 5,
            updatedAt: ts - 900000,
          },
        ],
        scriptKeyMeta: [
          { scriptKey: PERSONAL_KEY, gmScope: 'personal', permissionMode: 'trust' },
          { scriptKey: TEAM_KEY, gmScope: 'magky_demo', permissionMode: 'ask' },
        ],
      },
      [`vws_scriptkey_script_list_cache:${PERSONAL_KEY}`]: {
        scope: `https://scripts.workspace.dev|${PERSONAL_KEY}`,
        gistUpdatedAt: ts - 1200000,
        metaSchema: 6,
        scripts: [
          {
            file: 'docs-clean-reader.ts',
            name: 'Docs Clean Reader Mode',
            description: 'Distraction-free documentation layout with instant WebMCP toggle tool.',
            version: '1.2.0',
            updatedAt: ts - 1200000,
            role: 'materialized',
            capabilityId: 'clean-reader-adapter',
            site: '*.developer.mozilla.org',
          },
          {
            file: 'github-pr-file-filter.ts',
            name: 'GitHub PR File Tree Quick Filter',
            description: 'Keyboard shortcut & instant regex filter for large pull request diffs.',
            version: '1.4.2',
            updatedAt: ts - 7200000,
            role: 'standalone',
          },
          {
            file: 'table-csv-webmcp.ts',
            name: 'Structured Table CSV Exporter',
            description: 'Registers vws.export_table_csv WebMCP action on analytics dashboards.',
            version: '1.0.3',
            updatedAt: ts - 14400000,
            role: 'materialized',
            capabilityId: 'table-data-exporter',
          },
        ],
        skills: [],
      },
      [`vws_scriptkey_script_list_cache:${TEAM_KEY}`]: {
        scope: `https://magky.vercel.app|${TEAM_KEY}`,
        gistUpdatedAt: ts - 600000,
        metaSchema: 6,
        scripts: [],
        skills: [
          {
            file: 'page-summary-brief.skill.md',
            name: 'page-summary-brief',
            description: 'Extract structured executive summary, key takeaways, and action items.',
            version: '1.0.0',
            updatedAt: ts - 600000,
          },
          {
            file: 'table-data-exporter.skill.md',
            name: 'table-data-exporter',
            description: 'Extract HTML tables or lists into Markdown, CSV, or JSON.',
            version: '1.0.0',
            updatedAt: ts - 600000,
          },
          {
            file: 'clean-reader-adapter.skill.md',
            name: 'clean-reader-adapter',
            description: 'Build a zero-token distraction-free reader script for your Personal server.',
            version: '1.0.0',
            updatedAt: ts - 600000,
          },
        ],
      },
      [`vws_skills_cache:${TEAM_KEY}`]: {
        scope: `https://magky.vercel.app|${TEAM_KEY}`,
        gistUpdatedAt: ts - 600000,
        syncedAt: ts - 300000,
        skills: [
          {
            filename: 'page-summary-brief.skill.md',
            name: 'page-summary-brief',
            description: 'Extract a structured executive summary, key takeaways, and action items from the active webpage.',
            version: '1.0.0',
            content: '---\nname: page-summary-brief\ndescription: Extract structured executive summary\nversion: 1.0.0\n---\n# Page Summary',
          },
          {
            filename: 'table-data-exporter.skill.md',
            name: 'table-data-exporter',
            description: 'Extract HTML tables or repeating card lists into clean Markdown, CSV, or JSON.',
            version: '1.0.0',
            content: '---\nname: table-data-exporter\ndescription: Extract HTML tables\nversion: 1.0.0\n---\n# Table Exporter',
          },
          {
            filename: 'clean-reader-adapter.skill.md',
            name: 'clean-reader-adapter',
            description: 'Build and save a zero-token distraction-free reader mode script into your Personal server.',
            version: '1.0.0',
            content: '---\nname: clean-reader-adapter\ndescription: Clean Reader Mode\nversion: 1.0.0\n---\n# Clean Reader',
          },
        ],
      },
    }

    const sessionStore = {}
    const listeners = new Set()

    const makeStorageArea = (backing, areaName) => ({
      get: async (keys) => {
        if (keys == null) return { ...backing }
        if (typeof keys === 'string') return { [keys]: backing[keys] }
        if (Array.isArray(keys)) {
          const out = {}
          for (const k of keys) out[k] = backing[k]
          return out
        }
        const out = { ...keys }
        for (const k of Object.keys(keys)) {
          if (k in backing) out[k] = backing[k]
        }
        return out
      },
      set: async (patch) => {
        const changes = {}
        for (const [k, v] of Object.entries(patch || {})) {
          changes[k] = { oldValue: backing[k], newValue: v }
          backing[k] = v
        }
        for (const fn of listeners) {
          try {
            fn(changes, areaName)
          } catch {
            // ignore
          }
        }
      },
      remove: async (keys) => {
        const list = Array.isArray(keys) ? keys : [keys]
        for (const k of list) delete backing[k]
      },
      clear: async () => {
        for (const k of Object.keys(backing)) delete backing[k]
      },
    })

    const vaultItems = [
      {
        key: 'github_workspace_pat',
        labelHint: 'GitHub Workspace Fine-Grained Token',
        type: 'secret',
        allowedHosts: ['api.github.com', 'github.com'],
        syncEnabled: true,
        requireConfirmEachUse: false,
        version: 3,
        updatedAt: ts - 3600000,
      },
      {
        key: 'cloud_dashboard_sso',
        labelHint: 'Cloud Console Admin Login',
        type: 'login',
        allowedHosts: ['console.workspace.dev', '*.workspace.dev'],
        syncEnabled: true,
        requireConfirmEachUse: true,
        version: 2,
        updatedAt: ts - 86400000,
      },
      {
        key: 'openai_gateway_key',
        labelHint: 'AI Gateway Production Key',
        type: 'secret',
        allowedHosts: ['api.openai.com'],
        syncEnabled: false,
        requireConfirmEachUse: false,
        version: 1,
        updatedAt: ts - 172800000,
      },
    ]

    const vaultStatus = {
      state: 'unlocked',
      vaultId: 'vlt_9c82f4e1-7a10-4b3a-92d1-0f8a21e6d4b0',
      autoLockMinutes: 30,
      lockedUntil: 0,
      failedAttempts: 0,
      lastSyncAt: ts - 240000,
      totpEnabled: true,
      totpQuickUnlockAvailable: true,
      totpRemainingRecoveryCodes: 8,
      cloudTotpEnabled: true,
      passkeys: [
        {
          id: 'pk_touchid_macbook',
          label: 'MacBook Pro Touch ID',
          mode: 'prf',
          createdAt: ts - 86400000 * 10,
          lastUsedAt: ts - 120000,
        },
      ],
      items: vaultItems,
    }

    const noopEvent = {
      addListener: () => {},
      removeListener: () => {},
      hasListener: () => false,
    }

    window.chrome = {
      runtime: {
        id: 'magkystorepreview000000000000000',
        lastError: undefined,
        getManifest: () => manifestData,
        getURL: (p) => `${location.origin}/${String(p || '').replace(/^\/+/, '')}`,
        reload: () => {},
        onMessage: noopEvent,
        connect: () => ({
          name: 'mock-port',
          postMessage: () => {},
          disconnect: () => {},
          onMessage: noopEvent,
          onDisconnect: noopEvent,
        }),
        sendMessage: async (msg) => {
          const type = msg && msg.type
          if (type === 'VAULT_GET_STATUS') {
            return { ok: true, vaultStatus }
          }
          if (type === 'VAULT_READ_ADMIN_ITEM') {
            const key = msg?.details?.key || vaultItems[0].key
            const found = vaultItems.find((i) => i.key === key) || vaultItems[0]
            return {
              ok: true,
              item: {
                ...found,
                username: found.type === 'login' ? 'admin@workspace.dev' : '',
                value: '••••••••••••••••••••••••••••',
              },
            }
          }
          if (type === 'GET_SCRIPT_PERMISSION_REGISTRY') {
            return { ok: true, scriptPermissionEntries: [] }
          }
          if (type === 'GET_STATUS' || type === 'GET_POPUP_STATUS' || type === 'GET_BACKGROUND_STATUS') {
            return {
              ok: true,
              enabled: true,
              serverCount: 2,
              enabledScriptCount: 3,
              status: {
                enabledServiceCount: 2,
                enabledScriptCount: 3,
                shellNetworkEnabled: true,
                shellEnabledOnActiveTab: true,
                shellGloballyEnabled: true,
                shellDisabledByDomain: false,
                activeTabHost: 'developer.mozilla.org',
                extensionUpdateAvailable: false,
                latestExtensionVersion: null,
                extensionDownloadUrl: null,
                presetProjectVersion: '0.3.0',
                runtimeStage: 'stable',
              },
            }
          }
          if (type === 'WEBMCP_LIST_TOOLS') {
            return {
              ok: true,
              tools: [
                { name: 'vws.page.outline', description: 'Inspect document heading & landmark hierarchy', provider: 'magickmonkey', readOnlyHint: true },
                { name: 'vws.page.dom_find', description: 'Query structured DOM tables and controls', provider: 'magickmonkey', readOnlyHint: true },
                { name: 'vws.personal.toggle_reader', description: 'Toggle distraction-free clean reader layout', provider: 'magickmonkey' },
              ],
            }
          }
          return { ok: true, data: {} }
        },
      },
      storage: {
        local: makeStorageArea(localStore, 'local'),
        session: makeStorageArea(sessionStore, 'session'),
        onChanged: {
          addListener: (fn) => listeners.add(fn),
          removeListener: (fn) => listeners.delete(fn),
        },
      },
      tabs: {
        query: async () => [{ id: 1, url: 'https://developer.mozilla.org/en-US/docs/Web/API', title: 'Web APIs | MDN', active: true }],
        create: async () => ({ id: 2 }),
        sendMessage: async () => ({ ok: true }),
      },
      sidePanel: {
        open: async () => {},
      },
      userScripts: {
        getScripts: async () => [],
      },
      i18n: {
        getMessage: (key) => messagesData[key]?.message || key,
        getUILanguage: () => 'en',
      },
    }
  }
}

async function captureExtensionView(context, url, width, height, waitMs = 900) {
  const page = await context.newPage()
  await page.setViewportSize({ width, height })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(waitMs)
  const buf = await page.screenshot({ type: 'png', omitBackground: false })
  await page.close()
  return `data:image/png;base64,${buf.toString('base64')}`
}

async function renderHtmlToRgb24Png(browserContext, width, height, html, outputPath) {
  const page = await browserContext.newPage()
  await page.setViewportSize({ width, height })
  await page.setContent(html, { waitUntil: 'load' })
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('img'))
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise((resolve) => {
              img.onload = resolve
              img.onerror = resolve
            })
      )
    )
  })
  await page.waitForTimeout(150)

  const pngBytes = await page.screenshot({ type: 'png', omitBackground: false })
  const pngDataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`

  const rgbaBase64 = await page.evaluate(
    async ({ dataUrl, w, h }) => {
      const img = new Image()
      img.src = dataUrl
      await new Promise((resolve, reject) => {
        img.onload = resolve
        img.onerror = reject
      })
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { alpha: false })
      ctx.fillStyle = '#090d16'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      const pixels = ctx.getImageData(0, 0, w, h).data
      let binary = ''
      const chunkSize = 0x8000
      for (let i = 0; i < pixels.length; i += chunkSize) {
        binary += String.fromCharCode(...pixels.subarray(i, i + chunkSize))
      }
      return btoa(binary)
    },
    { dataUrl: pngDataUrl, w: width, h: height }
  )

  await page.close()
  const rgba = Buffer.from(rgbaBase64, 'base64')
  const rgb24 = encodeRgb24Png(width, height, rgba)
  writeFileSync(outputPath, rgb24)
}

const COMMON_STYLE = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, sans-serif;
    background: #090d16;
    color: #f8fafc;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }
  .bg-canvas {
    position: relative;
    width: 100%;
    height: 100%;
    background:
      radial-gradient(circle at 14% 18%, rgba(59, 130, 246, 0.22), transparent 46%),
      radial-gradient(circle at 86% 80%, rgba(139, 92, 246, 0.18), transparent 48%),
      linear-gradient(145deg, #090d16 0%, #0f1626 55%, #0a0f1c 100%);
  }
  .grid-overlay {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px);
    background-size: 40px 40px;
    pointer-events: none;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 13px;
    border-radius: 999px;
    background: rgba(59, 130, 246, 0.14);
    border: 1px solid rgba(96, 165, 250, 0.32);
    color: #93c5fd;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }
  .window-frame {
    border-radius: 16px;
    overflow: hidden;
    background: #111827;
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 28px 65px rgba(0, 0, 0, 0.62), 0 0 0 1px rgba(255,255,255,0.04);
  }
  .window-bar {
    height: 30px;
    background: #161e2e;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    align-items: center;
    padding: 0 12px;
    gap: 7px;
  }
  .dot { width: 10px; height: 10px; border-radius: 50%; }
  .dot-r { background: #ef4444; }
  .dot-y { background: #f59e0b; }
  .dot-g { background: #10b981; }
  .window-title {
    margin-left: 8px;
    font-size: 11px;
    color: #94a3b8;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .feature-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-top: 22px;
  }
  .feature-item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    font-size: 15px;
    line-height: 1.45;
    color: #cbd5e1;
  }
  .check {
    width: 20px;
    height: 20px;
    border-radius: 6px;
    background: rgba(16, 185, 129, 0.16);
    border: 1px solid rgba(16, 185, 129, 0.4);
    color: #34d399;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    flex-shrink: 0;
    margin-top: 1px;
  }
`

async function main() {
  const manifest = JSON.parse(readFileSync(path.join(distStoreDir, 'manifest.json'), 'utf8'))
  const enMessages = JSON.parse(readFileSync(path.join(distStoreDir, '_locales/en/messages.json'), 'utf8'))
  const { server, baseUrl } = await startStaticServer(distStoreDir)

  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    // High-DPI capture context for crisp real UI screenshots
    const uiCtx = await browser.newContext({ deviceScaleFactor: 2 })
    await uiCtx.addInitScript(buildChromePolyfillInitScript(), {
      manifestData: manifest,
      messagesData: enMessages,
    })

    const popupShot = await captureExtensionView(uiCtx, `${baseUrl}/popup.html`, 340, 452, 650)
    const serversShot = await captureExtensionView(uiCtx, `${baseUrl}/admin.html#servers`, 1020, 620, 750)
    const scriptsShot = await captureExtensionView(uiCtx, `${baseUrl}/admin.html#scripts`, 1020, 640, 750)
    const sidepanelShot = await captureExtensionView(uiCtx, `${baseUrl}/sidepanel.html`, 360, 608, 750)
    const vaultShot = await captureExtensionView(uiCtx, `${baseUrl}/admin.html#vault`, 1020, 620, 750)
    await uiCtx.close()

    const logoUrl = fileToDataUrl(logoPath)
    const kikiUrl = fileToDataUrl(kikiPath)

    // 1:1 pixel composition context for exact Chrome Web Store canvas dimensions
    const composerCtx = await browser.newContext({ deviceScaleFactor: 1 })

    // 1. Small Promo Tile (440 x 280)
    await renderHtmlToRgb24Png(
      composerCtx,
      440,
      280,
      `<!doctype html><html><head><style>${COMMON_STYLE}</style></head><body>
        <div class="bg-canvas" style="display:flex;flex-direction:column;justify-content:center;padding:28px 30px;">
          <div class="grid-overlay"></div>
          <div style="display:flex;align-items:center;gap:16px;position:relative;z-index:2;">
            <img src="${logoUrl}" width="68" height="68" style="border-radius:16px;box-shadow:0 12px 28px rgba(0,0,0,0.5);border:1px solid rgba(255,255,255,0.14);" />
            <div>
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:30px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">Magky</span>
                <span style="font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;background:rgba(59,130,246,0.2);border:1px solid rgba(96,165,250,0.35);color:#93c5fd;">MV3</span>
              </div>
              <div style="font-size:13px;color:#94a3b8;margin-top:3px;font-weight:500;">Userscripts · WebMCP AI · Encrypted Vault</div>
            </div>
          </div>
          <div style="margin-top:22px;display:flex;flex-wrap:wrap;gap:8px;position:relative;z-index:2;">
            <span style="font-size:12px;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);color:#e2e8f0;">⚡ chrome.userScripts</span>
            <span style="font-size:12px;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);color:#e2e8f0;">🤖 Kiki WebMCP Agent</span>
            <span style="font-size:12px;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);color:#e2e8f0;">🔐 AES-256-GCM Vault</span>
          </div>
        </div>
      </body></html>`,
      path.join(outDir, 'promo-small-440x280.png')
    )

    // 2. Marquee Promo Tile (1400 x 560)
    await renderHtmlToRgb24Png(
      composerCtx,
      1400,
      560,
      `<!doctype html><html><head><style>${COMMON_STYLE}</style></head><body>
        <div class="bg-canvas" style="display:flex;align-items:center;justify-content:space-between;padding:48px 68px;">
          <div class="grid-overlay"></div>
          <div style="max-width:560px;position:relative;z-index:2;">
            <div style="display:flex;align-items:center;gap:16px;margin-bottom:20px;">
              <img src="${logoUrl}" width="64" height="64" style="border-radius:16px;border:1px solid rgba(255,255,255,0.15);" />
              <span class="pill">Chrome MV3 · WebMCP · Git Sync</span>
            </div>
            <h1 style="font-size:46px;line-height:1.12;font-weight:800;letter-spacing:-0.025em;">
              AI Web Assistant &amp; Modern Userscript Runtime
            </h1>
            <p style="margin-top:16px;font-size:18px;line-height:1.55;color:#94a3b8;">
              Run TypeScript userscripts via official <code style="color:#93c5fd;">chrome.userScripts</code>, orchestrate structured WebMCP page tools with Kiki, and protect secrets in a local AES-256-GCM Vault.
            </p>
          </div>
          <div style="position:relative;z-index:2;width:680px;height:440px;">
            <div class="window-frame" style="width:620px;height:400px;position:absolute;right:0;top:10px;">
              <div class="window-bar"><span class="dot dot-r"></span><span class="dot dot-y"></span><span class="dot dot-g"></span><span class="window-title">Magky Admin — Capabilities</span></div>
              <img src="${scriptsShot}" style="width:100%;height:370px;object-fit:cover;object-position:left top;display:block;" />
            </div>
            <div class="window-frame" style="width:240px;position:absolute;left:0;bottom:0;border-color:rgba(96,165,250,0.35);">
              <img src="${popupShot}" style="width:100%;display:block;" />
            </div>
          </div>
        </div>
      </body></html>`,
      path.join(outDir, 'promo-marquee-1400x560.png')
    )

    // 3. Screenshot 1 — Overview: Popup + Multi-Workspace Personal & Team Sync (1280 x 800)
    await renderHtmlToRgb24Png(
      composerCtx,
      1280,
      800,
      `<!doctype html><html><head><style>${COMMON_STYLE}</style></head><body>
        <div class="bg-canvas" style="display:flex;align-items:center;justify-content:space-between;padding:52px 56px;">
          <div class="grid-overlay"></div>
          <div style="width:410px;position:relative;z-index:2;">
            <span class="pill"><img src="${logoUrl}" width="18" height="18" style="border-radius:4px;" /> Magky for Chrome MV3</span>
            <h1 style="margin-top:18px;font-size:36px;line-height:1.18;font-weight:800;letter-spacing:-0.02em;">
              Personal &amp; Shared Team Workspaces in Sync
            </h1>
            <p style="margin-top:14px;font-size:16px;line-height:1.55;color:#94a3b8;">
              Connect your Git-backed Personal workspace alongside read-only Team Skill libraries with instant per-tab and per-domain injection switches.
            </p>
            <div class="feature-list">
              <div class="feature-item"><span class="check">✓</span><span>One-click master switch for current tab, domain allowlist/denylist, or all tabs</span></div>
              <div class="feature-item"><span class="check">✓</span><span>Read shared Team Skills while saving custom scripts to your Personal server</span></div>
              <div class="feature-item"><span class="check">✓</span><span>10 built-in UI languages with dark &amp; light themes</span></div>
            </div>
          </div>
          <div style="position:relative;z-index:2;width:720px;height:660px;">
            <div class="window-frame" style="width:650px;height:460px;position:absolute;right:0;top:24px;">
              <div class="window-bar"><span class="dot dot-r"></span><span class="dot dot-y"></span><span class="dot dot-g"></span><span class="window-title">admin.html#servers — Multi-Workspace Sync</span></div>
              <img src="${serversShot}" style="width:100%;height:430px;object-fit:cover;object-position:left top;display:block;" />
            </div>
            <div class="window-frame" style="width:285px;position:absolute;left:0;bottom:16px;border-color:rgba(96,165,250,0.38);">
              <img src="${popupShot}" style="width:100%;display:block;" />
            </div>
          </div>
        </div>
      </body></html>`,
      path.join(outDir, 'screenshot-1-overview-1280x800.png')
    )

    // 4. Screenshot 2 — Capabilities: Official MV3 Userscripts & Skills Suite (1280 x 800)
    await renderHtmlToRgb24Png(
      composerCtx,
      1280,
      800,
      `<!doctype html><html><head><style>${COMMON_STYLE}</style></head><body>
        <div class="bg-canvas" style="display:flex;flex-direction:column;padding:44px 56px;">
          <div class="grid-overlay"></div>
          <div style="display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:26px;position:relative;z-index:2;">
            <div>
              <span class="pill">⚡ Official MV3 chrome.userScripts</span>
              <h1 style="margin-top:12px;font-size:34px;font-weight:800;letter-spacing:-0.02em;">
                Manage Userscripts, Skills &amp; URL Rules in One Place
              </h1>
            </div>
            <p style="max-width:440px;font-size:15px;line-height:1.5;color:#94a3b8;text-align:right;">
              Full GM_* &amp; GME_* runtime helpers, version pinning, and transparent per-script runtime permission prompts.
            </p>
          </div>
          <div class="window-frame" style="flex:1;position:relative;z-index:2;display:flex;flex-direction:column;">
            <div class="window-bar"><span class="dot dot-r"></span><span class="dot dot-y"></span><span class="dot dot-g"></span><span class="window-title">admin.html#scripts — Capabilities &amp; Runtime Permissions</span></div>
            <img src="${scriptsShot}" style="width:100%;height:560px;object-fit:cover;object-position:left top;display:block;" />
          </div>
        </div>
      </body></html>`,
      path.join(outDir, 'screenshot-2-capabilities-1280x800.png')
    )

    // 5. Screenshot 3 — Docked Browser + Kiki AI Side Panel & WebMCP Page Tools (1280 x 800)
    await renderHtmlToRgb24Png(
      composerCtx,
      1280,
      800,
      `<!doctype html><html><head><style>${COMMON_STYLE}</style></head><body>
        <div class="bg-canvas" style="display:flex;align-items:center;justify-content:space-between;padding:48px 52px;">
          <div class="grid-overlay"></div>
          <div style="width:410px;position:relative;z-index:2;">
            <span class="pill"><img src="${kikiUrl}" width="20" height="20" style="object-fit:contain;" /> Kiki Side Panel &amp; WebMCP</span>
            <h1 style="margin-top:18px;font-size:35px;line-height:1.18;font-weight:800;letter-spacing:-0.02em;">
              Turn Repetitive Web Tasks into Zero-Token Scripts
            </h1>
            <p style="margin-top:14px;font-size:15.5px;line-height:1.55;color:#94a3b8;">
              Bring your own OpenAI, Anthropic, or Gemini API key. Kiki inspects structured DOM &amp; WebMCP tools alongside any webpage and saves reusable site scripts.
            </p>
            <div class="feature-list">
              <div class="feature-item"><span class="check">✓</span><span>Slash-command Skills (<code style="color:#93c5fd;">/table-data-exporter</code>, <code style="color:#93c5fd;">/page-summary-brief</code>)</span></div>
              <div class="feature-item"><span class="check">✓</span><span>Discovers site-native &amp; script-registered WebMCP page actions</span></div>
              <div class="feature-item"><span class="check">✓</span><span>Compiles recurring tasks into zero-LLM-cost personal site adapters</span></div>
            </div>
          </div>

          <!-- Unified Chrome Browser Window with Web Page (left) + Docked Kiki Side Panel (right, 0px clipping) -->
          <div class="window-frame" style="position:relative;z-index:2;width:736px;height:648px;display:flex;flex-direction:column;background:#0b101b;">
            <div class="window-bar" style="height:40px;padding:0 14px;justify-content:space-between;background:#131b2c;">
              <div style="display:flex;align-items:center;gap:7px;">
                <span class="dot dot-r"></span><span class="dot dot-y"></span><span class="dot dot-g"></span>
                <div style="margin-left:10px;padding:4px 12px;border-radius:7px;background:#0b101b;border:1px solid rgba(255,255,255,0.08);font-size:11.5px;color:#94a3b8;font-family:ui-monospace,monospace;display:flex;align-items:center;gap:6px;">
                  <span style="color:#34d399;">🔒</span> developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <div style="display:flex;align-items:center;gap:5px;padding:3px 8px;border-radius:6px;background:rgba(59,130,246,0.16);border:1px solid rgba(96,165,250,0.32);">
                  <img src="${logoUrl}" width="14" height="14" style="border-radius:3px;" />
                  <span style="font-size:10.5px;font-weight:700;color:#93c5fd;">2 active</span>
                </div>
              </div>
            </div>

            <div style="flex:1;display:flex;min-height:0;">
              <!-- Left: Active Webpage with Script-Registered WebMCP Action -->
              <div style="width:376px;padding:22px 22px;background:#0d1320;border-right:1px solid rgba(255,255,255,0.09);display:flex;flex-direction:column;justify-content:space-between;">
                <div>
                  <div style="display:flex;align-items:center;justify-content:space-between;">
                    <span style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;color:#60a5fa;text-transform:uppercase;">Web Crypto API · Reference</span>
                    <span style="font-size:10.5px;padding:3px 8px;border-radius:6px;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.35);color:#34d399;font-weight:600;">⚡ Export CSV Ready</span>
                  </div>
                  <h2 style="margin-top:10px;font-size:21px;font-weight:800;color:#f8fafc;letter-spacing:-0.01em;">SubtleCrypto Algorithms</h2>
                  <p style="margin-top:8px;font-size:12.5px;line-height:1.55;color:#94a3b8;">
                    Cryptographic primitives exposed in secure contexts via <code style="color:#cbd5e1;">crypto.subtle</code> for key derivation and authenticated encryption.
                  </p>

                  <div style="margin-top:16px;border-radius:10px;overflow:hidden;border:1px solid rgba(59,130,246,0.38);box-shadow:0 0 0 3px rgba(59,130,246,0.12);">
                    <div style="background:#152036;padding:8px 11px;display:grid;grid-template-columns:1.3fr 1fr 0.8fr;font-size:11px;font-weight:700;color:#93c5fd;border-bottom:1px solid rgba(255,255,255,0.08);">
                      <span>Algorithm</span><span>Operation</span><span>Chrome</span>
                    </div>
                    <div style="background:#101829;font-size:11.5px;color:#e2e8f0;">
                      <div style="padding:8px 11px;display:grid;grid-template-columns:1.3fr 1fr 0.8fr;border-bottom:1px solid rgba(255,255,255,0.05);">
                        <span style="font-family:ui-monospace,monospace;">AES-GCM</span><span style="color:#94a3b8;">encrypt / decrypt</span><span style="color:#34d399;">37+</span>
                      </div>
                      <div style="padding:8px 11px;display:grid;grid-template-columns:1.3fr 1fr 0.8fr;border-bottom:1px solid rgba(255,255,255,0.05);">
                        <span style="font-family:ui-monospace,monospace;">PBKDF2</span><span style="color:#94a3b8;">deriveKey</span><span style="color:#34d399;">37+</span>
                      </div>
                      <div style="padding:8px 11px;display:grid;grid-template-columns:1.3fr 1fr 0.8fr;border-bottom:1px solid rgba(255,255,255,0.05);">
                        <span style="font-family:ui-monospace,monospace;">ECDSA</span><span style="color:#94a3b8;">sign / verify</span><span style="color:#34d399;">37+</span>
                      </div>
                      <div style="padding:8px 11px;display:grid;grid-template-columns:1.3fr 1fr 0.8fr;border-bottom:1px solid rgba(255,255,255,0.05);">
                        <span style="font-family:ui-monospace,monospace;">SHA-256</span><span style="color:#94a3b8;">digest</span><span style="color:#34d399;">37+</span>
                      </div>
                      <div style="padding:8px 11px;display:grid;grid-template-columns:1.3fr 1fr 0.8fr;">
                        <span style="font-family:ui-monospace,monospace;">Ed25519</span><span style="color:#94a3b8;">sign / verify</span><span style="color:#34d399;">113+</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div style="padding:10px 12px;border-radius:10px;background:rgba(59,130,246,0.09);border:1px solid rgba(96,165,250,0.24);display:flex;align-items:center;justify-content:space-between;">
                  <div>
                    <div style="font-size:11px;font-weight:700;color:#93c5fd;font-family:ui-monospace,monospace;">vws.personal.export_table_csv</div>
                    <div style="font-size:10.5px;color:#94a3b8;margin-top:2px;">Registered via GME_registerWebMcpTool</div>
                  </div>
                  <span style="font-size:10.5px;font-weight:700;padding:4px 8px;border-radius:6px;background:#2563eb;color:#fff;">0 Tokens</span>
                </div>
              </div>

              <!-- Right: Real Unclipped Kiki Side Panel (exact 360x608) -->
              <div style="width:360px;height:608px;flex-shrink:0;overflow:hidden;">
                <img src="${sidepanelShot}" style="width:360px;height:608px;display:block;" />
              </div>
            </div>
          </div>
        </div>
      </body></html>`,
      path.join(outDir, 'screenshot-3-agent-webmcp-1280x800.png')
    )

    // 6. Screenshot 4 — End-to-End Encrypted Credential Vault (1280 x 800)
    await renderHtmlToRgb24Png(
      composerCtx,
      1280,
      800,
      `<!doctype html><html><head><style>${COMMON_STYLE}</style></head><body>
        <div class="bg-canvas" style="display:flex;flex-direction:column;padding:44px 56px;">
          <div class="grid-overlay"></div>
          <div style="display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:26px;position:relative;z-index:2;">
            <div>
              <span class="pill">🔐 Web Crypto PBKDF2 + AES-256-GCM</span>
              <h1 style="margin-top:12px;font-size:34px;font-weight:800;letter-spacing:-0.02em;">
                End-to-End Encrypted Credential Vault &amp; 2FA TOTP
              </h1>
            </div>
            <p style="max-width:450px;font-size:15px;line-height:1.5;color:#94a3b8;text-align:right;">
              Master passphrase never leaves your browser. Automatic idle lock, host-scoped secret access, and zero third-party telemetry.
            </p>
          </div>
          <div class="window-frame" style="flex:1;position:relative;z-index:2;display:flex;flex-direction:column;">
            <div class="window-bar"><span class="dot dot-r"></span><span class="dot dot-y"></span><span class="dot dot-g"></span><span class="window-title">admin.html#vault — Local AES-256-GCM Credential Vault</span></div>
            <img src="${vaultShot}" style="width:100%;height:560px;object-fit:cover;object-position:left top;display:block;" />
          </div>
        </div>
      </body></html>`,
      path.join(outDir, 'screenshot-4-vault-privacy-1280x800.png')
    )

    await composerCtx.close()
  } finally {
    await browser.close()
    server.close()
  }

  // Verify exact pixel dimensions & zero alpha channel via macOS `sips`
  const expectedFiles = [
    { file: 'promo-small-440x280.png', w: 440, h: 280 },
    { file: 'promo-marquee-1400x560.png', w: 1400, h: 560 },
    { file: 'screenshot-1-overview-1280x800.png', w: 1280, h: 800 },
    { file: 'screenshot-2-capabilities-1280x800.png', w: 1280, h: 800 },
    { file: 'screenshot-3-agent-webmcp-1280x800.png', w: 1280, h: 800 },
    { file: 'screenshot-4-vault-privacy-1280x800.png', w: 1280, h: 800 },
  ]

  for (const item of expectedFiles) {
    const full = path.join(outDir, item.file)
    const info = spawnSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', '-g', 'hasAlpha', full], { encoding: 'utf8' }).stdout
    const wMatch = /pixelWidth:\s*(\d+)/.exec(info)
    const hMatch = /pixelHeight:\s*(\d+)/.exec(info)
    const alphaMatch = /hasAlpha:\s*(\w+)/.exec(info)
    const actualW = Number(wMatch?.[1] ?? 0)
    const actualH = Number(hMatch?.[1] ?? 0)
    const hasAlpha = alphaMatch?.[1] ?? 'unknown'
    if (actualW !== item.w || actualH !== item.h || hasAlpha !== 'no') {
      log.error(`Validation failed for ${item.file}: ${actualW}x${actualH}, hasAlpha=${hasAlpha}`)
      process.exit(1)
    }
    log.info(`Verified ${item.file} (${actualW}x${actualH}, 24-bit RGB, hasAlpha=${hasAlpha})`)
  }
}

await main()
