import { getLocale } from 'next-intl/server'
import { requireAdminSession } from '@/lib/auth-guard'
import { notFound } from 'next/navigation'
import { StoryEditorScope } from './StoryEditorScope'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { redirect } from '@/i8n/navigation'
import { CraftStoryWizard, type CraftStoryDraft } from '@/components/onboarding/CraftStoryWizard'
import type { WorkshopMedia } from '@/components/onboarding/StoryWorkshopUpload'
import { ANSWER_MEDIA_FIELDS, readSceneSettings } from '@/lib/validations/craftStory'

export async function StoryEditor({ target }: { target?: string }) {
    const session = target ? await requireAdminSession() : await auth()
    if (!session?.user) return redirect({ href: '/login', locale: await getLocale() })

    const artisan = await prisma.artisan.findUnique({
        where: target ? { id: target } : { userId: session.user.id },
        select: { id: true, slug: true, firstName: true, lastName: true },
    })
    if (!artisan && target) notFound()
    if (!artisan) return redirect({ href: '/onboarding/artisan', locale: await getLocale() })

    const story = await prisma.craftStory.findUnique({
        where: { artisanId: artisan.id },
    })

    const workshopAttachments = story
        ? await prisma.mediaAttachment.findMany({
              where: {
                  entityType: 'CraftStory',
                  entityId: story.id,
                  attachmentType: 'PROCESS',
              },
              include: { media: { select: { mimeType: true } } },
              orderBy: { displayOrder: 'asc' },
          })
        : []

    const publicGallery = new Set(
        (
            await prisma.mediaAttachment.findMany({
                where: {
                    entityType: 'Artisan',
                    entityId: artisan.id,
                    attachmentType: 'GALLERY',
                    isPublic: true,
                    mediaId: { in: workshopAttachments.map((item) => item.mediaId) },
                },
                select: { mediaId: true },
            })
        ).map((item) => item.mediaId),
    )
    const workshopMedia: WorkshopMedia[] = workshopAttachments.map((a) => ({
        attachmentId: a.id,
        inPublicGallery: publicGallery.has(a.mediaId),
        mediaId: a.mediaId,
        url: `/api/media/${a.mediaId}`,
        isVideo: (a.media.mimeType ?? '').startsWith('video/'),
    }))

    const initial: CraftStoryDraft | null = story
        ? {
              id: story.id,
              status: story.status,
              sceneSettings: readSceneSettings(story.sceneSettings),
              lastStepReached: story.lastStepReached,
              updatedAt: story.updatedAt.toISOString(),
              answerSelfText: story.answerSelfText,
              answerSelfMediaId: story.answerSelfMediaId,
              answerCraftText: story.answerCraftText,
              answerCraftMediaId: story.answerCraftMediaId,
              answerMeaningText: story.answerMeaningText,
              answerMeaningMediaId: story.answerMeaningMediaId,
              answerBenefitsText: story.answerBenefitsText,
              answerBenefitsMediaId: story.answerBenefitsMediaId,
              answerFutureText: story.answerFutureText,
              answerFutureMediaId: story.answerFutureMediaId,
              answerChallengesText: story.answerChallengesText,
              answerChallengesMediaId: story.answerChallengesMediaId,
              summaryText: story.summaryText,
              consentedAt: story.consentedAt?.toISOString() ?? null,
          }
        : null

    // Mime types of saved answer media, so reloaded previews render video
    // players (with captions) instead of falling back to audio.
    const answerMediaIds = story
        ? ANSWER_MEDIA_FIELDS.map((k) => story[k]).filter((v): v is string => typeof v === 'string')
        : []
    let answerMediaMimeTypes: Record<string, string> = {}
    if (answerMediaIds.length > 0) {
        const files = await prisma.mediaFile.findMany({
            where: { id: { in: answerMediaIds } },
            select: { id: true, mimeType: true },
        })
        answerMediaMimeTypes = Object.fromEntries(files.map((f) => [f.id, f.mimeType]))
    }

    return (
        <StoryEditorScope target={target}>
            <CraftStoryWizard
                key={artisan.id + (initial?.updatedAt ?? ':new')}
                ownerId={target ? session.user.id + ':' + artisan.id : artisan.id}
                slug={artisan.slug}
                editorName={target ? [artisan.firstName, artisan.lastName].join(' ') : undefined}
                initialStory={initial}
                initialWorkshopMedia={workshopMedia}
                answerMediaMimeTypes={answerMediaMimeTypes}
            />
        </StoryEditorScope>
    )
}
