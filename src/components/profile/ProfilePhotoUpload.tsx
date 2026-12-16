'use client'
import { useTranslations as useInterfaceTranslations } from 'next-intl'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { Camera, Loader2, Trash2 } from 'lucide-react'
import { MAX_IMAGE_MB, prepareFileForUpload } from '@/lib/media-limits'
import { uploadWithProgress } from '@/lib/upload'

interface ProfilePhotoUploadProps {
    artisanId: string | null
    currentPhotoUrl: string | null
    onPhotoUploaded: (mediaFileId: string) => void
    /** The attachment now shown. When given, the image can be removed. */
    currentAttachmentId?: string | null
    onPhotoRemoved?: () => void
}

export function ProfilePhotoUpload({
    artisanId,
    currentPhotoUrl,
    onPhotoUploaded,
    currentAttachmentId = null,
    onPhotoRemoved,
}: ProfilePhotoUploadProps) {
    const tui = useInterfaceTranslations('interface')

    const t = useTranslations('profile')
    const fileInputRef = useRef<HTMLInputElement>(null)
    const [isUploading, setIsUploading] = useState(false)
    const [progress, setProgress] = useState(0)
    const [previewUrl, setPreviewUrl] = useState<string | null>(currentPhotoUrl)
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
            onPhotoRemoved?.()
        } catch {
            setError(t('photoRemoveFailed'))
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

        // Show preview immediately
        const localPreview = URL.createObjectURL(file)
        setPreviewUrl(localPreview)

        try {
            const outcome = await uploadWithProgress(file, setProgress, artisanId ? { managedArtisanId: artisanId } : undefined)
            if (!outcome.ok) {
                // Keep the server's actionable credential refusal. Other errors stay localized.
                setError(outcome.status === 403 && outcome.error ? outcome.error : t('photoUploadFailed'))
                setPreviewUrl(currentPhotoUrl)
                return
            }
            const mediaFile = outcome.media

            // If artisan already exists, create the attachment now
            if (artisanId) {
                const attachRes = await fetch('/api/media/attachments', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        mediaId: mediaFile.id,
                        entityType: 'Artisan',
                        entityId: artisanId,
                        attachmentType: 'HERO',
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

            onPhotoUploaded(mediaFile.id)
            setPreviewUrl(`/api/media/${mediaFile.id}`)
        } catch (err: any) {
            setError(t('photoUploadFailed'))
            setPreviewUrl(currentPhotoUrl)
        } finally {
            setIsUploading(false)
            URL.revokeObjectURL(localPreview)
        }
    }

    return (
        <div className="flex flex-col items-center gap-3">
            <button
                type="button"
                aria-label={tui('profilePhoto')}
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading || isRemoving}
                className="relative h-32 w-32 overflow-hidden rounded-full border-4 border-muted bg-muted/30 shadow-sm transition-all hover:border-primary/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
                {previewUrl ? (
                    <Image
                        src={previewUrl}
                        alt={tui('profilePhoto')}
                        fill
                        sizes="128px"
                        className="object-cover"
                        unoptimized
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center">
                        <Camera className="h-10 w-10 text-muted-foreground" />
                    </div>
                )}
                {isUploading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/60">
                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                        <span className="text-xs font-medium text-primary">{progress}%</span>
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
            <p className="text-sm text-muted-foreground">
                {isUploading
                    ? t('photoUploading')
                    : previewUrl
                      ? t('changePhoto')
                      : t('uploadPhoto')}
            </p>
            <p className="text-xs text-muted-foreground">
                {t('imageLimitHint', { max: MAX_IMAGE_MB })}
            </p>
            {attachmentId && previewUrl && !isUploading && (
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
                    {t('removePhoto')}
                </button>
            )}
            {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
    )
}
