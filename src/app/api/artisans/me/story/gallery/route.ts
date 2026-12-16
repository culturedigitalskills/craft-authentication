import { NextResponse } from 'next/server'
import { z } from 'zod'
import { storyEndpoint } from '@/lib/story-editor'
import { prisma } from '@/lib/prisma'
import { errorResponse } from '@/lib/validations/types'

export const POST = storyEndpoint('story.addToGallery', async (request, session, ownerUserId) => {
    const input = z.object({ mediaId: z.uuid() }).safeParse(await request.json().catch(() => null))
    if (!input.success) return errorResponse('Invalid media ID', 400)
    const { mediaId } = input.data
    return prisma.$transaction(async (tx) => {
        const [artisan] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM "Artisan" WHERE "userId" = ${ownerUserId} FOR UPDATE
        `
        if (!artisan) return errorResponse('Artisan profile required', 409)
        const story = await tx.craftStory.findUnique({
            where: { artisanId: artisan.id },
            select: { id: true, consentedAt: true },
        })
        if (!story) return errorResponse('Story not found', 404)
        if (session.user.id !== ownerUserId && !story.consentedAt) return errorResponse('CONSENT_REQUIRED', 403)
        const source = await tx.mediaAttachment.findFirst({
            where: {
                mediaId,
                entityType: 'CraftStory',
                entityId: story.id,
                attachmentType: 'PROCESS',
            },
            select: { id: true },
        })
        if (!source) return errorResponse('Workshop item not found', 404)
        const gallery = {
            entityType: 'Artisan',
            entityId: artisan.id,
            attachmentType: 'GALLERY' as const,
        }
        const existing = await tx.mediaAttachment.findFirst({ where: { ...gallery, mediaId } })
        if (existing) {
            if (!existing.isPublic) await tx.mediaAttachment.update({ where: { id: existing.id }, data: { isPublic: true } })
            return NextResponse.json({ id: existing.id, isPublic: true })
        }
        const last = await tx.mediaAttachment.aggregate({
            where: gallery,
            _max: { displayOrder: true },
        })
        const item = await tx.mediaAttachment.create({
            data: {
                ...gallery,
                mediaId,
                isPublic: true,
                displayOrder: (last._max.displayOrder ?? -1) + 1,
            },
        })
        return NextResponse.json({ id: item.id }, { status: 201 })
    })
})
