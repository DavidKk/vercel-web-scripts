import { t } from '@shared/i18n'

import { ADMIN_PAGE } from '../../shared/admin-page-url'
import { buildRulesHash, parseRulesHash, type RulesHashRoute } from '../rules/mm-rules-hash'
import { buildScriptsHash, parseScriptsHashSegment, type ScriptsHashRoute } from '../scripts/mm-scripts-hash'

export { ADMIN_PAGE }

export type AdminTab = 'servers' | 'scripts' | 'vault' | 'agents' | 'logs' | 'settings' | 'permissions' | 'rules' | 'models'
export type ScriptsSubview = 'scripts' | 'permissions' | 'rules'
export type VaultSubview = 'vault' | 'settings'
export type VaultSettingsPage = 'passphrase' | 'pair' | 'webauthn' | 'totp' | 'reset' | 'backup'
export type AgentsSubview = 'models' | 'embedding' | 'inpage'
export type LogsSubview = 'logs' | 'agent'
export type SettingsSubview = 'general' | 'logs'

const VAULT_SETTINGS_PAGES = new Set<VaultSettingsPage>(['passphrase', 'pair', 'webauthn', 'totp', 'reset', 'backup'])

const EMPTY_SCRIPTS_ROUTE: ScriptsHashRoute = { kind: 'empty' }
const EMPTY_RULES_ROUTE: RulesHashRoute = { kind: 'empty' }

export type AdminRoute = {
  tab: AdminTab
  subview?: string
  vaultSettingsPage?: VaultSettingsPage
  serviceId?: string
  rules: RulesHashRoute
  scripts: ScriptsHashRoute
}

/** Parse `admin.html` location hash into tab + optional sub-routes. */
export function parseAdminHash(hash: string): AdminRoute {
  const raw = (hash.startsWith('#') ? hash.slice(1) : hash).trim()
  if (!raw || raw === 'servers') {
    return { tab: 'servers', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw.startsWith('servers/')) {
    const serviceId = decodeURIComponent(raw.slice('servers/'.length)).trim()
    return serviceId
      ? { tab: 'servers', serviceId, rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
      : { tab: 'servers', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw === 'logs' || raw === 'logs/operations' || raw === 'scripts/logs') {
    return { tab: 'logs', subview: 'logs', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw === 'logs/agent') {
    return { tab: 'logs', subview: 'agent', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw === 'general' || raw === 'settings' || raw === 'settings/general') {
    return { tab: 'settings', subview: 'general', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw === 'logs/settings' || raw === 'settings/logs') {
    return { tab: 'settings', subview: 'logs', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw === 'vault/settings' || raw.startsWith('vault/settings/')) {
    const seg = raw === 'vault/settings' ? '' : decodeURIComponent(raw.slice('vault/settings/'.length)).split('/')[0].trim()
    const vaultSettingsPage = VAULT_SETTINGS_PAGES.has(seg as VaultSettingsPage) ? (seg as VaultSettingsPage) : undefined
    return {
      tab: 'vault',
      subview: 'settings',
      ...(vaultSettingsPage ? { vaultSettingsPage } : {}),
      rules: EMPTY_RULES_ROUTE,
      scripts: EMPTY_SCRIPTS_ROUTE,
    }
  }
  if (raw === 'vault' || raw.startsWith('vault/')) {
    return { tab: 'vault', subview: 'vault', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }

  // Skills are unified directly into Capabilities (#scripts); legacy hashes redirect cleanly.
  if (raw === 'skills' || raw === 'scripts/skills' || raw.startsWith('agents/skills') || raw === 'capabilities') {
    return { tab: 'scripts', subview: 'scripts', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }

  // Agents module & subviews
  if (raw === 'agents' || raw.startsWith('agents/') || raw === 'models') {
    let subview = 'models'
    if (raw === 'agents/inpage' || raw === 'agents/ui') {
      subview = 'inpage'
    } else if (raw === 'agents/embedding') {
      subview = 'embedding'
    } else if (raw === 'agents/local' || raw.startsWith('agents/models')) {
      subview = 'models'
    }
    return { tab: 'agents', subview, rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }

  // Scripts module & subviews
  if (raw === 'permissions' || raw === 'scripts/permissions') {
    return { tab: 'scripts', subview: 'permissions', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw === 'rules' || raw === 'scripts/rules') {
    return { tab: 'scripts', subview: 'rules', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw.startsWith('rules/')) {
    return {
      tab: 'scripts',
      subview: 'rules',
      rules: parseRulesHash(`#${raw.slice('rules/'.length)}`),
      scripts: EMPTY_SCRIPTS_ROUTE,
    }
  }
  if (raw === 'new' || raw.startsWith('rule/') || raw.startsWith('script/')) {
    return {
      tab: 'scripts',
      subview: 'rules',
      rules: parseRulesHash(`#${raw}`),
      scripts: EMPTY_SCRIPTS_ROUTE,
    }
  }
  if (raw === 'scripts' || raw === 'scripts/list') {
    return { tab: 'scripts', subview: 'scripts', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
  }
  if (raw.startsWith('scripts/')) {
    return {
      tab: 'scripts',
      subview: 'scripts',
      rules: EMPTY_RULES_ROUTE,
      scripts: parseScriptsHashSegment(raw.slice('scripts/'.length)),
    }
  }

  return { tab: 'servers', rules: EMPTY_RULES_ROUTE, scripts: EMPTY_SCRIPTS_ROUTE }
}

/**
 * Serialize admin tab route (with optional sub-path).
 * @param route Structured admin route descriptor
 * @returns Hash string starting with `#`
 */
export function buildAdminHash(route: {
  tab: AdminTab
  subview?: string
  vaultSettingsPage?: VaultSettingsPage
  serviceId?: string
  rules?: RulesHashRoute
  scripts?: ScriptsHashRoute
}): string {
  if (route.tab === 'servers') {
    return route.serviceId ? `#servers/${encodeURIComponent(route.serviceId)}` : '#servers'
  }
  if (route.tab === 'vault') {
    if (route.subview === 'settings') {
      return route.vaultSettingsPage ? `#vault/settings/${route.vaultSettingsPage}` : '#vault/settings'
    }
    return '#vault'
  }
  if (route.tab === 'settings') {
    return route.subview === 'logs' ? '#settings/logs' : '#settings'
  }
  if (route.tab === 'logs') {
    if (route.subview === 'agent') return '#logs/agent'
    if (route.subview === 'settings') return '#settings/logs'
    return '#logs'
  }
  if (route.tab === 'agents' || route.tab === 'models') {
    if (route.subview === 'inpage') {
      return '#agents/inpage'
    }
    if (route.subview === 'embedding') {
      return '#agents/embedding'
    }
    return '#agents/models'
  }
  if (route.tab === 'scripts' || route.tab === 'permissions' || route.tab === 'rules') {
    const sub = route.subview || (route.tab === 'permissions' ? 'permissions' : route.tab === 'rules' ? 'rules' : 'scripts')
    if (sub === 'permissions') {
      return '#scripts/permissions'
    }
    if (sub === 'rules') {
      const rulesHash = route.rules ? buildRulesHash(route.rules) : ''
      return rulesHash ? `#rules/${rulesHash}` : '#scripts/rules'
    }
    const scriptsHash = route.scripts ? buildScriptsHash(route.scripts) : ''
    return scriptsHash ? `#scripts/${scriptsHash}` : '#scripts'
  }
  return '#servers'
}

/** Extension-relative admin page URL with hash route. */
export function buildAdminPageUrl(route: { tab: AdminTab; subview?: string; serviceId?: string; rules?: RulesHashRoute; scripts?: ScriptsHashRoute }): string {
  return `${ADMIN_PAGE}${buildAdminHash(route)}`
}

export function adminTabTitle(tab: AdminTab): string {
  switch (tab) {
    case 'servers':
      return t('nav.servers')
    case 'scripts':
      return t('nav.capabilities')
    case 'vault':
      return t('nav.vault')
    case 'agents':
      return t('nav.agents')
    case 'logs':
      return t('nav.logs')
    case 'settings':
      return t('nav.settings')
    case 'permissions':
      return t('nav.permissions')
    case 'rules':
      return t('nav.rules')
    case 'models':
      return t('models.title')
    default:
      return t('nav.servers')
  }
}
