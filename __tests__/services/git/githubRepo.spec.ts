import {
  buildWorkspaceAgentsContent,
  createGitHubWorkspaceRepo,
  listGitHubBranches,
  listGitHubRepoOwners,
  testGitHubRepoAccess,
  validateWorkspaceRepoSafety,
  WORKSPACE_AGENTS_FILENAME,
  WORKSPACE_MARKER_FILENAME,
} from '@/services/git/githubRepo'

describe('github workspace repo safety guard', () => {
  const originalFetch = global.fetch

  afterEach(() => {
    global.fetch = originalFetch
  })

  it('should allow empty repositories (404 from contents API)', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({ status: 404, ok: false }) as typeof fetch
    const res = await validateWorkspaceRepoSafety({ owner: 'alice', repo: 'empty-repo', token: 'tok' })
    expect(res).toEqual({ safe: true, isEmpty: true, hasMarker: false })
  })

  it('should allow repositories containing .magickmonkey.json at root', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      status: 200,
      ok: true,
      json: async () => [
        { path: 'README.md', sha: '1', size: 10, type: 'file' },
        { path: WORKSPACE_MARKER_FILENAME, sha: '2', size: 20, type: 'file' },
      ],
    }) as typeof fetch
    const res = await validateWorkspaceRepoSafety({ owner: 'alice', repo: 'mm-ws', token: 'tok' })
    expect(res).toEqual({ safe: true, isEmpty: false, hasMarker: true })
  })

  it('should reject non-empty repositories missing .magickmonkey.json', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      status: 200,
      ok: true,
      json: async () => [
        { path: 'package.json', sha: '1', size: 100, type: 'file' },
        { path: 'src', sha: '2', size: 0, type: 'dir' },
      ],
    }) as typeof fetch
    const res = await validateWorkspaceRepoSafety({ owner: 'alice', repo: 'other-project', token: 'tok' })
    expect(res.safe).toBe(false)
    expect(res.reason).toContain(WORKSPACE_MARKER_FILENAME)
  })
})

describe('github owners and workspace repo creation', () => {
  const originalFetch = global.fetch

  afterEach(() => {
    global.fetch = originalFetch
  })

  it('should list personal user and deduplicate orgs from /user/orgs and /user/repos', async () => {
    global.fetch = jest.fn(async (url: string | URL | Request) => {
      const target = String(url)
      if (target.endsWith('/user')) {
        return { ok: true, status: 200, json: async () => ({ login: 'alice' }) }
      }
      if (target.includes('/user/orgs')) {
        return { ok: true, status: 200, json: async () => [{ login: 'acme-org', description: 'Acme Team' }] }
      }
      if (target.includes('/user/repos')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            { owner: { login: 'acme-org', type: 'Organization' } },
            { owner: { login: 'hidden-org', type: 'Organization' } },
            { owner: { login: 'alice', type: 'User' } },
          ],
        }
      }
      return { ok: false, status: 404, json: async () => ({}) }
    }) as unknown as typeof fetch

    const owners = await listGitHubRepoOwners('tok')
    expect(owners).toEqual([
      { login: 'alice', type: 'user' },
      { login: 'acme-org', type: 'org', description: 'Acme Team' },
      { login: 'hidden-org', type: 'org' },
    ])
  })

  it('should POST to /orgs/:org/repos when org is provided', async () => {
    const calls: string[] = []
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url)
      calls.push(`${init?.method ?? 'GET'} ${target}`)
      if (init?.method === 'POST') {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            name: 'magickmonkey-workspace',
            full_name: 'acme-org/magickmonkey-workspace',
            default_branch: 'main',
            private: true,
            owner: { login: 'acme-org' },
          }),
        }
      }
      if (init?.method === 'GET') {
        return { ok: false, status: 404, json: async () => ({}) }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ commit: { sha: 'c1' }, content: { sha: 'b1' } }),
      }
    }) as unknown as typeof fetch

    const created = await createGitHubWorkspaceRepo('tok', 'magickmonkey-workspace', { org: 'acme-org' })
    expect(created.fullName).toBe('acme-org/magickmonkey-workspace')
    expect(calls[0]).toBe('POST https://api.github.com/orgs/acme-org/repos')
    expect(calls.some((c) => c.startsWith('PUT ') && c.endsWith(`/contents/${WORKSPACE_AGENTS_FILENAME}`))).toBe(true)
    expect(buildWorkspaceAgentsContent()).toContain(WORKSPACE_MARKER_FILENAME)
  })

  it('should reject invalid organization names and invalid repository names', async () => {
    await expect(createGitHubWorkspaceRepo('tok', 'magickmonkey-workspace', { org: '../evil' })).rejects.toThrow(/Invalid GitHub organization name/)
    await expect(createGitHubWorkspaceRepo('tok', '../bad-repo')).rejects.toThrow(/Invalid GitHub repository name/)
  })

  it('should create a public custom-named repository when isPrivate is false', async () => {
    let postedBody: Record<string, unknown> | null = null
    global.fetch = jest.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'POST') {
        postedBody = JSON.parse(String(init.body)) as Record<string, unknown>
        return {
          ok: true,
          status: 201,
          json: async () => ({
            name: 'magky-demo-workspace',
            full_name: 'alice/magky-demo-workspace',
            default_branch: 'main',
            private: false,
            owner: { login: 'alice' },
          }),
        }
      }
      if (init?.method === 'GET') {
        return { ok: false, status: 404, json: async () => ({}) }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ commit: { sha: 'c1' }, content: { sha: 'b1' } }),
      }
    }) as unknown as typeof fetch

    const created = await createGitHubWorkspaceRepo('tok', 'magky-demo-workspace', { isPrivate: false })
    expect(created.fullName).toBe('alice/magky-demo-workspace')
    expect(created.isPrivate).toBe(false)
    expect(postedBody).toMatchObject({
      name: 'magky-demo-workspace',
      private: false,
    })
  })

  it('should list existing branches and return empty array on 404', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [
        { name: 'main', protected: true },
        { name: 'dev', protected: false },
      ],
    }) as typeof fetch

    const branches = await listGitHubBranches({ owner: 'alice', repo: 'mm-ws', token: 'tok' })
    expect(branches).toEqual([
      { name: 'main', protected: true },
      { name: 'dev', protected: false },
    ])

    global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, status: 404 }) as typeof fetch
    await expect(listGitHubBranches({ owner: 'alice', repo: 'empty', token: 'tok' })).resolves.toEqual([])
  })

  it('should parse ownerType from GitHub repo access check', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        full_name: 'acme-org/magickmonkey-workspace',
        default_branch: 'main',
        private: true,
        owner: { type: 'Organization' },
      }),
    }) as typeof fetch

    const res = await testGitHubRepoAccess({ owner: 'acme-org', repo: 'magickmonkey-workspace', token: 'tok' })
    expect(res).toEqual({
      ok: true,
      fullName: 'acme-org/magickmonkey-workspace',
      defaultBranch: 'main',
      isPrivate: true,
      ownerType: 'Organization',
    })
  })
})
