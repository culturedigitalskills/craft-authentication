import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { captionPublishedStory } from '@/lib/transcription'

// With no key the caption job records the request and stops before any audio
// is read or sent, so these tests never reach an external service.
const savedKey = process.env.GROQ_API_KEY
beforeAll(() => {
    process.env.GROQ_API_KEY = ''
})
const userIds: string[] = []
afterAll(async () => {
    process.env.GROQ_API_KEY = savedKey
    await prisma.mediaFile.deleteMany({ where: { uploaderId: { in: userIds } } })
    await prisma.user.deleteMany({ where: { id: { in: userIds } } })
})

async function story(opts: { published: boolean; autoTranslate?: boolean }) {
    const user = await prisma.user.create({
        data: { email: `auto-cap-${randomUUID()}@example.invalid` },
    })
    userIds.push(user.id)
    const artisan = await prisma.artisan.create({
        data: {
            userId: user.id,
            firstName: 'Auto',
            lastName: 'Caption',
            slug: 'auto-caption-' + randomUUID(),
            autoTranslate: opts.autoTranslate ?? true,
        },
    })
    const file = (mimeType: string) => {
        const key = randomUUID()
        return prisma.mediaFile.create({
            data: {
                filename: key,
                originalName: key,
                objectKey: key,
                bucket: 'auto-caption-test',
                uploaderId: user.id,
                mimeType,
                size: 1,
            },
        })
    }
    const [voice, photo, captioned, film] = await Promise.all([
        file('audio/wav'),
        file('image/png'),
        file('video/mp4'),
        file('video/mp4'),
    ])
    await prisma.mediaTranscript.create({
        data: {
            mediaId: captioned.id,
            status: 'READY',
            language: 'tr',
            segments: [{ start: 0, end: 1, text: 'Merhaba' }],
        },
    })
    const s = await prisma.craftStory.create({
        data: {
            artisanId: artisan.id,
            answerSelfMediaId: voice.id,
            status: opts.published ? 'PUBLISHED' : 'DRAFT',
        },
    })
    if (opts.published)
        await prisma.storyPublication.create({
            data: {
                storyId: s.id,
                answers: { answerSelfMediaId: voice.id },
                filmMediaId: film.id,
                mediaIds: [voice.id, photo.id, captioned.id],
            },
        })
    return { artisan, voice, photo, captioned, film }
}

describe('automatic captions on publish', () => {
    it('automatically captions only the featured film, including with a legacy snapshot', async () => {
        const { artisan, voice, photo, captioned, film } = await story({ published: true })
        await captionPublishedStory(artisan.id)

        const voiceRow = await prisma.mediaTranscript.findUnique({ where: { mediaId: voice.id } })
        expect(voiceRow).toBeNull()
        const filmRow = await prisma.mediaTranscript.findUnique({ where: { mediaId: film.id } })
        expect(filmRow?.requestedAt).toBeInstanceOf(Date)
        // Photos have nothing to caption.
        expect(await prisma.mediaTranscript.count({ where: { mediaId: photo.id } })).toBe(0)
        // Existing captions are left exactly as they were.
        const kept = await prisma.mediaTranscript.findUnique({ where: { mediaId: captioned.id } })
        expect(kept).toMatchObject({ status: 'READY', language: 'tr', requestedAt: null })
    })

    it('never sends a draft story', async () => {
        const { artisan, voice, film } = await story({ published: false })
        await captionPublishedStory(artisan.id)
        expect(await prisma.mediaTranscript.count({ where: { mediaId: { in: [voice.id, film.id] } } })).toBe(0)
    })

    it('respects an artisan who switched automatic translation and captions off', async () => {
        const { artisan, voice, film } = await story({ published: true, autoTranslate: false })
        await captionPublishedStory(artisan.id)
        expect(await prisma.mediaTranscript.count({ where: { mediaId: { in: [voice.id, film.id] } } })).toBe(0)
    })
})
