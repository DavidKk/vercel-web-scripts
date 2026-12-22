import { getRules } from '@/app/actions/tampermonkey'
import { fetchFiles } from '@/app/api/scripts/actions'
import { isManagedScriptFilename } from '@/constants/file'
import { isManagedSkillFilename } from '@/shared/skills/filenames'

import { RuleEditorForm } from '../_components/RuleEditorForm'

export const dynamic = 'force-dynamic'

export default async function SettingsRuleDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const [rules, filesResult] = await Promise.all([getRules().catch(() => []), fetchFiles().catch(() => ({ files: {}, updatedAt: Date.now() }))])
  const allNames = Object.keys(filesResult.files)
  const availableScripts = allNames.filter(isManagedScriptFilename).sort()
  const availableSkills = allNames.filter(isManagedSkillFilename).sort()
  const rule = rules.find((r) => r.id === id) ?? null

  return <RuleEditorForm mode="edit" availableScripts={availableScripts} availableSkills={availableSkills} initialRule={rule} />
}
