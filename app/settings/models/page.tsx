import type { Metadata } from 'next'
import React from 'react'

import { ModelChannelSection } from '@/components/agent/settings/ModelChannelSection'

export const metadata: Metadata = {
  title: 'Model Channels — MagickMonkey',
  description: 'Configure LLM OpenAPI channels, gateway, and model rules',
}

/**
 * Model channels settings page.
 * @returns React page component
 */
export default function ModelsPage(): React.ReactElement {
  return <ModelChannelSection />
}
