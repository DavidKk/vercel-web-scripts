declare namespace NodeJS {
  interface ProcessEnv {
    /** JWT signing secret */
    JWT_SECRET: string
    /** JWT token expiration duration */
    JWT_EXPIRES_IN?: string
    /** AES-256-GCM master key for encrypting credentials stored in Turso / SQLite */
    SETTINGS_ENCRYPTION_KEY?: string
    /** Turso libSQL URL or local SQLite file URL (`file:...`) */
    TURSO_DATABASE_URL?: string
    /** Turso libSQL auth token (only required for remote `libsql://` databases) */
    TURSO_AUTH_TOKEN?: string
    /** Explicit 64-char SHA-256 workspace script key */
    SCRIPT_KEY?: string
    /** One-time bootstrap token for `/setup` */
    ADMIN_BOOTSTRAP_TOKEN?: string
    /** GitHub OAuth App Client ID for repository sync */
    GITHUB_CLIENT_ID?: string
    /** GitHub OAuth App Client Secret for repository sync */
    GITHUB_CLIENT_SECRET?: string
    /** Allow RFC1918 private model endpoints in self-hosted deployments */
    ALLOW_PRIVATE_MODEL_ENDPOINTS?: string
    /** Comma-separated internal host:port allowlist for SSRF guard */
    SSRF_ALLOWED_HOSTS?: string
    /** Optional hosted Signet SDK URL (`.../signet-client.mjs`) */
    SIGNET_SDK_URL?: string
  }
}
