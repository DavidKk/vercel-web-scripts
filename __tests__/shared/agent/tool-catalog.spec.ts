import { rankCapabilitiesWithBm25 } from '@shared/agent/capability-bm25'
import type { CapabilityItem } from '@shared/agent/capability-retrieval-types'
import { BUILTIN_TOOL_CATALOG, lookupToolCatalogEntry } from '@shared/agent/tool-catalog'

describe('tool-catalog & bilingual BM25 retrieval', () => {
  it('resolves catalog metadata for bare and canonical vws.page.* names', () => {
    expect(lookupToolCatalogEntry('popup_dismiss')?.tier).toBe('L1')
    expect(lookupToolCatalogEntry('vws.page.popup_dismiss')?.priority).toBe('P0')
    expect(lookupToolCatalogEntry('vws_page_dom_find')?.readOnly).toBe(true)
    expect(lookupToolCatalogEntry('vws__page__dom_find')?.readOnly).toBe(true)
    expect(lookupToolCatalogEntry('page_vision_analyze')?.tier).toBe('L2')
    expect(lookupToolCatalogEntry('app_set_theme')?.priority).toBe('P0')
  })

  it('matches Chinese natural-language intents to the right P0-P2 tools via aliases', () => {
    const items: CapabilityItem[] = BUILTIN_TOOL_CATALOG.map((entry) => ({
      id: `tool:${entry.name}`,
      kind: 'tool',
      name: entry.name,
      description: entry.name,
      aliases: entry.aliases,
    }))

    expect(rankCapabilitiesWithBm25('帮我关闭弹窗', items)[0]?.item.name).toBe('popup_dismiss')
    expect(rankCapabilitiesWithBm25('切换到深色模式', items)[0]?.item.name).toBe('app_set_theme')
    expect(rankCapabilitiesWithBm25('截图识别', items)[0]?.item.name).toBe('page_vision_analyze')
    expect(rankCapabilitiesWithBm25('查找节点', items)[0]?.item.name).toBe('dom_find')
    expect(rankCapabilitiesWithBm25('提取表格', items)[0]?.item.name).toBe('dom_extract_table')
  })
})
