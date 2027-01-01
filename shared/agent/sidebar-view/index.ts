export { SIDEBAR_ICONS, type SidebarIconName } from './sidebar-icons'
export { renderAgentMarkdownToHtml } from './sidebar-markdown'
export { SidebarSlashMenuController, type SidebarSlashMenuOptions } from './sidebar-slash-menu'
export { buildInjectedDrawerShellHtml, buildSidebarEmptyStateHtml, createSidebarMessageElement, SIDEBAR_QUICK_PROMPTS, type SidebarQuickPromptSpec } from './sidebar-template'
export {
  type AgentThinkingOutcome,
  createSidebarThinkingCard,
  finalizeSidebarThinkingCard,
  formatThinkingDuration,
  setSidebarThinkingProgress,
  type SidebarThinkingCardHooks,
  updateSidebarThinkingCard,
} from './sidebar-thinking-card'
export { mountUpgradeCountdownBanner, type UpgradeBannerDecision, type UpgradeBannerHandle, type UpgradeBannerOptions } from './sidebar-upgrade-banner'
export { mountSidebarWakeBanner, type WakeBannerDecision, type WakeBannerHandle } from './sidebar-wake-banner'
