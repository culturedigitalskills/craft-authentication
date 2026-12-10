import { approximateCoordinate, sharedCraftLocation } from '@/lib/craft-location'
import { NextRequest, NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { prisma } from '@/lib/prisma'
import { canReadCraft, requireActiveArtisan } from '@/lib/auth-guard'
import { UpdateCraftSchema } from '@/lib/validations/craft'
import { handleValidationError, errorResponse } from '@/lib/validations/types'
import { deleteMediaFiles } from '@/lib/media-delete'
import { scheduleTranslation } from '@/lib/translation/service'
import { recordAdminAction } from '@/lib/admin-audit'
import {
    issueCraftVC,
    deleteCraftVC,
    setCraftMedia,
    getCraftMediaIds,
    getCraftMediaItems,
    findUnownedMedia,
    CRAFT_ENTITY_TYPE,
} from '@/lib/craft'

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const { id } = await params
        const craft = await prisma.craft.findFirst({
            where: { id, deletedAt: null },
            include: {
                artisan: {
                    select: {
                        userId: true,
                        firstName: true,
                        lastName: true,
                        slug: true,
                        deletedAt: true,
                    },
                },
            },
        })
        if (!craft || !(await canReadCraft(craft))) return errorResponse('Craft not found', 404)

        const mediaIds = await getCraftMediaIds(id)
        return NextResponse.json({ ...craft, ...sharedCraftLocation(craft), mediaIds })
    } catch (error) {
        console.error('Error fetching craft:', error)
        return errorResponse('Failed to fetch craft', 500)
    }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { session, unauthorized } = await requireActiveArtisan()
    if (unauthorized) return unauthorized

    try {
        const { id } = await params
        const input = UpdateCraftSchema.parse(await request.json())

        const craft = await prisma.craft.findUnique({
            where: { id },
            include: { artisan: { select: { userId: true, slug: true } } },
        })
        if (!craft || craft.deletedAt) return errorResponse('Craft not found', 404)
        const isOwner = craft.artisan.userId === session!.user.id
        if (!isOwner && session!.user.role !== 'ADMIN') {
            return errorResponse('Forbidden', 403)
        }

        if (input.mediaIds) {
            // The editor always sends the craft's full photo list. Only files
            // being added now need checking: ones already on the craft were
            // accepted when they were attached, and some predate uploader
            // tracking, so re-checking them locked makers out of their own
            // crafts. A new file may come from the maker, from whoever is
            // editing (a site admin acting for them), or from the maker's
            // gallery.
            const current = new Set(await getCraftMediaIds(id))
            const added = input.mediaIds.filter(mediaId => !current.has(mediaId))
            const unowned = await findUnownedMedia(
                added,
                [session!.user.id, craft.artisan.userId],
                craft.artisanId,
            )
            if (unowned.length > 0) {
                return errorResponse('You do not own one or more of the referenced media files', 403)
            }
        }

        // Edit and media reconcile commit together, so a failure can't leave
        // the craft's text updated but its photos stale (or vice versa).
        const { updated, removed } = await prisma.$transaction(async (tx) => {
            let record = await tx.craft.update({
                where: { id },
                data: {
                    title: input.title,
                    description: input.description,
                    materials: input.materials,
                    technique: input.technique,
                    timeToMake: input.timeToMake,
                    width: input.width,
                    height: input.height,
                    depth: input.depth,
                    dimensionUnit: input.dimensionUnit,
                    weight: input.weight,
                    weightUnit: input.weightUnit,
                    inspiration: input.inspiration,
                    careInstructions: input.careInstructions,
                    isPublic: input.isPublic,
                    isSharedLocation: input.isSharedLocation,
                    latitude: input.latitude == null ? input.latitude : approximateCoordinate(input.latitude),
                    longitude: input.longitude == null ? input.longitude : approximateCoordinate(input.longitude),
                    place: input.place,
                    videos: input.videos,
                },
            })

            // The first update holds the row lock while we apply its sharing choice.
            if (!record.isSharedLocation && (record.latitude != null || record.longitude != null || record.place != null)) {
                record = await tx.craft.update({
                    where: { id },
                    data: { latitude: null, longitude: null, place: null },
                })
            }
            // Only reconcile media when the client sent a list.
            const dropped = input.mediaIds
                ? await setCraftMedia(id, input.mediaIds, tx)
                : []
            return { updated: record, removed: dropped }
        })

        // GC dropped files only once the attachment removal has committed.
        if (removed.length > 0) void deleteMediaFiles(removed)

        // Re-issue the credential so its subject stays accurate after edits.
        try {
            const orderedMedia = await getCraftMediaItems(id)
            const firstImageId = orderedMedia.find(m => m.mimeType?.startsWith('image/'))?.mediaId ?? null
            await issueCraftVC({
                id: updated.id,
                title: updated.title,
                description: updated.description,
                artisanSlug: craft.artisan.slug,
                createdAt: updated.createdAt,
                firstMediaId: firstImageId,
            })
        } catch (vcError) {
            console.error('VC re-issuance failed for craft', id, vcError)
        }

        // Refreshes translations, or removes them if the product was made private.
        scheduleTranslation('Craft', id)

        // An admin changing somebody else's craft leaves a record of who did it.
        if (!isOwner) {
            await recordAdminAction({
                actor: { id: session!.user.id, email: session!.user.email ?? '' },
                action: 'craft.update',
                entityType: 'Artisan',
                entityId: craft.artisanId,
                detail: { name: updated.title, craftId: id },
            })
        }

        return NextResponse.json({ ...updated, ...sharedCraftLocation(updated) })
    } catch (error) {
        if (error instanceof ZodError) return handleValidationError(error)
        console.error('Error updating craft:', error)
        return errorResponse('Failed to update craft', 500)
    }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { session, unauthorized } = await requireActiveArtisan()
    if (unauthorized) return unauthorized

    try {
        const { id } = await params
        const craft = await prisma.craft.findUnique({
            where: { id },
            include: { artisan: { select: { userId: true } } },
        })
        if (!craft) return errorResponse('Craft not found', 404)
        const isOwner = craft.artisan.userId === session!.user.id
        if (!isOwner && session!.user.role !== 'ADMIN') {
            return errorResponse('Forbidden', 403)
        }

        // Collect media before removing attachments so we can GC the files.
        const mediaIds = await getCraftMediaIds(id)
        await prisma.mediaAttachment.deleteMany({
            where: { entityType: CRAFT_ENTITY_TYPE, entityId: id },
        })
        await prisma.craft.delete({ where: { id } })
        await prisma.contentTranslation.deleteMany({ where: { entityType: 'Craft', entityId: id } })

        await deleteCraftVC(id)
        if (mediaIds.length > 0) await deleteMediaFiles(mediaIds)

        // Deletion is permanent, so an admin deleting somebody else's craft
        // records what it was.
        if (!isOwner) {
            await recordAdminAction({
                actor: { id: session!.user.id, email: session!.user.email ?? '' },
                action: 'craft.delete',
                entityType: 'Artisan',
                entityId: craft.artisanId,
                detail: { name: craft.title, craftId: id },
            })
        }

        return NextResponse.json({ message: 'Craft deleted successfully' })
    } catch (error) {
        console.error('Error deleting craft:', error)
        return errorResponse('Failed to delete craft', 500)
    }
}
