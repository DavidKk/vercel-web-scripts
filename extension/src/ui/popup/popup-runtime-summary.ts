/**
 * Format the server and script count subtitle for extension popup.
 * Supports counts capped at 99+ display length.
 *
 * Examples:
 * - (0, 0) => '0 servers · 0 scripts'
 * - (1, 1) => '1 server · 1 script'
 * - (2, 3) => '2 servers · 3 scripts'
 * - (105, 500) => '99+ servers · 99+ scripts'
 */
export function formatRuntimeSummary(serverCount: number, scriptCount: number): string {
  const servers = Math.max(0, Number.isFinite(serverCount) ? serverCount : 0)
  const scripts = Math.max(0, Number.isFinite(scriptCount) ? scriptCount : 0)
  const serversDisplay = servers > 99 ? '99+' : `${servers}`
  const scriptsDisplay = scripts > 99 ? '99+' : `${scripts}`
  const serversLabel = `${serversDisplay} ${servers === 1 ? 'server' : 'servers'}`
  const scriptsLabel = `${scriptsDisplay} ${scripts === 1 ? 'script' : 'scripts'}`
  return `${serversLabel} · ${scriptsLabel}`
}
