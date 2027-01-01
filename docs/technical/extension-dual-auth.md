# Extension ↔ Service Dual-Layer Auth Design

## Goal

Replace long-lived static tokens for sensitive extension ↔ service operations with **login-based per-device OAuth (Authorization Code + PKCE)**, while keeping runtime script OTA delivery on a strictly read-only, minimal-privilege path.

## Two Tiers

| Tier                           | Endpoints                                                                                                         | Auth Credential                                                                                                           | Lifetime                                                 | Revocable                           |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------- |
| **Tier 1 — Sensitive APIs**    | `/api/settings/extension`, `/api/settings/rules`, `/api/settings/skills`, `/api/ai/chat`, `/api/v1/*`, `/api/mcp` | Short-lived Access JWT (`typ: "ext_access"`) + rotating Refresh Token (`mmr_*`) bound to a Turso `extension_sessions` row | Access: 15 min<br>Refresh: 30 days (rotated on each use) | Yes — instant per-device revocation |
| **Tier 2 — Runtime Read-Only** | `/api/tampermonkey/[key]/scripts`, `/api/tampermonkey/[key]/rule`, `/api/tampermonkey/[key]/tab-match`            | Existing `scriptKey` (read-only compiled artifact & rule index lookup)                                                    | Static per deployment                                    | Never accepted on Tier 1 endpoints  |

## OAuth Authorization Code + PKCE Flow (No Extra Manifest Permissions)

1. User clicks **Sign in** inside the extension (`admin.html#servers/<serviceId>`).
2. Extension background generates PKCE `code_verifier` (32 random bytes), `code_challenge = base64url(SHA-256(verifier))`, and CSRF `state`, persists pending state in `chrome.storage.session`, and opens:
   `{baseUrl}/extension/authorize?redirect_uri={chrome-extension://.../admin.html?ext_auth=1}&state=...&code_challenge=...&code_challenge_method=S256&device_name=...`
3. If the user is not signed in to Magky, `/extension/authorize` redirects to `/login?redirectUrl=...`.
4. After login, the user reviews the server origin, device name, and requested scopes, then clicks **Allow**.
5. `POST /api/auth/extension/authorize` creates a single-use, SHA-256-hashed `code` (120 s TTL) in Turso `extension_auth_codes` and redirects to `redirect_uri` with `code` + `state`.
6. Background intercepts the tab redirect matching its own `chrome-extension://<id>/admin.html?ext_auth=1`, validates `state`, exchanges `code` + `code_verifier` at `POST /api/auth/extension/token`, stores the per-service session in `chrome.storage.local` (`vws_extension_service_auth`), and closes the auth tab.
7. On subsequent Tier 1 requests, the extension attaches `Authorization: Bearer <accessToken>`, refreshing automatically when <60 s remain (single-flight lock prevents refresh-token rotation races).

## Security Guarantees

- **No static master secret in extension storage** for configs, rules, skills, or AI proxy calls.
- **PKCE S256 + single-use 120 s auth code** prevents interception/replay.
- **Strict redirect URI validation**: only `chrome-extension://` callbacks are accepted (no open redirect).
- **Immediate server-side revocation**: every `ext_access` JWT checks `extension_sessions.revoked_at IS NULL` in Turso.
- **Refresh token rotation**: old refresh token hash is replaced on every refresh.
- **Credentials stay local**: `vws_extension_service_auth` is never synced to the server and never written to logs.
