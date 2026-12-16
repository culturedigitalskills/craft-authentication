import { prisma } from '@/lib/prisma'
import { ANSWER_MEDIA_FIELDS } from '@/lib/validations/craftStory'
import { CRAFT_ENTITY_TYPE } from '@/lib/craft'

/**
 * Whether a media file may be served to anybody, or only to its owner.
 *
 * Media used to be served to whoever held the id, with a year of public cache
 * behind it. That made "private" mean "unlisted": the photos on an unpublished
 * craft, the recordings in a story still being written, a gallery item marked
 * private, and everything belonging to an artisan who had been removed all
 * stayed fetchable. The pages said no and the assets they linked to said yes.
 *
 * A file is public when something public points at it. Nothing pointing at it
 * means private, which is the right answer for a file just uploaded and not yet
 * attached, and for the audio the caption pipeline extracts.
 */

export type MediaAccess = {
    isPublic: boolean
    // Null when ownership cannot be established (an orphan, or a Group file).
    ownerUserId: string | null
}

/** One attachment's verdict, separated from the queries so it can be tested. */
export function attachmentIsPublic(
    entityType: string,
    isPublic: boolean,
    entity:
        | { kind: 'artisan'; removed: boolean }
        | { kind: 'craft'; isPublic: boolean; removed: boolean; artisanRemoved: boolean }
        | { kind: 'story'; published: boolean; artisanRemoved: boolean }
        | { kind: 'group'; isActive: boolean }
        | { kind: 'missing' },
): boolean {
    if (entity.kind === 'missing') return false
    if (entityType === 'Artisan') {
        // Profile and cover photos ride the same attachment flag as the gallery.
        return isPublic && !(entity as { removed: boolean }).removed
    }
    if (entityType === CRAFT_ENTITY_TYPE && entity.kind === 'craft') {
        return entity.isPublic && !entity.removed && !entity.artisanRemoved
    }
    if (entityType === 'CraftStory' && entity.kind === 'story') {
        // A working attachment alone never grants visitor access; the edition does.
        return false
    }
    if (entityType === 'Group' && entity.kind === 'group') return entity.isActive
    return false
}

export async function resolveMediaAccess(
    mediaId: string,
    uploaderId: string | null,
): Promise<MediaAccess> {
    const attachments = await prisma.mediaAttachment.findMany({
        where: { mediaId },
        select: { entityType: true, entityId: true, isPublic: true },
    })

    let ownerUserId = uploaderId
    let isPublic = false

    for (const attachment of attachments) {
        // A workshop attachment is draft material, even on a published story.
        // The edition below grants access only to the files the maker shared.
        if (attachment.entityType === 'CraftStory') {
            if (!ownerUserId) ownerUserId = (await loadEntity('CraftStory', attachment.entityId)).ownerUserId
            continue
        }
        const entity = await loadEntity(attachment.entityType, attachment.entityId)
        if (!ownerUserId) ownerUserId = entity.ownerUserId
        if (attachmentIsPublic(attachment.entityType, attachment.isPublic, entity.state)) {
            isPublic = true
            // Public is public; the owner only matters for the private branch,
            // and most requests are a public image on a public page.
            return { isPublic, ownerUserId }
        }
    }

    const edition = await prisma.storyPublication.findFirst({
        where: {
            filmMediaId: mediaId,
            story: { status: 'PUBLISHED', artisan: { deletedAt: null } },
        },
        select: { story: { select: { artisan: { select: { userId: true } } } } },
    })
    if (edition) return { isPublic: true, ownerUserId: edition.story.artisan.userId }
    if (!ownerUserId) {
        // Legacy files without uploaderId still belong to their maker in a private preview.
        const owner = await prisma.craftStory.findFirst({
            where: { OR: [...ANSWER_MEDIA_FIELDS.map(k => ({ [k]: mediaId })), { film: { outputMediaId: mediaId } }] },
            select: { artisan: { select: { userId: true } } },
        })
        ownerUserId = owner?.artisan.userId ?? null
    }
    return { isPublic, ownerUserId }
}

// A staff member can upload a file while editing a maker's draft. Preserve
// the uploader's identity and also let the maker preview that attached file.
export async function makerUsesPrivateMedia(mediaId: string, userId: string): Promise<boolean> {
    const maker = await prisma.artisan.findUnique({
        where: { userId }, select: { id: true, craftStory: { select: { id: true } } },
    })
    if (!maker) return false
    const storyId = maker.craftStory?.id
    const attachment = await prisma.mediaAttachment.findFirst({
        where: { mediaId, OR: [
            { entityType: 'Artisan', entityId: maker.id },
            ...(storyId ? [{ entityType: 'CraftStory', entityId: storyId }] : []),
        ] },
        select: { id: true },
    })
    if (attachment) return true
    if (!storyId) return false
    return Boolean(await prisma.craftStory.findFirst({
        where: { id: storyId, OR: [
            ...ANSWER_MEDIA_FIELDS.map(key => ({ [key]: mediaId })),
            { film: { outputMediaId: mediaId } },
        ] },
        select: { id: true },
    }))
}

type LoadedEntity = {
    ownerUserId: string | null
    state: Parameters<typeof attachmentIsPublic>[2]
}

async function loadEntity(entityType: string, entityId: string): Promise<LoadedEntity> {
    if (entityType === 'Artisan') {
        const artisan = await prisma.artisan.findUnique({
            where: { id: entityId },
            select: { userId: true, deletedAt: true },
        })
        if (!artisan) return { ownerUserId: null, state: { kind: 'missing' } }
        return {
            ownerUserId: artisan.userId,
            state: { kind: 'artisan', removed: Boolean(artisan.deletedAt) },
        }
    }
    if (entityType === CRAFT_ENTITY_TYPE) {
        const craft = await prisma.craft.findUnique({
            where: { id: entityId },
            select: {
                isPublic: true,
                deletedAt: true,
                artisan: { select: { userId: true, deletedAt: true } },
            },
        })
        if (!craft) return { ownerUserId: null, state: { kind: 'missing' } }
        return {
            ownerUserId: craft.artisan.userId,
            state: {
                kind: 'craft',
                isPublic: craft.isPublic,
                removed: Boolean(craft.deletedAt),
                artisanRemoved: Boolean(craft.artisan.deletedAt),
            },
        }
    }
    if (entityType === 'CraftStory') {
        const story = await prisma.craftStory.findUnique({
            where: { id: entityId },
            select: {
                status: true,
                artisan: { select: { userId: true, deletedAt: true } },
            },
        })
        if (!story) return { ownerUserId: null, state: { kind: 'missing' } }
        return {
            ownerUserId: story.artisan.userId,
            state: {
                kind: 'story',
                published: story.status === 'PUBLISHED',
                artisanRemoved: Boolean(story.artisan.deletedAt),
            },
        }
    }
    if (entityType === 'Group') {
        const group = await prisma.group.findUnique({
            where: { id: entityId },
            select: { isActive: true },
        })
        if (!group) return { ownerUserId: null, state: { kind: 'missing' } }
        // Groups have no single owner; only a site admin acts on their media.
        return { ownerUserId: null, state: { kind: 'group', isActive: group.isActive } }
    }
    return { ownerUserId: null, state: { kind: 'missing' } }
}
