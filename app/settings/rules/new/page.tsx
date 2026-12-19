import { fetchFiles } from '@/app/api/scripts/actions'
import { isManagedScriptFilename } from '@/constants/file'
import { isManagedSkillFilename } from '@/shared/skills/filenames'

import { RuleEditorForm } from '../_components/RuleEditorForm'

export const dynamic = 'force-dynamic'

export default async function SettingsRuleNewPage() {
  const filesResult = await fetchFiles().catch(() => ({ files: {}, updatedAt: Date.now() }))
  const allNames = Object.keys(filesResult.files)
  const availableScripts = allNames.filter(isManagedScriptFilename).sort()
  const availableSkills = allNames.filter(isManagedSkillFilename).sort()

  return <RuleEditorForm mode="create" availableScripts={availableScripts} availableSkills={availableSkills} />
}
