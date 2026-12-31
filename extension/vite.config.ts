import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import Icons from 'unplugin-icons/vite'
import { build, defineConfig, type InlineConfig, type Plugin, type UserConfig } from 'vite'

import pkg from '../package.json'
import { compileExtensionHtml, listExtensionHtmlSources } from './scripts/compile-extension-html.mjs'
import { createScriptLogger } from './scripts/logger.mjs'
import { buildShellCss } from './vite-plugins/build-shell-css'
import { ensureDevReloadSseServer } from './vite-plugins/dev-reload-sse'
import { ensureDevBuildStamp, registerExtensionWatchFiles, touchDevBuildStamp, watchExtensionNewFiles } from './vite-plugins/extension-watch-files'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isWatch = process.argv.includes('--watch')
const isStoreBuild = process.env.VITE_EXT_ENV === 'prod'
const isDevBuild = !isStoreBuild && (isWatch || process.env.VITE_EXT_ENV === 'dev')
const distDirName = isStoreBuild ? 'dist-store' : 'dist'
const distDir = path.resolve(__dirname, distDirName)
const extensionLog = createScriptLogger('extension')
const debugPanelNoopPath = path.resolve(__dirname, 'src/ui/shared/debug-panel-noop.ts')
const liveCodeRunnerNoopPath = path.resolve(__dirname, 'src/ui/shared/live-code-runner-noop.ts')
const ollamaOriginBypassNoopPath = path.resolve(__dirname, 'src/ui/shared/ollama-origin-bypass-noop.ts')
const localWorkersNoopPath = path.resolve(__dirname, 'src/ui/shared/local-workers-noop.ts')

const EXTENSION_ENTRIES = [
  { name: 'background', input: 'src/shell/background.ts' },
  { name: 'popup', input: 'src/shell/popup/popup.ts' },
  { name: 'admin', input: 'src/pages/admin/admin.ts' },
  { name: 'sidepanel', input: 'src/ui/sidepanel/sidepanel.ts' },
  { name: 'content-bridge', input: 'src/bridge/content.ts' },
  { name: 'page-launcher', input: 'src/page/index.ts' },
  { name: 'page-tools-main', input: 'src/shell/webmcp/page-tools/page-tools-main.ts' },
  { name: 'ts-editor.worker', input: '../components/ScriptEditor/components/Editor/ts-worker.ts' },
] as const

/** Dedicated ES module Web Workers for ONNX inference (never bundled into IIFE runtime entries). */
const EXTENSION_WORKER_ENTRIES = [
  { name: 'local-llm.worker', input: '../shared/agent/workers/local-llm.worker.ts' },
  { name: 'capability-embedding.worker', input: '../shared/agent/workers/capability-embedding.worker.ts' },
] as const

const sharedResolve: UserConfig['resolve'] = {
  alias: [
    ...(!isDevBuild
      ? [
          {
            find: /^.*\/mm-(?:servers|scripts|logs|permissions|models|sidepanel)-debug-panel(?:\.ts)?$/,
            replacement: debugPanelNoopPath,
          },
        ]
      : []),
    ...(isStoreBuild
      ? [
          {
            find: /^.*\/live-code-runner(?:\.ts)?$/,
            replacement: liveCodeRunnerNoopPath,
          },
          {
            find: /^.*\/agent-llm-ollama-origin-bypass(?:\.ts)?$/,
            replacement: ollamaOriginBypassNoopPath,
          },
          {
            find: /^.*\/local-workers(?:\.ts)?$/,
            replacement: localWorkersNoopPath,
          },
          {
            find: /^.*\/mm-embedding-app(?:\.ts)?$/,
            replacement: localWorkersNoopPath,
          },
        ]
      : []),
    { find: /^.*\/ts-worker-spawner(?:\.ts)?$/, replacement: path.resolve(__dirname, 'src/ui/shared/ext-ts-worker-spawner.ts') },
    { find: '@ext', replacement: path.resolve(__dirname, 'src') },
    { find: '@shared', replacement: path.resolve(__dirname, '../shared') },
    { find: '@', replacement: path.resolve(__dirname, '..') },
  ],
}

/** Strip unused `eval()` inside `@page-agent/page-controller`'s `executeJavascript` method for Chrome Web Store compliance. */
function stripPageControllerEvalPlugin(): Plugin {
  return {
    name: 'strip-page-controller-eval',
    enforce: 'pre',
    transform(code, id) {
      if (!isStoreBuild || !id.includes('@page-agent/page-controller')) {
        return null
      }
      if (!code.includes('eval(')) {
        return null
      }
      return {
        code: code.replace(/eval\(\s*`\(async \(signal\) => \{ \$\{script\} \}\)`\s*\)/g, '(() => { throw new Error("Unsupported operation") })'),
        map: null,
      }
    },
  }
}

const sharedCss: UserConfig['css'] = {
  postcss: path.resolve(__dirname, 'postcss.config.mjs'),
}

const extensionIconsPlugin = Icons({ compiler: 'raw', autoInstall: true })

function copyExtensionAssets(watchMode = false): void {
  if (!existsSync(distDir)) {
    mkdirSync(distDir, { recursive: true })
  }
  const manifestSrc = path.join(__dirname, 'manifest.json')
  const rawManifest = readFileSync(manifestSrc, 'utf-8')
  const version = (pkg as { version?: string }).version ?? '0.1.0'
  const versioned = rawManifest.replace('__VERSION__', version)
  if (isStoreBuild) {
    const parsed = JSON.parse(versioned) as {
      permissions?: string[]
      content_security_policy?: { extension_pages?: string }
    }
    if (Array.isArray(parsed.permissions)) {
      parsed.permissions = parsed.permissions.filter((p) => p !== 'declarativeNetRequest' && p !== 'declarativeNetRequestWithHostAccess')
    }
    if (parsed.content_security_policy?.extension_pages) {
      parsed.content_security_policy.extension_pages = parsed.content_security_policy.extension_pages.replace(/\s*'wasm-unsafe-eval'/g, '')
    }
    writeFileSync(path.join(distDir, 'manifest.json'), JSON.stringify(parsed, null, 2) + '\n', 'utf-8')
  } else {
    writeFileSync(path.join(distDir, 'manifest.json'), versioned, 'utf-8')
  }

  compileExtensionHtml(__dirname, distDir, { isStoreBuild })

  const iconsDir = path.join(__dirname, 'icons')
  const distIconsDir = path.join(distDir, 'icons')
  if (existsSync(iconsDir)) {
    rmSync(distIconsDir, { recursive: true, force: true })
    cpSync(iconsDir, distIconsDir, { recursive: true })
  } else {
    rmSync(distIconsDir, { recursive: true, force: true })
  }

  const localesDir = path.join(__dirname, '_locales')
  const distLocalesDir = path.join(distDir, '_locales')
  if (existsSync(localesDir)) {
    rmSync(distLocalesDir, { recursive: true, force: true })
    cpSync(localesDir, distLocalesDir, { recursive: true })
  } else {
    rmSync(distLocalesDir, { recursive: true, force: true })
  }

  rmSync(path.join(distDir, 'rules'), { recursive: true, force: true })

  const presetDist = path.resolve(__dirname, isStoreBuild ? '../preset/dist-store' : '../preset/dist')
  if (existsSync(path.join(presetDist, 'preset.js'))) {
    cpSync(path.join(presetDist, 'preset.js'), path.join(distDir, 'preset.js'))
  }
  if (existsSync(path.join(presetDist, 'preset-ui.js'))) {
    cpSync(path.join(presetDist, 'preset-ui.js'), path.join(distDir, 'preset-ui.js'))
  }

  const publicRoot = path.resolve(__dirname, '../public')
  for (const tsAsset of ['editor-typescript.js', 'editor-ts-libs.json']) {
    const srcAsset = path.join(publicRoot, tsAsset)
    if (existsSync(srcAsset)) {
      cpSync(srcAsset, path.join(distDir, tsAsset))
    }
  }

  if (watchMode) {
    extensionLog.info('compiled HTML, manifest, icons → dist/')
  }
}

function assertNoModuleSyntax(): void {
  for (const entry of EXTENSION_ENTRIES) {
    const file = path.join(distDir, `${entry.name}.js`)
    if (!existsSync(file)) {
      throw new Error(`${entry.name}.js missing after extension build — dist is incomplete (watch rebuild race?)`)
    }
    const code = readFileSync(file, 'utf-8')
    if (/^\s*import[\s{]/m.test(code) || /^\s*export[\s{]/m.test(code)) {
      throw new Error(`${entry.name}.js still contains import/export — extension bundles must be IIFE-only`)
    }
  }
}

function extensionDefine(devReloadSseUrl: string): UserConfig['define'] {
  return {
    __EXTENSION_DEV_RELOAD_SSE__: JSON.stringify(devReloadSseUrl),
    __EXTENSION_IS_DEV_BUILD__: JSON.stringify(isDevBuild),
    __EXTENSION_IS_STORE_BUILD__: JSON.stringify(isStoreBuild),
  }
}

/**
 * Rebuild any entry whose dist IIFE is missing (common under watch when a primary
 * rebuild overlaps secondary output). Does not empty dist.
 */
async function rebuildMissingEntryBundles(devReloadSseUrl: string): Promise<void> {
  for (const entry of EXTENSION_ENTRIES) {
    const file = path.join(distDir, `${entry.name}.js`)
    if (existsSync(file)) {
      continue
    }
    extensionLog.warn(`${entry.name}.js missing — rebuilding entry`)
    await build(createEntryConfig(entry, false, devReloadSseUrl))
  }
}

function createEntryConfig(entry: (typeof EXTENSION_ENTRIES)[number], emptyOutDir: boolean, devReloadSseUrl: string): InlineConfig {
  return {
    configFile: false,
    root: __dirname,
    define: extensionDefine(devReloadSseUrl),
    build: {
      outDir: distDirName,
      emptyOutDir,
      rollupOptions: {
        input: path.resolve(__dirname, entry.input),
        output: {
          entryFileNames: `${entry.name}.js`,
          /** IIFE: no import/export — safe for content scripts, page inject, popup, and service worker */
          format: 'iife' as const,
          inlineDynamicImports: true,
        },
      },
      target: 'esnext',
      minify: isDevBuild ? false : 'esbuild',
      sourcemap: isDevBuild,
    },
    resolve: sharedResolve,
    css: sharedCss,
    plugins: [stripPageControllerEvalPlugin(), extensionIconsPlugin],
  }
}

const primaryIifeOutput = {
  entryFileNames: `${EXTENSION_ENTRIES[0].name}.js`,
  format: 'iife' as const,
  inlineDynamicImports: true,
}

/** Explicit watch list for EJS pages/partials (include graph is invisible to Rollup). */
function extensionHtmlWatchPlugin(): Plugin {
  return {
    name: 'extension-html-watch',
    apply: 'build',
    buildStart() {
      for (const rel of listExtensionHtmlSources(__dirname)) {
        this.addWatchFile(path.join(__dirname, rel))
      }
    },
  }
}

/** Remove stale chunk output from older multi-input builds. */
function extensionCleanPlugin(): Plugin {
  return {
    name: 'extension-clean',
    buildStart() {
      rmSync(path.join(distDir, 'chunks'), { recursive: true, force: true })
    },
  }
}

/**
 * Vite 6 accepts a single config object only. Build entry[0] via the main Rollup pass;
 * compile remaining entries in closeBundle (one IIFE per entry, deps inlined).
 * Nested builds use configFile:false so this plugin is not re-entered.
 */
/** popup, scripts, servers, content-bridge, page-launcher + shell.css (watch + closeBundle). */
function createWorkerConfig(entry: (typeof EXTENSION_WORKER_ENTRIES)[number]): InlineConfig {
  return {
    configFile: false,
    root: __dirname,
    build: {
      outDir: distDirName,
      emptyOutDir: false,
      rollupOptions: {
        input: path.resolve(__dirname, entry.input),
        output: {
          entryFileNames: `${entry.name}.js`,
          format: 'es' as const,
          inlineDynamicImports: true,
        },
      },
      target: 'esnext',
      minify: false,
      sourcemap: false,
    },
    resolve: sharedResolve,
  }
}

async function buildSecondaryExtensionEntries(devReloadSseUrl: string, watchMode: boolean, generation?: { current: number; mine: number }): Promise<void> {
  const superseded = () => generation != null && generation.mine !== generation.current

  for (let i = 1; i < EXTENSION_ENTRIES.length; i++) {
    if (superseded()) {
      extensionLog.info(`secondary build superseded (gen ${generation!.mine} → ${generation!.current}); aborting`)
      return
    }
    await build(createEntryConfig(EXTENSION_ENTRIES[i], false, devReloadSseUrl))
  }
  if (!isStoreBuild) {
    if (!watchMode) {
      for (const workerEntry of EXTENSION_WORKER_ENTRIES) {
        if (superseded()) return
        await build(createWorkerConfig(workerEntry))
      }
    } else {
      for (const workerEntry of EXTENSION_WORKER_ENTRIES) {
        const workerFile = path.join(distDir, `${workerEntry.name}.js`)
        if (!existsSync(workerFile) && !superseded()) {
          await build(createWorkerConfig(workerEntry))
        }
      }
    }
  } else {
    rmSync(path.join(distDir, 'assets'), { recursive: true, force: true })
    rmSync(path.join(distDir, 'local-llm.worker.js'), { force: true })
    rmSync(path.join(distDir, 'capability-embedding.worker.js'), { force: true })
  }
  if (superseded()) {
    return
  }
  await buildShellCss(__dirname, distDirName)
  if (superseded()) {
    return
  }
  await rebuildMissingEntryBundles(devReloadSseUrl)
  if (superseded()) {
    return
  }
  assertNoModuleSyntax()
  copyExtensionAssets(watchMode)
}

function extensionMultiEntryPlugin(devReload: ReturnType<typeof ensureDevReloadSseServer> | undefined): Plugin {
  let closeBundleQueue: Promise<void> = Promise.resolve()
  let closeNewFileWatcher: (() => void) | undefined
  let touchStampTimer: ReturnType<typeof setTimeout> | undefined
  let watchSecondaryTimer: ReturnType<typeof setTimeout> | undefined
  let watchSecondaryWaiters: Array<{ resolve: () => void; reject: (error: unknown) => void }> = []
  let secondaryGeneration = 0
  const devReloadSseUrl = devReload?.sseUrl ?? ''
  /** Coalesce rapid watch rebuilds so secondary IIFEs are not interrupted mid-pipeline. */
  const watchSecondaryDebounceMs = 160

  function enqueueSecondaryBuild(watchMode: boolean): Promise<void> {
    const mine = ++secondaryGeneration
    const generation = {
      get current() {
        return secondaryGeneration
      },
      mine,
    }
    closeBundleQueue = closeBundleQueue
      .catch(() => undefined)
      .then(async () => {
        if (mine !== secondaryGeneration) {
          return
        }
        await buildSecondaryExtensionEntries(devReloadSseUrl, watchMode, generation)
        if (mine !== secondaryGeneration) {
          return
        }
        if (watchMode && devReload) {
          devReload.scheduleBroadcast()
        }
      })
    return closeBundleQueue
  }

  function scheduleWatchSecondaryBuild(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      watchSecondaryWaiters.push({ resolve, reject })
      clearTimeout(watchSecondaryTimer)
      watchSecondaryTimer = setTimeout(() => {
        watchSecondaryTimer = undefined
        const waiters = watchSecondaryWaiters
        watchSecondaryWaiters = []
        void enqueueSecondaryBuild(true)
          .then(() => {
            for (const waiter of waiters) {
              waiter.resolve()
            }
          })
          .catch((error: unknown) => {
            for (const waiter of waiters) {
              waiter.reject(error)
            }
          })
      }, watchSecondaryDebounceMs)
    })
  }

  return {
    name: 'extension-multi-entry',
    apply: 'build',
    buildStart() {
      ensureDevBuildStamp(__dirname)
      if (!this.meta.watchMode) {
        return
      }
      if (!closeNewFileWatcher) {
        closeNewFileWatcher = watchExtensionNewFiles(__dirname, () => {
          clearTimeout(touchStampTimer)
          touchStampTimer = setTimeout(() => {
            touchDevBuildStamp(__dirname)
          }, 50)
        })
      }
      for (const entry of EXTENSION_ENTRIES) {
        this.addWatchFile(path.resolve(__dirname, entry.input))
      }
      const staticPaths = registerExtensionWatchFiles(__dirname, (id) => {
        this.addWatchFile(id)
      })
      extensionLog.info(`watch: ${EXTENSION_ENTRIES.length} entries + ${staticPaths.length} path(s) via addWatchFile (src glob each buildStart)`)
    },
    closeBundle() {
      const watchMode = this.meta.watchMode
      const run = watchMode ? scheduleWatchSecondaryBuild() : enqueueSecondaryBuild(false)
      return run.catch((err: unknown) => {
        // eslint-disable-next-line no-console -- Vite build pipeline error surface
        console.error('[extension] multi-entry build failed:', err)
        // Keep `vite build --watch` alive — a transient race must not kill the process.
        if (watchMode) {
          return
        }
        throw err
      })
    },
    closeWatcher() {
      clearTimeout(touchStampTimer)
      clearTimeout(watchSecondaryTimer)
      secondaryGeneration += 1
      if (watchSecondaryWaiters.length > 0) {
        const waiters = watchSecondaryWaiters
        watchSecondaryWaiters = []
        for (const waiter of waiters) {
          waiter.reject(new Error('Extension watch build closed'))
        }
      }
      closeNewFileWatcher?.()
      closeNewFileWatcher = undefined
    },
  }
}

const primaryEntry = EXTENSION_ENTRIES[0]

export default defineConfig((): UserConfig => {
  const devReload = isWatch ? ensureDevReloadSseServer() : undefined
  const devReloadSseUrl = devReload?.sseUrl ?? ''

  return {
    root: __dirname,
    define: extensionDefine(devReloadSseUrl),
    plugins: [stripPageControllerEvalPlugin(), extensionCleanPlugin(), extensionHtmlWatchPlugin(), extensionMultiEntryPlugin(devReload), extensionIconsPlugin],
    build: {
      outDir: distDirName,
      /** Watch: never empty dist mid-pipeline (closeBundle still writing popup/scripts/…). */
      emptyOutDir: !isWatch,
      /** `build.watch` enables watch mode whenever set — only turn on with --watch */
      ...(isWatch
        ? {
            watch: {
              exclude: ['dist/**', 'dist-store/**', 'node_modules/**'],
            },
          }
        : {}),
      rollupOptions: {
        input: path.resolve(__dirname, primaryEntry.input),
        output: primaryIifeOutput,
      },
      target: 'esnext',
      minify: isDevBuild ? false : 'esbuild',
      sourcemap: isDevBuild,
    },
    resolve: sharedResolve,
    css: sharedCss,
  }
})
