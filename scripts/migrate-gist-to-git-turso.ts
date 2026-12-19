/* eslint-disable no-console */
/**
 * One-off migration script: GitHub Gist -> GitHub Repo (source truth) + Turso (hot artifacts).
 *
 * Dry-run by default. Pass `--apply` to commit files to the target GitHub repo and seed Turso.
 * Required env:
 *   GIST_ID, GIST_TOKEN
 *   TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, SETTINGS_ENCRYPTION_KEY
 *   MIGRATE_USER_USERNAME (defaults to first admin user in Turso)
 *   Uses the user's `git_connections` row (or fallback MIGRATE_REPO_OWNER / MIGRATE_REPO_NAME / MIGRATE_GITHUB_TOKEN)
 *
 * Usage:
 *   npx tsx scripts/migrate-gist-to-git-turso.ts           # dry-run plan only
 *   npx tsx scripts/migrate-gist-to-git-turso.ts --apply   # execute migration
 */

import { readFileSync } from 'fs'
import { resolve } from 'path'

import { upsertGitHubFile } from '../services/git/githubRepo'
import { compileRemoteScriptModulePayload } from '../services/tampermonkey/remoteScriptBundle.server'
import { sha1Hex, upsertArtifact, upsertCompiledArtifact } from '../services/turso/artifacts'
import { getTursoClient } from '../services/turso/client'
import { getResolvedGitConnection } from '../services/turso/gitConnections'
import { getUserByUsername, listUsers } from '../services/turso/users'
import { ENTRY_SCRIPT_FILE, ENTRY_SCRIPT_RULES_FILE, isManagedScriptFilename, SCRIPT_INDEX_FILE } from '../shared/managed-script-files'
import { isManagedSkillFilename } from '../shared/skills/filenames'
import { parseSkillMarkdown } from '../shared/skills/parser'

function loadDotEnv() {
  try {
    const raw = readFileSync(resolve(process.cwd(), '.env'), 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq <= 0) continue
      const key = trimmed.slice(0, eq).trim()
      const val = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, '')
      if (!process.env[key]) {
        process.env[key] = val
      }
    }
  } catch {
    // .env optional
  }
}

async function main() {
  loadDotEnv()
  const apply = process.argv.includes('--apply')

  const gistId = process.env.GIST_ID?.trim()
  const gistToken = process.env.GIST_TOKEN?.trim()
  if (!gistId || !gistToken) {
    throw new Error('GIST_ID and GIST_TOKEN are required to export legacy Gist artifacts.')
  }

  const db = getTursoClient()
  if (!db) {
    throw new Error('TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) must be configured.')
  }

  const requestedUser = process.env.MIGRATE_USER_USERNAME?.trim()
  const user = requestedUser ? await getUserByUsername(requestedUser, db) : ((await listUsers(db)).find((u) => u.role === 'admin') ?? null)
  if (!user) {
    throw new Error('Target Turso user not found. Complete /setup first or set MIGRATE_USER_USERNAME.')
  }

  const savedGit = await getResolvedGitConnection(user.id, db)
  const owner = savedGit?.repoOwner || process.env.MIGRATE_REPO_OWNER?.trim()
  const repo = savedGit?.repoName || process.env.MIGRATE_REPO_NAME?.trim()
  const branch = savedGit?.defaultBranch || process.env.MIGRATE_REPO_BRANCH?.trim() || 'main'
  const token = savedGit?.accessToken || process.env.MIGRATE_GITHUB_TOKEN?.trim()

  if (!owner || !repo || !token) {
    throw new Error('Configure a GitHub repo connection in /admin (Git & Auth) or set MIGRATE_REPO_OWNER / MIGRATE_REPO_NAME / MIGRATE_GITHUB_TOKEN.')
  }

  console.log(`[migrate] Mode: ${apply ? 'APPLY' : 'DRY-RUN'}`)
  console.log(`[migrate] Target user: ${user.username} (${user.id}) -> ${owner}/${repo}@${branch}`)

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    headers: { Authorization: `token ${gistToken}` },
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch Gist ${gistId}: HTTP ${res.status}`)
  }
  const gist = (await res.json()) as { updated_at: string; files: Record<string, { content: string }> }
  const builtAt = Date.parse(gist.updated_at) || Date.now()

  const plan: Array<{ type: 'script' | 'skill' | 'config'; filename: string; gitPath: string; content: string }> = []
  for (const [filename, fileObj] of Object.entries(gist.files ?? {})) {
    if (filename === ENTRY_SCRIPT_FILE || filename === SCRIPT_INDEX_FILE || filename === ENTRY_SCRIPT_RULES_FILE) {
      continue
    }
    const content = fileObj?.content ?? ''
    if (isManagedSkillFilename(filename)) {
      plan.push({ type: 'skill', filename, gitPath: `skills/${filename}`, content })
    } else if (isManagedScriptFilename(filename)) {
      plan.push({ type: 'script', filename, gitPath: `scripts/${filename}`, content })
    }
  }

  console.log(`[migrate] Found ${plan.length} artifact(s) to migrate:`)
  for (const item of plan) {
    console.log(`  - [${item.type}] ${item.filename} -> ${item.gitPath} (${Buffer.byteLength(item.content, 'utf8')} bytes)`)
  }

  if (!apply) {
    console.log('[migrate] Dry-run complete. Re-run with --apply to commit to GitHub and seed Turso.')
    return
  }

  const target = { owner, repo, branch, token }
  for (const item of plan) {
    const written = await upsertGitHubFile(target, item.gitPath, item.content, `chore(migrate): import ${item.type} ${item.filename} from Gist`)
    const contentHash = sha1Hex(item.content)

    let name = item.filename
    let description = ''
    let version: string | null = null
    let metaJson = '{}'

    if (item.type === 'skill') {
      const parsed = parseSkillMarkdown(item.content)
      name = parsed.name
      description = parsed.description
      version = parsed.version ?? null
      metaJson = JSON.stringify({ compactHint: parsed.compactHint, triggers: parsed.triggers })
    }

    const artifact = await upsertArtifact(
      {
        userId: user.id,
        type: item.type,
        filename: item.filename,
        gitPath: item.gitPath,
        name,
        description,
        version,
        headCommitSha: written.commitSha,
        stableCommitSha: item.type === 'script' ? written.commitSha : null,
        contentHash,
        byteLength: Buffer.byteLength(item.content, 'utf8'),
        metaJson,
        otaStage: item.type === 'script' ? 'stable' : 'alpha',
      },
      db
    )

    if (item.type === 'script') {
      const compiled = await compileRemoteScriptModulePayload(item.filename, item.content, 'stable', builtAt)
      if (compiled) {
        await upsertCompiledArtifact({ artifactId: artifact.id, userId: user.id, track: 'alpha', commitSha: written.commitSha, compiledContent: compiled.content }, db)
        await upsertCompiledArtifact({ artifactId: artifact.id, userId: user.id, track: 'stable', commitSha: written.commitSha, compiledContent: compiled.content }, db)
      }
    } else if (item.type === 'skill') {
      await upsertCompiledArtifact({ artifactId: artifact.id, userId: user.id, track: 'alpha', commitSha: written.commitSha, compiledContent: item.content }, db)
    }

    console.log(`[migrate] Migrated ${item.gitPath} @ ${written.commitSha.slice(0, 7)}`)
  }

  console.log('[migrate] Migration complete! Once verified, you can safely remove services/gist/ and GIST_* env vars.')
}

main().catch((err) => {
  console.error('[migrate] ERROR:', err instanceof Error ? err.message : err)
  process.exit(1)
})
