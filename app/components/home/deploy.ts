import { repositoryUrl } from '@/config/package'

function normalizeRepositoryUrl(url: string): string {
  return url
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .trim()
}

/** Fallback canonical GitHub repository URL. */
const DEFAULT_REPO_URL = 'https://github.com/magky-ai/magky'

/** Anchor ID for the core features section on the homepage. */
export const HOME_FEATURES_SECTION_ID = 'features'

/** Anchor ID for the Chrome extension installation guide section on the homepage. */
export const HOME_EXTENSION_SECTION_ID = 'extension'

/** Anchor ID for the runtime pipeline section on the homepage. */
export const HOME_PIPELINE_SECTION_ID = 'pipeline'

/** Anchor ID for the self-host deploy section on the homepage. */
export const HOME_DEPLOY_SECTION_ID = 'deploy'

/**
 * Resolve the normalized public GitHub repository URL for links and deploy templates.
 * @returns Normalized repository browse URL
 */
export function getRepositoryBrowseUrl(): string {
  return normalizeRepositoryUrl(repositoryUrl || DEFAULT_REPO_URL)
}

/**
 * Build the Vercel one-click clone & deploy URL for the visitor's own Vercel account.
 * @returns Vercel clone deployment URL
 */
export function getVercelDeployUrl(): string {
  return `https://vercel.com/new/clone?repository-url=${encodeURIComponent(getRepositoryBrowseUrl())}`
}

/**
 * Build the link to `.env.example` on the repository default branch.
 * @returns GitHub blob URL for `.env.example`
 */
export function getEnvExampleUrl(): string {
  return `${getRepositoryBrowseUrl()}/blob/main/.env.example`
}

/**
 * Build the link to the deployment guide section in the repository README.
 * @returns GitHub README anchor URL
 */
export function getReadmeDeployUrl(): string {
  return `${getRepositoryBrowseUrl()}#readme`
}
