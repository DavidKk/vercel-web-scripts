'use client'

import { createContext, type ReactNode, useContext } from 'react'

import type { WorkspaceType } from '@/shared/sync/extension-settings'

const WorkspaceContext = createContext<WorkspaceType>('personal')

export function WorkspaceProvider({ workspaceType, children }: { workspaceType: WorkspaceType; children: ReactNode }) {
  return <WorkspaceContext.Provider value={workspaceType}>{children}</WorkspaceContext.Provider>
}

export function useWorkspaceType(): WorkspaceType {
  return useContext(WorkspaceContext)
}
