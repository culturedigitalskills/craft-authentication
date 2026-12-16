import { lockAccounts } from '@/lib/account-erasure'
import { auditStoryMedia } from '@/lib/admin-audit'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { errorResponse } from '@/lib/validations/types'
import { requireActiveArtisan } from '@/lib/auth-guard'
import { z } from 'zod'
import { ZodError } from 'zod'
import { handleValidationError } from '@/lib/validations/types'
import { resolveEntityOwner } from '@/lib/media-ownership'
import { CRAFT_ENTITY_TYPE } from '@/lib/craft'
import { deleteMediaFiles } from '@/lib/media-delete'

const UpdateAttachmentSchema = z.object({
    isPublic: z.boolean(),
})

/**
 * Toggle an attachment's public/private visibility (gallery media).
 * Only the owner of the underlying Artisan (or a site admin) may change it.
 */
export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    const { session, unauthorized } = await requireActiveArtisan()
    if (unauthorized) return unauthorized

    try {
        const { id } = await params
        const { isPublic } = UpdateAttachmentSchema.parse(await request.json())

        const attachment = await prisma.mediaAttachment.findUnique({
            where: { id },
            select: { id: true, entityType: true, entityId: true },
        })
        if (!attachment) return errorResponse('Attachment not found', 404)

        // Verify ownership via attachment → Artisan → user (or site admin)
        if (session!.user.role !== 'ADMIN') {
            if (attachment.entityType !== 'Artisan') return errorResponse('Forbidden', 403)
            const artisan = await prisma.artisan.findUnique({
                where: { id: attachment.entityId },
                select: { userId: true },
            })
            if (!artisan || artisan.userId !== session!.user.id) {
                return errorResponse('Forbidden', 403)
            }
        }

        const updated = await prisma.mediaAttachment.update({
            where: { id },
            data: { isPublic },
            select: { id: true, isPublic: true },
        })

        return NextResponse.json(updated)
    } catch (error) {
        if (error instanceof ZodError) return handleValidationError(error)
        console.error('Error updating media attachment:', error)
        return errorResponse('Failed to update media attachment', 500)
    }
}

/**
 * Detach media from one entity — the gallery, a craft, a story's workshop
 * media — and delete the underlying file only if nothing else still points at
 * it. This is what "remove this item" means from a listing: the same file can
 * be attached in several places (a photo picked from the gallery and also shown
 * on a craft), and deleting the file outright would silently strip it from all
 * of them. DELETE /api/media/[id] remains the way to destroy a file deliberately.
 */
export async function DELETE(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    const { session, unauthorized } = await requireActiveArtisan()
    if (unauthorized) return unauthorized

    try {
        const { id } = await params

        const attachment = await prisma.mediaAttachment.findUnique({
            where: { id },
            select: { id: true, mediaId: true, entityType: true, entityId: true },
        })
        if (!attachment) return errorResponse('Attachment not found', 404)

        // Craft media is reconciled as a whole sequence by setCraftMedia, which
        // promotes a new primary image, closes the gap in displayOrder and
        // re-issues the craft's credential. Detaching one row here would skip
        // all three and leave a signed credential describing an image that is
        // no longer there, so craft images go through the craft update instead.
        if (attachment.entityType === CRAFT_ENTITY_TYPE) {
            return errorResponse(
                'Craft images are changed by updating the craft, not detached individually',
                400,
            )
        }

        if (session!.user.role !== 'ADMIN') {
            const ownerUserId = await resolveEntityOwner(
                attachment.entityType,
                attachment.entityId,
            )
            if (!ownerUserId || ownerUserId !== session!.user.id) {
                return errorResponse('Forbidden', 403)
            }
        }

        await prisma.$transaction(async tx => {
            if (session!.user.role === 'ADMIN') await lockAccounts(tx)
            await tx.mediaAttachment.delete({ where: { id } })
            if (attachment.entityType === 'CraftStory') await auditStoryMedia(session!.user, attachment.entityId, 'detach', tx)
        })

        // Reference-aware, and must run after the delete above has committed so
        // this attachment no longer counts as a reference. A file still used
        // elsewhere is kept; an orphaned one is removed along with any audio its
        // captions extracted. Not awaited, matching the craft media path: the
        // cleanup is several Garage round trips and nothing in the response
        // depends on it, so the tile should not wait for storage.
        void deleteMediaFiles([attachment.mediaId])

        return NextResponse.json({ message: 'Attachment removed successfully' })
    } catch (error) {
        console.error('Error removing media attachment:', error)
        return errorResponse('Failed to remove media attachment', 500)
    }
}
