import type { Metadata } from 'next'
import React from 'react'

import { ModelChannelEditor } from '@/components/agent/settings/ModelChannelEditor'

export const metadata: Metadata = {
  title: '编辑模型渠道 — MagickMonkey',
  description: '编辑现有的大模型 OpenAPI 接入渠道与过滤规则',
}

interface EditModelPageProps {
  params: Promise<{ id: string }>
}

/**
 * Page for editing an existing model channel.
 * @param props Page props containing route params
 * @returns React page component
 */
export default async function EditModelChannelPage(props: EditModelPageProps): Promise<React.ReactElement> {
  const { id } = await props.params

  return <ModelChannelEditor profileId={id} />
}
