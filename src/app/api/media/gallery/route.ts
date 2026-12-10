import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/auth-guard'
import { errorResponse, handleValidationError } from '@/lib/validations/types'

/**
 * A new product uses the caller's gallery. An existing product uses its maker's gallery.
 */
export async function GET(request: NextRequest) {
    const { session, unauthorized } = await requireAuth()
    if (unauthorized) return unauthorized

    const craftId = z.string().min(1).max(128).nullable()
        .safeParse(request.nextUrl.searchParams.get('craftId'))
    if (!craftId.success) return handleValidationError(craftId.error)

    let artisanId: string
    const requestedArtisan = request.nextUrl.searchParams.get('artisanId')
    if (requestedArtisan !== null) {
        if (session!.user.role !== 'ADMIN') return errorResponse('Forbidden', 403)
        if (!z.uuid().safeParse(requestedArtisan).success || craftId.data !== null) {
            return errorResponse('Invalid gallery target', 400)
        }
        artisanId = requestedArtisan
    } else if (craftId.data !== null) {
        const craft = await prisma.craft.findFirst({
            where: { id: craftId.data, deletedAt: null },
            select: { artisanId: true, artisan: { select: { userId: true } } },
        })
        if (!craft || (craft.artisan.userId !== session!.user.id && session!.user.role !== 'ADMIN')) {
            return errorResponse('Craft not found', 404)
        }
        artisanId = craft.artisanId
    } else {
        const artisan = await prisma.artisan.findUnique({
            where: { userId: session!.user.id },
            select: { id: true },
        })
        if (!artisan) return NextResponse.json([])
        artisanId = artisan.id
    }

    const attachments = await prisma.mediaAttachment.findMany({
        where: { entityType: 'Artisan', entityId: artisanId, attachmentType: 'GALLERY' },
        include: { media: { select: { mimeType: true } } },
        orderBy: { displayOrder: 'asc' },
    })

    const seen = new Set<string>()
    const items = attachments
        .filter(a => a.media.mimeType?.startsWith('image/') || a.media.mimeType?.startsWith('video/'))
        .filter(a => (seen.has(a.mediaId) ? false : (seen.add(a.mediaId), true)))
        .map(a => ({ isPublic: a.isPublic, mediaId: a.mediaId, url: `/api/media/${a.mediaId}`, mimeType: a.media.mimeType }))

    return NextResponse.json(items)
}
