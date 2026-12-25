/**
 * Shared contract for the single Background Agent Runtime Engine and all stateless UI views
 * (Chrome Native Side Panel, in-page `<magky-agent-pill>`, and in-page `<magky-agent-drawer>`).
 */

/** Chrome runtime port name used for real-time Agent runtime state synchronization. */
export const AGENT_RUNTIME_SYNC_PORT = 'mm-agent-runtime-sync'

/**
 * Persisted and streamed chat UI message shared across Side Panel, Pill, and Drawer.
 */
export type AgentRuntimeUiMessage =
  | {
      /** Unique message identifier */
      id: string
      /** User turn */
      kind: 'user'
      /** User-visible text (clean display text, never internal multi-line SOP blocks) */
      text: string
      /** Creation timestamp in epoch ms */
      createdAt: number
    }
  | {
      /** Unique message identifier */
      id: string
      /** Assistant turn */
      kind: 'assistant'
      /** Markdown response text */
      text: string
      /** Creation timestamp in epoch ms */
      createdAt: number
    }
  | {
      /** Unique message identifier */
      id: string
      /** Tool execution record */
      kind: 'tool'
      /** Canonical tool name */
      name: string
      /** Redacted tool arguments */
      args: Record<string, unknown>
      /** Whether tool execution succeeded */
      ok: boolean
      /** Short human-readable summary */
      summary: string
      /** Creation timestamp in epoch ms */
      createdAt: number
    }

/**
 * Lightweight chat session summary for session switchers in Side Panel and Drawer.
 */
export interface AgentChatSessionSummary {
  /** Session UUID */
  id: string
  /** Display title derived from the first user message */
  title: string
  /** Total messages in this session */
  messageCount: number
  /** Session creation timestamp in epoch ms */
  createdAt: number
  /** Last update timestamp in epoch ms */
  updatedAt: number
}

/**
 * Single Thinking step inside the Codex-style collapsible Thinking card.
 */
export interface AgentThinkingStepSnapshot {
  /** Step identifier */
  id: string
  /** Short phase label (e.g. "Connecting to page…") */
  label: string
  /** Optional detailed log line */
  detail?: string
  /** Step timestamp in epoch ms */
  ts: number
}

/**
 * Pending tool authorization prompt synchronized across all open views.
 */
export interface AgentPendingApprovalSnapshot {
  /** Unique approval request identifier */
  approvalId: string
  /** Parent run identifier */
  runId: string
  /** Tool name awaiting user confirmation */
  tool: string
  /** Redacted tool parameters */
  params: Record<string, unknown>
  /** Creation timestamp in epoch ms */
  createdAt: number
}

/**
 * Complete real-time snapshot of an in-flight Agent run in the Extension Service Worker.
 * Any newly opened view (Side Panel, Pill, or Drawer) hydrates mid-run in 0ms from this snapshot.
 */
export interface ActiveAgentRunSnapshot {
  /** Unique run identifier */
  runId: string
  /** Trace identifier for Agent logs */
  traceId: string
  /** Target chat session identifier */
  sessionId: string
  /** Target browser tab identifier, if bound to a tab */
  tabId: number | null
  /** Target tab URL at run start */
  tabUrl: string
  /** Current execution status */
  status: 'running' | 'waiting_approval'
  /** Run start timestamp in epoch ms */
  startedAt: number
  /** Clean user-visible message shown in chat bubbles */
  userDisplayText: string
  /** Current short status label shown in Thinking header / Pill status bar */
  phaseLabel: string
  /** Accumulated Thinking steps for the Thinking card */
  thinkingSteps: AgentThinkingStepSnapshot[]
  /** Live partial markdown text streamed so far in the current assistant round */
  streamingAssistantText: string
  /** Pending tool permission approval when status is `waiting_approval` */
  pendingApproval: AgentPendingApprovalSnapshot | null
}

/**
 * Intent commands sent from any UI view (Pill, Side Panel, or Drawer) to Background.
 */
export type AgentRuntimeClientCommand =
  | {
      /** Start a new Agent run in Background */
      type: 'start_run'
      /** Clean text displayed in the user's chat bubble and session title */
      displayText: string
      /** Optional expanded internal instructions sent only to the LLM (e.g. Pattern 3 wake SOP) */
      executionPrompt?: string
      /** Optional explicit skill ID or name for full `SKILL.md` prompt injection */
      explicitSkillId?: string
      /** Single-run Allow All flag bypassing write-tool confirmation prompts */
      allowAll?: boolean
      /** Prefer a non-small L2 large model profile when available (e.g. Pattern 3 wake materialization) */
      preferLargeModel?: boolean
      /** Target tab ID (auto-filled by content-script sender or active tab query when omitted) */
      tabId?: number
      /** Target tab URL */
      tabUrl?: string
      /** Optional existing session ID to append to */
      sessionId?: string | null
      /** Originating UI surface for trace attribution */
      source?: 'extension-sidepanel' | 'extension-pill'
    }
  | {
      /** Explicitly abort the in-flight Agent run */
      type: 'stop_run'
      /** Optional runId guard */
      runId?: string
    }
  | {
      /** Approve or reject a pending sensitive tool call */
      type: 'resolve_approval'
      /** Target approvalId */
      approvalId: string
      /** True to approve execution, false to reject */
      approved: boolean
    }
  | {
      /** Switch the active chat session (`null` enters an empty draft view) */
      type: 'switch_session'
      /** Session ID or null */
      sessionId: string | null
    }
  | {
      /** Enter a fresh unsaved empty chat draft (`activeSessionId = null`) */
      type: 'new_session'
    }
  | {
      /** Delete a persisted chat session by ID */
      type: 'delete_session'
      /** Session ID to remove */
      sessionId: string
    }
  | {
      /** Request an immediate `state_sync` broadcast */
      type: 'get_state'
    }

/**
 * Real-time events broadcast from Background to all connected UI views.
 */
export type AgentRuntimeServerEvent =
  | {
      /** Full session + active run state snapshot */
      type: 'state_sync'
      /** Currently executing run, or null when idle */
      activeRun: ActiveAgentRunSnapshot | null
      /** Currently selected session ID, or null for empty draft */
      activeSessionId: string | null
      /** Available persisted sessions sorted newest-first */
      sessions: AgentChatSessionSummary[]
      /** Messages belonging to `activeSessionId` (empty when `activeSessionId` is null) */
      activeMessages: AgentRuntimeUiMessage[]
    }
  | {
      /** Incremental update to the currently executing run */
      type: 'run_updated'
      /** Latest active run snapshot */
      activeRun: ActiveAgentRunSnapshot
    }
  | {
      /** Notification emitted when a run finishes, is stopped, or errors */
      type: 'run_finished'
      /** Finished run ID */
      runId: string
      /** Session ID where turns were persisted */
      sessionId: string
      /** Terminal run outcome */
      outcome: 'done' | 'stopped' | 'error'
      /** Final assistant markdown text */
      assistantText: string
      /** Error message when `outcome === 'error'` */
      error?: string
    }
