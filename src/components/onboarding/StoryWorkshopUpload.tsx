'use client'
import { useTranslations as useInterfaceTranslations } from 'next-intl'

import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight, ImagePlus, Loader2, Trash2 } from 'lucide-react'
import Image from 'next/image'
import { CaptionedVideo } from '@/components/shared/CaptionedVideo'
import { MAX_IMAGE_MB, MAX_VIDEO_MB, prepareFileForUpload } from '@/lib/media-limits'
import { useStoryTarget, useStoryFetch } from './StoryEditorScope'
import { useStoryUpload } from './StoryEditorScope'

export interface WorkshopMedia {
    attachmentId: string
    mediaId: string
    url: string
    isVideo: boolean
    inPublicGallery?: boolean
}

interface StoryWorkshopUploadProps {
    storyId: string | null
    ensureStory?: () => Promise<string | null>
    // Controlled by the wizard so uploads survive stepping away and back — the
    // step subtree remounts on navigation, which would otherwise reset local state.
    items: WorkshopMedia[]
    onItemsChange: Dispatch<SetStateAction<WorkshopMedia[]>>
    // mediaId -> transcript status; READY videos get a captions track.
    captionStatuses?: Record<string, string>
    // Uploads enqueue caption jobs server-side — lets the wizard refresh statuses.
    onUploaded?: () => void
}

export function StoryWorkshopUpload({
    storyId, ensureStory,
    items,
    onItemsChange,
    captionStatuses = {},
    onUploaded,
}: StoryWorkshopUploadProps) {
    const uploadStoryFile = useStoryUpload()
    const tui = useInterfaceTranslations('interface')

    const t = useTranslations('craftStory.workshop')
    const tStory = useTranslations('craftStory')
    const fileInputRef = useRef<HTMLInputElement>(null)
    const [isUploading, setIsUploading] = useState(false)
    const [progress, setProgress] = useState(0)
    const [error, setError] = useState<string | null>(null)
    // Reorder bookkeeping: the order the artisan last asked for, the order the
    // server has confirmed, and whether a request is currently out.
    const latestOrderRef = useRef<string[] | null>(null)
    const serverOrderRef = useRef<string[]>(items.map((i) => i.attachmentId))
    const reorderInFlightRef = useRef(false)

    const targetArtisan = useStoryTarget()
    const storyFetch = useStoryFetch()
    const galleryLabel = useTranslations('createCraft')
    type GalleryFile = { isPublic: boolean; mediaId: string; url: string; mimeType: string }
    const [gallery, setGallery] = useState<GalleryFile[] | null>(null)

    const [page, setPage] = useState(0)
    const start = page * 6

    async function toggleGallery() {
        setPage(0)
        if (gallery) { setGallery(null); return }
        try {
            const query = targetArtisan ? '?artisanId=' + encodeURIComponent(targetArtisan) : ''
            const res = await fetch('/api/media/gallery' + query)
            if (!res.ok) throw new Error()
            setGallery(await res.json())
        } catch { setError(galleryLabel('galleryLoadFailed')) }
    }

    async function attach(mediaId: string, target: string, displayOrder: number) {
        const response = await fetch('/api/media/attachments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mediaId, entityType: 'CraftStory', entityId: target,
                attachmentType: 'PROCESS', displayOrder }),
        })
        if (!response.ok) throw new Error(tui('attachmentFailed'))
        return (await response.json()).id as string
    }

    async function addFromGallery(file: GalleryFile) {
        setIsUploading(true)
        setError(null)
        try {
            const target = storyId ?? await ensureStory?.()
            if (!target) throw new Error(tui('attachmentFailed'))
            const attachmentId = await attach(file.mediaId, target, items.length)
            onItemsChange(prev => [...prev, { attachmentId, mediaId: file.mediaId,
                url: file.url, inPublicGallery: file.isPublic, isVideo: file.mimeType.startsWith('video/') }])
            serverOrderRef.current = [...serverOrderRef.current, attachmentId]
            onUploaded?.()
        } catch { setError(tui('attachmentFailed')) }
        finally { setIsUploading(false) }
    }

    async function addToGallery(item: WorkshopMedia) {
        if (!window.confirm(t('confirmPublic'))) return
        setError(null)
        try {
            const response = await storyFetch('/gallery', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mediaId: item.mediaId }),
            })
            if (response.status === 403 && targetArtisan) {
                setError(tStory('consent.makerApproval'))
                return
            }
            if (!response.ok) throw new Error()
            onItemsChange(prev => prev.map(i => i.mediaId === item.mediaId ? { ...i, inPublicGallery: true } : i))
            setGallery(null)
        } catch { setError(tui('attachmentFailed')) }
    }

    async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
        const files = Array.from(e.target.files ?? [])
        if (files.length === 0) return

        setError(null)

        // Validate (and downscale images) up front so nothing uploads when a
        // file in the batch is over the limit.
        const prepared = await Promise.all(files.map(prepareFileForUpload))
        const rejected = prepared.find((p) => !p.ok)
        if (rejected && !rejected.ok) {
            setError(
                rejected.reason === 'videoTooLarge'
                    ? t('videoTooLarge', { max: rejected.maxMb })
                    : t('imageTooLarge', { max: rejected.maxMb }),
            )
            if (fileInputRef.current) fileInputRef.current.value = ''
            return
        }
        const readyFiles = prepared.flatMap((p) => (p.ok ? [p.file] : []))

        setIsUploading(true)
        setProgress(0)
        const perFilePct = new Array(readyFiles.length).fill(0)
        try {
            const target = storyId ?? await ensureStory?.()
            if (!target) throw new Error(tui('uploadFailed'))
            // Upload and attach in parallel; failures don't block the rest.
            const results = await Promise.allSettled(
                readyFiles.map(async (file, i) => {
                    const outcome = await uploadStoryFile(file, (pct) => {
                        perFilePct[i] = pct
                        setProgress(
                            Math.round(perFilePct.reduce((a, b) => a + b, 0) / perFilePct.length),
                        )
                    })
                    if (!outcome.ok) throw new Error(outcome.error || tui('uploadFailed'))

                    const attachmentId = await attach(outcome.media.id, target, items.length + i)
                    return {
                        attachmentId,
                        mediaId: outcome.media.id,
                        url: `/api/media/${outcome.media.id}`,
                        isVideo: (outcome.media.mimeType ?? '').startsWith('video/'),
                    }
                }),
            )

            const uploaded = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
            if (uploaded.length > 0) {
                onItemsChange((prev) => [...prev, ...uploaded])
                // The server appended these at the end, so record them as part
                // of the confirmed order; a later reorder rollback keeps them.
                serverOrderRef.current = [
                    ...serverOrderRef.current,
                    ...uploaded.map((u) => u.attachmentId),
                ]
            }

            const firstFailure = results.find((r) => r.status === 'rejected')
            if (firstFailure && firstFailure.status === 'rejected') {
                const reason = firstFailure.reason
                setError(
                    reason instanceof Error && reason.message ? reason.message : t('uploadFailed'),
                )
            }
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : t('uploadFailed'))
        } finally {
            setIsUploading(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
            onUploaded?.()
        }
    }

    /**
     * Move an item one place earlier or later.
     *
     * The grid updates immediately and the whole new sequence is sent, so the
     * server never sees a half-applied order. Requests are single-flight with
     * last-wins: firing one per click let two quick clicks arrive out of order
     * and leave the database in an arrangement the grid never showed.
     */
    function handleMove(index: number, direction: -1 | 1) {
        const target = index + direction
        if (target < 0 || target >= items.length) return

        const reordered = [...items]
        ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
        onItemsChange(reordered)
        setError(null)

        latestOrderRef.current = reordered.map((i) => i.attachmentId)
        void syncOrder()
    }

    async function syncOrder() {
        if (reorderInFlightRef.current) return
        reorderInFlightRef.current = true
        try {
            // Re-check after each round trip: clicks made while a request was in
            // flight collapse into a single trailing request for the final order.
            while (
                latestOrderRef.current &&
                latestOrderRef.current.join() !== serverOrderRef.current.join()
            ) {
                const attempt = latestOrderRef.current
                const res = await fetch('/api/media/attachments', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        entityType: 'CraftStory',
                        entityId: storyId,
                        orderedAttachmentIds: attempt,
                    }),
                })
                if (!res.ok) throw new Error('Reorder failed')
                serverOrderRef.current = attempt
            }
        } catch {
            // Fall back to the last order the server confirmed. Rebuilt from the
            // current items rather than a snapshot, so anything uploaded while
            // the request was in flight survives the rollback.
            const confirmed = serverOrderRef.current
            onItemsChange((current) => {
                const rank = new Map(confirmed.map((id, i) => [id, i]))
                return [...current].sort(
                    (a, b) =>
                        (rank.get(a.attachmentId) ?? Number.MAX_SAFE_INTEGER) -
                        (rank.get(b.attachmentId) ?? Number.MAX_SAFE_INTEGER),
                )
            })
            latestOrderRef.current = null
            setError(t('reorderFailed'))
        } finally {
            reorderInFlightRef.current = false
        }
    }

    async function handleRemove(item: WorkshopMedia) {
        try {
            // Detach rather than destroy: a workshop photo can also live in the
            // artisan's gallery or on a craft, and the server only deletes the
            // file once nothing points at it.
            const res = await fetch(`/api/media/attachments/${item.attachmentId}`, {
                method: 'DELETE',
            })
            if (!res.ok) throw new Error('Delete failed')
            onItemsChange((prev) => prev.filter((i) => i.mediaId !== item.mediaId))
            // Drop it from the confirmed order too. Leaving it there makes the
            // comparison in syncOrder permanently unequal, so every later move
            // fires a request even when nothing changed, and a rollback would
            // rebuild the order from a list holding an id no item has.
            serverOrderRef.current = serverOrderRef.current.filter(
                (attachmentId) => attachmentId !== item.attachmentId,
            )
        } catch {
            setError(t('deleteFailed'))
        }
    }

    return (
        <div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {items.map((item, index) => (
                    <div
                        key={item.attachmentId}
                        className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-muted/30"
                    >
                        {item.isVideo ? (
                            <CaptionedVideo
                                src={item.url}
                                captionsSrc={
                                    captionStatuses[item.mediaId] === 'READY'
                                        ? `/api/media/${item.mediaId}/subtitles`
                                        : undefined
                                }
                                captionsLabel={tStory('captionsLabel')}
                                className="h-full w-full object-cover"
                                preload="metadata"
                            />
                        ) : (
                            <Image
                                src={item.url}
                                alt={t('itemAlt')}
                                fill
                                sizes="(max-width: 768px) 50vw, 25vw"
                                className="object-cover"
                                // Owner-only media. Next's optimizer refetches server side with no
                                // cookies, so an authorized file would 404 and the tile break.
                                unoptimized
                            />
                        )}
                        <button
                            type="button"
                            onClick={() => handleRemove(item)}
                            className="absolute end-1.5 top-1.5 rounded-full bg-black/60 p-2 text-white"
                            aria-label={t('removeItem')}
                        >
                            <Trash2 className="h-4 w-4" />
                        </button>

                        {!item.inPublicGallery && <button type="button" onClick={() => void addToGallery(item)}
                            className="absolute start-1.5 top-8 max-w-[85%] rounded bg-black/75 px-2 py-1 text-xs text-white">
                            {t('addToGallery')}
                        </button>}

                        {/* Order controls stay visible rather than revealing on
                            hover: this is the primary way to arrange the film,
                            and touch devices have no hover. */}
                        {items.length > 1 && (
                            <>
                                <span
                                    className="absolute start-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white"
                                    aria-label={t('position', {
                                        index: index + 1,
                                        count: items.length,
                                    })}
                                >
                                    {index + 1}
                                </span>
                                <div className="absolute inset-x-1.5 bottom-1.5 flex justify-between">
                                    <button
                                        type="button"
                                        onClick={() => handleMove(index, -1)}
                                        disabled={index === 0}
                                        className="rounded-full bg-black/60 p-2 text-white disabled:opacity-30"
                                        aria-label={t('moveEarlier')}
                                    >
                                        <ChevronLeft className="h-4 w-4" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleMove(index, 1)}
                                        disabled={index === items.length - 1}
                                        className="rounded-full bg-black/60 p-2 text-white disabled:opacity-30"
                                        aria-label={t('moveLater')}
                                    >
                                        <ChevronRight className="h-4 w-4" />
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                ))}

                <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="flex aspect-square items-center justify-center rounded-lg border-2 border-dashed border-muted-foreground/30 bg-muted/30 transition-all hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    {isUploading ? (
                        <div className="flex flex-col items-center gap-1">
                            <Loader2 className="h-8 w-8 animate-spin text-primary" />
                            <span className="text-xs font-medium text-primary">{progress}%</span>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center gap-1.5">
                            <ImagePlus className="h-8 w-8 text-muted-foreground" />
                            <span className="text-xs text-muted-foreground">{t('addFile')}</span>
                        </div>
                    )}
                </button>
            </div>

            <button type="button" className="mt-3 underline" onClick={toggleGallery} aria-expanded={gallery !== null}>
                {galleryLabel('galleryTab')}
            </button>
            {gallery && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                    {gallery.length === 0 && <p className="col-span-full">{galleryLabel('galleryEmpty')}</p>}
                    {gallery.slice(start, start + 6).map((file, index) => (
                        <button key={file.mediaId} type="button"
                            disabled={isUploading || items.some(item => item.mediaId === file.mediaId)}
                            className="relative aspect-square overflow-hidden rounded border disabled:opacity-50"
                            aria-label={galleryLabel('galleryTab') + ' ' + (start + index + 1)}
                            onClick={() => void addFromGallery(file)}>
                            {file.mimeType.startsWith('video/')
                                ? <video src={file.url} muted playsInline preload="none" />
                                : <Image src={file.url} alt="" fill sizes="160px" unoptimized className="object-cover" />}
                        </button>
                    ))}
                    {gallery.length > 6 && <div className="col-span-full flex justify-between">
                        <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>{tui('previous')}</button>
                        <button type="button" disabled={start + 6 >= gallery.length} onClick={() => setPage(page + 1)}>{tui('next')}</button>
                    </div>}
                </div>
            )}

            <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                onChange={handleFileSelect}
                className="hidden"
            />

            <p className="mt-2 text-xs text-muted-foreground">
                {t('sizeHint', { imageMax: MAX_IMAGE_MB, videoMax: MAX_VIDEO_MB })}
            </p>
            {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
    )
}
