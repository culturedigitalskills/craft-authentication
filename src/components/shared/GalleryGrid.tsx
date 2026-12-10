'use client'
import { useTranslations as useInterfaceTranslations } from 'next-intl'

import { useState, useEffect, useMemo } from 'react'
import Image from 'next/image'
import { GalleryLightbox } from './GalleryLightbox'
import { getClientC2PAState } from '@/lib/c2pa-client'
import type { C2PAState } from '@/types/c2pa'
import { Check, Play, Music } from 'lucide-react'
import { mediaKind } from '@/lib/media-kind'

interface GalleryImage {
    id: string
    mediaId: string
    url: string
    mimeType?: string | null
}

interface GalleryGridProps {
    images: GalleryImage[]
    artisanUserId?: string
    /** See ScMedia: owner-only media cannot go through the optimizer. */
    unoptimized?: boolean
}

export function GalleryGrid({ images, artisanUserId, unoptimized }: GalleryGridProps) {
    const tui = useInterfaceTranslations('interface')

    const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
    const [c2paStates, setC2paStates] = useState<Record<string, C2PAState>>({})

    const perPage = 6
    const [page, setPage] = useState(0)
    const pageCount = Math.max(1, Math.ceil(images.length / perPage))
    const currentPage = Math.min(page, pageCount - 1)
    const start = currentPage * perPage
    const visible = useMemo(() => images.slice(start, start + perPage), [images, start])

    const opened = lightboxIndex === null ? null : images[lightboxIndex]
    useEffect(() => {
        if (!artisanUserId || !opened || mediaKind(opened.mimeType) !== 'image') return
        const controller = new AbortController()
        async function verify(image: GalleryImage, maker: string) {
            try {
                const response = await fetch(image.url, { signal: controller.signal })
                if (!response.ok) return
                const blob = await response.blob()
                if (controller.signal.aborted) return
                const file = new File([blob], 'gallery_' + image.mediaId, { type: blob.type })
                const result = await getClientC2PAState(file, maker)
                if (!controller.signal.aborted) setC2paStates(previous => ({ ...previous, [image.mediaId]: result }))
            } catch (error) {
                if (!controller.signal.aborted) console.error('Gallery verification failed:', error)
            }
        }
        void verify(opened, artisanUserId)
        return () => controller.abort()
    }, [opened, artisanUserId])

    return (
        <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {visible.map((image, index) => {
                    const kind = mediaKind(image.mimeType)
                    return (
                        <div
                            key={image.mediaId}
                            className="group relative aspect-square cursor-pointer overflow-hidden rounded-lg border border-border"
                            onClick={() => setLightboxIndex(start + index)}
                        >
                            {kind === 'image' && (
                                <Image
                                    src={image.url}
                                    alt={tui('galleryPhoto')}
                                    fill
                                    sizes="(max-width: 768px) 50vw, 25vw"
                                    unoptimized={unoptimized}
                                    className="object-cover transition-transform group-hover:scale-105"
                                />
                            )}
                            {kind === 'video' && (
                                <>
                                    <video
                                        src={image.url}
                                        muted
                                        playsInline
                                        preload="metadata"
                                        className="h-full w-full object-cover transition-transform group-hover:scale-105"
                                    />
                                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white">
                                            <Play className="h-6 w-6 translate-x-0.5 fill-current" />
                                        </div>
                                    </div>
                                </>
                            )}
                            {kind === 'audio' && (
                                <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-muted to-muted/50 text-muted-foreground">
                                    <Music className="h-10 w-10" />
                                    <span className="text-xs">{tui('audio')}</span>
                                </div>
                            )}
                            {c2paStates[image.mediaId] === 'owned' && (
                                <div
                                    className="absolute end-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md"
                                    title={tui('ownerVerifiedViaC2paContentCredentials')}
                                    onClick={(e) => {
                                        // Prevent triggering lightbox when clicking on the verification badge
                                        e.stopPropagation()
                                    }}
                                >
                                    <Check className="h-4 w-4 stroke-[3]" />
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>

            {pageCount > 1 && (
                <div className="mt-4 flex items-center justify-between gap-3">
                    <button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}
                        className="rounded border px-3 py-2 disabled:opacity-40">{tui('previous')}</button>
                    <span aria-live="polite">{currentPage + 1} / {pageCount}</span>
                    <button type="button" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}
                        className="rounded border px-3 py-2 disabled:opacity-40">{tui('next')}</button>
                </div>
            )}

            {lightboxIndex !== null && (
                <GalleryLightbox
                    images={images}
                    ownerVerified={c2paStates[images[lightboxIndex].mediaId] === 'owned'}
                    currentIndex={lightboxIndex}
                    onClose={() => setLightboxIndex(null)}
                    onNavigate={setLightboxIndex}
                />
            )}
        </>
    )
}
