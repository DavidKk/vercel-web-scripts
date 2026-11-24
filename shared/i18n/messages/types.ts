/**
 * Message tree type contract for i18n dictionaries.
 */

export interface CommonMessages {
  close: string
  save: string
  delete: string
  cancel: string
  confirm: string
  refresh: string
  loading: string
  back: string
  add: string
  edit: string
  active: string
  enabled: string
  disabled: string
  copy: string
  copied: string
  search: string
  all: string
  none: string
  error: string
  success: string
  ok: string
  clear: string
  reset: string
  reload: string
  update: string
}

export interface PopupMessages {
  title: string
  subtitleNotConfigured: string
  extensionEnabled: string
  thisTabOnly: string
  allTabs: string
  reloadExtension: string
  servers: string
  updateRuntime: string
  syncRules: string
  resetState: string
  resetConfirm: string
  shellNetwork: string
  logger: string
  loggerConsole: string
  loggerViewer: string
  loggerOff: string
  manageScripts: string
  manageLocalRules: string
  quickAddLocalRule: string
  summonInPageAgent: string
  agentSidePanel: string
  newVersion: string
  downloadLatest: string
  quickRuleTitle: string
  addLocalRule: string
  patternPlaceholder: string
}

export interface NavMessages {
  servers: string
  scripts: string
  permissions: string
  rules: string
  logs: string
  models: string
  agents: string
  kicker: string
}

export interface ServersMessages {
  title: string
  desc: string
  testAll: string
  addServer: string
  noServers: string
  editorTitle: string
  editorDesc: string
  noServerSelected: string
  noServerHint: string
  label: string
  labelPlaceholder: string
  labelDesc: string
  serverUrl: string
  serverUrlDesc: string
  scriptKey: string
  scriptKeyDesc: string
  gmScope: string
  gmScopeDesc: string
  permissionMode: string
  permissionModeDesc: string
  apiKey: string
  syncRules: string
  autoUpdate: string
  testing: string
  testConnection: string
  deleteServer: string
  saveServer: string
  deleteConfirm: string
}

export interface ScriptsMessages {
  title: string
  desc: string
  searchPlaceholder: string
  allScripts: string
  installedOnly: string
  uninstalledOnly: string
  allServices: string
  searchServices: string
  colName: string
  colService: string
  colMatchRules: string
  colActions: string
  install: string
  uninstall: string
  editInWeb: string
  noScripts: string
  totalCount: string
}

export interface PermissionsMessages {
  title: string
  desc: string
  searchPlaceholder: string
  allPolicies: string
  allow: string
  ask: string
  deny: string
  clearAll: string
  clearConfirm: string
  loading: string
  noPermissions: string
}

export interface RulesMessages {
  title: string
  desc: string
  addRule: string
  noRules: string
  editorTitle: string
  editorDesc: string
  noRuleSelected: string
  noRuleHint: string
  ruleBasics: string
  ruleMode: string
  ruleModeHint: string
  patternTemplate: string
  patternTemplateHint: string
  pattern: string
  script: string
  deleteRule: string
  saveRule: string
}

export interface LogsMessages {
  title: string
  desc: string
  follow: string
  copyAll: string
  clearAll: string
  incognito: string
  filter: string
  levelDebug: string
  levelInfo: string
  levelWarn: string
  levelError: string
  searchLogs: string
  noLogs: string
}

export interface ModelsMessages {
  title: string
  desc: string
  addChannel: string
  active: string
  setActive: string
  testConnection: string
  testing: string
  delete: string
  save: string
  deleteConfirm: string
  loading: string
  noneConfigured: string
  editChannel: string
  channelSection: string
  connectionSection: string
  filterSection: string
  provider: string
  providerDesc: string
  channelName: string
  channelNameDesc: string
  baseUrl: string
  baseUrlHint: string
  modelsEndpoint: string
  modelsEndpointHint: string
  modelId: string
  modelIdHint: string
  apiKey: string
  apiKeyHint: string
  fetchModels: string
  fetchingModels: string
  fetchModelsSuccess: string
  fetchModelsFailed: string
  selectOrTypeModel: string
  selectOrTypeBaseUrl: string
  whitelist: string
  whitelistHint: string
  blacklist: string
  blacklistHint: string
  connectionSuccessful: string
  connectionFailed: string
  pillSettingsTitle: string
  pillSettingsMeta: string
  showPillTitle: string
  showPillHint: string
  showPillDesc: string
  noChannelSelected: string
  selectOrAddHint: string
  saved: string
  toggleApiKey: string
}

export interface AgentMessages {
  barPlaceholder: string
  barAria: string
  barDragHint: string
  barClose: string
  restoreQuickAnswer: string
  restoreQuickAnswerHint: string
  quickSwitchModel: string
  modelProvider: string
  modelName: string
  allowAllTitle: string
  allowAllDesc: string
  manageSettingsLink: string
  openAgentSettings: string
  send: string
  showPillTitle: string
  showPillDesc: string
  cmdOpenInPage: string
  cmdOpenInPageHint: string
  contextMenuOpen: string
  quickCardTitle: string
  quickCardMinimize: string
  quickCardClose: string
  liveCodeTitle: string
  runOnPage: string
  running: string
  runCompleted: string
  runFailed: string
  undoModifications: string
  undone: string
  saveAsScript: string
  customModelSuffix: string
}

export interface SidepanelMessages {
  title: string
  newChat: string
  noChats: string
  chats: string
  settings: string
  backToChat: string
  startConversation: string
  startHint: string
  checkingTools: string
  messagePlaceholder: string
  selectModel: string
  stop: string
  send: string
  provider: string
  apiKey: string
  apiKeyHint: string
  saveLlm: string
  toolScope: string
  savePrefs: string
}

export interface LocaleMessages {
  label: string
  switch: string
  auto: string
}

export interface ThemeMessages {
  label: string
  switch: string
  auto: string
  autoDesc: string
  light: string
  dark: string
}

export interface AgentsMessages {
  title: string
  desc: string
  modelsNav: string
  inPageNav: string
  inPageTitle: string
  inPageDesc: string
  showPillTitle: string
  showPillHint: string
  showPillDesc: string
  shortcutTitle: string
  shortcutDesc: string
  positionTitle: string
  positionDesc: string
  posBottomRight: string
  posBottomLeft: string
  posTopRight: string
  posTopLeft: string
  themeTitle: string
  themeDesc: string
  whitelistTitle: string
  whitelistDesc: string
  blacklistTitle: string
  blacklistDesc: string
  saved: string
}

export interface MessageTree {
  common: CommonMessages
  popup: PopupMessages
  nav: NavMessages
  servers: ServersMessages
  scripts: ScriptsMessages
  permissions: PermissionsMessages
  rules: RulesMessages
  logs: LogsMessages
  models: ModelsMessages
  agent: AgentMessages
  agents: AgentsMessages
  sidepanel: SidepanelMessages
  locale: LocaleMessages
  theme: ThemeMessages
}
