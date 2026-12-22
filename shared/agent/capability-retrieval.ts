/**
 * Hybrid L0 BM25 + L2 Granite 97M INT8 semantic retriever across Tools, Skills, and Scripts.
 * Falls back transparently to synchronous L0 BM25 when Embedding is disabled, uncached, or fails.
 * Modeled after YGGIT's `lib/agent/tool-retrieval.ts`.
 */

import { buildCapabilityRetrievalText, rankCapabilitiesWithBm25 } from './capability-bm25'
import {
  isCapabilityEmbeddingEnabled,
  isCapabilityEmbeddingMarkedReady,
  makeDynamicCapabilityVectorKey,
  readDynamicCapabilityVectors,
  writeDynamicCapabilityVectors,
} from './capability-embedding-cache'
import { CAPABILITY_EMBEDDING_MODEL_SPEC, type CapabilityItem, type CapabilityRetrievalScoreBreakdown, type DynamicCapabilityVectorRecord } from './capability-retrieval-types'

export interface CapabilityRetrievalDeps {
  isEmbeddingActive?: () => boolean
  readDynamicVectors?: (modelId: string) => Promise<Map<string, DynamicCapabilityVectorRecord>>
  writeDynamicVectors?: (records: DynamicCapabilityVectorRecord[]) => Promise<void>
  embedTexts?: (texts: string[]) => Promise<number[][] | null>
}

export function stableTextFingerprint(text: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return `fnv:${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}-${text.length}`
}

export function cosineDotNormalized(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const len = Math.min(a.length, b.length)
  if (len === 0) return 0
  let sum = 0
  for (let i = 0; i < len; i += 1) {
    sum += (a[i] || 0) * (b[i] || 0)
  }
  return sum
}

/**
 * Retrieve top-K capabilities (Tools + Skills + Scripts) using hybrid BM25 + Embedding cosine similarity.
 */
export async function rankCapabilitiesHybridAsync(params: { query: string; items: readonly CapabilityItem[]; topK?: number; deps?: CapabilityRetrievalDeps }): Promise<{
  items: CapabilityItem[]
  scores: CapabilityRetrievalScoreBreakdown[]
  usedEmbedding: boolean
}> {
  const { query, items, topK = 16, deps } = params
  if (items.length === 0) {
    return { items: [], scores: [], usedEmbedding: false }
  }

  const bm25Results = rankCapabilitiesWithBm25(query, items)
  const bm25ById = new Map(bm25Results.map((entry) => [entry.item.id, entry]))

  const fallbackResult = () => {
    const picked = bm25Results.slice(0, topK)
    return {
      usedEmbedding: false,
      items: picked.map((entry) => entry.item),
      scores: picked.map((entry) => ({
        id: entry.item.id,
        kind: entry.item.kind,
        name: entry.item.name,
        bm25: entry.bm25,
        cosine: 0,
        score: entry.normalizedBm25,
      })),
    }
  }

  const isEmbeddingActive = deps?.isEmbeddingActive ?? (() => isCapabilityEmbeddingEnabled() && isCapabilityEmbeddingMarkedReady())
  const embedFn = deps?.embedTexts
  if (!isEmbeddingActive() || !embedFn || !query.trim()) {
    return fallbackResult()
  }

  const readDynamic = deps?.readDynamicVectors ?? readDynamicCapabilityVectors
  const writeDynamic = deps?.writeDynamicVectors ?? writeDynamicCapabilityVectors

  try {
    const dynamicVectors = await readDynamic(CAPABILITY_EMBEDDING_MODEL_SPEC.id)
    const vectorsById = new Map<string, ArrayLike<number>>()
    const missing: Array<{ id: string; contentHash: string; text: string }> = []

    for (const item of items) {
      const text = buildCapabilityRetrievalText(item)
      const contentHash = stableTextFingerprint(text)
      const cached = dynamicVectors.get(item.id)
      if (cached && cached.contentHash === contentHash && cached.vector.length === CAPABILITY_EMBEDDING_MODEL_SPEC.dimensions) {
        vectorsById.set(item.id, cached.vector)
      } else {
        missing.push({ id: item.id, contentHash, text })
      }
    }

    const computed = await embedFn([query.trim(), ...missing.map((m) => m.text)])
    if (!computed || computed.length === 0 || !computed[0]) {
      return fallbackResult()
    }

    const queryVector = computed[0]
    const toPersist: DynamicCapabilityVectorRecord[] = []
    for (let i = 0; i < missing.length; i += 1) {
      const vec = computed[i + 1]
      const meta = missing[i]
      if (!vec || vec.length !== CAPABILITY_EMBEDDING_MODEL_SPEC.dimensions) continue
      vectorsById.set(meta.id, vec)
      toPersist.push({
        key: makeDynamicCapabilityVectorKey(CAPABILITY_EMBEDDING_MODEL_SPEC.id, meta.id),
        modelId: CAPABILITY_EMBEDDING_MODEL_SPEC.id,
        capabilityId: meta.id,
        contentHash: meta.contentHash,
        dimensions: CAPABILITY_EMBEDDING_MODEL_SPEC.dimensions,
        vector: vec,
        updatedAt: Date.now(),
      })
    }

    if (toPersist.length > 0) {
      await writeDynamic(toPersist).catch(() => undefined)
    }

    const rawCosines = new Map<string, number>()
    let minCos = Number.POSITIVE_INFINITY
    let maxCos = Number.NEGATIVE_INFINITY
    for (const item of items) {
      const vec = vectorsById.get(item.id)
      const cos = vec ? Math.max(0, cosineDotNormalized(queryVector, vec)) : 0
      rawCosines.set(item.id, cos)
      if (cos < minCos) minCos = cos
      if (cos > maxCos) maxCos = cos
    }
    const cosSpan = maxCos - minCos

    const scored: CapabilityRetrievalScoreBreakdown[] = items.map((item) => {
      const bm25Entry = bm25ById.get(item.id)
      const bm25Norm = bm25Entry?.normalizedBm25 ?? 0
      const cosine = rawCosines.get(item.id) ?? 0
      const normCosine = cosSpan > 1e-6 ? (cosine - minCos) / cosSpan : cosine > 0 ? 1 : 0
      const exactBonus = bm25Entry?.exactNameHit ? 0.35 : 0
      return {
        id: item.id,
        kind: item.kind,
        name: item.name,
        bm25: bm25Entry?.bm25 ?? 0,
        cosine,
        score: 0.75 * normCosine + 0.25 * bm25Norm + exactBonus,
      }
    })

    scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    const byId = new Map(items.map((item) => [item.id, item]))
    const picked = scored.slice(0, topK)

    return {
      usedEmbedding: true,
      scores: picked,
      items: picked.map((entry) => byId.get(entry.id)).filter((item): item is CapabilityItem => Boolean(item)),
    }
  } catch {
    return fallbackResult()
  }
}
