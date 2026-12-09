import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { UpdateArtisanSchema, DeleteArtisanSchema } from '@/lib/validations/artisan'
import { handleValidationError, errorResponse } from '@/lib/validations/types'
import { ZodError } from 'zod'
import { requireAuth, requireActiveArtisan } from '@/lib/auth-guard'
import { generateUniqueSlug, rollSlugHistory } from '@/lib/slug'
import { recordAdminAction } from '@/lib/admin-audit'
import {
    deleteArtisanTranslations,
    scheduleArtisanContent,
    scheduleTranslation,
} from '@/lib/translation/service'
import { deleteCaptionTranslationsOf, scheduleStoryCaptions } from '@/lib/translation/captions'
import { captionPublishedStory } from '@/lib/transcription'

export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { session, unauthorized } = await requireActiveArtisan()
    if (unauthorized) return unauthorized

    try {
        const { id } = await params
        const body = await request.json()
        const validatedData = UpdateArtisanSchema.parse(body)

        const artisan = await prisma.artisan.findUnique({ where: { id } })
        if (!artisan) {
            return errorResponse('Artisan profile not found', 404)
        }
        const isOwner = artisan.userId === session!.user.id
        if (!isOwner && session!.user.role !== 'ADMIN') {
            return errorResponse('Unauthorized', 403)
        }

        const updateData: Record<string, unknown> = { ...validatedData }

        if (validatedData.firstName || validatedData.lastName) {
            const newFirst = validatedData.firstName ?? artisan.firstName
            const newLast = validatedData.lastName ?? artisan.lastName
            const slug = await generateUniqueSlug('artisan', `${newFirst}-${newLast}`, id)
            if (slug !== artisan.slug) {
                updateData.slug = slug
                // Keep the old slug alive so existing links/QR codes redirect.
                updateData.previousSlugs = rollSlugHistory(artisan.slug, slug, artisan.previousSlugs)
            }
        }

        const updated = await prisma.artisan.update({
            where: { id },
            data: updateData,
        })

        // Opting out stops sending text and removes what was translated;
        // otherwise refresh translations of whatever just changed.
        if (validatedData.autoTranslate === false) {
            await deleteArtisanTranslations(id)
            await deleteCaptionTranslationsOf(artisan.userId)
        } else if (validatedData.autoTranslate === true) {
            await scheduleArtisanContent(id)
            await scheduleStoryCaptions(id)
            await captionPublishedStory(id)
        }
        else scheduleTranslation('Artisan', id)

        // A site admin changing somebody else's profile leaves a record.
        if (!isOwner) {
            await recordAdminAction({
                actor: { id: session!.user.id, email: session!.user.email ?? '' },
                action: 'artisan.update',
                entityType: 'Artisan',
                entityId: id,
                detail: { name: `${updated.firstName} ${updated.lastName}`.trim() },
            })
        }

        return NextResponse.json(updated)
    } catch (error) {
        if (error instanceof ZodError) {
            return handleValidationError(error)
        }
        console.error('Error updating artisan profile:', error)
        return errorResponse('Failed to update artisan profile', 500)
    }
}

/**
 * Remove an artisan profile, or restore one that was removed.
 *
 * This is a soft delete: it stamps `deletedAt` rather than dropping the row.
 * The column already gates every public artisan query, and `Artisan -> Craft`
 * cascades on a hard delete, so destroying the row would take the artisan's
 * crafts with it and invalidate the Verifiable Credentials and content
 * credentials issued against them. Those signed records are the point of the
 * platform, and a moderation decision must not be able to void them.
 *
 * Removal hides the artisan's crafts and their group memberships along with
 * the profile, via PUBLIC_CRAFT_WHERE and ACTIVE_MEMBERSHIP_WHERE, so nothing
 * public is left pointing at a profile that no longer resolves.
 *
 * An admin can restore any removed profile; there is no database access in
 * this deployment to undo a mistake by hand. An artisan can restore their own
 * profile only if they hid it themselves: a profile an admin removed is a
 * moderation decision the artisan cannot reverse.
 */
export async function DELETE(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) {
    const { session, unauthorized } = await requireAuth()
    if (unauthorized) return unauthorized

    try {
        const { id } = await params
        const { restore } = DeleteArtisanSchema.parse(
            await request.json().catch(() => ({})),
        )

        const artisan = await prisma.artisan.findUnique({
            where: { id },
            select: {
                id: true,
                userId: true,
                deletedAt: true,
                removedByAdmin: true,
                firstName: true,
                lastName: true,
            },
        })
        if (!artisan) return errorResponse('Artisan profile not found', 404)

        const isAdmin = session!.user.role === 'ADMIN'
        const isOwner = artisan.userId === session!.user.id

        if (restore && !isAdmin && !(isOwner && !artisan.removedByAdmin)) {
            return errorResponse('Forbidden', 403)
        }
        if (!restore && !isOwner && !isAdmin) return errorResponse('Forbidden', 403)

        // Idempotent: asking for the state a profile is already in is not an
        // error, so a repeated request or a double submit is harmless.
        if (Boolean(artisan.deletedAt) === !restore) {
            return NextResponse.json({ id: artisan.id, deletedAt: artisan.deletedAt })
        }

        const updated = await prisma.artisan.update({
            where: { id },
            data: {
                deletedAt: restore ? null : new Date(),
                // Admins hiding their own maker profile are acting as makers.
                removedByAdmin: !restore && isAdmin && !isOwner,
            },
            select: { id: true, deletedAt: true },
        })

        // Only an admin acting on somebody else is worth a record; an artisan
        // removing their own profile is their business, not moderation.
        if (isAdmin && !isOwner) {
            await recordAdminAction({
                actor: { id: session!.user.id, email: session!.user.email ?? '' },
                action: restore ? 'artisan.restore' : 'artisan.remove',
                entityType: 'Artisan',
                entityId: artisan.id,
                detail: { name: `${artisan.firstName} ${artisan.lastName}`.trim() },
            })
        }

        return NextResponse.json(updated)
    } catch (error) {
        if (error instanceof ZodError) return handleValidationError(error)
        console.error('Error removing artisan profile:', error)
        return errorResponse('Failed to remove artisan profile', 500)
    }
}
