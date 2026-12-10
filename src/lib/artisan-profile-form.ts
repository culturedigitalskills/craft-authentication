import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/**
 * What the profile editor needs, shared by the artisan's own editor and the
 * site-admin editor so the two cannot drift apart.
 */
export const PROFILE_FORM_SELECT = {
    id: true,
    deletedAt: true,
    firstName: true,
    lastName: true,
    slug: true,
    bio: true,
    yearsOfExperience: true,
    learningSource: true,
    country: true,
    region: true,
    socialInstagram: true,
    socialFacebook: true,
    socialTwitter: true,
    socialTiktok: true,
    socialYoutube: true,
    website: true,
    hashtags: true,
} as const satisfies Prisma.ArtisanSelect

/** The profile and cover photo currently shown, with the attachment ids needed to remove them. */
export async function findProfileImages(artisanId: string) {
    const [photo, cover] = await Promise.all(
        (['HERO', 'COVER'] as const).map((attachmentType) =>
            prisma.mediaAttachment.findFirst({
                where: { entityType: 'Artisan', entityId: artisanId, attachmentType, isPrimary: true },
                select: { id: true, mediaId: true },
            }),
        ),
    )
    return {
        photoUrl: photo ? `/api/media/${photo.mediaId}` : null,
        photoAttachmentId: photo?.id ?? null,
        coverUrl: cover ? `/api/media/${cover.mediaId}` : null,
        coverAttachmentId: cover?.id ?? null,
    }
}
