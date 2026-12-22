'use server'

import { withAuthAction } from '@/initializer/wrapper'
import { type ArtifactRewriteLanguage, getActiveServerAiStatus, rewriteArtifactContent } from '@/services/ai/artifactRewrite'

/**
 * Return the configured server-side AI provider and model (no secrets exposed).
 */
export const getEditorAiStatus = withAuthAction(async () => {
  return getActiveServerAiStatus()
})

/**
 * Rewrite a Web Script (.ts/.js) or Skill (*.skill.md) file via the unified OpenAPI backend.
 * @param content Current file content
 * @param filePath File path/name
 * @param instruction User's rewrite instruction
 * @param tampermonkeyTypings Available Tampermonkey API types
 * @param language File language (typescript, javascript, or markdown)
 * @returns Rewritten file content
 */
export const rewriteCode = withAuthAction(
  async (content: string, filePath: string, instruction: string, tampermonkeyTypings: string | undefined, language: ArtifactRewriteLanguage): Promise<string> => {
    if (typeof content !== 'string') {
      throw new Error('Content must be a string')
    }

    if (!filePath || typeof filePath !== 'string') {
      throw new Error('File path is required and must be a string')
    }

    if (!instruction || typeof instruction !== 'string') {
      throw new Error('Instruction is required and must be a string')
    }

    if (language !== 'typescript' && language !== 'javascript' && language !== 'markdown') {
      throw new Error('Language must be "typescript", "javascript", or "markdown"')
    }

    return rewriteArtifactContent({
      content,
      filePath,
      instruction,
      tampermonkeyTypings: tampermonkeyTypings || undefined,
      language,
    })
  }
)
