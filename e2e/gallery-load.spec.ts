import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { baseURL, isolatedEnvironment } from './isolated-environment.mjs'

test('a large public gallery loads one page of photos per visit', async ({ browser, page }) => {
    const prisma = new PrismaClient({
        adapter: new PrismaPg({ connectionString: isolatedEnvironment().DATABASE_URL_APP }),
    })
    const visitor = await browser.newPage({ baseURL })
    const ids: string[] = []
    let userId: string | undefined
    let viewerId: string | undefined
    let artisanId: string | undefined
    const photo = readFileSync('public/test/test_cr_no_manifest.png')
    try {
        const signup = await page.request.post('/api/auth/sign-up/email', {
            headers: { Origin: baseURL },
            data: { name: 'Gallery test', email: 'gallery-' + randomUUID() + '@example.invalid', password: 'Local-' + randomUUID() },
        })
        expect(signup.ok()).toBe(true)
        const { user } = await signup.json()
        userId = user.id
        const artisan = await prisma.artisan.create({
            data: { userId: user.id, firstName: 'Gallery', lastName: 'Maker', slug: randomUUID() },
        })
        artisanId = artisan.id
        for (let i = 0; i < 13; i++) {
            const upload = await page.request.post('/api/media/upload', { multipart: {
                file: { name: 'photo.png', mimeType: 'image/png', buffer: photo },
                galleryArtisanId: artisan.id, galleryDisplayOrder: String(i),
            } })
            expect(upload.status()).toBe(201)
            ids.push((await upload.json()).id)
        }
        // Use a separate signed-in visitor, just like the live reproduction.
        // Concurrent or earlier browser tests must not spend this visitor's budget.
        const viewer = await visitor.request.post('/api/auth/sign-up/email', {
            headers: { Origin: baseURL },
            data: { name: 'Gallery viewer', email: 'viewer-' + randomUUID() + '@example.invalid', password: 'Local-' + randomUUID() },
        })
        expect(viewer.ok()).toBe(true)
        viewerId = (await viewer.json()).user.id
        const requested = new Set<string>()
        let verifications = 0
        visitor.on('request', request => {
            const path = new URL(request.url()).pathname
            if (path === '/api/c2pa/verify') verifications++
            const id = path.split('/').pop()
            if (id && ids.includes(id)) requested.add(id)
        })
        await visitor.goto('/artisans/' + artisan.slug)
        const photos = visitor.getByRole('img', { name: 'Gallery photo', exact: true })
        for (let visit = 0; visit < 3; visit++) {
            if (visit) await visitor.reload()
            await visitor.getByRole('heading', { name: 'Gallery', exact: true }).scrollIntoViewIfNeeded()
            await expect(photos).toHaveCount(6)
            await expect.poll(() => photos.evaluateAll(nodes => nodes.every(node => (node as HTMLImageElement).naturalWidth > 0))).toBe(true)
            expect([...requested].some(id => ids.indexOf(id) >= 6)).toBe(false)
        }
        await visitor.getByRole('button', { name: 'Next', exact: true }).click()
        await expect(photos).toHaveCount(6)
        await visitor.getByRole('button', { name: 'Next', exact: true }).click()
        await expect(photos).toHaveCount(1)
        await expect.poll(() => photos.evaluateAll(nodes => (nodes[0] as HTMLImageElement)?.naturalWidth)).toBeGreaterThan(0)
        expect(verifications).toBe(0)
        const verified = visitor.waitForResponse(r => r.url().endsWith('/api/c2pa/verify'))
        await photos.click()
        expect((await verified).ok()).toBe(true)
    } finally {
        for (const id of ids) await page.request.delete('/api/media/' + id)
        if (artisanId) await prisma.mediaAttachment.deleteMany({ where: { entityType: 'Artisan', entityId: artisanId } })
        if (viewerId) await prisma.user.deleteMany({ where: { id: viewerId } })
        if (userId) await prisma.user.deleteMany({ where: { id: userId } })
        await prisma.$disconnect()
        await visitor.close()
    }
})
