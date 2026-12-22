import { listPlatformSkills } from '@/services/skills/platformSkills'

import { PlatformSkillsPanel } from './PlatformSkillsPanel'

export const dynamic = 'force-dynamic'

export default async function SettingsSkillsPage() {
  const skills = await listPlatformSkills().catch(() => [])
  return <PlatformSkillsPanel initialSkills={skills} />
}
