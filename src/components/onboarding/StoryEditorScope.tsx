'use client'

import { uploadWithProgress } from '@/lib/upload'
import { createContext, useCallback, useContext, type ReactNode } from 'react'

const Target = createContext<string | undefined>(undefined)
export function StoryEditorScope({ target, children }: { target?: string; children: ReactNode }) {
    return <Target.Provider value={target}>{children}</Target.Provider>
}

export function useStoryTarget() {
    return useContext(Target)
}

export function useStoryFetch() {
    const target = useStoryTarget()
    return useCallback(
        (path: string, init?: RequestInit) => {
            const query = target ? '?artisanId=' + encodeURIComponent(target) : ''
            return fetch('/api/artisans/me/story' + path + query, init)
        },
        [target],
    )
}

export function useStoryUpload() {
    const target = useStoryTarget()
    return useCallback((file: File, progress?: (percent: number) => void) =>
        uploadWithProgress(file, progress, target ? { managedArtisanId: target } : undefined), [target])
}
