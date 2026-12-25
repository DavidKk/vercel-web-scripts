/**
 * Shared client for connecting stateless UI views (Native Side Panel, `<magky-agent-pill>`,
 * and `<magky-agent-drawer>`) to the Extension Service Worker's `AgentRuntimeEngine`.
 *
 * Disconnecting or destroying this client NEVER aborts an in-flight background Agent run;
 * only an explicit `sendCommand({ type: 'stop_run' })` aborts execution.
 */

import {
  type ActiveAgentRunSnapshot,
  AGENT_RUNTIME_SYNC_PORT,
  type AgentChatSessionSummary,
  type AgentRuntimeClientCommand,
  type AgentRuntimeServerEvent,
  type AgentRuntimeUiMessage,
} from './runtime-sync'

/**
 * Cached client-side projection of the Background Agent Runtime state.
 */
export interface AgentRuntimeClientState {
  /** Whether the client has received at least one `state_sync` from Background */
  hydrated: boolean
  /** Currently executing run snapshot, or null when idle */
  activeRun: ActiveAgentRunSnapshot | null
  /** Active persisted session ID, or null when viewing an empty draft */
  activeSessionId: string | null
  /** Persisted session summaries */
  sessions: AgentChatSessionSummary[]
  /** Messages belonging to `activeSessionId` */
  activeMessages: AgentRuntimeUiMessage[]
}

/** Listener callback invoked whenever a server event updates the runtime client state. */
export type AgentRuntimeSyncListener = (event: AgentRuntimeServerEvent, state: AgentRuntimeClientState) => void

/**
 * Check whether the current environment is an Extension context capable of opening
 * a `chrome.runtime.connect` port to the Background `AgentRuntimeEngine`.
 * @returns True when `chrome.runtime.id` and `chrome.runtime.connect` are available
 */
export function hasExtensionRuntimeSync(): boolean {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome?.runtime?.id) && typeof chrome?.runtime?.connect === 'function'
  } catch {
    return false
  }
}

/**
 * Manages a resilient `chrome.runtime.Port` subscription to `AGENT_RUNTIME_SYNC_PORT`
 * with automatic lazy reconnection across MV3 Service Worker idle cycles.
 */
export class AgentRuntimeSyncClient {
  private port: chrome.runtime.Port | null = null
  private destroyed = false
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private readonly listeners = new Set<AgentRuntimeSyncListener>()
  private state: AgentRuntimeClientState = {
    hydrated: false,
    activeRun: null,
    activeSessionId: null,
    sessions: [],
    activeMessages: [],
  }

  /**
   * Read the latest cached runtime state snapshot.
   * @returns Current client state
   */
  getState(): AgentRuntimeClientState {
    return this.state
  }

  /**
   * Subscribe to real-time runtime events from Background.
   * Connects the underlying port automatically if not yet connected.
   * @param listener Event and state callback
   * @returns Unsubscribe function
   */
  subscribe(listener: AgentRuntimeSyncListener): () => void {
    this.listeners.add(listener)
    this.ensureConnected()
    if (this.state.hydrated) {
      listener(
        {
          type: 'state_sync',
          activeRun: this.state.activeRun,
          activeSessionId: this.state.activeSessionId,
          sessions: this.state.sessions,
          activeMessages: this.state.activeMessages,
        },
        this.state
      )
    }
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Send an intent command (`start_run`, `stop_run`, `resolve_approval`, session actions) to Background.
   * @param command Client command payload
   * @returns True if posted to an active port, false if extension context was unavailable
   */
  sendCommand(command: AgentRuntimeClientCommand): boolean {
    if (this.destroyed || !hasExtensionRuntimeSync()) {
      return false
    }
    const port = this.ensureConnected()
    if (!port) {
      return false
    }
    try {
      port.postMessage(command)
      return true
    } catch {
      this.port = null
      const retryPort = this.ensureConnected()
      if (!retryPort) return false
      try {
        retryPort.postMessage(command)
        return true
      } catch {
        return false
      }
    }
  }

  /**
   * Disconnect the runtime port and release listeners without aborting any background Agent run.
   */
  destroy(): void {
    this.destroyed = true
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.listeners.clear()
    if (this.port) {
      try {
        this.port.disconnect()
      } catch {
        // Ignore disconnect errors when context is invalidated
      }
      this.port = null
    }
  }

  private ensureConnected(): chrome.runtime.Port | null {
    if (this.destroyed || !hasExtensionRuntimeSync()) {
      return null
    }
    if (this.port) {
      return this.port
    }
    try {
      const port = chrome.runtime.connect({ name: AGENT_RUNTIME_SYNC_PORT })
      this.port = port
      port.onMessage.addListener((raw: unknown) => {
        this.handleServerEvent(raw as AgentRuntimeServerEvent)
      })
      port.onDisconnect.addListener(() => {
        void chrome.runtime?.lastError
        if (this.port === port) {
          this.port = null
        }
        if (!this.destroyed && this.listeners.size > 0 && hasExtensionRuntimeSync()) {
          this.scheduleReconnect()
        }
      })
      return port
    } catch {
      this.port = null
      return null
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.destroyed) {
      return
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (!this.destroyed && this.listeners.size > 0) {
        const port = this.ensureConnected()
        try {
          port?.postMessage({ type: 'get_state' } satisfies AgentRuntimeClientCommand)
        } catch {
          // Ignore
        }
      }
    }, 400)
  }

  private handleServerEvent(event: AgentRuntimeServerEvent): void {
    if (!event || typeof event !== 'object') {
      return
    }
    if (event.type === 'state_sync') {
      this.state = {
        hydrated: true,
        activeRun: event.activeRun,
        activeSessionId: event.activeSessionId,
        sessions: event.sessions,
        activeMessages: event.activeMessages,
      }
    } else if (event.type === 'run_updated') {
      this.state = {
        ...this.state,
        activeRun: event.activeRun,
      }
    } else if (event.type === 'run_finished') {
      if (this.state.activeRun?.runId === event.runId) {
        this.state = {
          ...this.state,
          activeRun: null,
        }
      }
    }

    for (const listener of this.listeners) {
      listener(event, this.state)
    }
  }
}
