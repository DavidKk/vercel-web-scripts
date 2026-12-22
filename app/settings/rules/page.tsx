import { getRules } from '@/app/actions/tampermonkey'

import { RulesSettingsPanel } from './RulesSettingsPanel'

export const dynamic = 'force-dynamic'

export default async function SettingsRulesPage() {
  const rules = await getRules().catch(() => [])
  return <RulesSettingsPanel initialRules={rules} />
}
