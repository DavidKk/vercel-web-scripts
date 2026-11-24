import type { Metadata } from 'next'
import React from 'react'

import { ModelChannelEditor } from '@/components/agent/settings/ModelChannelEditor'

export const metadata: Metadata = {
  title: '新增模型渠道 — MagickMonkey',
  description: '配置新的大模型 OpenAPI 接入渠道',
}

/**
 * Page for creating a new model channel.
 * @returns React page component
 */
export default function NewModelChannelPage(): React.ReactElement {
  return <ModelChannelEditor isNew />
}
