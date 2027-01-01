import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'Privacy policy for the Magky Chrome extension and self-hosted workspace.',
  alternates: {
    canonical: '/privacy',
  },
}

/**
 * Public Privacy Policy page required for Chrome Web Store listing.
 * Accessible without authentication over HTTPS at `/privacy`.
 * @returns Static privacy policy page markup
 */
export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-sm leading-relaxed text-[var(--mm-ink)]">
      <header className="border-b border-[var(--mm-border-subtle)] pb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mm-ink-subtle)]">Magky Chrome Extension &amp; Workspace</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="mt-2 text-xs text-[var(--mm-ink-subtle)]">Effective Date: December 29, 2026</p>
      </header>

      <div className="mt-8 space-y-8">
        <section className="space-y-2">
          <h2 className="text-base font-semibold">1. Overview &amp; Single Purpose</h2>
          <p className="text-[var(--mm-ink-muted)]">
            Magky is an AI web assistant, userscript manager, and end-to-end encrypted (E2EE) credential vault designed to help users automate and customize web pages they visit.
            Magky is built with a local-first architecture: your settings, scripts, and secrets stay in your browser unless you explicitly connect your own self-hosted server or
            configure an AI model provider.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">2. Data Stored Locally in Your Browser</h2>
          <p className="text-[var(--mm-ink-muted)]">The extension stores the following data strictly in Chrome local/session storage:</p>
          <ul className="list-disc space-y-1.5 pl-5 text-[var(--mm-ink-muted)]">
            <li>Extension preferences (theme, language, shell enable/disable states, excluded domains, and log retention policies).</li>
            <li>User-installed scripts, URL match rules, and per-script capability permissions.</li>
            <li>Model provider endpoints and encrypted API keys configured by you.</li>
            <li>Session debug logs and agent run traces, automatically pruned according to your configured retention limits.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">3. End-to-End Encrypted Credential Vault</h2>
          <p className="text-[var(--mm-ink-muted)]">
            Credentials saved in the Magky Secret Vault are encrypted locally on your device using AES-256-GCM before being stored or synced. Your Master Passphrase and plaintext
            secrets are never transmitted to any third party or to your self-hosted Magky server in plaintext. Automated password/secret filling uses isolated DOM injection and
            redacts sensitive fields from AI model prompts.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">4. Data Sent to User-Configured AI Providers &amp; Self-Hosted Servers</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-[var(--mm-ink-muted)]">
            <li>
              <strong>AI Model Providers:</strong> Only when you explicitly send a prompt to the Kiki Agent, the extension sends your prompt and relevant page context (such as DOM
              structure, visible text, or—strictly when you invoke a visual inspection tool—a one-time viewport screenshot via <code>chrome.tabs.captureVisibleTab</code>, with
              passwords and cookies masked) directly to the AI API endpoint you configured (for example OpenAI, Anthropic, Google Gemini, DeepSeek, or your own local/self-hosted
              endpoint). Magky never captures screenshots silently in the background.
            </li>
            <li>
              <strong>Self-Hosted Magky Server (Optional):</strong> If you connect a self-hosted Magky server, the extension communicates only with that user-specified origin to
              sync your scripts, URL rules, settings, and zero-knowledge encrypted Vault ciphertexts.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">5. No Sale of User Data &amp; No Tracking</h2>
          <p className="text-[var(--mm-ink-muted)]">
            Magky does <strong>not</strong> sell, rent, or transfer user data to third parties, data brokers, or advertising networks. Magky does not inject ads, does not track
            your browsing history across websites, and does not run background telemetry on disabled tabs or excluded domains.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">6. User Control &amp; Data Deletion</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-[var(--mm-ink-muted)]">
            <li>You can disable Magky on a single tab, permanently exclude specific domains, or disable all tabs from the extension toolbar popup.</li>
            <li>You can clear operation logs, agent traces, script permissions, and Vault records at any time from the extension Admin dashboard.</li>
            <li>Uninstalling the extension immediately removes all locally stored extension data from Chrome.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold">7. Contact</h2>
          <p className="text-[var(--mm-ink-muted)]">
            For privacy questions or data inquiries, please open an issue on the project repository at{' '}
            <a href="https://github.com/magky-ai/magky/issues" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:opacity-80">
              github.com/magky-ai/magky
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  )
}
