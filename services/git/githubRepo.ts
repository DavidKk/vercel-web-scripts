/**
 * Zero-SDK GitHub Repository source adapter (Contents API).
 * Reads and commits Scripts (`scripts/*.ts|*.js`), Skills (`skills/*.skill.md`),
 * and Config (`config/*.json`) directly against the user's configured GitHub repo.
 */

export interface GitHubRepoTarget {
  owner: string
  repo: string
  branch?: string
  token: string
}

export interface GitHubRepoEntry {
  path: string
  sha: string
  size: number
  type: 'file' | 'dir'
}

export interface GitHubWriteResult {
  path: string
  commitSha: string
  blobSha: string
}

import type { GitOwnerType } from '@/shared/sync/extension-settings'

export interface GitHubUserRepoItem {
  fullName: string
  owner: string
  name: string
  defaultBranch: string
  isPrivate: boolean
  ownerType?: GitOwnerType
}

export interface GitHubRepoOwnerOption {
  login: string
  type: 'user' | 'org'
  description?: string
}

export interface GitHubBranchItem {
  name: string
  protected: boolean
}

const GITHUB_LOGIN_PATTERN = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/

export const DEFAULT_WORKSPACE_REPO_NAME = 'magickmonkey-workspace'
export const WORKSPACE_MARKER_FILENAME = '.magickmonkey.json'
export const WORKSPACE_AGENTS_FILENAME = 'AGENTS.md'

/**
 * Default Git branch for the current runtime environment:
 * `main` in production, `dev` in local development / non-production.
 */
export function getDefaultWorkspaceBranch(): string {
  return process.env.NODE_ENV === 'production' ? 'main' : 'dev'
}

/**
 * List existing branches for a repository (returns an empty array for empty repositories).
 */
export async function listGitHubBranches(target: Omit<GitHubRepoTarget, 'branch'>): Promise<GitHubBranchItem[]> {
  const res = await fetch(`${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/branches?per_page=100`, {
    method: 'GET',
    headers: buildHeaders(target.token),
    cache: 'no-store',
  })
  if (res.status === 404) {
    return []
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Failed to list GitHub branches (HTTP ${res.status})`)
  }
  const data = (await res.json().catch(() => [])) as Array<{ name?: string; protected?: boolean }>
  if (!Array.isArray(data)) {
    return []
  }
  return data
    .filter((item) => typeof item?.name === 'string' && item.name.trim().length > 0)
    .map((item) => ({
      name: item.name!.trim(),
      protected: Boolean(item.protected),
    }))
}

/**
 * Ensure `branchName` exists on the target repository, creating it from `baseBranch` if missing.
 */
export async function ensureGitHubBranch(target: GitHubRepoTarget, branchName: string, baseBranch = 'main'): Promise<void> {
  const desired = branchName.trim()
  if (!desired || desired === baseBranch) {
    return
  }

  const checkRes = await fetch(`${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/git/ref/heads/${encodeURIComponent(desired)}`, {
    method: 'GET',
    headers: buildHeaders(target.token),
    cache: 'no-store',
  })
  if (checkRes.ok) {
    return
  }

  const baseRes = await fetch(`${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/git/ref/heads/${encodeURIComponent(baseBranch)}`, {
    method: 'GET',
    headers: buildHeaders(target.token),
    cache: 'no-store',
  })
  if (!baseRes.ok) {
    return
  }
  const baseData = (await baseRes.json()) as { object?: { sha?: string } }
  const baseSha = baseData.object?.sha
  if (!baseSha) {
    return
  }

  await fetch(`${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/git/refs`, {
    method: 'POST',
    headers: buildHeaders(target.token),
    body: JSON.stringify({ ref: `refs/heads/${desired}`, sha: baseSha }),
  })
}

const GITHUB_API_BASE = 'https://api.github.com'

export function buildWorkspaceMarkerContent(): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      managedBy: 'magickmonkey',
      directories: {
        scripts: 'scripts/',
        skills: 'skills/',
        config: 'config/',
      },
      createdAt: new Date().toISOString(),
    },
    null,
    2
  )
}

export function buildWorkspaceReadmeContent(): string {
  return [
    '# MagickMonkey Workspace',
    '',
    'Dedicated Git repository managed by MagickMonkey for Web Scripts (`scripts/`), Agent Skills (`skills/`), and runtime config (`config/`).',
    '',
    '> Do not remove `.magickmonkey.json` — it identifies this repository as a safe MagickMonkey workspace.',
    '',
  ].join('\n')
}

export function buildWorkspaceAgentsContent(): string {
  return [
    '# AGENTS.md',
    '',
    'Instructions for AI coding agents working inside this MagickMonkey workspace repository.',
    '',
    '## Repository Layout',
    '',
    '- `scripts/` — Browser Web Scripts (`*.ts` / `*.js`).',
    '- `skills/` — Agent Skills (`*.skill.md` with YAML frontmatter).',
    '- `config/` — Workspace runtime configuration (`*.json`).',
    '- `.magickmonkey.json` — Workspace ownership marker. **Do not delete or rename.**',
    '',
    '## Conventions',
    '',
    '- **No secrets in Git**: Never commit API keys, OAuth tokens, cookies, or credentials.',
    '- **No build artifacts**: Compiled JS bundles are managed by the MagickMonkey server in Turso (`compiled_artifacts`), not committed here.',
    '- **Web Scripts (`scripts/`)**: Follow Tampermonkey / `GME_*` conventions, keep DOM side effects scoped, and avoid fragile selectors when stable attributes exist.',
    '- **Agent Skills (`skills/`)**: Use `*.skill.md` with valid YAML frontmatter (`name`, `description`, etc.) and concise, actionable instructions.',
    '- **Minimal diffs**: Preserve unrelated scripts, skills, and configs when editing.',
    '',
    '## Git Workflow',
    '',
    '- Use `dev` for development and iteration; promote tested changes to `main` for stable production use.',
    '- Write clear, scoped commit messages (e.g. `feat(scripts): ...`, `feat(skills): ...`, `chore: ...`).',
    '- Do not force-push over shared branches.',
    '',
  ].join('\n')
}

/**
 * Check whether a repository is safe to bind as a MagickMonkey workspace:
 * allowed only if it is completely empty OR already contains `.magickmonkey.json` at root.
 */
export async function validateWorkspaceRepoSafety(target: GitHubRepoTarget): Promise<{
  safe: boolean
  isEmpty: boolean
  hasMarker: boolean
  reason?: string
}> {
  const entries = await listGitHubDirectory(target, '')
  if (entries.length === 0) {
    return { safe: true, isEmpty: true, hasMarker: false }
  }
  const hasMarker = entries.some((entry) => entry.type === 'file' && entry.path === WORKSPACE_MARKER_FILENAME)
  if (hasMarker) {
    return { safe: true, isEmpty: false, hasMarker: true }
  }
  return {
    safe: false,
    isEmpty: false,
    hasMarker: false,
    reason: `Repository already has files and is missing ${WORKSPACE_MARKER_FILENAME}. Use an empty repository or create a dedicated ${DEFAULT_WORKSPACE_REPO_NAME} repo to avoid overwriting another project.`,
  }
}

/**
 * List available GitHub repository owners (the signed-in personal account and accessible organizations).
 * Falls back gracefully to orgs discovered from `/user/repos` if the token lacks `read:org`.
 */
export async function listGitHubRepoOwners(token: string): Promise<GitHubRepoOwnerOption[]> {
  const headers = buildHeaders(token)
  const [userRes, orgsRes, reposRes] = await Promise.all([
    fetch(`${GITHUB_API_BASE}/user`, { method: 'GET', headers, cache: 'no-store' }),
    fetch(`${GITHUB_API_BASE}/user/orgs?per_page=100`, { method: 'GET', headers, cache: 'no-store' }).catch(() => null),
    fetch(`${GITHUB_API_BASE}/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    }).catch(() => null),
  ])

  if (!userRes.ok) {
    const body = (await userRes.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Failed to load GitHub user profile (HTTP ${userRes.status})`)
  }

  const user = (await userRes.json()) as { login?: string }
  const owners: GitHubRepoOwnerOption[] = []
  const seen = new Set<string>()

  if (user?.login && GITHUB_LOGIN_PATTERN.test(user.login)) {
    owners.push({ login: user.login, type: 'user' })
    seen.add(user.login.toLowerCase())
  }

  if (orgsRes && orgsRes.ok) {
    const orgs = (await orgsRes.json().catch(() => [])) as Array<{ login?: string; description?: string | null }>
    if (Array.isArray(orgs)) {
      for (const org of orgs) {
        if (!org?.login || !GITHUB_LOGIN_PATTERN.test(org.login)) continue
        const key = org.login.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        owners.push({
          login: org.login,
          type: 'org',
          description: typeof org.description === 'string' && org.description.trim() ? org.description.trim() : undefined,
        })
      }
    }
  }

  if (reposRes && reposRes.ok) {
    const repos = (await reposRes.json().catch(() => [])) as Array<{ owner?: { login?: string; type?: string } }>
    if (Array.isArray(repos)) {
      for (const repo of repos) {
        const login = repo?.owner?.login
        if (!login || repo?.owner?.type !== 'Organization' || !GITHUB_LOGIN_PATTERN.test(login)) continue
        const key = login.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        owners.push({ login, type: 'org' })
      }
    }
  }

  return owners
}

const GITHUB_REPO_NAME_PATTERN = /^[a-zA-Z0-9._-]{1,100}$/

/**
 * Create a new GitHub workspace repository (private by default, or public when `options.isPrivate === false`)
 * for the current user or an organization and initialize it with `.magickmonkey.json`.
 * @param token GitHub OAuth access token with `repo` scope
 * @param repoName Target repository name (defaults to `magickmonkey-workspace`)
 * @param options Optional target organization, visibility flag, and description override
 * @returns Created repository owner, name, fullName, defaultBranch, and visibility flag
 */
export async function createGitHubWorkspaceRepo(
  token: string,
  repoName: string = DEFAULT_WORKSPACE_REPO_NAME,
  options?: { org?: string; isPrivate?: boolean; description?: string }
): Promise<{
  owner: string
  repo: string
  fullName: string
  defaultBranch: string
  isPrivate: boolean
}> {
  const normalizedRepoName = repoName.trim() || DEFAULT_WORKSPACE_REPO_NAME
  if (!GITHUB_REPO_NAME_PATTERN.test(normalizedRepoName) || normalizedRepoName === '.' || normalizedRepoName === '..') {
    throw new Error('Invalid GitHub repository name (use letters, numbers, ., _, or -).')
  }
  const org = options?.org?.trim()
  if (org && !GITHUB_LOGIN_PATTERN.test(org)) {
    throw new Error('Invalid GitHub organization name.')
  }
  const isPrivate = options?.isPrivate !== false
  const endpoint = org ? `${GITHUB_API_BASE}/orgs/${encodeURIComponent(org)}/repos` : `${GITHUB_API_BASE}/user/repos`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({
      name: normalizedRepoName,
      private: isPrivate,
      auto_init: false,
      description: options?.description?.trim() || 'MagickMonkey Agent Workspace (Web Scripts & Skills)',
    }),
  })

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string; errors?: Array<{ message?: string }> } | null
    const detail = body?.errors?.[0]?.message || body?.message || `GitHub HTTP ${res.status}`
    throw new Error(`Failed to create repository: ${detail}`)
  }

  const data = (await res.json()) as {
    name: string
    full_name: string
    default_branch?: string
    private?: boolean
    owner: { login: string }
  }

  const owner = data.owner.login
  const repo = data.name
  const defaultBranch = data.default_branch || 'main'
  const target: GitHubRepoTarget = { owner, repo, branch: defaultBranch, token }

  await upsertGitHubFile(target, WORKSPACE_MARKER_FILENAME, buildWorkspaceMarkerContent(), 'chore: initialize MagickMonkey workspace marker')
  await upsertGitHubFile(target, 'README.md', buildWorkspaceReadmeContent(), 'docs: add workspace README')
  await upsertGitHubFile(target, WORKSPACE_AGENTS_FILENAME, buildWorkspaceAgentsContent(), 'docs: add workspace AGENTS.md')

  return {
    owner,
    repo,
    fullName: data.full_name,
    defaultBranch,
    isPrivate: Boolean(data.private),
  }
}

/**
 * List repositories accessible to the user's OAuth token (sorted by recently updated).
 */
export async function listUserGitHubRepos(token: string): Promise<GitHubUserRepoItem[]> {
  const res = await fetch(`${GITHUB_API_BASE}/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member`, {
    method: 'GET',
    headers: buildHeaders(token),
    cache: 'no-store',
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Failed to list GitHub repositories (HTTP ${res.status})`)
  }
  const data = (await res.json()) as Array<{
    full_name: string
    name: string
    default_branch?: string
    private?: boolean
    owner?: { login?: string; type?: string }
  }>
  if (!Array.isArray(data)) {
    return []
  }
  return data
    .filter((item) => item?.full_name && item?.owner?.login && item?.name)
    .map((item) => ({
      fullName: item.full_name,
      owner: item.owner!.login!,
      name: item.name,
      defaultBranch: item.default_branch || 'main',
      isPrivate: Boolean(item.private),
      ownerType: item.owner?.type === 'Organization' ? 'Organization' : 'User',
    }))
}

function buildHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  }
}

function encodePath(path: string): string {
  return path
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

/**
 * Verify repo access and return default branch / private flag (no secrets exposed).
 */
export async function testGitHubRepoAccess(target: GitHubRepoTarget): Promise<{
  ok: boolean
  fullName?: string
  defaultBranch?: string
  isPrivate?: boolean
  ownerType?: GitOwnerType
  error?: string
}> {
  const res = await fetch(`${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}`, {
    method: 'GET',
    headers: buildHeaders(target.token),
    cache: 'no-store',
  })

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    return { ok: false, error: body?.message || `GitHub HTTP ${res.status}` }
  }

  const data = (await res.json()) as { full_name?: string; default_branch?: string; private?: boolean; owner?: { type?: string } }
  return {
    ok: true,
    fullName: data.full_name,
    defaultBranch: data.default_branch,
    isPrivate: Boolean(data.private),
    ownerType: data.owner?.type === 'Organization' ? 'Organization' : 'User',
  }
}

/**
 * List entries inside a directory in the target GitHub repo (returns [] on 404).
 */
export async function listGitHubDirectory(target: GitHubRepoTarget, dirPath: string): Promise<GitHubRepoEntry[]> {
  const branch = target.branch?.trim() || 'main'
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${encodePath(dirPath)}?ref=${encodeURIComponent(branch)}`
  const res = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(target.token),
    cache: 'no-store',
  })

  if (res.status === 404) {
    return []
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Failed to list ${dirPath} (HTTP ${res.status})`)
  }

  const data = await res.json()
  if (!Array.isArray(data)) {
    return []
  }
  return data.map((item: { path: string; sha: string; size: number; type: string }) => ({
    path: item.path,
    sha: item.sha,
    size: item.size,
    type: item.type === 'dir' ? 'dir' : 'file',
  }))
}

/**
 * Read a single UTF-8 file from the target GitHub repo (returns null on 404).
 */
export async function readGitHubFile(target: GitHubRepoTarget, filePath: string): Promise<{ content: string; sha: string } | null> {
  const branch = target.branch?.trim() || 'main'
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${encodePath(filePath)}?ref=${encodeURIComponent(branch)}`
  const res = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(target.token),
    cache: 'no-store',
  })

  if (res.status === 404) {
    return null
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Failed to read ${filePath} (HTTP ${res.status})`)
  }

  const data = (await res.json()) as { content?: string; encoding?: string; sha: string }
  const content = data.encoding === 'base64' && typeof data.content === 'string' ? Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8') : ''
  return { content, sha: data.sha }
}

/**
 * Create or update a single UTF-8 file in the target GitHub repo and return the new commit SHA.
 */
export async function upsertGitHubFile(target: GitHubRepoTarget, filePath: string, content: string, message: string): Promise<GitHubWriteResult> {
  const branch = target.branch?.trim() || 'main'
  const existing = await readGitHubFile(target, filePath)
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${encodePath(filePath)}`

  const res = await fetch(url, {
    method: 'PUT',
    headers: buildHeaders(target.token),
    body: JSON.stringify({
      message,
      content: Buffer.from(content, 'utf8').toString('base64'),
      branch,
      ...(existing ? { sha: existing.sha } : {}),
    }),
  })

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Failed to write ${filePath} (HTTP ${res.status})`)
  }

  const data = (await res.json()) as { content: { path: string; sha: string }; commit: { sha: string } }
  return {
    path: data.content.path,
    blobSha: data.content.sha,
    commitSha: data.commit.sha,
  }
}

/**
 * Delete a file in the target GitHub repo (no-op returning null if already missing).
 */
export async function deleteGitHubFile(target: GitHubRepoTarget, filePath: string, message: string): Promise<{ commitSha: string } | null> {
  const existing = await readGitHubFile(target, filePath)
  if (!existing) {
    return null
  }
  const branch = target.branch?.trim() || 'main'
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/contents/${encodePath(filePath)}`

  const res = await fetch(url, {
    method: 'DELETE',
    headers: buildHeaders(target.token),
    body: JSON.stringify({
      message,
      sha: existing.sha,
      branch,
    }),
  })

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    throw new Error(body?.message || `Failed to delete ${filePath} (HTTP ${res.status})`)
  }

  const data = (await res.json()) as { commit: { sha: string } }
  return { commitSha: data.commit.sha }
}
