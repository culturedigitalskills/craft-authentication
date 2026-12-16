import type { Prisma } from '@prisma/client'
import { lockAccounts } from '@/lib/account-erasure'
import { prisma } from '@/lib/prisma'

/**
 * Record a site admin acting on somebody else's account or work.
 *
 * On a platform whose product is provenance, "who removed this?" is a question
 * that will eventually be asked, and the change itself leaves no trace of who
 * made it. Writing is best effort: an audit entry must never be the reason a
 * moderation action fails, so a failure here is logged and swallowed.
 */
// Craft actions are recorded against the maker's Artisan row (with the craft
// in `detail`), so account erasure scrubs them along with the rest of the
// maker's moderation history, and a deleted craft still has a subject.
export type AdminAction =
    | 'story.addToGallery'
    | 'story.media'
    | 'media.upload'
    | 'story.save'
    | 'story.delete'
    | 'story.publish'
    | 'story.render'
    | 'story.uploadFilm'
    | 'story.featureFilm'
    | 'story.hideFilm'
    | 'story.caption'
    | 'story.suggestSummary'
    | 'artisan.remove'
    | 'artisan.restore'
    | 'artisan.update'
    | 'craft.update'
    | 'craft.delete'
    | 'user.promote'
    | 'user.demote'

export async function recordAdminAction(params: {
    actor: { id: string; email?: string }
    action: AdminAction
    entityType: 'Artisan' | 'User'
    entityId: string
    detail?: Record<string, unknown>
}, transaction?: Prisma.TransactionClient) {
    async function write(tx: Prisma.TransactionClient) {
        if (!transaction) await lockAccounts(tx)
        const actor = await tx.user.findUnique({ where: { id: params.actor.id }, select: { email: true } })
        const subject = params.entityType === 'User'
            ? await tx.user.count({ where: { id: params.entityId } })
            : await tx.artisan.count({ where: { id: params.entityId } })
        if (!actor || !subject) return
        return tx.adminAuditLog.create({
            data: {
                actorUserId: params.actor.id,
                // Copied rather than joined, so the entry still names someone
                // after that account is gone.
                actorEmail: actor.email,
                action: params.action,
                entityType: params.entityType,
                entityId: params.entityId,
                detail: (params.detail ?? {}) as object,
            },
        })
    }
    if (transaction) return write(transaction)
    try {
        return await prisma.$transaction(write)
    } catch (error) {
        console.error('Failed to record admin action', params.action, error)
    }
}

/** Track workshop changes made on another maker's behalf, including existing gallery controls. */
export async function auditStoryMedia(actor: {id: string; email: string; role?: string | null}, storyId: string, operation: string, tx: Prisma.TransactionClient) {
    if (actor.role !== 'ADMIN') return
    const story = await tx.craftStory.findUnique({
        where: { id: storyId },
        select: { artisan: { select: { id: true, userId: true, firstName: true, lastName: true } } },
    })
    if (!story || story.artisan.userId === actor.id) return
    await recordAdminAction({
        actor, action: 'story.media', entityType: 'Artisan', entityId: story.artisan.id,
        detail: { name: [story.artisan.firstName, story.artisan.lastName].join(' ').trim(), operation },
    }, tx)
}
