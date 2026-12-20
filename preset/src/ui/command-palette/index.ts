/**
 * Command registry for the unified Kiki Pill command mode (`>` / `/` prefix or Cmd+Shift+P / double-tap `` ` ``).
 * Scripts register commands via `GME_registerCommandPaletteCommand()`.
 *
 * The standalone `<vercel-web-script-command-palette>` modal has been merged into `<vws-agent-pill>`.
 */

import { sortCommandPaletteCommands } from './sort-commands'

export interface CommandPaletteCommand {
  id: string
  /** Optional alias for `title` (some scripts use `text`). */
  text?: string
  /** Matching keywords. Optional so scripts can rely on `onShow/onShown` gating. */
  keywords?: string[]
  /** Command title for matching/rendering. Optional if `text` is provided. */
  title?: string
  /** Plain text or emoji; escaped when rendered. */
  icon?: string
  /** Raw HTML (e.g. inline SVG from unplugin-icons ?raw). Used when set, else icon. */
  iconHtml?: string
  hint?: string
  /**
   * Boost sort order: only `page` (本页) moves non-DEBUG commands to the top.
   * Title / `text` may also infer page scope (e.g. "本页"); `hint` / `keywords` do not.
   */
  contextScope?: 'page' | 'domain'
  /**
   * Backward-compatible alias for `onShown`.
   * (Some scripts use `onShow` name.)
   */
  onShow?: (input: string) => boolean
  /**
   * Optional gate to decide whether this command should be shown in the dropdown.
   * Called with the current user input (trimmed, not lowercased).
   * Return `false` to hide the item even if title/keywords match.
   */
  onShown?: (input: string) => boolean
  /**
   * Called when user selects this command.
   * `input` is the current trimmed query text (after any leading `>` or `/`).
   */
  action: (input?: string) => void
}

const COMMAND_PALETTE_BACKLOG_KEY = '__VWS_COMMAND_PALETTE_COMMANDS__'
const REGISTERED_COMMANDS: CommandPaletteCommand[] = []
const LISTENERS = new Set<() => void>()

function emitChange(): void {
  for (const listener of LISTENERS) {
    try {
      listener()
    } catch {
      // keep notifying remaining listeners
    }
  }
}

function upsertCommand(command: CommandPaletteCommand): void {
  if (!command || typeof command.id !== 'string' || !command.id) return
  const idx = REGISTERED_COMMANDS.findIndex((c) => c.id === command.id)
  if (idx >= 0) {
    REGISTERED_COMMANDS[idx] = command
  } else {
    REGISTERED_COMMANDS.push(command)
  }
}

/**
 * Replay persistent global backlog (populated by global-registry).
 * Allows `document-start` scripts to register reliably before preset-ui mounts.
 */
function drainGlobalPreCommands(): void {
  const gt = globalThis as Record<string, unknown>
  const g = gt.__GLOBAL__ && typeof gt.__GLOBAL__ === 'object' ? (gt.__GLOBAL__ as Record<string, unknown>) : gt
  const backlog = g[COMMAND_PALETTE_BACKLOG_KEY]
  if (!Array.isArray(backlog) || backlog.length === 0) return

  for (const cmd of backlog) {
    if (cmd && typeof cmd === 'object' && typeof (cmd as CommandPaletteCommand).id === 'string') {
      upsertCommand(cmd as CommandPaletteCommand)
    }
  }
}

/**
 * Register (or replace by `id`) a command shown inside the unified Kiki Pill command menu.
 */
export function GME_registerCommandPaletteCommand(command: CommandPaletteCommand): void {
  drainGlobalPreCommands()
  upsertCommand(command)
  emitChange()
}

/**
 * Return all currently registered commands in registration order.
 */
export function getCommandPaletteCommands(): CommandPaletteCommand[] {
  drainGlobalPreCommands()
  return [...REGISTERED_COMMANDS]
}

/**
 * Filter and sort registered commands for a command-mode query (already stripped of leading `>` / `/`).
 */
export function filterCommandPaletteCommands(query: string): CommandPaletteCommand[] {
  drainGlobalPreCommands()
  const raw = query.trim()
  const q = raw.toLowerCase()

  const list = REGISTERED_COMMANDS.filter((cmd) => {
    let titleOrKeywordMatch = true
    if (q) {
      const titleText = cmd.title ?? cmd.text ?? ''
      const titleMatch = titleText.toLowerCase().includes(q)
      const keywordMatch = (cmd.keywords ?? []).some((k) => k.toLowerCase().includes(q))
      const hintMatch = (cmd.hint ?? '').toLowerCase().includes(q)
      titleOrKeywordMatch = titleMatch || keywordMatch || hintMatch
    }

    const gate = cmd.onShown ?? cmd.onShow
    const gateAllows = typeof gate === 'function' ? Boolean(gate(raw)) : true
    return titleOrKeywordMatch && gateAllows
  })

  return sortCommandPaletteCommands(list)
}

/**
 * Subscribe to command registration changes.
 */
export function subscribeCommandPaletteCommands(listener: () => void): () => void {
  LISTENERS.add(listener)
  return () => {
    LISTENERS.delete(listener)
  }
}

/**
 * Open the unified Kiki Pill directly in command mode (`>` prefix).
 */
export function GME_openCommandPalette(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('vws:agent_open', { detail: { mode: 'command' } }))
}

// Replay early script registrations.
// Dev-only DEBUG commands are registered from `preset/src/entry-ui.ts` so the pure registry
// module can also be imported safely by Magky Server (`InPageAgentPillHost`).
drainGlobalPreCommands()
