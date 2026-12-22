/**
 * Unit tests for multilingual L0 BM25 + L2 Embedding hybrid capability retrieval
 * across Tools, Skills, and Scripts.
 */

import { rankCapabilitiesWithBm25, tokenizeForCapabilitySearch } from '@/shared/agent/capability-bm25'
import { rankCapabilitiesHybridAsync } from '@/shared/agent/capability-retrieval'
import { CAPABILITY_EMBEDDING_MODEL_SPEC, type CapabilityItem } from '@/shared/agent/capability-retrieval-types'

const SAMPLE_CAPABILITIES: CapabilityItem[] = [
  { id: 'tool:ext_scripts_list', kind: 'tool', name: 'ext_scripts_list', description: 'List all Agent-maintained web scripts across enabled services.' },
  { id: 'tool:mm_ui_set_theme', kind: 'tool', name: 'mm_ui_set_theme', description: 'Switch Magky UI theme preference (light, dark, or auto).' },
  { id: 'skill:translate', kind: 'skill', name: '网页翻译助手', description: '自动识别外语页面并调用翻译脚本完成双语对照。' },
  { id: 'script:demo/dark-fix.ts', kind: 'script', name: 'Dark Mode Fix', description: 'Fix contrast issues on legacy admin dashboards in dark mode.' },
]

describe('capability-bm25 & capability-retrieval', () => {
  it('tokenizes Chinese bigrams and camelCase/snake_case identifiers', () => {
    const zh = tokenizeForCapabilitySearch('网页翻译')
    expect(zh).toContain('网')
    expect(zh).toContain('网页')
    expect(zh).toContain('翻译')

    const en = tokenizeForCapabilitySearch('mm_ui_setTheme')
    expect(en).toContain('mm')
    expect(en).toContain('ui')
    expect(en).toContain('set')
    expect(en).toContain('theme')
  })

  it('ranks matching Tools, Skills, and Scripts accurately with synchronous L0 BM25', () => {
    const zhRes = rankCapabilitiesWithBm25('帮我翻译这个网页', SAMPLE_CAPABILITIES)
    expect(zhRes[0].item.id).toBe('skill:translate')

    const themeRes = rankCapabilitiesWithBm25('dark mode contrast', SAMPLE_CAPABILITIES)
    expect(themeRes[0].item.id).toBe('script:demo/dark-fix.ts')
  })

  it('uses L2 Embedding cosine similarity when active and falls back to BM25 on failure', async () => {
    const dim = CAPABILITY_EMBEDDING_MODEL_SPEC.dimensions
    const makeVec = (idx: number) => {
      const v = new Array<number>(dim).fill(0)
      v[idx] = 1
      return v
    }

    // Embedding favors tool:mm_ui_set_theme even though query uses semantic synonym "appearance"
    const hybrid = await rankCapabilitiesHybridAsync({
      query: 'appearance preference',
      items: SAMPLE_CAPABILITIES,
      topK: 2,
      deps: {
        isEmbeddingActive: () => true,
        readDynamicVectors: async () => new Map(),
        writeDynamicVectors: async () => undefined,
        embedTexts: async (texts) => {
          return texts.map((text, i) => {
            if (i === 0) return makeVec(1) // query matches vec(1)
            if (text.includes('mm_ui_set_theme')) return makeVec(1)
            return makeVec(0)
          })
        },
      },
    })
    expect(hybrid.usedEmbedding).toBe(true)
    expect(hybrid.items[0].id).toBe('tool:mm_ui_set_theme')

    // Fallback cleanly to BM25 when embed worker throws
    const fallback = await rankCapabilitiesHybridAsync({
      query: '翻译网页',
      items: SAMPLE_CAPABILITIES,
      topK: 2,
      deps: {
        isEmbeddingActive: () => true,
        readDynamicVectors: async () => new Map(),
        embedTexts: async () => {
          throw new Error('worker crashed')
        },
      },
    })
    expect(fallback.usedEmbedding).toBe(false)
    expect(fallback.items[0].id).toBe('skill:translate')
  })
})
