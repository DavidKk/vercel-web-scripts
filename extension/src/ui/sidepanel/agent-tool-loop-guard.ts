/**
 * Re-exported from shared agent core so In-Page Agent and Sidepanel share the same loop guard.
 */
export {
  fingerprintToolCall,
  fingerprintToolRound,
  hasRepeatingToolCycle,
  MAX_AGENT_SAFETY_ROUNDS,
  MIN_REPEATS_IDENTICAL_ROUND,
  MIN_REPEATS_MULTI_STEP_CYCLE,
  stableStringify,
} from '@shared/agent/agent-loop-guard'
