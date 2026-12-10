import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { baseURL, isolatedEnvironment } from './isolated-environment.mjs'

test('staff prepare a music slideshow for a maker and visitors see one reviewed film', async ({
    browser,
    page,
}) => {
    test.setTimeout(180_000)
    const prisma = new PrismaClient({
        adapter: new PrismaPg({ connectionString: isolatedEnvironment().DATABASE_URL_APP }),
    })
    const maker = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } })
    const visitor = await browser.newPage({ baseURL })
    const users: string[] = []
    const files: string[] = []
    const png = 'public/test/test_cr_no_manifest.png'
    let subject: string | undefined
    async function signUp(client: Page, role: 'ARTISAN' | 'ADMIN') {
        const res = await client.request.post('/api/auth/sign-up/email', {
            headers: { Origin: baseURL },
            data: {
                name: 'Film test',
                email: 'film-' + randomUUID() + '@example.invalid',
                password: 'Local-' + randomUUID(),
            },
        })
        expect(res.ok()).toBe(true)
        const { user } = await res.json()
        users.push(user.id)
        await prisma.user.update({ where: { id: user.id }, data: { role } })
        return user.id as string
    }
    try {
        const makerId = await signUp(maker, 'ARTISAN')
        const adminId = await signUp(page, 'ADMIN')
        const artisan = await prisma.artisan.create({
            data: { userId: makerId, firstName: 'Test', lastName: 'Weaver', slug: randomUUID() },
        })
        subject = artisan.id
        const api = '/api/artisans/me/story'
        const target = '?artisanId=' + artisan.id
        const profile = '/artisans/' + artisan.slug
        expect((await maker.request.get(api + target)).status()).toBe(403)
        await maker.request.put(api, {
            data: { lastStepReached: 7, answerSelfText: 'I weave linen by hand.' },
        })
        expect(
            (
                await page.request.post(api + '/publish' + target, { data: { consent: true } })
            ).status(),
        ).toBe(400)
        expect((await maker.request.post(api + '/publish', { data: { consent: true } })).ok()).toBe(
            true,
        )

        const upload = await maker.request.post('/api/media/upload', {
            multipart: {
                file: { name: 'weaving.png', mimeType: 'image/png', buffer: readFileSync(png) },
                galleryArtisanId: artisan.id,
                galleryDisplayOrder: '0',
            },
        })
        expect(upload.status()).toBe(201)
        const galleryFile = await upload.json()
        files.push(galleryFile.id)
        await maker.request.patch('/api/media/attachments/' + galleryFile.attachmentId, {
            data: { isPublic: false },
        })
        await page.goto(profile)
        await page.getByRole('link', { name: 'Edit story' }).click()
        await expect(page.getByRole('heading', { name: /My Story.*Test Weaver/ })).toBeVisible()
        await page.getByRole('button', { name: 'From gallery', exact: true }).click()
        await page.getByRole('button', { name: 'From gallery 1', exact: true }).click()
        await expect(
            page.getByRole('button', { name: 'From gallery 1', exact: true }),
        ).toBeDisabled()

        const afterUpload = page.waitForResponse(
            (r) => r.url().endsWith('/api/media/upload') && r.request().method() === 'POST',
        )
        await page.locator('input[type=file]').setInputFiles(png)
        const other = await (await afterUpload).json()
        files.push(other.id)
        const uploadAudit = await prisma.adminAuditLog.findFirstOrThrow({ where: {
            actorUserId: adminId, action: 'media.upload', entityId: artisan.id,
        } })
        expect(uploadAudit.actorEmail).toBe((await prisma.user.findUniqueOrThrow({ where: { id: adminId } })).email)
        const promote = page.getByRole('button', { name: 'Add to public gallery' })
        await expect(promote).toHaveCount(2)
        expect(await prisma.mediaFile.findUnique({ where: { id: other.id } })).toMatchObject({ uploaderId: adminId, managedForUserId: makerId })
        expect((await visitor.request.get('/api/media/' + other.id)).status()).toBe(404)
        expect((await maker.request.get('/api/media/' + other.id)).ok()).toBe(true)
        page.once('dialog', dialog => dialog.accept())
        await page.locator('div.group').filter({ has: page.locator('img[src="/api/media/' + other.id + '"]') }).getByRole('button', { name: 'Add to public gallery' }).click()
        await expect(promote).toHaveCount(1)
        expect((await visitor.request.get('/api/media/' + other.id)).ok()).toBe(true)

        const draft = await prisma.craftStory.findUniqueOrThrow({ where: { artisanId: artisan.id } })
        const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg'
        const generated = spawnSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i',
            'color=c=red:s=128x72:r=15', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
            '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'])
        expect(generated.status).toBe(0)
        async function uploadFixture(name: string, mimeType: string, buffer: Buffer) {
            const response = await maker.request.post('/api/media/upload', { multipart: {
                file: { name, mimeType, buffer },
            } })
            expect(response.status()).toBe(201)
            const { id } = await response.json()
            files.push(id)
            return id as string
        }
        for (const [index, bytes] of [generated.stdout, Buffer.from('unreadable test clip')].entries()) {
            const id = await uploadFixture('clip.mp4', 'video/mp4', bytes)
            await prisma.mediaAttachment.create({ data: {
                entityType: 'CraftStory', entityId: draft.id, mediaId: id,
                attachmentType: 'PROCESS', displayOrder: 2 + index,
            } })
        }
        expect((await page.request.post(api + '/transcripts' + target, {
            data: { sendAudioToGroq: true, mediaIds: [files[2]] },
        })).status()).toBe(403)
        await page.getByRole('button', { name: 'Review my story' }).click()
        await page.getByRole('button', { name: 'Create my film' }).click()
        await expect
            .poll(
                async () => {
                    const { film } = await (await page.request.get(api + '/film' + target)).json()
                    return film?.status === 'FAILED' ? film.error : film?.status
                },
                { timeout: 100_000 },
            )
            .toBe('READY')
        const { film } = await (await page.request.get(api + '/film' + target)).json()
        files.push(film.outputMediaId)
        // Two four-second photos, a six-second clip, and the 2.5s credit.
        expect(film.durationSec).toBeGreaterThan(16)
        expect(film.durationSec).toBeLessThan(17.5)
        expect((await visitor.request.get('/api/media/' + film.outputMediaId)).status()).toBe(404)
        await page.getByRole('button', { name: 'Watch film' }).click()
        const featured = page.waitForResponse(response =>
            response.request().method() === 'PATCH' && response.url().includes('/story/film'))
        await page.getByRole('button', { name: 'Show this film on my story' }).click()
        expect((await featured).status()).toBe(200)
        await visitor.goto(profile)
        const video = visitor.locator('#craft-story video')
        await expect(video).toHaveCount(1)
        await expect(video).toHaveAttribute('src', '/api/media/' + film.outputMediaId)
        await expect(visitor.locator('#craft-story img, #craft-story audio')).toHaveCount(0)
        await expect(visitor.getByText('I weave linen by hand.')).toBeVisible()
        expect((await visitor.request.get('/api/media/' + galleryFile.id)).status()).toBe(404)
        const promoted = await page.request.post(api + '/gallery' + target, { data: { mediaId: galleryFile.id } })
        expect(promoted.status()).toBe(200)
        expect((await visitor.request.get('/api/media/' + galleryFile.id)).ok()).toBe(true)
        expect(await prisma.mediaAttachment.count({ where: { mediaId: galleryFile.id, entityType: 'Artisan' } })).toBe(1)
        const mp4 = await visitor.request.get('/api/media/' + film.outputMediaId)
        expect(mp4.ok()).toBe(true)
        const audio = spawnSync(
            process.env.FFMPEG_PATH || 'ffmpeg',
            ['-hide_banner', '-i', 'pipe:0', '-vn', '-af', 'volumedetect', '-f', 'null', '-'],
            { input: await mp4.body(), encoding: 'utf8' },
        )
        expect(audio.status).toBe(0)
        expect(Number(/mean_volume: ([-\d.]+)/.exec(audio.stderr)?.[1])).toBeGreaterThan(-65)
        expect(
            await prisma.adminAuditLog.count({
                where: { actorUserId: adminId, entityId: artisan.id, action: 'story.featureFilm' },
            }),
        ).toBe(1)
        // A subsequent narrated render must keep its voice and stay private until featured.
        const tone = spawnSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=900:duration=2',
            '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'])
        expect(tone.status).toBe(0)
        const voiceId = await uploadFixture('answer.wav', 'audio/wav', tone.stdout)
        expect((await maker.request.put(api, { data: { answerSelfMediaId: voiceId } })).ok()).toBe(true)
        expect((await page.request.post(api + '/film' + target, { data: { force: true } })).status()).toBe(202)
        await expect.poll(async () => {
            const output = await prisma.storyFilm.findUnique({ where: { storyId: draft.id } })
            return output?.status === 'READY' && output.outputMediaId !== film.outputMediaId
        }, { timeout: 90_000 }).toBe(true)
        const narrated = await prisma.storyFilm.findUniqueOrThrow({ where: { storyId: draft.id } })
        expect(narrated.durationSec).toBeGreaterThan(4)
        expect(narrated.durationSec).toBeLessThan(5.5)
        expect(narrated.chapters).toEqual([{ key: 'Self', startSec: 0 }])
        expect((await visitor.request.get('/api/media/' + narrated.outputMediaId)).status()).toBe(404)
        expect((await visitor.request.get('/api/media/' + film.outputMediaId)).status()).toBe(200)
    } finally {
        if (subject) await page.request.delete('/api/artisans/me/story?artisanId=' + subject)
        for (const id of files) await page.request.delete('/api/media/' + id)
        if (subject)
            await prisma.mediaAttachment.deleteMany({
                where: { entityType: 'Artisan', entityId: subject },
            })
        await prisma.adminAuditLog.deleteMany({ where: { actorUserId: { in: users } } })
        await prisma.user.deleteMany({ where: { id: { in: users } } })
        await prisma.$disconnect()
        await visitor.close()
        await maker.close()
    }
})
