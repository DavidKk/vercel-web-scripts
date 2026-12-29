/**
 * Command registry for the unified Kiki Pill command mode (`>` / `/` prefix or Cmd+Shift+P / double-tap `` ` ``).
 * Scripts register commands via `GME_registerCommandPaletteCommand()`.
 *
 * The standalone command-palette modal has been merged into `<magky-agent-pill>`.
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
const CMD_SYNC_EVENT = 'vws:command_palette_sync'
const CMD_REQUEST_SYNC_EVENT = 'vws:command_palette_request_sync'
const CMD_EXEC_EVENT = 'vws:command_palette_exec'
const WORLD_INSTANCE_ID = `w_${Math.random().toString(36).slice(2, 10)}`

interface SerializedPaletteCommand {
  id: string
  text?: string
  title?: string
  keywords?: string[]
  icon?: string
  iconHtml?: string
  hint?: string
  contextScope?: 'page' | 'domain'
}

const LOCAL_COMMAND_IDS = new Set<string>()
const REGISTERED_COMMANDS: CommandPaletteCommand[] = []
const LISTENERS = new Set<() => void>()
let crossWorldBridgeInstalled = false

function emitChange(): void {
  for (const listener of LISTENERS) {
    try {
      listener()
    } catch {
      // keep notifying remaining listeners
    }
  }
}

function broadcastLocalCommandsToOtherWorlds(): void {
  if (typeof window === 'undefined') return
  const localCommands: SerializedPaletteCommand[] = REGISTERED_COMMANDS.filter((c) => LOCAL_COMMAND_IDS.has(c.id)).map((c) => ({
    id: c.id,
    ...(c.text !== undefined ? { text: c.text } : {}),
    ...(c.title !== undefined ? { title: c.title } : {}),
    ...(c.keywords !== undefined ? { keywords: c.keywords } : {}),
    ...(c.icon !== undefined ? { icon: c.icon } : {}),
    ...(c.iconHtml !== undefined ? { iconHtml: c.iconHtml } : {}),
    ...(c.hint !== undefined ? { hint: c.hint } : {}),
    ...(c.contextScope !== undefined ? { contextScope: c.contextScope } : {}),
  }))
  if (localCommands.length === 0) return
  try {
    window.dispatchEvent(
      new CustomEvent(CMD_SYNC_EVENT, {
        detail: JSON.stringify({ worldId: WORLD_INSTANCE_ID, commands: localCommands }),
      })
    )
  } catch {
    // Ignore cross-world serialization errors
  }
}

function upsertCommand(command: CommandPaletteCommand, isLocal = true): void {
  if (!command || typeof command.id !== 'string' || !command.id) return
  if (isLocal) {
    LOCAL_COMMAND_IDS.add(command.id)
  } else if (LOCAL_COMMAND_IDS.has(command.id)) {
    return
  }
  const idx = REGISTERED_COMMANDS.findIndex((c) => c.id === command.id)
  if (idx >= 0) {
    REGISTERED_COMMANDS[idx] = command
  } else {
    REGISTERED_COMMANDS.push(command)
  }
}

function ensureCrossWorldCommandBridge(): void {
  if (crossWorldBridgeInstalled || typeof window === 'undefined') return
  crossWorldBridgeInstalled = true

  window.addEventListener(CMD_SYNC_EVENT, (event: Event) => {
    const raw = (event as CustomEvent<unknown>).detail
    if (typeof raw !== 'string') return
    try {
      const parsed = JSON.parse(raw) as { worldId?: string; commands?: SerializedPaletteCommand[] }
      if (!parsed || parsed.worldId === WORLD_INSTANCE_ID || !Array.isArray(parsed.commands)) return
      let changed = false
      for (const item of parsed.commands) {
        if (!item || typeof item.id !== 'string' || !item.id || LOCAL_COMMAND_IDS.has(item.id)) continue
        const cmdId = item.id
        upsertCommand(
          {
            ...item,
            action: (input?: string) => {
              window.dispatchEvent(
                new CustomEvent(CMD_EXEC_EVENT, {
                  detail: JSON.stringify({ id: cmdId, input: input ?? '' }),
                })
              )
            },
          },
          false
        )
        changed = true
      }
      if (changed) {
        emitChange()
      }
    } catch {
      // Ignore malformed cross-world payload
    }
  })

  window.addEventListener(CMD_REQUEST_SYNC_EVENT, () => {
    drainGlobalPreCommands()
    broadcastLocalCommandsToOtherWorlds()
  })

  window.addEventListener(CMD_EXEC_EVENT, (event: Event) => {
    const raw = (event as CustomEvent<unknown>).detail
    if (typeof raw !== 'string') return
    try {
      const parsed = JSON.parse(raw) as { id?: string; input?: string }
      if (!parsed?.id || !LOCAL_COMMAND_IDS.has(parsed.id)) return
      const localCmd = REGISTERED_COMMANDS.find((c) => c.id === parsed.id)
      localCmd?.action(parsed.input)
    } catch {
      // Ignore errors from user script command handlers
    }
  })

  try {
    window.dispatchEvent(new CustomEvent(CMD_REQUEST_SYNC_EVENT))
  } catch {
    // Ignore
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
  ensureCrossWorldCommandBridge()
  drainGlobalPreCommands()
  upsertCommand(command, true)
  emitChange()
  broadcastLocalCommandsToOtherWorlds()
}

/**
 * Return all currently registered commands in registration order.
 */
export function getCommandPaletteCommands(): CommandPaletteCommand[] {
  ensureCrossWorldCommandBridge()
  drainGlobalPreCommands()
  return [...REGISTERED_COMMANDS]
}

/**
 * Filter and sort registered commands for a command-mode query (already stripped of leading `>` / `/`).
 */
export function filterCommandPaletteCommands(query: string): CommandPaletteCommand[] {
  ensureCrossWorldCommandBridge()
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
  ensureCrossWorldCommandBridge()
  LISTENERS.add(listener)
  return () => {
    LISTENERS.delete(listener)
  }
}

/**
 * Open the unified Kiki Pill directly in command mode (`>` prefix).
 * @returns Nothing
 */
export function GME_openCommandPalette(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('vws:agent_open', { detail: { mode: 'command' } }))
}

/**
 * Initialize the cross-world command palette bridge and replay early pre-registered commands.
 * Invoked explicitly by `preset-ui.js` (`entry-ui.ts`) so importing this module in
 * `content-bridge.js` never attaches window listeners or dispatches events on disabled tabs.
 * @returns Nothing
 */
export function initCommandPaletteBridge(): void {
  ensureCrossWorldCommandBridge()
  drainGlobalPreCommands()
  broadcastLocalCommandsToOtherWorlds()
}
