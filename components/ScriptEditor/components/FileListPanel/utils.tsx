import { TbBrandTypescript } from 'react-icons/tb'
import { VscFile, VscFileCode, VscJson, VscMarkdown } from 'react-icons/vsc'

import { FileStatus } from '@/components/ScriptEditor/types'
import { isManagedSkillFilename } from '@/shared/skills/filenames'

/**
 * Get file icon based on extension
 * @param fileName File name
 * @returns React icon component
 */
export function getFileIcon(fileName: string): React.ReactNode {
  if (isManagedSkillFilename(fileName)) {
    return <VscMarkdown className="w-3.5 h-3.5 text-[#a78bfa]" />
  }
  const ext = fileName.split('.').pop()?.toLowerCase()
  const iconMap: Record<string, React.ReactNode> = {
    ts: <TbBrandTypescript className="w-3.5 h-3.5 text-[#3178c6]" />,
    tsx: <VscFileCode className="w-3.5 h-3.5 text-[#3178c6]" />,
    js: <VscFileCode className="w-3.5 h-3.5 text-[#f7df1e]" />,
    jsx: <VscFileCode className="w-3.5 h-3.5 text-[#61dafb]" />,
    json: <VscJson className="w-3.5 h-3.5 text-[#cbcb41]" />,
    css: <VscFileCode className="w-3.5 h-3.5 text-[#1572b6]" />,
    html: <VscFileCode className="w-3.5 h-3.5 text-[#e34c26]" />,
    md: <VscMarkdown className="w-3.5 h-3.5 text-[var(--mm-ink)]" />,
  }
  return iconMap[ext || ''] || <VscFile className="w-3.5 h-3.5 text-[var(--mm-ink)]" />
}

/**
 * Get file status indicator dot with localized tooltip title.
 * @param status File status
 * @param labels Optional localized tooltip labels
 * @returns React node for status indicator
 */
export function getFileStatusIndicator(status: FileStatus, labels?: { unsaved?: string; savedLocally?: string; deleted?: string }): React.ReactNode {
  switch (status) {
    case FileStatus.ModifiedUnsaved:
    case FileStatus.NewUnsaved:
      return <span className="w-1.5 h-1.5 rounded-full bg-[#3b82f6]" title={labels?.unsaved || 'Unsaved changes'} />
    case FileStatus.ModifiedSaved:
    case FileStatus.NewSaved:
      return <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]" title={labels?.savedLocally || 'Saved locally'} />
    case FileStatus.Deleted:
      return <span className="w-1.5 h-1.5 rounded-full bg-[#ef4444]" title={labels?.deleted || 'Deleted'} />
    case FileStatus.Unchanged:
    default:
      return null
  }
}

/**
 * Detect if running on macOS
 * @returns True if running on macOS
 */
export function isMacOS(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  return navigator.platform.toUpperCase().indexOf('MAC') >= 0 || navigator.userAgent.toUpperCase().indexOf('MAC') >= 0
}
