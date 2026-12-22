import { getPlatformSkillById } from '@/services/skills/platformSkills'

import { PlatformSkillEditorForm } from '../_components/PlatformSkillEditorForm'

export const dynamic = 'force-dynamic'

export default async function SettingsSkillDetailPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  const skill = await getPlatformSkillById(id).catch(() => null)
  return <PlatformSkillEditorForm mode="edit" initialSkill={skill} />
}
