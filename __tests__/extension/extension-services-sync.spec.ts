import { normalizeExtensionServicesState, resolvePrimarySyncService } from '@ext/shared/extension-services'
import { mapLocalStorageKeyToSyncKey } from '@ext/shared/sync/extension-sync-client'

describe('extension service sync invariants', () => {
  it('should allow at most one primary sync service and forbid team instances from being primary', () => {
    const state = normalizeExtensionServicesState({
      services: [
        {
          id: 'team-1',
          label: 'Team',
          baseUrl: 'https://team.example.com',
          scriptKey: 'team-key',
          enabled: true,
          workspaceType: 'team',
          syncRole: 'primary',
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'personal-1',
          label: 'Personal A',
          baseUrl: 'https://a.example.com',
          scriptKey: 'key-a',
          enabled: true,
          workspaceType: 'personal',
          syncRole: 'primary',
          createdAt: 2,
          updatedAt: 2,
        },
        {
          id: 'personal-2',
          label: 'Personal B',
          baseUrl: 'https://b.example.com',
          scriptKey: 'key-b',
          enabled: true,
          workspaceType: 'personal',
          syncRole: 'primary',
          createdAt: 3,
          updatedAt: 3,
        },
      ],
      scriptKeyMeta: [],
    })

    expect(state.services[0].syncRole).toBeNull()
    expect(state.services[0].readOnly).toBe(true)
    expect(state.services[1].syncRole).toBe('primary')
    expect(state.services[2].syncRole).toBeNull()
    expect(resolvePrimarySyncService(state.services)?.id).toBe('personal-1')
  })

  it('should map only whitelisted local keys and exclude vws_gm_*, tokens, and master switches', () => {
    expect(mapLocalStorageKeyToSyncKey('vws_scriptkey_rules:my-key', 'my-key')).toBe('url_rules')
    expect(mapLocalStorageKeyToSyncKey('vws_scriptkey_rules:other-key', 'my-key')).toBeNull()
    expect(mapLocalStorageKeyToSyncKey('vws_agent_prefs', 'my-key')).toBe('agent_prefs')
    expect(mapLocalStorageKeyToSyncKey('vws.agent.pill.enabled', 'my-key')).toBe('agent_pill')
    expect(mapLocalStorageKeyToSyncKey('vws.localePref', 'my-key')).toBe('ui_prefs')
    expect(mapLocalStorageKeyToSyncKey('magickmonkey.themePref', 'my-key')).toBe('ui_prefs')
    expect(mapLocalStorageKeyToSyncKey('vws_script_enabled:my-key:demo.ts', 'my-key')).toBe('artifact_states')

    expect(mapLocalStorageKeyToSyncKey('vws_gm_secret_token', 'my-key')).toBeNull()
    expect(mapLocalStorageKeyToSyncKey('vws_extension_services', 'my-key')).toBeNull()
    expect(mapLocalStorageKeyToSyncKey('vws_extension_shell_master_enabled', 'my-key')).toBeNull()
  })
})
