import { prisma } from '@/lib/prisma'

/**
 * What an artisan still has to do before their public page is complete, and
 * where each missing piece is added. The owner's page and the sign-in landing
 * both read this, so the two never disagree about what is left.
 */

export type ProgressStepKey =
    'story' | 'craft' | 'photo' | 'bio' | 'location' | 'experience' | 'cover'

export type StoryState = 'none' | 'draft' | 'published'

export interface ProgressInput {
    hasPhoto: boolean
    hasCover: boolean
    bio: string | null
    country: string | null
    yearsOfExperience: number | null
    learningSource: string | null
    story: { status: 'DRAFT' | 'PUBLISHED'; lastStepReached: number } | null
    craftCount: number
}

export interface ProgressStep {
    key: ProgressStepKey
    done: boolean
    href: string
}

export interface ArtisanProgress {
    steps: ProgressStep[]
    doneCount: number
    total: number
    complete: boolean
    /** The single most useful thing to do next, or null when complete. */
    next: ProgressStep | null
    story: { state: StoryState; step: number; totalSteps: number }
}

/** The story wizard's step count; lastStepReached is validated against it. */
export const STORY_TOTAL_STEPS = 8

/**
 * Where each step is added. Profile fields go to the editor with the section
 * anchored, so the artisan lands on the field rather than the top of a form.
 */
export const STEP_HREF: Record<ProgressStepKey, string> = {
    story: '/onboarding/story',
    craft: '/crafts/create',
    photo: '/profile/edit#photos',
    cover: '/profile/edit#photos',
    bio: '/profile/edit#about',
    location: '/profile/edit#location',
    experience: '/profile/edit#experience',
}

/** Ordered by what does most for the page: the story and a first craft lead. */
export function artisanProgress(input: ProgressInput): ArtisanProgress {
    let storyState: StoryState = 'none'
    if (input.story) storyState = input.story.status === 'PUBLISHED' ? 'published' : 'draft'

    const done: Record<ProgressStepKey, boolean> = {
        story: storyState === 'published',
        craft: input.craftCount > 0,
        photo: input.hasPhoto,
        bio: Boolean(input.bio?.trim()),
        location: Boolean(input.country),
        experience: input.yearsOfExperience !== null || Boolean(input.learningSource?.trim()),
        cover: input.hasCover,
    }

    const order: ProgressStepKey[] = [
        'story',
        'craft',
        'photo',
        'bio',
        'location',
        'experience',
        'cover',
    ]
    const steps = order.map((key) => ({ key, done: done[key], href: STEP_HREF[key] }))
    const doneCount = steps.filter((s) => s.done).length

    return {
        steps,
        doneCount,
        total: steps.length,
        complete: doneCount === steps.length,
        next: steps.find((s) => !s.done) ?? null,
        story: {
            state: storyState,
            step: Math.min(Math.max(input.story?.lastStepReached ?? 0, 0), STORY_TOTAL_STEPS),
            totalSteps: STORY_TOTAL_STEPS,
        },
    }
}

/**
 * Reads everything artisanProgress needs. Counts the owner's private crafts
 * too: a craft they have added but not yet made public is still added.
 */
export async function loadArtisanProgress(artisan: {
    id: string
    bio: string | null
    country: string | null
    yearsOfExperience: number | null
    learningSource: string | null
}): Promise<ArtisanProgress> {
    const [photo, cover, story, craftCount] = await Promise.all([
        prisma.mediaAttachment.findFirst({
            where: {
                entityType: 'Artisan',
                entityId: artisan.id,
                attachmentType: 'HERO',
                isPrimary: true,
            },
            select: { id: true },
        }),
        prisma.mediaAttachment.findFirst({
            where: {
                entityType: 'Artisan',
                entityId: artisan.id,
                attachmentType: 'COVER',
                isPrimary: true,
            },
            select: { id: true },
        }),
        prisma.craftStory.findUnique({
            where: { artisanId: artisan.id },
            select: { status: true, lastStepReached: true },
        }),
        prisma.craft.count({ where: { artisanId: artisan.id, deletedAt: null } }),
    ])

    return artisanProgress({
        hasPhoto: Boolean(photo),
        hasCover: Boolean(cover),
        bio: artisan.bio,
        country: artisan.country,
        yearsOfExperience: artisan.yearsOfExperience,
        learningSource: artisan.learningSource,
        story,
        craftCount,
    })
}
