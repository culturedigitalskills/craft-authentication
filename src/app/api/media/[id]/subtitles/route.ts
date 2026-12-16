import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { errorResponse } from '@/lib/validations/types'
import { segmentsToVtt } from '@/lib/vtt'
import { captionCues } from '@/lib/translation/captions'
import { locales } from '@/i8n/locales'
import { resolveMediaAccess, makerUsesPrivateMedia } from '@/lib/media-visibility'
import { auth } from '@/lib/auth'

/**
 * Serve a video's captions as WebVTT, for the player's <track>: the original
 * words by default (or ?lang=original), or ?lang=<site locale> for the
 * machine translation into that language once it exists.
 * Gated exactly like the video itself: captions are a transcript of it, so
 * serving them to someone who may not watch it would hand over the words of a
 * story that is still unpublished, or one whose artisan has been removed.
 * Returns 404 until the requested track exists.
 */
export async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await params
        const requested = new URL(request.url).searchParams.get('lang')
        const lang = requested && (locales as string[]).includes(requested) ? requested : null

        const media = await prisma.mediaFile.findUnique({
            where: { id },
            select: { uploaderId: true, managedForUserId: true },
        })
        if (!media) return errorResponse('Captions not available', 404)

        const access = await resolveMediaAccess(id, media.managedForUserId ?? media.uploaderId)
        if (!access.isPublic) {
            const session = await auth()
            const isOwner =
                Boolean(session?.user?.id) &&
                (session!.user.id === (media.managedForUserId ?? media.uploaderId) ||
                    session!.user.id === access.ownerUserId)
            if (!isOwner && session?.user?.role !== 'ADMIN' &&
                !(session?.user?.id && await makerUsesPrivateMedia(id, session.user.id))) {
                return errorResponse('Captions not available', 404)
            }
        }

        const segments = await captionCues(id, lang)
        if (!segments) return errorResponse('Captions not available', 404)
        const vtt = segmentsToVtt(segments)

        return new NextResponse(vtt, {
            headers: {
                'Content-Type': 'text/vtt; charset=utf-8',
                'Cache-Control': access.isPublic ? 'public, no-cache' : 'private, no-store',
            },
        })
    } catch (error) {
        console.error('Error building captions:', error)
        return errorResponse('Failed to build captions', 500)
    }
}
