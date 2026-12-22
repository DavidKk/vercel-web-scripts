/**
 * Shared types and unified Embedding model spec for hybrid capability retrieval
 * covering Tools (WebMCP + ext_*), Skills (*.skill.md), and managed Scripts.
 * Modeled after YGGIT's `lib/agent/tool-retrieval-types.ts`.
 */

export const CAPABILITY_EMBEDDING_MODEL_SPEC = {
  id: 'granite-97m-r2-q8',
  name: 'Granite Embedding 97M Multilingual R2 (INT8)',
  repository: 'onnx-community/granite-embedding-97m-multilingual-r2-ONNX',
  revision: 'main',
  dtype: 'q8' as const,
  pooling: 'cls' as const,
  normalize: true as const,
  dimensions: 384,
  estimatedBytes: 98 * 1024 * 1024,
} as const

export type CapabilityKind = 'tool' | 'skill' | 'script'

export interface CapabilityItem {
  /** Stable unique identifier (e.g. `tool:ext_scripts_list`, `skill:abc`, `script:key/file.ts`). */
  id: string
  kind: CapabilityKind
  name: string
  description: string
  /** Optional extra searchable text (parameter docs, trigger patterns, script filename/URLs). */
  detail?: string
  aliases?: string[]
}

export interface DynamicCapabilityVectorRecord {
  key: string
  modelId: string
  capabilityId: string
  contentHash: string
  dimensions: number
  vector: number[]
  updatedAt: number
}

export interface CapabilityRetrievalScoreBreakdown {
  id: string
  kind: CapabilityKind
  name: string
  bm25: number
  cosine: number
  score: number
}
