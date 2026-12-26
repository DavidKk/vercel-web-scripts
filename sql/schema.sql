-- MagickMonkey Turso (libSQL / SQLite) schema
-- Architecture:
--   - Auth: Signet (vercel-2fa) SSO mapped to local `users` table
--   - Source & full version history: GitHub private repository (never duplicated in DB)
--   - Hot runtime layer & business data: Turso (`compiled_artifacts` keeps at most `alpha` + `stable` per artifact via UPSERT)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  signet_sub TEXT UNIQUE,
  username TEXT NOT NULL UNIQUE,
  email TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  password_hash TEXT,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS system_state (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS git_connections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'github',
  auth_mode TEXT NOT NULL CHECK (auth_mode IN ('oauth', 'app', 'pat')),
  repo_owner TEXT,
  repo_name TEXT,
  default_branch TEXT NOT NULL DEFAULT 'main',
  installation_id TEXT,
  access_token_enc TEXT,
  refresh_token_enc TEXT,
  token_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_git_connections_user_provider
  ON git_connections(user_id, provider);

CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('script', 'skill', 'config')),
  filename TEXT NOT NULL,
  git_path TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  version TEXT,
  head_commit_sha TEXT,
  stable_commit_sha TEXT,
  content_hash TEXT,
  byte_length INTEGER NOT NULL DEFAULT 0,
  meta_json TEXT NOT NULL DEFAULT '{}',
  ota_stage TEXT NOT NULL DEFAULT 'alpha' CHECK (ota_stage IN ('alpha', 'stable')),
  auto_upgrade INTEGER NOT NULL DEFAULT 1,
  locked_version TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  optimistic_ver INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, type, filename),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_artifacts_user_type_active
  ON artifacts(user_id, type, deleted_at);

-- Keeps ONLY the active hot artifact per (artifact_id, track) via UPSERT.
-- Historical source versions live in Git so DB storage never grows with commit history.
CREATE TABLE IF NOT EXISTS compiled_artifacts (
  artifact_id TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('alpha', 'stable')),
  user_id TEXT NOT NULL,
  commit_sha TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  wrapper_version INTEGER NOT NULL DEFAULT 2,
  compiled_content TEXT NOT NULL,
  byte_length INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (artifact_id, track),
  FOREIGN KEY (artifact_id) REFERENCES artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_compiled_artifacts_user_track
  ON compiled_artifacts(user_id, track);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'global' CHECK (scope IN ('global', 'device')),
  device_id TEXT NOT NULL DEFAULT '',
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key, scope, device_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ai_channels (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT NOT NULL,
  models_endpoint TEXT,
  default_model TEXT NOT NULL,
  api_key_enc TEXT,
  sync_key INTEGER NOT NULL DEFAULT 0,
  is_device_local INTEGER NOT NULL DEFAULT 0,
  is_small_model INTEGER NOT NULL DEFAULT 0,
  system_prompt_id TEXT NOT NULL DEFAULT 'auto',
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ai_channels_user
  ON ai_channels(user_id, sort_order);

CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '["scripts:read","skills:read"]',
  last_used_at INTEGER,
  expires_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_api_tokens_user
  ON api_tokens(user_id, revoked_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('user', 'agent', 'mcp', 'system')),
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  trace_id TEXT,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_time
  ON audit_logs(user_id, created_at DESC);

-- Short-lived, single-use OAuth PKCE authorization codes for Chrome extension login.
CREATE TABLE IF NOT EXISTS extension_auth_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  code_challenge_method TEXT NOT NULL DEFAULT 'S256' CHECK (code_challenge_method = 'S256'),
  device_name TEXT NOT NULL DEFAULT 'Chrome Extension',
  device_id TEXT,
  scopes_json TEXT NOT NULL DEFAULT '["settings:read","settings:write","scripts:read","skills:read"]',
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Per-device revocable extension sessions (rotating refresh tokens).
CREATE TABLE IF NOT EXISTS extension_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL DEFAULT 'Chrome Extension',
  device_id TEXT,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '["settings:read","settings:write","scripts:read","skills:read"]',
  refresh_expires_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_extension_sessions_user
  ON extension_sessions(user_id, revoked_at);

-- Zero-knowledge E2EE Secret Vault configuration (wrapped 256-bit DEK + optional cloud 2FA gate; server never holds Vault Key or passphrase).
CREATE TABLE IF NOT EXISTS user_vault_configs (
  user_id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  wrapped_dek_json TEXT NOT NULL,
  vault_key_proof_hash TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_secret_enc TEXT,
  totp_recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Zero-knowledge E2EE Secret Vault items (domain-salted host_slots_json + AES-256-GCM envelopes with allowedHosts bound in AAD).
CREATE TABLE IF NOT EXISTS user_vault_items (
  user_id TEXT NOT NULL,
  secret_key TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('login', 'secret')),
  allowed_hosts_json TEXT NOT NULL,
  host_slots_json TEXT NOT NULL DEFAULT '[]',
  label_hint TEXT NOT NULL DEFAULT '',
  require_confirm INTEGER NOT NULL DEFAULT 0,
  iv TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  PRIMARY KEY (user_id, secret_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_vault_items_user_updated
  ON user_vault_items(user_id, updated_at);
