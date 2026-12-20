import { fetchFiles } from '@/app/api/scripts/actions'
import { isManagedScriptFilename } from '@/constants/file'
import type { RuleTargetType } from '@/services/tampermonkey/types'
import { isManagedSkillFilename } from '@/shared/skills/filenames'

import { RuleEditorForm } from '../_components/RuleEditorForm'

export const dynamic = 'force-dynamic'

export default async function SettingsRuleNewPage({
  searchParams,
}: {
  searchParams: Promise<{ wildcard?: string | string[]; script?: string | string[]; targetType?: string | string[] }>
}) {
  const resolved = await searchParams
  const pickFirst = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined
  const rawType = pickFirst(resolved.targetType)
  const targetType: RuleTargetType | undefined = rawType === 'script' || rawType === 'skill' ? rawType : undefined
  const initialValues = {
    wildcard: pickFirst(resolved.wildcard),
    script: pickFirst(resolved.script),
    targetType,
  }

  const filesResult = await fetchFiles().catch(() => ({ files: {}, updatedAt: Date.now() }))
  const allNames = Object.keys(filesResult.files)
  const availableScripts = allNames.filter(isManagedScriptFilename).sort()
  const availableSkills = allNames.filter(isManagedSkillFilename).sort()

  return <RuleEditorForm mode="create" availableScripts={availableScripts} availableSkills={availableSkills} initialValues={initialValues} />
}
