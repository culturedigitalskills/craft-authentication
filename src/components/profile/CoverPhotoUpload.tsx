'use client'
import { useTranslations as useInterfaceTranslations } from 'next-intl'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { ImagePlus, Loader2, Trash2 } from 'lucide-react'
import { MAX_IMAGE_MB, prepareFileForUpload } from '@/lib/media-limits'
import { uploadWithProgress } from '@/lib/upload'

interface CoverPhotoUploadProps {
    artisanId: string | null
    currentCoverUrl: string | null
    onCoverUploaded: (mediaFileId: string) => void
    /** The attachment now shown. When given, the image can be removed. */
    currentAttachmentId?: string | null
    onCoverRemoved?: () => void
}

export function CoverPhotoUpload({
    artisanId,
    currentCoverUrl,
    onCoverUploaded,
    currentAttachmentId = null,
    onCoverRemoved,
}: CoverPhotoUploadProps) {
    const tui = useInterfaceTranslations('interface')

    const t = useTranslations('profile')
    const fileInputRef = useRef<HTMLInputElement>(null)
    const [isUploading, setIsUploading] = useState(false)
    const [progress, setProgress] = useState(0)
    const [previewUrl, setPreviewUrl] = useState<string | null>(currentCoverUrl)
    const [error, setError] = useState<string | null>(null)
    const [attachmentId, setAttachmentId] = useState<string | null>(currentAttachmentId)
    const [isRemoving, setIsRemoving] = useState(false)

    // Detach rather than delete the file: the same image may also be in the
    // gallery or on a craft, and the server removes the file only once nothing
    // else uses it.
    async function handleRemove() {
        if (!attachmentId) return
        setError(null)
        setIsRemoving(true)
        try {
            const res = await fetch(`/api/media/attachments/${attachmentId}`, { method: 'DELETE' })
            if (!res.ok) throw new Error('Remove failed')
            setAttachmentId(null)
            setPreviewUrl(null)
            onCoverRemoved?.()
        } catch {
            setError(t('coverRemoveFailed'))
        } finally {
            setIsRemoving(false)
        }
    }

    async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
        const selected = e.target.files?.[0]
        if (!selected) return

        const prepared = await prepareFileForUpload(selected)
        if (!prepared.ok) {
            setError(t('fileTooLarge', { max: prepared.maxMb }))
            e.target.value = ''
            return
        }
        const file = prepared.file

        setError(null)
        setIsUploading(true)
        setProgress(0)

        const localPreview = URL.createObjectURL(file)
        setPreviewUrl(localPreview)

        try {
            const outcome = await uploadWithProgress(file, setProgress, artisanId ? { managedArtisanId: artisanId } : undefined)
            if (!outcome.ok) {
                // Keep the server's actionable credential refusal. Other errors stay localized.
                setError(outcome.status === 403 && outcome.error ? outcome.error : t('coverUploadFailed'))
                setPreviewUrl(currentCoverUrl)
                return
            }
            const mediaFile = outcome.media

            if (artisanId) {
                const attachRes = await fetch('/api/media/attachments', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        mediaId: mediaFile.id,
                        entityType: 'Artisan',
                        entityId: artisanId,
                        attachmentType: 'COVER',
                        isPrimary: true,
                    }),
                })

                if (!attachRes.ok) {
                    const attachError = await attachRes.json().catch(() => ({}))
                    throw new Error(attachError.error || tui('attachmentFailed'))
                }
                const attachment = await attachRes.json().catch(() => null)
                setAttachmentId(attachment?.id ?? null)
            }

            onCoverUploaded(mediaFile.id)
            setPreviewUrl(`/api/media/${mediaFile.id}`)
        } catch (err: any) {
            setError(t('coverUploadFailed'))
            setPreviewUrl(currentCoverUrl)
        } finally {
            setIsUploading(false)
            URL.revokeObjectURL(localPreview)
        }
    }

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading || isRemoving}
                className="group relative h-40 w-full overflow-hidden rounded-lg border-2 border-dashed border-muted-foreground/30 bg-muted/30 transition-all hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
                {previewUrl ? (
                    <Image
                        src={previewUrl}
                        alt={tui('coverPhoto')}
                        fill
                        sizes="100vw"
                        className="object-cover"
                        unoptimized
                    />
                ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2">
                        <ImagePlus className="h-8 w-8 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">{t('uploadCover')}</p>
                    </div>
                )}
                {isUploading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/60">
                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                        <span className="text-xs font-medium text-primary">{progress}%</span>
                    </div>
                )}
                {previewUrl && !isUploading && (
                    // The label stays visible instead of waiting for a hover,
                    // because a touch device never hovers and the cover then
                    // reads as a plain picture with nothing to press. The scrim
                    // deepens on hover as the pointer affordance, in CSS rather
                    // than mouse handlers, which a phone could not fire either.
                    <div className="absolute inset-0 flex items-end justify-end p-3 transition-colors group-hover:bg-[oklch(0.08_0.01_250_/_0.3)]">
                        <span className="rounded-md bg-background/85 px-3 py-1.5 text-xs font-medium shadow-sm">
                            {t('changeCover')}
                        </span>
                    </div>
                )}
            </button>
            <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleFileSelect}
                className="hidden"
            />
            <p className="mt-2 text-xs text-muted-foreground">
                {t('imageLimitHint', { max: MAX_IMAGE_MB })}
            </p>
            {attachmentId && previewUrl && !isUploading && (
                <div className="mt-2">
                    <button
                        type="button"
                        onClick={() => void handleRemove()}
                        disabled={isRemoving}
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-50"
                    >
                        {isRemoving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            <Trash2 className="h-4 w-4" />
                        )}
                        {t('removeCover')}
                    </button>
                </div>
            )}
            {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
    )
}
