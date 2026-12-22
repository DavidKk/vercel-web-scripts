/**
 * Zero-dependency multilingual L0 BM25 capability retriever (Tools + Skills + Scripts).
 * Modeled after YGGIT's `lib/agent/tool-bm25.ts`.
 */

import type { CapabilityItem } from './capability-retrieval-types'

const CJK_RUN_SOURCE = '[\\u3400-\\u4dbf\\u4e00-\\u9fff\\u3040-\\u30ff\\u30fc\\uac00-\\ud7af\\u3130-\\u318f]'
const CJK_OR_NON_CJK_RE = new RegExp(`${CJK_RUN_SOURCE}+|[^\\u3400-\\u4dbf\\u4e00-\\u9fff\\u3040-\\u30ff\\u30fc\\uac00-\\ud7af\\u3130-\\u318f]+`, 'gu')
const CJK_CHAR_RE = new RegExp(CJK_RUN_SOURCE, 'u')
const UNICODE_WORD_RUN_RE = /[\p{L}\p{N}]+/gu

const STOP_WORDS = new Set(['a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'the', 'to', 'with', 'this', 'that'])

export interface CapabilityBm25Result {
  item: CapabilityItem
  bm25: number
  normalizedBm25: number
  exactNameHit: boolean
}

function splitCamelAndSnake(text: string): string {
  return text.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').replace(/[._:/-]+/g, ' ')
}

function foldDiacritics(word: string): string {
  return word.normalize('NFKD').replace(/\p{M}+/gu, '')
}

/**
 * Deterministic multilingual tokenizer:
 * - CJK runs emit unigrams + bigrams so short Chinese queries match cleanly.
 * - Latin/Unicode words emit lowercased + NFKD-folded forms.
 */
export function tokenizeForCapabilitySearch(text: string): string[] {
  if (!text) return []
  const expanded = splitCamelAndSnake(text)
  const runs = expanded.match(UNICODE_WORD_RUN_RE)
  if (!runs) return []

  const tokens: string[] = []
  for (const rawRun of runs) {
    const segments = rawRun.match(CJK_OR_NON_CJK_RE)
    if (!segments) continue

    for (const seg of segments) {
      if (CJK_CHAR_RE.test(seg)) {
        const chars = Array.from(seg)
        for (let i = 0; i < chars.length; i += 1) {
          tokens.push(chars[i])
          if (i + 1 < chars.length) {
            tokens.push(`${chars[i]}${chars[i + 1]}`)
          }
        }
      } else {
        const lower = seg.toLowerCase()
        if (lower.length < 2 || STOP_WORDS.has(lower)) continue
        tokens.push(lower)
        const folded = foldDiacritics(lower)
        if (folded !== lower && folded.length >= 2) {
          tokens.push(folded)
        }
      }
    }
  }

  return tokens
}

const MAX_RETRIEVAL_DESC_CHARS = 360

/**
 * Build searchable plain text for a Tool, Skill, or Script capability item.
 * Caps oversized descriptions so a single verbose MCP tool cannot dilute vector embeddings.
 */
export function buildCapabilityRetrievalText(item: CapabilityItem): string {
  const desc = item.description.length > MAX_RETRIEVAL_DESC_CHARS ? item.description.slice(0, MAX_RETRIEVAL_DESC_CHARS) : item.description
  return [item.kind, item.name, desc, item.detail ?? '', ...(item.aliases ?? [])]
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n')
}

/**
 * Rank capabilities using Okapi BM25 + exact name bonus (synchronous L0 fallback).
 */
export function rankCapabilitiesWithBm25(query: string, items: readonly CapabilityItem[]): CapabilityBm25Result[] {
  if (items.length === 0) return []
  const trimmedQuery = query.trim().toLowerCase()
  const queryTokens = tokenizeForCapabilitySearch(query)

  if (queryTokens.length === 0) {
    return items.map((item) => ({
      item,
      bm25: 0,
      normalizedBm25: 0,
      exactNameHit: false,
    }))
  }

  const uniqueQueryTokens = Array.from(new Set(queryTokens))
  const docs = items.map((item) => {
    const text = buildCapabilityRetrievalText(item)
    const tokens = tokenizeForCapabilitySearch(text)
    const tf = new Map<string, number>()
    for (const tok of tokens) {
      tf.set(tok, (tf.get(tok) ?? 0) + 1)
    }
    const nameLower = item.name.toLowerCase()
    const exactNameHit = trimmedQuery.length >= 2 && (trimmedQuery.includes(nameLower) || nameLower.includes(trimmedQuery))
    return { item, tokens, tf, length: tokens.length, exactNameHit }
  })

  const docCount = docs.length
  const avgDocLen = Math.max(1, docs.reduce((sum, d) => sum + d.length, 0) / docCount)
  const k1 = 1.5
  const b = 0.75

  const idf = new Map<string, number>()
  for (const term of uniqueQueryTokens) {
    let df = 0
    for (const doc of docs) {
      if (doc.tf.has(term)) df += 1
    }
    idf.set(term, Math.log(1 + (docCount - df + 0.5) / (df + 0.5)))
  }

  let maxBm25 = 0
  const raw = docs.map((doc) => {
    let score = 0
    for (const term of uniqueQueryTokens) {
      const freq = doc.tf.get(term) ?? 0
      if (freq === 0) continue
      const denom = freq + k1 * (1 - b + b * (doc.length / avgDocLen))
      score += (idf.get(term) ?? 0) * ((freq * (k1 + 1)) / denom)
    }
    if (score > maxBm25) maxBm25 = score
    return { item: doc.item, bm25: score, exactNameHit: doc.exactNameHit }
  })

  const results: CapabilityBm25Result[] = raw.map((entry) => ({
    item: entry.item,
    bm25: entry.bm25,
    normalizedBm25: maxBm25 > 1e-6 ? entry.bm25 / maxBm25 : 0,
    exactNameHit: entry.exactNameHit,
  }))

  results.sort((a, b) => {
    if (a.exactNameHit !== b.exactNameHit) return a.exactNameHit ? -1 : 1
    if (Math.abs(b.bm25 - a.bm25) > 1e-6) return b.bm25 - a.bm25
    return a.item.name.localeCompare(b.item.name)
  })

  return results
}
