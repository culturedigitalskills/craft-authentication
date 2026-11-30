import { describe, expect, it } from 'vitest'
import { artisanProgress, STEP_HREF, type ProgressInput } from '@/lib/artisan-progress'

const empty: ProgressInput = {
    hasPhoto: false,
    hasCover: false,
    bio: null,
    country: null,
    yearsOfExperience: null,
    learningSource: null,
    story: null,
    craftCount: 0,
}

const full: ProgressInput = {
    hasPhoto: true,
    hasCover: true,
    bio: 'I weave.',
    country: 'GR',
    yearsOfExperience: 12,
    learningSource: null,
    story: { status: 'PUBLISHED', lastStepReached: 8 },
    craftCount: 3,
}

describe('artisanProgress', () => {
    it('leads a brand-new artisan to their story first', () => {
        const p = artisanProgress(empty)
        expect(p.complete).toBe(false)
        expect(p.doneCount).toBe(0)
        expect(p.next?.key).toBe('story')
        expect(p.next?.href).toBe('/onboarding/story')
        expect(p.story.state).toBe('none')
    })

    it('treats a draft story as unfinished and reports where it stopped', () => {
        const p = artisanProgress({ ...empty, story: { status: 'DRAFT', lastStepReached: 3 } })
        expect(p.steps.find((s) => s.key === 'story')?.done).toBe(false)
        expect(p.story).toEqual({ state: 'draft', step: 3, totalSteps: 8 })
    })

    it('moves on to the first product once the story is published', () => {
        const p = artisanProgress({
            ...empty,
            story: { status: 'PUBLISHED', lastStepReached: 8 },
        })
        expect(p.next?.key).toBe('craft')
        expect(p.next?.href).toBe('/crafts/create')
    })

    it('sends profile gaps to the matching section of the editor', () => {
        expect(STEP_HREF.photo).toBe('/profile/edit#photos')
        expect(STEP_HREF.bio).toBe('/profile/edit#about')
        expect(STEP_HREF.location).toBe('/profile/edit#location')
        expect(STEP_HREF.experience).toBe('/profile/edit#experience')
    })

    it('ignores a bio of only whitespace', () => {
        const p = artisanProgress({ ...full, bio: '   ' })
        expect(p.complete).toBe(false)
        expect(p.next?.key).toBe('bio')
    })

    it('accepts either years or a teacher as experience', () => {
        const p = artisanProgress({ ...full, yearsOfExperience: null, learningSource: 'My aunt' })
        expect(p.complete).toBe(true)
    })

    it('is complete with nothing next when every step is done', () => {
        const p = artisanProgress(full)
        expect(p.complete).toBe(true)
        expect(p.next).toBeNull()
        expect(p.doneCount).toBe(p.total)
    })

    it('clamps an out-of-range story step', () => {
        const p = artisanProgress({ ...empty, story: { status: 'DRAFT', lastStepReached: 99 } })
        expect(p.story.step).toBe(8)
    })
})
