import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { locales } from '@/i8n/locales'
import { whisperLanguageCode } from '@/lib/vtt'
import { pseudoProvider, type TranslationProvider } from '@/lib/translation/provider'
import {
    captionCues,
    captionHash,
    captionTracksFor,
    deleteCaptionTranslationsOf,
    translateCaptions,
} from '@/lib/translation/captions'

describe('Whisper language names', () => {
    it('maps names and codes to BCP 47, and rejects anything else', () => {
        expect(whisperLanguageCode('Turkish')).toBe('tr')
        expect(whisperLanguageCode('greek')).toBe('el')
        expect(whisperLanguageCode('haitian creole')).toBe('ht')
        expect(whisperLanguageCode('hi')).toBe('hi')
        expect(whisperLanguageCode('klingon')).toBeNull()
        expect(whisperLanguageCode(undefined)).toBeNull()
    })
})

const userIds: string[] = []
afterAll(async () => {
    await prisma.mediaFile.deleteMany({ where: { uploaderId: { in: userIds } } })
    await prisma.user.deleteMany({ where: { id: { in: userIds } } })
})

const SPOKEN = [
    { start: 0, end: 2.5, text: 'Bu kilimi annemle dokudum.' },
    { start: 2.5, end: 5, text: 'Yünü kendimiz boyarız.' },
]

/** A published story whose featured film has Turkish captions as spoken. */
async function publishedVideo(
    opts: { published?: boolean; autoTranslate?: boolean; language?: string | null } = {},
) {
    const user = await prisma.user.create({
        data: { email: `cap-${randomUUID()}@example.invalid` },
    })
    userIds.push(user.id)
    const artisan = await prisma.artisan.create({
        data: {
            userId: user.id,
            firstName: 'Elif',
            lastName: 'Test',
            slug: 'caption-test-' + randomUUID(),
            autoTranslate: opts.autoTranslate ?? true,
        },
    })
    const key = randomUUID()
    const media = await prisma.mediaFile.create({
        data: {
            filename: key,
            originalName: 'answer.mp4',
            objectKey: key,
            bucket: 'caption-test',
            uploaderId: user.id,
            mimeType: 'video/mp4',
            size: 1,
        },
    })
    await prisma.mediaTranscript.create({
        data: {
            mediaId: media.id,
            status: 'READY',
            segments: SPOKEN,
            language: opts.language === undefined ? 'tr' : opts.language,
            requestedAt: new Date(),
        },
    })
    const story = await prisma.craftStory.create({
        data: {
            artisanId: artisan.id,
            answerSelfMediaId: media.id,
            status: opts.published === false ? 'DRAFT' : 'PUBLISHED',
        },
    })
    if (opts.published !== false)
        await prisma.storyPublication.create({
            data: {
                storyId: story.id,
                answers: { answerSelfMediaId: media.id },
                filmMediaId: media.id,
                mediaIds: [],
            },
        })
    return { user, artisan, media }
}

function counting(): TranslationProvider & { calls: number } {
    const p = {
        ...pseudoProvider,
        calls: 0,
        async translate(...args: Parameters<TranslationProvider['translate']>) {
            p.calls++
            return pseudoProvider.translate(...args)
        },
    }
    return p
}

describe('caption tracks', () => {
    it('keeps the spoken words and translates them into every other site language, timings intact', async () => {
        const { media } = await publishedVideo()
        await translateCaptions(media.id, pseudoProvider)

        const rows = await prisma.captionTranslation.findMany({ where: { mediaId: media.id } })
        // Turkish is the original, so it is not a translation.
        expect(rows.map((r) => r.targetLang).sort()).toEqual(
            locales.filter((l) => l !== 'tr').sort(),
        )

        expect(await captionCues(media.id, null)).toEqual(SPOKEN)
        expect(await captionCues(media.id, 'tr')).toEqual(SPOKEN)
        const greek = await captionCues(media.id, 'el')
        expect(greek).toEqual(SPOKEN.map((c) => ({ ...c, text: '⟦el⟧ ' + c.text })))
    })

    it('tells the page which tracks a visitor can get', async () => {
        const { media } = await publishedVideo()
        await translateCaptions(media.id, pseudoProvider)
        expect(await captionTracksFor([media.id], 'ja', true)).toEqual({
            [media.id]: { original: 'tr', translated: 'ja' },
        })
        // A Turkish visitor gets the original only.
        expect(await captionTracksFor([media.id], 'tr', true)).toEqual({
            [media.id]: { original: 'tr', translated: null },
        })
        // Opted out: original only.
        expect(await captionTracksFor([media.id], 'ja', false)).toEqual({
            [media.id]: { original: 'tr', translated: null },
        })
    })

    it('does not serve a translation made from captions that have since been edited', async () => {
        const { media } = await publishedVideo()
        await translateCaptions(media.id, pseudoProvider)
        const edited = [{ start: 0, end: 5, text: 'Düzeltilmiş altyazı.' }]
        await prisma.mediaTranscript.update({
            where: { mediaId: media.id },
            data: { segments: edited },
        })
        expect(await captionCues(media.id, 'de')).toBeNull()

        const p = counting()
        await translateCaptions(media.id, p)
        expect(p.calls).toBe(locales.length - 1)
        const row = await prisma.captionTranslation.findUnique({
            where: { mediaId_targetLang: { mediaId: media.id, targetLang: 'de' } },
        })
        expect(row?.sourceHash).toBe(captionHash(edited))
    })

    it('never sends captions of an unpublished story or of an artisan who opted out', async () => {
        const draft = await publishedVideo({ published: false })
        const optedOut = await publishedVideo({ autoTranslate: false })
        const p = counting()
        await translateCaptions(draft.media.id, p)
        await translateCaptions(optedOut.media.id, p)
        expect(p.calls).toBe(0)
        expect(
            await prisma.captionTranslation.count({
                where: { mediaId: { in: [draft.media.id, optedOut.media.id] } },
            }),
        ).toBe(0)
    })

    it('learns an unrecorded caption language from the first translation pass', async () => {
        // English maker-written film captions recorded without a language.
        const { media } = await publishedVideo({ language: null })
        await prisma.mediaTranscript.update({
            where: { mediaId: media.id },
            data: { segments: [{ start: 0, end: 3, text: 'We dye the wool ourselves.' }] },
        })
        await translateCaptions(media.id, pseudoProvider)
        const t = await prisma.mediaTranscript.findUnique({ where: { mediaId: media.id } })
        expect(t?.language).toBe('en')
        expect(
            await prisma.captionTranslation.count({
                where: { mediaId: media.id, targetLang: 'en' },
            }),
        ).toBe(0)
    })

    it('deletes an artisan’s caption translations when they opt out', async () => {
        const { media, user } = await publishedVideo()
        await translateCaptions(media.id, pseudoProvider)
        await deleteCaptionTranslationsOf(user.id)
        expect(await prisma.captionTranslation.count({ where: { mediaId: media.id } })).toBe(0)
    })
})
