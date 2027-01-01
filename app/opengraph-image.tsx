import { ImageResponse } from 'next/og'

export const alt = 'Magky — Proactive AI Skills, TypeScript Userscripts & WebMCP Browser Agent'
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = 'image/png'

/**
 * Render the 1200x630 OpenGraph and Twitter Card social preview banner for Magky.
 * @returns Generated PNG ImageResponse
 */
export default function OpenGraphImage(): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '64px 72px',
        background: 'linear-gradient(135deg, #0b1120 0%, #111c38 55%, #1e1b4b 100%)',
        color: '#f8fafc',
        fontFamily: 'sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '22px' }}>
        <div
          style={{
            width: '76px',
            height: '76px',
            borderRadius: '20px',
            background: 'linear-gradient(135deg, #38bdf8 0%, #2563eb 52%, #4f46e5 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 16px 36px rgba(37, 99, 235, 0.38)',
          }}
        >
          <svg width="52" height="52" viewBox="0 0 100 100" fill="none">
            <circle cx="23" cy="52" r="14" fill="#ffffff" />
            <circle cx="23" cy="52" r="7" fill="#2563eb" />
            <circle cx="77" cy="52" r="14" fill="#ffffff" />
            <circle cx="77" cy="52" r="7" fill="#2563eb" />
            <circle cx="50" cy="53" r="29" fill="#ffffff" />
            <path d="M47 26 C52 17, 60 17, 58 26 Z" fill="#ffffff" />
            <rect x="39" y="45" width="7" height="14" rx="3.5" fill="#2563eb" />
            <rect x="54" y="45" width="7" height="14" rx="3.5" fill="#2563eb" />
          </svg>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: '36px', fontWeight: 800, letterSpacing: '-0.02em' }}>Magky</span>
          <span style={{ fontSize: '18px', color: '#93c5fd', fontWeight: 600 }}>Chrome MV3 Extension &amp; Self-Hosted Studio</span>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '1020px' }}>
        <div style={{ fontSize: '56px', fontWeight: 800, lineHeight: 1.14, letterSpacing: '-0.03em' }}>Proactive AI Skills, TypeScript Userscripts &amp; WebMCP Page Tools.</div>
        <div style={{ fontSize: '24px', color: '#cbd5e1', lineHeight: 1.45 }}>
          In-page Floating Pill &amp; Side Panel Agent · Zero-token site adapters · TypeScript 5.9 IDE · Docker SQLite, GitHub &amp; HTTP MCP sync.
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        {['Proactive Skills', 'WebMCP Tools', 'TypeScript 5.9', 'Local & Cloud AI', 'MIT Open Source'].map((pill) => (
          <div
            key={pill}
            style={{
              padding: '9px 18px',
              borderRadius: '999px',
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(125, 211, 252, 0.3)',
              color: '#e0f2fe',
              fontSize: '17px',
              fontWeight: 600,
            }}
          >
            {pill}
          </div>
        ))}
      </div>
    </div>,
    {
      ...size,
    }
  )
}
