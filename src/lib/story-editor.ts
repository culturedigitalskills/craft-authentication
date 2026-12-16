import { lockAccounts } from '@/lib/account-erasure'
import { z } from 'zod'
import { requireAuth, requireActiveArtisan } from '@/lib/auth-guard'
import { recordAdminAction, type AdminAction } from '@/lib/admin-audit'
import { errorResponse } from '@/lib/validations/types'
import { prisma } from '@/lib/prisma'

type Session = NonNullable<Awaited<ReturnType<typeof requireAuth>>['session']>
type StoryHandler = (request: Request, session: Session, ownerUserId: string) => Promise<Response>

// The actor keeps their own identity. Only admins may select another maker.
export function storyEndpoint(
    action: Extract<AdminAction, `story.${string}`> | null,
    handler: StoryHandler,
) {
    return async (request: Request) => {
        const { session, unauthorized } = action
            ? await requireActiveArtisan()
            : await requireAuth()
        if (unauthorized) return unauthorized
        const target = new URL(request.url).searchParams.get('artisanId')
        if (target === null) return handler(request, session!, session!.user.id)
        if (session!.user.role !== 'ADMIN') return errorResponse('Forbidden', 403)
        if (!z.uuid().safeParse(target).success) return errorResponse('Invalid artisan ID', 400)
        const artisan = await prisma.artisan.findUnique({
            where: { id: target },
            select: { userId: true, firstName: true, lastName: true },
        })
        if (!artisan) return errorResponse('Artisan profile not found', 404)
        if (!action || artisan.userId === session!.user.id) return handler(request, session!, artisan.userId)
        const actor = session!.user
        const name = [artisan.firstName, artisan.lastName].join(' ').trim()
        // Reserve an attribution record first. Even interrupted operations have an actor.
        const entry = await prisma.$transaction(async tx => {
            await lockAccounts(tx)
            return recordAdminAction({
                actor, action, entityType: 'Artisan', entityId: target, detail: { name, outcome: 'pending' },
            }, tx)
        })
        if (!entry) return errorResponse('Could not start delegated edit', 409)
        let outcome = 'failed'
        let recordedAction: AdminAction = action
        try {
            const result = await handler(request, session!, artisan.userId)
            if (result.ok) {
                outcome = 'succeeded'
                if (action === 'story.featureFilm' && !(await result.clone().json()).film.isPublic) recordedAction = 'story.hideFilm'
            }
            return result
        } finally {
            // Erasure can anonymize a record while a request is running.
            await prisma.adminAuditLog.updateMany({
                where: { id: entry.id, actorUserId: actor.id, entityId: target },
                data: { action: recordedAction, detail: { name, outcome } },
            }).catch(error => console.error('Could not finalize delegated story audit', error))
        }
    }
}
